// Analyse d'un script shell : texte → arbre. Guillemets, échappements, `$var`, `${…}`, `$(…)`, `$((…))`, `` `…` ``, tubes, `&&` `||` `;`,
// redirections et here-documents, `if` `for` `while` `until` `case`, fonctions, `{ }`, `( )`, `(( ))`, `[[ ]]`.
// Aucune page web ici : testé avec `node --test`. Rien n'est exécuté.
//
// Un MOT est une liste de parties :
//   { t: 'lit', s, q }   texte ; q : 'n' (nu), 's' (apostrophes), 'd' (guillemets), 'e' (échappé)
//   { t: 'var', nom, q, mod }   variable ; mod : null ou { op, … } (voir `analyserParam`)
//   { t: 'sub', ast, q }   substitution de commande « $(…) »
//   { t: 'proc', sens, ast, q }   substitution de processus « <(…) » (sens '<') ou « >(…) » (sens '>')
//   { t: 'ar', expr, q }   arithmétique « $((…)) »
//   { t: 'tabl', nom, ajout, elems }   littéral de tableau passé à declare / local / readonly (« declare -A m=([a]=1) »)
// Une variable avec indice (« ${a[i]} ») porte `idx` (texte) ; une affectation « a=(…) » porte `tableau` (éléments { cle, valeur, ajout }), « a[i]=v » porte `idx` (mot).
// Les nœuds de l'arbre : seq, et, ou, pipe, simple, fond (« cmd & » : { t, cmd, texte }), si, pour, select, pourArith, tantque, cas, groupe, sous, fonction, arith, cond.
// (pour et select ont la même forme : { t, nom, mots | null, corps, redirs })

export class ErreurAnalyse extends Error {
  constructor(type, pres = '', incomplet = false) { super(type); this.type = type; this.pres = pres; this.incomplet = incomplet; }
}
const echec = (type, pres, incomplet) => { throw new ErreurAnalyse(type, pres, incomplet); };

const NOM_VAR = /^[A-Za-z_][A-Za-z0-9_]*/;
const DECLARANTS = new Set(['declare', 'typeset', 'local', 'readonly', 'export']);
const SPECIAUX = '?#@*$!-';

// -------------------------------------------------------------------------------------------- parties de mots
/** Position du signe fermant qui correspond à une ouverture déjà lue (guillemets, échappements et imbrications compris). */
/** Fin d'un « $'…' » : l'indice de l'apostrophe fermante (« \\' » ne ferme pas), à partir de ce qui suit « $' » ; -1 si elle manque. */
function finAnsiC(src, depart) {
  for (let j = depart; j < src.length; j++) {
    if (src[j] === '\\') { j++; continue; }
    if (src[j] === "'") return j;
  }
  return -1;
}

const ANSI_SIMPLES = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
/** Le texte d'un « $'…' » : \n \t \e \\ \' \" \nnn (octal) \xHH \uHHHH \UHHHHHHHH \cX ; le reste est gardé tel quel. Un \0 coupe la chaîne, comme dans bash. */
export function decoderAnsiC(t) {
  const octets = []; const enc = new TextEncoder();
  const ajouter = (x) => { for (const o of enc.encode(x)) octets.push(o); };
  let i = 0; let coupe = false;
  while (i < t.length && !coupe) {
    const c = t[i];
    if (c !== '\\' || i + 1 >= t.length) { const cp = t.codePointAt(i); const ch = String.fromCodePoint(cp); ajouter(ch); i += ch.length; continue; }
    const d = t[i + 1];
    if (d in ANSI_SIMPLES) { ajouter(ANSI_SIMPLES[d]); i += 2; continue; }
    if (d >= '0' && d <= '7') {
      const m = /^[0-7]{1,3}/.exec(t.slice(i + 1))[0];
      const v = parseInt(m, 8) & 255;
      if (v === 0) coupe = true; else octets.push(v);
      i += 1 + m.length; continue;
    }
    if (d === 'x') {
      const m = /^[0-9a-fA-F]{1,2}/.exec(t.slice(i + 2));
      if (!m) { ajouter('\\x'); i += 2; continue; }
      const v = parseInt(m[0], 16);
      if (v === 0) coupe = true; else octets.push(v);
      i += 2 + m[0].length; continue;
    }
    if (d === 'u' || d === 'U') {
      const m = (d === 'u' ? /^[0-9a-fA-F]{1,4}/ : /^[0-9a-fA-F]{1,8}/).exec(t.slice(i + 2));
      if (!m) { ajouter(`\\${d}`); i += 2; continue; }
      const v = parseInt(m[0], 16);
      if (v === 0) coupe = true; else if (v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff)) ajouter(String.fromCodePoint(v)); else ajouter('\ufffd');
      i += 2 + m[0].length; continue;
    }
    if (d === 'c' && i + 2 < t.length) { const o = t.charCodeAt(i + 2) & 31; if (o === 0) coupe = true; else octets.push(o); i += 3; continue; }
    ajouter(`\\${d}`); i += 2;
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(octets)); // ignoreBOM : garder un U+FEFF du début, comme bash
}

function fermer(src, depart, ouvre, ferme) {
  let profondeur = 0;
  for (let j = depart; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') { j++; continue; }
    if (c === '$' && src[j + 1] === "'") { const f = finAnsiC(src, j + 2); if (f < 0) echec('guillemet', '', true); j = f; continue; }
    if (c === "'") { const f = src.indexOf("'", j + 1); if (f < 0) echec('guillemet', '', true); j = f; continue; }
    if (c === '"') {
      let k = j + 1;
      for (; k < src.length && src[k] !== '"'; k++) {
        if (src[k] === '\\') k++;
        else if (src[k] === '$' && src[k + 1] === '(') { k = fermer(src, k + 2, '(', ')'); }
      }
      if (k >= src.length) echec('guillemet', '', true);
      j = k; continue;
    }
    if (c === ouvre) profondeur++;
    else if (c === ferme) { if (profondeur === 0) return j; profondeur--; }
  }
  return echec('syntaxe', '', true);
}

