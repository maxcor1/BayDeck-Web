// La commande `awk` du shell simulé : un vrai interpréteur du langage AWK (POSIX + les ajouts courants de gawk).
//   programme  = règles « motif { action } », BEGIN, END, fonctions ; champs $0 $1… NF, NR, FNR, FS, OFS, ORS, RS, SUBSEP…
//   expressions = nombres, chaînes, expressions régulières, tableaux associatifs, ?:, ~, in, ++/--, getline, concaténation…
//   fonctions  = length substr index split sub gsub gensub match sprintf sin cos atan2 exp log sqrt int rand srand tolower toupper
//                asort asorti systime strftime strtonum and or xor lshift rshift compl
// L'interpréteur est synchrone : `system()` et `cmd | getline` ne sont donc pas pris en charge ici (message clair) ; `print | cmd`
// et `print > fichier` écrivent à la fin du programme (ou à `close`), dans l'ordre.

import { regexPosix, formaterDate } from './shell-texte.js';

const MAX_PAS = 30_000_000;
const MAX_PROFONDEUR = 200;

class ErreurAwk extends Error {}
class SignalSortie { constructor(code) { this.code = code; } }
class SignalSuivant {}
class SignalFichierSuivant {}

// ------------------------------------------------------------------------------------------------ valeurs
/** Une chaîne qui a l'air d'un nombre (champ, ligne lue, -v…) : comparée comme un nombre si l'autre côté l'est aussi. */
class NumChaine { constructor(s, n) { this.s = s; this.n = n; } }
const NUM_COMPLET = /^[ \t\n]*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[ \t\n]*$/;
const NUM_DEBUT = /^[ \t\n]*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
const INF_NAN = /^[ \t\n]*([-+])(inf|infinity|nan)/i;
const versNombre = (s) => {
  const m = NUM_DEBUT.exec(s);
  if (m) return Number(m[0]);
  const x = INF_NAN.exec(s);
  if (x) return x[2].toLowerCase() === 'nan' ? (x[1] === '-' ? -NaN : NaN) : (x[1] === '-' ? -Infinity : Infinity);
  return 0;
};
const faitChaine = (s) => (NUM_COMPLET.test(s) ? new NumChaine(s, Number(s.trim())) : s);
const NON_INIT = new NumChaine('', 0);


// ------------------------------------------------------------------------------------------------ printf
const exposant = (x, p, maj) => {
  let t = x.toExponential(p);
  t = t.replace(/e([-+])(\d)$/, 'e$10$2');
  return maj ? t.toUpperCase() : t;
};
/** « %.Nf » avec l'arrondi du C (moitié vers le pair quand le nombre est exactement au milieu). */
const fixe = (x, p) => {
  let t = x.toFixed(Math.min(p, 100));
  if (p <= 15 && Math.abs(x) < 1e15) {
    const e = x * 10 ** p;
    if (Math.abs(e % 1) === 0.5 && Number.isInteger(e * 2)) { const bas = Math.floor(e); const pair = bas % 2 === 0 ? bas : bas + 1; t = (pair / 10 ** p).toFixed(p); }
  }
  return t;
};
const general = (x, p, maj, diese) => {
  if (p === 0) p = 1;
  if (x === 0) return diese ? `0.${'0'.repeat(p - 1)}` : '0';
  const e = Number(x.toExponential(p - 1).split('e')[1]);
  let t;
  if (e < -4 || e >= p) {
    t = exposant(x, p - 1, maj);
    if (!diese) t = t.replace(/\.?0+(e)/i, '$1');
  } else {
    t = fixe(x, Math.max(0, p - 1 - e));
    if (!diese && t.includes('.')) t = t.replace(/0+$/, '').replace(/\.$/, '');
  }
  return t;
};

/** Le « printf » d'awk : %c %d %i %o %x %X %u %e %E %f %F %g %G %s %%, avec drapeaux - + espace # 0, largeur et précision (« * » compris). */
function formater(format, args, conv) {
  let k = 0; let sortie = '';
  const suivant = () => { if (k >= args.length) throw new ErreurAwk(conv.manque); return args[k++]; };
  for (let i = 0; i < format.length; i++) {
    const c = format[i];
    if (c !== '%') { sortie += c; continue; }
    const m = /^%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d*))?([hlLqjzt]*)([a-zA-Z%])/.exec(format.slice(i));
    if (!m) { sortie += c; continue; }
    i += m[0].length - 1;
    let [, drapeaux, largeur, precision, , type] = m;
    if (type === '%') { sortie += '%'; continue; }
    if (largeur === '*') { largeur = conv.nombre(suivant()); if (largeur < 0) { drapeaux += '-'; largeur = -largeur; } } else largeur = largeur === undefined ? 0 : Number(largeur);
    if (precision === '*') { precision = conv.nombre(suivant()); if (precision < 0) precision = undefined; } else precision = precision === undefined ? undefined : (precision === '' ? 0 : Number(precision));
    const moins = drapeaux.includes('-'); const plus = drapeaux.includes('+'); const espace = drapeaux.includes(' '); const diese = drapeaux.includes('#'); const zero = drapeaux.includes('0') && !moins;
    const v = suivant();
    let corps; let signe = ''; let numerique = true;
    switch (type) {
      case 'd': case 'i': {
        let x = Math.trunc(conv.nombre(v));
        if (Number.isNaN(x)) { corps = 'nan'; numerique = false; break; }
        if (!Number.isFinite(x)) { corps = x < 0 ? 'inf' : 'inf'; signe = x < 0 ? '-' : ''; numerique = false; break; }
        const b = BigInt(x); signe = b < 0n ? '-' : ''; corps = (b < 0n ? -b : b).toString();
        if (precision !== undefined) corps = corps.padStart(precision, '0');
        break;
      }
      case 'o': case 'x': case 'X': case 'u': {
        const x = Math.trunc(conv.nombre(v));
        if (!Number.isFinite(x)) { corps = Number.isNaN(x) ? 'nan' : 'inf'; numerique = false; break; }
        const b = BigInt.asUintN(64, BigInt(x));
        corps = type === 'o' ? b.toString(8) : type === 'u' ? b.toString(10) : b.toString(16);
        if (type === 'X') corps = corps.toUpperCase();
        if (precision !== undefined) corps = corps.padStart(precision, '0');
        if (diese && b !== 0n) corps = (type === 'o' ? '0' : type === 'x' ? '0x' : type === 'X' ? '0X' : '') + corps;
        break;
      }
      case 'e': case 'E': case 'f': case 'F': case 'g': case 'G': {
        const x = conv.nombre(v);
        if (!Number.isFinite(x)) { corps = Number.isNaN(x) ? 'nan' : 'inf'; signe = x < 0 || Object.is(x, -NaN) ? '-' : ''; if (type === 'E' || type === 'F' || type === 'G') corps = corps.toUpperCase(); numerique = false; break; }
        signe = x < 0 || Object.is(x, -0) ? '-' : '';
        const a = Math.abs(x); const p = precision === undefined ? 6 : precision;
        if (type === 'f' || type === 'F') corps = fixe(a, p) + (diese && p === 0 ? '.' : '');
        else if (type === 'e' || type === 'E') corps = exposant(a, p, type === 'E');
        else corps = general(a, p, type === 'G', diese);
        break;
      }
      case 'c': {
        numerique = false;
        if (v instanceof NumChaine || typeof v === 'number') { const n = conv.nombre(v); corps = n >= 0 && n <= 0x10ffff ? String.fromCodePoint(Math.trunc(n)) : ''; } else corps = [...conv.chaine(v)][0] ?? '';
        break;
      }
      case 's': {
        numerique = false; corps = conv.chaine(v);
        if (precision !== undefined) corps = [...corps].slice(0, precision).join('');
        break;
      }
      default: sortie += m[0]; continue;
    }
    if (numerique && signe === '') signe = plus ? '+' : espace ? ' ' : '';
    else if (!numerique && 'dioxXuefEFgG'.includes(type) && signe === '') signe = plus ? '+' : espace ? ' ' : '';
    const total = signe.length + corps.length;
    if (total >= largeur) sortie += signe + corps;
    else if (moins) sortie += signe + corps + ' '.repeat(largeur - total);
    else if (zero && numerique) sortie += signe + '0'.repeat(largeur - total) + corps;
    else sortie += ' '.repeat(largeur - total) + signe + corps;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------------ analyse lexicale
