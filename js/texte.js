// Les fonctions pures de l'éditeur : décodage et encodage des fichiers texte, position du curseur,
// indentation. Aucune page : testées avec `node --test`.
//
// Dans l'éditeur, le texte n'a QUE des « \n » (c'est ce que fait un <textarea>) ; les fins de ligne
// d'origine (\r\n) sont retenues à part et remises à l'enregistrement.

/** Au-delà, l'éditeur refuse d'ouvrir le fichier (le champ de texte deviendrait trop lent). */
export const LIMITE_EDITION = 1024 * 1024;

const decodeurStrict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encodeur = new TextEncoder();

/**
 * Lit les octets d'un fichier comme du texte UTF-8.
 * @returns { binaire: true, raison } si ce n'est pas du texte éditable (octets nuls, UTF-8 invalide, trop gros),
 *          sinon { texte, finDeLigne: 'lf' | 'crlf', mixte, bom }
 */
export function decoder(octets, limite = LIMITE_EDITION) {
  if (octets.length > limite) return { binaire: true, raison: 'trop-gros', taille: octets.length };
  // Un octet nul dans le début du fichier : c'est du binaire (image, archive, programme…).
  for (let i = 0, n = Math.min(octets.length, 8192); i < n; i++) if (octets[i] === 0) return { binaire: true, raison: 'binaire' };
  const bom = octets.length >= 3 && octets[0] === 0xef && octets[1] === 0xbb && octets[2] === 0xbf;
  let texte;
  try { texte = decodeurStrict.decode(bom ? octets.subarray(3) : octets); } catch { return { binaire: true, raison: 'encodage' }; }
  let crlf = 0; let lf = 0; let cr = 0;
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    if (c === 13) { if (texte.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; }
    else if (c === 10) lf++;
  }
  const types = [crlf, lf, cr].filter((n) => n > 0).length;
  const finDeLigne = crlf > lf && crlf >= cr ? 'crlf' : 'lf';
  const normalise = crlf + cr > 0 ? texte.replace(/\r\n?/g, '\n') : texte;
  return { binaire: false, texte: normalise, finDeLigne, mixte: types > 1, bom };
}

/**
 * Lit les octets d'un fichier comme le fait le terminal : le texte EXACT, sans rien changer (le BOM reste un U+FEFF, `\r\n` et `\r` restent
 * tels quels), comme un vrai bash. Même refus que `decoder` pour le binaire, l'UTF-8 invalide et les fichiers trop gros.
 * @returns { binaire: true, raison } ou { binaire: false, texte }
 */
export function decoderBrut(octets, limite = LIMITE_EDITION) {
  if (octets.length > limite) return { binaire: true, raison: 'trop-gros', taille: octets.length };
  for (let i = 0, n = Math.min(octets.length, 8192); i < n; i++) if (octets[i] === 0) return { binaire: true, raison: 'binaire' };
  try { return { binaire: false, texte: decodeurStrict.decode(octets) }; } catch { return { binaire: true, raison: 'encodage' }; }
}

/** Remet les fins de ligne d'origine (et le BOM) et code en UTF-8. */
export function encoder(texte, { finDeLigne = 'lf', bom = false } = {}) {
  const corps = encodeur.encode(finDeLigne === 'crlf' ? texte.replace(/\n/g, '\r\n') : texte);
  if (!bom) return corps;
  const sortie = new Uint8Array(corps.length + 3);
  sortie.set([0xef, 0xbb, 0xbf]);
  sortie.set(corps, 3);
  return sortie;
}

/** Position (ligne, colonne, à partir de 1) d'un décalage dans le texte. La colonne compte les unités UTF-16. */
export function positionCurseur(texte, decalage) {
  const d = Math.max(0, Math.min(decalage, texte.length));
  let ligne = 1;
  let debut = 0;
  for (let i = texte.indexOf('\n'); i !== -1 && i < d; i = texte.indexOf('\n', i + 1)) { ligne++; debut = i + 1; }
  return { ligne, colonne: d - debut + 1 };
}

export function nombreDeLignes(texte) {
  let n = 1;
  for (let i = texte.indexOf('\n'); i !== -1; i = texte.indexOf('\n', i + 1)) n++;
  return n;
}

/** Début de la ligne qui contient le décalage `d`. */
export const debutDeLigne = (texte, d) => texte.lastIndexOf('\n', d - 1) + 1;
/** Fin de la ligne (position du « \n » ou fin du texte). */
export function finDeLigneDe(texte, d) {
  const i = texte.indexOf('\n', d);
  return i === -1 ? texte.length : i;
}