/** Fin de « $(( … ))» : l'indice de la première « ) » du « )) » fermant, ou -1 si ce n'est pas une arithmétique. */
function fermerArith(src, depart) {
  let profondeur = 0;
  for (let j = depart; j < src.length; j++) {
    if (src[j] === '(') profondeur++;
    else if (src[j] === ')') { if (profondeur === 0) return src[j + 1] === ')' ? j : -1; profondeur--; }
  }
  return -1;
}

const MODS_CASSE = { '^^': ['haut', true], '^': ['haut', false], ',,': ['bas', true], ',': ['bas', false] };

/** Le contenu d'un « ${ … } ». */
function analyserParam(contenu, q) {
  let nom; let reste; let prefixe = null;
  if (contenu.length > 1 && (contenu[0] === '#' || contenu[0] === '!') && /^[A-Za-z_0-9]/.test(contenu[1])) { prefixe = contenu[0]; contenu = contenu.slice(1); }
  const m = NOM_VAR.exec(contenu) ?? /^[0-9]+/.exec(contenu);
  if (m) { nom = m[0]; reste = contenu.slice(nom.length); } else if (contenu !== '' && SPECIAUX.includes(contenu[0])) { nom = contenu[0]; reste = contenu.slice(1); } else echec('subst', `\${${contenu}}`);
  const base = { t: 'var', nom, q, mod: null };
  if (reste.startsWith('[')) { // « ${a[i]} », « ${a[@]} » : l'indice reste un texte (calculé ou développé à l'exécution)
    let prof = 0; let f = -1;
    for (let k = 0; k < reste.length; k++) { if (reste[k] === '[') prof++; else if (reste[k] === ']') { prof--; if (prof === 0) { f = k; break; } } }
    if (f < 0 || f === 1) echec('subst', `\${${contenu}}`);
    base.idx = reste.slice(1, f); reste = reste.slice(f + 1);
  }
  if (prefixe === '#') { if (reste !== '') echec('subst', `\${#${nom}${reste}}`); base.mod = { op: 'longueur' }; return base; }
  if (prefixe === '!') {
    if ((reste === '*' || reste === '@') && base.idx === undefined) { base.mod = { op: 'nomsPrefixe', at: reste === '@' }; return base; } // ${!pre*} : les noms de variables qui commencent par « pre »
    if (reste !== '') echec('subst', `\${!${nom}${reste}}`);
    base.mod = base.idx === '@' || base.idx === '*' ? { op: 'cles' } : { op: 'indirect' };
    return base;
  }
  if (reste === '') return base;
  if (reste.length === 2 && reste[0] === '@' && 'QEPAKkaUuL'.includes(reste[1])) { base.mod = { op: 'transfo', c: reste[1] }; return base; } // ${v@Q} et compagnie
  const deux = reste[0] === ':';
  const r1 = deux ? reste.slice(1) : reste;
  const defauts = { '-': 'defaut', '=': 'affecte', '+': 'alt', '?': 'erreur' };
  if (r1 !== '' && defauts[r1[0]]) base.mod = { op: defauts[r1[0]], deuxPoints: deux, arg: r1.slice(1) };
  else if (deux) { const k = r1.indexOf(':'); base.mod = { op: 'sous', off: k < 0 ? r1 : r1.slice(0, k), len: k < 0 ? null : r1.slice(k + 1) }; }
  else if (reste.startsWith('##') || reste.startsWith('%%')) base.mod = { op: reste[0] === '#' ? 'prefixe' : 'suffixe', long: true, arg: reste.slice(2) };
  else if (reste[0] === '#' || reste[0] === '%') base.mod = { op: reste[0] === '#' ? 'prefixe' : 'suffixe', long: false, arg: reste.slice(1) };
  else if (reste[0] === '/') {
    let k = 1; let tout = false; let ancre = '';
    if (reste[1] === '/') { tout = true; k = 2; } else if (reste[1] === '#' || reste[1] === '%') { ancre = reste[1]; k = 2; }
    let f = k;
    while (f < reste.length && reste[f] !== '/') { if (reste[f] === '\\') f++; f++; }
    base.mod = { op: 'remplace', tout, ancre, motif: reste.slice(k, f), rempl: f < reste.length ? reste.slice(f + 1) : '' };
  } else if (MODS_CASSE[reste.slice(0, 2)] || MODS_CASSE[reste[0]]) {
    const cle = MODS_CASSE[reste.slice(0, 2)] ? reste.slice(0, 2) : reste[0];
    base.mod = { op: 'casse', haut: MODS_CASSE[cle][0] === 'haut', tout: MODS_CASSE[cle][1], arg: reste.slice(cle.length) };
  } else echec('subst', `\${${contenu}}`);
  return base;
}

/** « $… » à partir de src[i] === '$' : { part, fin } ou null (le « $ » reste un simple signe). */
/** La « ) » qui ferme un « <( » ou « >( » ouvert avant `depart` (les « ) » d'un `case` ne comptent pas, comme pour « $( »). */
function fermerProc(src, depart) {
  let d = depart;
  for (;;) {
    const f = fermer(src, d, '(', ')');
    try { analyserInterne(src.slice(depart, f)); return f; } catch (e) {
      if (e instanceof ErreurAnalyse && e.incomplet) { d = f + 1; continue; }
      throw e;
    }
  }
}