const MOTS_CLES = new Set(['BEGIN', 'END', 'function', 'func', 'if', 'else', 'while', 'for', 'do', 'break', 'continue', 'next', 'nextfile', 'exit', 'return', 'delete', 'in', 'getline', 'print', 'printf']);
const FONCTIONS = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'gensub', 'match', 'sprintf', 'sin', 'cos', 'atan2', 'exp', 'log', 'sqrt', 'int', 'rand', 'srand', 'tolower', 'toupper', 'system', 'close', 'fflush', 'asort', 'asorti', 'systime', 'strftime', 'strtonum', 'and', 'or', 'xor', 'lshift', 'rshift', 'compl', 'mktime']);
const OPERATEURS = ['**=', '&&', '||', '==', '!=', '<=', '>=', '++', '--', '+=', '-=', '*=', '/=', '%=', '^=', '**', '!~', '>>', '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '>', '<', '|', '?', ':', '~', '$', '='];

const ECHAPPEMENTS = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '/': '/', a: '\u0007', b: '\b', f: '\f', v: '\v' };
/** Les séquences d'échappement d'une chaîne awk (\n \t \\ \" \/ \ddd …). */
export function echapper(s) {
  let r = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { r += c; continue; }
    const d = s[++i];
    if (d === undefined) { r += '\\'; break; }
    if (/[0-7]/.test(d)) { let o = d; while (o.length < 3 && /[0-7]/.test(s[i + 1] ?? '')) o += s[++i]; r += String.fromCharCode(parseInt(o, 8)); continue; }
    if (d === '\n') continue;
    r += ECHAPPEMENTS[d] ?? (d === '&' ? '\\&' : d);
  }
  return r;
}

function lexer(src, T) {
  const jetons = []; let i = 0; let ligne = 1;
  const erreur = (m) => new ErreurAwk(T.awk.syntaxe(`${m} (${ligne})`));
  const divisionPossible = () => {
    const p = jetons.at(-1);
    if (!p) return false;
    return p.k === 'num' || p.k === 'str' || p.k === 'nom' || p.k === 'ere' || (p.k === 'op' && (p.v === ')' || p.v === ']' || p.v === '$' || p.v === '++' || p.v === '--')) || (p.k === 'fn' && p.v === 'length');
  };
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '\\' && (src[i + 1] === '\n' || (src[i + 1] === '\r' && src[i + 2] === '\n'))) { i += src[i + 1] === '\n' ? 2 : 3; ligne++; continue; }
    if (c === '\n') { jetons.push({ k: 'nl', ligne }); i++; ligne++; continue; }
    if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"') {
      let j = i + 1; let brut = '';
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < src.length) { brut += src[j] + src[j + 1]; j += 2; continue; }
        if (src[j] === '\n') throw erreur('chaîne non terminée');
        brut += src[j++];
      }
      if (j >= src.length) throw erreur('chaîne non terminée');
      jetons.push({ k: 'str', v: echapper(brut), ligne }); i = j + 1; continue;
    }
    if (c === '/' && !divisionPossible()) {
      let j = i + 1; let brut = ''; let classe = false;
      while (j < src.length && (src[j] !== '/' || classe)) {
        if (src[j] === '\n') throw erreur('expression régulière non terminée');
        if (src[j] === '\\' && j + 1 < src.length) { brut += src[j] === '\\' && src[j + 1] === '/' ? '/' : src[j] + src[j + 1]; j += 2; continue; }
        if (src[j] === '[' && !classe) { classe = true; brut += src[j++]; if (src[j] === '^') brut += src[j++]; if (src[j] === ']') brut += src[j++]; continue; }
        if (src[j] === ']' && classe) classe = false;
        brut += src[j++];
      }
      if (j >= src.length) throw erreur('expression régulière non terminée');
      jetons.push({ k: 'ere', v: brut, ligne }); i = j + 1; continue;
    }
    const nb = /^(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)/.exec(src.slice(i, i + 40));
    if (nb && (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? '')))) {
      const t = nb[0];
      jetons.push({ k: 'num', v: /^0[xX]/.test(t) ? Number.parseInt(t, 16) : Number(t), ligne }); i += t.length; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const mot = src.slice(i, j);
      if (MOTS_CLES.has(mot)) jetons.push({ k: 'mc', v: mot === 'func' ? 'function' : mot, ligne });
      else if (FONCTIONS.has(mot)) jetons.push({ k: 'fn', v: mot, ligne });
      else jetons.push({ k: src[j] === '(' ? 'appel' : 'nom', v: mot, ligne });
      i = j; continue;
    }
    const op = OPERATEURS.find((o) => src.startsWith(o, i));
    if (!op) throw erreur(`caractère inattendu « ${c} »`);
    jetons.push({ k: 'op', v: op === '**' ? '^' : op === '**=' ? '^=' : op, ligne }); i += op.length;
  }
  jetons.push({ k: 'nl', ligne }); jetons.push({ k: 'eof', ligne });
  return jetons;
}

// ------------------------------------------------------------------------------------------------ analyse syntaxique
const OPS_AFFECT = new Set(['=', '+=', '-=', '*=', '/=', '%=', '^=']);
const estLvalue = (n) => n.t === 'var' || n.t === 'loc' || n.t === 'idx' || n.t === 'champ';

