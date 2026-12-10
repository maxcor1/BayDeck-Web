// Algorithmes de texte du shell simulé, SANS rapport avec la page : expressions régulières POSIX (BRE / ERE), printf, echo -e,
// tr, sed, diff, dates (strftime), calendrier. Testés avec `node --test`. Les erreurs sont des `ErreurTexte` (message technique
// court) que les commandes habillent avec leur nom.

import { risqueDeBlocage } from './regex-sure.js';

/** Une erreur d'un algorithme de texte : `code` (traduit par l'interface via `textes.erreursTexte[code]`) et `detail` facultatif. */
export class ErreurTexte extends Error {
  constructor(code, detail = '') { super(code); this.code = code; this.detail = detail; }
}
const erreur = (code, detail) => new ErreurTexte(code, detail);

// ------------------------------------------------------------------------------------------- expressions régulières POSIX
const CLASSES = {
  alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v', blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~', print: ' -~', graph: '!-~', cntrl: '\\x00-\\x1f\\x7f', xdigit: '0-9A-Fa-f',
};
const echapper = (c) => (/[\\^$.*+?()[\]{}|\/-]/.test(c) ? `\\${c}` : c);

/**
 * Traduit une expression régulière POSIX (BRE par défaut, ERE avec `etendu`) en expression JavaScript.
 * @returns {RegExp}
 */
export function regexPosix(motif, { etendu = false, insensible = false, global = false, multiligne = false } = {}) {
  let sortie = '';
  const n = motif.length;
  let i = 0;
  let debutPossible = true; // début d'expression (ou après « \( » / « \| ») : « * » y est ordinaire et « ^ » est une ancre
  while (i < n) {
    const c = motif[i];
    if (c === '[') {
      let j = i + 1; let classe = '[';
      if (motif[j] === '^') { classe += '^'; j++; }
      if (motif[j] === ']') { classe += '\\]'; j++; }
      let ferme = false;
      while (j < n) {
        if (motif[j] === ']') { ferme = true; break; }
        if (motif[j] === '[' && motif[j + 1] === ':') {
          const f = motif.indexOf(':]', j + 2);
          if (f > 0) { const nom = motif.slice(j + 2, f); if (!(nom in CLASSES)) throw erreur('classe'); classe += CLASSES[nom]; j = f + 2; continue; }
        }
        if (motif[j] === '\\' && 'ntrfv'.includes(motif[j + 1] ?? ' ')) { classe += `\\${motif[j + 1]}`; j += 2; continue; } // `[\r]` : GNU sed lit ces échappements aussi dans les crochets
        if (motif[j] === '\\' || motif[j] === '[') { classe += `\\${motif[j]}`; j++; continue; }
        classe += motif[j]; j++;
      }
      if (!ferme) throw erreur('crochet');
      sortie += `${classe}]`; i = j + 1; debutPossible = false; continue;
    }
    if (c === '\\') {
      const d = motif[i + 1];
      i += 2;
      if (d === undefined) throw erreur('barre');
      if (!etendu && d === '(') { sortie += '('; debutPossible = true; continue; }
      if (!etendu && d === ')') { sortie += ')'; debutPossible = false; continue; }
      if (!etendu && d === '|') { sortie += '|'; debutPossible = true; continue; }
      if (!etendu && (d === '{' || d === '}' || d === '+' || d === '?')) { sortie += d; debutPossible = false; continue; }
      if (d === '<') sortie += '\\b(?=\\w)';
      else if (d === '>') sortie += '\\b(?<=\\w)';
      else if ('wWsSbB'.includes(d)) sortie += `\\${d}`;
      else if (/[1-9]/.test(d)) sortie += `\\${d}`;
      else if ('ntrfv'.includes(d)) sortie += `\\${d}`; // les échappements de GNU sed : \n \t \r \f \v
      else sortie += echapper(d);
      debutPossible = false; continue;
    }
    i++;
    if (c === '*') { sortie += debutPossible && !etendu ? '\\*' : '*'; if (!(debutPossible && !etendu)) debutPossible = false; continue; }
    if (c === '^') { if (etendu || debutPossible) { sortie += '^'; continue; } sortie += '\\^'; continue; }
    if (c === '$') {
      const fin = i >= n || (!etendu && (motif.startsWith('\\)', i) || motif.startsWith('\\|', i)));
      sortie += etendu || fin ? '$' : '\\$'; debutPossible = false; continue;
    }
    if (c === '.') { sortie += '.'; debutPossible = false; continue; }
    if (etendu) {
      if (c === '(') { sortie += '('; debutPossible = true; continue; }
      if (c === '|') { sortie += '|'; debutPossible = true; continue; }
      if (c === '{') { const m = /^\{\d*(,\d*)?\}/.exec(motif.slice(i - 1)); if (m && m[0] !== '{}' && m[0] !== '{,}') { sortie += m[0]; i += m[0].length - 1; debutPossible = false; continue; } sortie += '\\{'; debutPossible = false; continue; }
      if (')+?'.includes(c)) { sortie += c; debutPossible = false; continue; }
    }
    sortie += echapper(c);
    debutPossible = false;
  }
  let re;
  try { re = new RegExp(sortie, `${global ? 'g' : ''}${insensible ? 'i' : ''}${multiligne ? 'm' : ''}`); } catch { throw erreur('regex'); }
  if (risqueDeBlocage(sortie)) throw erreur('regexLourde'); // refusée : elle pourrait figer l'onglet (voir regex-sure.js)
  return re;
}

// ------------------------------------------------------------------------------------------------------- échappements
/** Un octet produit par `\NNN` ou `\xHH` : tel quel en dessous de 128, sinon un marqueur (U+DC80…U+DCFF) que `fusionnerOctets` recompose en UTF-8. */
const octetEchappe = (v) => { const o = v & 255; return o < 128 ? String.fromCharCode(o) : String.fromCharCode(0xDC00 + o); }; // \400 = 0 : seuls les 8 derniers bits comptent, comme dans bash

/** Recompose les octets marqués par `octetEchappe` en caractères UTF-8 (`\303\251` donne é). Un octet invalide donne U+FFFD, comme `$'…'`. */
export function fusionnerOctets(texte) {
  return texte.replace(/[\uDC80-\uDCFF]+/g, (m) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(m, (c) => c.charCodeAt(0) - 0xDC00)));
}

