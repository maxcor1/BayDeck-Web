// Vérification d'un paquet Git (« pack ») reçu d'un serveur AVANT de le confier à la bibliothèque Git.
//
// Problème (audit du 11 décembre 2026) : un dépôt piégé peut contenir un objet de quelques centaines de Mo qui tient dans quelques Ko
// une fois compressé (bombe de décompression). La bibliothèque le décompresse en entier en mémoire (400 Mo : 1,7 Go de mémoire) avant
// que les limites du disque virtuel puissent le refuser. Ici on parcourt le paquet SANS rien stocker : on lit la taille annoncée de
// chaque objet, on décompte les octets que la compression produirait vraiment (en s'arrêtant dès que la taille annoncée est dépassée),
// et on refuse tout paquet dont un objet, un delta (taille du résultat), ou le total dépasse ce que le disque virtuel pourrait garder.
import { LIMITES } from './disque.js';

export class ErreurPaquet extends Error {
  /** @param code 'tropGros' (au-delà des limites) ou 'invalide' (paquet incohérent) */
  constructor(code, message) { super(message); this.name = 'ErreurPaquet'; this.code = code === 'tropGros' ? 'GitTropGros' : 'GitPaquetInvalide'; }
}

const BASE_LONGUEUR = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const BITS_LONGUEUR = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BASE_DISTANCE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const BITS_DISTANCE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDRE_LONGUEURS = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const invalide = (quoi) => new ErreurPaquet('invalide', `paquet invalide : ${quoi}`);

/** Un code de Huffman canonique (méthode de « puff », l'implémentation de référence de zlib). */
function construire(longueurs, n) {
  const nombre = new Uint16Array(16);
  for (let i = 0; i < n; i++) nombre[longueurs[i]]++;
  const decalage = new Uint16Array(16);
  for (let l = 1; l < 15; l++) decalage[l + 1] = decalage[l] + nombre[l];
  const symbole = new Uint16Array(n);
  for (let i = 0; i < n; i++) if (longueurs[i] !== 0) symbole[decalage[longueurs[i]]++] = i;
  return { nombre, symbole };
}
let fixeLit = null; let fixeDist = null;
function tablesFixes() {
  if (fixeLit === null) {
    const l = new Uint8Array(288); l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
    fixeLit = construire(l, 288);
    fixeDist = construire(new Uint8Array(30).fill(5), 30);
  }
  return [fixeLit, fixeDist];
}

/**
 * Décompte les octets d'un flux zlib (RFC 1950) commençant à `debut`, sans les garder (sauf les `prefixe` premiers).
 * S'arrête avec une erreur dès que la sortie dépasse `plafond`.
 * @returns { sortie: nombre d'octets décompressés, fin: position après le flux, debut: les premiers octets }
 */
