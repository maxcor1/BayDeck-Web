// Petites commandes de GNU coreutils absentes ailleurs : expand, unexpand, join, factor, cksum, sum, base32.
// Les options, les messages d'erreur (en anglais, comme GNU) et les codes sont ceux de coreutils 9.12 ; chaque commande a été comparée au vrai outil.
// (--help et --version : voir js/textes-gnu-aide.js.)

/**
 * Lit des options à la façon de getopt_long. `courtes` : { x: 'cle' | 'cle:' } (avec « : » l'option prend une valeur) ;
 * `longues` : { nom: 'cle' | 'cle:' | 'cle?' (valeur facultative, collée par « = ») }. Les noms longs peuvent être abrégés.
 * Retourne `{ o: { cle: valeur }, reste }` ou `{ erreur }` (message GNU sans le préfixe « cmd: »).
 */
export function lireOptions(args, { courtes = {}, longues = {}, nombres = false, repetees = [] }) {
  const poser = (o, cle, val) => { if (repetees.includes(cle)) (o[cle] ??= []).push(val); else o[cle] = val; };
  const o = {}; const reste = []; let fin = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { reste.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...v] = a.slice(2).split('=');
      const noms = Object.keys(longues);
      const c = noms.includes(nom) ? [nom] : noms.filter((n) => n.startsWith(nom));
      const cles = new Set(c.map((n) => longues[n]));
      if (nom === '' || cles.size !== 1) return { erreur: cles.size > 1 ? `option '--${nom}' is ambiguous; possibilities: ${c.map((n) => `'--${n}'`).join(' ')}` : `unrecognized option '${a}'`, aide: true };
      const spec = longues[c[0]]; const cle = spec.replace(/[:?]$/, '');
      if (spec.endsWith(':')) {
        const val = v.length ? v.join('=') : args[++i];
        if (val === undefined) return { erreur: `option '--${c[0]}' requires an argument`, aide: true };
        poser(o, cle, val);
      } else if (spec.endsWith('?')) o[cle] = v.length ? v.join('=') : true;
      else { if (v.length) return { erreur: `option '--${c[0]}' doesn't allow an argument`, aide: true }; o[cle] = true; }
      continue;
    }
    if (nombres && /^-\d+$/.test(a)) { o.nombre = a.slice(1); continue; }
    for (let k = 1; k < a.length; k++) {
      const spec = courtes[a[k]];
      if (spec === undefined) return { erreur: `invalid option -- '${a[k]}'`, aide: true };
      if (spec.endsWith(':')) {
        const val = a.slice(k + 1) || args[++i];
        if (val === undefined) return { erreur: `option requires an argument -- '${a[k]}'`, aide: true };
        poser(o, spec.slice(0, -1), val); break;
      }
      o[spec] = true;
    }
  }
  return { o, reste };
}

// ------------------------------------------------------------------------------------------------ expand / unexpand
/** « 4 », « 4,8 », « 3,/5 », « 3,+5 » → `{ liste, mode, pas }` (liste : les arrêts ; mode : ce qui suit le dernier : 'rien', 'multiple' ou 'relatif') ou `{ erreur }`. */
export function lireTabulations(texte) {
  const morceaux = texte.split(/[,\s]+/).filter((x) => x !== '');
  const liste = []; let mode = 'rien'; let pas = 0; let dernier = 0;
  for (let k = 0; k < morceaux.length; k++) {
    let m = morceaux[k]; let marque = '';
    if (m[0] === '/' || m[0] === '+') { marque = m[0]; m = m.slice(1); }
    if (!/^\d+$/.test(m)) { const i = [...m].findIndex((c) => !/\d/.test(c)); return { erreur: `tab size contains invalid character(s): ‘${m.slice(i < 0 ? 0 : i)}’` }; }
    const n = Number(m);
    if (marque !== '' && k !== morceaux.length - 1) return { erreur: `'${marque}' specifier only allowed with the last value` };
    if (n === 0) return { erreur: 'tab size cannot be 0' };
    if (marque !== '') { mode = marque === '/' ? 'multiple' : 'relatif'; pas = n; break; }
    if (n <= dernier) return { erreur: 'tab sizes must be ascending' };
    liste.push(n); dernier = n;
  }
  if (liste.length === 1 && mode === 'rien') return { liste: [], mode: 'multiple', pas: liste[0] }; // « 4 » : tous les 4
  return { liste, mode, pas };
}
/** Le prochain arrêt strictement après `col`, ou `null` (plus d'arrêt). */
function arretSuivant(t, col) {
  for (const s of t.liste) if (s > col) return s;
  if (t.mode === 'multiple') return (Math.floor(col / t.pas) + 1) * t.pas;
  if (t.mode === 'relatif') { const base = t.liste.at(-1) ?? 0; return base + (Math.floor((col - base) / t.pas) + 1) * t.pas; }
  return null;
}

