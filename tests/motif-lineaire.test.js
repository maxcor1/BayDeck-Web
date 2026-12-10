import test from 'node:test';
import assert from 'node:assert/strict';
import { motifLineaire } from '../js/motif-lineaire.js';
import { globVersRegex } from '../js/shell-interprete.js';
import { jokerVersRegex } from '../js/shell.js';
import { motifFindVersRegex } from '../js/shell-find.js';

test('globVersRegex : même résultat que bash sur les cas usuels', () => {
  const ok = (m, t) => assert.equal(globVersRegex(m).test(t), true, `${m} ~ ${t}`);
  const non = (m, t) => assert.equal(globVersRegex(m).test(t), false, `${m} !~ ${t}`);
  ok('*', ''); ok('*', 'abc'); ok('a*', 'a'); ok('a*c', 'abc'); ok('a*c', 'ac'); non('a*c', 'ab'); ok('*.txt', 'x.y.txt'); non('*.txt', 'x.txt.bak');
  ok('a?c', 'abc'); non('a?c', 'ac'); ok('[abc]x', 'bx'); non('[abc]x', 'dx'); ok('[!abc]x', 'dx'); ok('[a-c]*', 'bzz'); ok('[[:digit:]]*', '9a');
  ok('a\\*b', 'a*b'); non('a\\*b', 'axb'); ok('**a**', 'xax'); ok('a*b*c', 'a1b2c'); non('a*b*c', 'a1c2b'); ok('*a*b*', 'xxaxxbxx');
  ok('a\nb', 'a\nb'); ok('a*b', 'a\n\nb'); ok('[', '['); ok('a[b', 'a[b');
  assert.equal(globVersRegex('ABC', false, true).test('abc'), true);
  assert.equal(globVersRegex('ABC').test('abc'), false);
});

test('jokerVersRegex : « * » et « ? » ne franchissent pas « / » ; find : « * » le franchit', () => {
  assert.equal(jokerVersRegex('a*').test('a/b'), false);
  assert.equal(jokerVersRegex('a?b').test('a/b'), false);
  assert.equal(jokerVersRegex('a*').test('abc'), true);
  assert.equal(jokerVersRegex('[a-c]*.js').test('b.js'), true);
  assert.equal(jokerVersRegex('*', false, [false]).test('*'), true, 'une étoile entre guillemets est littérale');
  assert.equal(jokerVersRegex('*', false, [false]).test('x'), false);
  assert.equal(jokerVersRegex('[z-a]').test('[z-a]'), true, 'classe invalide : le motif est pris à la lettre');
  assert.equal(motifFindVersRegex('*/b').test('a/x/b'), true);
  assert.equal(motifFindVersRegex('*.JS', true).test('x.js'), true);
  assert.equal(motifFindVersRegex('a\\*').test('a*'), true);
});

test('motifLineaire : beaucoup d’étoiles sur un texte long restent instantanés (audit du 10 décembre 2026, point I)', () => {
  const t0 = performance.now();
  const texte = 'a'.repeat(5000);
  assert.equal(globVersRegex('*a*a*a*a*a*a*a*a*a*a*b').test(texte), false);
  assert.equal(globVersRegex('a*a*a*a*a*a*a*a*a*a*a').test(texte), true);
  assert.equal(jokerVersRegex('a*a*a*a*a*a*a*a*a*b').test(texte), false);
  assert.equal(motifFindVersRegex('a*a*a*a*a*a*a*a*a*b').test(texte), false);
  assert.ok(performance.now() - t0 < 1000, `${Math.round(performance.now() - t0)} ms`);
  assert.equal(motifLineaire([{ etoile: true }]).test('x'), true);
});
