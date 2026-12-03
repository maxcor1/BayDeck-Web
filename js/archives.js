// Archives « gzip » et « tar » : lecture et écriture d'octets, sans dépendance (la compression vient de CompressionStream /
// DecompressionStream du navigateur et de Node, comme pour le zip). Aucune page web ici : testé avec `node --test`.
// Une archive vient de l'extérieur : on ne lui fait jamais confiance (fausses tailles, bombes de décompression, sommes fausses).
//
// Pas pris en charge : bzip2, xz, zstd ; gzip à plusieurs « membres » collés ; tar avec liens, fichiers spéciaux ou fichiers creux
// (ils sont signalés et ignorés à la lecture, jamais créés).

import { crc32, compresser, decompresser } from './zip.js';
import { LIMITES } from './disque.js';

const encodeur = new TextEncoder();
const decodeur = new TextDecoder('utf-8', { fatal: false });

/** Erreur d'archive : `code` ∈ gzip-pas, gzip-abime, gzip-methode, gzip-crc, gzip-taille, trop-gros, tar-pas, tar-abime, tar-somme, tar-coupe. */
export class ErreurArchive extends Error {
  constructor(code, detail = '') { super(code); this.name = 'ErreurArchive'; this.code = code; this.detail = detail; }
}

// ------------------------------------------------------------------------------------------------------------ gzip
export const estGzip = (octets) => octets.length >= 2 && octets[0] === 0x1f && octets[1] === 0x8b;

/** Lit l'en-tête d'un gzip : { debut (début des données), nom, modifie (ms) } ; lance ErreurArchive s'il est faux. */
function enteteGzip(octets) {
  if (!estGzip(octets) || octets.length < 18) throw new ErreurArchive('gzip-pas');
  if (octets[2] !== 8) throw new ErreurArchive('gzip-methode', String(octets[2]));
  const drapeaux = octets[3];
  if (drapeaux & 0xe0) throw new ErreurArchive('gzip-abime');
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const modifie = vue.getUint32(4, true) * 1000;
  let pos = 10;
  if (drapeaux & 4) { if (pos + 2 > octets.length) throw new ErreurArchive('gzip-abime'); pos += 2 + vue.getUint16(pos, true); }
  let nom = null;
  const chaine = () => {
    const f = octets.indexOf(0, pos);
    if (f < 0) throw new ErreurArchive('gzip-abime');
    const t = decodeur.decode(octets.subarray(pos, f));
    pos = f + 1;
    return t;
  };
  if (drapeaux & 8) nom = chaine();
  if (drapeaux & 16) chaine();
  if (drapeaux & 2) pos += 2;
  if (pos > octets.length - 8) throw new ErreurArchive('gzip-abime');
  return { debut: pos, nom, modifie, vue };
}