function analyser(src, T) {
  const J = lexer(src, T); let p = 0;
  const regles = []; const debuts = []; const fins = []; const fonctions = new Map();
  let params = null; // pendant le corps d'une fonction : noms des paramètres
  let sansSup = false; // dans « print a, b > f » : « > » est une redirection, pas une comparaison
  let dansFonction = false;
  const pk = () => J[p];
  const erreur = (m) => new ErreurAwk(T.awk.syntaxe(`${m} (${pk().ligne ?? ''})`));
  const est = (v) => pk().k === 'op' && pk().v === v;
  const estMc = (v) => pk().k === 'mc' && pk().v === v;
  const attendre = (v) => { if (!est(v)) throw erreur(`« ${v} » attendu`); p++; };
  const nl = () => { while (pk().k === 'nl') p++; };
  const finInstruction = () => { while (pk().k === 'nl' || est(';')) p++; };
  const nomVar = (nom) => {
    const i = params ? params.indexOf(nom) : -1;
    return i >= 0 ? { t: 'loc', i, nom } : { t: 'var', nom };
  };

  // ---- expressions
  function expression() { return affectation(); }
  function affectation() {
    const g = ternaire();
    if (pk().k === 'op' && OPS_AFFECT.has(pk().v) && estLvalue(g)) {
      const op = pk().v; p++; nl();
      return { t: 'asg', op, l: g, r: affectation() };
    }
    return g;
  }
  function ternaire() {
    const c = ou();
    if (est('?')) {
      p++; nl(); const a = affectation(); nl(); attendre(':'); nl(); const b = affectation();
      return { t: 'cond', c, a, b };
    }
    return c;
  }
  function ou() { let g = et(); while (est('||')) { p++; nl(); g = { t: 'ou', a: g, b: et() }; } return g; }
  function et() { let g = dans(); while (est('&&')) { p++; nl(); g = { t: 'et', a: g, b: dans() }; } return g; }
  function dans() {
    let g = correspond();
    while (estMc('in')) { p++; if (pk().k !== 'nom') throw erreur('tableau attendu après « in »'); const a = nomVar(pk().v); p++; g = { t: 'in', subs: g.t === 'liste' ? g.items : [g], arr: a }; }
    return g;
  }
  function correspond() {
    let g = relation();
    while (est('~') || est('!~')) { const neg = pk().v === '!~'; p++; g = { t: 'corr', neg, a: g, b: relation() }; }
    return g;
  }
  function relation() {
    let g = concat();
    const v = pk().k === 'op' ? pk().v : null;
    if (v === '<' || v === '<=' || v === '==' || v === '!=' || v === '>=' || (v === '>' && !sansSup)) {
      p++; g = { t: 'cmp', op: v, a: g, b: concat() };
    }
    return g;
  }
  function concat() {
    let g = additif();
    for (;;) {
      const t = pk();
      // « a | getline » : un « | » suivi de getline appartient à l'expression
      if (t.k === 'op' && t.v === '|' && J[p + 1].k === 'mc' && J[p + 1].v === 'getline') {
        p += 2; g = { t: 'getline', mode: 'cmd', src: g, lv: lvaluePossible() };
        continue;
      }
      if (!(t.k === 'num' || t.k === 'str' || t.k === 'ere' || t.k === 'nom' || t.k === 'appel' || t.k === 'fn' || (t.k === 'op' && (t.v === '$' || t.v === '(' || t.v === '++' || t.v === '--')))) break; // « a -1 » est une soustraction, pas une concaténation
      g = { t: 'cat', a: g, b: additif() };
    }
    return g;
  }
  function additif() {
    let g = multiplicatif();
    while (est('+') || est('-')) { const op = pk().v; p++; g = { t: 'bin', op, a: g, b: multiplicatif() }; }
    return g;
  }
  function multiplicatif() {
    let g = unaire();
    while (est('*') || est('/') || est('%')) { const op = pk().v; p++; g = { t: 'bin', op, a: g, b: unaire() }; }
    return g;
  }
  function unaire() {
    if (est('!')) { p++; return { t: 'non', e: unaire() }; }
    if (est('-')) { p++; return { t: 'neg', e: unaire() }; }
    if (est('+')) { p++; return { t: 'plus', e: unaire() }; }
    return puissance();
  }
  function puissance() {
    const b = postfixe();
    if (est('^')) { p++; return { t: 'bin', op: '^', a: b, b: exposantDroit() }; }
    return b;
  }
  function exposantDroit() {
    if (est('-')) { p++; return { t: 'neg', e: exposantDroit() }; }
    if (est('+')) { p++; return { t: 'plus', e: exposantDroit() }; }
    if (est('!')) { p++; return { t: 'non', e: exposantDroit() }; }
    return puissance();
  }
  function postfixe() {
    const g = primaire();
    if ((est('++') || est('--')) && estLvalue(g)) { const op = pk().v; p++; return { t: 'post', op, l: g }; }
    return g;
  }
  function lvaluePossible() {
    const t = pk();
    if (t.k === 'nom') return lvalue();
    if (t.k === 'op' && t.v === '$') return lvalue();
    return null;
  }
  function lvalue() {
    const g = primaire();
    if (!estLvalue(g)) throw erreur('variable attendue');
    return g;
  }
  function liste() {
    const items = [];
    nl();
    if (est(')')) return items;
    for (;;) { items.push(expression()); nl(); if (est(',')) { p++; nl(); continue; } break; }
    return items;
  }
  function primaire() {
    const t = pk();
    switch (t.k) {
      case 'num': p++; return { t: 'num', v: t.v };
      case 'str': p++; return { t: 'str', v: t.v };
      case 'ere': p++; return { t: 'ere', src: t.v };
      case 'appel': {
        p++; attendre('(');
        const sauve = sansSup; sansSup = false;
        const args = liste(); attendre(')'); sansSup = sauve;
        return { t: 'appel', nom: t.v, args };
      }
      case 'fn': {
        p++;
        if (t.v === 'length' && !est('(')) return { t: 'fn', nom: 'length', args: [] };
        attendre('(');
        const sauve = sansSup; sansSup = false;
        const args = liste(); attendre(')'); sansSup = sauve;
        return { t: 'fn', nom: t.v, args };
      }
      case 'nom': {
        p++;
        const v = nomVar(t.v);
        if (est('[')) {
          p++; const sauve = sansSup; sansSup = false;
          const subs = liste(); attendre(']'); sansSup = sauve;
          if (subs.length === 0) throw erreur('indice attendu');
          return { t: 'idx', arr: v, subs };
        }
        return v;
      }
      case 'mc':
        if (t.v === 'getline') {
          p++;
          const lv = lvaluePossible();
          if (est('<')) { p++; return { t: 'getline', mode: 'fichier', src: postfixe(), lv }; }
          return { t: 'getline', mode: 'simple', lv };
        }
        throw erreur(`« ${t.v} » inattendu`);
      case 'op':
        if (t.v === '(') {
          p++; const sauve = sansSup; sansSup = false;
          nl(); const premier = expression(); nl();
          if (est(',')) { // « (i, j) in tableau »
            const items = [premier];
            while (est(',')) { p++; nl(); items.push(expression()); nl(); }
            attendre(')'); sansSup = sauve;
            if (!estMc('in')) throw erreur('« in » attendu après une liste entre parenthèses');
            return { t: 'liste', items };
          }
          attendre(')'); sansSup = sauve;
          return { t: 'groupe', e: premier };
        }
        if (t.v === '$') {
          p++;
          if (est('++') || est('--')) { const op = pk().v; p++; return { t: 'champ', e: { t: 'pre', op, l: lvalue() } }; }
          if (est('-')) { p++; return { t: 'champ', e: { t: 'neg', e: primaire() } }; }
          if (est('+')) { p++; return { t: 'champ', e: primaire() }; }
          if (est('!')) { p++; return { t: 'champ', e: { t: 'non', e: primaire() } }; }
          return { t: 'champ', e: primaire() };
        }
        if (t.v === '++' || t.v === '--') { p++; return { t: 'pre', op: t.v, l: lvalue() }; }
        if (t.v === '-') { p++; return { t: 'neg', e: unaire() }; }
        if (t.v === '+') { p++; return { t: 'plus', e: unaire() }; }
        if (t.v === '!') { p++; return { t: 'non', e: unaire() }; }
        throw erreur(`« ${t.v} » inattendu`);
      default: throw erreur('expression attendue');
    }
  }

  // ---- instructions
  function bloc() {
    attendre('{'); const corps = [];
    finInstruction();
    while (!est('}')) {
      if (pk().k === 'eof') throw erreur('« } » attendu');
      corps.push(instruction()); finInstruction();
    }
    p++;
    return { t: 'bloc', corps };
  }
  function corpsInstruction() { nl(); if (est(';')) { p++; return { t: 'bloc', corps: [] }; } return instruction(); }
  function terminer() {
    if (est(';') || pk().k === 'nl') { p++; return; }
    if (est('}') || pk().k === 'eof') return;
    throw erreur(`« ${pk().v ?? pk().k} » inattendu`);
  }
  function listeImpression() {
    // « print (a, b) > f » : les parenthèses entourent la liste ; « print (a)(b) » : elles font partie de l'expression
    const sauve = sansSup; sansSup = true;
    let args = [];
    if (est('(')) {
      const depart = p;
      p++; const interieur = sansSup; sansSup = false;
      try {
        const l = liste();
        if (est(')')) {
          p++;
          const t = pk();
          if (t.k === 'nl' || t.k === 'eof' || (t.k === 'op' && (t.v === ';' || t.v === '}' || t.v === '>' || t.v === '>>' || t.v === '|'))) { args = l; sansSup = sauve; return args; }
        }
      } catch (e) { if (!(e instanceof ErreurAwk)) throw e; }
      sansSup = interieur; p = depart;
    }
    if (!(pk().k === 'nl' || pk().k === 'eof' || est(';') || est('}') || est('>') || est('>>') || est('|'))) {
      for (;;) { args.push(expression()); if (est(',')) { p++; nl(); continue; } break; }
    }
    sansSup = sauve;
    return args;
  }
  function redirection() {
    if (est('>') || est('>>') || est('|')) {
      const mode = pk().v; p++;
      const sauve = sansSup; sansSup = true;
      const cible = concat(); sansSup = sauve;
      return { mode, cible };
    }
    return null;
  }
  function instruction() {
    const t = pk();
    if (t.k === 'op' && t.v === '{') return bloc();
    if (t.k === 'mc') {
      switch (t.v) {
        case 'if': {
          p++; attendre('('); const c = expression(); attendre(')');
          const alors = corpsInstruction();
          let sinon = null;
          const sauve = p;
          while (pk().k === 'nl' || est(';')) p++;
          if (estMc('else')) { p++; sinon = corpsInstruction(); } else p = sauve;
          return { t: 'si', c, alors, sinon };
        }
        case 'while': {
          p++; attendre('('); const c = expression(); attendre(')');
          if (est(';')) { p++; return { t: 'tantque', c, corps: { t: 'bloc', corps: [] } }; }
          return { t: 'tantque', c, corps: corpsInstruction() };
        }
        case 'do': {
          p++; const corps = corpsInstruction();
          while (pk().k === 'nl' || est(';')) p++;
          if (!estMc('while')) throw erreur('« while » attendu après « do »');
          p++; attendre('('); const c = expression(); attendre(')'); terminer();
          return { t: 'faire', c, corps };
        }
        case 'for': {
          p++; attendre('(');
          if (pk().k === 'nom' && J[p + 1].k === 'mc' && J[p + 1].v === 'in' && J[p + 2].k === 'nom' && J[p + 3].k === 'op' && J[p + 3].v === ')') {
            const v = nomVar(pk().v); const a = nomVar(J[p + 2].v); p += 4;
            return { t: 'pourdans', v, arr: a, corps: corpsInstruction() };
          }
          let init = null; let cond = null; let pas = null;
          if (!est(';')) init = simple();
          attendre(';'); nl();
          if (!est(';')) cond = expression();
          attendre(';'); nl();
          if (!est(')')) pas = simple();
          attendre(')');
          if (est(';')) { p++; return { t: 'pour', init, cond, pas, corps: { t: 'bloc', corps: [] } }; }
          return { t: 'pour', init, cond, pas, corps: corpsInstruction() };
        }
        case 'break': p++; terminer(); return { t: 'break' };
        case 'continue': p++; terminer(); return { t: 'continue' };
        case 'next': p++; terminer(); return { t: 'next' };
        case 'nextfile': p++; terminer(); return { t: 'nextfile' };
        case 'exit': { p++; let e = null; if (!(pk().k === 'nl' || pk().k === 'eof' || est(';') || est('}'))) e = expression(); terminer(); return { t: 'exit', e }; }
        case 'return': {
          if (!dansFonction) throw erreur('« return » hors d’une fonction');
          p++; let e = null; if (!(pk().k === 'nl' || pk().k === 'eof' || est(';') || est('}'))) e = expression(); terminer(); return { t: 'return', e };
        }
        case 'delete': {
          p++; if (pk().k !== 'nom') throw erreur('tableau attendu après « delete »');
          const a = nomVar(pk().v); p++;
          let subs = null;
          if (est('[')) { p++; const sauve = sansSup; sansSup = false; subs = liste(); attendre(']'); sansSup = sauve; }
          terminer(); return { t: 'delete', arr: a, subs };
        }
        case 'print': case 'printf': {
          p++; const args = listeImpression(); const redir = redirection();
          if (t.v === 'printf' && args.length === 0) throw erreur('« printf » demande un format');
          terminer(); return { t: t.v, args, redir };
        }
        default: break;
      }
    }
    const e = expression(); terminer();
    return { t: 'expr', e };
  }
  function simple() { // dans « for (init; cond; pas) » : une expression sans point-virgule
    return { t: 'expr', e: expression() };
  }

  // ---- programme
  function fonction() {
    p++;
    const t = pk();
    if (t.k !== 'nom' && t.k !== 'appel') throw erreur('nom de fonction attendu');
    const nom = t.v; p++; attendre('(');
    const ps = [];
    nl();
    while (!est(')')) { if (pk().k !== 'nom') throw erreur('paramètre attendu'); ps.push(pk().v); p++; nl(); if (est(',')) { p++; nl(); } }
    p++; nl();
    params = ps; dansFonction = true;
    const corps = bloc();
    params = null; dansFonction = false;
    fonctions.set(nom, { nom, params: ps, corps });
  }
  while (pk().k !== 'eof') {
    finInstruction();
    if (pk().k === 'eof') break;
    if (estMc('function')) { fonction(); continue; }
    if (estMc('BEGIN')) { p++; nl(); if (!est('{')) throw erreur('« { » attendu après BEGIN'); debuts.push(bloc()); continue; }
    if (estMc('END')) { p++; nl(); if (!est('{')) throw erreur('« { » attendu après END'); fins.push(bloc()); continue; }
    let motif = null; let motif2 = null;
    if (!est('{')) {
      motif = expression();
      if (est(',')) { p++; nl(); motif2 = expression(); }
    }
    let action = null;
    if (est('{')) action = bloc();
    regles.push({ motif, motif2, action, actif: false });
  }
  return { regles, debuts, fins, fonctions };
}

