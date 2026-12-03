import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluerArith, ErreurArith } from '../js/shell-arith.js';
import { evaluerTest, evaluerCondition, ErreurTest } from '../js/shell-test.js';

const vars = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return { get: (n) => m.get(n), set: (n, v) => m.set(n, String(v)), m };
};
const ev = (t, init) => { const h = vars(init); return evaluerArith(t, h); };

test('arithmétique : opérateurs, priorités, divisions entières, puissance', () => {
  assert.equal(ev('1 + 2 * 3'), 7);
  assert.equal(ev('(1 + 2) * 3'), 9);
  assert.equal(ev('7 / 2'), 3);
  assert.equal(ev('-7 / 2'), -3, 'division entière tronquée vers zéro');
  assert.equal(ev('7 % 3'), 1);
  assert.equal(ev('2 ** 10'), 1024);
  assert.equal(ev('2 ** 3 ** 2'), 512, 'puissance associative à droite');
  assert.equal(ev('2 * 3 ** 2'), 18);
  assert.equal(ev('-2 ** 2'), 4);
  assert.equal(ev('1 << 4'), 16);
  assert.equal(ev('255 >> 4'), 15);
  assert.equal(ev('6 & 3'), 2); assert.equal(ev('6 | 3'), 7); assert.equal(ev('6 ^ 3'), 5); assert.equal(ev('~0'), -1);
  assert.equal(ev('3 < 5'), 1); assert.equal(ev('3 >= 5'), 0); assert.equal(ev('3 == 3'), 1); assert.equal(ev('3 != 3'), 0);
  assert.equal(ev('1 && 0'), 0); assert.equal(ev('0 || 5'), 1); assert.equal(ev('!0'), 1); assert.equal(ev('!7'), 0);
  assert.equal(ev('1 ? 10 : 20'), 10); assert.equal(ev('0 ? 10 : 20'), 20);
  assert.equal(ev('0x1f'), 31); assert.equal(ev('010'), 8); assert.equal(ev('2#101'), 5);
  assert.equal(ev(''), 0);
  assert.equal(ev('1, 2, 3'), 3);
});

test('arithmétique : variables, affectations, ++ --, récursion, erreurs', () => {
  assert.equal(ev('a + b', { a: 2, b: 5 }), 7);
  assert.equal(ev('$a * 2', { a: 4 }), 8, '« $a » aussi');
  assert.equal(ev('x', {}), 0, 'variable inconnue : 0');
  assert.equal(ev('x', { x: 'y', y: 6 }), 6, 'le contenu est lui-même évalué');
  const h = vars({ n: 5 });
  assert.equal(evaluerArith('n += 3', h), 8); assert.equal(h.m.get('n'), '8');
  assert.equal(evaluerArith('n++', h), 8); assert.equal(h.m.get('n'), '9');
  assert.equal(evaluerArith('++n', h), 10);
  assert.equal(evaluerArith('n--', h), 10); assert.equal(h.m.get('n'), '9');
  assert.equal(evaluerArith('a = b = 4', h), 4); assert.equal(h.m.get('a'), '4'); assert.equal(h.m.get('b'), '4');
  assert.equal(evaluerArith('c = 3 > 2 ? 7 : 8', h), 7);
  assert.throws(() => ev('1 / 0'), (e) => e instanceof ErreurArith && e.code === 'division');
  assert.throws(() => ev('1 +'), ErreurArith);
  assert.throws(() => ev('(1 + 2'), ErreurArith);
  assert.throws(() => ev('1 $ 2'), ErreurArith);
  assert.throws(() => ev('09'), (e) => e.code === 'nombre');
  assert.throws(() => ev('5 = 3'), (e) => e.code === 'affectation');
  assert.throws(() => ev('a', { a: 'a' }), (e) => e.code === 'recursion');
});

const disque = { a: 'fichier', d: 'dossier', vide: 'fichier' };
const taille = { a: 3, vide: 0 };
const h = { type: (c) => disque[c] ?? null, taille: (c) => taille[c] ?? 0, glob: (t, m) => new RegExp(`^${m.replace(/\*/g, '.*')}$`).test(t), regex: (t, m) => new RegExp(m).test(t) };
const T = (...a) => evaluerTest(a, h);

test('test / [ ] : fichiers, chaînes, nombres, négation, -a -o, parenthèses', () => {
  assert.equal(T('-f', 'a'), true); assert.equal(T('-f', 'd'), false); assert.equal(T('-d', 'd'), true); assert.equal(T('-e', 'rien'), false);
  assert.equal(T('-s', 'a'), true); assert.equal(T('-s', 'vide'), false);
  assert.equal(T('-z', ''), true); assert.equal(T('-n', 'x'), true); assert.equal(T('-n', ''), false);
  assert.equal(T('abc'), true); assert.equal(T(''), false);
  assert.equal(T('a', '=', 'a'), true); assert.equal(T('a', '!=', 'b'), true); assert.equal(T('a', '==', 'b'), false);
  assert.equal(T('10', '-gt', '9'), true); assert.equal(T('10', '-lt', '9'), false); assert.equal(T('3', '-eq', '3'), true); assert.equal(T('3', '-ge', '4'), false);
  assert.equal(T('!', '-f', 'a'), false); assert.equal(T('!', '-f', 'rien'), true);
  assert.equal(T('-f', 'a', '-a', '-d', 'd'), true); assert.equal(T('-f', 'rien', '-o', '-d', 'd'), true);
  assert.equal(T('(', '-f', 'a', ')', '-a', '1', '-eq', '1'), true);
  assert.equal(T('-n'), true, 'un seul mot : vrai s’il n’est pas vide');
  assert.equal(T('a', '<', 'b'), true);
  assert.throws(() => T('x', '-eq', '3'), (e) => e instanceof ErreurTest && e.code === 'entier');
  assert.throws(() => T(), ErreurTest);
  assert.throws(() => T('a', 'b', 'c'), ErreurTest);
});

const I = (...mots) => mots.map((m) => (typeof m === 'string' ? { t: m, c: false } : { t: m[0], c: true }));
test('[[ ]] : motifs, expressions régulières, && || ! ( )', () => {
  assert.equal(evaluerCondition(I('abc', '==', 'a*'), h), true, 'motif non cité');
  assert.equal(evaluerCondition(I('abc', '==', ['a*']), h), false, 'motif cité : littéral');
  assert.equal(evaluerCondition(I('abc', '!=', 'z*'), h), true);
  assert.equal(evaluerCondition(I('abc123', '=~', '^[a-z]+[0-9]+$'), h), true);
  assert.equal(evaluerCondition(I('-f', 'a', '&&', '-d', 'd'), h), true);
  assert.equal(evaluerCondition(I('-f', 'rien', '||', '-d', 'd'), h), true);
  assert.equal(evaluerCondition(I('!', '-f', 'rien'), h), true);
  assert.equal(evaluerCondition(I('(', '1', '-eq', '2', '||', '3', '-eq', '3', ')', '&&', '-n', 'x'), h), true);
  assert.equal(evaluerCondition(I('x'), h), true);
  assert.equal(evaluerCondition(I(['']), h), false);
  assert.equal(evaluerCondition(I('a', '<', 'b'), h), true);
  assert.throws(() => evaluerCondition(I('-f', 'a', '&&'), h), ErreurTest);
});
