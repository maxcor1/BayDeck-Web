// Les diagnostics de syntaxe : ce qui ne va pas dans un fichier, avec sa position. Fonctions pures,
// testées avec `node --test`.
//
// Ce n'est PAS une analyse complète des langages : on repère les erreurs que l'on sait signaler de façon
// fiable (JSON invalide, parenthèses / crochets / accolades mal fermés, chaînes et commentaires jamais
// fermés, balises HTML mal imbriquées). Une erreur de grammaire du JavaScript ou du CSS qui n'est pas de ce
// genre n'est pas détectée. Chaque problème porte un CODE : l'interface écrit le message et le conseil dans la
// langue choisie. JAMAIS de correction automatique : on explique, l'utilisateur corrige.

import { colorer } from './coloration.js';
import { DEFINITIONS } from './lexiques.js';
import { verifierSyntaxeJs } from './syntaxe-js.js';
import { creer, masquer } from './diag-base.js';
import { appliquerRegles, affectationCondition, commentairesAFaire, analyserJsPlus } from './diag-regles.js';
import {
  analyserPython, analyserGo, analyserRuby, analyserLua, analyserShell, analyserSql, analyserYaml, analyserToml, analyserIni,
  analyserDockerfile, analyserMakefile, analyserXml, analyserCss, analyserHtmlPlus, analyserMarkdownPlus, analyserLatex, analyserCmake,
} from './diag-langages.js';
import {
  analyserObjc, analyserHaskell, analyserOcaml, analyserElixir, analyserErlang, analyserClojure, analyserJulia, analyserPerl, analyserSolidity,
  analyserBatch, analyserAsm, analyserGraphql, analyserProto, analyserTerraform, analyserNix, analyserVim, analyserDiff, analyserIgnore,
  analyserLatexPlus, analyserCmakePlus, analyserTabulations, affectationSansParentheses,
} from './diag-langages-plus.js';

export const MAX_DIAGNOSTICS = 200;

// ------------------------------------------------------------------------------------------ JSON
class ErreurJson {
  constructor(code, d, f, params) { this.diag = creer(code, 'erreur', d, f, params); }
}