// ------------------------------------------------------------------------------------------------ paramètres « tableau » des fonctions
/** Pour chaque fonction, les indices de paramètres utilisés comme tableaux (pour passer un tableau encore vide « par référence »). */
function parametresTableaux(prog) {
  const tab = new Map(); for (const f of prog.fonctions.values()) tab.set(f.nom, new Set());
  let change = true;
  const visiter = (n, f) => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const x of n) visiter(x, f); return; }
    const marque = (a) => { if (a && a.t === 'loc') { const s = tab.get(f.nom); if (!s.has(a.i)) { s.add(a.i); change = true; } } };
    if (n.t === 'idx') marque(n.arr);
    else if (n.t === 'in') marque(n.arr);
    else if (n.t === 'pourdans') marque(n.arr);
    else if (n.t === 'delete') marque(n.arr);
    else if (n.t === 'fn' && (n.nom === 'split' || n.nom === 'asort' || n.nom === 'asorti') && n.args.length > 1) marque(n.args[n.nom === 'split' ? 1 : 0]);
    else if (n.t === 'fn' && n.nom === 'match' && n.args.length > 2) marque(n.args[2]);
    else if (n.t === 'fn' && n.nom === 'length' && n.args.length === 1) { /* length(x) : tableau ou chaîne, on ne sait pas */ }
    else if (n.t === 'appel') {
      const g = prog.fonctions.get(n.nom);
      if (g) n.args.forEach((a, k) => { if (a.t === 'loc' && tab.get(g.nom).has(k)) marque(a); });
    }
    for (const k of Object.keys(n)) if (k !== 't') visiter(n[k], f);
  };
  while (change) { change = false; for (const f of prog.fonctions.values()) visiter(f.corps, f); }
  return tab;
}

// ------------------------------------------------------------------------------------------------ interprétation
const BRK = Symbol('break'); const CNT = Symbol('continue'); const RET = Symbol('return');

/** Un flux d'enregistrements : lit, selon RS, le texte d'un fichier ou de l'entrée standard. */
class Source {
  constructor(texte) { this.texte = texte; this.pos = 0; }
  suivant(rs, regexRs) {
    const t = this.texte; const n = t.length;
    if (rs === '') { // mode paragraphe : lignes vides comme séparateurs
      while (this.pos < n && t[this.pos] === '\n') this.pos++;
      if (this.pos >= n) return null;
      const m = /\n\n+/g; m.lastIndex = this.pos; const r = m.exec(t);
      if (!r) { let x = t.slice(this.pos); this.pos = n; if (x.endsWith('\n')) x = x.slice(0, -1); return x; }
      const x = t.slice(this.pos, r.index); this.pos = r.index + r[0].length; return x;
    }
    if (this.pos >= n) return null;
    if (regexRs) {
      regexRs.lastIndex = this.pos;
      let r = regexRs.exec(t);
      while (r && r[0] === '') { if (regexRs.lastIndex >= n) { r = null; break; } regexRs.lastIndex++; r = regexRs.exec(t); }
      if (!r) { const x = t.slice(this.pos); this.pos = n; return x; }
      const x = t.slice(this.pos, r.index); this.pos = r.index + r[0].length; return x;
    }
    const i = t.indexOf(rs, this.pos);
    if (i < 0) { const x = t.slice(this.pos); this.pos = n; return x; }
    const x = t.slice(this.pos, i); this.pos = i + rs.length; return x;
  }
}

