// Lecture et écriture de fichiers .zip, sans dépendance (méthodes « stockée » et « deflate »,
// la compression venant de CompressionStream / DecompressionStream du navigateur et de Node).
// Pas de Zip64 (archives de plus de 4 Go), pas de chiffrement : refusés avec un message clair.
//
// Une archive vient de l'extérieur : on ne lui fait jamais confiance (chemins avec « .. », fausses
// tailles, bombes de décompression, CRC faux).

import { LIMITES, ErreurDisque, normaliser } from './disque.js';

const encodeur = new TextEncoder();
const decodeur = new TextDecoder('utf-8', { fatal: false });

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(octets) {
  let c = 0xffffffff;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function lireFlux(flux) {
  const parties = [];
  let total = 0;
  const lecteur = flux.getReader();
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    parties.push(value);
    total += value.length;
  }
  const sortie = new Uint8Array(total);
  let pos = 0;
  for (const p of parties) { sortie.set(p, pos); pos += p.length; }
  return sortie;
}

async function transformer(octets, flux) {
  const ecrivain = flux.writable.getWriter();
  // On n'attend pas l'écriture avant de lire : le flux se bloquerait sinon (contre-pression).
  const ecriture = ecrivain.write(octets).then(() => ecrivain.close());
  const [sortie] = await Promise.all([lireFlux(flux.readable), ecriture]);
  return sortie;
}

/** Compresse en « deflate » brut (sans en-tête) : sert au zip et au gzip. */
export const compresser = (o) => transformer(o, new CompressionStream('deflate-raw'));

/** Décompresse en s'arrêtant dès que la taille annoncée est dépassée (bombe de décompression). */
export async function decompresser(octets, tailleAttendue) {
  const flux = new DecompressionStream('deflate-raw');
  const ecrivain = flux.writable.getWriter();
  const ecriture = ecrivain.write(octets).then(() => ecrivain.close()).catch(() => {});
  const lecteur = flux.readable.getReader();
  const parties = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      total += value.length;
      if (total > tailleAttendue) {
        await lecteur.cancel().catch(() => {});
        throw new ErreurDisque('zip', 'archive invalide : un fichier est plus gros que sa taille annoncée', { motif: 'taille-annoncee' });
      }
      parties.push(value);
    }
  } catch (e) {
    if (e instanceof ErreurDisque) throw e;
    throw new ErreurDisque('zip', 'archive invalide : données compressées abîmées', { motif: 'compression' });
  }
  await ecriture;
  const sortie = new Uint8Array(total);
  let pos = 0;
  for (const p of parties) { sortie.set(p, pos); pos += p.length; }
  return sortie;
}

function dateDos(ms) {
  const d = new Date(Math.max(ms || 0, Date.UTC(1980, 0, 1)));
  const date = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const heure = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  return { date, heure };
}