/**
 * Devine l'indentation du fichier : « \t » ou un nombre d'espaces (2 par défaut). On regarde les
 * lignes indentées : majorité de tabulations, sinon le plus grand commun écart d'espaces le plus fréquent.
 */
export function detecterIndentation(texte) {
  let tabs = 0;
  const ecarts = new Map();
  let precedente = 0;
  let vues = 0;
  for (const ligne of texte.split('\n', 2000)) {
    if (ligne.trim() === '') continue;
    const m = ligne.match(/^( +|\t+)/);
    if (m && m[1][0] === '\t') { tabs++; vues++; precedente = 0; continue; }
    const espaces = m ? m[1].length : 0;
    if (espaces > precedente) { ecarts.set(espaces - precedente, (ecarts.get(espaces - precedente) ?? 0) + 1); vues++; }
    precedente = espaces;
  }
  if (tabs > 0 && tabs >= vues - tabs) return '\t';
  let meilleur = 2; let n = 0;
  for (const [ecart, compte] of ecarts) if ([2, 3, 4, 8].includes(ecart) && compte > n) { meilleur = ecart; n = compte; }
  return ' '.repeat(meilleur);
}

/** Les espaces ou tabulations au début de la ligne qui contient `d`. */
export function indentationDeLigne(texte, d) {
  const debut = debutDeLigne(texte, d);
  return texte.slice(debut).match(/^[ \t]*/)[0];
}

// Chaque fonction d'édition retourne UN remplacement : { de, a, par, debut, fin } = remplacer texte[de, a)
// par `par`, puis placer la sélection en [debut, fin) (positions dans le NOUVEAU texte). Un seul
// remplacement = une seule étape d'annulation dans le champ de texte.

/** Tabulation : insère l'indentation au curseur, ou indente toutes les lignes touchées par la sélection. */
export function indenter(texte, debut, fin, unite) {
  if (debut === fin) {
    // Sans sélection : avance jusqu'au prochain taquet (espaces) ou insère une tabulation.
    if (unite === '\t') return { de: debut, a: fin, par: '\t', debut: debut + 1, fin: debut + 1 };
    const colonne = debut - debutDeLigne(texte, debut);
    const n = unite.length - (colonne % unite.length);
    return { de: debut, a: fin, par: ' '.repeat(n), debut: debut + n, fin: debut + n };
  }
  const de = debutDeLigne(texte, debut);
  // Une sélection qui finit en début de ligne ne touche pas cette dernière ligne.
  const finEffective = fin > debut && texte[fin - 1] === '\n' ? fin - 1 : fin;
  const a = finDeLigneDe(texte, finEffective);
  const lignes = texte.slice(de, a).split('\n');
  const par = lignes.map((l) => (l === '' ? l : unite + l)).join('\n');
  const ajoutPremiere = lignes[0] === '' ? 0 : unite.length;
  // La sélection garde les mêmes caractères : début et fin avancent de tout ce qui a été ajouté avant eux.
  return { de, a, par, debut: debut + ajoutPremiere, fin: fin + (par.length - (a - de)) };
}

/** Maj+Tab : retire une indentation au début de chaque ligne touchée. */
export function desindenter(texte, debut, fin, unite) {
  const de = debutDeLigne(texte, debut);
  const finEffective = fin > debut && texte[fin - 1] === '\n' ? fin - 1 : fin;
  const a = finDeLigneDe(texte, finEffective);
  const largeur = unite === '\t' ? 1 : unite.length;
  let retireDebut = 0; let retireTotal = 0;
  const lignes = texte.slice(de, a).split('\n').map((l, i) => {
    let n = 0;
    if (l[0] === '\t') n = 1;
    else while (n < largeur && l[n] === ' ') n++;
    if (i === 0) retireDebut = n;
    retireTotal += n;
    return l.slice(n);
  });
  if (retireTotal === 0) return null; // rien à retirer
  const par = lignes.join('\n');
  // Le curseur de début ne recule pas avant le début de sa ligne.
  const nouveauDebut = Math.max(de, debut - Math.min(retireDebut, debut - de));
  return { de, a, par, debut: nouveauDebut, fin: Math.max(nouveauDebut, fin - retireTotal) };
}

const PAIRES = { '{': '}', '[': ']', '(': ')' };

/** Balises HTML qui n'ont jamais de fermante (`<br>`, `<img>`…). */
export const BALISES_VIDES = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Le nom de la balise qui commence une chaîne (« div class="a" » donne « div »), ou null. */
export function nomDeBalise(texte) {
  const m = /^[A-Za-z][\w:-]*/.exec(texte);
  return m ? m[0] : null;
}

