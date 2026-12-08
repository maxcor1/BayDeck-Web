// `cmp` comme GNU diffutils 3.12 : compare deux fichiers octet par octet. Lecture des options et comparaison ; la commande est dans js/shell.js.
// Sortie standard : « a b differ: byte 3, line 1 » ; sortie d'erreur : « cmp: EOF on ‘a’ after byte 3, line 1 ». Code 0 : identiques, 1 : différents, 2 : erreur.

const LONGUES = { 'print-bytes': 'b', verbose: 'l', 'ignore-initial': 'i', bytes: 'n', quiet: 's', silent: 's' };

/** Une taille de GNU : « 12 », « 1k » (1024), « 1kB » (1000), « 2M », « 0x10 », « 010 » (octal) ; `null` si ce n'en est pas une. */
export function tailleCmp(texte) {
  if (/^0[xX][0-9a-fA-F]+$/.test(texte)) return parseInt(texte, 16);
  if (/^0[0-7]+$/.test(texte)) return parseInt(texte, 8);
  const m = /^(\d+)(?:([kKMGTPEZY])(B)?)?$/.exec(texte);
  if (!m) return null;
  const puissance = m[2] === undefined ? 0 : 'kKMGTPEZY'.indexOf(m[2]) <= 1 ? 1 : 'kKMGTPEZY'.indexOf(m[2]);
  return Number(m[1]) * (m[3] ? 1000 : 1024) ** puissance;
}

/**
 * Lit les arguments. Retourne `{ erreur, aide? }` ou `{ p, l, s, limite, saut1, saut2, f1, f2 }`
 * (`aide` : ajouter la ligne « Try 'cmp --help' for more information. »).
 */
export function analyserOptionsCmp(args) {
  const o = { p: false, l: false, s: false, limite: null, saut1: 0, saut2: 0, f1: null, f2: null };
  const operandes = []; let fin = false;
  const regler = (cle, v) => {
    if (cle === 'i') {
      const [a, b] = v.split(':');
      const x = tailleCmp(a); const y = b === undefined ? x : tailleCmp(b);
      if (x === null || y === null || v.split(':').length > 2) return `invalid --ignore-initial value ‘${v}’`;
      o.saut1 = x; o.saut2 = y; return null;
    }
    const n = tailleCmp(v);
    if (n === null) return `invalid --bytes value ‘${v}’`;
    o.limite = n; return null;
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { operandes.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...reste] = a.slice(2).split('=');
      const candidats = nom in LONGUES ? [nom] : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      const cles = new Set(candidats.map((n) => LONGUES[n]));
      if (nom === '' || cles.size !== 1) return { erreur: `unrecognized option '${a}'`, option: a, aide: true };
      const cle = [...cles][0];
      if (cle === 'i' || cle === 'n') {
        const v = reste.length ? reste.join('=') : args[++i];
        if (v === undefined) return { erreur: `option '--${candidats[0]}' requires an argument`, option: a, aide: true };
        const e = regler(cle, v); if (e) return { erreur: e, aide: true };
      } else {
        if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: a, aide: true };
        o[cle === 'b' ? 'p' : cle] = true;
      }
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k];
      if (c === 'b') o.p = true; else if (c === 'l') o.l = true; else if (c === 's') o.s = true;
      else if (c === 'i' || c === 'n') {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { erreur: `option requires an argument -- '${c}'`, option: `-${c}`, aide: true };
        const e = regler(c, v); if (e) return { erreur: e, aide: true };
        break;
      } else return { erreur: `invalid option -- '${c}'`, option: `-${c}`, aide: true };
    }
  }
  if (o.l && o.s) return { erreur: 'options -l and -s are incompatible', aide: true };
  if (operandes.length === 0) return { erreur: "missing operand after ‘cmp’", aide: true };
  if (operandes.length > 4) return { erreur: `extra operand ‘${operandes[4]}’`, aide: true };
  [o.f1, o.f2 = '-'] = operandes;
  for (const [k, cle] of [[2, 'saut1'], [3, 'saut2']]) {
    if (operandes[k] === undefined) continue;
    const n = tailleCmp(operandes[k]);
    if (n === null) return { erreur: `invalid --ignore-initial value ‘${operandes[k]}’`, aide: true };
    o[cle] = n;
    if (k === 2 && operandes[3] === undefined) o.saut2 = o.saut2 || 0;
  }
  return o;
}

/** Un octet pour `-b` : « b », « ^A », « ^? », « M-^? » (comme cat -v). */
function caractere(c) {
  let t = ''; let x = c;
  if (x >= 128) { t = 'M-'; x -= 128; }
  return t + (x < 32 ? `^${String.fromCharCode(x + 64)}` : x === 127 ? '^?' : String.fromCharCode(x));
}

/**
 * Compare. `d1`, `d2` : Uint8Array. Retourne `{ sortie, erreur, code }` (`erreur` : le message « EOF on … » ou vide).
 */
export function comparerCmp(d1, d2, o, nom1, nom2) {
  const a = d1.subarray(Math.min(o.saut1, d1.length)); const b = d2.subarray(Math.min(o.saut2, d2.length));
  const limite = o.limite ?? Infinity;
  const commun = Math.min(a.length, b.length, limite);
  const oct = (x) => x.toString(8);
  let sortie = ''; let ligne = 1; let different = false;
  const largeur = String(Math.min(a.length, b.length, limite)).length;
  for (let i = 0; i < commun; i++) {
    if (a[i] !== b[i]) {
      different = true;
      if (o.s) return { sortie: '', erreur: '', code: 1 };
      if (!o.l) {
        const detail = o.p ? ` is ${oct(a[i]).padStart(3)} ${caractere(a[i])} ${oct(b[i]).padStart(3)} ${caractere(b[i])}` : '';
        return { sortie: `${nom1} ${nom2} differ: byte ${i + 1}, line ${ligne}${detail}\n`, erreur: '', code: 1 };
      }
      sortie += o.p
        ? `${String(i + 1).padStart(largeur)} ${oct(a[i]).padStart(3)} ${caractere(a[i]).padEnd(4)} ${oct(b[i]).padStart(3)} ${caractere(b[i])}\n`
        : `${String(i + 1).padStart(largeur)} ${oct(a[i]).padStart(3)} ${oct(b[i]).padStart(3)}\n`;
    }
    if (a[i] === 10) ligne++;
  }
  if (commun < limite && a.length !== b.length) { // l'un des deux finit avant l'autre
    if (o.s) return { sortie: '', erreur: '', code: 1 };
    const court = a.length < b.length ? nom1 : nom2;
    let erreur;
    if (commun === 0) erreur = `EOF on ‘${court}’ which is empty`;
    else if (o.l) erreur = `EOF on ‘${court}’ after byte ${commun}`;
    else erreur = a[commun - 1] === 10 ? `EOF on ‘${court}’ after byte ${commun}, line ${ligne - 1}` : `EOF on ‘${court}’ after byte ${commun}, in line ${ligne}`;
    return { sortie, erreur, code: 1 };
  }
  return { sortie, erreur: '', code: different ? 1 : 0 };
}