const estEspace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/** Valide un texte JSON ; retourne la liste des problèmes (le premier problème de structure, plus les commentaires). */
export function analyserJson(t) {
  const problemes = [];
  let i = 0;
  const n = t.length;
  let profondeur = 0;
  const avertir = (code, d, f, params) => { if (problemes.length < 50) problemes.push(creer(code, 'avertissement', d, f, params)); };

  function espaces() {
    for (;;) {
      while (i < n && estEspace(t[i])) i++;
      if (t[i] === '/' && t[i + 1] === '/') { // pas permis en JSON : signalé, puis ignoré pour voir la suite
        const fin = t.indexOf('\n', i);
        const f = fin < 0 ? n : fin;
        if (problemes.length < 20) problemes.push(creer('json-commentaire', 'erreur', i, Math.min(i + 2, n)));
        i = f;
      } else if (t[i] === '/' && t[i + 1] === '*') {
        const fin = t.indexOf('*/', i + 2);
        if (problemes.length < 20) problemes.push(creer('json-commentaire', 'erreur', i, Math.min(i + 2, n)));
        i = fin < 0 ? n : fin + 2;
      } else return;
    }
  }

  function fin(code, d = i, params) {
    throw new ErreurJson(code, Math.min(d, Math.max(0, n - 1)), Math.min(Math.max(d + 1, 1), n), params);
  }

  function chaine() {
    const debut = i;
    i++;
    while (i < n) {
      const c = t[i];
      if (c === '"') { i++; return; }
      if (c === '\\') {
        const e = t[i + 1];
        if (e === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(t.slice(i + 2, i + 6))) fin('json-echappement-invalide', i);
          i += 6;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else fin('json-echappement-invalide', i);
        continue;
      }
      if (c === '\n') throw new ErreurJson('json-chaine-non-terminee', debut, Math.min(debut + 1, n));
      if (c < ' ') fin('json-controle-dans-chaine', i);
      i++;
    }
    throw new ErreurJson('json-chaine-non-terminee', debut, Math.min(debut + 1, n));
  }

  function nombre() {
    const debut = i;
    if (t[i] === '-') i++;
    if (t[i] === '0') { i++; if (t[i] >= '0' && t[i] <= '9') fin('json-nombre-invalide', debut); }
    else if (t[i] >= '1' && t[i] <= '9') { while (t[i] >= '0' && t[i] <= '9') i++; }
    else fin('json-nombre-invalide', debut);
    if (t[i] === '.') { i++; if (!(t[i] >= '0' && t[i] <= '9')) fin('json-nombre-invalide', debut); while (t[i] >= '0' && t[i] <= '9') i++; }
    if (t[i] === 'e' || t[i] === 'E') {
      i++; if (t[i] === '+' || t[i] === '-') i++;
      if (!(t[i] >= '0' && t[i] <= '9')) fin('json-nombre-invalide', debut);
      while (t[i] >= '0' && t[i] <= '9') i++;
    }
  }

  function valeur() {
    espaces();
    if (i >= n) fin('json-fin-inattendue', n - 1);
    const c = t[i];
    if (c === '{') {
      if (++profondeur > 200) fin('json-trop-profond', i);
      const ouvre = i;
      const cles = new Set();
      i++;
      espaces();
      if (t[i] === '}') { i++; profondeur--; return; }
      for (;;) {
        espaces();
        if (i >= n) throw new ErreurJson('json-fin-inattendue', ouvre, Math.min(ouvre + 1, n), { ouvre: '{' });
        if (t[i] === '"') {
          const debutCle = i;
          chaine();
          let cle = t.slice(debutCle + 1, i - 1);
          try { cle = JSON.parse(t.slice(debutCle, i)); } catch { /* clé gardée telle quelle */ }
          if (cles.has(cle)) avertir('json-cle-en-double', debutCle, i, { cle });
          cles.add(cle);
        }
        else if (t[i] === '}') fin('json-virgule-finale', i);
        else if (t[i] === "'") fin('json-guillemets-simples', i);
        else if (/[A-Za-z_$]/.test(t[i])) fin('json-cle-sans-guillemets', i);
        else fin('json-cle-attendue', i, { c: t[i] });
        espaces();
        if (t[i] !== ':') { if (i >= n) throw new ErreurJson('json-fin-inattendue', ouvre, Math.min(ouvre + 1, n), { ouvre: '{' }); fin('json-deux-points-attendu', i); }
        i++;
        valeur();
        espaces();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === '}') { i++; profondeur--; return; }
        if (i >= n) throw new ErreurJson('json-fin-inattendue', ouvre, Math.min(ouvre + 1, n), { ouvre: '{' });
        fin('json-virgule-attendue', i);
      }
    }
    if (c === '[') {
      if (++profondeur > 200) fin('json-trop-profond', i);
      const ouvre = i;
      i++;
      espaces();
      if (t[i] === ']') { i++; profondeur--; return; }
      for (;;) {
        espaces();
        if (i >= n) throw new ErreurJson('json-fin-inattendue', ouvre, Math.min(ouvre + 1, n), { ouvre: '[' });
        if (t[i] === ']') fin('json-virgule-finale', i);
        valeur();
        espaces();
        if (t[i] === ',') { i++; continue; }
        if (t[i] === ']') { i++; profondeur--; return; }
        if (i >= n) throw new ErreurJson('json-fin-inattendue', ouvre, Math.min(ouvre + 1, n), { ouvre: '[' });
        fin('json-virgule-attendue', i);
      }
    }
    if (c === '"') { chaine(); return; }
    if (c === '-' || (c >= '0' && c <= '9')) { nombre(); return; }
    if (c === "'") fin('json-guillemets-simples', i);
    if (/[A-Za-z_$]/.test(c)) {
      let j = i; while (j < n && /[\w$]/.test(t[j])) j++;
      const mot = t.slice(i, j);
      if (mot === 'true' || mot === 'false' || mot === 'null') { i = j; return; }
      throw new ErreurJson('json-mot-inconnu', i, j, { mot });
    }
    if (c === ',' || c === '}' || c === ']' || c === ':') fin('json-valeur-attendue', i, { c });
    fin('json-caractere-inattendu', i, { c });
  }

  try {
    espaces();
    if (i >= n) { if (n === 0 || t.trim() === '') problemes.push(creer('json-vide', 'erreur', 0, Math.min(1, n))); return problemes; }
    valeur();
    espaces();
    if (i < n) fin('json-contenu-apres', i);
  } catch (e) {
    if (e instanceof ErreurJson) problemes.push(e.diag);
    else throw e;
  }
  return problemes;
}