/** Compresse en gzip (en-tête avec le nom et la date, comme `gzip`). `nom` : nom d'origine du fichier (facultatif). */
export async function gzip(octets, { nom = null, modifie = 0 } = {}) {
  const nomOctets = nom ? encodeur.encode(nom.replace(/^.*\//, '')) : null;
  const entete = new Uint8Array(10 + (nomOctets ? nomOctets.length + 1 : 0));
  entete.set([0x1f, 0x8b, 8, nomOctets ? 8 : 0]);
  new DataView(entete.buffer).setUint32(4, Math.floor((modifie || 0) / 1000) >>> 0, true);
  entete[9] = 3; // système : Unix
  if (nomOctets) entete.set(nomOctets, 10);
  const donnees = octets.length === 0 ? new Uint8Array([3, 0]) : await compresser(octets); // « 3, 0 » : le flux deflate vide
  const fin = new DataView(new ArrayBuffer(8));
  fin.setUint32(0, crc32(octets), true);
  fin.setUint32(4, octets.length >>> 0, true);
  const sortie = new Uint8Array(entete.length + donnees.length + 8);
  sortie.set(entete); sortie.set(donnees, entete.length); sortie.set(new Uint8Array(fin.buffer), entete.length + donnees.length);
  return sortie;
}

/** Décompresse un gzip : { contenu, nom, modifie }. `max` : taille décompressée au-delà de laquelle on refuse (bombe). */
export async function gunzip(octets, { max = LIMITES.octetsFichier } = {}) {
  const { debut, nom, modifie, vue } = enteteGzip(octets);
  const crc = vue.getUint32(octets.length - 8, true);
  const taille = vue.getUint32(octets.length - 4, true);
  if (taille > max) throw new ErreurArchive('trop-gros');
  let contenu;
  if (taille === 0) contenu = new Uint8Array(0);
  else {
    try { contenu = await decompresser(octets.subarray(debut, octets.length - 8), taille); } catch { throw new ErreurArchive('gzip-abime'); }
  }
  if (contenu.length !== taille) throw new ErreurArchive('gzip-taille');
  if (crc32(contenu) !== crc) throw new ErreurArchive('gzip-crc');
  return { contenu, nom, modifie };
}

/** Pour `gzip -l` : { nom, modifie, compresse (octets du fichier .gz), taille (octets décompressés), crc } sans rien décompresser. */
export function infoGzip(octets) {
  const { nom, modifie, vue } = enteteGzip(octets);
  return { nom, modifie, compresse: octets.length, taille: vue.getUint32(octets.length - 4, true), crc: vue.getUint32(octets.length - 8, true) };
}

// ------------------------------------------------------------------------------------------------------------- tar
const BLOC = 512;

const octal = (n, longueur) => `${Math.max(0, Math.floor(n)).toString(8).padStart(longueur - 1, '0')}\0`;

function ecrireTexte(bloc, pos, longueur, texte) {
  const o = encodeur.encode(texte);
  bloc.set(o.subarray(0, longueur), pos);
}

/** Coupe un nom trop long en { prefixe, nom } pour l'en-tête « ustar » (nom ≤ 100 octets, préfixe ≤ 155) ; null si impossible. */
function couperNom(nom) {
  const o = encodeur.encode(nom);
  if (o.length <= 100) return { prefixe: '', nom };
  for (let i = nom.length - 1; i > 0; i--) {
    if (nom[i] !== '/') continue;
    const p = encodeur.encode(nom.slice(0, i)); const n = encodeur.encode(nom.slice(i + 1));
    if (p.length <= 155 && n.length > 0 && n.length <= 100) return { prefixe: nom.slice(0, i), nom: nom.slice(i + 1) };
  }
  return null;
}

function enteteTar({ nom, prefixe = '', mode, taille, modifie, type, utilisateur }) {
  const b = new Uint8Array(BLOC);
  ecrireTexte(b, 0, 100, nom);
  ecrireTexte(b, 100, 8, octal(mode, 8));
  ecrireTexte(b, 108, 8, octal(1000, 8));
  ecrireTexte(b, 116, 8, octal(1000, 8));
  ecrireTexte(b, 124, 12, octal(taille, 12));
  ecrireTexte(b, 136, 12, octal(Math.floor((modifie || 0) / 1000), 12));
  b.fill(0x20, 148, 156); // la somme se calcule avec des espaces à sa place
  b[156] = type.charCodeAt(0);
  ecrireTexte(b, 257, 6, 'ustar\0');
  ecrireTexte(b, 263, 2, '00');
  ecrireTexte(b, 265, 32, utilisateur);
  ecrireTexte(b, 297, 32, utilisateur);
  ecrireTexte(b, 345, 155, prefixe);
  let somme = 0;
  for (const x of b) somme += x;
  ecrireTexte(b, 148, 8, `${somme.toString(8).padStart(6, '0')}\0 `);
  return b;
}

const bourrage = (n) => new Uint8Array((BLOC - (n % BLOC)) % BLOC);

/** Un enregistrement PAX « longueur clé=valeur\n » (la longueur compte ses propres chiffres). */
function enregistrementPax(cle, valeur) {
  const corps = encodeur.encode(` ${cle}=${valeur}\n`);
  let l = corps.length + 1;
  while (String(l).length + corps.length !== l) l = String(l).length + corps.length;
  return encodeur.encode(`${l} ${cle}=${valeur}\n`);
}

/**
 * Crée une archive tar (format « ustar », noms longs en PAX, comme GNU tar : l'archive est complétée à 10 Ko).
 * `entrees` : [{ chemin (sans « / » initial), type: 'fichier' | 'dossier', contenu, modifie (ms), mode? }].
 */
export function creerTar(entrees, { utilisateur = 'dev' } = {}) {
  const morceaux = [];
  for (const e of entrees) {
    const dossier = e.type === 'dossier';
    const nom = e.chemin.replace(/\/+$/, '') + (dossier ? '/' : '');
    const contenu = dossier ? new Uint8Array(0) : e.contenu;
    const mode = e.mode ?? (dossier ? 0o755 : 0o644);
    let coupe = couperNom(nom);
    if (!coupe) {
      const pax = enregistrementPax('path', nom);
      morceaux.push(enteteTar({ nom: 'PaxHeader/pax', mode: 0o644, taille: pax.length, modifie: e.modifie, type: 'x', utilisateur }), pax, bourrage(pax.length));
      coupe = { prefixe: '', nom: encodeur.encode(nom).length > 100 ? decodeur.decode(encodeur.encode(nom).subarray(0, 100)) : nom };
    }
    morceaux.push(enteteTar({ ...coupe, mode, taille: contenu.length, modifie: e.modifie, type: dossier ? '5' : '0', utilisateur }));
    if (!dossier) morceaux.push(contenu, bourrage(contenu.length));
  }
  morceaux.push(new Uint8Array(BLOC * 2));
  let total = morceaux.reduce((s, p) => s + p.length, 0);
  const reste = (10240 - (total % 10240)) % 10240;
  if (reste > 0) { morceaux.push(new Uint8Array(reste)); total += reste; }
  const sortie = new Uint8Array(total);
  let pos = 0;
  for (const p of morceaux) { sortie.set(p, pos); pos += p.length; }
  return sortie;
}

function lireOctal(bloc, pos, longueur) {
  if (bloc[pos] & 0x80) { // base 256 (fichiers énormes) : tout est refusé plus loin, on ne garde que « très gros »
    let v = 0;
    for (let i = pos + 1; i < pos + longueur; i++) v = v * 256 + bloc[i];
    return v;
  }
  const t = decodeur.decode(bloc.subarray(pos, pos + longueur)).replace(/\0.*$/s, '').trim();
  if (t === '') return 0;
  if (!/^[0-7]+$/.test(t)) return Number.NaN;
  return parseInt(t, 8);
}

const texteBloc = (bloc, pos, longueur) => decodeur.decode(bloc.subarray(pos, pos + longueur)).replace(/\0.*$/s, '');

function lirePax(donnees) {
  const r = {};
  let pos = 0;
  while (pos < donnees.length) {
    const sp = donnees.indexOf(0x20, pos);
    if (sp < 0) break;
    const l = Number(decodeur.decode(donnees.subarray(pos, sp)));
    if (!Number.isInteger(l) || l <= sp - pos + 1 || pos + l > donnees.length) break;
    const t = decodeur.decode(donnees.subarray(sp + 1, pos + l - 1));
    const eg = t.indexOf('=');
    if (eg > 0) r[t.slice(0, eg)] = t.slice(eg + 1);
    pos += l;
  }
  return r;
}

/**
 * Lit une archive tar. Retourne [{ chemin (tel quel dans l'archive), type: 'fichier' | 'dossier' | 'lien' | 'autre', contenu, modifie (ms),
 * mode, utilisateur, groupe, cible (pour un lien) }]. Lance ErreurArchive si elle est abîmée ou trop grosse.
 */
export function lireTar(octets, limites = LIMITES) {
  const entrees = [];
  let pos = 0;
  let total = 0;
  let nomLong = null; let cibleLongue = null; let pax = {};
  while (pos + BLOC <= octets.length) {
    const bloc = octets.subarray(pos, pos + BLOC);
    if (bloc.every((x) => x === 0)) break;
    let somme = 0; let sommeSignee = 0;
    for (let i = 0; i < BLOC; i++) {
      const x = i >= 148 && i < 156 ? 0x20 : bloc[i];
      somme += x; sommeSignee += x > 127 ? x - 256 : x;
    }
    const attendue = lireOctal(bloc, 148, 8);
    if (!(attendue === somme || attendue === sommeSignee)) throw new ErreurArchive(entrees.length === 0 && pos === 0 ? 'tar-pas' : 'tar-somme');
    const taille = pax.size !== undefined ? Number(pax.size) : lireOctal(bloc, 124, 12);
    if (!Number.isFinite(taille) || taille < 0) throw new ErreurArchive('tar-abime');
    const typeFlag = bloc[156] === 0 ? '0' : String.fromCharCode(bloc[156]);
    const donneesTaille = ['0', '7', 'L', 'K', 'x', 'g'].includes(typeFlag) ? taille : 0;
    if (donneesTaille > limites.octetsFichier) throw new ErreurArchive('trop-gros');
    const debut = pos + BLOC;
    const fin = debut + donneesTaille;
    if (fin > octets.length) throw new ErreurArchive('tar-coupe');
    const donnees = octets.subarray(debut, fin);
    pos = debut + Math.ceil(donneesTaille / BLOC) * BLOC;
    if (pos > octets.length) throw new ErreurArchive('tar-coupe');
    if (typeFlag === 'L') { nomLong = decodeur.decode(donnees).replace(/\0.*$/s, ''); continue; }
    if (typeFlag === 'K') { cibleLongue = decodeur.decode(donnees).replace(/\0.*$/s, ''); continue; }
    if (typeFlag === 'x') { pax = { ...pax, ...lirePax(donnees) }; continue; }
    if (typeFlag === 'g') continue;
    const ustar = texteBloc(bloc, 257, 5) === 'ustar';
    const prefixe = ustar ? texteBloc(bloc, 345, 155) : '';
    const nomBrut = texteBloc(bloc, 0, 100);
    let chemin = nomLong ?? pax.path ?? (prefixe ? `${prefixe}/${nomBrut}` : nomBrut);
    const modifie = (pax.mtime !== undefined ? Number(pax.mtime) : lireOctal(bloc, 136, 12)) * 1000;
    const mode = lireOctal(bloc, 100, 8);
    let type = typeFlag === '5' || (typeFlag === '0' && chemin.endsWith('/')) ? 'dossier' : (typeFlag === '0' || typeFlag === '7') ? 'fichier' : (typeFlag === '1' || typeFlag === '2') ? 'lien' : 'autre';
    if (type === 'dossier') chemin = chemin.replace(/\/+$/, '') || '/';
    const cible = type === 'lien' ? (cibleLongue ?? pax.linkpath ?? texteBloc(bloc, 157, 100)) : null;
    nomLong = null; cibleLongue = null; pax = {};
    if (entrees.length >= limites.nombre) throw new ErreurArchive('trop-gros');
    if (type === 'fichier') { total += donnees.length; if (total > limites.octetsTotal) throw new ErreurArchive('trop-gros'); }
    entrees.push({
      chemin, type, contenu: type === 'fichier' ? donnees.slice() : null, modifie: Number.isFinite(modifie) ? modifie : 0, mode: Number.isFinite(mode) ? mode : 0,
      utilisateur: texteBloc(bloc, 265, 32), groupe: texteBloc(bloc, 297, 32), cible,
    });
  }
  if (entrees.length === 0 && octets.length > 0 && !(octets.length >= BLOC && octets.subarray(0, BLOC).every((x) => x === 0))) throw new ErreurArchive('tar-pas');
  return entrees;
}
