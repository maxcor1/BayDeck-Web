// Fonctions de hachage que le navigateur ne fournit pas (SHA-224, BLAKE2b) ; MD5 est dans shell-commandes-fichiers.js, SHA-1/256/384/512 viennent de crypto.subtle.
// Vérifiées contre les vrais outils (sha224sum, b2sum) dans tests/shell-sommes.test.js.

const hex = (octets) => [...octets].map((x) => x.toString(16).padStart(2, '0')).join('');

// ------------------------------------------------------------------------------------------------ SHA-224 (SHA-256 avec un autre départ, tronqué à 224 bits)
const PREMIERS = (() => { const p = []; for (let n = 2; p.length < 64; n++) if (p.every((q) => n % q)) p.push(n); return p; })();
const K256 = PREMIERS.map((p) => Math.floor((Math.cbrt(p) % 1) * 2 ** 32) >>> 0);
const IV224 = [0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4];
const IV256 = PREMIERS.slice(0, 8).map((p) => Math.floor((Math.sqrt(p) % 1) * 2 ** 32) >>> 0);

/** Le cœur de SHA-256 (exporté pour comparer avec crypto.subtle) ; `depart` : les 8 mots de départ. Retourne les 8 mots finaux. */
export function sha2Mots(octets, depart) {
  const n = octets.length;
  const total = Math.ceil((n + 9) / 64) * 64;
  const buf = new Uint8Array(total); buf.set(octets); buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 4, (n * 8) >>> 0); dv.setUint32(total - 8, Math.floor((n * 8) / 2 ** 32));
  const h = depart.slice(); const w = new Uint32Array(64);
  const rot = (x, k) => (x >>> k) | (x << (32 - k));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3); const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0; h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return h;
}
export const departSha256 = IV256;
const motsEnHex = (mots) => mots.map((x) => x.toString(16).padStart(8, '0')).join('');
export const sha224 = (octets) => motsEnHex(sha2Mots(octets, IV224).slice(0, 7));

// ------------------------------------------------------------------------------------------------ BLAKE2b (RFC 7693), sortie de 1 à 64 octets, sans clé
const M64 = (1n << 64n) - 1n;
const IV_B = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n, 0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
const SIGMA = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3], [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8], [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13], [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11], [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10], [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0]];
const rotd = (x, k) => ((x >> BigInt(k)) | (x << BigInt(64 - k))) & M64;

export function blake2b(octets, sortieOctets = 64) {
  const h = IV_B.slice(); h[0] ^= 0x01010000n ^ BigInt(sortieOctets);
  const n = octets.length; const blocs = Math.max(1, Math.ceil(n / 128));
  const v = new Array(16); const m = new Array(16);
  for (let b = 0; b < blocs; b++) {
    const dernier = b === blocs - 1; const debut = b * 128;
    const bloc = new Uint8Array(128); bloc.set(octets.subarray(debut, Math.min(n, debut + 128)));
    const dv = new DataView(bloc.buffer);
    for (let i = 0; i < 16; i++) m[i] = dv.getBigUint64(i * 8, true);
    for (let i = 0; i < 8; i++) { v[i] = h[i]; v[i + 8] = IV_B[i]; }
    v[12] ^= BigInt(dernier ? n : debut + 128); // compteur d'octets traités (seuls les 64 bits bas servent ici)
    if (dernier) v[14] ^= M64;
    const G = (a, b2, c, d, x, y) => {
      v[a] = (v[a] + v[b2] + x) & M64; v[d] = rotd(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & M64; v[b2] = rotd(v[b2] ^ v[c], 24);
      v[a] = (v[a] + v[b2] + y) & M64; v[d] = rotd(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & M64; v[b2] = rotd(v[b2] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]); G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]); G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const sortie = new Uint8Array(64); const dv = new DataView(sortie.buffer);
  for (let i = 0; i < 8; i++) dv.setBigUint64(i * 8, h[i], true);
  return hex(sortie.subarray(0, sortieOctets));
}
