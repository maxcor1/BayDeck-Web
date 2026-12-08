// Les codages de `basenc` (coreutils 9.12) : base64, base64url, base32, base32hex, base16, base2msbf, base2lsbf, z85.
// Fonctions pures (octets ↔ texte). Le décodage suit GNU : les octets complets sont écrits au fil de la lecture, puis une erreur « invalid input »
// dès qu'un caractère est hors alphabet, qu'un « = » est mal placé ou qu'un bloc final non rembourré n'est pas canonique (bits restants non nuls).

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const B32HEX = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const Z85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#';

/** Les paramètres de chaque codage : alphabet, bits par caractère, caractères par bloc, rembourrage « = », casse ignorée. */
export const CODAGES = {
  base64: { alphabet: B64, b: 6, bloc: 4, rembourre: true },
  base64url: { alphabet: B64URL, b: 6, bloc: 4, rembourre: true },
  base32: { alphabet: B32, b: 5, bloc: 8, rembourre: true },
  base32hex: { alphabet: B32HEX, b: 5, bloc: 8, rembourre: true },
  base16: { alphabet: '0123456789ABCDEF', b: 4, bloc: 2, rembourre: false, casse: true },
  base2msbf: { alphabet: '01', b: 1, bloc: 8, rembourre: false },
  base2lsbf: { alphabet: '01', b: 1, bloc: 8, rembourre: false, lsb: true },
  base58: { alphabet: B58 },
  z85: { alphabet: Z85 },
};

/** Encode des octets (sans retours à la ligne). `null` pour z85 quand la longueur n'est pas un multiple de 4. */
export function encoder(octets, genre) {
  const c = CODAGES[genre];
  if (genre === 'z85') {
    if (octets.length % 4 !== 0) return null;
    let s = '';
    for (let i = 0; i < octets.length; i += 4) {
      let v = ((octets[i] * 2 ** 24) + (octets[i + 1] << 16) + (octets[i + 2] << 8) + octets[i + 3]);
      const car = [];
      for (let k = 0; k < 5; k++) { car.unshift(Z85[v % 85]); v = Math.floor(v / 85); }
      s += car.join('');
    }
    return s;
  }
  if (genre === 'base58') {
    let zeros = 0; while (zeros < octets.length && octets[zeros] === 0) zeros++;
    let n = 0n; for (let i = zeros; i < octets.length; i++) n = (n << 8n) | BigInt(octets[i]);
    let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
    return '1'.repeat(zeros) + s;
  }
  if (genre === 'base16') { let s = ''; for (const x of octets) s += x.toString(16).toUpperCase().padStart(2, '0'); return s; }
  if (c.b === 1) { let s = ''; for (const x of octets) { const bits = x.toString(2).padStart(8, '0'); s += c.lsb ? [...bits].reverse().join('') : bits; } return s; }
  let s = ''; let bits = 0; let valeur = 0;
  for (const x of octets) {
    valeur = (valeur << 8) | x; bits += 8;
    while (bits >= c.b) { s += c.alphabet[(valeur >>> (bits - c.b)) & ((1 << c.b) - 1)]; bits -= c.b; }
    valeur &= (1 << bits) - 1;
  }
  if (bits > 0) s += c.alphabet[(valeur << (c.b - bits)) & ((1 << c.b) - 1)];
  while (s.length % c.bloc !== 0) s += '=';
  return s;
}

/**
 * Décode du texte. `ignorer` (-i) : les caractères hors alphabet sont sautés. Retourne `{ octets, ok }` ; en cas d'échec, `octets` contient ce qui a
 * été décodé avant l'erreur (GNU l'écrit avant d'afficher « invalid input »).
 */