function msDeDos(date, heure) {
  const annee = 1980 + (date >> 9);
  const mois = ((date >> 5) & 15) - 1;
  const jour = date & 31;
  const t = Date.UTC(annee, Math.max(mois, 0), Math.max(jour, 1), heure >> 11, (heure >> 5) & 63, (heure & 31) * 2);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Crée une archive. `entrees` : [{ chemin: '/a/b.txt', type: 'fichier' | 'dossier', contenu, modifie }].
 * Les chemins sont écrits sans « / » initial ; un dossier se termine par « / ».
 * `infos` (tableau facultatif) reçoit, pour chaque entrée, { chemin, type, methode (0 stockée, 8 deflate), taille, compressee }.
 */
export async function creerZip(entrees, { compression = true, infos = null } = {}) {
  const morceaux = [];
  const centrale = [];
  let decalage = 0;
  const vue = (n) => new DataView(new ArrayBuffer(n));
  for (const e of entrees) {
    const dossier = e.type === 'dossier';
    const nom = encodeur.encode(e.chemin.replace(/^\/+/, '') + (dossier && !e.chemin.endsWith('/') ? '/' : ''));
    const brut = dossier ? new Uint8Array(0) : e.contenu;
    let donnees = brut;
    let methode = 0;
    if (!dossier && compression && brut.length > 0 && typeof CompressionStream !== 'undefined') {
      const c = await compresser(brut);
      if (c.length < brut.length) { donnees = c; methode = 8; }
    }
    infos?.push({ chemin: e.chemin, type: e.type, methode, taille: brut.length, compressee: donnees.length });
    const { date, heure } = dateDos(e.modifie);
    const crc = dossier ? 0 : crc32(brut);
    const local = vue(30);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, methode, true);
    local.setUint16(10, heure, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, donnees.length, true);
    local.setUint32(22, brut.length, true);
    local.setUint16(26, nom.length, true);
    local.setUint16(28, 0, true);
    morceaux.push(new Uint8Array(local.buffer), nom, donnees);
    const entete = vue(46);
    entete.setUint32(0, 0x02014b50, true);
    entete.setUint16(4, 20, true);
    entete.setUint16(6, 20, true);
    entete.setUint16(8, 0x0800, true);
    entete.setUint16(10, methode, true);
    entete.setUint16(12, heure, true);
    entete.setUint16(14, date, true);
    entete.setUint32(16, crc, true);
    entete.setUint32(20, donnees.length, true);
    entete.setUint32(24, brut.length, true);
    entete.setUint16(28, nom.length, true);
    entete.setUint32(38, dossier ? 0x10 : 0, true); // attribut « dossier » (MS-DOS)
    entete.setUint32(42, decalage, true);
    centrale.push(new Uint8Array(entete.buffer), nom);
    decalage += 30 + nom.length + donnees.length;
  }
  const tailleCentrale = centrale.reduce((s, p) => s + p.length, 0);
  const fin = vue(22);
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, entrees.length, true);
  fin.setUint16(10, entrees.length, true);
  fin.setUint32(12, tailleCentrale, true);
  fin.setUint32(16, decalage, true);
  const tout = [...morceaux, ...centrale, new Uint8Array(fin.buffer)];
  const sortie = new Uint8Array(tout.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of tout) { sortie.set(p, pos); pos += p.length; }
  return sortie;
}

/** Nettoie un nom d'entrée d'archive : null = à ignorer ; erreur si dangereux. */
function cheminSur(nomBrut) {
  const nom = nomBrut.replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(nom)) throw new ErreurDisque('zip', `archive refusée : chemin absolu « ${nomBrut} »`, { motif: 'chemin-absolu', nom: nomBrut });
  if (nom.split('/')[0] === '__MACOSX' || nom.endsWith('.DS_Store')) return null;
  try {
    const chemin = normaliser(nom);
    return chemin === '/' ? null : chemin;
  } catch (e) {
    if (e.code === 'interdit') throw new ErreurDisque('zip', `archive refusée : chemin dangereux « ${nomBrut} »`, { motif: 'chemin-dangereux', nom: nomBrut });
    throw new ErreurDisque('zip', `archive refusée : nom invalide « ${nomBrut} »`, { motif: 'nom-invalide', nom: nomBrut });
  }
}

/**
 * Lit une archive ; retourne [{ chemin, type, contenu, modifie, methode, compressee }] (méthode : 0 stockée, 8 deflate). Lance ErreurDisque('zip', …) si
 * elle est abîmée, trop grosse ou dangereuse.
 */
