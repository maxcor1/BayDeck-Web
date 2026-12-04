import test from 'node:test';
import assert from 'node:assert/strict';
import { analyserScript, analyserMotBrut, estIncomplet } from '../js/shell-analyse.js';

const A = (s) => { const r = analyserScript(s); assert.equal(r.erreur, undefined, `${s} : ${JSON.stringify(r.erreur)}`); return r.ast; };
const E = (s) => { const r = analyserScript(s); assert.ok(r.erreur, `${s} devrait échouer`); return r.erreur; };
/** Un mot résumé en texte : lit → texte ; var → $nom ; sub → $(…) ; ar → $((…)). */
const txt = (parts) => parts.map((p) => (p.t === 'lit' ? p.s : p.t === 'var' ? `$${p.nom}` : p.t === 'sub' ? '$()' : `$((${p.expr}))`)).join('');
const mots = (s) => A(s).cmds[0].mots.map(txt);

test('mots : espaces, guillemets, échappements, commentaires, mot vide', () => {
  assert.deepEqual(mots('echo a  b\tc'), ['echo', 'a', 'b', 'c']);
  assert.deepEqual(mots('echo "a  b" \'c d\' e\\ f'), ['echo', 'a  b', 'c d', 'e f']);
  assert.deepEqual(mots('echo ab"cd"\'ef\''), ['echo', 'abcdef']);
  assert.deepEqual(mots('echo a # un commentaire'), ['echo', 'a']);
  assert.deepEqual(mots('echo a#b'), ['echo', 'a#b']);
  assert.deepEqual(mots('echo ""'), ['echo', '']);
  assert.equal(A('echo ""').cmds[0].mots[1].length, 1, 'un mot vide entre guillemets existe');
  assert.deepEqual(mots('echo "a\\"b" \'\\n\''), ['echo', 'a"b', '\\n']);
  assert.deepEqual(A('').cmds, []);
  assert.deepEqual(A('   \n  \n').cmds, []);
  assert.deepEqual(mots('echo a\\\nb'), ['echo', 'ab'], 'barre oblique en fin de ligne : continuation');
});

test('variables : $x, ${x}, ${x:-d}, ${#x}, ${x#p}, ${x/a/b}, $1, $@, $?, $(( )), $( )', () => {
  const v = (s) => A(`echo ${s}`).cmds[0].mots[1][0];
  assert.deepEqual(v('$USER'), { t: 'var', nom: 'USER', q: 'n', mod: null });
  assert.deepEqual(v('${USER}'), { t: 'var', nom: 'USER', q: 'n', mod: null });
  assert.deepEqual(v('${x:-def}').mod, { op: 'defaut', deuxPoints: true, arg: 'def' });
  assert.deepEqual(v('${x-def}').mod, { op: 'defaut', deuxPoints: false, arg: 'def' });
  assert.deepEqual(v('${x:=d}').mod.op, 'affecte');
  assert.deepEqual(v('${x:+alt}').mod.op, 'alt');
  assert.deepEqual(v('${x:?msg}').mod.op, 'erreur');
  assert.deepEqual(v('${#x}').mod, { op: 'longueur' });
  assert.deepEqual(v('${x#*/}').mod, { op: 'prefixe', long: false, arg: '*/' });
  assert.deepEqual(v('${x##*/}').mod, { op: 'prefixe', long: true, arg: '*/' });
  assert.deepEqual(v('${x%.txt}').mod, { op: 'suffixe', long: false, arg: '.txt' });
  assert.deepEqual(v('${x%%.*}').mod, { op: 'suffixe', long: true, arg: '.*' });
  assert.deepEqual(v('${x/a/b}').mod, { op: 'remplace', tout: false, ancre: '', motif: 'a', rempl: 'b' });
  assert.deepEqual(v('${x//a/b}').mod, { op: 'remplace', tout: true, ancre: '', motif: 'a', rempl: 'b' });
  assert.deepEqual(v('${x//a}').mod, { op: 'remplace', tout: true, ancre: '', motif: 'a', rempl: '' });
  assert.deepEqual(v('${x:2:3}').mod, { op: 'sous', off: '2', len: '3' });
  assert.deepEqual(v('${x: -2}').mod, { op: 'sous', off: ' -2', len: null });
  assert.deepEqual(v('${x^^}').mod, { op: 'casse', haut: true, tout: true, arg: '' });
  assert.deepEqual(v('${x,}').mod, { op: 'casse', haut: false, tout: false, arg: '' });
  assert.deepEqual(v('${!x}').mod, { op: 'indirect' });
  assert.equal(v('$1').nom, '1'); assert.equal(v('$@').nom, '@'); assert.equal(v('$?').nom, '?'); assert.equal(v('$#').nom, '#'); assert.equal(v('${#}').nom, '#');
  assert.equal(v('$((1+2))').t, 'ar'); assert.equal(v('$((1+2))').expr, '1+2');
  assert.equal(v('$((a*(b+1)))').expr, 'a*(b+1)');
  assert.equal(v('$(echo hi)').t, 'sub');
  assert.equal(v('`echo hi`').t, 'sub');
  assert.equal(v('$(echo "a)" ; echo \')\')').t, 'sub', 'parenthèses dans des guillemets');
  assert.equal(v('$(echo $(echo x))').ast.cmds[0].mots[1][0].t, 'sub', 'imbriqué');
  assert.deepEqual(mots('echo $ et $$'), ['echo', '$', 'et', '$$']);
  assert.deepEqual(A('echo "a $x b"').cmds[0].mots[1].map((p) => p.q), ['d', 'd', 'd'], 'entre guillemets : q = d');
  assert.equal(A("echo '$x'").cmds[0].mots[1][0].t, 'lit', 'entre apostrophes : littéral');
  assert.equal(A('echo \\$x').cmds[0].mots[1][0].t, 'lit');
  assert.deepEqual(analyserMotBrut('a $x', true).map((p) => p.q), ['d', 'd']);
  assert.equal(E('echo ${x@X}').type, 'subst');
  assert.equal(E('echo ${a[}').type, 'subst', 'indice jamais fermé');
  assert.equal(E('a=(1 | 2)').type, 'tableau', 'un tube dans un littéral de tableau');
  assert.equal(E('a=(1 2').incomplet, true, 'littéral de tableau jamais fermé : on attend la suite');
});