export function decoder(texte, genre, ignorer = false) {
  if (genre === 'base58') {
    const sortie = []; let n = 0n; let zeros = 0; let debut = true; let ok = true;
    for (const car of texte.replace(/\n/g, '')) {
      const v = B58.indexOf(car);
      if (v < 0) { if (ignorer) continue; ok = false; break; }
      if (debut && v === 0) { zeros++; continue; }
      debut = false; n = n * 58n + BigInt(v);
    }
    const corps = []; while (n > 0n) { corps.unshift(Number(n & 255n)); n >>= 8n; }
    sortie.push(...new Array(zeros).fill(0), ...corps);
    return { octets: ok ? Uint8Array.from(sortie) : new Uint8Array(), ok }; // base58 : rien n'est écrit si l'entrée est invalide
  }
  if (genre === 'base32hex') {
    // GNU décode le base32hex en base32 standard : il traduit d'abord 0-9A-V en A-Z2-7 et laisse tout autre caractère tel quel
    // (si bien que W, X, Y et Z, qui ne sont pas dans l'alphabet hexadécimal étendu, passent comme dans l'alphabet standard).
    const hex = CODAGES.base32hex.alphabet;
    const utile = ignorer ? [...texte].filter((x) => x === '\n' || x === '=' || hex.includes(x)) : [...texte]; // -i : le tri se fait avant la traduction
    return decoder(utile.map((x) => { const i = hex.indexOf(x); return i < 0 ? x : B32[i]; }).join(''), 'base32', ignorer);
  }
  const c = CODAGES[genre];
  const sortie = [];
  const fin = (ok) => ({ octets: Uint8Array.from(sortie), ok });
  const t = texte.replace(/\n/g, '');
  if (genre === 'z85') {
    let groupe = [];
    for (const car of t) {
      const v = Z85.indexOf(car);
      if (v < 0) { if (ignorer) continue; return fin(false); }
      groupe.push(v);
      if (groupe.length === 5) {
        const n = groupe.reduce((a, x) => a * 85 + x, 0);
        if (n > 0xffffffff) return fin(false);
        sortie.push(Math.floor(n / 2 ** 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
        groupe = [];
      }
    }
    return fin(groupe.length === 0);
  }
  const table = new Map([...c.alphabet].map((x, i) => [x, i]));
  if (c.casse) for (const [x, i] of [...table]) table.set(x.toLowerCase(), i);
  const partiels = new Set();
  if (c.rembourre) for (let n = 1; n < c.bloc; n++) if ((n * c.b) % 8 < c.b && n * c.b >= 8) partiels.add(n);
  let bits = 0; let valeur = 0; let n = 0; let attendus = 0; // n : caractères de données du bloc ; attendus : « = » encore à lire
  let octetBits = c.b === 1 ? [] : null;
  let debutBloc = 0; // la taille de la sortie au début du bloc en cours
  let condamne = false;
  for (const car of t) {
    if (car === '=' && c.rembourre) {
      if (attendus === 0) {
        condamne = !partiels.has(n) || valeur !== 0; // rembourrage au mauvais endroit : l'échec n'est signalé qu'à la fin du bloc
        if (condamne && c.bloc === 4) return fin(false);
        attendus = c.bloc - n;
      }
      attendus--;
      if (attendus === 0) { if (condamne) return fin(false); n = 0; bits = 0; valeur = 0; debutBloc = sortie.length; }
      continue;
    }
    const v = table.get(car);
    if (v === undefined) { if (ignorer) continue; return fin(false); }
    if (attendus > 0) return fin(false);
    if (octetBits) { // base2 : huit chiffres font un octet
      octetBits.push(v);
      if (octetBits.length === 8) { const b = c.lsb ? octetBits.reverse() : octetBits; sortie.push(parseInt(b.join(''), 2)); octetBits = []; }
      continue;
    }
    valeur = (valeur << c.b) | v; bits += c.b; n++;
    if (bits >= 8) { sortie.push((valeur >>> (bits - 8)) & 255); bits -= 8; valeur &= (1 << bits) - 1; }
    if (n === c.bloc) { n = 0; debutBloc = sortie.length; if (bits !== 0 || valeur !== 0) return fin(false); }
  }
  if (octetBits) return fin(octetBits.length === 0);
  if (attendus > 0) { if (c.bloc === 8) sortie.length = debutBloc; return fin(false); }
  if (n === 0) return fin(true);
  if (!c.rembourre) return fin(false);
  return fin(partiels.has(n) && valeur === 0);
}