/** `expand` : les tabulations deviennent des espaces. `initial` : seulement avant le premier caractère non blanc. */
export function developperTabs(texte, t, initial) {
  let sortie = '';
  for (const ligne of texte.split('\n')) {
    let col = 0; let convertir = true; let r = '';
    for (const c of ligne) {
      if (c === '\t' && convertir) {
        const s = arretSuivant(t, col);
        const n = s === null ? 1 : s - col;
        r += ' '.repeat(n); col += n;
      } else {
        if (c === '\b') col = Math.max(0, col - 1); else col++;
        if (initial && c !== ' ' && c !== '\t') convertir = false;
        r += c;
      }
    }
    sortie += `${r}\n`;
  }
  return sortie.slice(0, -1);
}

/** `unexpand` : les blancs deviennent des tabulations. `tout` faux : seulement les blancs du début de ligne. */
export function reduireTabs(texte, t, tout) {
  let sortie = '';
  for (const ligne of texte.split('\n')) {
    const cars = [...ligne]; let r = ''; let col = 0; let i = 0; let debut = true;
    while (i < cars.length) {
      const c = cars[i];
      if ((c === ' ' || c === '\t') && (tout || debut)) {
        // un paquet de blancs, de la colonne `col` à `fin`
        let fin = col; let j = i;
        while (j < cars.length && (cars[j] === ' ' || cars[j] === '\t')) {
          if (cars[j] === '\t') { const s = arretSuivant(t, fin); fin = s === null ? fin + 1 : s; } else fin++;
          j++;
        }
        const longueur = j - i;
        const arrets = []; for (let s = arretSuivant(t, col); s !== null && s <= fin; s = arretSuivant(t, s)) arrets.push(s);
        const seulEspace = longueur === 1 && cars[i] === ' ';
        if (arrets.length === 0 || (seulEspace && arrets.length === 1 && arrets[0] === fin)) { // un seul espace qui finit sur un arrêt reste un espace
          r += cars.slice(i, j).join('');
        } else {
          r += '\t'.repeat(arrets.length) + ' '.repeat(fin - arrets.at(-1));
        }
        col = fin; i = j; continue;
      }
      if (c === '\b') col = Math.max(0, col - 1); else col++;
      if (c !== ' ' && c !== '\t') debut = false;
      r += c; i++;
    }
    sortie += `${r}\n`;
  }
  return sortie.slice(0, -1);
}

