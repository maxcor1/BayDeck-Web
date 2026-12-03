// Arithmétique du shell : `$(( … ))`, `(( … ))`, `let`. Entiers seulement, comme bash. Aucune page web ici : testé avec `node --test`.
// Opérateurs : + - * / % ** ( ) ! ~ < > <= >= == != && || & | ^ << >> ?: , = += -= *= /= %= <<= >>= &= |= ^= ++ -- (avant et après).

export class ErreurArith extends Error {
  constructor(code, detail = '') { super(code); this.code = code; this.detail = detail; }
}

const OPS3 = ['<<=', '>>='];
const OPS2 = ['**', '<=', '>=', '==', '!=', '&&', '||', '<<', '>>', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '++', '--'];

function lexer(texte) {
  const jetons = []; let i = 0;
  while (i < texte.length) {
    const c = texte[i];
    if (/\s/.test(c)) { i++; continue; }
    const nombre = /^(?:0[xX][0-9a-fA-F]+|\d+#[0-9a-zA-Z]+|\d+)/.exec(texte.slice(i));
    if (nombre) {
      const t = nombre[0]; let v;
      if (/^0[xX]/.test(t)) v = parseInt(t, 16);
      else if (t.includes('#')) { const [b, d] = t.split('#'); v = parseInt(d, Number(b)); if (Number(b) < 2 || Number(b) > 36 || Number.isNaN(v)) throw new ErreurArith('nombre', t); }
      else if (t.length > 1 && t[0] === '0') { if (/[89]/.test(t)) throw new ErreurArith('nombre', t); v = parseInt(t, 8); }
      else v = Number(t);
      jetons.push({ k: 'n', v }); i += t.length;
      if (/[A-Za-z_]/.test(texte[i] ?? '')) throw new ErreurArith('nombre', texte.slice(i - t.length, i + 1));
      continue;
    }
    const id = /^\$?([A-Za-z_][A-Za-z0-9_]*)/.exec(texte.slice(i));
    if (id) {
      i += id[0].length;
      const jeton = { k: 'id', nom: id[1] };
      if (texte[i] === '[') { // « a[expr] » : élément de tableau
        let prof = 0; let f = -1;
        for (let k = i; k < texte.length; k++) { if (texte[k] === '[') prof++; else if (texte[k] === ']') { prof--; if (prof === 0) { f = k; break; } } }
        if (f < 0) throw new ErreurArith('attendu', ']');
        jeton.idx = texte.slice(i + 1, f); i = f + 1;
      }
      jetons.push(jeton); continue;
    }
    const d = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}/.exec(texte.slice(i));
    if (d) { jetons.push({ k: 'id', nom: d[1] }); i += d[0].length; continue; }
    const p = /^\$([0-9#?])/.exec(texte.slice(i));
    if (p) { jetons.push({ k: 'id', nom: p[1] }); i += 2; continue; }
    const t3 = texte.slice(i, i + 3);
    if (OPS3.includes(t3)) { jetons.push({ k: 'op', v: t3 }); i += 3; continue; }
    const t2 = texte.slice(i, i + 2);
    if (OPS2.includes(t2)) { jetons.push({ k: 'op', v: t2 }); i += 2; continue; }
    if ('+-*/%()!~<>&|^?:,='.includes(c)) { jetons.push({ k: 'op', v: c }); i++; continue; }
    throw new ErreurArith('signe', c);
  }
  return jetons;
}

const PRIORITE = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
const AFFECTATIONS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '|=', '^=']);

function analyser(jetons) {
  let p = 0;
  const pk = () => jetons[p];
  const estOp = (v) => jetons[p]?.k === 'op' && jetons[p].v === v;
  const prendre = (v) => { if (!estOp(v)) throw new ErreurArith('attendu', v); p++; };
  function virgule() { let g = affectation(); while (estOp(',')) { p++; g = { t: 'virg', g, d: affectation() }; } return g; }
  function affectation() {
    const g = ternaire();
    if (pk()?.k === 'op' && AFFECTATIONS.has(pk().v)) {
      if (g.t !== 'id') throw new ErreurArith('affectation');
      const op = jetons[p++].v;
      return { t: 'aff', nom: g.nom, idx: g.idx, op, d: affectation() };
    }
    return g;
  }
  function ternaire() {
    const c = binaire(1);
    if (estOp('?')) { p++; const a = affectation(); prendre(':'); const b = affectation(); return { t: 'tern', c, a, b }; }
    return c;
  }
  function binaire(min) {
    let g = unaire();
    for (;;) {
      const j = pk();
      if (!j || j.k !== 'op') break;
      if (j.v === '**') { // associatif à droite, plus prioritaire que * /
        p++; g = { t: 'bin', op: '**', g, d: unaire(true) }; continue;
      }
      const pr = PRIORITE[j.v];
      if (pr === undefined || pr < min) break;
      p++;
      g = { t: 'bin', op: j.v, g, d: binaire(pr + 1) };
    }
    return g;
  }
  function unaire(droite = false) {
    const j = pk();
    if (!j) throw new ErreurArith('fin');
    if (j.k === 'op' && ['+', '-', '!', '~'].includes(j.v)) { p++; return { t: 'un', op: j.v, e: unaire() }; }
    if (j.k === 'op' && (j.v === '++' || j.v === '--')) { p++; const e = unaire(); if (e.t !== 'id') throw new ErreurArith('affectation'); return { t: 'pre', op: j.v, nom: e.nom, idx: e.idx }; }
    let e = primaire();
    if (pk()?.k === 'op' && (pk().v === '++' || pk().v === '--')) { if (e.t !== 'id') throw new ErreurArith('affectation'); e = { t: 'post', op: jetons[p++].v, nom: e.nom, idx: e.idx }; }
    if (droite && estOp('**')) { p++; return { t: 'bin', op: '**', g: e, d: unaire(true) }; }
    return e;
  }
  function primaire() {
    const j = jetons[p++];
    if (!j) throw new ErreurArith('fin');
    if (j.k === 'n') return { t: 'num', v: j.v };
    if (j.k === 'id') return { t: 'id', nom: j.nom, idx: j.idx };
    if (j.k === 'op' && j.v === '(') { const e = virgule(); prendre(')'); return e; }
    throw new ErreurArith('signe', j.v ?? '');
  }
  const ast = jetons.length === 0 ? { t: 'num', v: 0 } : virgule();
  if (p < jetons.length) throw new ErreurArith('signe', jetons[p].v ?? jetons[p].nom ?? '');
  return ast;
}