export function compterZlib(octets, debut, { plafond, prefixe = 0 }) {
  let pos = debut + 2; let tampon = 0; let nbBits = 0; let sortie = 0;
  const entete = octets[debut] * 256 + octets[debut + 1];
  if (debut + 2 > octets.length || (octets[debut] & 15) !== 8 || entete % 31 !== 0 || (octets[debut + 1] & 32) !== 0) throw invalide('en-tête zlib');
  const tete = new Uint8Array(prefixe);
  const bits = (n) => {
    while (nbBits < n) { if (pos >= octets.length) throw invalide('données coupées'); tampon |= octets[pos++] << nbBits; nbBits += 8; }
    const v = tampon & ((1 << n) - 1); tampon >>>= n; nbBits -= n; return v;
  };
  const decoder = (h) => {
    let code = 0; let premier = 0; let index = 0;
    for (let l = 1; l <= 15; l++) {
      code |= bits(1);
      const n = h.nombre[l];
      if (code - n < premier) return h.symbole[index + (code - premier)];
      index += n; premier += n; premier <<= 1; code <<= 1;
    }
    throw invalide('code de Huffman');
  };
  const ajouter = (n) => { sortie += n; if (sortie > plafond) throw new ErreurPaquet('tropGros', `un objet décompressé dépasse ${Math.round(plafond / 1048576)} Mo`); };
  let dernier;
  do {
    dernier = bits(1);
    const type = bits(2);
    if (type === 0) {
      tampon = 0; nbBits = 0;
      if (pos + 4 > octets.length) throw invalide('bloc non compressé coupé');
      const len = octets[pos] | (octets[pos + 1] << 8);
      if ((len ^ 0xffff) !== (octets[pos + 2] | (octets[pos + 3] << 8))) throw invalide('bloc non compressé');
      pos += 4;
      if (pos + len > octets.length) throw invalide('bloc non compressé coupé');
      for (let k = 0; k < len && sortie + k < prefixe; k++) tete[sortie + k] = octets[pos + k];
      pos += len; ajouter(len);
    } else if (type === 1 || type === 2) {
      let lit; let dist;
      if (type === 1) [lit, dist] = tablesFixes();
      else {
        const nlit = bits(5) + 257; const ndist = bits(5) + 1; const ncode = bits(4) + 4;
        if (nlit > 286 || ndist > 30) throw invalide('tables de Huffman');
        const lc = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) lc[ORDRE_LONGUEURS[i]] = bits(3);
        const hc = construire(lc, 19);
        const l = new Uint8Array(nlit + ndist);
        for (let i = 0; i < nlit + ndist;) {
          const s = decoder(hc);
          if (s < 16) l[i++] = s;
          else {
            let prec = 0; let rep;
            if (s === 16) { if (i === 0) throw invalide('répétition sans précédent'); prec = l[i - 1]; rep = 3 + bits(2); } else if (s === 17) rep = 3 + bits(3); else rep = 11 + bits(7);
            if (i + rep > nlit + ndist) throw invalide('longueurs trop nombreuses');
            while (rep--) l[i++] = prec;
          }
        }
        lit = construire(l.subarray(0, nlit), nlit); dist = construire(l.subarray(nlit), ndist);
      }
      for (;;) {
        const s = decoder(lit);
        if (s < 256) { if (sortie < prefixe) tete[sortie] = s; ajouter(1); } else if (s === 256) break;
        else {
          const i = s - 257;
          if (i >= 29) throw invalide('symbole de longueur');
          const longueur = BASE_LONGUEUR[i] + bits(BITS_LONGUEUR[i]);
          const d = decoder(dist);
          if (d >= 30) throw invalide('symbole de distance');
          const distance = BASE_DISTANCE[d] + bits(BITS_DISTANCE[d]);
          if (distance > sortie) throw invalide('distance trop grande');
          for (let k = 0; k < longueur && sortie + k < prefixe; k++) tete[sortie + k] = tete[sortie + k - distance];
          ajouter(longueur);
        }
      }
    } else throw invalide('type de bloc');
  } while (dernier === 0);
  if (pos + 4 > octets.length) throw invalide('somme de contrôle coupée');
  return { sortie, fin: pos + 4, debut: tete };
}

/** Un entier codé sur 7 bits par octet (poids faible d'abord) lu dans `tete` à partir de `i` : [valeur, position suivante]. */
function varint(tete, i) {
  let v = 0; let decalage = 0;
  for (;;) {
    if (i >= tete.length) throw invalide('en-tête de delta coupé');
    const c = tete[i++]; v += (c & 0x7f) * 2 ** decalage; decalage += 7;
    if ((c & 0x80) === 0) return [v, i];
    if (decalage > 49) throw invalide('entier trop grand');
  }
}

/**
 * Parcourt un paquet Git entier et refuse (ErreurPaquet) ce que le disque virtuel ne pourrait de toute façon pas garder.
 * `plafondObjet` : taille maximale d'un objet (ou du résultat d'un delta) ; `plafondTotal` : somme de toutes les tailles.
 * @returns { objets, total }
 */