// ------------------------------------------------------------------------------------------------ factor
const PREMIERS_PETITS = (() => { const c = new Uint8Array(100_001); const p = []; for (let i = 2; i <= 100_000; i++) { if (c[i]) continue; p.push(BigInt(i)); for (let j = i * i; j <= 100_000; j += i) c[j] = 1; } return p; })();
const puissMod = (b, e, m) => { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
function estPremier(n) {
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n; let s = 0; while ((d & 1n) === 0n) { d >>= 1n; s++; }
  for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    let x = puissMod(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let compose = true;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) { compose = false; break; } }
    if (compose) return false;
  }
  return true;
}
const pgcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
/** Un diviseur non trivial de `n` (composé) par la méthode rho de Pollard (Brent), ou `null` si le plafond d'essais est atteint. */
function diviseurRho(n) {
  for (let c = 1n; c < 8n; c++) {
    let x = 2n; let y = 2n; let d = 1n; let essais = 0;
    while (d === 1n && essais < 300_000) { x = (x * x + c) % n; y = (y * y + c) % n; y = (y * y + c) % n; d = pgcd(x > y ? x - y : y - x, n); essais++; }
    if (d !== 1n && d !== n) return d;
  }
  return null;
}
/** Les facteurs premiers de `n` (BigInt ≥ 2), triés. */
export function facteursPremiers(n) {
  const r = [];
  for (const p of PREMIERS_PETITS) { if (p * p > n) break; while (n % p === 0n) { r.push(p); n /= p; } }
  const pile = n > 1n ? [n] : [];
  while (pile.length > 0) {
    const m = pile.pop();
    if (m === 1n) continue;
    if (estPremier(m)) { r.push(m); continue; }
    const d = diviseurRho(m);
    if (d === null) { r.push(m); continue; }
    pile.push(d, m / d);
  }
  return r.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
/** Une ligne de `factor` : « 12: 2 2 3 » (ou « 12: 2^2 3 » avec les exposants). */
export function ligneFactor(n, exposants) {
  if (n < 2n) return `${n}:`;
  const f = facteursPremiers(n);
  if (!exposants) return `${n}: ${f.join(' ')}`;
  const groupes = []; for (const p of f) { const g = groupes.at(-1); if (g && g[0] === p) g[1]++; else groupes.push([p, 1]); }
  return `${n}: ${groupes.map(([p, e]) => (e > 1 ? `${p}^${e}` : `${p}`)).join(' ')}`;
}

// ------------------------------------------------------------------------------------------------ cksum / sum / base32
const TABLE_CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; t[i] = c >>> 0; } return t; })();
/** `cksum` : le CRC de POSIX (polynôme 0x04C11DB7, suivi de la longueur). */
export function crcPosix(octets) {
  let crc = 0;
  for (const b of octets) crc = ((crc << 8) ^ TABLE_CRC[((crc >>> 24) ^ b) & 255]) >>> 0;
  for (let n = octets.length; n > 0; n = Math.floor(n / 256)) crc = ((crc << 8) ^ TABLE_CRC[((crc >>> 24) ^ (n & 255)) & 255]) >>> 0;
  return (~crc) >>> 0;
}
/** `sum` : somme de contrôle BSD (par défaut) ou System V (`sysv`), et nombre de blocs (1024 ou 512 octets). */
export function sommeSum(octets, sysv) {
  if (sysv) {
    let s = 0; for (const b of octets) s += b;
    const r = (s & 0xffff) + ((s % 0x100000000) >>> 16); const c = (r & 0xffff) + (r >>> 16);
    return { somme: c & 0xffff, blocs: Math.ceil(octets.length / 512) };
  }
  let c = 0; for (const b of octets) { c = (c >> 1) + ((c & 1) << 15); c = (c + b) & 0xffff; }
  return { somme: c, blocs: Math.ceil(octets.length / 1024) };
}
const ALPHA32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function encoderBase32(octets) {
  let s = ''; let bits = 0; let valeur = 0;
  for (const b of octets) { valeur = (valeur << 8) | b; bits += 8; while (bits >= 5) { s += ALPHA32[(valeur >>> (bits - 5)) & 31]; bits -= 5; } valeur &= (1 << bits) - 1; }
  if (bits > 0) s += ALPHA32[(valeur << (5 - bits)) & 31];
  while (s.length % 8 !== 0) s += '=';
  return s;
}
/**
 * Décode du base32 comme GNU : bloc par bloc de 8 caractères. Retourne `{ octets, complet }` : `complet` faux quand l'entrée est invalide (GNU écrit alors
 * ce qu'il a décodé avant l'erreur, puis « invalid input »). `ignorer` : les caractères hors alphabet sont sautés (-i).
 */
