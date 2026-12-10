// La coloration syntaxique : découpe un texte en « jetons » (début, fin, type) pour JavaScript, JSON,
// CSS, HTML (avec le CSS et le JavaScript qu'il contient) et Markdown. Fonctions pures, testées avec
// `node --test`, y compris sur des entrées aléatoires : un analyseur ne doit jamais planter ni boucler.
//
// Ce n'est PAS une analyse syntaxique complète des langages : c'est un découpage lexical (comme celui de
// la plupart des éditeurs légers). Un jeton { d, f, t, x? } couvre texte[d, f) ; `x: 'non-termine'` marque
// une chaîne, un commentaire ou une expression régulière qui n'est pas fermé. Les jetons sont triés, ne se
// chevauchent pas, et ce qui n'est dans aucun jeton est du texte ordinaire.

import { EXTENSIONS, NOMS_DE_FICHIERS, DEFINITIONS, MOTS_CLES_TS, TYPES_TS } from './lexiques.js';
import { colorerGenerique, colorerYaml, colorerToml, colorerIni } from './coloration-generique.js';
import { colorerDiff, colorerIgnore, colorerLatex } from './coloration-texte.js';

export const LIMITE_COLORATION = 300_000;

/** Le langage d'après le nom du fichier, ou null (texte brut). */
export function detecterLangue(nom) {
  const bas = nom.toLowerCase();
  if (Object.hasOwn(NOMS_DE_FICHIERS, bas)) return NOMS_DE_FICHIERS[bas];
  if (bas.startsWith('.env')) return 'ini';
  if (bas.startsWith('dockerfile.')) return 'dockerfile';
  const point = nom.lastIndexOf('.');
  if (point < 0) return null;
  const extension = bas.slice(point + 1);
  return Object.hasOwn(EXTENSIONS, extension) ? EXTENSIONS[extension] : null;
}

const estChiffre = (c) => c >= 48 && c <= 57;
const estHex = (c) => estChiffre(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const estEspace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;
const estIdentDebut = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c > 127;
const estIdent = (c) => estIdentDebut(c) || estChiffre(c);

function ajouter(sortie, d, f, t, x) {
  if (f > d) sortie.push(x ? { d, f, t, x } : { d, f, t });
}

// ------------------------------------------------------------------------------------- JavaScript
const MOTS_CLES = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do',
  'else', 'export', 'extends', 'finally', 'for', 'from', 'function', 'get', 'if', 'import', 'in', 'instanceof',
  'let', 'new', 'of', 'return', 'set', 'static', 'switch', 'throw', 'try', 'typeof', 'var', 'void', 'while',
  'with', 'yield',
]);
const CONSTANTES = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity', 'this', 'super']);
// Après ces mots, un « / » commence une expression régulière (et non une division).
const AVANT_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await']);

/** Lit une chaîne entre guillemets à partir de i ; retourne la position après la chaîne et si elle est fermée. */
function finChaine(t, i, f0) {
  const guillemet = t.charCodeAt(i);
  let j = i + 1;
  while (j < f0) {
    const c = t.charCodeAt(j);
    if (c === 92) { j += 2; continue; } // antislash : saute le caractère suivant
    if (c === guillemet) return { fin: j + 1, ferme: true };
    if (c === 10) return { fin: j, ferme: false }; // une chaîne ne passe pas à la ligne
    j++;
  }
  return { fin: Math.min(j, f0), ferme: false };
}