export async function verifierPaquet(octets, { plafondObjet = LIMITES.octetsFichier + 1048576, plafondTotal = 5 * LIMITES.octetsTotal, nombreMax = 4 * LIMITES.nombre } = {}) {
  if (octets.length < 32 || octets[0] !== 0x50 || octets[1] !== 0x41 || octets[2] !== 0x43 || octets[3] !== 0x4b) throw invalide('pas un paquet');
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  const version = vue.getUint32(4);
  const nombre = vue.getUint32(8);
  if (version !== 2 && version !== 3) throw invalide(`version ${version}`);
  if (nombre > nombreMax) throw new ErreurPaquet('tropGros', `trop d'objets (${nombre})`);
  let pos = 12; let total = 0; let dernierePause = Date.now();
  for (let n = 0; n < nombre; n++) {
    if (pos >= octets.length - 20) throw invalide('paquet coupé');
    let c = octets[pos++];
    const genre = (c >> 4) & 7;
    let taille = c & 15; let decalage = 4;
    while (c & 0x80) { if (pos >= octets.length) throw invalide('paquet coupé'); c = octets[pos++]; taille += (c & 0x7f) * 2 ** decalage; decalage += 7; if (decalage > 60) throw invalide('taille d’objet'); }
    if (genre === 0 || genre === 5) throw invalide(`type d'objet ${genre}`);
    if (genre === 6) { do { if (pos >= octets.length) throw invalide('paquet coupé'); c = octets[pos++]; } while (c & 0x80); } else if (genre === 7) pos += 20;
    if (taille > plafondObjet) throw new ErreurPaquet('tropGros', `un objet annonce ${Math.round(taille / 1048576)} Mo`);
    const delta = genre === 6 || genre === 7;
    const r = compterZlib(octets, pos, { plafond: taille, prefixe: delta ? 24 : 0 });
    if (r.sortie !== taille) throw invalide('taille annoncée différente de la taille réelle');
    pos = r.fin;
    total += taille;
    if (delta) { // la taille du résultat est dans l'en-tête du delta : un petit delta peut annoncer des Go
      const [, i] = varint(r.debut, 0);
      const [cible] = varint(r.debut, i);
      if (cible > plafondObjet) throw new ErreurPaquet('tropGros', `un delta reconstruit un objet de ${Math.round(cible / 1048576)} Mo`);
      total += cible;
    }
    if (total > plafondTotal) throw new ErreurPaquet('tropGros', `le paquet contient plus de ${Math.round(plafondTotal / 1048576)} Mo de données`);
    if (Date.now() - dernierePause > 40) { await new Promise((fini) => setTimeout(fini, 0)); dernierePause = Date.now(); } // la page reste réactive
  }
  return { objets: nombre, total };
}

/** Le paquet contenu dans la réponse d'un `git-upload-pack` (lignes « pkt-line » avec canal 1 = données), ou null s'il n'y en a pas. */
export function extrairePaquet(reponse) {
  const morceaux = []; let p = 0; const n = reponse.length;
  while (p + 4 <= n) {
    const entete = String.fromCharCode(reponse[p], reponse[p + 1], reponse[p + 2], reponse[p + 3]);
    if (!/^[0-9a-f]{4}$/.test(entete)) break;
    const longueur = parseInt(entete, 16);
    if (longueur === 0) { p += 4; continue; }
    if (longueur < 4 || p + longueur > n) throw invalide('ligne de protocole coupée');
    if (reponse[p + 4] === 1) morceaux.push(reponse.subarray(p + 5, p + longueur));
    p += longueur;
  }
  if (morceaux.length === 0) return reponse[p] === 0x50 && reponse[p + 1] === 0x41 ? reponse.subarray(p) : null; // sans « side-band » : le paquet suit
  const paquet = new Uint8Array(morceaux.reduce((s, m) => s + m.length, 0));
  let o = 0; for (const m of morceaux) { paquet.set(m, o); o += m.length; }
  return paquet;
}
