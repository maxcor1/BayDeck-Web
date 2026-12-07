// `wc` comme GNU coreutils 9.12 : options (-c -m -l -w -L et noms longs), comptage en caractères UTF-8, largeur des colonnes.
import { largeurPointDeCode, estEspaceWc } from './shell-largeur.js';

const LONGUES = { bytes: 'c', chars: 'm', lines: 'l', words: 'w', 'max-line-length': 'L', total: 'total', 'files0-from': 'files0' };
const QUAND = ['auto', 'always', 'only', 'never'];

/**
 * Lit les arguments de `wc`. Retourne `{ colonnes, total, fichiers }` ou `{ erreur }` (l'option fautive, avec ses tirets).
 * `files0` : le fichier (ou « - ») d'où lire les noms séparés par des NUL, ou `null`. `colonnes` : les colonnes à afficher dans l'ordre de GNU wc (l, w, m, c, L) ; sans option : lignes, mots, octets.
 */
export function analyserOptionsWc(args) {
  const choisies = new Set(); const fichiers = []; let total = 'auto'; let fin = false; let files0 = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { fichiers.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...reste] = a.slice(2).split('=');
      const exact = Object.keys(LONGUES).includes(nom) ? [nom] : [];
      const candidats = exact.length ? exact : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      if (nom === '' || candidats.length !== 1) return { erreur: a };
      const lettre = LONGUES[candidats[0]];
      if (lettre === 'files0') { const v = reste.length ? reste.join('=') : args[++i]; if (v === undefined) return { erreur: `option '--files0-from' requires an argument`, texte: true }; files0 = v; continue; }
      if (lettre !== 'total') { if (reste.length) return { erreur: a }; choisies.add(lettre); continue; }
      const valeur = reste.length ? reste.join('=') : args[++i]; // --total demande une valeur : « --total=only » ou « --total only »
      const quand = QUAND.filter((q) => q === valeur);
      if (quand.length !== 1) return { erreur: `--total=${valeur ?? ''}` };
      total = quand[0];
      continue;
    }
    for (const c of a.slice(1)) { if (!'lwcmL'.includes(c)) return { erreur: `-${c}` }; choisies.add(c); }
  }
  const colonnes = choisies.size === 0 ? ['l', 'w', 'c'] : ['l', 'w', 'm', 'c', 'L'].filter((k) => choisies.has(k));
  return { colonnes, total, fichiers, files0 };
}

/** Compte un texte : lignes (`l`), mots (`w`), caractères (`m`), octets (`c`) et la plus longue ligne affichée (`L`). */
export function compterTexte(texte, octets = null) {
  let l = 0; let w = 0; let m = 0; let enMot = false; let pos = 0; let maxi = 0;
  for (const car of texte) {
    const cp = car.codePointAt(0);
    m++;
    if (cp === 10) { l++; enMot = false; if (pos > maxi) maxi = pos; pos = 0; continue; }
    if (cp === 9) { pos += 8 - (pos % 8); enMot = false; continue; }
    if (cp === 13 || cp === 12) { if (pos > maxi) maxi = pos; pos = 0; enMot = false; continue; }
    pos += largeurPointDeCode(cp); // une espace compte dans la largeur de la ligne, un caractère invisible compte 0
    if (estEspaceWc(cp)) enMot = false; // tout le reste, même non imprimable, fait partie d'un mot
    else if (!enMot) { enMot = true; w++; }
  }
  if (pos > maxi) maxi = pos;
  return { l, w, m, c: octets ?? new TextEncoder().encode(texte).length, L: maxi };
}

/** Largeur des nombres comme GNU wc : le nombre de chiffres de la taille totale des fichiers ordinaires, au moins 1, et au moins 7 si une entrée n'en est pas un (tube, dossier, périphérique). */
export function largeurColonnes(nbColonnes, entrees) {
  if (nbColonnes === 1 && entrees.length <= 1) return 1;
  let minimum = 1; let somme = 0;
  for (const e of entrees) {
    if (e.taille === null) minimum = 7; else if (e.taille !== undefined) somme += e.taille;
  }
  return Math.max(minimum, String(somme).length);
}

/**
 * Met en forme les lignes de résultat. `lignes` : `{ nom, compte }` ; `tailles` : une par opérande (nombre = fichier ordinaire,
 * `null` = tube, dossier ou entrée standard non fichier, `undefined` = introuvable).
 */
export function formaterWc({ colonnes, total, lignes, tailles, nbOperandes }) {
  const largeur = largeurColonnes(colonnes.length, tailles.map((t) => ({ taille: t })));
  const somme = { l: 0, w: 0, m: 0, c: 0, L: 0 };
  for (const { compte } of lignes) {
    for (const k of 'lwmc') somme[k] += compte[k];
    somme.L = Math.max(somme.L, compte.L);
  }
  const ecrire = (compte, nom) => `${colonnes.map((k) => String(compte[k]).padStart(largeur)).join(' ')}${nom === '' ? '' : ` ${nom}`}\n`;
  let sortie = '';
  const avecTotal = total === 'always' || total === 'only' || (total === 'auto' && nbOperandes > 1);
  if (total !== 'only') for (const { nom, compte } of lignes) sortie += ecrire(compte, nom);
  if (avecTotal) sortie += ecrire(somme, total === 'only' ? '' : 'total');
  return sortie;
}
