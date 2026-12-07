// `od` comme GNU coreutils 9.12 : affiche des octets en octal, hexadécimal, décimal, caractères, nombres à virgule.
// Les nombres à virgule de 16 octets (-t fL) sont des « long double » x87 de 80 bits, convertis en décimal exactement (BigInt).

const NOMS_ASCII = ['nul', 'soh', 'stx', 'etx', 'eot', 'enq', 'ack', 'bel', 'bs', 'ht', 'nl', 'vt', 'ff', 'cr', 'so', 'si', 'dle', 'dc1', 'dc2', 'dc3', 'dc4', 'nak', 'syn', 'etb', 'can', 'em', 'sub', 'esc', 'fs', 'gs', 'rs', 'us', 'sp'];
const ECHAPPES_C = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };
const LARGEURS = { d: { 1: 4, 2: 6, 4: 11, 8: 20 }, u: { 1: 3, 2: 5, 4: 10, 8: 20 }, o: { 1: 3, 2: 6, 4: 11, 8: 22 }, x: { 1: 2, 2: 4, 4: 8, 8: 16 }, f: { 4: 15, 8: 24, 16: 29 } };
const TAILLES_LETTRES = { C: 1, S: 2, I: 4, L: 8 };
const COURTS = { a: 'a', b: 'o1', c: 'c', d: 'u2', f: 'fF', h: 'x2', i: 'dI', l: 'dL', o: 'o2', s: 'd2', x: 'x2' };
const LONGUES = { 'address-radix': 'A', endian: 'endian', format: 't', 'output-duplicates': 'v', 'read-bytes': 'N', 'skip-bytes': 'j', width: 'w', strings: 'S', traditional: 'trad' };
const UNITES = { b: 512, k: 1024, K: 1024, m: 1048576, M: 1048576, G: 1073741824, g: 1073741824 };

/** `-j 2k`, `-N 0x10`, `-j 010` : un nombre (décimal, 0x… ou octal) suivi d'une unité b, k, m ou G ; `null` si invalide. */
export function nombreOd(texte) {
  const m = /^(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)([bkKmMgG]?)$/.exec(texte);
  if (!m) return null;
  const base = /^0[xX]/.test(m[1]) ? Number.parseInt(m[1], 16) : m[1].length > 1 && m[1][0] === '0' ? Number.parseInt(m[1], 8) : Number(m[1]);
  return base * (m[2] ? UNITES[m[2]] : 1);
}

/** Un décalage à l'ancienne : « +8. » (décimal), « 0x10 » (hexadécimal), « 10 » (octal), suffixe « b » : fois 512 ; `null` si ce n'en est pas un. */
export function ancienDecalage(texte) {
  let s = texte.startsWith('+') ? texte.slice(1) : texte;
  if (/^0[xX]/.test(s)) return /^0[xX][0-9a-fA-F]+$/.test(s) ? Number.parseInt(s.slice(2), 16) : null;
  let decimal = false; let fois = 1;
  for (let k = 0; k < 2; k++) {
    if (s.endsWith('.') && !decimal) { decimal = true; s = s.slice(0, -1); } else if (s.endsWith('b') && fois === 1) { fois = 512; s = s.slice(0, -1); }
  }
  if (!(decimal ? /^[0-9]+$/ : /^[0-7]+$/).test(s)) return null;
  return Number.parseInt(s, decimal ? 10 : 8) * fois;
}

/** Une ou plusieurs descriptions de `-t` collées (« x1z », « dIc ») ; retourne la liste `{ genre, taille, z }` ou `null` si invalide. */
export function analyserTypes(texte) {
  const specs = []; let i = 0;
  while (i < texte.length) {
    const g = texte[i++];
    if (g === 'a' || g === 'c') { specs.push({ genre: g, taille: 1, z: false }); }
    else if ('doux'.includes(g) || g === 'f') {
      let taille = g === 'f' ? 8 : 4;
      if (/[0-9]/.test(texte[i] ?? '')) { taille = Number(/^[0-9]+/.exec(texte.slice(i))[0]); i += String(taille).length; }
      else if (g !== 'f' && TAILLES_LETTRES[texte[i]]) taille = TAILLES_LETTRES[texte[i++]];
      else if (g === 'f' && 'FDL'.includes(texte[i] ?? ' ')) taille = { F: 4, D: 8, L: 16 }[texte[i++]];
      if (!LARGEURS[g][taille]) return null;
      specs.push({ genre: g, taille, z: false });
    } else return null;
    if (texte[i] === 'z') { specs.at(-1).z = true; i++; }
  }
  return specs.length === 0 ? null : specs;
}