// ----------------------------------------------------------------------- signes et éléments non fermés
const OUVRANTS = { '(': ')', '[': ']', '{': '}' };
const FERMANTS = { ')': '(', ']': '[', '}': '{' };

/** Parenthèses, crochets, accolades (hors chaînes, commentaires, expressions régulières) sur [a, b). */
function analyserSignes(t, tokens, a, b, problemes) {
  const pile = [];
  let ti = 0;
  while (ti < tokens.length && tokens[ti].f <= a) ti++;
  let i = a;
  while (i < b) {
    while (ti < tokens.length && tokens[ti].f <= i) ti++;
    const tok = tokens[ti];
    if (tok && tok.d <= i) {
      if (tok.t === 'interpolation') {
        if (t[tok.d] === '$') pile.push({ c: '{', d: tok.d });
        else { const k = pile.map((p) => p.c).lastIndexOf('{'); if (k >= 0) pile.length = k; else problemes.push(creer('ferme-sans-ouvrir', 'erreur', tok.d, tok.d + 1, { c: '}' })); }
      }
      i = Math.max(tok.f, i + 1);
      continue;
    }
    const c = t[i];
    if (Object.hasOwn(OUVRANTS, c)) pile.push({ c, d: i });
    else if (Object.hasOwn(FERMANTS, c)) {
      const attendu = FERMANTS[c];
      if (pile.length > 0 && pile.at(-1).c === attendu) pile.pop();
      else {
        const k = pile.map((p) => p.c).lastIndexOf(attendu);
        if (pile.length > 0 && k >= 0) {
          const dessus = pile.at(-1);
          problemes.push(creer('mauvaise-fermeture', 'erreur', i, i + 1, { attendu: OUVRANTS[dessus.c], trouve: c, ouvre: dessus.d }));
          pile.length = k; // on repart de l'ouvrant qui correspond
        } else problemes.push(creer('ferme-sans-ouvrir', 'erreur', i, i + 1, { c }));
      }
    }
    i++;
  }
  for (const p of pile) problemes.push(creer('ouvert-non-ferme', 'erreur', p.d, p.d + 1, { c: p.c }));
}

/** Les éléments jamais fermés (chaîne, commentaire, gabarit, expression régulière, balise…). */
function analyserNonTermines(t, tokens, brutes, langue, problemes) {
  const tolerant = DEFINITIONS[langue]?.tolerant === true; // guillemets ambigus (apostrophes, here-docs…) : seuls les commentaires non fermés sont signalés
  for (const tok of tokens) {
    if (tok.x !== 'non-termine' || tok.t === 'type') continue; // « type » non terminé : une section INI (analyse dédiée)
    if (tolerant && tok.t !== 'commentaire') continue;
    const dansBrut = brutes.some((r) => tok.d >= r.d && tok.d < r.f);
    let code;
    if ((langue === 'html' || langue === 'xml') && !dansBrut) {
      code = tok.t === 'balise' ? 'balise-incomplete' : tok.t === 'chaine' ? 'attribut-non-ferme' : 'commentaire-html-non-termine';
    } else if (langue === 'md') {
      code = 'bloc-code-non-ferme';
    } else if (tok.t === 'commentaire') code = 'commentaire-non-termine';
    else if (tok.t === 'regex') code = 'regex-non-termine';
    else code = t[tok.d] === '`' || (tok.t === 'chaine' && tokens.some((o) => o.t === 'interpolation' && o.f === tok.d)) ? 'gabarit-non-termine' : 'chaine-non-terminee';
    problemes.push(creer(code, 'erreur', tok.d, Math.min(tok.d + (code === 'bloc-code-non-ferme' ? tok.f - tok.d : 1), tok.f)));
  }
}

