// `od` comme GNU coreutils 9.12 : affiche des octets en octal, hexadécimal, décimal, caractères, nombres à virgule.
// Non faits : -S / --strings, --traditional, les nombres à virgule de 16 octets (long double), --help, --version.

const NOMS_ASCII = ['nul', 'soh', 'stx', 'etx', 'eot', 'enq', 'ack', 'bel', 'bs', 'ht', 'nl', 'vt', 'ff', 'cr', 'so', 'si', 'dle', 'dc1', 'dc2', 'dc3', 'dc4', 'nak', 'syn', 'etb', 'can', 'em', 'sub', 'esc', 'fs', 'gs', 'rs', 'us', 'sp'];
const ECHAPPES_C = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };
const LARGEURS = { d: { 1: 4, 2: 6, 4: 11, 8: 20 }, u: { 1: 3, 2: 5, 4: 10, 8: 20 }, o: { 1: 3, 2: 6, 4: 11, 8: 22 }, x: { 1: 2, 2: 4, 4: 8, 8: 16 }, f: { 4: 15, 8: 24 } };
const TAILLES_LETTRES = { C: 1, S: 2, I: 4, L: 8 };
const COURTS = { a: 'a', b: 'o1', c: 'c', d: 'u2', f: 'fF', h: 'x2', i: 'dI', l: 'dL', o: 'o2', s: 'd2', x: 'x2' };
const LONGUES = { 'address-radix': 'A', endian: 'endian', format: 't', 'output-duplicates': 'v', 'read-bytes': 'N', 'skip-bytes': 'j', width: 'w' };
const UNITES = { b: 512, k: 1024, K: 1024, m: 1048576, M: 1048576, G: 1073741824, g: 1073741824 };

/** `-j 2k`, `-N 0x10`, `-j 010` : un nombre (décimal, 0x… ou octal) suivi d'une unité b, k, m ou G ; `null` si invalide. */
export function nombreOd(texte) {
  const m = /^(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)([bkKmMgG]?)$/.exec(texte);
  if (!m) return null;
  const base = /^0[xX]/.test(m[1]) ? Number.parseInt(m[1], 16) : m[1].length > 1 && m[1][0] === '0' ? Number.parseInt(m[1], 8) : Number(m[1]);
  return base * (m[2] ? UNITES[m[2]] : 1);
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
  const o = { specs: [], radix: 'o', saut: 0, longueur: null, largeur: null, tout: false, gros: false, fichiers: [] };
  let fin = false;
  const appliquer = (cle, v) => {
    if (cle === 'v') { o.tout = true; return null; }
    if (cle === 'A') { if (v.length !== 1 || !'doxn'.includes(v)) return `invalid output address radix '${v}'; it must be one character from [doxn]`; o.radix = v; return null; }
    if (cle === 'j') { const n = nombreOd(v); if (n === null) return `invalid -j argument '${v}'`; o.saut = n; return null; }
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
      if (cle === 'v') { if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: a }; o.tout = true; continue; }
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
      if ('AjNt'.includes(c)) {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { erreur: `option requires an argument -- '${c}'`, option: `-${c}` };
        const e = appliquer(c, v);
        if (e) return { erreur: e };
        break;
      }
      return { erreur: `invalid option -- '${c}'`, option: `-${c}` };
    }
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
  for (let p = 1; p < (simple ? 9 : 17); p++) {
    const s = formaterG(v, p);
    if ((simple ? Math.fround(Number(s)) : Number(s)) === v) return s;
  }
  return formaterG(v, simple ? 9 : 17);
}

/** La valeur de chaque champ d'un bloc, déjà mise en forme (sans largeur). `octets` : le bloc, complété de zéros au multiple de la taille. */
function champs(spec, octets, gros) {
  const { genre, taille } = spec; const sortie = [];
  if (genre === 'a') for (const b of octets) { const c = b & 127; sortie.push(c <= 32 ? NOMS_ASCII[c] : c === 127 ? 'del' : String.fromCharCode(c)); }
  else if (genre === 'c') for (const b of octets) sortie.push(b in ECHAPPES_C ? ECHAPPES_C[b] : b >= 32 && b < 127 ? String.fromCharCode(b) : b.toString(8).padStart(3, '0'));
  else {
    const vue = new DataView(octets.buffer, octets.byteOffset, octets.length);
    for (let i = 0; i + taille <= octets.length; i += taille) {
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
  const adresse = (n) => (o.radix === 'n' ? '' : n.toString(o.radix === 'd' ? 10 : o.radix === 'x' ? 16 : 8).padStart(largeurAdresse, '0'));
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