/**
 * Lit les arguments de `od`. Retourne `{ erreur }` (message court) ou `{ specs, radix, saut, longueur, largeur, tout, gros, fichiers }`.
 */
export function analyserOptionsOd(args) {
  const o = { specs: [], radix: 'o', saut: 0, longueur: null, largeur: null, tout: false, gros: false, fichiers: [], chaines: null, traditionnel: false, etiquette: null };
  let fin = false;
  const appliquer = (cle, v) => {
    if (cle === 'v') { o.tout = true; return null; }
    if (cle === 'A') { if (v.length !== 1 || !'doxn'.includes(v)) return `invalid output address radix '${v}'; it must be one character from [doxn]`; o.radix = v; return null; }
    if (cle === 'j') { const n = nombreOd(v); if (n === null) return `invalid -j argument '${v}'`; o.saut = n; return null; }
    if (cle === 'S') { const n = nombreOd(v); if (n === null) return `invalid -S argument ‘${v}’`; o.chaines = n; return null; }
    if (cle === 'N') { const n = nombreOd(v); if (n === null) return `invalid -N argument '${v}'`; o.longueur = n; return null; }
    if (cle === 'w') { const n = v === '' ? 32 : nombreOd(v); if (n === null || n <= 0) return `invalid -w argument '${v}'`; o.largeur = n; return null; }
    if (cle === 'endian') { if (v !== 'big' && v !== 'little') return `invalid argument '${v}' for '--endian'`; o.gros = v === 'big'; return null; }
    const specs = analyserTypes(v); // cle === 't'
    if (specs === null) return `invalid type string '${v}'`;
    o.specs.push(...specs); return null;
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { o.fichiers.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...reste] = a.slice(2).split('=');
      const exact = nom in LONGUES ? [nom] : [];
      const candidats = exact.length ? exact : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      if (nom === '' || candidats.length !== 1) return { erreur: `unrecognized option '${a}'`, option: a };
      const cle = LONGUES[candidats[0]];
      if (cle === 'v' || cle === 'trad') { if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: a }; if (cle === 'v') o.tout = true; else o.traditionnel = true; continue; }
      if (cle === 'S') { const e = appliquer('S', reste.length ? reste.join('=') : '3'); if (e) return { erreur: e }; continue; } // --strings : l'argument est facultatif (3 par défaut)
      let v = reste.length ? reste.join('=') : undefined;
      if (v === undefined && cle !== 'w') v = args[++i];
      if (v === undefined && cle !== 'w') return { erreur: `option '--${candidats[0]}' requires an argument`, option: a };
      const e = appliquer(cle, v ?? '');
      if (e) return { erreur: e };
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k];
      if (c === 'v') { o.tout = true; continue; }
      if (COURTS[c]) { o.specs.push(...analyserTypes(COURTS[c])); continue; }
      if (c === 'w') { const e = appliquer('w', a.slice(k + 1)); if (e) return { erreur: e }; break; } // « -w » seul : 32, « -w8 » : la valeur est collée
      if ('AjNtS'.includes(c)) {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { erreur: `option requires an argument -- '${c}'`, option: `-${c}` };
        const e = appliquer(c, v);
        if (e) return { erreur: e };
        break;
      }
      return { erreur: `invalid option -- '${c}'`, option: `-${c}` };
    }
  }
  if (o.chaines !== null && o.specs.length > 0) return { erreur: 'no type may be specified when dumping strings' };
  if (o.traditionnel) { // od [options] [fichier] [[+]décalage[.][b] [[+]étiquette[.][b]]] : la forme ancienne
    const f = o.fichiers; const parse = ancienDecalage;
    const extra = () => ({ erreur: `extra operand ‘${f[1]}’`, suite: ['compatibility mode supports at most one file'], aide: true });
    if (f.length === 1) { const a = parse(f[0]); if (a !== null) { o.saut = a; o.fichiers = []; } }
    else if (f.length === 2) {
      const a = parse(f[0]); const b = parse(f[1]);
      if (a !== null && b !== null) { o.saut = a; o.etiquette = b; o.fichiers = []; } else if (b !== null) { o.saut = b; o.fichiers = [f[0]]; } else return extra();
    } else if (f.length === 3) {
      const a = parse(f[1]); const b = parse(f[2]);
      if (a === null || b === null) return extra();
      o.saut = a; o.etiquette = b; o.fichiers = [f[0]];
    } else if (f.length > 3) return extra();
  }
  if (o.specs.length === 0) o.specs.push({ genre: 'o', taille: 2, z: false });
  return o;
}