// ------------------------------------------------------------------------------------------ HTML
const VIDES = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// Éléments dont la balise fermante peut être omise.
const FERMETURE_FACULTATIVE = new Set(['p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'option', 'optgroup', 'colgroup', 'caption', 'rt', 'rp', 'head', 'body', 'html']);
// Ces éléments en ouvrent la fermeture d'un frère du même genre : <li><li>, <td><td>…
const FERME_FRERE = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], option: ['option'], optgroup: ['optgroup', 'option'], thead: ['tbody', 'tfoot'], tbody: ['thead', 'tbody'], tfoot: ['thead', 'tbody'] };
const FERME_PARAGRAPHE = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);

function analyserHtml(t, balises, problemes) {
  const pile = [];
  const ids = new Map();
  for (const b of balises) {
    if (b.type === 'ouvre') {
      // Une balise ouvrante peut en fermer une autre sans l'écrire.
      if (b.nom === 'p' || FERME_PARAGRAPHE.has(b.nom)) { if (pile.at(-1)?.nom === 'p') pile.pop(); }
      const freres = FERME_FRERE[b.nom];
      if (freres) {
        // On remonte jusqu'à un frère du même genre sans traverser de conteneur de liste ou de tableau.
        for (let k = pile.length - 1; k >= 0; k--) {
          if (freres.includes(pile[k].nom)) { pile.length = k; break; }
          if (['ul', 'ol', 'table', 'dl', 'select', 'datalist', 'thead', 'tbody', 'tfoot'].includes(pile[k].nom) && !freres.includes(pile[k].nom)) break;
        }
      }
      // Attributs en double, identifiants en double.
      const vus = new Set();
      for (const a of b.attrs) {
        if (vus.has(a.nom)) problemes.push(creer('attribut-en-double', 'avertissement', a.d, a.f, { nom: a.nom }));
        vus.add(a.nom);
        if (a.nom === 'id' && a.valeur) {
          if (ids.has(a.valeur)) problemes.push(creer('id-en-double', 'avertissement', a.d, a.f, { id: a.valeur }));
          else ids.set(a.valeur, a.d);
        }
      }
      if (!b.auto && !VIDES.has(b.nom) && b.ferme) pile.push(b);
    } else if (!VIDES.has(b.nom)) {
      const k = pile.map((p) => p.nom).lastIndexOf(b.nom);
      if (k < 0) { problemes.push(creer('balise-fermante-orpheline', 'erreur', b.d, b.f, { nom: b.nom })); continue; }
      // Ce qui reste ouvert entre la balise trouvée et le sommet doit pouvoir se fermer tout seul.
      const intrus = pile.slice(k + 1).find((p) => !FERMETURE_FACULTATIVE.has(p.nom));
      if (intrus) problemes.push(creer('balise-mal-fermee', 'erreur', b.d, b.f, { attendu: intrus.nom, trouve: b.nom, ouvre: intrus.d }));
      pile.length = k;
    }
  }
  for (const p of pile) if (!FERMETURE_FACULTATIVE.has(p.nom)) problemes.push(creer('balise-non-fermee', 'erreur', p.d, p.f, { nom: p.nom }));
  if (/<html[\s>]/i.test(t) && !/^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(t)) {
    const h = balises.find((b) => b.type === 'ouvre' && b.nom === 'html');
    if (h) problemes.push(creer('doctype-manquant', 'avertissement', h.d, Math.min(h.f, h.d + 5)));
  }
}