export function decoderBase32(texte, ignorer) {
  let t = texte.replace(/\n/g, '');
  if (ignorer) t = t.replace(/[^A-Z2-7=]/g, '');
  const sortie = [];
  // décode des caractères de l'alphabet : retourne [nombre de caractères lus, bits restants non nuls ?]
  const decoder = (s) => {
    let bits = 0; let valeur = 0; let lus = 0;
    for (const c of s) {
      const v = ALPHA32.indexOf(c);
      if (v < 0) break;
      valeur = (valeur << 5) | v; bits += 5; lus++;
      if (bits >= 8) { sortie.push((valeur >>> (bits - 8)) & 255); bits -= 8; valeur &= (1 << bits) - 1; }
    }
    return { lus, restes: valeur !== 0 };
  };
  for (let i = 0; i < t.length; i += 8) {
    const bloc = t.slice(i, i + 8);
    const rembourrage = /=/.test(bloc);
    if (rembourrage) {
      if (bloc.length < 8) return { octets: Uint8Array.from(sortie), complet: false };
      const m = /^([A-Z2-7]*)(=*)(.*)$/.exec(bloc);
      const r = decoder(m[1]); // les octets du début du bloc sont écrits même si la suite est invalide
      const valide = m[3] === '' && [[2, 6], [4, 4], [5, 3], [7, 1]].some(([d, p]) => m[1].length === d && m[2].length === p) && !r.restes;
      if (!valide) return { octets: Uint8Array.from(sortie), complet: false };
      continue;
    }
    const r = decoder(bloc);
    if (r.lus < bloc.length) return { octets: Uint8Array.from(sortie), complet: false };
    if (bloc.length < 8 && (r.restes || ![2, 4, 5, 7].includes(bloc.length))) return { octets: Uint8Array.from(sortie), complet: false };
  }
  return { octets: Uint8Array.from(sortie), complet: true };
}

// ------------------------------------------------------------------------------------------------ join
/**
 * `join` : jointure de deux fichiers triés sur un champ. `o` : { j1, j2, sep (null : blancs), a1, a2, v1, v2, e, format (null | 'auto' | [{ f, n }]),
 * ignorerCasse, header, check ('defaut' | 'oui' | 'non'), z }. Retourne { flux, code } ; `noms` : les noms des fichiers pour les messages.
 */