/**
 * Les séquences d'échappement de `echo -e` et du format de `printf` (\n, \t, \\, \0NNN, \xHH, \uHHHH, \c : fin de la sortie).
 * `\NNN` et `\xHH` sont des OCTETS comme dans bash : plusieurs octets de suite forment un caractère UTF-8. `brut` : garder les octets marqués
 * (l'appelant les fusionne lui-même, quand le texte est assemblé en plusieurs morceaux). `echo` : les règles de `echo -e`, qui ne connaît pas
 * `\NNN` sans zéro initial (`\0NNN` seulement) : `echo -e '\303'` affiche `\303`.
 */
export function echappements(texte, { arret = true, brut = false, echo = false } = {}) {
  let sortie = ''; let fin = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (c !== '\\' || i + 1 >= texte.length) { sortie += c; continue; }
    const d = texte[++i];
    if (d === 'n') sortie += '\n'; else if (d === 't') sortie += '\t'; else if (d === 'r') sortie += '\r'; else if (d === '\\') sortie += '\\';
    else if (d === 'a') sortie += '\u0007'; else if (d === 'b') sortie += '\b'; else if (d === 'f') sortie += '\f'; else if (d === 'v') sortie += '\v';
    else if (d === 'e' || d === 'E') sortie += '\u001b'; else if (d === '"') sortie += '"'; else if (d === "'") sortie += "'";
    else if (d === 'c' && arret) { fin = true; break; }
    else if (d === '0') { const m = /^[0-7]{0,3}/.exec(texte.slice(i + 1)); sortie += octetEchappe(m[0] === '' ? 0 : parseInt(m[0], 8)); i += m[0].length; }
    else if (d >= '1' && d <= '7' && !echo) { const m = /^[0-7]{1,3}/.exec(texte.slice(i)); sortie += octetEchappe(parseInt(m[0], 8)); i += m[0].length - 1; }
    else if (d === 'x') { const m = /^[0-9a-fA-F]{1,2}/.exec(texte.slice(i + 1)); if (m) { sortie += octetEchappe(parseInt(m[0], 16)); i += m[0].length; } else sortie += '\\x'; }
    else if (d === 'u') { const m = /^[0-9a-fA-F]{1,4}/.exec(texte.slice(i + 1)); if (m) { sortie += String.fromCharCode(parseInt(m[0], 16)); i += m[0].length; } else sortie += '\\u'; }
    else sortie += `\\${d}`;
  }
  return { texte: brut ? sortie : fusionnerOctets(sortie), fin };
}

/** Vrai si le texte contient un caractère de contrôle (ou DEL) : bash le cite alors en « $'…' ». */
export const aControle = (v) => /[\u0000-\u001f\u007f]/.test(v);

/** « $'…' » : la forme que bash utilise pour %q et ${v@Q} quand le texte contient des caractères de contrôle. */
export function citerAnsiC(v) {
  const noms = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 27: '\\E' };
  let t = '';
  for (const c of v) {
    const k = c.codePointAt(0);
    if (c === "'") t += "\\'"; else if (c === '\\') t += '\\\\';
    else if (noms[k]) t += noms[k]; else if (k < 32 || k === 127) t += `\\${k.toString(8).padStart(3, '0')}`;
    else t += c;
  }
  return `$'${t}'`;
}

/** ${v@Q} : entre apostrophes (une apostrophe devient '\''), ou en « $'…' » avec des caractères de contrôle ; vide : ''. */
export function citerSimple(v) { return aControle(v) ? citerAnsiC(v) : `'${v.replace(/'/g, "'\\''")}'`; }