/** Le texte d'un nombre à virgule comme `%.Ng` du C (au plus `p` chiffres significatifs, exposant à deux chiffres au moins). */
export function formaterG(x, p) {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf';
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const [mant, ex] = x.toExponential(p - 1).split('e'); const exp = Number(ex);
  const sansZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  if (exp < -4 || exp >= p) return `${sansZeros(mant)}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  return sansZeros(x.toFixed(Math.max(0, p - 1 - exp)));
}

/** Un nombre à virgule avec le moins de chiffres qui permettent de le relire à l'identique (jusqu'à 9 pour 4 octets, 17 pour 8), comme le fait GNU od. */
export function plusCourt(v, simple) {
  if (!Number.isFinite(v)) return formaterG(v, 6);
  const minimum = simple ? 1.1754943508222875e-38 : 2.2250738585072014e-308; // comme GNU (ftoastr) : on essaie à partir de FLT_DIG / DBL_DIG chiffres (« 2000 », pas « 2e+03 »), sauf pour un nombre dénormalisé
  for (let p = Math.abs(v) < minimum ? 1 : (simple ? 6 : 15); p < (simple ? 9 : 17); p++) {
    const s = formaterG(v, p);
    if ((simple ? Math.fround(Number(s)) : Number(s)) === v) return s;
  }
  return formaterG(v, simple ? 9 : 17);
}

const DIX = (k) => 10n ** BigInt(k);
/** Le nombre exact m × 2^e2 arrondi à `p` chiffres significatifs (moitié au pair) : `{ q, d }`, `q` est l'entier de p chiffres et `d` l'exposant décimal du premier. */
function arrondirDecimal(m, e2, p) {
  const num = e2 >= 0 ? m << BigInt(e2) : m; const den = e2 >= 0 ? 1n : 1n << BigInt(-e2);
  let d = Math.floor((num.toString(2).length - den.toString(2).length) * 0.30102999566398114);
  for (;;) {
    const k = d - p + 1; const n = k >= 0 ? num : num * DIX(-k); const dd = k >= 0 ? den * DIX(k) : den;
    let q = n / dd;
    if (q >= DIX(p)) { d++; continue; }
    if (q < DIX(p - 1)) { d--; continue; }
    const r2 = (n % dd) * 2n;
    if (r2 > dd || (r2 === dd && (q & 1n) === 1n)) q += 1n;
    if (q === DIX(p)) return { q: DIX(p - 1), d: d + 1 };
    return { q, d };
  }
}
/** Le décimal `q × 10^(d-p+1)` se relit-il comme le long double m × 2^e2 (arrondi au plus proche, égalité au pair) ? `bas` : l'écart sous la valeur est moitié moindre. */
function seRelit(q, d, p, m, e2, bas) {
  const num = e2 >= 0 ? m << BigInt(e2) : m; const den = e2 >= 0 ? 1n : 1n << BigInt(-e2);
  const k = d - p + 1; const sn = k >= 0 ? q * DIX(k) : q; const sd = k >= 0 ? 1n : DIX(-k);
  const diff = sn * den - num * sd; const dessous = diff < 0n;
  let gauche = (dessous ? -diff : diff) * 2n; if (dessous && bas) gauche *= 2n;
  let droite = sd * den; if (e2 >= 0) droite <<= BigInt(e2); else gauche <<= BigInt(-e2);
  return gauche < droite || (gauche === droite && (m & 1n) === 0n);
}
/** Les 16 octets d'un « long double » x87 (mantisse de 64 bits avec bit entier, puis signe et exposant sur 15 bits) → texte comme `%Lg` au plus court qui se relit. */
export function formaterLongDouble(b16, gros) {
  const o = gros ? [...b16].reverse() : [...b16];
  let m = 0n; for (let i = 7; i >= 0; i--) m = (m << 8n) | BigInt(o[i]);
  const se = o[8] | (o[9] << 8); const neg = (se & 0x8000) !== 0; const e = se & 0x7fff; const s = neg ? '-' : '';
  const entier = (m >> 63n) === 1n;
  // « pseudo-dénormalisé » (exposant nul et bit entier à 1) : la bibliothèque C ignore le bit entier et la relecture ne retrouve jamais la même valeur, donc 21 chiffres ;
  // si le reste est nul, le x87 le charge comme le plus petit nombre normal
  const pseudo = e === 0 && entier;
  if (pseudo && (m & ((1n << 63n) - 1n)) !== 0n) m &= (1n << 63n) - 1n;
  if (e === 0x7fff) return entier && (m & ((1n << 63n) - 1n)) === 0n ? `${s}inf` : `${s}nan`;
  if (e !== 0 && !entier) return `${s}nan`; // « non normalisé » : le x87 moderne le refuse
  if (m === 0n) return `${s}0`;
  const e2 = (e === 0 ? 1 : e) - 16383 - 63; const bas = m === (1n << 63n) && e > 1;
  for (let p = pseudo && m !== (1n << 63n) ? 21 : e === 0 && !entier ? 1 : 18; p <= 21; p++) { // comme GNU (ftoastr) : à partir de LDBL_DIG = 18 chiffres sauf pour un dénormalisé
    const { q, d } = arrondirDecimal(m, e2, p);
    if (p < 21 && !seRelit(q, d, p, m, e2, bas)) continue;
    const ch = q.toString(); const sans = (x) => (x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x);
    if (d < -4 || d >= p) return `${s}${sans(ch.length > 1 ? `${ch[0]}.${ch.slice(1)}` : ch)}e${d < 0 ? '-' : '+'}${String(Math.abs(d)).padStart(2, '0')}`;
    return `${s}${sans(d >= 0 ? `${ch.slice(0, d + 1)}.${ch.slice(d + 1)}` : `0.${'0'.repeat(-d - 1)}${ch}`)}`;
  }
  return `${s}0`;
}

/** La valeur de chaque champ d'un bloc, déjà mise en forme (sans largeur). `octets` : le bloc, complété de zéros au multiple de la taille. */
function champs(spec, octets, gros) {
  const { genre, taille } = spec; const sortie = [];
  if (genre === 'a') for (const b of octets) { const c = b & 127; sortie.push(c <= 32 ? NOMS_ASCII[c] : c === 127 ? 'del' : String.fromCharCode(c)); }
  else if (genre === 'c') for (const b of octets) sortie.push(b in ECHAPPES_C ? ECHAPPES_C[b] : b >= 32 && b < 127 ? String.fromCharCode(b) : b.toString(8).padStart(3, '0'));
  else {
    const vue = new DataView(octets.buffer, octets.byteOffset, octets.length);
    for (let i = 0; i + taille <= octets.length; i += taille) {
      if (genre === 'f' && taille === 16) { sortie.push(formaterLongDouble(octets.subarray(i, i + 16), gros)); continue; }
      if (genre === 'f') { const v = taille === 4 ? vue.getFloat32(i, !gros) : vue.getFloat64(i, !gros); sortie.push(plusCourt(v, taille === 4)); continue; }
      let n = 0n; for (let k = 0; k < taille; k++) n = (n << 8n) | BigInt(octets[gros ? i + k : i + taille - 1 - k]);
      if (genre === 'd') n = BigInt.asIntN(taille * 8, n);
      sortie.push(n.toString(genre === 'o' ? 8 : genre === 'x' ? 16 : 10).padStart(genre === 'o' || genre === 'x' ? LARGEURS[genre][taille] : 0, '0'));
    }
  }
  return sortie;
}

const largeurDe = (s) => (s.genre === 'a' || s.genre === 'c' ? 3 : LARGEURS[s.genre][s.taille]);
const ppcm = (a, b) => { let x = a; let y = b; while (y) [x, y] = [y, x % y]; return (a / x) * b; };

/** `od -S N` : les suites d'au moins N caractères imprimables (ASCII 32 à 126) terminées par un octet nul, chacune sur une ligne précédée de son adresse. */
export function chainesOd(octets, o, debut = 0, limite = false) { // `limite` : les octets s'arrêtent à la limite de -N (une suite en cours est alors affichée)
  const min = o.chaines; const n = octets.length; let sortie = ''; let i = 0;
  const imprimable = (c) => c >= 32 && c < 127;
  const adresse = (a) => (o.radix === 'n' ? '' : `${a.toString(o.radix === 'd' ? 10 : o.radix === 'x' ? 16 : 8).padStart(o.radix === 'x' ? 6 : 7, '0')} `);
  for (;;) {
    let j = i; let bon = true;
    for (let k = 0; k < min && bon; k++) { if (j >= n) return sortie; if (!imprimable(octets[j++])) bon = false; }
    if (!bon) { i = j; continue; }
    for (;;) {
      if (j >= n) { if (limite) sortie += `${adresse(debut + i)}${String.fromCharCode(...octets.subarray(i, j))}\n`; return sortie; }
      const c = octets[j++];
      if (c === 0) break;
      if (!imprimable(c)) { bon = false; break; }
    }
    if (!bon) { i = j; continue; }
    sortie += `${adresse(debut + i)}${String.fromCharCode(...octets.subarray(i, j - 1))}\n`; i = j;
  }
}

/** Met en forme tous les octets : `{ sortie, avertissement }`. `debut` : le décalage du premier octet affiché (`-j`). */
export function formaterOd(octets, o, debut = 0) {
  const specs = o.specs; let avertissement = '';
  const lcm = specs.reduce((m, s) => ppcm(m, s.taille), 1);
  let bloc = Math.max(16, lcm) - (Math.max(16, lcm) % lcm);
  if (o.largeur !== null) {
    if (o.largeur % lcm !== 0) avertissement = `warning: invalid width ${o.largeur}; using ${lcm} instead`;
    bloc = o.largeur % lcm === 0 ? o.largeur : lcm;
  }
  const largeurAdresse = o.radix === 'n' ? 0 : o.radix === 'x' ? 6 : 7;
  const adresseSeule = (n) => (o.radix === 'n' ? '' : n.toString(o.radix === 'd' ? 10 : o.radix === 'x' ? 16 : 8).padStart(largeurAdresse, '0'));
  const adresse = (n) => (o.etiquette === null || o.radix === 'n' ? adresseSeule(n) : `${adresseSeule(n)} (${adresseSeule(o.etiquette + n - debut)})`); // forme ancienne : « adresse (étiquette) »
  // Les formats ont des largeurs de bloc différentes : tous sont étirés à la largeur du plus large, et le champ i d'un format finit à la
  // colonne ceil(largeur × (i + 1) / nombre de champs), ce qui répartit le surplus comme le fait GNU od.
  const maxi = Math.max(...specs.map((s) => (largeurDe(s) + 1) * (bloc / s.taille)));
  const fin = (s, i) => Math.ceil((maxi * (i + 1)) / (bloc / s.taille));
  let sortie = ''; let precedent = null; let etoile = false;
  for (let pos = 0; pos < octets.length; pos += bloc) {
    const n = Math.min(bloc, octets.length - pos);
    const morceau = octets.subarray(pos, pos + n);
    if (!o.tout && precedent !== null && n === bloc && precedent.length === bloc && morceau.every((b, i) => b === precedent[i])) {
      if (!etoile) { sortie += '*\n'; etoile = true; }
      continue;
    }
    etoile = false; precedent = morceau;
    specs.forEach((s, k) => {
      const valides = Math.ceil(n / s.taille) * s.taille;
      const donnees = new Uint8Array(valides); donnees.set(morceau);
      const liste = champs(s, donnees, o.gros);
      sortie += (k === 0 ? adresse(debut + pos) : ' '.repeat(largeurAdresse)) + liste.map((c, i) => c.padStart((i === 0 ? fin(s, 0) : fin(s, i) - fin(s, i - 1)))).join('');
      if (s.z) sortie += `${' '.repeat(maxi - fin(s, liste.length - 1))}  >${[...morceau].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}<`;
      sortie += '\n';
    });
  }
  if (o.radix !== 'n') sortie += `${adresse(debut + octets.length)}\n`;
  return { sortie, avertissement };
}