export function joindreFichiers(t1, t2, o, noms) {
  const fin = o.z ? '\0' : '\n';
  const lignesDe = (t) => { const l = t.split(fin); if (l.at(-1) === '') l.pop(); return l; };
  const decoupe = (l) => {
    if (o.ligneEntiere) return [l];
    if (o.sep !== null) return l.split(o.sep);
    const blancs = o.z ? '[ \\t\\n]' : '[ \\t]'; // avec -z, le saut de ligne est un blanc comme les autres
    const nu = l.replace(new RegExp(`^${blancs}+|${blancs}+$`, 'g'), '');
    return nu === '' ? [] : nu.split(new RegExp(`${blancs}+`));
  };
  const cle = (r, j) => { const v = r.f[j - 1] ?? ''; return o.ignorerCasse ? v.toUpperCase() : v; };
  const f1 = lignesDe(t1).map((l) => ({ l, f: decoupe(l) })); const f2 = lignesDe(t2).map((l) => ({ l, f: decoupe(l) }));
  const ofs = o.sep ?? ' ';
  const sortie = []; const flux = []; let code = 0; // flux : les écritures dans l'ordre, ['out' | 'err', texte]
  const vider = () => { for (const l of sortie.splice(0)) flux.push(['out', l + fin]); };
  const avertir = (m) => { vider(); flux.push(['err', m]); };
  const autre = (r, j) => r.f.filter((_, k) => k !== j - 1);
  let format = o.format;
  if (format === 'auto') {
    const n1 = f1[0]?.f.length ?? 0; const n2 = f2[0]?.f.length ?? 0;
    format = [{ f: 0, n: 0 }];
    for (let k = 1; k <= n1; k++) if (k !== o.j1) format.push({ f: 1, n: k });
    for (let k = 1; k <= n2; k++) if (k !== o.j2) format.push({ f: 2, n: k });
  }
  const valeur = (v) => (v === undefined || v === '' ? o.e : v);
  const formater = (r1, r2) => {
    if (format === null) return [r1 ? (r1.f[o.j1 - 1] ?? '') : (r2.f[o.j2 - 1] ?? ''), ...(r1 ? autre(r1, o.j1) : []), ...(r2 ? autre(r2, o.j2) : [])].join(ofs);
    return format.map((s) => (s.f === 0 ? valeur(r1 ? r1.f[o.j1 - 1] : r2.f[o.j2 - 1]) : valeur((s.f === 1 ? r1 : r2)?.f[s.n - 1]))).join(ofs);
  };
  if (o.header) {
    const h1 = f1.shift() ?? null; const h2 = f2.shift() ?? null;
    if (h1 || h2) sortie.push(formater(h1, h2));
  }
  const decalage = o.header ? 1 : 0;
  let vuNonAppaire = false; const prevenu = [false, false]; let desordre = false;
  const verifier = (k, lignes, i) => { // la ligne `i` vient d'être lue
    if (i === 0 || o.check === 'non' || !(o.check === 'oui' || vuNonAppaire) || prevenu[k]) return;
    const j = k === 0 ? o.j1 : o.j2;
    if (cle(lignes[i], j) < cle(lignes[i - 1], j)) {
      prevenu[k] = true; desordre = true;
      avertir(`${noms[k]}:${i + 1 + decalage}: is not sorted: ${lignes[i].l}`);
      if (o.check === 'oui') throw new Error('arret');
    }
  };
  const seul = (k, r) => { // une ligne sans correspondance
    if (k === 0 ? (o.a1 || o.v1) : (o.a2 || o.v2)) sortie.push(formater(k === 0 ? r : null, k === 1 ? r : null));
  };
  try {
    // Comme GNU join : chaque fichier a une « ligne courante » ; une ligne lue est vérifiée (ordre) au moment de sa lecture, seulement si une ligne sans
    // correspondance a déjà été vue (ou avec --check-order). Un groupe de clés égales ne se forme que lorsque les deux clés sont égales.
    const etat = [{ lignes: f1, i: 0, j: o.j1 }, { lignes: f2, i: 0, j: o.j2 }];
    const lire = (k) => { const e = etat[k]; e.i++; if (e.i < e.lignes.length) verifier(k, e.lignes, e.i); };
    const courant = (k) => etat[k].lignes[etat[k].i];
    const groupe = (k, cleGroupe) => { const g = []; while (etat[k].i < etat[k].lignes.length && cle(courant(k), etat[k].j) === cleGroupe) { g.push(courant(k)); lire(k); } return g; };
    while (etat[0].i < f1.length && etat[1].i < f2.length) {
      const k1 = cle(courant(0), o.j1); const k2 = cle(courant(1), o.j2);
      if (k1 < k2) { seul(0, courant(0)); lire(0); vuNonAppaire = true; }
      else if (k1 > k2) { seul(1, courant(1)); lire(1); vuNonAppaire = true; }
      else {
        const g1 = groupe(0, k1); const g2 = groupe(1, k2);
        if (!o.v1 && !o.v2) for (const a of g1) for (const b of g2) sortie.push(formater(a, b));
      }
    }
    for (const k of [0, 1]) {
      if (etat[k].i >= etat[k].lignes.length) continue;
      vuNonAppaire = true;
      while (etat[k].i < etat[k].lignes.length) { seul(k, courant(k)); lire(k); }
    }
    if (desordre) { avertir('input is not in sorted order'); code = 1; }
  } catch (e) { if (e.message !== 'arret') throw e; code = 1; }
  vider();
  return { flux, code };
}

