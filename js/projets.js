// Les projets de l'accueil. Un projet est un DOSSIER DE PREMIER NIVEAU du disque virtuel
// (« /mon-site »). Ce fichier ne touche pas à la page : fonctions pures, testées avec `node --test`.

import { joindre, problemeDeNom } from './disque.js';

/** Dossiers jamais copiés quand on ouvre un dossier de l'ordinateur (énormes et sans intérêt ici). */
export const DOSSIERS_IGNORES = new Set(['.git', 'node_modules']);

const JOUR = 24 * 3600 * 1000;

/**
 * La liste des projets, du plus récemment ouvert au moins récent (puis par nom).
 * @param meta  { nom: { ouvert: ms } } : les dates d'ouverture, gardées dans les réglages
 */
export function listerProjets(disque, meta = {}) {
  return disque.lister('/')
    .filter((n) => n.type === 'dossier' && !n.nom.startsWith('.')) // les dossiers cachés (dépôts d'exercice) ne sont pas des projets
    .map((n) => ({
      nom: n.nom,
      chemin: n.chemin,
      ouvert: Object.hasOwn(meta, n.nom) ? Number(meta[n.nom]?.ouvert) || 0 : 0,
      elements: disque.tout(n.chemin).length - 1,
      modifie: n.modifie,
    }))
    .sort((a, b) => b.ouvert - a.ouvert || a.nom.localeCompare(b.nom, 'fr', { numeric: true, sensitivity: 'base' }));
}

/** Garde les projets dont le nom contient la recherche (sans tenir compte des majuscules ni des accents). */
export function filtrerProjets(projets, recherche) {
  const simple = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const q = simple(recherche.trim());
  return q === '' ? projets : projets.filter((p) => simple(p.nom).includes(q));
}

/** « Ouvert aujourd'hui », « hier », « il y a N jours » (jours de calendrier, heure locale). */
export function texteOuverture(ms, maintenant, textes) {
  if (!ms) return textes.jamais;
  const jour = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const jours = Math.max(0, Math.round((jour(maintenant) - jour(ms)) / JOUR));
  if (jours === 0) return textes.aujourdhui;
  if (jours === 1) return textes.hier;
  return textes.jours(jours);
}

/** Deux teintes (0 à 359) tirées du nom : la vignette d'un projet garde toujours la même couleur. */
export function teintes(nom) {
  let h = 2166136261;
  for (const c of nom) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const a = h % 360;
  return [a, (a + 40 + ((h >>> 9) % 60)) % 360];
}

/** La lettre de la vignette : la première lettre ou le premier chiffre du nom, en majuscule. */
export function initiale(nom) {
  const m = nom.match(/[\p{L}\p{N}]/u);
  return (m ? m[0] : nom[0] ?? '?').toUpperCase();
}

/** Un nom de dossier libre à partir de `base` : « base », « base (2) »… */
export function nomLibre(disque, base, dossier = '/') {
  const propre = problemeDeNom(base) === null ? base : 'projet';
  if (!disque.existe(joindre(dossier, propre))) return propre;
  for (let i = 2; ; i++) if (!disque.existe(joindre(dossier, `${propre} (${i})`))) return `${propre} (${i})`;
}

/**
 * Transforme les fichiers d'un dossier choisi par l'utilisateur (`<input webkitdirectory>`) en entrées
 * à importer. Chaque fichier a `webkitRelativePath` (« dossier/sous/f.txt »), `arrayBuffer()`, `lastModified`.
 * Retourne { nom, entrees, ignores }.
 */
export async function entreesDepuisFichiers(fichiers) {
  const entrees = [];
  let nom = null;
  let ignores = 0;
  for (const f of fichiers) {
    const morceaux = String(f.webkitRelativePath || f.name).split('/').filter(Boolean);
    if (morceaux.length === 0) continue;
    if (nom === null) nom = morceaux.length > 1 ? morceaux[0] : null;
    const relatif = morceaux.length > 1 ? morceaux.slice(1) : morceaux;
    if (relatif.some((m) => DOSSIERS_IGNORES.has(m))) { ignores++; continue; }
    entrees.push({
      chemin: `/${relatif.join('/')}`,
      type: 'fichier',
      contenu: new Uint8Array(await f.arrayBuffer()),
      modifie: f.lastModified || 0,
    });
  }
  return { nom, entrees, ignores };
}