export function colorerJs(t, d0 = 0, f0 = t.length, sortie = [], opts = {}) {
  let i = d0;
  const ts = opts.ts === true;
  const pile = []; // profondeur d'accolades à chaque « ${ » de gabarit ouvert
  let accolades = 0;
  let dernier = null; // dernier jeton significatif : { t, mot, c }
  const retenir = (type, mot, c) => { dernier = { t: type, mot, c }; };

  /** Lit un morceau de gabarit : le jeton commence à `depart` (l'accent grave ouvrant, ou le « } » qui rouvre le texte), la lecture à `lecture`. */
  function gabarit(depart, lecture) {
    let j = lecture;
    while (j < f0) {
      const c = t.charCodeAt(j);
      if (c === 92) { j += 2; continue; }
      if (c === 96) { ajouter(sortie, depart, j + 1, 'chaine'); retenir('chaine'); return j + 1; }
      if (c === 36 && t.charCodeAt(j + 1) === 123) {
        ajouter(sortie, depart, j, 'chaine');
        ajouter(sortie, j, j + 2, 'interpolation');
        pile.push(accolades);
        accolades++;
        retenir('op', '${');
        return j + 2;
      }
      j++;
    }
    ajouter(sortie, depart, Math.min(j, f0), 'chaine', 'non-termine');
    return Math.min(j, f0);
  }

  while (i < f0) {
    const c = t.charCodeAt(i);
    if (estEspace(c)) { i++; continue; }
    const suivant = t.charCodeAt(i + 1);

    if (c === 47 && suivant === 47) { // commentaire de ligne
      let j = t.indexOf('\n', i);
      if (j < 0 || j > f0) j = f0;
      ajouter(sortie, i, j, 'commentaire');
      i = j;
      continue;
    }
    if (c === 47 && suivant === 42) { // commentaire de bloc
      let j = t.indexOf('*/', i + 2);
      const ferme = j >= 0 && j + 2 <= f0;
      j = ferme ? j + 2 : f0;
      ajouter(sortie, i, j, 'commentaire', ferme ? undefined : 'non-termine');
      i = j;
      continue;
    }
    if (c === 34 || c === 39) { // chaîne
      const { fin, ferme } = finChaine(t, i, f0);
      ajouter(sortie, i, fin, 'chaine', ferme ? undefined : 'non-termine');
      retenir('chaine');
      i = Math.max(fin, i + 1);
      continue;
    }
    if (c === 96) { i = gabarit(i, i + 1); continue; }
    if (c === 125 && pile.length > 0 && pile.at(-1) === accolades - 1) { // « } » qui ferme une interpolation
      pile.pop();
      accolades--;
      ajouter(sortie, i, i + 1, 'interpolation');
      i = gabarit(i + 1, i + 1);
      continue;
    }
    if (c === 123) { accolades++; retenir('ponct', '{'); i++; continue; }
    if (c === 125) { accolades = Math.max(0, accolades - 1); retenir('ponct', '}'); i++; continue; }
    if (estChiffre(c) || (c === 46 && estChiffre(suivant))) { // nombre
      let j = i;
      if (c === 48 && (suivant === 120 || suivant === 88)) { j += 2; while (j < f0 && (estHex(t.charCodeAt(j)) || t.charCodeAt(j) === 95)) j++; }
      else if (c === 48 && (suivant === 98 || suivant === 66 || suivant === 111 || suivant === 79)) { j += 2; while (j < f0 && (estChiffre(t.charCodeAt(j)) || t.charCodeAt(j) === 95)) j++; }
      else {
        while (j < f0 && (estChiffre(t.charCodeAt(j)) || t.charCodeAt(j) === 95)) j++;
        if (t.charCodeAt(j) === 46) { j++; while (j < f0 && (estChiffre(t.charCodeAt(j)) || t.charCodeAt(j) === 95)) j++; }
        if ((t.charCodeAt(j) === 101 || t.charCodeAt(j) === 69) && (estChiffre(t.charCodeAt(j + 1)) || ((t.charCodeAt(j + 1) === 43 || t.charCodeAt(j + 1) === 45) && estChiffre(t.charCodeAt(j + 2))))) {
          j += 2; while (j < f0 && estChiffre(t.charCodeAt(j))) j++;
        }
      }
      if (t.charCodeAt(j) === 110) j++; // BigInt
      ajouter(sortie, i, j, 'nombre');
      retenir('nombre');
      i = Math.max(j, i + 1);
      continue;
    }
    if (estIdentDebut(c)) { // identifiant, mot-clé, constante
      let j = i + 1;
      while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      const mot = t.slice(i, j);
      let k = j;
      while (k < f0 && (t.charCodeAt(k) === 32 || t.charCodeAt(k) === 9)) k++;
      const suiteParenthese = t.charCodeAt(k) === 40;
      let type = null;
      if (dernier?.t === 'op' && (dernier.mot === '.' || dernier.mot === '?.')) type = suiteParenthese ? 'fonction' : 'propriete';
      else if (CONSTANTES.has(mot)) type = 'constante';
      else if ((MOTS_CLES.has(mot) || (ts && MOTS_CLES_TS.has(mot))) && !(dernier?.t === 'op' && dernier.mot === '?.')) type = 'motcle';
      else if (ts && TYPES_TS.has(mot)) type = 'type';
      else if (dernier?.t === 'mot' && ['class', 'extends', 'new', 'interface', 'implements', 'type', 'enum', 'namespace'].includes(dernier.mot)) type = 'type';
      else if (suiteParenthese) type = 'fonction';
      else if (/^[A-Z]/.test(mot) && /[a-z]/.test(mot)) type = 'type';
      if (type !== null) ajouter(sortie, i, j, type);
      retenir(MOTS_CLES.has(mot) || CONSTANTES.has(mot) || (ts && MOTS_CLES_TS.has(mot)) ? 'mot' : 'ident', mot);
      i = j;
      continue;
    }
    if (c === 47) { // division ou expression régulière
      const avant = dernier;
      // Après un opérateur, « ( , [ { ; } » ou un mot comme « return » : expression régulière. Après un nom, un nombre, « ) » ou « ] » : division.
      // En JSX (« </div> », « /> »), un « / » après « < » n'ouvre pas une expression régulière.
      const regexPossible = !(opts.jsx && avant?.t === 'op' && avant.mot.endsWith('<')) && (avant === null || avant.t === 'op' || (avant.t === 'ponct' && '({[,;}'.includes(avant.mot)) || (avant.t === 'mot' && AVANT_REGEX.has(avant.mot)));
      if (regexPossible) {
        let j = i + 1; let classe = false; let ferme = false;
        while (j < f0) {
          const x = t.charCodeAt(j);
          if (x === 92) { j += 2; continue; }
          if (x === 10) break;
          if (x === 91) classe = true; else if (x === 93) classe = false;
          else if (x === 47 && !classe) { ferme = true; j++; break; }
          j++;
        }
        j = Math.min(j, f0);
        if (ferme) { while (j < f0 && estIdent(t.charCodeAt(j))) j++; }
        ajouter(sortie, i, j, 'regex', ferme ? undefined : 'non-termine');
        retenir('regex');
        i = Math.max(j, i + 1);
        continue;
      }
    }
    // Ponctuation et opérateurs
    if (c === 46 && suivant === 46 && t.charCodeAt(i + 2) === 46) { ajouter(sortie, i, i + 3, 'operateur'); retenir('op', '...'); i += 3; continue; }
    if (c === 63 && suivant === 46 && !estChiffre(t.charCodeAt(i + 2))) { ajouter(sortie, i, i + 2, 'operateur'); retenir('op', '?.'); i += 2; continue; }
    if (c === 46) { retenir('op', '.'); i++; continue; }
    if ('+-*/%=<>!&|^~?:'.includes(t[i])) {
      let j = i + 1;
      // Le « / » ne se colle jamais à l'opérateur précédent : dans « !/'/.test(s) » ou « =/["']/ », il ouvre une expression régulière.
      while (j < f0 && '+-*%=<>!&|^~?:'.includes(t[j]) && j - i < 4) j++;
      ajouter(sortie, i, j, 'operateur');
      const operateur = t.slice(i, j);
      retenir(operateur === '++' || operateur === '--' ? 'ident' : 'op', operateur); // « x++ / 2 » : une division
      i = j;
      continue;
    }
    retenir('ponct', t[i], t[i]);
    i++;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------ JSON
export function colorerJson(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  while (i < f0) {
    const c = t.charCodeAt(i);
    if (estEspace(c)) { i++; continue; }
    if (c === 34) {
      const { fin, ferme } = finChaine(t, i, f0);
      let j = fin;
      while (j < f0 && estEspace(t.charCodeAt(j))) j++;
      ajouter(sortie, i, fin, t.charCodeAt(j) === 58 ? 'propriete' : 'chaine', ferme ? undefined : 'non-termine');
      i = Math.max(fin, i + 1);
    } else if (c === 47 && t.charCodeAt(i + 1) === 47) { // pas permis en JSON, mais on le colore (et on le signale)
      let j = t.indexOf('\n', i);
      if (j < 0 || j > f0) j = f0;
      ajouter(sortie, i, j, 'commentaire');
      i = j;
    } else if (c === 47 && t.charCodeAt(i + 1) === 42) {
      let j = t.indexOf('*/', i + 2);
      const ferme = j >= 0 && j + 2 <= f0;
      j = ferme ? j + 2 : f0;
      ajouter(sortie, i, j, 'commentaire', ferme ? undefined : 'non-termine');
      i = j;
    } else if (estChiffre(c) || c === 45) {
      let j = i + 1;
      while (j < f0 && (estChiffre(t.charCodeAt(j)) || t[j] === '.' || t[j] === 'e' || t[j] === 'E' || t[j] === '+' || t[j] === '-')) j++;
      ajouter(sortie, i, j, 'nombre');
      i = j;
    } else if (estIdentDebut(c)) {
      let j = i + 1;
      while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      const mot = t.slice(i, j);
      if (mot === 'true' || mot === 'false' || mot === 'null') ajouter(sortie, i, j, 'constante');
      i = j;
    } else i++;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------- CSS
const AT_CONTENEUR = new Set(['media', 'supports', 'layer', 'container', 'document', 'scope', 'starting-style', 'keyframes', '-webkit-keyframes', 'font-feature-values']);

export function colorerCss(t, d0 = 0, f0 = t.length, sortie = [], opts = {}) {
  const pile = [];
  let i = d0;
  const estNomCss = (c) => estIdent(c) || c === 45;

  /** Passe commentaires et chaînes à partir de i (retourne la position après, ou -1 s'il n'y en a pas). */
  function commentaireOuChaine(j) {
    const c = t.charCodeAt(j);
    if (opts.scss && c === 47 && t.charCodeAt(j + 1) === 47) { // SCSS et Less : commentaire de ligne
      let k = t.indexOf('\n', j); if (k < 0 || k > f0) k = f0;
      ajouter(sortie, j, k, 'commentaire');
      return Math.max(k, j + 1);
    }
    if (c === 47 && t.charCodeAt(j + 1) === 42) {
      let k = t.indexOf('*/', j + 2);
      const ferme = k >= 0 && k + 2 <= f0;
      k = ferme ? k + 2 : f0;
      ajouter(sortie, j, k, 'commentaire', ferme ? undefined : 'non-termine');
      return Math.max(k, j + 1);
    }
    if (c === 34 || c === 39) {
      const { fin, ferme } = finChaine(t, j, f0);
      ajouter(sortie, j, fin, 'chaine', ferme ? undefined : 'non-termine');
      return Math.max(fin, j + 1);
    }
    return -1;
  }

  /** Cherche le premier « ; », « { » ou « } » hors chaînes, commentaires et parenthèses. */
  function prochainSeparateur(j) {
    let prof = 0;
    while (j < f0) {
      const c = t.charCodeAt(j);
      if (c === 47 && t.charCodeAt(j + 1) === 42) { const k = t.indexOf('*/', j + 2); j = k < 0 ? f0 : k + 2; continue; }
      if (c === 34 || c === 39) { j = Math.max(finChaine(t, j, f0).fin, j + 1); continue; }
      if (c === 40) prof++;
      else if (c === 41) prof = Math.max(0, prof - 1);
      else if (prof === 0 && (c === 59 || c === 123 || c === 125)) return c;
      j++;
    }
    return -1;
  }

  function valeur(j) {
    // Jusqu'à « ; » ou « } » (non consommés).
    while (j < f0) {
      const c = t.charCodeAt(j);
      if (c === 59 || c === 125) return j;
      const k = commentaireOuChaine(j);
      if (k >= 0) { j = k; continue; }
      if (c === 35 && estHex(t.charCodeAt(j + 1))) { // couleur #rrggbb
        let m = j + 1; while (m < f0 && estHex(t.charCodeAt(m))) m++;
        ajouter(sortie, j, m, 'nombre'); j = m; continue;
      }
      if (estChiffre(c) || ((c === 46 || c === 45 || c === 43) && (estChiffre(t.charCodeAt(j + 1)) || (t.charCodeAt(j + 1) === 46 && estChiffre(t.charCodeAt(j + 2)))))) {
        let m = j + 1;
        while (m < f0 && (estChiffre(t.charCodeAt(m)) || t.charCodeAt(m) === 46)) m++;
        while (m < f0 && (estIdentDebut(t.charCodeAt(m)) || t.charCodeAt(m) === 37)) m++; // unité : px, rem, %…
        ajouter(sortie, j, m, 'nombre'); j = m; continue;
      }
      if (c === 33) { // !important
        let m = j + 1; while (m < f0 && estEspace(t.charCodeAt(m)) && t.charCodeAt(m) !== 10) m++;
        let n = m; while (n < f0 && estIdent(t.charCodeAt(n))) n++;
        if (n > m) { ajouter(sortie, j, n, 'motcle'); j = n; continue; }
      }
      if (estNomCss(c)) {
        let m = j + 1; while (m < f0 && estNomCss(t.charCodeAt(m))) m++;
        const nom = t.slice(j, m).toLowerCase();
        if (t.charCodeAt(m) === 40) {
          ajouter(sortie, j, m, 'fonction');
          if (nom === 'url') { // url(non-guillemets) : le contenu est une adresse
            let n = m + 1; while (n < f0 && estEspace(t.charCodeAt(n))) n++;
            if (t.charCodeAt(n) !== 34 && t.charCodeAt(n) !== 39) {
              let fin = n; while (fin < f0 && t.charCodeAt(fin) !== 41 && t.charCodeAt(fin) !== 10) fin++;
              ajouter(sortie, n, fin, 'chaine'); j = fin; continue;
            }
          }
        }
        j = m; continue;
      }
      j++;
    }
    return j;
  }

  function selecteur(j) {
    // Jusqu'à « { » (consommé par l'appelant) ou « } » / fin.
    while (j < f0) {
      const c = t.charCodeAt(j);
      if (c === 123 || c === 125 || c === 59) return j;
      const k = commentaireOuChaine(j);
      if (k >= 0) { j = k; continue; }
      if (c === 46 || c === 35) { let m = j + 1; while (m < f0 && estNomCss(t.charCodeAt(m))) m++; if (m > j + 1) { ajouter(sortie, j, m, 'fonction'); j = m; continue; } }
      if (c === 58) { let m = j + 1; if (t.charCodeAt(m) === 58) m++; while (m < f0 && estNomCss(t.charCodeAt(m))) m++; if (m > j + 1) { ajouter(sortie, j, m, 'attribut'); j = m; continue; } }
      if (c === 91) { const k2 = t.indexOf(']', j); const fin = k2 < 0 || k2 >= f0 ? Math.min(t.indexOf('\n', j) < 0 ? f0 : t.indexOf('\n', j), f0) : k2 + 1; ajouter(sortie, j, fin, 'propriete'); j = Math.max(fin, j + 1); continue; }
      if (estIdentDebut(c)) { let m = j + 1; while (m < f0 && estNomCss(t.charCodeAt(m))) m++; ajouter(sortie, j, m, 'balise'); j = m; continue; }
      j++;
    }
    return j;
  }

  while (i < f0) {
    const c = t.charCodeAt(i);
    if (estEspace(c)) { i++; continue; }
    const k = commentaireOuChaine(i);
    if (k >= 0) { i = k; continue; }
    if (c === 125) { pile.pop(); i++; continue; }
    if (c === 59) { i++; continue; }
    if (c === 123) { pile.push('declarations'); i++; continue; }
    if (c === 64) { // règle @…
      let m = i + 1; while (m < f0 && estNomCss(t.charCodeAt(m))) m++;
      const nom = t.slice(i + 1, m).toLowerCase();
      ajouter(sortie, i, m, 'motcle');
      let j = m;
      // Le préambule (conditions d'un @media, nom d'un @keyframes…) : chaînes et nombres seulement.
      while (j < f0 && t.charCodeAt(j) !== 123 && t.charCodeAt(j) !== 59 && t.charCodeAt(j) !== 125) {
        const kk = commentaireOuChaine(j);
        if (kk >= 0) { j = kk; continue; }
        const cc = t.charCodeAt(j);
        if (estChiffre(cc)) { let n = j + 1; while (n < f0 && (estChiffre(t.charCodeAt(n)) || t.charCodeAt(n) === 46)) n++; while (n < f0 && estIdentDebut(t.charCodeAt(n))) n++; ajouter(sortie, j, n, 'nombre'); j = n; continue; }
        j++;
      }
      if (t.charCodeAt(j) === 123) { pile.push(AT_CONTENEUR.has(nom) ? 'conteneur' : 'declarations'); j++; }
      else if (t.charCodeAt(j) === 59) j++;
      i = Math.max(j, i + 1);
      continue;
    }
    const contexte = pile.at(-1) ?? 'conteneur';
    // Dans un bloc de déclarations, on regarde ce qui vient : « { » d'abord = règle imbriquée, sinon déclaration.
    const estSelecteur = contexte === 'conteneur' || prochainSeparateur(i) === 123;
    if (estSelecteur) {
      const fin = selecteur(i);
      i = Math.max(fin, i + 1);
      if (t.charCodeAt(fin) === 123) { pile.push('declarations'); }
      else if (t.charCodeAt(fin) === 125) { /* géré à la boucle suivante */ i = fin; }
      continue;
    }
    // Déclaration : nom de propriété jusqu'à « : », puis valeur.
    let m = i; while (m < f0 && (estNomCss(t.charCodeAt(m)) )) m++;
    if (m > i) ajouter(sortie, i, m, 'propriete');
    let n = Math.max(m, i + 1);
    while (n < f0 && t.charCodeAt(n) !== 58 && t.charCodeAt(n) !== 59 && t.charCodeAt(n) !== 125 && t.charCodeAt(n) !== 10) n++;
    if (t.charCodeAt(n) === 58) { i = valeur(n + 1); } else i = n;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------ HTML
const RACINE_BRUTE = new Set(['script', 'style', 'textarea', 'title']);

/**
 * Colore le HTML et collecte les balises (pour les diagnostics) : { nom, d, f, type: 'ouvre' | 'ferme',
 * auto, attrs: [{ nom, d, f }] }.
 */
export function colorerHtml(t, d0 = 0, f0 = t.length, sortie = [], balises = [], opts = {}) {
  let i = d0;
  const xml = opts.xml === true; // XML : casse respectée, pas de contenu brut, sections CDATA
  const estNomBalise = (c) => estIdent(c) || c === 45 || c === 58 || c === 46;

  function entites(a, b) {
    for (let j = t.indexOf('&', a); j >= 0 && j < b; j = t.indexOf('&', j + 1)) {
      let k = j + 1;
      if (t.charCodeAt(k) === 35) k++;
      const debut = k;
      while (k < b && k - debut < 10 && (estIdent(t.charCodeAt(k)))) k++;
      if (k > debut && t.charCodeAt(k) === 59) ajouter(sortie, j, k + 1, 'constante');
    }
  }

  while (i < f0) {
    let j = t.indexOf('<', i);
    if (j < 0 || j >= f0) { entites(i, f0); break; }
    entites(i, j);
    i = j;
    const suivant = t.charCodeAt(i + 1);
    if (t.startsWith('<!--', i)) {
      let k = t.indexOf('-->', i + 4);
      const ferme = k >= 0 && k + 3 <= f0;
      k = ferme ? k + 3 : f0;
      ajouter(sortie, i, k, 'commentaire', ferme ? undefined : 'non-termine');
      i = Math.max(k, i + 1);
      continue;
    }
    if (xml && t.startsWith('<![CDATA[', i)) {
      let k = t.indexOf(']]>', i + 9);
      const ferme = k >= 0 && k + 3 <= f0;
      k = ferme ? k + 3 : f0;
      ajouter(sortie, i, k, 'chaine', ferme ? undefined : 'non-termine');
      i = Math.max(k, i + 1);
      continue;
    }
    if (suivant === 33 || suivant === 63) { // <!doctype …> ou <? … ?>
      let k = t.indexOf('>', i); if (k < 0 || k >= f0) k = f0; else k++;
      ajouter(sortie, i, k, suivant === 33 ? 'motcle' : 'commentaire');
      i = Math.max(k, i + 1);
      continue;
    }
    const ferme = suivant === 47;
    const debutNom = i + (ferme ? 2 : 1);
    if (!(estIdentDebut(t.charCodeAt(debutNom)) && t.charCodeAt(debutNom) !== 36)) { i++; continue; } // « < » ordinaire
    let m = debutNom; while (m < f0 && estNomBalise(t.charCodeAt(m))) m++;
    const nom = xml ? t.slice(debutNom, m) : t.slice(debutNom, m).toLowerCase();
    if (ferme) {
      let k = m; while (k < f0 && t.charCodeAt(k) !== 62 && t.charCodeAt(k) !== 60) k++;
      const ok = t.charCodeAt(k) === 62 && k < f0;
      ajouter(sortie, i, ok ? k + 1 : k, 'balise', ok ? undefined : 'non-termine');
      balises.push({ nom, d: i, f: ok ? k + 1 : k, type: 'ferme', auto: false, attrs: [] });
      i = Math.max(ok ? k + 1 : k, i + 1);
      continue;
    }
    // Balise ouvrante : « <nom », puis les attributs, puis « > » ou « /> ».
    const jetonNom = { d: i, f: m, t: 'balise' };
    sortie.push(jetonNom);
    const attrs = [];
    let k = m; let auto = false; let termine = false;
    while (k < f0) {
      const c = t.charCodeAt(k);
      if (estEspace(c)) { k++; continue; }
      if (c === 62) { ajouter(sortie, k, k + 1, 'balise'); k++; termine = true; break; }
      if (c === 47 && t.charCodeAt(k + 1) === 62) { ajouter(sortie, k, k + 2, 'balise'); k += 2; auto = true; termine = true; break; }
      if (c === 60) break; // « < » : la balise n'est pas fermée
      if (c === 47) { k++; continue; }
      let n = k; while (n < f0 && !estEspace(t.charCodeAt(n)) && t.charCodeAt(n) !== 61 && t.charCodeAt(n) !== 62 && t.charCodeAt(n) !== 47 && t.charCodeAt(n) !== 60) n++;
      if (n === k) { k++; continue; }
      ajouter(sortie, k, n, 'attribut');
      attrs.push({ nom: xml ? t.slice(k, n) : t.slice(k, n).toLowerCase(), d: k, f: n, valeur: null });
      k = n;
      while (k < f0 && estEspace(t.charCodeAt(k))) k++;
      if (t.charCodeAt(k) === 61) {
        k++;
        while (k < f0 && estEspace(t.charCodeAt(k))) k++;
        const q = t.charCodeAt(k);
        if (q === 34 || q === 39) {
          let fin = t.indexOf(t[k], k + 1);
          const okFin = fin >= 0 && fin < f0;
          fin = okFin ? fin + 1 : f0;
          ajouter(sortie, k, fin, 'chaine', okFin ? undefined : 'non-termine');
          attrs.at(-1).valeur = t.slice(k + 1, okFin ? fin - 1 : fin);
          k = Math.max(fin, k + 1);
        } else {
          let fin = k; while (fin < f0 && !estEspace(t.charCodeAt(fin)) && t.charCodeAt(fin) !== 62) fin++;
          ajouter(sortie, k, fin, 'chaine');
          attrs.at(-1).valeur = t.slice(k, fin);
          attrs.at(-1).sansGuillemets = true;
          k = Math.max(fin, k + 1);
        }
      }
    }
    if (!termine) jetonNom.x = 'non-termine'; // balise ouverte jamais fermée par « > »
    balises.push({ nom, d: i, f: k, type: 'ouvre', auto, attrs, ferme: termine });
    i = Math.max(k, i + 1);
    if (termine && !auto && !xml && RACINE_BRUTE.has(nom)) { // contenu brut : script, style…
      const re = new RegExp(`</${nom}(?=[\\s/>])`, 'gi');
      re.lastIndex = i;
      const trouve = re.exec(t);
      const finBrut = trouve && trouve.index < f0 ? trouve.index : f0;
      if (nom === 'script') {
        const type = (attrs.find((a) => a.nom === 'type')?.valeur ?? 'text/javascript').toLowerCase();
        if (attrs.some((a) => a.nom === 'src' && attrs.length === 1) && t.slice(i, finBrut).trim() === '') { /* rien */ }
        else if (type.includes('json')) colorerJson(t, i, finBrut, sortie);
        else if (type === '' || type.includes('javascript') || type === 'module' || type.includes('ecmascript')) colorerJs(t, i, finBrut, sortie);
      } else if (nom === 'style') colorerCss(t, i, finBrut, sortie);
      i = finBrut;
    }
  }
  return sortie;
}

// ------------------------------------------------------------------------------------- Markdown
export function colorerMd(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  // Un élément « en ligne » (code, lien, gras, commentaire) qui s'étend sur plus de FENETRE caractères n'est pas coloré : sans cette borne,
  // chaque marque non fermée relisait toute la ligne et un fichier de 300 Ko de « **a » mettait plus de 2 minutes (audit du 10 décembre 2026).
  const FENETRE = 600;
  /** Première occurrence de `marque` dans [depuis, min(borne, origine + FENETRE)) ; -1 sinon. */
  const cherche = (marque, depuis, origine, borne) => {
    const lim = Math.min(borne, origine + FENETRE + marque.length);
    if (depuis >= lim) return -1;
    const k = t.substring(depuis, lim).indexOf(marque);
    return k < 0 ? -1 : depuis + k;
  };
  /** Première marque de gras / italique fermante (non précédée d'une espace) dans la même fenêtre. */
  const fermeEmphase = (marque, depuis, origine, borne) => {
    const lim = Math.min(borne, origine + FENETRE + marque.length);
    const c = marque[0];
    for (let k = depuis; k + marque.length <= lim; k++) {
      if (t[k] === c && (marque.length === 1 || t[k + 1] === c) && t[k - 1] !== ' ' && t[k - 1] !== '\n') return k;
    }
    return -1;
  };

  /** Éléments « en ligne » d'une ligne [a, b). */
  function enLigne(a, b) {
    let j = a;
    while (j < b) {
      const c = t[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') {
        let n = 1; while (t[j + n] === '`') n++;
        const marque = '`'.repeat(n);
        const fin = cherche(marque, j + n, j, b);
        if (fin >= 0 && fin + n <= b) { ajouter(sortie, j, fin + n, 'code'); j = fin + n; continue; }
        j += n; continue;
      }
      if (c === '<') {
        if (t.startsWith('<!--', j)) { const fin = cherche('-->', j, j, b); if (fin >= 0 && fin + 3 <= b) { ajouter(sortie, j, fin + 3, 'commentaire'); j = fin + 3; continue; } }
        const m = /^<(https?:\/\/|mailto:)[^\s<>]*>/.exec(t.slice(j, Math.min(b, j + 300)));
        if (m) { ajouter(sortie, j, j + m[0].length, 'lien'); j += m[0].length; continue; }
        j++; continue;
      }
      if (c === '[' || (c === '!' && t[j + 1] === '[')) {
        const debutCrochet = c === '!' ? j + 1 : j;
        const fermeture = cherche(']', debutCrochet + 1, j, b);
        if (fermeture >= 0 && fermeture < b && t[fermeture + 1] === '(') {
          const parenthese = cherche(')', fermeture + 2, j, b);
          if (parenthese >= 0 && parenthese < b) {
            ajouter(sortie, j, fermeture + 1, 'lien');
            ajouter(sortie, fermeture + 2, parenthese, 'chaine');
            j = parenthese + 1; continue;
          }
        }
        j++; continue;
      }
      if ((c === '*' || c === '_') ) {
        const double = t[j + 1] === c;
        const marque = double ? c + c : c;
        const apres = t[j + marque.length];
        const avant = j > a ? t[j - 1] : ' ';
        if (apres !== undefined && apres !== ' ' && apres !== '\n' && !(c === '_' && /[\p{L}\p{N}]/u.test(avant))) {
          const fin = fermeEmphase(marque, j + marque.length, j, b);
          if (fin >= 0 && fin + marque.length <= b && fin > j + marque.length) {
            ajouter(sortie, j, fin + marque.length, double ? 'gras' : 'italique');
            j = fin + marque.length; continue;
          }
        }
        j += marque.length; continue;
      }
      j++;
    }
  }

  while (i < f0) {
    let fin = t.indexOf('\n', i);
    if (fin < 0 || fin > f0) fin = f0;
    const ligne = t.slice(i, fin);
    const barriere = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(ligne);
    if (barriere) {
      // Bloc de code : jusqu'à la barrière fermante (même caractère, au moins aussi longue).
      const marque = barriere[1];
      let k = fin + 1; let ferme = -1; let debutFermante = f0;
      while (k <= f0) {
        let kf = t.indexOf('\n', k); if (kf < 0 || kf > f0) kf = f0;
        const l = t.slice(k, kf);
        const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(l);
        if (m && m[1][0] === marque[0] && m[1].length >= marque.length) { ferme = kf; debutFermante = k; break; }
        if (kf >= f0) break;
        k = kf + 1;
      }
      const ok = ferme >= 0;
      ajouter(sortie, i, fin, 'code', ok ? undefined : 'non-termine');
      const debutContenu = Math.min(fin + 1, f0);
      const finContenu = ok ? debutFermante : f0;
      if (finContenu > debutContenu) {
        const langue = detecterLangue(`x.${barriere[2].toLowerCase().replace('javascript', 'js')}`);
        if (langue === 'js') colorerJs(t, debutContenu, finContenu, sortie);
        else if (langue === 'json') colorerJson(t, debutContenu, finContenu, sortie);
        else if (langue === 'css') colorerCss(t, debutContenu, finContenu, sortie);
        else if (langue === 'html') colorerHtml(t, debutContenu, finContenu, sortie);
        else ajouter(sortie, debutContenu, finContenu, 'code');
      }
      if (ok) { ajouter(sortie, debutFermante, ferme, 'code'); i = ferme + 1; } else i = f0;
      continue;
    }
    if (/^ {0,3}#{1,6}(\s|$)/.test(ligne)) { ajouter(sortie, i, fin, 'titre'); i = fin + 1; continue; }
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(ligne)) { ajouter(sortie, i, fin, 'operateur'); i = fin + 1; continue; }
    let debutTexte = i;
    const cite = /^ {0,3}(>[ >]*)/.exec(ligne);
    if (cite) { ajouter(sortie, i, i + cite[1].length, 'citation'); debutTexte = i + cite[1].length; }
    const liste = /^ *([-*+]|\d{1,9}[.)])\s/.exec(t.slice(debutTexte, fin));
    if (liste) {
      const decalage = debutTexte + liste[0].indexOf(liste[1]);
      ajouter(sortie, decalage, decalage + liste[1].length, 'operateur');
    }
    enLigne(debutTexte, fin);
    i = fin + 1;
  }
  return sortie;
}

// ------------------------------------------------------------------------------- Point d'entrée
/** Garantit des jetons triés, sans chevauchement et dans les limites (même si un analyseur se trompait). */
function assainir(jetons, longueur) {
  const sortie = [];
  let fin = 0;
  const trie = jetons.some((j, k) => k > 0 && j.d < jetons[k - 1].d) ? [...jetons].sort((a, b) => a.d - b.d || a.f - b.f) : jetons;
  for (const j of trie) {
    const d = Math.max(j.d, fin);
    const f = Math.min(j.f, longueur);
    if (f > d) { sortie.push(d === j.d && f === j.f ? j : { ...j, d, f }); fin = f; }
  }
  return sortie;
}

/** Les jetons (et, pour le HTML, les balises) d'un texte dans un langage ; { tokens: [], balises: [] } pour un texte brut. */
export function colorer(texte, langue) {
  const brut = [];
  const balises = [];
  switch (langue) {
    case 'js': colorerJs(texte, 0, texte.length, brut); break;
    case 'jsx': colorerJs(texte, 0, texte.length, brut, { jsx: true }); break;
    case 'ts': colorerJs(texte, 0, texte.length, brut, { ts: true }); break;
    case 'tsx': colorerJs(texte, 0, texte.length, brut, { ts: true, jsx: true }); break;
    case 'json': colorerJson(texte, 0, texte.length, brut); break;
    case 'css': colorerCss(texte, 0, texte.length, brut); break;
    case 'scss': case 'less': colorerCss(texte, 0, texte.length, brut, { scss: true }); break;
    case 'html': colorerHtml(texte, 0, texte.length, brut, balises); break;
    case 'xml': colorerHtml(texte, 0, texte.length, brut, balises, { xml: true }); break;
    case 'md': colorerMd(texte, 0, texte.length, brut); break;
    case 'yaml': colorerYaml(texte, 0, texte.length, brut); break;
    case 'toml': colorerToml(texte, 0, texte.length, brut); break;
    case 'ini': colorerIni(texte, 0, texte.length, brut); break;
    case 'diff': colorerDiff(texte, 0, texte.length, brut); break;
    case 'ignore': colorerIgnore(texte, 0, texte.length, brut); break;
    case 'tex': colorerLatex(texte, 0, texte.length, brut); break;
    default:
      if (Object.hasOwn(DEFINITIONS, langue)) colorerGenerique(texte, DEFINITIONS[langue], 0, texte.length, brut);
      break;
  }
  return { tokens: assainir(brut, texte.length), balises };
}