export function creerAwk(o) {
  const { T, lireTexteFichier, chemin, existe, type, lireOctets, disque, env, lancerLigne } = o;
  const decodeur = new TextDecoder();

  async function awk(ctx) {
    const echec = (m) => { ctx.err(o.T.erreurs.autre('awk', m)); ctx.code = 2; };
    // ------------------------------------------------------------------ options
    const args = [...ctx.args];
    let fs = null; const affectations = []; const fichiersProg = []; let progTexte = null;
    while (args.length > 0 && args[0].startsWith('-') && args[0] !== '-') {
      const a = args.shift();
      if (a === '--') break;
      if (a === '--version' || a === '-V') { ctx.out(`${T.awk.version}\n`); return; }
      if (a === '-F' || a.startsWith('-F')) { const v = a === '-F' ? args.shift() : a.slice(2); if (v === undefined) { echec(T.erreurs.manque('awk', 'séparateur').replace(/^.*?: ?/, '')); return; } fs = v; continue; }
      if (a === '-v' || a.startsWith('-v')) { const v = a === '-v' ? args.shift() : a.slice(2); if (v === undefined || !/^[A-Za-z_]\w*=/.test(v)) { echec(T.erreurs.option('awk', a).replace(/^awk ?: ?/, '')); return; } affectations.push(v); continue; }
      if (a === '-f' || a.startsWith('-f')) { const v = a === '-f' ? args.shift() : a.slice(2); if (v === undefined) { echec(T.erreurs.option('awk', a)); return; } fichiersProg.push(v); continue; }
      if (a === '-e' || a === '--source') { const v = args.shift(); progTexte = (progTexte === null ? '' : `${progTexte}\n`) + (v ?? ''); continue; }
      if (/^(--posix|--traditional|--re-interval|--lint|--sandbox|-S|-P|-c|-b|-n|-M|-N|-O|-s|-W.*)$/.test(a)) { if (a === '-W') args.shift(); continue; }
      ctx.err(T.erreurs.option('awk', a)); ctx.code = 2; return;
    }
    let texteProg;
    if (fichiersProg.length > 0) {
      texteProg = '';
      for (const f of fichiersProg) {
        const t = f === '-' || f === '/dev/stdin' ? (ctx.stdin ?? '') : lireTexteFichier('awk', f, ctx);
        if (t === null) { ctx.code = 2; return; }
        texteProg += `${t}\n`;
      }
    } else if (progTexte !== null) texteProg = progTexte;
    else { const a = args.shift(); if (a === undefined) { echec(T.awk.pasDeProgramme); return; } texteProg = a; }
    const operandes = args;

    // ------------------------------------------------------------------ programme
    let prog;
    try { prog = analyser(texteProg, T); } catch (e) { if (e instanceof ErreurAwk) { echec(e.message); ctx.code = 1; return; } throw e; }
    const tabParams = parametresTableaux(prog);

    // ------------------------------------------------------------------ état
    const G = new Map(); // variables globales (valeur, ou Map pour un tableau)
    let NR = 0; let FNR = 0; let FS = ' '; let OFS = ' '; let ORS = '\n'; let RS = '\n'; let SUBSEP = '\u001c'; let CONVFMT = '%.6g'; let OFMT = '%.6g';
    let RSTART = 0; let RLENGTH = -1; let FILENAME = '';
    let rec = ''; let champs = null; let nbChamps = 0; // $0, ses champs (null : pas encore découpés), NF
    let pas = 0; let profondeur = 0; let sortieFinale = null;
    const regexCache = new Map();
    const regexRsCache = { src: null, re: null };
    const flux = new Map(); // sorties ouvertes par print > / >> / |  : clé → { mode, cible, texte }
    const termines = []; // sorties fermées (close) à écrire à la fin, dans l'ordre : { mode, cible, texte, base }
    const sourcesFichiers = new Map(); // getline < fichier
    let codeSortie = 0; let sortieDemandee = false;
    let courantFichierSuivant = false;

    // La sortie standard est gardée dans l'ordre jusqu'à la fin : un tube fermé par close() y a sa place (sa sortie s'insère à cet endroit)
    const morceaux = [];
    const sortieStd = (s) => { if (typeof morceaux.at(-1) === 'string') morceaux[morceaux.length - 1] += s; else morceaux.push(s); };
    const conv = { nombre: (v) => nombre(v), chaine: (v) => chaine(v), manque: T.awk.formatArgs };

    // ---- conversions
    function nombre(v) {
      if (typeof v === 'number') return v;
      if (v instanceof NumChaine) return v.n;
      if (typeof v === 'string') return versNombre(v);
      if (v === undefined) return 0;
      if (v instanceof Map) throw new ErreurAwk(T.awk.tableau('?'));
      return Number(v);
    }
    function nombreVersChaine(n, fmt) {
      if (Number.isInteger(n)) return Math.abs(n) < 1e15 ? String(n) : BigInt(n).toString();
      if (Number.isNaN(n)) return '-nan';
      if (!Number.isFinite(n)) return n < 0 ? '-inf' : '+inf';
      return formater(fmt, [n], conv);
    }
    function chaine(v, fmt = CONVFMT) {
      if (typeof v === 'string') return v;
      if (typeof v === 'number') return nombreVersChaine(v, fmt);
      if (v instanceof NumChaine) return v.s;
      if (v === undefined) return '';
      if (v instanceof Map) throw new ErreurAwk(T.awk.tableau('?'));
      return String(v);
    }
    const booleen = (v) => {
      if (typeof v === 'number') return v !== 0;
      if (typeof v === 'string') return v !== '';
      if (v instanceof NumChaine) return v.n !== 0;
      return false;
    };
    const estNum = (v) => typeof v === 'number' || v instanceof NumChaine || v === undefined;
    function comparer(a, b) {
      if (estNum(a) && estNum(b)) { const x = nombre(a); const y = nombre(b); return x < y ? -1 : x > y ? 1 : x === y ? 0 : (Number.isNaN(x) ? 1 : -1); }
      const x = chaine(a); const y = chaine(b);
      return x < y ? -1 : x > y ? 1 : 0;
    }
    const cleDe = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? nombreVersChaine(v, CONVFMT) : nombreVersChaine(v, CONVFMT)) : chaine(v));

    function regex(src) {
      let r = regexCache.get(src);
      if (!r) {
        try {
          const brut = src.replace(/\\([tnrfvab])/g, (_, c) => ({ t: '\t', n: '\n', r: '\r', f: '\f', v: '\v', a: '\u0007', b: '\b' })[c]);
          r = regexPosix(brut, { etendu: true });
        } catch (e) { throw new ErreurAwk(e?.code === 'regexLourde' ? T.awk.motifRefuse(src) : T.awk.motifInvalide(src)); }
        if (regexCache.size > 500) regexCache.clear();
        regexCache.set(src, r);
      }
      r.lastIndex = 0;
      return r;
    }
    const regexGlobal = (src) => { const r = regex(src); return new RegExp(r.source, r.flags.includes('g') ? r.flags : `${r.flags}g`); };

    // ---- champs
    function decouper() {
      if (champs !== null) return;
      champs = decouperTexte(rec, FS);
      nbChamps = champs.length;
    }
    function decouperTexte(s, sep) {
      if (s === '') return [];
      if (sep === ' ') return s.split(/[ \t\n]+/).filter((x) => x !== '');
      if (RS === '' && sep !== ' ') { const r = sep.length === 1 && sep !== '\\' ? `[${sep.replace(/[\]\\^-]/g, '\\$&')}\n]` : `(?:${regex(sep).source})|\n`; return s.split(new RegExp(r)); }
      if (sep === '') return [...s];
      if (sep.length === 1 && sep !== '\\') return s.split(sep);
      const re = regexGlobal(sep);
      const sortie = []; let debut = 0; let m;
      re.lastIndex = 0;
      while ((m = re.exec(s)) !== null) {
        if (m[0] === '') { re.lastIndex++; if (re.lastIndex > s.length) break; continue; }
        sortie.push(s.slice(debut, m.index)); debut = m.index + m[0].length;
      }
      sortie.push(s.slice(debut));
      return sortie;
    }
    function fixerRec(s) { rec = s; champs = null; }
    function reconstruire() { rec = champs.join(OFS); }
    function lireChamp(i) {
      if (i === 0) return faitChaine(rec);
      if (i < 0) throw new ErreurAwk(`index de champ négatif $${i}`);
      decouper();
      return i <= nbChamps ? faitChaine(champs[i - 1]) : NON_INIT;
    }
    function ecrireChamp(i, v) {
      if (i === 0) { fixerRec(chaine(v)); return; }
      if (i < 0) throw new ErreurAwk(`index de champ négatif $${i}`);
      decouper();
      while (nbChamps < i) { champs.push(''); nbChamps++; }
      champs[i - 1] = chaine(v);
      reconstruire();
    }
    function fixerNF(n) {
      decouper(); n = Math.max(0, Math.trunc(n));
      while (champs.length < n) champs.push('');
      champs.length = n; nbChamps = n; reconstruire();
    }

    // ---- variables
    function lireVar(nom) {
      switch (nom) {
        case 'NF': decouper(); return nbChamps;
        case 'NR': return NR; case 'FNR': return FNR; case 'FS': return FS; case 'OFS': return OFS; case 'ORS': return ORS; case 'RS': return RS;
        case 'SUBSEP': return SUBSEP; case 'CONVFMT': return CONVFMT; case 'OFMT': return OFMT; case 'RSTART': return RSTART; case 'RLENGTH': return RLENGTH;
        case 'FILENAME': return FILENAME;
        default: return G.has(nom) ? G.get(nom) : NON_INIT;
      }
    }
    function ecrireVar(nom, v) {
      if (v instanceof Map) throw new ErreurAwk(T.awk.tableau(nom));
      switch (nom) {
        case 'NF': fixerNF(nombre(v)); return;
        case 'NR': NR = nombre(v); return; case 'FNR': FNR = nombre(v); return;
        case 'FS': FS = chaine(v); return; case 'OFS': OFS = chaine(v); return; case 'ORS': ORS = chaine(v); return; case 'RS': RS = chaine(v); return;
        case 'SUBSEP': SUBSEP = chaine(v); return; case 'CONVFMT': CONVFMT = chaine(v); return; case 'OFMT': OFMT = chaine(v); return;
        case 'RSTART': RSTART = nombre(v); return; case 'RLENGTH': RLENGTH = nombre(v); return; case 'FILENAME': FILENAME = chaine(v); return;
        default: if (G.get(nom) instanceof Map) throw new ErreurAwk(T.awk.tableau(nom)); G.set(nom, v);
      }
    }
    let cadre = null; // { locaux: [] } : le cadre de la fonction en cours
    function tableau(ref) { // le tableau désigné par un nœud « var » ou « loc » (créé s'il n'existe pas)
      if (ref.t === 'loc') {
        const v = cadre.locaux[ref.i];
        if (v instanceof Map) return v;
        if (v === undefined || v === NON_INIT) { const m = new Map(); cadre.locaux[ref.i] = m; return m; }
        throw new ErreurAwk(T.awk.scalaire(ref.nom));
      }
      const v = G.get(ref.nom);
      if (v instanceof Map) return v;
      if (v === undefined) { const m = new Map(); G.set(ref.nom, m); return m; }
      throw new ErreurAwk(T.awk.scalaire(ref.nom));
    }
    const indice = (subs) => (subs.length === 1 ? cleDe(evaluer(subs[0])) : subs.map((s) => cleDe(evaluer(s))).join(SUBSEP));

    // ---- évaluation
    function lire(n) { // la valeur d'une « lvalue »
      switch (n.t) {
        case 'var': return lireVar(n.nom);
        case 'loc': { const v = cadre.locaux[n.i]; if (v instanceof Map) throw new ErreurAwk(T.awk.tableau(n.nom)); return v === undefined ? NON_INIT : v; }
        case 'idx': { const t = tableau(n.arr); const k = indice(n.subs); if (!t.has(k)) { t.set(k, NON_INIT); return NON_INIT; } return t.get(k); }
        case 'champ': return lireChamp(Math.trunc(nombre(evaluer(n.e))));
        default: throw new ErreurAwk('lvalue');
      }
    }
    function ecrire(n, v) {
      switch (n.t) {
        case 'var': ecrireVar(n.nom, v); return;
        case 'loc': if (cadre.locaux[n.i] instanceof Map) throw new ErreurAwk(T.awk.tableau(n.nom)); cadre.locaux[n.i] = v; return;
        case 'idx': tableau(n.arr).set(indice(n.subs), v); return;
        case 'champ': ecrireChamp(Math.trunc(nombre(evaluer(n.e))), v); return;
        default: throw new ErreurAwk('lvalue');
      }
    }
    const diviser = (a, b) => { if (b === 0) throw new ErreurAwk(T.awk.divZero); return a / b; };
    const modulo = (a, b) => { if (b === 0) throw new ErreurAwk(T.awk.divZero); return a % b; };
    function arith(op, a, b) {
      switch (op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b;
        case '/': return diviser(a, b); case '%': return modulo(a, b);
        case '^': return a ** b;
        default: throw new ErreurAwk(op);
      }
    }
    function motifDe(n) { // un motif de ~, match, split, sub… : un /regex/ littéral ou une chaîne
      return n.t === 'ere' ? regex(n.src) : regex(chaine(evaluer(n)));
    }
    function evaluer(n) {
      if (++pas > MAX_PAS) throw new ErreurAwk(T.awk.trop);
      switch (n.t) {
        case 'num': return n.v;
        case 'str': return n.v;
        case 'groupe': return evaluer(n.e);
        case 'var': case 'loc': case 'idx': case 'champ': return lire(n);
        case 'ere': return regex(n.src).test(rec) ? 1 : 0;
        case 'asg': {
          let v;
          if (n.op === '=') { v = evaluer(n.r); if (v instanceof Map) throw new ErreurAwk(T.awk.tableau('?')); if (n.l.t === 'var' || n.l.t === 'loc') { /* copie de valeur */ } }
          else {
            const droite = nombre(evaluer(n.r));
            const gauche = nombre(lire(n.l));
            v = arith(n.op[0], gauche, droite);
          }
          ecrire(n.l, v); return v;
        }
        case 'cond': return booleen(evaluer(n.c)) ? evaluer(n.a) : evaluer(n.b);
        case 'ou': return booleen(evaluer(n.a)) || booleen(evaluer(n.b)) ? 1 : 0;
        case 'et': return booleen(evaluer(n.a)) && booleen(evaluer(n.b)) ? 1 : 0;
        case 'in': return tableau(n.arr).has(indice(n.subs)) ? 1 : 0;
        case 'corr': { const s = chaine(evaluer(n.a)); const r = motifDe(n.b).test(s); return r !== n.neg ? 1 : 0; }
        case 'cmp': {
          const c = comparer(evaluer(n.a), evaluer(n.b));
          switch (n.op) { case '<': return c < 0 ? 1 : 0; case '<=': return c <= 0 ? 1 : 0; case '==': return c === 0 ? 1 : 0; case '!=': return c !== 0 ? 1 : 0; case '>': return c > 0 ? 1 : 0; default: return c >= 0 ? 1 : 0; }
        }
        case 'cat': { const a = chaine(evaluer(n.a)); return a + chaine(evaluer(n.b)); }
        case 'bin': { const a = nombre(evaluer(n.a)); return arith(n.op, a, nombre(evaluer(n.b))); }
        case 'neg': return -nombre(evaluer(n.e));
        case 'plus': return nombre(evaluer(n.e));
        case 'non': return booleen(evaluer(n.e)) ? 0 : 1;
        case 'pre': { const v = nombre(lire(n.l)) + (n.op === '++' ? 1 : -1); ecrire(n.l, v); return v; }
        case 'post': { const v = nombre(lire(n.l)); ecrire(n.l, v + (n.op === '++' ? 1 : -1)); return v; }
        case 'appel': return appeler(n);
        case 'fn': return fonctionIntegree(n);
        case 'getline': return lireLigne(n);
        case 'liste': throw new ErreurAwk(T.awk.syntaxe('liste inattendue'));
        default: throw new ErreurAwk(`nœud inconnu ${n.t}`);
      }
    }

    // ---- fonctions définies par l'utilisateur
    function appeler(n) {
      const f = prog.fonctions.get(n.nom);
      if (!f) throw new ErreurAwk(T.awk.fonctionInconnue(n.nom));
      if (++profondeur > MAX_PROFONDEUR) { profondeur--; throw new ErreurAwk(T.awk.recursion); }
      const locaux = new Array(f.params.length);
      const tabs = tabParams.get(f.nom);
      n.args.forEach((a, k) => {
        if (k >= f.params.length) { evaluer(a); return; }
        if ((a.t === 'var' || a.t === 'loc') && !['NF', 'NR', 'FNR', 'FS', 'OFS', 'ORS', 'RS', 'SUBSEP', 'CONVFMT', 'OFMT', 'RSTART', 'RLENGTH', 'FILENAME'].includes(a.nom)) {
          const v = a.t === 'var' ? G.get(a.nom) : cadre.locaux[a.i];
          if (v instanceof Map) { locaux[k] = v; return; }
          if ((v === undefined || v === NON_INIT) && tabs.has(k)) { locaux[k] = tableau(a); return; } // un tableau encore vide : la fonction le remplit chez l'appelant
          locaux[k] = v === undefined ? NON_INIT : v; return;
        }
        locaux[k] = evaluer(a);
      });
      const ancien = cadre; cadre = { locaux, retour: NON_INIT };
      try { executer(f.corps); return cadre.retour; } finally { cadre = ancien; profondeur--; }
    }

    // ---- fonctions intégrées
    function sousChaine(s, m, l) { // comme gawk 5 : début et longueur tronqués ; un début < 1 vaut 1 sans raccourcir la longueur
      const cp = [...s]; const n = cp.length;
      if (Number.isNaN(m) || (l !== undefined && Number.isNaN(l))) return '';
      m = Math.trunc(m); if (m < 1) m = 1;
      const fin = l === undefined ? n + 1 : Math.min(n + 1, m + Math.trunc(l));
      return fin <= m ? '' : cp.slice(m - 1, fin - 1).join('');
    }
    function remplacerTexte(rep, trouve, litteral) { // « & » = le texte trouvé, « \& » = un & littéral
      let r = '';
      for (let i = 0; i < rep.length; i++) {
        const c = rep[i];
        if (c === '\\' && rep[i + 1] === '&') { r += '&'; i++; continue; }
        if (c === '\\' && rep[i + 1] === '\\') { r += '\\'; i++; continue; }
        if (c === '&') { r += trouve; continue; }
        r += c;
      }
      return r;
    }
    function substituer(n, global) {
      if (n.args.length < 2) throw new ErreurAwk(T.awk.syntaxe(`${global ? 'gsub' : 'sub'} demande 2 ou 3 arguments`));
      const re = regexGlobal(n.args[0].t === 'ere' ? n.args[0].src : chaine(evaluer(n.args[0])));
      const rep = chaine(evaluer(n.args[1]));
      const cible = n.args[2] ?? { t: 'champ', e: { t: 'num', v: 0 } };
      if (!estLvalue(cible)) { evaluer(cible); return 0; }
      const s = chaine(lire(cible));
      let sortie = ''; let i = 0; let nb = 0; let dernier = -1; const len = s.length;
      while (i <= len) {
        re.lastIndex = i;
        const m = re.exec(s);
        if (!m) break;
        const st = m.index; const en = st + m[0].length;
        if (m[0] === '' && st === dernier) { if (st >= len) break; sortie += s.slice(i, st + 1); i = st + 1; continue; }
        sortie += s.slice(i, st) + remplacerTexte(rep, m[0]); nb++;
        if (m[0] === '') { if (st < len) sortie += s[st]; i = st + 1; } else { i = en; dernier = en; }
        if (!global) break;
      }
      if (nb === 0) return 0;
      sortie += s.slice(Math.min(i, len));
      ecrire(cible, sortie);
      return nb;
    }
    function gensub(n) {
      const re = regexGlobal(n.args[0].t === 'ere' ? n.args[0].src : chaine(evaluer(n.args[0])));
      const rep = chaine(evaluer(n.args[1]));
      const how = n.args[2] ? evaluer(n.args[2]) : 'g';
      const cible = n.args[3] ? chaine(evaluer(n.args[3])) : rec;
      const globalMode = typeof how === 'string' && /^[gG]/.test(how);
      const quel = globalMode ? 0 : Math.max(1, Math.trunc(nombre(how)));
      let sortie = ''; let i = 0; let compte = 0; let dernier = -1; const s = cible; const len = s.length;
      const expand = (m) => { let r = ''; for (let k = 0; k < rep.length; k++) { const c = rep[k]; if (c === '\\' && k + 1 < rep.length) { const d = rep[++k]; if (d === '&') r += '&'; else if (/[0-9]/.test(d)) r += d === '0' ? m[0] : (m[Number(d)] ?? ''); else r += d; } else if (c === '&') r += m[0]; else r += c; } return r; };
      while (i <= len) {
        re.lastIndex = i; const m = re.exec(s); if (!m) break;
        const st = m.index; const en = st + m[0].length;
        if (m[0] === '' && st === dernier) { if (st >= len) break; sortie += s.slice(i, st + 1); i = st + 1; continue; }
        compte++;
        if (globalMode || compte === quel) sortie += s.slice(i, st) + expand(m); else sortie += s.slice(i, en);
        if (m[0] === '') { if (st < len) sortie += s[st]; i = st + 1; } else { i = en; dernier = en; }
        if (!globalMode && compte === quel) break;
      }
      return sortie + s.slice(Math.min(i, len));
    }
    function fonctionIntegree(n) {
      const a = n.args; const av = (k) => evaluer(a[k]);
      switch (n.nom) {
        case 'length': {
          if (a.length === 0) return [...rec].length;
          if (a[0].t === 'var' || a[0].t === 'loc') { const v = a[0].t === 'var' ? G.get(a[0].nom) : cadre.locaux[a[0].i]; if (v instanceof Map) return v.size; }
          return [...chaine(av(0))].length;
        }
        case 'substr': return sousChaine(chaine(av(0)), nombre(av(1)), a.length > 2 ? nombre(av(2)) : undefined);
        case 'index': { const s = chaine(av(0)); const i = s.indexOf(chaine(av(1))); return i < 0 ? 0 : [...s.slice(0, i)].length + 1; }
        case 'split': {
          if (a.length < 2) throw new ErreurAwk(T.awk.syntaxe('split demande 2 ou 3 arguments'));
          const s = chaine(av(0));
          const t = tableau(a[1]);
          let sep;
          if (a.length > 2) sep = a[2].t === 'ere' ? { re: a[2].src } : chaine(av(2)); else sep = FS;
          let morceaux;
          if (typeof sep === 'object') { const saveRS = RS; RS = '\n'; morceaux = s === '' ? [] : decouperTexte(s, sep.re.length === 1 && /[^.*+?^$()[\]{}|\\]/.test(sep.re) ? `[${sep.re}]` : sep.re); RS = saveRS; }
          else { const saveRS = RS; RS = '\n'; morceaux = decouperTexte(s, sep); RS = saveRS; }
          t.clear(); morceaux.forEach((x, k) => t.set(String(k + 1), faitChaine(x)));
          return morceaux.length;
        }
        case 'sub': return substituer(n, false);
        case 'gsub': return substituer(n, true);
        case 'gensub': return gensub(n);
        case 'match': {
          const s = chaine(av(0)); const re = motifDe(a[1]); re.lastIndex = 0;
          const m = re.exec(s);
          if (a.length > 2) { const t = tableau(a[2]); t.clear(); if (m) m.forEach((x, k) => { if (x !== undefined) t.set(String(k), faitChaine(x)); }); }
          if (!m) { RSTART = 0; RLENGTH = -1; return 0; }
          RSTART = [...s.slice(0, m.index)].length + 1; RLENGTH = [...m[0]].length; return RSTART;
        }
        case 'sprintf': { if (a.length === 0) throw new ErreurAwk(T.awk.syntaxe('sprintf demande un format')); const f = chaine(av(0)); return formater(f, a.slice(1).map((x) => evaluer(x)), conv); }
        case 'sin': return Math.sin(nombre(av(0)));
        case 'cos': return Math.cos(nombre(av(0)));
        case 'atan2': return Math.atan2(nombre(av(0)), nombre(av(1)));
        case 'exp': return Math.exp(nombre(av(0)));
        case 'log': { const x = nombre(av(0)); if (x < 0) ctx.err(o.T.erreurs.autre('awk', T.awk.negatif('log', x))); return Math.log(x); }
        case 'sqrt': { const x = nombre(av(0)); if (x < 0) ctx.err(o.T.erreurs.autre('awk', T.awk.negatif('sqrt', x))); return Math.sqrt(x); }
        case 'int': return Math.trunc(nombre(av(0)));
        case 'rand': return Math.random();
        case 'srand': { const avant = graine; graine = a.length > 0 ? nombre(av(0)) : Math.floor(Date.now() / 1000); return avant; }
        case 'tolower': return chaine(av(0)).toLowerCase();
        case 'toupper': return chaine(av(0)).toUpperCase();
        case 'systime': return Math.floor(Date.now() / 1000);
        case 'strftime': {
          const f = a.length > 0 ? chaine(av(0)) : '%a %b %e %H:%M:%S %Z %Y'; const t = a.length > 1 ? nombre(av(1)) : Date.now() / 1000;
          return formaterDate(new Date(t * 1000), f, { utc: a.length > 2 && booleen(av(2)), langue: 'en' });
        }
        case 'mktime': { const m = /^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/.exec(chaine(av(0))); return m ? Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() / 1000) : -1; }
        case 'strtonum': { const s = chaine(av(0)).trim(); if (/^0[xX][0-9a-fA-F]+$/.test(s)) return Number.parseInt(s, 16); if (/^0[0-7]+$/.test(s)) return Number.parseInt(s, 8); return versNombre(s); }
        case 'and': return Number(BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(0))))) & BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(1))))));
        case 'or': return Number(BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(0))))) | BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(1))))));
        case 'xor': return Number(BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(0))))) ^ BigInt.asUintN(53, BigInt(Math.trunc(nombre(av(1))))));
        case 'lshift': return Number(BigInt(Math.trunc(nombre(av(0)))) << BigInt(Math.trunc(nombre(av(1)))));
        case 'rshift': return Number(BigInt(Math.trunc(nombre(av(0)))) >> BigInt(Math.trunc(nombre(av(1)))));
        case 'compl': return Number(BigInt.asUintN(53, ~BigInt(Math.trunc(nombre(av(0))))));
        case 'asort': case 'asorti': {
          const src = tableau(a[0]); const dest = a.length > 1 ? tableau(a[1]) : src;
          const vals = n.nom === 'asorti' ? [...src.keys()] : [...src.values()];
          const nums = vals.every((v) => estNum(v));
          vals.sort((x, y) => (n.nom === 'asorti' ? (x < y ? -1 : x > y ? 1 : 0) : comparer(x, y)));
          if (!nums && n.nom === 'asort') vals.sort((x, y) => { const sx = chaine(x); const sy = chaine(y); return estNum(x) && !estNum(y) ? -1 : !estNum(x) && estNum(y) ? 1 : (sx < sy ? -1 : sx > sy ? 1 : 0); });
          dest.clear(); vals.forEach((v, k) => dest.set(String(k + 1), v));
          return vals.length;
        }
        case 'close': { const nom = chaine(av(0)); return fermerFlux(nom); }
        case 'fflush': return 0;
        case 'system': throw new ErreurAwk(T.awk.nonPris('system()'));
        default: throw new ErreurAwk(T.awk.fonctionInconnue(n.nom));
      }
    }
    let graine = 0;

    // ---- getline et entrées
    let indexOperande = 0; let sourcePrincipale = null; let principaleFinie = false; let aLuUnFichier = false;
    const motifRs = () => { if (RS.length > 1) { if (regexRsCache.src !== RS) { regexRsCache.src = RS; const r = regex(RS); regexRsCache.re = new RegExp(r.source, 'g'); } return regexRsCache.re; } return null; };
    function ouvrirSuivant() { // le fichier suivant de la ligne de commande (les « x=1 » sont des affectations)
      for (;;) {
        if (indexOperande >= operandes.length) {
          if (aLuUnFichier) return false;
          aLuUnFichier = true; FILENAME = FILENAME || ''; sourcePrincipale = new Source(ctx.stdin ?? ''); FNR = 0; return true;
        }
        const a = operandes[indexOperande++];
        const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(a);
        if (m) { affecterCommande(m[1], m[2]); continue; }
        aLuUnFichier = true;
        if (a === '-' || a === '/dev/stdin') { sourcePrincipale = new Source(ctx.stdin ?? ''); FILENAME = a === '-' ? '' : a; FNR = 0; return true; }
        const t = lireTexteFichier('awk', a, ctx);
        if (t === null) { codeSortie = 2; continue; }
        FILENAME = a; FNR = 0; sourcePrincipale = new Source(t); return true;
      }
    }
    function enregistrementSuivant() { // null à la fin de toute l'entrée
      if (principaleFinie) return null;
      for (;;) {
        if (!sourcePrincipale) { if (!ouvrirSuivant()) { principaleFinie = true; return null; } }
        if (courantFichierSuivant) { courantFichierSuivant = false; sourcePrincipale = null; continue; }
        const r = sourcePrincipale.suivant(RS, motifRs());
        if (r === null) { sourcePrincipale = null; continue; }
        NR++; FNR++;
        return r;
      }
    }
    function lireLigne(n) {
      let r;
      if (n.mode === 'simple') {
        r = enregistrementSuivant();
        if (r === null) return 0;
        if (n.lv) ecrire(n.lv, faitChaine(r)); else fixerRec(r);
        return 1;
      }
      if (n.mode === 'cmd') throw new ErreurAwk(T.awk.nonPris('commande | getline'));
      const f = chaine(evaluer(n.src));
      let s = sourcesFichiers.get(f);
      if (s === undefined) {
        if (f === '-' || f === '/dev/stdin') s = new Source(ctx.stdin ?? '');
        else {
          const c = chemin(f);
          const ferme = termines.findLast((x) => x.mode === 'fichier' && x.chemin === c); // écrit puis fermé par close() : on relit ce contenu
          s = ferme ? new Source(ferme.base + ferme.texte) : existe(c) && type(c) === 'fichier' ? new Source(decodeur.decode(lireOctets(c))) : null;
        }
        sourcesFichiers.set(f, s);
      }
      if (s === null) return -1;
      r = s.suivant(RS, motifRs());
      if (r === null) return 0;
      if (n.lv) ecrire(n.lv, faitChaine(r)); else { fixerRec(r); }
      return 1;
    }
    function affecterCommande(nom, valeur) { ecrireVar(nom, faitChaine(echapper(valeur))); }

    // ---- sorties
    function flot(redir) {
      const nom = chaine(evaluer(redir.cible));
      let f = flux.get(nom);
      if (!f) {
        if (redir.mode === '|') f = { mode: 'tube', cible: nom, texte: '' };
        else if (nom === '/dev/stdout' || nom === '-') f = { mode: 'std', cible: nom, texte: '' };
        else if (nom === '/dev/stderr') f = { mode: 'err', cible: nom, texte: '' };
        else {
          const c = chemin(nom);
          const base = redir.mode === '>>' && existe(c) && type(c) === 'fichier' ? decodeur.decode(lireOctets(c)) : '';
          f = { mode: 'fichier', cible: nom, chemin: c, base, texte: '' };
        }
        flux.set(nom, f);
      }
      return f;
    }
    function emettre(redir, texte) {
      if (!redir) { sortieStd(texte); return; }
      const f = flot(redir);
      if (f.mode === 'std') sortieStd(texte); else if (f.mode === 'err') ctx.io.err(texte); else f.texte += texte;
    }
    function fermerFlux(nom) {
      const f = flux.get(nom);
      if (!f) return -1;
      flux.delete(nom); termines.push(f);
      if (f.mode === 'tube') morceaux.push({ tube: f });
      return 0;
    }
    async function terminerSorties() {
      for (const f of [...termines, ...flux.values()]) {
        if (f.mode === 'fichier') {
          try { await disque.ecrire(f.chemin, f.base + f.texte, { creerParents: false }); } catch (e) { o.erreurDisque('awk', ctx, e, f.cible); codeSortie = 2; }
        }
      }
      for (const f of flux.values()) if (f.mode === 'tube') morceaux.push({ tube: f }); // tubes jamais fermés : exécutés à la fin, dans l'ordre d'ouverture
      for (const m of morceaux) {
        if (typeof m === 'string') { ctx.out(m); continue; }
        const io = { entree: { texte: m.tube.texte, pos: 0 }, tty: false, out: (s) => ctx.out(s), err: (s) => ctx.io.err(s) };
        await lancerLigne(m.tube.cible, io);
      }
      flux.clear(); termines.length = 0; morceaux.length = 0;
    }

    // ---- instructions
    function executer(s) {
      if (++pas > MAX_PAS) throw new ErreurAwk(T.awk.trop);
      switch (s.t) {
        case 'bloc': { for (const x of s.corps) { const r = executer(x); if (r !== undefined) return r; } return undefined; }
        case 'expr': evaluer(s.e); return undefined;
        case 'print': {
          const sortie = s.args.length === 0 ? rec : s.args.map((x) => { const v = evaluer(x); return typeof v === 'number' ? nombreVersChaine(v, OFMT) : chaine(v); }).join(OFS);
          emettre(s.redir, sortie + ORS); return undefined;
        }
        case 'printf': {
          const f = chaine(evaluer(s.args[0]));
          emettre(s.redir, formater(f, s.args.slice(1).map((x) => evaluer(x)), conv)); return undefined;
        }
        case 'si': return booleen(evaluer(s.c)) ? executer(s.alors) : (s.sinon ? executer(s.sinon) : undefined);
        case 'tantque': {
          while (booleen(evaluer(s.c))) { const r = executer(s.corps); if (r === BRK) break; if (r === RET) return r; if (r !== undefined && r !== CNT) return r; }
          return undefined;
        }
        case 'faire': {
          do { const r = executer(s.corps); if (r === BRK) break; if (r === RET) return r; if (r !== undefined && r !== CNT) return r; } while (booleen(evaluer(s.c)));
          return undefined;
        }
        case 'pour': {
          if (s.init) executer(s.init);
          while (s.cond === null || booleen(evaluer(s.cond))) {
            const r = executer(s.corps); if (r === BRK) break; if (r === RET) return r; if (r !== undefined && r !== CNT) return r;
            if (s.pas) executer(s.pas);
          }
          return undefined;
        }
        case 'pourdans': {
          const t = tableau(s.arr);
          for (const k of [...t.keys()]) {
            if (!t.has(k)) continue;
            ecrire(s.v, faitChaine(k));
            const r = executer(s.corps); if (r === BRK) break; if (r === RET) return r; if (r !== undefined && r !== CNT) return r;
          }
          return undefined;
        }
        case 'break': return BRK;
        case 'continue': return CNT;
        case 'next': throw new SignalSuivant();
        case 'nextfile': throw new SignalFichierSuivant();
        case 'exit': { if (s.e) codeSortie = Math.trunc(nombre(evaluer(s.e))); throw new SignalSortie(codeSortie); }
        case 'return': cadre.retour = s.e ? evaluer(s.e) : NON_INIT; return RET;
        case 'delete': { const t = tableau(s.arr); if (s.subs === null) t.clear(); else t.delete(indice(s.subs)); return undefined; }
        default: throw new ErreurAwk(`instruction inconnue ${s.t}`);
      }
    }

    // ------------------------------------------------------------------ lancement
    try {
      // variables prédéfinies
      G.set('ENVIRON', new Map([...env].filter(([k]) => /^[A-Za-z_]\w*$/.test(k)).map(([k, v]) => [k, faitChaine(String(v))])));
      const argv = new Map([['0', 'awk'], ...operandes.map((x, k) => [String(k + 1), faitChaine(x)])]);
      G.set('ARGV', argv); G.set('ARGC', operandes.length + 1);
      if (fs !== null) FS = fs === 't' ? '\t' : echapper(fs);
      for (const a of affectations) { const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(a); affecterCommande(m[1], m[2]); }
      cadre = { locaux: [], retour: NON_INIT };

      let sorti = false;
      const lancerBloc = (b) => { try { executer(b); } catch (e) { if (e instanceof SignalSortie) { sorti = true; return; } if (e instanceof SignalSuivant || e instanceof SignalFichierSuivant) return; throw e; } };
      for (const b of prog.debuts) { lancerBloc(b); if (sorti) break; }
      if (!sorti && (prog.regles.length > 0 || prog.fins.length > 0)) {
        for (;;) {
          const r = enregistrementSuivant();
          if (r === null) break;
          fixerRec(r);
          let arret = false;
          for (const regle of prog.regles) {
            let ok;
            if (regle.motif === null) ok = true;
            else if (regle.motif2 === null) ok = booleen(evaluer(regle.motif));
            else if (!regle.actif) { if (booleen(evaluer(regle.motif))) { ok = true; regle.actif = !booleen(evaluer(regle.motif2)); } else ok = false; }
            else { ok = true; if (booleen(evaluer(regle.motif2))) regle.actif = false; }
            if (!ok) continue;
            try {
              if (regle.action === null) sortieStd(rec + ORS); else executer(regle.action);
            } catch (e) {
              if (e instanceof SignalSuivant) break;
              if (e instanceof SignalFichierSuivant) { courantFichierSuivant = true; break; }
              if (e instanceof SignalSortie) { sorti = true; arret = true; break; }
              throw e;
            }
          }
          if (arret || sorti) break;
        }
      }
      // END : exécuté même après « exit » dans BEGIN ou dans une règle (mais pas après un « exit » dans END)
      for (const b of prog.fins) { try { executer(b); } catch (e) { if (e instanceof SignalSortie) break; if (e instanceof SignalSuivant) break; throw e; } }
    } catch (e) {
      if (e instanceof ErreurAwk) { ctx.err(o.T.erreurs.autre('awk', e.message)); codeSortie = 2; } else if (e instanceof SignalSortie) { /* déjà pris en compte */ } else throw e;
    }
    await terminerSorties();
    ctx.code = codeSortie;
  }
  return { awk };
}
