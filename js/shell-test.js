// Conditions du shell : `test`, `[ … ]` et `[[ … ]]`. Aucune page web ici : testé avec `node --test`.
// Les accès au disque passent par `hooks` : { type(chemin) : 'fichier' | 'dossier' | null, taille(chemin), glob(texte, motif), regex(texte, motif) }.

export class ErreurTest extends Error {
  constructor(code, detail = '') { super(code); this.code = code; this.detail = detail; }
}

const UNAIRES = new Set(['-n', '-z', '-e', '-f', '-d', '-r', '-w', '-x', '-s', '-L', '-h', '-b', '-c', '-p', '-S', '-t', '-v', '-R']);
const BINAIRES = new Set(['=', '==', '!=', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef', '=~']);

function entier(v, op) {
  if (!/^\s*[-+]?\d+\s*$/.test(v)) throw new ErreurTest('entier', v);
  return Number(v);
}

function unaire(op, v, h) {
  switch (op) {
    case '-n': return v !== '';
    case '-z': return v === '';
    case '-e': return h.type(v) !== null;
    case '-f': return h.type(v) === 'fichier';
    case '-d': return h.type(v) === 'dossier';
    case '-r': return h.droit ? h.droit(v, 4) : h.type(v) !== null;
    case '-w': return h.droit ? h.droit(v, 2) : h.type(v) !== null;
    case '-x': return h.droit ? h.droit(v, 1) : h.type(v) === 'dossier';
    case '-L': case '-h': return h.lien ? h.lien(v) : false;
    case '-s': return h.type(v) === 'fichier' && h.taille(v) > 0;
    case '-c': return h.type(v) === 'peripherique';
    case '-v': return h.variable ? h.variable(v) : false;
    case '-R': return h.nameref ? h.nameref(v) : false;
    default: return false; // -b -c -p -S -t : rien de tel sur le disque virtuel
  }
}

function binaire(op, a, b, h, citeB = true) {
  switch (op) {
    case '=': case '==': return citeB || !h.glob ? a === b : h.glob(a, b);
    case '!=': return citeB || !h.glob ? a !== b : !h.glob(a, b);
    case '<': return a < b;
    case '>': return a > b;
    case '=~': return h.regex(a, b);
    case '-eq': return entier(a) === entier(b);
    case '-ne': return entier(a) !== entier(b);
    case '-lt': return entier(a) < entier(b);
    case '-le': return entier(a) <= entier(b);
    case '-gt': return entier(a) > entier(b);
    case '-ge': return entier(a) >= entier(b);
    case '-ef': return h.meme ? h.meme(a, b) : false;
    case '-nt': { const x = h.modif ? h.modif(a) : null; const y = h.modif ? h.modif(b) : null; return x !== null && (y === null || x > y); }
    case '-ot': { const x = h.modif ? h.modif(a) : null; const y = h.modif ? h.modif(b) : null; return y !== null && (x === null || x < y); }
    default: return false;
  }
}

/** `test` et `[` : `args` est la liste de mots (sans le « ] » final). @returns {boolean} */
export function evaluerTest(args, h) {
  let p = 0;
  const reste = () => args.length - p;
  function expr() { let g = et(); while (args[p] === '-o') { p++; const d = et(); g = g || d; } return g; }
  function et() { let g = non(); while (args[p] === '-a') { p++; const d = non(); g = g && d; } return g; }
  function non() { if (args[p] === '!' && reste() > 1) { p++; return !non(); } return primaire(); }
  function primaire() {
    if (reste() === 0) throw new ErreurTest('attendu', 'expression');
    if (args[p] === '(' && reste() >= 3) {
      // « ( x ) » : sauf si c'est une comparaison de chaînes comme « ( = ) »
      p++; const v = expr();
      if (args[p] !== ')') throw new ErreurTest('attendu', ')');
      p++; return v;
    }
    // trois mots dont le deuxième est un opérateur binaire : comparaison
    if (reste() >= 3 && BINAIRES.has(args[p + 1])) { const r = binaire(args[p + 1], args[p], args[p + 2], h, true); p += 3; return r; }
    if (reste() >= 2 && UNAIRES.has(args[p])) { const r = unaire(args[p], args[p + 1], h); p += 2; return r; }
    const v = args[p++];
    return v !== '';
  }
  const r = expr();
  if (p < args.length) throw new ErreurTest('attendu', args[p]);
  return r;
}

/**
 * Condition `[[ … ]]` : `items` = [{ t: texte, c: vrai si le mot a des guillemets }], avec « && », « || », « ! », « ( », « ) » comme mots.
 * @returns {boolean}
 */
export function evaluerCondition(items, h) {
  let p = 0;
  const pk = () => items[p];
  const est = (t) => items[p] !== undefined && !items[p].c && items[p].t === t;
  function ou() { let g = et(); while (est('||')) { p++; const d = et(); g = g || d; } return g; }
  function et() { let g = non(); while (est('&&')) { p++; const d = non(); g = g && d; } return g; }
  function non() { if (est('!')) { p++; return !non(); } return primaire(); }
  function primaire() {
    if (p >= items.length) throw new ErreurTest('attendu', 'expression');
    if (est('(')) { p++; const v = ou(); if (!est(')')) throw new ErreurTest('attendu', ')'); p++; return v; }
    const a = items[p];
    if (!a.c && UNAIRES.has(a.t) && items[p + 1] && !(['&&', '||', ')'].includes(items[p + 1].t) && !items[p + 1].c)) { p++; const b = items[p++]; return unaire(a.t, b.t, h); }
    const op = items[p + 1];
    if (op && !op.c && BINAIRES.has(op.t) && items[p + 2]) {
      const b = items[p + 2]; p += 3;
      if (op.t === '=~') return h.regex(a.t, b.t);
      return binaire(op.t, a.t, b.motif !== undefined ? b.motif : b.t, h, b.motif === undefined ? b.c : false);
    }
    p++;
    return a.t !== '';
  }
  const r = ou();
  if (p < items.length) throw new ErreurTest('attendu', items[p].t);
  return r;
}