// ------------------------------------------------------------------------------------------ PHP
/** PHP : tout ce qui est hors de « <?php … ?> » (le HTML autour) est effacé du texte masqué, pour que les règles PHP n'y touchent pas. */
function masquerHorsPhp(t, m) {
  let sortie = '';
  let pos = 0;
  while (pos < t.length) {
    const debut = t.indexOf('<?', pos);
    if (debut < 0) { sortie += m.slice(pos).replace(/[^\n]/g, ' '); break; }
    sortie += m.slice(pos, debut).replace(/[^\n]/g, ' ');
    let fin = t.indexOf('?>', debut + 2);
    if (fin < 0) fin = t.length; else fin += 2;
    sortie += m.slice(debut, fin);
    pos = fin;
  }
  return sortie;
}

// --------------------------------------------------------------------------------------- Entrée
/** Début de chaque ligne (positions), pour retrouver ligne et colonne d'un décalage. */
export function debutsDeLignes(t) {
  const debuts = [0];
  for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) debuts.push(i + 1);
  return debuts;
}

export function ligneColonne(debuts, decalage) {
  let a = 0; let b = debuts.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (debuts[m] <= decalage) a = m; else b = m - 1; }
  return { ligne: a + 1, colonne: decalage - debuts[a] + 1 };
}

/**
 * Analyse un texte. `coloration` : le résultat de `colorer` si on l'a déjà (évite de refaire le travail).
 * Retourne les problèmes triés par position, avec ligne et colonne.
 */
