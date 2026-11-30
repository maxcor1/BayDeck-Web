// La recherche dans le texte : trouver, remplacer, parcourir un projet. Fonctions pures (sans page),
// testées avec `node --test`. Pas d'expressions régulières ni de « mots entiers » dans cette version
// (décision du cahier des charges) : on cherche le texte tel quel, avec ou sans distinction de la casse.

import { decoder } from './texte.js';
import { creerIgnoreur } from './gitignore.js';

export const MAX_OCCURRENCES = 3000;

/** Le texte en minuscules, avec la correspondance des positions si la longueur change (ex. « İ »). */
function minuscules(texte) {
  const bas = texte.toLowerCase();
  if (bas.length === texte.length) return { bas, carte: null };
  let s = '';
  const carte = [];
  let idx = 0;
  for (const c of texte) {
    const l = c.toLowerCase();
    for (let k = 0; k < l.length; k++) carte.push(idx);
    s += l;
    idx += c.length;
  }
  carte.push(texte.length);
  return { bas: s, carte };
}

/**
 * Les occurrences de `requete` dans `texte` : [{ d, f }], de gauche à droite, sans chevauchement.
 * Une requête vide ne trouve rien.
 */
export function trouver(texte, requete, { casse = false, max = MAX_OCCURRENCES } = {}) {
  if (requete === '' || texte === '') return [];
  const sortie = [];
  if (casse) {
    for (let i = texte.indexOf(requete); i !== -1 && sortie.length < max; i = texte.indexOf(requete, i + requete.length)) {
      sortie.push({ d: i, f: i + requete.length });
    }
    return sortie;
  }
  const { bas, carte } = minuscules(texte);
  const q = requete.toLowerCase();
  if (q === '') return [];
  for (let i = bas.indexOf(q); i !== -1 && sortie.length < max; i = bas.indexOf(q, i + q.length)) {
    if (carte === null) { sortie.push({ d: i, f: i + q.length }); continue; }
    if (i > 0 && carte[i] === carte[i - 1]) continue; // au milieu d'une lettre dont la minuscule est plus longue
    let j = i + q.length;
    while (j < carte.length - 1 && carte[j] === carte[j - 1]) j++;
    sortie.push({ d: carte[i], f: carte[j] });
  }
  return sortie;
}

/**
 * Remplace les occurrences données (triées, sans chevauchement) : retourne la plus petite zone à remplacer
 * ({ de, a, par }) pour que l'éditeur n'ait qu'UN changement (donc une seule étape d'annulation), et le texte obtenu.
 */
export function appliquer(texte, occurrences, remplacement) {
  if (occurrences.length === 0) return { de: 0, a: 0, par: '', texte, n: 0 };
  const de = occurrences[0].d;
  const a = occurrences.at(-1).f;
  let par = '';
  let pos = de;
  for (const o of occurrences) { par += texte.slice(pos, o.d) + remplacement; pos = o.f; }
  return { de, a, par, texte: texte.slice(0, de) + par + texte.slice(a), n: occurrences.length };
}

/** Enrichit des occurrences avec leur ligne, leur colonne et un aperçu de la ligne autour. */
export function decrire(texte, occurrences, largeur = 80) {
  let ligne = 1;
  let debutLigne = 0;
  let curseur = 0;
  return occurrences.map((o) => {
    for (let i = texte.indexOf('\n', curseur); i !== -1 && i < o.d; i = texte.indexOf('\n', i + 1)) { ligne++; debutLigne = i + 1; }
    curseur = o.d;
    let finLigne = texte.indexOf('\n', o.d);
    if (finLigne === -1) finLigne = texte.length;
    const de = Math.max(debutLigne, o.d - largeur);
    const a = Math.min(finLigne, Math.max(o.f, o.d) + largeur);
    return {
      ...o, ligne, colonne: o.d - debutLigne + 1,
      avant: (de > debutLigne ? '…' : '') + texte.slice(de, o.d).replace(/^\s+/, ''),
      trouve: texte.slice(o.d, Math.min(o.f, a)),
      apres: texte.slice(Math.min(o.f, a), a) + (a < finLigne ? '…' : ''),
    };
  });
}

/** Un chemin est « caché » si l'un de ses éléments commence par un point (relatif à la racine du projet). */
export const estCache = (relatif) => relatif.split('/').some((m) => m.startsWith('.'));

/**
 * Cherche dans tous les fichiers texte d'un projet.
 * @param disque   le disque virtuel (`fichiers(racine)`, `lire`, `lireTexte`)
 * @param racine   le dossier du projet (« /mon-site »)
 * @param ouverts  Map chemin → texte actuel des fichiers ouverts dans l'éditeur (modifications non enregistrées comprises)
 * @returns { fichiers: [{ chemin, relatif, occurrences }], total, tronque, ignores }
 */
export function rechercherProjet({ disque, racine, requete, casse = false, cache = false, ignorer = true, ouverts = new Map() }) {
  const sortie = { fichiers: [], total: 0, tronque: false };
  if (requete === '') return sortie;
  const prefixe = `${racine}/`;
  const tous = disque.fichiers(racine).sort((a, b) => (a.chemin < b.chemin ? -1 : 1));
  const ignoreur = ignorer
    ? creerIgnoreur(tous.filter((f) => f.chemin.endsWith('/.gitignore')).map((f) => ({
      dossier: f.chemin.slice(prefixe.length, -'.gitignore'.length).replace(/\/$/, ''),
      texte: ouverts.get(f.chemin) ?? disque.lireTexte(f.chemin),
    })))
    : () => false;
  for (const f of tous) {
    const relatif = f.chemin.slice(prefixe.length);
    if (!cache && estCache(relatif)) continue;
    if (ignorer && ignoreur(relatif, false)) continue;
    let texte = ouverts.get(f.chemin);
    if (texte === undefined) {
      const lu = decoder(disque.lire(f.chemin));
      if (lu.binaire) continue;
      texte = lu.texte;
    }
    const restant = MAX_OCCURRENCES - sortie.total;
    const trouvees = trouver(texte, requete, { casse, max: restant });
    if (trouvees.length === 0) continue;
    sortie.fichiers.push({ chemin: f.chemin, relatif, occurrences: decrire(texte, trouvees) });
    sortie.total += trouvees.length;
    if (sortie.total >= MAX_OCCURRENCES) { sortie.tronque = true; break; }
  }
  return sortie;
}