/** Lit les options de `join` ; retourne `{ erreur, aide? }` ou `{ o, f1, f2 }`. */
export function analyserOptionsJoin(args) {
  const lu = lireOptions(args, {
    courtes: { a: 'a:', v: 'v:', e: 'e:', i: 'i', j: 'j:', o: 'o:', t: 't:', z: 'z', 1: '1:', 2: '2:' },
    longues: { 'ignore-case': 'i', header: 'header', 'check-order': 'oui', 'nocheck-order': 'non', 'zero-terminated': 'z' },
    repetees: ['a', 'v'],
  });
  if (lu.erreur) return lu;
  const { o: g, reste } = lu;
  const o = { j1: 1, j2: 1, sep: null, ligneEntiere: false, a1: false, a2: false, v1: false, v2: false, e: '', format: null, ignorerCasse: g.i === true, header: g.header === true, check: g.oui ? 'oui' : g.non ? 'non' : 'defaut', z: g.z === true };
  for (const [c, liste] of [['a', g.a ?? []], ['v', g.v ?? []]]) {
    for (const v of liste) { if (v !== '1' && v !== '2') return { erreur: `invalid file number: ‘${v}’` }; o[`${c}${v}`] = true; }
  }
  const champ = (v) => (/^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null);
  for (const [cleOpt, noms] of [['j', ['j1', 'j2']], ['1', ['j1']], ['2', ['j2']]]) {
    if (g[cleOpt] === undefined) continue;
    const n = champ(g[cleOpt]);
    if (n === null) return { erreur: `invalid field number: ‘${g[cleOpt]}’` };
    for (const nom of noms) o[nom] = n;
  }
  if (g.t === '') o.ligneEntiere = true; // « -t '' » : la ligne entière est un seul champ
  else if (g.t !== undefined) { if (g.t === '\\0') o.sep = '\0'; else if ([...g.t].length !== 1) return { erreur: `multi-character tab ‘${g.t}’` }; else o.sep = g.t; }
  if (g.e !== undefined) o.e = g.e;
  if (g.o !== undefined) {
    if (g.o === 'auto') o.format = 'auto';
    else {
      o.format = [];
      for (const item of g.o.split(/[,\s]+/).filter((x) => x !== '')) {
        if (item === '0') { o.format.push({ f: 0, n: 0 }); continue; }
        const m = /^([12])\.(.*)$/.exec(item);
        if (!m) return { erreur: `invalid file number in field spec: ‘${item}’` };
        if (champ(m[2]) === null) return { erreur: `invalid field number: ‘${m[2]}’` };
        o.format.push({ f: Number(m[1]), n: champ(m[2]) });
      }
    }
  }
  if (reste.length === 0) return { erreur: 'missing operand', aide: true };
  if (reste.length === 1) return { erreur: `missing operand after ‘${reste[0]}’`, aide: true };
  if (reste.length > 2) return { erreur: `extra operand '${reste[2]}'`, aide: true };
  if (reste[0] === '-' && reste[1] === '-') return { erreur: 'both files cannot be standard input' };
  return { o, f1: reste[0], f2: reste[1] };
}

// ------------------------------------------------------------------------------------------------ tailles et découpage (split, truncate)
/** Une taille de GNU : « 12 », « 1K » (1024), « 1KB » (1000), « 2M », « 1b » (512)… ; `null` si ce n'en est pas une. Retourne un Number (BigInt non géré). */
export function tailleGnu(texte) {
  const m = /^(\d+)([bBkKMGTPEZY]|[kKMGTPEZY]B)?$/.exec(texte);
  if (!m) return null;
  const s = m[2];
  if (s === undefined) return Number(m[1]);
  if (s === 'b') return Number(m[1]) * 512;
  if (s === 'B') return null;
  const rang = 'KMGTPEZY'.indexOf(s[0].toUpperCase()) + 1;
  return Number(m[1]) * (s.endsWith('B') ? 1000 : 1024) ** rang;
}

const lignesOctets = (octets) => { // les lignes (avec leur saut de ligne final), en tranches d'octets
  const l = []; let d = 0;
  for (let i = 0; i < octets.length; i++) if (octets[i] === 10) { l.push(octets.subarray(d, i + 1)); d = i + 1; }
  if (d < octets.length) l.push(octets.subarray(d));
  return l;
};
const coller = (morceaux) => { const t = morceaux.reduce((s, x) => s + x.length, 0); const r = new Uint8Array(t); let p = 0; for (const x of morceaux) { r.set(x, p); p += x.length; } return r; };
/** Les bornes [début, fin) du morceau `k` (1…n) quand `taille` octets sont répartis en `n` morceaux (formule de GNU split). */
export function borneMorceau(k, n, taille) {
  const q = Math.floor(taille / n); const r = taille % n;
  const debut = (k - 1) * q + Math.min(k - 1, r);
  const fin = k === n ? taille : k * q + Math.min(k, r);
  return [debut, fin];
}