export function analyser(texte, langue, coloration = null) {
  let problemes = [];
  if (langue === 'json') problemes = analyserJson(texte);
  else if (langue === 'jsonc') {
    // JSON avec commentaires : on analyse le texte dont les commentaires (et les virgules finales, permises ici) sont remplacés par des espaces.
    const { tokens } = coloration ?? colorer(texte, langue);
    let sans = ''; let pos = 0;
    for (const j of tokens) if (j.t === 'commentaire') { sans += texte.slice(pos, j.d) + texte.slice(j.d, j.f).replace(/[^\n]/g, ' '); pos = j.f; }
    sans = sans + texte.slice(pos);
    const virgules = [];
    for (const r of sans.matchAll(/,(?=\s*[}\]])/g)) if (!tokens.some((j) => j.t === 'chaine' && j.d <= r.index && r.index < j.f)) virgules.push(r.index);
    sans = sans.replace(/,(\s*[}\]])/g, ' $1');
    problemes = analyserJson(sans);
    for (const d of virgules) problemes.push(creer('jsonc-virgule-finale', 'avertissement', d, d + 1));
    analyserNonTermines(texte, tokens.filter((j) => j.t === 'commentaire'), [], langue, problemes);
    commentairesAFaire(texte, tokens, problemes);
  } else if (LANGUES_ANALYSEES.has(langue)) {
    const { tokens, balises } = coloration ?? colorer(texte, langue);
    // Les contenus bruts du HTML (<script>, <style>) : la zone où les signes ont un sens.
    const brutes = [];
    if (langue === 'html') {
      for (let k = 0; k < balises.length; k++) {
        const b = balises[k];
        if (b.type === 'ouvre' && (b.nom === 'script' || b.nom === 'style') && b.ferme && !b.auto) {
          const fermante = balises.slice(k + 1).find((x) => x.type === 'ferme' && x.nom === b.nom);
          brutes.push({ d: b.f, f: fermante ? fermante.d : texte.length, nom: b.nom, attrs: b.attrs ?? [] });
        }
      }
    }
    analyserNonTermines(texte, tokens, brutes, langue, problemes);
    // Le préprocesseur (#if … #else …) peut faire écrire deux fois l'ouverture d'une même accolade : on ne vérifie pas les signes dans ce cas.
    const prepro = ['c', 'cpp', 'cs'].includes(langue) && /^[ \t]*#[ \t]*(else|elif)\b/m.test(texte);
    if (VERIFIE_LES_SIGNES.has(langue) && !prepro) analyserSignes(texte, tokens, 0, texte.length, problemes);
    if (langue === 'html') {
      for (const r of brutes) analyserSignes(texte, tokens, r.d, r.f, problemes);
      analyserHtml(texte, balises, problemes);
      analyserHtmlPlus(texte, balises, problemes);
    }
    // Analyses propres à chaque langage, sur le texte sans commentaires ni contenu des chaînes
    const m = masquer(texte, tokens);
    appliquerRegles(langue, langue === 'php' ? masquerHorsPhp(texte, m) : m, problemes, texte);
    affectationCondition(langue, m, problemes);
    commentairesAFaire(texte, tokens, problemes);
    if (langue === 'js' || langue === 'ts') analyserJsPlus(texte, m, problemes);
    else if (langue === 'py') analyserPython(texte, m, problemes);
    else if (langue === 'go') analyserGo(texte, m, problemes);
    else if (langue === 'rb') analyserRuby(m, problemes);
    else if (langue === 'lua') analyserLua(m, problemes);
    else if (langue === 'sh') analyserShell(m, problemes);
    else if (langue === 'sql') analyserSql(m, problemes);
    else if (langue === 'yaml') analyserYaml(texte, m, problemes);
    else if (langue === 'toml') analyserToml(texte, m, problemes);
    else if (langue === 'ini') analyserIni(texte, tokens, problemes);
    else if (langue === 'dockerfile') analyserDockerfile(m, problemes);
    else if (langue === 'make') analyserMakefile(m, problemes);
    else if (langue === 'xml') analyserXml(texte, m, balises, problemes);
    else if (langue === 'css') analyserCss(texte, m, problemes);
    else if (langue === 'md') analyserMarkdownPlus(texte, m, problemes);
    else if (langue === 'tex') { analyserLatex(texte, tokens, problemes); analyserLatexPlus(texte, m, tokens, problemes); }
    else if (langue === 'cmake') { analyserCmake(m, problemes); analyserCmakePlus(m, problemes); }
    else if (langue === 'objc') analyserObjc(m, problemes);
    else if (langue === 'hs') analyserHaskell(texte, m, tokens, problemes);
    else if (langue === 'ml') analyserOcaml(m, problemes);
    else if (langue === 'fs') analyserTabulations(texte, tokens, 'fs-tabulation', 'erreur', problemes);
    else if (langue === 'nim') { analyserTabulations(texte, tokens, 'nim-tabulation', 'erreur', problemes); affectationSansParentheses(m, problemes, ['if', 'elif', 'while']); }
    else if (langue === 'ex') analyserElixir(m, problemes);
    else if (langue === 'erl') analyserErlang(m, problemes);
    else if (langue === 'clj') analyserClojure(m, problemes);
    else if (langue === 'jl') { analyserJulia(m, problemes); affectationSansParentheses(m, problemes, ['if', 'elseif', 'while']); }
    else if (langue === 'pl') analyserPerl(texte, m, problemes);
    else if (langue === 'sol') analyserSolidity(texte, m, problemes);
    else if (langue === 'bat') analyserBatch(m, problemes);
    else if (langue === 'asm') analyserAsm(m, problemes);
    else if (langue === 'graphql') analyserGraphql(m, problemes);
    else if (langue === 'proto') analyserProto(texte, m, problemes);
    else if (langue === 'tf') analyserTerraform(texte, m, tokens, problemes);
    else if (langue === 'nix') analyserNix(m, problemes);
    else if (langue === 'vim') analyserVim(m, problemes);
    else if (langue === 'diff') analyserDiff(texte, problemes);
    else if (langue === 'ignore') analyserIgnore(texte, tokens, problemes);
  }
  // Syntaxe JavaScript lue par le moteur du navigateur : un second avis, seulement quand nos propres vérifications n'ont rien trouvé
  // (sinon les deux signaleraient la même faute). Aucun code n'est exécuté.
  if ((langue === 'js' || langue === 'html') && texte.length <= SYNTAXE_MAX && !problemes.some((p) => p.severite === 'erreur')) {
    const blocs = langue === 'js' ? [{ d: 0, f: texte.length }] : scriptsVerifiables(texte, coloration);
    for (const b of blocs) {
      const r = verifierSyntaxeJs(texte.slice(b.d, b.f));
      if (r) { problemes.push(creer('js-syntaxe', 'erreur', b.d + r.d, b.d + r.f, { message: r.message })); break; }
    }
  }
  problemes.sort((x, y) => x.d - y.d || x.f - y.f);
  if (problemes.length > MAX_DIAGNOSTICS) problemes = problemes.slice(0, MAX_DIAGNOSTICS);
  const debuts = debutsDeLignes(texte);
  for (const p of problemes) {
    p.d = Math.max(0, Math.min(p.d, texte.length));
    p.f = Math.max(p.d, Math.min(p.f, texte.length));
    Object.assign(p, ligneColonne(debuts, p.d));
  }
  return problemes;
}