/** Le texte d'une balise ouverte non terminée juste avant `d` (« <div class="a" » donne « div class="a" »), ou null. */
export function baliseOuverte(texte, d) {
  for (let i = d - 1, n = 0; i >= 0 && n < 400; i--, n++) {
    const c = texte[i];
    if (c === '>') return null;
    if (c === '<') return texte.slice(i + 1, d);
  }
  return null;
}

/** Liste Markdown : le début de la ligne suivante (« - », « 3. »), '' pour un élément vide (la liste se termine), null si ce n'est pas une liste. */
export function continuationListe(ligneAvant) {
  const m = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)(.*)$/.exec(ligneAvant);
  if (!m) return null;
  if (m[4].trim() === '') return '';
  const marque = /^\d+[.)]$/.test(m[2]) ? `${Number.parseInt(m[2], 10) + 1}${m[2].slice(-1)}` : m[2];
  return `${m[1]}${marque} `;
}

const MOTS_RUBY = new Set(['def', 'class', 'module', 'if', 'unless', 'while', 'until', 'for', 'case', 'begin', 'function', 'repeat']);

/** Après cette ligne, faut-il un cran de plus ? Et, entre deux délimiteurs, faut-il ouvrir un bloc sur trois lignes ? */
function ouvertureDeBloc(avant, apres, langue) {
  const dernier = avant.at(-1);
  switch (langue) {
    case 'py': return { plus: dernier === ':', coupe: false };
    case 'yaml': return { plus: dernier === ':', coupe: false };
    case 'rb': case 'lua': {
      const sansBarres = avant.endsWith('|') && avant.lastIndexOf('|', avant.length - 2) >= 0 ? avant.slice(0, avant.lastIndexOf('|', avant.length - 2)).trimEnd() : avant;
      const mots = sansBarres.split(/\s+/).filter(Boolean);
      const premier = mots[0] ?? ''; const dernierMot = mots.at(-1) ?? '';
      const plus = MOTS_RUBY.has(premier) || ['do', 'then', 'else'].includes(dernierMot)
        || (langue === 'lua' && /\bfunction\b[^)]*\)$/.test(avant)) || dernier === '{' || dernier === '(';
      return { plus, coupe: false };
    }
    case 'html': case 'xml': {
      if (dernier !== '>') return { plus: false, coupe: false };
      const debut = avant.lastIndexOf('<');
      if (debut < 0) return { plus: false, coupe: false };
      const balise = avant.slice(debut + 1, -1);
      const nom = nomDeBalise(balise);
      if (!nom || balise.endsWith('/')) return { plus: false, coupe: false };
      if (langue === 'html' && BALISES_VIDES.has(nom.toLowerCase())) return { plus: false, coupe: false };
      return { plus: true, coupe: apres.startsWith('</') };
    }
    default: {
      const ouvre = dernier !== undefined && Object.hasOwn(PAIRES, dernier);
      return { plus: ouvre, coupe: ouvre && apres[0] === PAIRES[dernier] };
    }
  }
}

/**
 * Entrée : nouvelle ligne avec l'indentation de la ligne courante, plus un cran après l'ouverture d'un bloc
 * (« { [ ( », « : » en Python et YAML, une balise ouvrante en HTML, « do » / « then » en Ruby et Lua) ;
 * entre deux délimiteurs (« {|} », « <div>|</div> »), la fermeture passe sur sa propre ligne.
 * En Markdown, Entrée continue la liste ; sur un élément vide, elle la termine.
 */
export function entree(texte, debut, fin, unite, langue = null) {
  const base = indentationDeLigne(texte, debut);
  const debutLigne = debutDeLigne(texte, debut);
  const ligneAvant = texte.slice(debutLigne, debut);
  if (langue === 'md' && debut === fin) {
    const suite = continuationListe(ligneAvant);
    if (suite === '') return { de: debutLigne, a: fin, par: '', debut: debutLigne, fin: debutLigne };
    if (suite !== null) { const par = `\n${suite}`; return { de: debut, a: fin, par, debut: debut + par.length, fin: debut + par.length }; }
  }
  const avant = ligneAvant.trimEnd();
  const { plus, coupe } = ouvertureDeBloc(avant, texte.slice(fin, fin + 2), langue);
  if (plus && coupe) {
    const par = `\n${base}${unite}\n${base}`;
    const curseur = debut + 1 + base.length + unite.length;
    return { de: debut, a: fin, par, debut: curseur, fin: curseur };
  }
  const retrait = plus ? base + unite : base;
  const par = `\n${retrait}`;
  return { de: debut, a: fin, par, debut: debut + par.length, fin: debut + par.length };
}

/** Applique un remplacement à un texte (pour les tests et les contrôles). */
export function appliquer(texte, r) {
  return texte.slice(0, r.de) + r.par + texte.slice(r.a);
}