const ent = (x) => Math.trunc(x);

/**
 * Évalue une expression arithmétique.
 * @param hooks { get(nom, indice, brut) : texte | undefined, set(nom, nombre, indice, brut) } ; `indice` : nombre de « a[expr] » (undefined si pas d'indice),
 *              `brut` : le texte de l'indice (pour les tableaux associatifs)
 * @returns {number}
 */
export function evaluerArith(texte, hooks, profondeur = 0) {
  if (profondeur > 16) throw new ErreurArith('recursion');
  const ast = analyser(lexer(texte));
  const indiceDe = (n) => {
    if (n.idx === undefined) return [undefined, undefined];
    let num;
    try { num = evaluerArith(n.idx, hooks, profondeur + 1); } catch (e) { if (!(e instanceof ErreurArith)) throw e; }
    return [num, n.idx];
  };
  const valeur = (nom, n = {}) => {
    const [num, brut] = indiceDe(n);
    const v = hooks.get(nom, num, brut);
    if (v === undefined || v === '') return 0;
    if (/^[-+]?\d+$/.test(v.trim())) return Number(v.trim());
    return evaluerArith(v, hooks, profondeur + 1);
  };
  const ev = (n) => {
    switch (n.t) {
      case 'num': return n.v;
      case 'id': return valeur(n.nom, n);
      case 'virg': ev(n.g); return ev(n.d);
      case 'tern': return ev(n.c) !== 0 ? ev(n.a) : ev(n.b);
      case 'un': { const x = ev(n.e); return n.op === '-' ? -x : n.op === '+' ? x : n.op === '!' ? (x === 0 ? 1 : 0) : ~ent(x); }
      case 'pre': { const x = valeur(n.nom, n) + (n.op === '++' ? 1 : -1); hooks.set(n.nom, x, ...indiceDe(n)); return x; }
      case 'post': { const x = valeur(n.nom, n); hooks.set(n.nom, x + (n.op === '++' ? 1 : -1), ...indiceDe(n)); return x; }
      case 'aff': {
        const d = ev(n.d);
        const x = n.op === '=' ? d : operer(n.op.slice(0, -1), valeur(n.nom, n), d);
        hooks.set(n.nom, x, ...indiceDe(n)); return x;
      }
      case 'bin': {
        if (n.op === '&&') return ev(n.g) !== 0 && ev(n.d) !== 0 ? 1 : 0;
        if (n.op === '||') return ev(n.g) !== 0 || ev(n.d) !== 0 ? 1 : 0;
        return operer(n.op, ev(n.g), ev(n.d));
      }
      default: throw new ErreurArith('signe');
    }
  };
  return ev(ast);
}

function operer(op, a, b) {
  switch (op) {
    case '+': return a + b; case '-': return a - b; case '*': return a * b;
    case '/': if (b === 0) throw new ErreurArith('division'); return ent(a / b);
    case '%': if (b === 0) throw new ErreurArith('division'); return a % b;
    case '**': if (b < 0) throw new ErreurArith('exposant'); return a ** b;
    case '<<': return ent(a) << ent(b); case '>>': return ent(a) >> ent(b);
    case '<': return a < b ? 1 : 0; case '>': return a > b ? 1 : 0; case '<=': return a <= b ? 1 : 0; case '>=': return a >= b ? 1 : 0;
    case '==': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0;
    case '&': return ent(a) & ent(b); case '|': return ent(a) | ent(b); case '^': return ent(a) ^ ent(b);
    default: throw new ErreurArith('signe', op);
  }
}