/** Au-delà, le moteur n'est pas consulté (le texte est analysé à chaque pause de frappe). */
const SYNTAXE_MAX = 250000;
const TYPES_SCRIPT = new Set(['', 'module', 'text/javascript', 'application/javascript']);
/** Les scripts d'une page HTML que le moteur peut lire : sans « src », de type JavaScript. */
function scriptsVerifiables(texte, coloration) {
  const { balises } = coloration ?? colorer(texte, 'html');
  const sortie = [];
  for (let k = 0; k < balises.length; k++) {
    const b = balises[k];
    if (b.type !== 'ouvre' || b.nom !== 'script' || b.auto) continue;
    const attr = (nom) => (b.attrs ?? []).find((a) => a.nom === nom);
    if (attr('src') || !TYPES_SCRIPT.has((attr('type')?.valeur ?? '').trim().toLowerCase())) continue;
    const fermante = balises.slice(k + 1).find((x) => x.type === 'ferme' && x.nom === 'script');
    if (fermante) sortie.push({ d: b.f, f: fermante.d });
  }
  return sortie;
}

/** Les langues que l'on sait analyser. JSX et TSX ne le sont pas : leur texte mêle HTML et JavaScript (apostrophes, « < »…). */
export const LANGUES_ANALYSEES = new Set([
  'json', 'js', 'ts', 'css', 'scss', 'less', 'html', 'xml', 'md', 'yaml', 'toml', 'ini', 'py', 'rs', 'go', 'c', 'cpp', 'cs', 'java', 'kt', 'swift',
  'dart', 'php', 'rb', 'lua', 'sh', 'sql', 'dockerfile', 'make',
  // Ajoutés pour être au niveau de la version native : coloration, signes, textes non terminés ; LaTeX et CMake vérifient aussi leurs blocs.
  'jsonc', 'tex', 'objc', 'scala', 'groovy', 'zig', 'nim', 'hs', 'ml', 'fs', 'ex', 'erl', 'clj', 'jl', 'r', 'pl', 'sol', 'ps1', 'bat', 'asm',
  'graphql', 'proto', 'tf', 'nix', 'cmake', 'vim', 'diff', 'ignore',
]);
/** Les langues où l'on vérifie parenthèses, crochets et accolades (là où ces signes sont toujours appariés). */
const VERIFIE_LES_SIGNES = new Set(['js', 'ts', 'css', 'scss', 'less', ...Object.keys(DEFINITIONS).filter((k) => DEFINITIONS[k].signes)]);