/**
 * Découpe `octets` comme split. `o` : { mode: 'lignes' | 'octets' | 'lignesOctets' | 'morceaux', valeur (nombre), type ('octets' | 'lignes' | 'rr'), n, k (null : tous), sep }.
 * Retourne la liste des morceaux (Uint8Array). Pour `morceaux`, tous les n morceaux (même vides) ou seulement le k-ième.
 */
export function decouperSplit(octets, o) {
  const sortie = [];
  if (o.mode === 'octets') { for (let d = 0; d < octets.length; d += o.valeur) sortie.push(octets.subarray(d, d + o.valeur)); return sortie; }
  if (o.mode === 'lignes') {
    const l = lignesOctets(octets);
    for (let i = 0; i < l.length; i += o.valeur) sortie.push(coller(l.slice(i, i + o.valeur)));
    return sortie;
  }
  if (o.mode === 'lignesOctets') {
    let courant = []; let taille = 0;
    const vider = () => { if (courant.length) { sortie.push(coller(courant)); courant = []; taille = 0; } };
    for (let ligne of lignesOctets(octets)) {
      if (ligne.length > o.valeur) { // une ligne plus longue que la taille est coupée
        if (taille + 0 > 0) vider();
        while (ligne.length > o.valeur) { sortie.push(ligne.subarray(0, o.valeur)); ligne = ligne.subarray(o.valeur); }
        if (ligne.length === 0) continue;
      }
      if (taille + ligne.length > o.valeur) vider();
      courant.push(ligne); taille += ligne.length;
    }
    vider();
    return sortie;
  }
  // morceaux : n morceaux (tous, ou seulement le k-ième)
  const n = o.n; const choisis = o.k === null ? Array.from({ length: n }, (_, i) => i + 1) : [o.k];
  if (o.type === 'octets') return choisis.map((k) => { const [d, f] = borneMorceau(k, n, octets.length); return octets.subarray(d, f); });
  if (o.type === 'rr') {
    const l = lignesOctets(octets); const parts = Array.from({ length: n }, () => []);
    l.forEach((x, i) => parts[i % n].push(x));
    return choisis.map((k) => coller(parts[k - 1]));
  }
  // lignes : une ligne appartient au morceau où elle COMMENCE
  const l = lignesOctets(octets); const parts = Array.from({ length: n }, () => []);
  let debut = 0; let k = 1; let [, fin] = borneMorceau(1, n, octets.length);
  for (const x of l) {
    while (debut >= fin && k < n) { k++; fin = borneMorceau(k, n, octets.length)[1]; }
    parts[k - 1].push(x); debut += x.length;
  }
  return choisis.map((kk) => coller(parts[kk - 1]));
}

/** Le suffixe du fichier numéro `i` (0…) : alphabétique, numérique (`-d`) ou hexadécimal (`-x`) ; `null` quand les suffixes sont épuisés. */
export function suffixeSplit(i, { genre, longueur, fixe, depart = 0 }) {
  if (genre === 'alpha') {
    if (i >= 26 ** longueur) return null;
    let s = ''; let x = i; for (let k = 0; k < longueur; k++) { s = String.fromCharCode(97 + (x % 26)) + s; x = Math.floor(x / 26); }
    return s;
  }
  const base = genre === 'hex' ? 16 : 10; const chiffre = (x, w) => x.toString(base).padStart(w, '0');
  const n = depart + i;
  if (fixe) return n >= base ** longueur ? null : chiffre(n, longueur);
  // longueur qui grandit : 00…89, puis 9000…, puis 990000… (hexadécimal : 00…ef, f000…)
  let reste = n; let k = 0; const neuf = base - 1;
  for (;;) {
    const compte = (base - 1) * base ** (1 + k);
    if (reste < compte) return String(neuf.toString(base)).repeat(k) + chiffre(reste, 2 + k);
    reste -= compte; k++;
    if (k > 8) return null;
  }
}