function lireDollar(src, i, q) {
  const c = src[i + 1];
  if (c === '(') {
    if (src[i + 2] === '(') {
      const f = fermerArith(src, i + 3);
      if (f >= 0) return { part: { t: 'ar', expr: src.slice(i + 3, f), q }, fin: f + 2 };
    }
    // La « ) » fermante est la première qui laisse un texte complet (les « ) » d'un `case` ne comptent pas)
    let depart = i + 2;
    for (;;) {
      const f = fermer(src, depart, '(', ')');
      try { return { part: { t: 'sub', ast: analyserInterne(src.slice(i + 2, f)), q }, fin: f + 1 }; } catch (e) {
        if (e instanceof ErreurAnalyse && e.incomplet) { depart = f + 1; continue; }
        throw e;
      }
    }
  }
  if (c === '{') { const f = fermer(src, i + 2, '{', '}'); return { part: analyserParam(src.slice(i + 2, f), q), fin: f + 1 }; }
  const m = NOM_VAR.exec(src.slice(i + 1, i + 80));
  if (m) return { part: { t: 'var', nom: m[0], q, mod: null }, fin: i + 1 + m[0].length };
  if (c !== undefined && /[0-9]/.test(c)) return { part: { t: 'var', nom: c, q, mod: null }, fin: i + 2 };
  if (c !== undefined && SPECIAUX.includes(c)) return { part: { t: 'var', nom: c, q, mod: null }, fin: i + 2 };
  return null;
}

/** « `…` » à partir de src[i] === '`'. */
function lireAccentGrave(src, i, q) {
  let j = i + 1; let interne = '';
  while (j < src.length && src[j] !== '`') {
    if (src[j] === '\\' && '`\\$'.includes(src[j + 1] ?? '')) { interne += src[j + 1]; j += 2; continue; }
    interne += src[j++];
  }
  if (j >= src.length) echec('guillemet', '', true);
  return { part: { t: 'sub', ast: analyserInterne(interne), q }, fin: j + 1 };
}

/**
 * Lit un mot à partir de src[i].
 * mode 'cmd' : s'arrête aux blancs et aux opérateurs ; 'raw' : jusqu'à la fin du texte (apostrophes, guillemets et $ compris) ;
 * 'dq' : le contenu d'une chaîne entre guillemets (ou d'un here-document) : seuls $, ` et \ ont un sens.
 * @returns {{ parts: object[], fin: number }}
 */
function lireMot(src, depart, mode, { heredoc = false, condition = false, regex = false } = {}) {
  const parts = []; let i = depart; const n = src.length; let prof = 0; // regex : profondeur des parenthèses du motif « [[ x =~ (a|b)+ ]] »
  let extProf = 0; // profondeur des groupes de motif étendu « @(a|b) » (voir shopt extglob) : à l'intérieur, ni blanc ni « | » ne termine le mot
  const lit = (s, q) => { if (s === '') return; const d = parts.at(-1); if (d && d.t === 'lit' && d.q === q) d.s += s; else parts.push({ t: 'lit', s, q }); };
  while (i < n) {
    const c = src[i];
    if (mode === 'cmd' && !regex && !condition) {
      const dernier = parts.at(-1);
      if (c === '(' && (extProf > 0 || (i > depart && '@?*+!'.includes(src[i - 1]) && dernier?.t === 'lit' && dernier.q === 'n' && dernier.s.endsWith(src[i - 1])))) { extProf++; lit(c, 'n'); i++; continue; }
      if (extProf > 0 && c === ')') { extProf--; lit(c, 'n'); i++; continue; }
      if (extProf > 0 && (' \t\n|&;<>'.includes(c))) { lit(c, 'n'); i++; continue; }
    }
    if (mode === 'cmd') {
      if (regex) { // l'opérande de « =~ » : les parenthèses font partie du motif, seuls un blanc ou « ; » hors parenthèses le terminent
        if (c === '(') prof++; else if (c === ')') { if (prof === 0) break; prof--; }
        else if (prof === 0 && ' \t\n;'.includes(c)) break;
        if (' \t\n'.includes(c) && prof > 0) { lit(c, 'n'); i++; continue; }
      } else if (' \t\n'.includes(c)) break;
      if (regex) { /* pas d'autre séparateur */ } else if (!condition && (c === '<' || c === '>') && src[i + 1] === '(') { // « <(cmd) » et « >(cmd) » : un chemin vers la sortie (ou l'entrée) de cmd
        const f = fermerProc(src, i + 2);
        parts.push({ t: 'proc', sens: c, ast: analyserInterne(src.slice(i + 2, f)), q: 'n' });
        i = f + 1; continue;
      }
      if (!condition && '|&;()<>'.includes(c)) break;
      if (condition && (c === ';' || ((c === '&' || c === '|') && src.slice(depart, i) === ']]'))) break; // « [[ … ]]; cmd » et « [[ … ]]&& cmd » : l'opérateur collé à « ]] » termine le mot
    }
    if (c === '\\') {
      const d = src[i + 1];
      if (d === undefined) { if (mode === 'cmd') echec('syntaxe', '', true); lit('\\', mode === 'dq' ? 'd' : 'n'); i++; continue; }
      if (mode === 'dq') {
        if (d === '\n') { i += 2; continue; }
        if ('$`\\'.includes(d) || (!heredoc && d === '"')) { lit(d, 'd'); i += 2; continue; }
        lit('\\', 'd'); i++; continue;
      }
      if (d === '\n') { i += 2; continue; }
      lit(d, 'e'); i += 2; continue;
    }
    if (c === "'" && mode !== 'dq') {
      const f = src.indexOf("'", i + 1);
      if (f < 0) echec('guillemet', '', true);
      if (f === i + 1) parts.push({ t: 'lit', s: '', q: 's' }); else lit(src.slice(i + 1, f), 's');
      i = f + 1; continue;
    }
    if (c === '"' && mode !== 'dq') {
      let j = i + 1; let ferme = false; const dedans = [];
      let tampon = '';
      const vider = () => { if (tampon !== '') { dedans.push({ t: 'lit', s: tampon, q: 'd' }); tampon = ''; } };
      while (j < n) {
        const x = src[j];
        if (x === '"') { ferme = true; break; }
        if (x === '\\') {
          const y = src[j + 1];
          if (y === undefined) break;
          if (y === '\n') { j += 2; continue; }
          if ('$`\\"'.includes(y)) { tampon += y; j += 2; continue; }
          tampon += '\\'; j++; continue;
        }
        if (x === '$') { const r = lireDollar(src, j, 'd'); if (r) { vider(); dedans.push(r.part); j = r.fin; continue; } }
        if (x === '`') { const r = lireAccentGrave(src, j, 'd'); vider(); dedans.push(r.part); j = r.fin; continue; }
        tampon += x; j++;
      }
      if (!ferme) echec('guillemet', '', true);
      vider();
      if (dedans.length === 0) parts.push({ t: 'lit', s: '', q: 'd' }); else parts.push(...dedans);
      i = j + 1; continue;
    }
    if (c === '$' && src[i + 1] === "'" && mode !== 'dq') {
      const f = finAnsiC(src, i + 2);
      if (f < 0) echec('guillemet', '', true);
      const texte = decoderAnsiC(src.slice(i + 2, f));
      if (texte === '') parts.push({ t: 'lit', s: '', q: 's' }); else lit(texte, 's');
      i = f + 1; continue;
    }
    if (c === '$') {
      const r = lireDollar(src, i, mode === 'dq' ? 'd' : 'n');
      if (r) { parts.push(r.part); i = r.fin; continue; }
    }
    if (c === '`') { const r = lireAccentGrave(src, i, mode === 'dq' ? 'd' : 'n'); parts.push(r.part); i = r.fin; continue; }
    lit(c, mode === 'dq' ? 'd' : 'n'); i++;
  }
  if (extProf > 0) echec('syntaxe', '', true); // « @(a|b » : il manque la parenthèse fermante
  return { parts, fin: i };
}