test('opérateurs : ; && || | ! &, redirections, affectations', () => {
  const a = A('cat f | grep x > out.txt; ls && pwd || echo non');
  assert.equal(a.cmds.length, 2);
  assert.equal(a.cmds[0].t, 'pipe'); assert.equal(a.cmds[0].cmds.length, 2);
  assert.deepEqual(a.cmds[0].cmds[1].redirs.map((r) => [r.fd, r.op]), [[1, '>']]);
  assert.equal(a.cmds[1].t, 'ou'); assert.equal(a.cmds[1].g.t, 'et');
  const b = A('cmd 2> err.txt >> out.txt < in.txt 2>&1 &> tout');
  assert.deepEqual(b.cmds[0].redirs.map((r) => [r.fd, r.op]), [[2, '>'], [1, '>>'], [0, '<'], [2, '>&'], [1, '&>']]);
  assert.deepEqual(A('echo a>b').cmds[0].redirs.map((r) => r.op), ['>']);
  assert.equal(A('echo 2').cmds[0].mots.length, 2);
  assert.equal(A('! false').cmds[0].nie, true);
  assert.ok(!A('! ! false').cmds[0].nie, 'deux « ! » s’annulent');
  const c = A('X=1 Y="a b" cmd arg');
  assert.deepEqual(c.cmds[0].affectations.map((x) => [x.nom, txt(x.valeur), x.ajout]), [['X', '1', false], ['Y', 'a b', false]]);
  assert.equal(c.cmds[0].mots.length, 2);
  assert.deepEqual(A('X=1').cmds[0].mots, []);
  assert.equal(A('X+=2').cmds[0].affectations[0].ajout, true);
  assert.equal(A('echo X=1').cmds[0].affectations.length, 0, 'une affectation après le nom de la commande est un argument');
  assert.equal(A('a; b\nc\n\n d &').cmds.length, 4);
  assert.deepEqual(A('echo a &').cmds.length, 1, '« & » final accepté (exécuté sans tâche de fond)');
  assert.equal(A('> f').cmds[0].redirs.length, 1);
});

test('here-documents et here-strings', () => {
  const a = A('cat <<EOF\nbonjour $x\nsuite\nEOF\necho fin');
  assert.equal(a.cmds.length, 2);
  const r = a.cmds[0].redirs[0];
  assert.equal(r.op, '<<');
  assert.equal(txt(r.corps), 'bonjour $x\nsuite\n');
  assert.equal(r.corps[1].t, 'var');
  const b = A("cat <<'EOF'\nbonjour $x\nEOF\n");
  assert.deepEqual(b.cmds[0].redirs[0].corps, [{ t: 'lit', s: 'bonjour $x\n', q: 's' }], 'délimiteur cité : pas de développement');
  const c = A('cat <<-EOF\n\tun\n\t\tdeux\n\tEOF\n');
  assert.equal(txt(c.cmds[0].redirs[0].corps), 'un\ndeux\n', '<<- retire les tabulations de tête');
  assert.equal(A('cat <<<"abc"').cmds[0].redirs[0].op, '<<<');
  assert.equal(A('a <<X; b\nligne\nX\n').cmds.length, 2);
  assert.ok(estIncomplet('cat <<EOF\nligne'));
  assert.ok(estIncomplet('cat <<EOF'));
});