/** printf %q : chaque caractère spécial précédé d'une barre oblique inverse ; « $'…' » avec des caractères de contrôle ; vide : ''. */
export function citerBarre(v) {
  if (v === '') return "''";
  if (aControle(v)) return citerAnsiC(v);
  return v.replace(/[ !"$&'()*,;<>?[\\\]^`{|}]/g, '\\$&').replace(/^[#~]/, '\\$&');
}

/** `printf format arg…` : %s %d %i %u %x %X %o %c %f %e %g %b %q %%, largeur, précision, drapeaux ; le format se répète tant qu'il reste des arguments. */
export function formaterPrintf(format, valeurs, { maintenant = () => new Date() } = {}) {
  let sortie = ''; let k = 0; let arret = false;
  const numero = (v) => { if (v === undefined || v === '') return 0; if (/^['"]./.test(v)) return v.codePointAt(1); const x = Number(/^0[xX]/.test(v) ? v : v.replace(/^\+/, '')); return Number.isNaN(x) ? 0 : x; };
  const tour = () => {
    const re = /%(?:([-+ #0]*)(\*|\d+)?(?:\.(\*|\d+)?)?([sdiuxXofeEgGcbq%]|\([^)]*\)T)|(.?))|\\(?:[0-7]{1,3}|x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|c|.)/gs;
    let dernier = 0; let consomme = 0; let m;
    while ((m = re.exec(format)) !== null) {
      sortie += echappements(format.slice(dernier, m.index), { arret: false, brut: true }).texte;
      dernier = m.index + m[0].length;
      if (m[0][0] === '\\') { const e = echappements(m[0], { brut: true }); sortie += e.texte; if (e.fin) { arret = true; return consomme; } continue; }
      const [, drap = '', larg, prec, spec] = m;
      if (spec === undefined) { sortie += m[0]; continue; }
      if (spec === '%') { sortie += '%'; continue; }
      const prend = () => { consomme++; return valeurs[k++]; };
      let largeur = larg === '*' ? numero(prend()) : larg === undefined ? 0 : Number(larg);
      const precision = prec === '*' ? numero(prend()) : prec === undefined ? (m[0].includes('.') ? 0 : null) : Number(prec);
      let gauche = drap.includes('-'); if (largeur < 0) { gauche = true; largeur = -largeur; }
      const v = prend();
      let t;
      if (spec === 's') { t = v ?? ''; if (precision !== null) t = t.slice(0, precision); }
      else if (spec === 'b') { const e = echappements(v ?? '', { brut: true }); t = e.texte; if (e.fin) arret = true; }
      else if (spec === 'q') t = citerBarre(v ?? '');
      else if (spec.length > 1) { // %(format)T : une date (secondes depuis 1970 ; -1 ou rien : maintenant)
        const sec = v === undefined ? -1 : numero(v);
        t = formaterDate(sec < 0 ? maintenant() : new Date(sec * 1000), spec.slice(1, -2), { langue: 'en' });
      }
      else if (spec === 'c') t = (v ?? '').slice(0, 1);
      else {
        let x = numero(v);
        if ('dixXou'.includes(spec)) {
          x = Math.trunc(x);
          let chiffres = spec === 'd' || spec === 'i' ? String(Math.abs(x)) : (spec === 'u' ? String(x < 0 ? x + 2 ** 64 : x) : (x < 0 ? BigInt.asUintN(64, BigInt(x)) : BigInt(x)).toString(spec === 'o' ? 8 : 16));
          if (spec === 'X') chiffres = chiffres.toUpperCase();
          if (precision !== null) chiffres = chiffres.padStart(precision, '0');
          if (drap.includes('#') && x !== 0) chiffres = (spec === 'o' ? '0' : spec === 'x' ? '0x' : spec === 'X' ? '0X' : '') + chiffres;
          const signe = (spec === 'd' || spec === 'i') ? (x < 0 ? '-' : drap.includes('+') ? '+' : drap.includes(' ') ? ' ' : '') : '';
          t = signe + chiffres;
          if (drap.includes('0') && !gauche && precision === null && t.length < largeur) t = signe + chiffres.padStart(largeur - signe.length, '0');
        } else {
          const p = precision ?? 6;
          let corps = spec === 'f' ? Math.abs(x).toFixed(p) : spec === 'e' || spec === 'E' ? Math.abs(x).toExponential(p).replace(/e([+-])(\d)$/, 'e$10$2') : String(Number(Math.abs(x).toPrecision(p || 1)));
          if (spec === 'E') corps = corps.toUpperCase();
          const signe = x < 0 || Object.is(x, -0) ? '-' : drap.includes('+') ? '+' : drap.includes(' ') ? ' ' : '';
          t = signe + corps;
          if (drap.includes('0') && !gauche && t.length < largeur) t = signe + corps.padStart(largeur - signe.length, '0');
        }
      }
      sortie += gauche ? t.padEnd(largeur) : t.padStart(largeur);
    }
    sortie += echappements(format.slice(dernier), { arret: false, brut: true }).texte.replace(/\0$/, '');
    return consomme;
  };
  let c = tour();
  while (!arret && k < valeurs.length && c > 0) c = tour();
  return fusionnerOctets(sortie);
}

// ----------------------------------------------------------------------------------------------------------------- tr
const CLASSES_TR = {
  alpha: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', digit: '0123456789', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz',
  alnum: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', space: ' \t\n\r\f\v', blank: ' \t', punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~', xdigit: '0123456789abcdefABCDEF',
};
/** Développe un ensemble de `tr` : a-z, [:alpha:], \n, \\, \NNN. */
export function ensembleTr(spec) {
  const e = []; const s = [...spec];
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (c === '[' && s[i + 1] === ':') { const f = spec.indexOf(':]', i + 2); if (f > 0) { const nom = [...spec].slice(i + 2).join('').slice(0, f - i - 2); if (nom in CLASSES_TR) { e.push(...CLASSES_TR[nom]); i = [...spec.slice(0, f + 2)].length - 1; continue; } } }
    if (c === '\\' && i + 1 < s.length) {
      const d = s[++i];
      if (/[0-7]/.test(d)) { const m = /^[0-7]{1,3}/.exec(s.slice(i).join('')); c = String.fromCharCode(parseInt(m[0], 8)); i += m[0].length - 1; }
      else c = { n: '\n', t: '\t', r: '\r', '\\': '\\', a: '\u0007', b: '\b', f: '\f', v: '\v' }[d] ?? d;
    }
    if (s[i + 1] === '-' && i + 2 < s.length) {
      let fin = s[i + 2]; let saut = 2;
      if (fin === '\\' && i + 3 < s.length) { fin = { n: '\n', t: '\t', '\\': '\\' }[s[i + 3]] ?? s[i + 3]; saut = 3; }
      const a = c.codePointAt(0); const b = fin.codePointAt(0);
      if (b < a) throw erreur('intervalle', `${c}-${fin}`);
      for (let x = a; x <= b; x++) e.push(String.fromCodePoint(x));
      i += saut; continue;
    }
    e.push(c);
  }
  return e;
}

/** `tr` : { supprimer, compresser, complementer } ; set2 vide avec `supprimer` ; set2 plus court : son dernier signe est répété. */
export function tr(texte, set1, set2, options = {}) {
  // Comme GNU tr, qui travaille octet par octet : « é » compte pour deux signes (« tr é e » donne « ee »). On passe donc par des chaînes d'octets.
  const enOctets = (s) => { let r = ''; for (const o of new TextEncoder().encode(s)) r += String.fromCharCode(o); return r; };
  const sortie = trOctets(enOctets(texte), enOctets(set1), set2 === null ? null : enOctets(set2), options);
  return new TextDecoder().decode(Uint8Array.from(sortie, (c) => c.charCodeAt(0)));
}

function trOctets(texte, set1, set2, { supprimer = false, compresser = false, complementer = false } = {}) {
  let a = ensembleTr(set1);
  const b = set2 === null ? [] : ensembleTr(set2);
  const dans = (c) => (complementer ? !a.includes(c) : a.includes(c));
  let sortie = ''; let precedent = null;
  const table = new Map();
  if (!complementer && b.length > 0) a.forEach((c, k) => { if (!table.has(c)) table.set(c, b[Math.min(k, b.length - 1)]); });
  for (const c of texte) {
    if (!dans(c)) { sortie += c; precedent = null; continue; }
    if (supprimer) continue;
    const r = complementer ? (b.length > 0 ? b.at(-1) : c) : (table.get(c) ?? c);
    if (compresser && precedent === r) continue;
    sortie += r; precedent = r;
  }
  return sortie;
}

// ----------------------------------------------------------------------------------------------------------------- sed
/**
 * Analyse un script `sed` : un tableau d'instructions { adr1, adr2, nie, cmd, ... }.
 * Prend en charge : adresses (n, $, /re/, n,m, n,+k, n~k, /a/,/b/, !), {…}, s y d p n N q Q a i c = h H g G x b t T :étiquette z l.
 */
export function analyserSed(script, { etendu = false } = {}) {
  const s = script; let i = 0; const out = []; const pile = [];
  const blancs = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++; };
  const lireDelim = (d, regex) => {
    let t = '';
    while (i < s.length && s[i] !== d) {
      if (s[i] === '\\' && i + 1 < s.length) { if (s[i + 1] === d) { t += d === '\n' ? '\n' : (regex && '.*[]^$+?(){}|'.includes(d) ? `\\${d}` : d); i += 2; continue; } if (s[i + 1] === 'n' && regex) { t += '\n'; i += 2; continue; } t += s[i] + s[i + 1]; i += 2; continue; }
      if (regex && s[i] === '[') { // dans une classe, le séparateur est ordinaire
        let j = i + 1; if (s[j] === '^') j++; if (s[j] === ']') j++;
        while (j < s.length && s[j] !== ']') { if (s[j] === '[' && s[j + 1] === ':') { const f = s.indexOf(':]', j + 2); if (f > 0) { j = f + 2; continue; } } j++; }
        t += s.slice(i, j + 1); i = j + 1; continue;
      }
      t += s[i++];
    }
    if (i >= s.length) throw erreur('inachevee');
    i++; return t;
  };
  const adresse = () => {
    blancs();
    if (s[i] === '$') { i++; return { t: 'fin' }; }
    if (/\d/.test(s[i] ?? '')) {
      const m = /^\d+/.exec(s.slice(i)); i += m[0].length; const n = Number(m[0]);
      if (s[i] === '~') { i++; const m2 = /^\d+/.exec(s.slice(i)) ?? ['0']; i += m2[0].length; return { t: 'pas', debut: n, pas: Number(m2[0]) }; }
      return { t: 'n', n };
    }
    if (s[i] === '/' || s[i] === '\\') {
      let d = '/'; if (s[i] === '\\') { i++; d = s[i]; } i++;
      const motif = lireDelim(d, true); let ins = false;
      while (s[i] === 'I' || s[i] === 'M') { if (s[i] === 'I') ins = true; i++; }
      return { t: 're', re: motif === '' ? null : regexPosix(motif, { etendu, insensible: ins }) };
    }
    return null;
  };
  while (i < s.length) {
    while (i < s.length && /[\s;]/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === '#') { while (i < s.length && s[i] !== '\n') i++; continue; }
    const ins = { adr1: null, adr2: null, nie: false, actif: false };
    ins.adr1 = adresse();
    if (ins.adr1) {
      blancs();
      if (s[i] === ',') {
        i++; blancs();
        if (s[i] === '+' || s[i] === '~') { const t = s[i++]; const m = /^\d+/.exec(s.slice(i)); if (!m) throw erreur('adresse'); i += m[0].length; ins.adr2 = { t: t === '+' ? 'plus' : 'multiple', n: Number(m[0]) }; }
        else { ins.adr2 = adresse(); if (!ins.adr2) throw erreur('adresse'); }
      }
    }
    blancs();
    while (s[i] === '!') { ins.nie = true; i++; blancs(); }
    const c = s[i++];
    if (c === undefined) throw erreur('manquante');
    ins.cmd = c;
    if (c === '{') { pile.push(out.length); out.push(ins); continue; }
    if (c === '}') { const debut = pile.pop(); if (debut === undefined) throw erreur('accolade'); out[debut].fin = out.length; out.push(ins); continue; }
    if (c === 's') {
      const d = s[i++]; if (d === undefined || d === '\n' || d === '\\') throw erreur('sInachevee');
      ins.motif = lireDelim(d, true);
      let rempl = ''; // le remplacement garde ses \ (traités à l'exécution)
      while (i < s.length && s[i] !== d) { if (s[i] === '\\' && i + 1 < s.length) { rempl += s[i] + s[i + 1]; i += 2; } else rempl += s[i++]; }
      if (i >= s.length) throw erreur('sInachevee');
      i++; ins.rempl = rempl; ins.g = false; ins.p = false; ins.n = 0; let insens = false;
      while (i < s.length && /[gpiI0-9eMm]/.test(s[i])) {
        if (s[i] === 'g') ins.g = true; else if (s[i] === 'p') ins.p = true; else if (s[i] === 'i' || s[i] === 'I') insens = true; else if (/\d/.test(s[i])) { const m = /^\d+/.exec(s.slice(i)); ins.n = Number(m[0]); i += m[0].length - 1; }
        i++;
      }
      ins.re = ins.motif === '' ? null : regexPosix(ins.motif, { etendu, insensible: insens, global: true });
      out.push(ins); continue;
    }
    if (c === 'y') {
      const d = s[i++]; const a = lireDelim(d, false); const b = lireDelim(d, false);
      const A = [...a.replace(/\\(.)/g, (_, x) => (x === 'n' ? '\n' : x === 't' ? '\t' : x))]; const B = [...b.replace(/\\(.)/g, (_, x) => (x === 'n' ? '\n' : x === 't' ? '\t' : x))];
      if (A.length !== B.length) throw erreur('yLongueur');
      ins.table = new Map(A.map((x, k) => [x, B[k]])); out.push(ins); continue;
    }
    if (c === 'a' || c === 'i' || c === 'c') {
      blancs();
      if (s[i] === '\\') { i++; blancs(); if (s[i] === '\n') i++; }
      let t = ''; while (i < s.length && s[i] !== '\n') { if (s[i] === '\\' && i + 1 < s.length) { t += s[i + 1] === 'n' ? '\n' : s[i + 1]; i += 2; } else t += s[i++]; }
      ins.texte = t; out.push(ins); continue;
    }
    if (c === 'b' || c === 't' || c === 'T' || c === ':') {
      blancs(); let nom = ''; while (i < s.length && !/[\n;}]/.test(s[i])) nom += s[i++]; ins.nom = nom.trim();
      if (c === ':' && ins.nom === '') throw erreur('etiquette');
      out.push(ins); continue;
    }
    if (c === 'q' || c === 'Q') { const m = /^\s*(\d+)/.exec(s.slice(i)); if (m) { ins.code = Number(m[1]); i += m[0].length; } out.push(ins); continue; }
    if ('dDpPnNg Gh Hx=zl'.replace(/ /g, '').includes(c)) { out.push(ins); continue; }
    throw erreur('inconnue', c);
  }
  if (pile.length > 0) throw erreur('accoladeOuverte');
  return out;
}

function remplacement(ins, m, groupes) {
  let sortie = '';
  const r = ins.rempl;
  for (let i = 0; i < r.length; i++) {
    const c = r[i];
    if (c === '&') sortie += m;
    else if (c === '\\' && i + 1 < r.length) {
      const d = r[++i];
      if (/\d/.test(d)) sortie += groupes[Number(d)] ?? (d === '0' ? m : '');
      else if (d === 'n') sortie += '\n'; else if (d === 't') sortie += '\t'; else if (d === 'r') sortie += '\r'; else if (d === 'f') sortie += '\f'; else if (d === 'v') sortie += '\v';
      else sortie += d;
    } else sortie += c;
  }
  return sortie;
}

/** Exécute un script `sed` (déjà analysé) sur un tableau de lignes. @returns {{ sortie: string, code: number }} */
export function executerSed(instructions, lignes, { silencieux = false, sansNlFinal = false, fichiers = null } = {}) {
  const etiquettes = new Map(); instructions.forEach((ins, k) => { if (ins.cmd === ':') etiquettes.set(ins.nom, k); });
  let sortie = ''; let attente = ''; let tenu = ''; let pos = 0; let code = 0; let arret = false;
  const total = lignes.length;
  const emettre = (t) => { sortie += `${t}\n`; };
  let numero = 0;
  const correspond = (a, ligne) => {
    if (a.t === 'n') return numero === a.n;
    if (a.t === 'fin') return numero === total;
    if (a.t === 'pas') return a.pas <= 0 ? numero === a.debut : numero >= a.debut && (numero - a.debut) % a.pas === 0;
    if (a.t === 're') { const re = a.re ?? dernierRe; if (!re) throw erreur('aucuneRegex'); dernierRe = re; re.lastIndex = 0; return re.test(ligne); }
    return false;
  };
  let dernierRe = null;
  const selectionne = (ins, ligne) => {
    let ok;
    if (!ins.adr1) ok = true;
    else if (!ins.adr2) ok = correspond(ins.adr1, ligne);
    else if (ins.actif) {
      if (ins.adr2.t === 'n') { ok = true; if (numero >= ins.adr2.n) ins.actif = false; if (numero > ins.adr2.n) { ins.actif = false; ok = correspond(ins.adr1, ligne); if (ok) ins.actif = ins.adr2.t !== 'n' || ins.adr2.n > numero; } }
      else if (ins.adr2.t === 'plus') { ok = true; if (numero >= ins.fin2) ins.actif = false; }
      else if (ins.adr2.t === 'multiple') { ok = true; if (numero % ins.adr2.n === 0) ins.actif = false; }
      else { ok = true; if (correspond(ins.adr2, ligne)) ins.actif = false; }
    } else if (correspond(ins.adr1, ligne)) {
      ok = true;
      const a2 = ins.adr2;
      if (a2.t === 'n') ins.actif = a2.n > numero;
      else if (a2.t === 'plus') { ins.fin2 = numero + a2.n; ins.actif = a2.n > 0; }
      else if (a2.t === 'multiple') ins.actif = a2.n > 0 && numero % a2.n !== 0;
      else ins.actif = true;
    } else ok = false;
    return ok !== ins.nie;
  };
  instructions.forEach((x) => { x.actif = false; });
  let garde = 0; let travail = 0;
  let relire = true;
  while ((pos < total || !relire) && !arret) {
    if (relire) { attente = lignes[pos]; numero = ++pos; } else relire = true; // « D » : on recommence sans lire de nouvelle ligne
    let substitue = false; let supprime = false; let ajoute = '';
    let pc = 0;
    cycle: while (pc < instructions.length) {
      if (++garde > 5_000_000) throw erreur('boucle');
      // Une boucle qui fait grossir le texte (`:a;s/a/aa/;ta`) recopie de plus en plus : on borne aussi le travail (en caractères traités).
      travail += attente.length + 1;
      if (travail > 400_000_000) throw erreur('boucle');
      const ins = instructions[pc];
      if (ins.cmd === '}' || ins.cmd === ':') { pc++; continue; }
      if (!selectionne(ins, attente)) { pc = ins.cmd === '{' ? ins.fin + 1 : pc + 1; continue; }
      switch (ins.cmd) {
        case '{': break;
        case 's': {
          const re = ins.re ?? dernierRe; if (!re) throw erreur('aucuneRegex'); dernierRe = re;
          re.lastIndex = 0; let n = 0; let res = ''; let dernier = 0; let m; let fait = false;
          while ((m = re.exec(attente)) !== null) {
            n++;
            if (m[0] === '' && m.index === re.lastIndex) re.lastIndex++;
            if (ins.n === 0 || n >= ins.n) {
              if (ins.n === 0 || n === ins.n || ins.g) { res += attente.slice(dernier, m.index) + remplacement(ins, m[0], m); dernier = m.index + m[0].length; fait = true; if (!ins.g) break; }
            }
            if (m[0] === '' && re.lastIndex > attente.length) break;
          }
          if (fait) { attente = res + attente.slice(dernier); substitue = true; if (ins.p) emettre(attente); }
          break;
        }
        case 'y': attente = [...attente].map((c) => ins.table.get(c) ?? c).join(''); break;
        case 'd': supprime = true; break cycle;
        case 'D': { const k = attente.indexOf('\n'); supprime = true; if (k >= 0) { attente = attente.slice(k + 1); relire = false; } break cycle; }
        case 'p': emettre(attente); break;
        case 'P': emettre(attente.split('\n')[0]); break;
        case '=': sortie += `${numero}\n`; break;
        case 'l': emettre(`${[...attente].map((c) => (c === '\\' ? '\\\\' : c === '\t' ? '\\t' : c === '\n' ? '\\n' : c < ' ' ? `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}` : c)).join('')}$`); break;
        case 'n': if (pos >= total) { if (!silencieux) emettre(attente); arret = true; supprime = true; break cycle; } if (!silencieux) emettre(attente); attente = lignes[pos]; numero = ++pos; break;
        case 'N': if (pos >= total) { arret = true; break cycle; } attente += `\n${lignes[pos]}`; numero = ++pos; break;
        case 'q': arret = true; if (ins.code) code = ins.code; break cycle;
        case 'Q': arret = true; supprime = true; if (ins.code) code = ins.code; break cycle;
        case 'a': ajoute += `${ins.texte}\n`; break;
        case 'i': sortie += `${ins.texte}\n`; break;
        case 'c': if (!ins.adr2 || !ins.actif) sortie += `${ins.texte}\n`; supprime = true; break cycle;
        case 'h': tenu = attente; break;
        case 'H': tenu += `\n${attente}`; break;
        case 'g': attente = tenu; break;
        case 'G': attente += `\n${tenu}`; break;
        case 'x': [attente, tenu] = [tenu, attente]; break;
        case 'z': attente = ''; break;
        case 'b': if (ins.nom === '') break cycle; if (!etiquettes.has(ins.nom)) throw erreur('etiquetteIntrouvable', ins.nom); pc = etiquettes.get(ins.nom); continue cycle;
        case 't': if (substitue) { substitue = false; if (ins.nom === '') break cycle; if (!etiquettes.has(ins.nom)) throw erreur('etiquetteIntrouvable', ins.nom); pc = etiquettes.get(ins.nom); continue cycle; } break;
        case 'T': if (!substitue) { if (ins.nom === '') break cycle; pc = etiquettes.get(ins.nom); continue cycle; } substitue = false; break;
        default: break;
      }
      pc++;
    }
    if (!supprime && !silencieux) emettre(attente);
    sortie += ajoute;
  }
  if (sansNlFinal && sortie.endsWith('\n') && fichiers === null) sortie = sortie.slice(0, -1);
  return { sortie, code };
}

// ----------------------------------------------------------------------------------------------------------------- diff
/** La plus longue sous-suite commune de deux tableaux de lignes ; retourne des opérations [{ t: '=' | '-' | '+', ligne, i, j }]. */
export function operationsDiff(a, b, { insensible = false, ignorerBlancs = false } = {}) {
  const norm = (l) => { let x = l; if (ignorerBlancs === 'tout') x = x.replace(/\s+/g, ''); else if (ignorerBlancs) x = x.replace(/\s+/g, ' ').trim(); if (insensible) x = x.toLowerCase(); return x; };
  const A = a.map(norm); const B = b.map(norm);
  let debut = 0; while (debut < A.length && debut < B.length && A[debut] === B[debut]) debut++;
  let fa = A.length; let fb = B.length; while (fa > debut && fb > debut && A[fa - 1] === B[fb - 1]) { fa--; fb--; }
  const n = fa - debut; const m = fb - debut;
  if (n * m > 25_000_000) throw erreur('tropDifferents');
  const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = A[debut + i] === B[debut + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const ops = [];
  for (let i = 0; i < debut; i++) ops.push({ t: '=', ligne: a[i], i, j: i });
  let i = 0; let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[debut + i] === B[debut + j]) { ops.push({ t: '=', ligne: a[debut + i], i: debut + i, j: debut + j }); i++; j++; }
    else if (i < n && (j >= m || t[i + 1][j] >= t[i][j + 1])) { ops.push({ t: '-', ligne: a[debut + i], i: debut + i, j: debut + j }); i++; }
    else { ops.push({ t: '+', ligne: b[debut + j], i: debut + i, j: debut + j }); j++; }
  }
  for (let k = fa; k < A.length; k++) ops.push({ t: '=', ligne: a[k], i: k, j: k - fa + fb });
  return ops;
}

/** Le diff « normal » (a,b en lignes). */
export function diffNormal(a, b, options) {
  const ops = operationsDiff(a, b, options); let sortie = '';
  let k = 0;
  while (k < ops.length) {
    if (ops[k].t === '=') { k++; continue; }
    let f = k; while (f < ops.length && ops[f].t !== '=') f++;
    const bloc = ops.slice(k, f); const sup = bloc.filter((o) => o.t === '-'); const aj = bloc.filter((o) => o.t === '+');
    const plage = (x, y) => (x === y ? `${x}` : `${x},${y}`);
    const i0 = bloc[0].i; const j0 = bloc[0].j;
    const gauche = sup.length ? plage(i0 + 1, i0 + sup.length) : `${i0}`;
    const droite = aj.length ? plage(j0 + 1, j0 + aj.length) : `${j0}`;
    sortie += `${gauche}${sup.length && aj.length ? 'c' : sup.length ? 'd' : 'a'}${droite}\n`;
    for (const o of sup) sortie += `< ${o.ligne}\n`;
    if (sup.length && aj.length) sortie += '---\n';
    for (const o of aj) sortie += `> ${o.ligne}\n`;
    k = f;
  }
  return sortie;
}

/** Le diff unifié (-u), avec `contexte` lignes autour des changements. */
export function diffUnifie(a, b, nomA, nomB, { contexte = 3, ...options } = {}) {
  const ops = operationsDiff(a, b, options);
  if (!ops.some((o) => o.t !== '=')) return '';
  let sortie = `--- ${nomA}\n+++ ${nomB}\n`;
  let k = 0;
  while (k < ops.length) {
    while (k < ops.length && ops[k].t === '=') k++;
    if (k >= ops.length) break;
    const debut = Math.max(0, k - contexte);
    let fin = k; let dernierChangement = k;
    while (fin < ops.length) {
      if (ops[fin].t !== '=') dernierChangement = fin;
      if (fin - dernierChangement > 2 * contexte) break;
      fin++;
    }
    const finBloc = Math.min(ops.length, dernierChangement + contexte + 1);
    const bloc = ops.slice(debut, finBloc);
    const na = bloc.filter((o) => o.t !== '+').length; const nb = bloc.filter((o) => o.t !== '-').length;
    const ia = bloc.find((o) => o.t !== '+')?.i ?? bloc[0].i; const ib = bloc.find((o) => o.t !== '-')?.j ?? bloc[0].j;
    const entete = (d, n) => (n === 1 ? `${d + 1}` : `${n === 0 ? d : d + 1},${n}`);
    sortie += `@@ -${entete(ia, na)} +${entete(ib, nb)} @@\n`;
    for (const o of bloc) sortie += `${o.t === '=' ? ' ' : o.t}${o.ligne}\n`;
    k = finBloc;
  }
  return sortie;
}

// ---------------------------------------------------------------------------------------------------------- dates (strftime)
const JOURS = { fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };
const MOIS = { fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const JOURS_COURTS = { fr: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const MOIS_COURTS = { fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'], en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] };
export const nomsJours = (langue) => JOURS[langue] ?? JOURS.en;
export const nomsMois = (langue) => MOIS[langue] ?? MOIS.en;

/** Met en forme une date comme `date +FORMAT` (%Y %m %d %H %M %S %a %A %b %B %e %j %p %I %y %Z %z %s %N %F %T %D %R %c %x %X %u %w %n %t %%). */
export function formaterDate(date, format, { utc = false, langue = 'fr' } = {}) {
  const g = (f) => (utc ? date[`getUTC${f}`]() : date[`get${f}`]());
  const p2 = (x) => String(x).padStart(2, '0');
  const jours = nomsJours(langue); const mois = nomsMois(langue);
  const decal = utc ? 0 : -date.getTimezoneOffset();
  const jourAnnee = () => { const d0 = utc ? Date.UTC(g('FullYear'), 0, 1) : new Date(g('FullYear'), 0, 1).getTime(); const d1 = utc ? Date.UTC(g('FullYear'), g('Month'), g('Date')) : new Date(g('FullYear'), g('Month'), g('Date')).getTime(); return Math.round((d1 - d0) / 86400000) + 1; };
  const r = (f) => {
    switch (f) {
      case 'Y': return String(g('FullYear')); case 'y': return p2(g('FullYear') % 100); case 'C': return p2(Math.floor(g('FullYear') / 100));
      case 'm': return p2(g('Month') + 1); case 'd': return p2(g('Date')); case 'e': return String(g('Date')).padStart(2, ' ');
      case 'H': return p2(g('Hours')); case 'k': return String(g('Hours')).padStart(2, ' '); case 'I': return p2(g('Hours') % 12 || 12); case 'l': return String(g('Hours') % 12 || 12).padStart(2, ' ');
      case 'M': return p2(g('Minutes')); case 'S': return p2(g('Seconds')); case 'N': return `${String(date.getMilliseconds()).padStart(3, '0')}000000`;
      case 'p': return g('Hours') < 12 ? 'AM' : 'PM'; case 'P': return g('Hours') < 12 ? 'am' : 'pm';
      case 'a': return (JOURS_COURTS[langue] ?? JOURS_COURTS.en)[g('Day')]; case 'A': return jours[g('Day')];
      case 'b': case 'h': return (MOIS_COURTS[langue] ?? MOIS_COURTS.en)[g('Month')]; case 'B': return mois[g('Month')];
      case 'j': return String(jourAnnee()).padStart(3, '0'); case 'u': return String(g('Day') || 7); case 'w': return String(g('Day'));
      case 's': return String(Math.floor(date.getTime() / 1000)); case 'n': return '\n'; case 't': return '\t'; case '%': return '%';
      case 'Z': return utc ? 'UTC' : (/\(([^)]+)\)/.exec(date.toString())?.[1]?.replace(/[a-zé ]+/g, (x) => x[0].toUpperCase()) ?? 'LOC');
      case 'z': { const a = Math.abs(decal); return `${decal < 0 ? '-' : '+'}${p2(Math.floor(a / 60))}${p2(a % 60)}`; }
      case 'F': return `${r('Y')}-${r('m')}-${r('d')}`; case 'T': return `${r('H')}:${r('M')}:${r('S')}`; case 'D': return `${r('m')}/${r('d')}/${r('y')}`; case 'R': return `${r('H')}:${r('M')}`;
      case 'x': return langue === 'fr' ? `${r('d')}/${r('m')}/${r('Y')}` : r('D'); case 'X': return r('T');
      case 'c': return `${r('a')} ${r('e')} ${r('b')} ${r('T')} ${r('Y')}`;
      default: return `%${f}`;
    }
  };
  return format.replace(/%([-_0^#]?)([A-Za-z%])/g, (tout, drap, f) => {
    let t = r(f);
    if (drap === '-') t = t.replace(/^[0 ]+(?=.)/, ''); else if (drap === '_') t = t.replace(/^0+(?=.)/, (z) => ' '.repeat(z.length)); else if (drap === '^') t = t.toUpperCase();
    return t;
  });
}

/** Analyse une date de `date -d` : ISO, « now », « today », « yesterday », « tomorrow », « @secondes », « +N unités », « N unités ago ». */
export function lireDate(texte, maintenant) {
  const t = texte.trim().toLowerCase();
  if (t === '' || t === 'now' || t === 'maintenant') return new Date(maintenant);
  const j = (d) => new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + d);
  if (t === 'today' || t === 'aujourd’hui' || t === "aujourd'hui") return j(0);
  if (t === 'yesterday' || t === 'hier') return j(-1);
  if (t === 'tomorrow' || t === 'demain') return j(1);
  let m = /^@(-?\d+)$/.exec(t); if (m) return new Date(Number(m[1]) * 1000);
  m = /^([+-]?\d+)\s*(second|sec|minute|min|hour|heure|day|jour|week|semaine|month|mois|year|an)s?\s*(ago)?$/.exec(t);
  if (m) {
    let n = Number(m[1]) * (m[3] ? -1 : 1); const d = new Date(maintenant); const u = m[2];
    if (u === 'second' || u === 'sec') d.setSeconds(d.getSeconds() + n); else if (u === 'minute' || u === 'min') d.setMinutes(d.getMinutes() + n);
    else if (u === 'hour' || u === 'heure') d.setHours(d.getHours() + n); else if (u === 'day' || u === 'jour') d.setDate(d.getDate() + n);
    else if (u === 'week' || u === 'semaine') d.setDate(d.getDate() + 7 * n); else if (u === 'month' || u === 'mois') d.setMonth(d.getMonth() + n); else d.setFullYear(d.getFullYear() + n);
    return d;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?(Z)?$/i.exec(texte.trim());
  if (iso) { const [, y, mo, d, h = '0', mi = '0', s = '0', z] = iso; return z ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)) : new Date(+y, +mo - 1, +d, +h, +mi, +s); }
  return null;
}

/** Le calendrier d'un mois, comme `cal` (semaine commençant le lundi en français, le dimanche en anglais). */
export function calendrier(annee, mois, { langue = 'fr', aujourdhui = null } = {}) {
  const lundi = langue === 'fr';
  const premier = new Date(annee, mois, 1).getDay();
  const decalage = lundi ? (premier + 6) % 7 : premier;
  const jours = new Date(annee, mois + 1, 0).getDate();
  const titre = `${nomsMois(langue)[mois]} ${annee}`;
  const entete = lundi ? ['lu', 'ma', 'me', 'je', 've', 'sa', 'di'] : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  let sortie = `${' '.repeat(Math.max(0, Math.floor((20 - titre.length) / 2)))}${titre}\n${entete.join(' ')}\n`;
  let ligne = '   '.repeat(decalage);
  for (let d = 1; d <= jours; d++) {
    const n = String(d).padStart(2, ' ');
    const aujourd = aujourdhui && aujourdhui.getFullYear() === annee && aujourdhui.getMonth() === mois && aujourdhui.getDate() === d;
    ligne += aujourd ? `\u001b[7m${n}\u001b[0m` : n;
    if ((decalage + d) % 7 === 0) { sortie += `${ligne}\n`; ligne = ''; } else ligne += ' ';
  }
  if (ligne.trim() !== '') sortie += `${ligne.replace(/ $/, '')}\n`;
  return sortie;
}

// ------------------------------------------------------------------------------------------------------------ cat
const CAT_LONGUES = { 'show-all': 'A', 'number-nonblank': 'b', 'show-ends': 'E', 'number': 'n', 'squeeze-blank': 's', 'show-tabs': 'T', 'show-nonprinting': 'v' };

/**
 * Les options de `cat` comme GNU cat : -A -b -e -E -n -s -t -T -u -v, leurs noms longs (une abréviation sans ambiguïté suffit, `--number` gagne
 * sur `--number-nonblank`), `--` et `-` (l'entrée standard). Rend { n, b, E, T, v, s, fichiers } ou { erreur: l'option refusée }.
 * `-b` l'emporte sur `-n`. Un nombre (`-5`) n'est pas une option de cat : c'est une option invalide, comme dans GNU cat.
 */
export function analyserOptionsCat(args) {
  const o = { n: false, b: false, E: false, T: false, v: false, s: false, fichiers: [] };
  const poser = (lettre) => {
    switch (lettre) {
      case 'A': o.v = o.E = o.T = true; return true;
      case 'e': o.v = o.E = true; return true;
      case 't': o.v = o.T = true; return true;
      case 'b': case 'n': case 's': case 'E': case 'T': case 'v': o[lettre] = true; return true;
      case 'u': return true; // sans effet (comme dans GNU cat)
      default: return false;
    }
  };
  let fin = false;
  for (const a of args) {
    if (fin || a === '-' || a[0] !== '-') { o.fichiers.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const nom = a.slice(2);
      const noms = Object.keys(CAT_LONGUES);
      const exact = noms.includes(nom) ? [nom] : noms.filter((x) => x.startsWith(nom));
      if (exact.length !== 1 || nom === '') return { erreur: a };
      poser(CAT_LONGUES[exact[0]]);
      continue;
    }
    for (const lettre of a.slice(1)) if (!poser(lettre)) return { erreur: `-${lettre}` };
  }
  if (o.b) o.n = false;
  return o;
}

/** Un caractère de ligne montré comme `cat -v` (octets UTF-8 un par un : ^A pour 1, ^? pour 127, M-… au-dessus de 127). */
function catVisible(ligne, tabulations) {
  let r = '';
  for (const c of new TextEncoder().encode(ligne)) {
    if (c === 9) r += tabulations ? '^I' : '\t';
    else if (c < 32) r += `^${String.fromCharCode(c + 64)}`;
    else if (c < 127) r += String.fromCharCode(c);
    else if (c === 127) r += '^?';
    else {
      const b = c - 128;
      r += 'M-';
      if (b < 32) r += `^${String.fromCharCode(b + 64)}`;
      else if (b < 127) r += String.fromCharCode(b);
      else r += '^?';
    }
  }
  return r;
}

/**
 * Le texte de tous les fichiers mis bout à bout, mis en forme comme `cat` avec les options de `analyserOptionsCat` : numéros (6 chiffres puis
 * tabulation, la suite d'un fichier à l'autre), lignes vides consécutives réduites à une (`-s`), fin de ligne `$` (`-E`), tabulations `^I` (`-T`),
 * caractères non imprimables (`-v`). La dernière ligne sans saut de ligne n'en reçoit pas, et ne reçoit pas de `$`.
 */
export function catTexte(texte, o) {
  if (texte === '') return '';
  const fin = texte.endsWith('\n');
  const lignes = texte.split('\n');
  if (fin) lignes.pop();
  const sortie = [];
  let numero = 1;
  let precedenteVide = false;
  lignes.forEach((l, i) => {
    const termine = i < lignes.length - 1 || fin;
    const vide = l === '' && termine;
    if (o.s && vide && precedenteVide) return;
    precedenteVide = vide;
    let t = (o.b && !vide) || o.n ? `${String(numero++).padStart(6)}\t` : '';
    let corps = o.v ? catVisible(l, o.T) : o.T ? l.replaceAll('\t', '^I') : l;
    // GNU cat -E : un retour chariot juste avant le saut de ligne se montre ^M (les autres restent bruts, sauf avec -v)
    if (o.E && termine && !o.v && corps.endsWith('\r')) corps = `${corps.slice(0, -1)}^M`;
    t += corps;
    if (o.E && termine) t += '$';
    sortie.push(termine ? `${t}\n` : t);
  });
  return sortie.join('');
}