const memoMots = new Map();
/** Un texte (opérande de « ${x:-…} », motif…) lu comme un mot : `dq` si l'ensemble est entre guillemets. */
export function analyserMotBrut(texte, dq = false) {
  const cle = `${dq ? 'd' : 'n'}${texte}`;
  let m = memoMots.get(cle);
  if (!m) {
    m = lireMot(texte, 0, dq ? 'dq' : 'raw').parts;
    if (memoMots.size > 2000) memoMots.clear();
    memoMots.set(cle, m);
  }
  return m;
}

// -------------------------------------------------------------------------------------------------- lexeur
const RESERVES_DEBUT = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '!', 'time', 'for', 'select', 'in']);

function lexer(src) {
  const n = src.length; let i = 0; let ligne = 1;
  const jetons = []; const heredocs = [];
  let condition = false;
  const derniere = () => jetons.at(-1);
  const debutDeCommande = () => {
    const t = derniere();
    if (!t) return true;
    if (t.k === 'op') return true;
    if (t.k === 'mot' && t.brut !== null && RESERVES_DEBUT.has(t.brut)) return true;
    return false;
  };
  function lireHeredocs() {
    for (const h of heredocs) {
      let corps = '';
      for (;;) {
        if (i >= n) echec('heredoc', h.delim, true);
        let f = src.indexOf('\n', i); if (f < 0) f = n;
        let l = src.slice(i, f);
        i = Math.min(n, f + 1); ligne++;
        const cmp = h.strip ? l.replace(/^\t+/, '') : l;
        if (cmp === h.delim) break;
        corps += `${h.strip ? l.replace(/^\t+/, '') : l}\n`;
        if (f >= n) echec('heredoc', h.delim, true);
      }
      h.jeton.brutCorps = corps; h.jeton.delimBrut = h.delim;
      h.jeton.corps = h.cite ? [{ t: 'lit', s: corps, q: 's' }] : lireMot(corps, 0, 'dq', { heredoc: true }).parts;
    }
    heredocs.length = 0;
  }
  let marque = 0; let debutTour = 0; // positions (d, f) de chaque jeton dans le texte : le texte d'une tâche de fond (« jobs ») en a besoin
  const poserPositions = () => { for (let q = marque; q < jetons.length; q++) { jetons[q].d = debutTour; jetons[q].f = i; } marque = jetons.length; };
  while (i < n) {
    poserPositions(); debutTour = i;
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; ligne++; continue; }
    if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '\n') { jetons.push({ k: 'op', v: '\n', ligne }); i++; ligne++; if (heredocs.length > 0) lireHeredocs(); continue; }
    const apresRegex = condition && derniere()?.brut === '=~';
    if (condition && !apresRegex && (c === '&' || c === '|' || c === '(' || c === ')' || c === '<' || c === '>')) {
      const deux = src.slice(i, i + 2);
      const t = (deux === '&&' || deux === '||') ? deux : c;
      jetons.push({ k: 'mot', parts: [{ t: 'lit', s: t, q: 'n' }], brut: t, ligne }); i += t.length; continue;
    }
    if (c === '(' && src[i + 1] === '(' && (debutDeCommande() || (derniere()?.brut === 'for'))) {
      const f = fermerArith(src, i + 2);
      if (f >= 0) { jetons.push({ k: 'arith', expr: src.slice(i + 2, f), ligne }); i = f + 2; continue; }
    }
    if (!apresRegex && '|&;()'.includes(c)) {
      const deux = src.slice(i, i + 2);
      let v;
      if (src.startsWith(';;&', i)) v = ';;&'; else if (deux === '|&') v = '|&'; else if (deux === '||' || deux === '&&' || deux === ';;' || deux === ';&') v = deux; else if (c === '&' && src[i + 1] === '>') v = null; else v = c;
      if (v !== null) { jetons.push({ k: 'op', v, ligne }); i += v.length; continue; }
    }
    // redirections : n> n>> n< n>&m &> &>> << <<- <<<  (« <( » et « >( » sont des substitutions de processus : des mots)
    // « {fd}> fichier » : bash choisit un descripteur libre (10 ou plus) et le met dans la variable `fd`
    const vf = c === '{' ? /^\{([A-Za-z_][A-Za-z_0-9]*(?:\[[^\]{}]*\])?)\}(?=[<>])(?!<\(|>\()/.exec(src.slice(i, i + 80)) : null;
    const r = vf ? /^()(&>>|&>|>>|>&|>\||<>|>|<<<|<<-|<<|<&|<)/.exec(src.slice(i + vf[0].length, i + vf[0].length + 8)) : (c === '<' || c === '>') && src[i + 1] === '(' ? null : /^(\d*)(&>>|&>|>>|>&|>\||<>|>|<<<|<<-|<<|<&|<)/.exec(src.slice(i, i + 8));
    if (r) {
      i += r[0].length + (vf ? vf[0].length : 0);
      const op = r[2] === '>|' ? '>' : r[2];
      const fd = r[1] === '' ? (op[0] === '<' ? 0 : 1) : Number(r[1]);
      while (i < n && (src[i] === ' ' || src[i] === '\t')) i++;
      if (i >= n || '\n|&;()'.includes(src[i]) || ((src[i] === '<' || src[i] === '>') && src[i + 1] !== '(')) echec('syntaxe', i >= n ? '' : (src[i] === '\n' ? 'newline' : src[i]), i >= n);
      const mot = lireMot(src, i, 'cmd');
      i = mot.fin;
      const jeton = { k: 'redir', fd, op, cible: mot.parts, ligne, forcer: r[2] === '>|', varfd: vf ? vf[1] : null };
      if (op === '<<' || op === '<<-') {
        jeton.cible = null;
        heredocs.push({ jeton, delim: mot.parts.map((p) => p.s ?? '').join(''), cite: mot.parts.some((p) => p.q !== 'n'), strip: op === '<<-' });
      }
      jetons.push(jeton); continue;
    }
    const debut = i;
    const m = lireMot(src, i, 'cmd', { condition, regex: apresRegex });
    i = m.fin;
    if (i === debut) { i++; continue; }
    const brut = m.parts.length === 1 && m.parts[0].t === 'lit' && m.parts[0].q === 'n' ? m.parts[0].s : null;
    if (brut === '[[' && debutDeCommande()) condition = true;
    else if (brut === ']]' && condition) condition = false;
    jetons.push({ k: 'mot', parts: m.parts, brut, ligne });
  }
  poserPositions();
  if (heredocs.length > 0) echec('heredoc', heredocs[0].delim, true);
  return jetons;
}