export async function lireZip(octets, limites = LIMITES) {
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const invalide = (m, motif, nom) => new ErreurDisque('zip', `archive invalide : ${m}`, { motif, nom });
  if (octets.length < 22) throw invalide('fichier trop court', 'trop-court');
  // Fin de l'annuaire central : on la cherche en partant de la fin (un commentaire peut la suivre).
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 22 - 65535); i--) {
    if (vue.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw invalide('ce n’est pas un fichier .zip', 'pas-zip');
  const nombre = vue.getUint16(fin + 10, true);
  const tailleCentrale = vue.getUint32(fin + 12, true);
  const debutCentrale = vue.getUint32(fin + 16, true);
  if (nombre === 0xffff || tailleCentrale === 0xffffffff || debutCentrale === 0xffffffff) {
    throw new ErreurDisque('zip', 'archive trop grosse (Zip64 non géré)', { motif: 'zip64' });
  }
  if (nombre > limites.nombre) throw new ErreurDisque('taille', 'trop de fichiers dans l’archive', { motif: 'nombre-archive' });
  if (debutCentrale + tailleCentrale > fin) throw invalide('annuaire central hors du fichier', 'annuaire');

  const entrees = [];
  const vus = new Set();
  let total = 0;
  let pos = debutCentrale;
  for (let i = 0; i < nombre; i++) {
    if (pos + 46 > octets.length || vue.getUint32(pos, true) !== 0x02014b50) throw invalide('annuaire central abîmé', 'annuaire');
    const drapeaux = vue.getUint16(pos + 8, true);
    const methode = vue.getUint16(pos + 10, true);
    const heure = vue.getUint16(pos + 12, true);
    const date = vue.getUint16(pos + 14, true);
    const crc = vue.getUint32(pos + 16, true);
    const compressee = vue.getUint32(pos + 20, true);
    const taille = vue.getUint32(pos + 24, true);
    const longNom = vue.getUint16(pos + 28, true);
    const longExtra = vue.getUint16(pos + 30, true);
    const longComm = vue.getUint16(pos + 32, true);
    const decalage = vue.getUint32(pos + 42, true);
    if (pos + 46 + longNom > octets.length) throw invalide('nom hors du fichier', 'annuaire');
    const nomBrut = decodeur.decode(octets.subarray(pos + 46, pos + 46 + longNom));
    pos += 46 + longNom + longExtra + longComm;

    if (drapeaux & 1) throw new ErreurDisque('zip', 'archive chiffrée : non prise en charge', { motif: 'chiffree' });
    const dossier = nomBrut.endsWith('/');
    const chemin = cheminSur(nomBrut);
    if (chemin === null) continue;
    if (vus.has(chemin)) throw invalide(`« ${nomBrut} » apparaît deux fois`, 'doublon', nomBrut);
    vus.add(chemin);
    if (dossier) { entrees.push({ chemin, type: 'dossier', contenu: null, modifie: msDeDos(date, heure) }); continue; }

    if (methode !== 0 && methode !== 8) throw new ErreurDisque('zip', `méthode de compression non prise en charge (${methode})`, { motif: 'methode', methode });
    if (taille > limites.octetsFichier) throw new ErreurDisque('taille', `fichier trop gros dans l’archive : ${nomBrut}`, { motif: 'fichier-archive', nom: nomBrut });
    total += taille;
    if (total > limites.octetsTotal) throw new ErreurDisque('taille', 'archive trop grosse une fois décompressée', { motif: 'total-archive' });
    if (decalage + 30 > octets.length || vue.getUint32(decalage, true) !== 0x04034b50) throw invalide(`en-tête de « ${nomBrut} » abîmé`, 'entete', nomBrut);
    const debut = decalage + 30 + vue.getUint16(decalage + 26, true) + vue.getUint16(decalage + 28, true);
    if (debut + compressee > octets.length) throw invalide(`données de « ${nomBrut} » hors du fichier`, 'entete', nomBrut);
    const donnees = octets.subarray(debut, debut + compressee);
    let contenu;
    if (methode === 0) {
      if (compressee !== taille) throw invalide(`tailles incohérentes pour « ${nomBrut} »`, 'tailles', nomBrut);
      contenu = donnees.slice();
    } else {
      contenu = taille === 0 ? new Uint8Array(0) : await decompresser(donnees, taille);
      if (contenu.length !== taille) throw invalide(`taille incohérente pour « ${nomBrut} »`, 'tailles', nomBrut);
    }
    if (crc32(contenu) !== crc) throw invalide(`contrôle d’intégrité (CRC) faux pour « ${nomBrut} »`, 'crc', nomBrut);
    entrees.push({ chemin, type: 'fichier', contenu, modifie: msDeDos(date, heure), methode, compressee });
  }
  return entrees;
}