test('if, for, while, until, case, fonctions, groupes, sous-shell, ((, [[', () => {
  const si = A('if a; then b; elif c; then d; else e; fi').cmds[0];
  assert.equal(si.t, 'si'); assert.equal(si.branches.length, 2); assert.ok(si.sinon);
  assert.equal(A('if a\nthen\n b\nfi').cmds[0].branches.length, 1);
  const p = A('for x in 1 2 3; do echo $x; done').cmds[0];
  assert.equal(p.t, 'pour'); assert.equal(p.nom, 'x'); assert.equal(p.mots.length, 3);
  assert.equal(A('for x; do a; done').cmds[0].mots, null, 'sans « in » : les paramètres');
  assert.equal(A('for x in a b\ndo\n c\ndone').cmds[0].mots.length, 2);
  const pa = A('for ((i=0; i<3; i++)); do echo $i; done').cmds[0];
  assert.equal(pa.t, 'pourArith'); assert.equal(pa.cond.trim(), 'i<3');
  const w = A('while read l; do echo $l; done < f').cmds[0];
  assert.equal(w.t, 'tantque'); assert.equal(w.jusqua, false); assert.equal(w.redirs.length, 1);
  assert.equal(A('until a; do b; done').cmds[0].jusqua, true);
  const c = A('case $x in a|b) echo ab;; c*) echo c;; *) echo autre ;; esac').cmds[0];
  assert.equal(c.t, 'cas'); assert.equal(c.branches.length, 3); assert.equal(c.branches[0].motifs.length, 2);
  assert.equal(A('case x in\n  (a) one ;;\n  b) two\nesac').cmds[0].branches.length, 2, 'parenthèse ouvrante facultative, dernier « ;; » facultatif');
  const f = A('f() { echo hi; }\nfunction g { echo ho; }\nh () ( echo sub )').cmds;
  assert.deepEqual(f.map((x) => [x.t, x.nom]), [['fonction', 'f'], ['fonction', 'g'], ['fonction', 'h']]);
  assert.equal(A('{ a; b; } > f').cmds[0].t, 'groupe');
  assert.equal(A('{ a; b; } > f').cmds[0].redirs.length, 1);
  assert.equal(A('(a; b)').cmds[0].t, 'sous');
  assert.equal(A('(( x = 1 + 2 ))').cmds[0].t, 'arith');
  assert.equal(A('((i++))').cmds[0].expr, 'i++');
  const k = A('[[ $a == b* && -f x || ! -d y ]]').cmds[0];
  assert.equal(k.t, 'cond'); assert.deepEqual(k.items.map((i) => i.op), [null, null, null, '&&', null, null, '||', '!', null, null]);
  assert.equal(A('[[ -f a ]] && echo ok').cmds[0].t, 'et');
  assert.equal(A('x=$(case a in a) echo 1;; esac)').cmds[0].affectations.length, 1, ') d’un case dans $( )');
  assert.equal(A('echo if then fi').cmds[0].mots.length, 4, 'mots réservés ordinaires en argument');
});

test('erreurs de syntaxe et entrées incomplètes (le terminal attend la suite)', () => {
  for (const l of ['| a', '&& a', 'a ; ; b', 'a ; ;; b', '; a', 'a && ; b', 'fi', 'done', ')', 'a )', 'then', 'esac']) assert.equal(E(l).type, 'syntaxe', l);
  for (const l of ['if a; then b', 'for x in a; do', 'while true; do', 'case x in', 'f() {', '(a', '{ a', 'a |', 'a &&', 'a ||', 'echo "a', "echo 'a", 'echo `a', 'echo $(a', 'echo ${a', 'echo a \\', 'if a; then b; else', '[[ a == b', 'echo $((1+']) {
    const e = E(l); assert.equal(e.incomplet, true, `${l} : ${JSON.stringify(e)}`);
    assert.equal(estIncomplet(l), true);
  }
  assert.equal(E('echo "a').type, 'guillemet');
  assert.equal(E('if; then a; fi').type, 'syntaxe');
  assert.equal(E('for 1x in a; do b; done').type, 'syntaxe');
  assert.equal(E('a > ').incomplet, true);
  assert.equal(E('a > ;').type, 'syntaxe');
  assert.equal(E('a > > b').type, 'syntaxe');
  assert.equal(E('case x in a) b;; fi').type, 'syntaxe');
  assert.equal(estIncomplet('echo ok'), false);
  assert.equal(estIncomplet('if a; then b; fi'), false);
  assert.equal(E('echo a & & b').type, 'syntaxe');
});