// ----------------------------------------------------------------------------------------------- grammaire
const texteJeton = (t) => (t.k === 'op' ? (t.v === '\n' ? 'newline' : t.v) : t.k === 'mot' ? (t.brut ?? '?') : t.k === 'redir' ? t.op : '((');

function analyserJetons(jetons, src) {
  let p = 0;
  const pk = () => jetons[p];
  const estOp = (t, v) => t !== undefined && t.k === 'op' && t.v === v;
  const estMot = (t, brut) => t !== undefined && t.k === 'mot' && t.brut === brut;
  const inattendu = () => { const t = pk(); return echec('syntaxe', t === undefined ? '' : texteJeton(t), t === undefined); };
  const attendreMot = (brut) => { if (!estMot(pk(), brut)) inattendu(); p++; };
  const sauterLignes = () => { while (estOp(pk(), '\n')) p++; };
  const estFin = (t, fins) => t !== undefined && fins !== null && ((t.k === 'mot' && t.brut !== null && fins.has(t.brut)) || (t.k === 'op' && fins.has(t.v)));

  /** Une suite de commandes séparées par « ; », « & » ou un retour à la ligne, jusqu'à un des mots / signes de `fins`. */
  function liste(fins) {
    const cmds = []; const nl = []; // nl[k] : la commande k commence une nouvelle ligne (sert à « shopt -s failglob », qui abandonne la ligne en cours)
    let debutLigne = true;
    for (;;) {
      while (estOp(pk(), '\n')) { p++; debutLigne = true; }
      const t = pk();
      if (t === undefined || estFin(t, fins)) break;
      if (estOp(t, ';') || estOp(t, '&')) inattendu(); // séparateur sans commande avant lui
      const p0 = p;
      const cmd = etOu();
      const s = pk();
      // « cmd & » : la commande part en tâche de fond (son texte sert à « jobs »)
      cmds.push(estOp(s, '&') ? { t: 'fond', cmd, texte: src.slice(jetons[p0].d, jetons[p - 1].f).trim() } : cmd);
      nl.push(debutLigne); debutLigne = false;
      if (s === undefined || estFin(s, fins)) break;
      if (estOp(s, ';') || estOp(s, '&') || estOp(s, '\n')) { if (estOp(s, '\n')) debutLigne = true; p++; continue; }
      inattendu();
    }
    return { t: 'seq', cmds, nl };
  }
  function listeNonVide(fins) { const l = liste(fins); if (l.cmds.length === 0) inattendu(); return l; }

  function etOu() {
    let g = tube();
    while (pk() !== undefined && pk().k === 'op' && (pk().v === '&&' || pk().v === '||')) {
      const op = pk().v; p++; sauterLignes();
      if (pk() === undefined) echec('syntaxe', '', true);
      const d = tube();
      g = { t: op === '&&' ? 'et' : 'ou', g, d };
    }
    return g;
  }

  function tube() {
    let nie = false; let temps = null;
    if (estMot(pk(), 'time')) { // « time [-p] [--] pipeline » : le temps pris est affiché sur la sortie d'erreur
      p++; temps = { posix: false };
      while (estMot(pk(), '-p')) { temps.posix = true; p++; }
      if (estMot(pk(), '--')) p++;
    }
    while (estMot(pk(), '!')) { nie = !nie; p++; }
    const fin = pk();
    const cmds = [temps !== null && (fin === undefined || (fin.k === 'op' && [';', '&', '\n', ')', '&&', '||'].includes(fin.v)) || fin.k === 'nl') ? { t: 'simple', affectations: [], mots: [], redirs: [], texte: '', ligne: fin?.ligne ?? 1 } : commande()];
    while (estOp(pk(), '|') || estOp(pk(), '|&')) {
      if (estOp(pk(), '|&')) { // « a |& b » : « a 2>&1 | b »
        const dernier = cmds.at(-1);
        if (dernier.redirs) { dernier.redirs.push({ fd: 2, op: '>&', cible: [{ t: 'lit', s: '1', q: 'n' }], corps: null, ligne: pk().ligne, texte: '2>&1' }); if (dernier.t === 'simple') dernier.texte = `${dernier.texte} 2>&1`.trim(); }
      }
      p++; sauterLignes(); if (pk() === undefined) echec('syntaxe', '', true); cmds.push(commande());
    }
    return cmds.length === 1 && !nie && temps === null ? cmds[0] : { t: 'pipe', cmds, nie, temps };
  }

  function redirections() {
    const redirs = [];
    while (pk() !== undefined && pk().k === 'redir') redirs.push(jetonRedir(jetons[p++]));
    return redirs;
  }
  /** Le texte d'une commande comme bash l'écrit dans BASH_COMMAND : mots à une seule espace d'écart, redirections à la fin (« > fichier », « 2>&1 »). `de` : l'indice du premier jeton. */
  function texteCommande(de) {
    let mots = ''; const redirs = [];
    for (let q = de; q < p; q++) {
      const j = jetons[q];
      if (j.k === 'redir') { redirs.push(texteRedir(j)); continue; }
      const brut = src.slice(j.d, j.f).trim();
      mots += mots === '' ? brut : (jetons[q - 1] && jetons[q - 1].k !== 'redir' && jetons[q - 1].f === j.d ? brut : ` ${brut}`);
    }
    return [mots, ...redirs].filter((x) => x !== '').join(' ');
  }
  function texteRedir(j) {
    const m = /^(\d*|\{[A-Za-z_][A-Za-z_0-9]*\})(&>>|&>|>>|>&|>\||<>|>|<<<|<<-|<<|<&|<)\s*([\s\S]*)$/.exec(src.slice(j.d, j.f).trim());
    if (!m) return src.slice(j.d, j.f).trim();
    const [, fd, op, reste] = m;
    if (op === '>&' || op === '<&') return `${fd || (op === '>&' ? '1' : '0')}${op}${reste}`;
    if (op === '<<' || op === '<<-') return `${fd}${op}${reste}\n${j.brutCorps ?? ''}${j.delimBrut ?? reste}\n`;
    return `${fd}${op} ${reste}`;
  }
  const jetonRedir = (t) => ({ fd: t.fd, op: t.op, cible: t.cible, corps: t.corps ?? null, ligne: t.ligne, forcer: t.forcer === true, varfd: t.varfd ?? null, texte: texteRedir(t) });

  /** « coproc [NOM] commande » : NOM n'existe que si une commande composée ({ }, ( ), if, while…) suit ; « coproc nom arg » est une commande simple (nom est la commande). */
  function coproc() {
    const debut = pk().d; p++;
    const s = pk();
    if (s === undefined) echec('syntaxe', '', true);
    if (s.k === 'op' && s.v !== '(') inattendu();
    const compose = (x) => x !== undefined && ((x.k === 'op' && x.v === '(') || x.k === 'arith' || (x.k === 'mot' && ['{', 'if', 'for', 'while', 'until', 'case', 'select', '[['].includes(x.brut)));
    let nom = null;
    if (s.k === 'mot' && s.brut !== null && !compose(s) && compose(jetons[p + 1])) { nom = s.brut; p++; }
    const cmd = commande();
    return { t: 'coproc', nom, cmd, texte: src.slice(debut, jetons[p - 1].f).trim(), redirs: [] };
  }

  function commande() {
    const t = pk();
    if (t === undefined) echec('syntaxe', '', true);
    if (t.k === 'op') {
      if (t.v === '(') {
        p++; const corps = listeNonVide(new Set([')']));
        if (!estOp(pk(), ')')) inattendu();
        p++;
        return { t: 'sous', corps, redirs: redirections() };
      }
      return inattendu();
    }
    if (t.k === 'arith') { p++; return { t: 'arith', expr: t.expr, redirs: redirections(), ligne: t.ligne, texte: `((${t.expr}))` }; }
    if (t.k === 'redir') return simple();
    switch (t.brut) {
      case 'if': return si();
      case 'for': return pour();
      case 'select': return pour('select');
      case 'while': case 'until': return tantque();
      case 'case': return cas();
      case '{': { p++; const corps = listeNonVide(new Set(['}'])); attendreMot('}'); return { t: 'groupe', corps, redirs: redirections() }; }
      case 'function': return fonctionMotCle();
      case 'coproc': return coproc();
      case '[[': return condition();
      case 'then': case 'fi': case 'else': case 'elif': case 'do': case 'done': case 'esac': case '}': case 'in': return inattendu();
      default: break;
    }
    // « nom ( ) corps »
    if (t.brut !== null && /^[A-Za-z_][\w.-]*$/.test(t.brut) && estOp(jetons[p + 1], '(') && estOp(jetons[p + 2], ')')) {
      p += 3; sauterLignes();
      corpsComposeAttendu();
      const corps = commande();
      return { t: 'fonction', nom: t.brut, corps };
    }
    return simple();
  }

  /** Le corps d'une fonction est une commande composée (« { … } », « ( … ) », « if », « for »…) : « f() a » est une erreur de syntaxe. */
  function corpsComposeAttendu() {
    const t = pk();
    if (t === undefined) return;
    const ok = t.k === 'arith' || (t.k === 'op' && t.v === '(') || (t.k === 'mot' && ['if', 'for', 'select', 'while', 'until', 'case', '{', '[[', 'function'].includes(t.brut));
    if (!ok) inattendu();
  }

  function fonctionMotCle() {
    p++;
    const nom = pk();
    if (nom === undefined || nom.k !== 'mot' || nom.brut === null) inattendu();
    p++;
    if (estOp(pk(), '(')) { p++; if (!estOp(pk(), ')')) inattendu(); p++; }
    sauterLignes();
    corpsComposeAttendu();
    return { t: 'fonction', nom: nom.brut, corps: commande() };
  }

  function si() {
    p++;
    const branches = []; let sinon = null;
    let cond = listeNonVide(new Set(['then'])); attendreMot('then');
    let corps = listeNonVide(new Set(['elif', 'else', 'fi']));
    branches.push({ cond, corps });
    for (;;) {
      if (estMot(pk(), 'elif')) { p++; cond = listeNonVide(new Set(['then'])); attendreMot('then'); corps = listeNonVide(new Set(['elif', 'else', 'fi'])); branches.push({ cond, corps }); continue; }
      if (estMot(pk(), 'else')) { p++; sinon = listeNonVide(new Set(['fi'])); }
      break;
    }
    attendreMot('fi');
    return { t: 'si', branches, sinon, redirs: redirections() };
  }

  function pour(genre = 'pour') {
    p++;
    const t = pk();
    if (genre === 'pour' && t !== undefined && t.k === 'arith') {
      p++;
      const [init = '', cond = '', pas = ''] = t.expr.split(';');
      if (estOp(pk(), ';')) p++;
      sauterLignes(); attendreMot('do');
      const corps = listeNonVide(new Set(['done'])); attendreMot('done');
      return { t: 'pourArith', init, cond, pas, corps, redirs: redirections() }; // les textes de BASH_COMMAND sont fabriqués à l'exécution
    }
    if (t === undefined) echec('syntaxe', '', true);
    if (t.k !== 'mot' || t.brut === null || !/^[A-Za-z_]\w*$/.test(t.brut)) inattendu();
    p++;
    let mots = null; const brutMots = [];
    sauterLignes();
    if (estMot(pk(), 'in')) {
      p++; mots = [];
      while (pk() !== undefined && pk().k === 'mot') { brutMots.push(src.slice(pk().d, pk().f).trim()); mots.push(jetons[p++].parts); }
    }
    if (estOp(pk(), ';') || estOp(pk(), '\n')) { while (estOp(pk(), ';') || estOp(pk(), '\n')) p++; } else if (pk() !== undefined && !estMot(pk(), 'do')) inattendu();
    attendreMot('do');
    const corps = listeNonVide(new Set(['done'])); attendreMot('done');
    return { t: genre, nom: t.brut, mots, corps, redirs: redirections(), texte: `${genre === 'select' ? 'select' : 'for'} ${t.brut}${mots === null ? ' in "$@"' : ` in ${brutMots.join(' ')}`}`.replace(/ $/, '') };
  }

  function tantque() {
    const jusqua = pk().brut === 'until'; p++;
    const cond = listeNonVide(new Set(['do'])); attendreMot('do');
    const corps = listeNonVide(new Set(['done'])); attendreMot('done');
    return { t: 'tantque', jusqua, cond, corps, redirs: redirections() };
  }

  function cas() {
    p++;
    const m = pk();
    if (m === undefined) echec('syntaxe', '', true);
    if (m.k !== 'mot') inattendu();
    p++; sauterLignes(); attendreMot('in'); sauterLignes();
    const branches = [];
    while (!estMot(pk(), 'esac')) {
      if (pk() === undefined) echec('syntaxe', '', true);
      if (estOp(pk(), '(')) p++;
      const motifs = []; const motifsBruts = [];
      for (;;) {
        const t = pk();
        if (t === undefined) echec('syntaxe', '', true);
        if (t.k !== 'mot') inattendu();
        motifs.push(t.parts); motifsBruts.push(src.slice(t.d, t.f).trim()); p++;
        if (estOp(pk(), '|')) { p++; continue; }
        break;
      }
      if (!estOp(pk(), ')')) inattendu();
      p++;
      const corps = liste(new Set([';;', ';&', ';;&', 'esac']));
      const fin = [';;', ';&', ';;&'].find((o) => estOp(pk(), o)) ?? ';;';
      branches.push({ motifs, motifsBruts, corps, fin });
      if (estOp(pk(), fin) && pk()) { p++; sauterLignes(); } else if (!estMot(pk(), 'esac')) { if (pk() === undefined) echec('syntaxe', '', true); inattendu(); }
    }
    p++;
    return { t: 'cas', mot: m.parts, branches, redirs: redirections(), texte: `case ${src.slice(m.d, m.f).trim()} in ` };
  }

  /** Les mots d'un « [[ … ]] » comme bash les réécrit : un mot seul devient « -n mot » (« [[ a ]] » → « [[ -n a ]] »). */
  function textesCondition(mots, items) {
    const BINAIRES = new Set(['==', '!=', '=', '=~', '<', '>', '-eq', '-ne', '-lt', '-gt', '-le', '-ge', '-nt', '-ot', '-ef']);
    const sortie = []; let k = 0;
    const op = (v) => k < mots.length && items[k].op === v;
    const ou = () => { et(); while (op('||')) { sortie.push(mots[k++]); et(); } };
    const et = () => { non(); while (op('&&')) { sortie.push(mots[k++]); non(); } };
    const non = () => { if (op('!')) { sortie.push(mots[k++]); non(); } else primaire(); };
    const primaire = () => {
      if (k >= mots.length) return;
      if (op('(')) { sortie.push(mots[k++]); ou(); if (op(')')) sortie.push(mots[k++]); return; }
      if (/^-[a-zA-Z]$/.test(mots[k]) && k + 1 < mots.length && items[k].op === null && items[k + 1].op === null && !BINAIRES.has(mots[k + 1])) { sortie.push(mots[k++], mots[k++]); return; }
      if (k + 2 < mots.length && BINAIRES.has(mots[k + 1]) && items[k + 1].op === null) { sortie.push(mots[k++], mots[k++], mots[k++]); return; }
      sortie.push('-n', mots[k++]);
    };
    ou();
    while (k < mots.length) sortie.push(mots[k++]);
    return sortie;
  }

  function condition() {
    const ligne = pk().ligne; const p0 = p; p++;
    const items = [];
    for (;;) {
      const t = pk();
      if (t === undefined) echec('syntaxe', '', true);
      if (estMot(t, ']]')) { p++; break; }
      if (t.k === 'op' && t.v === '\n') inattendu();
      if (t.k !== 'mot') inattendu();
      items.push({ parts: t.parts, op: t.brut !== null && ['&&', '||', '(', ')', '!'].includes(t.brut) ? t.brut : null });
      p++;
    }
    const texte = `[[ ${textesCondition(jetons.slice(p0 + 1, p - 1).map((j) => src.slice(j.d, j.f).trim()), items).join(' ')} ]]`;
    return { t: 'cond', items, redirs: redirections(), ligne, texte };
  }

  function simple() {
    const affectations = []; const mots = []; const redirs = [];
    const ligne = pk().ligne; const p0 = p;
    for (;;) {
      const t = pk();
      if (t === undefined) break;
      if (t.k === 'redir') { redirs.push(jetonRedir(t)); p++; continue; }
      if (t.k !== 'mot') break;
      if (mots.length === 0) {
        const a = affectation(t);
        if (a) { affectations.push(a); p += 1 + (a.consomme ?? 0); continue; }
      } else if (DECLARANTS.has(mots[0].length === 1 && mots[0][0].t === 'lit' ? mots[0][0].s : '') && t.parts.length === 1 && t.parts[0].t === 'lit' && t.parts[0].q === 'n' && /^[A-Za-z_]\w*\+?=$/.test(t.parts[0].s) && estOp(jetons[p + 1], '(')) {
        // « declare -A m=([a]=1 [b]=2) » : le littéral reste attaché à la commande
        const l = litteralTableau(p + 1);
        mots.push([{ t: 'tabl', nom: t.parts[0].s.replace(/\+?=$/, ''), ajout: t.parts[0].s.endsWith('+='), elems: l.elems }]); p += 1 + l.consomme; continue;
      }
      mots.push(t.parts); p++;
    }
    if (affectations.length === 0 && mots.length === 0 && redirs.length === 0) inattendu();
    return { t: 'simple', affectations, mots, redirs, ligne, texte: texteCommande(p0) };
  }

  /** Coupe un mot « <clé>]=<valeur> » : `depart` = position (dans parts[0].s) de la clé. Retourne { cle: parts, valeur: parts, ajout } ou null. */
  function couperCle(parts, depart) {
    for (let k = 0; k < parts.length; k++) {
      const x = parts[k];
      if (x.t !== 'lit' || x.q !== 'n') continue;
      const m = /\]\+?=/.exec(k === 0 ? x.s.slice(depart) : x.s);
      if (!m) continue;
      const pos = m.index + (k === 0 ? depart : 0);
      let cle;
      if (k === 0) cle = [{ t: 'lit', s: x.s.slice(depart, pos), q: 'n' }];
      else { cle = parts.slice(0, k).map((y, i) => (i === 0 && y.t === 'lit' ? { ...y, s: y.s.slice(depart) } : y)); cle.push({ t: 'lit', s: x.s.slice(0, pos), q: 'n' }); }
      const apres = x.s.slice(pos + m[0].length);
      const valeur = [...(apres === '' ? [] : [{ t: 'lit', s: apres, q: 'n' }]), ...parts.slice(k + 1)];
      return { cle: cle.filter((y) => !(y.t === 'lit' && y.s === '')), valeur, ajout: m[0].startsWith(']+') };
    }
    return null;
  }

  /** Les éléments d'un « ( … ) » après une affectation : jetons[p + 1] est la « ( ». Retourne { elems, consomme } (jetons lus après le mot). */
  function litteralTableau(debut) {
    const elems = []; let k = debut + 1;
    for (;;) {
      const t = jetons[k];
      if (t === undefined) echec('syntaxe', '', true);
      if (estOp(t, ')')) { k++; break; }
      if (t.k === 'op' && t.v === '\n') { k++; continue; }
      if (t.k !== 'mot') echec('tableau', texteJeton(t));
      const parts = t.parts; const p0 = parts[0];
      let cle = null; let valeur = parts; let ajout = false;
      if (p0 && p0.t === 'lit' && p0.q === 'n' && p0.s.startsWith('[')) {
        const c = couperCle(parts, 1);
        if (c) { cle = c.cle; valeur = c.valeur; ajout = c.ajout; }
      }
      elems.push({ cle, valeur, ajout });
      k++;
    }
    return { elems, consomme: k - debut };
  }

  function affectation(t) {
    const premier = t.parts[0];
    if (!premier || premier.t !== 'lit' || premier.q !== 'n') return null;
    const m = /^([A-Za-z_]\w*)(\+?)=/.exec(premier.s);
    if (m) {
      const reste = premier.s.slice(m[0].length);
      const valeur = [...(reste === '' ? [] : [{ t: 'lit', s: reste, q: 'n' }]), ...t.parts.slice(1)];
      if (valeur.length === 0 && estOp(jetons[p + 1], '(')) { // « a=(1 2) » : tableau
        const l = litteralTableau(p + 1);
        return { nom: m[1], ajout: m[2] === '+', valeur: [], tableau: l.elems, consomme: l.consomme };
      }
      return { nom: m[1], ajout: m[2] === '+', valeur };
    }
    const e = /^([A-Za-z_]\w*)\[/.exec(premier.s); // « a[i]=valeur »
    if (e) {
      const c = couperCle(t.parts, e[0].length);
      if (c && c.cle.length > 0) return { nom: e[1], ajout: c.ajout, valeur: c.valeur, idx: c.cle };
    }
    return null;
  }

  const ast = liste(null);
  if (p < jetons.length) inattendu();
  return ast;
}

function analyserInterne(src) {
  return analyserJetons(lexer(src), src);
}

/** @returns {{ ast } | { erreur: { type, pres, incomplet } }} */
export function analyserScript(src) {
  try { return { ast: analyserInterne(src) }; } catch (e) {
    if (e instanceof ErreurAnalyse) return { erreur: { type: e.type, pres: e.pres, incomplet: e.incomplet } };
    throw e;
  }
}

/** Vrai si le texte tapé est inachevé (guillemet ouvert, « if » sans « fi », « | » final…) : le terminal attend la suite. */
export function estIncomplet(src) {
  const r = analyserScript(src);
  return r.erreur?.incomplet === true;
}
