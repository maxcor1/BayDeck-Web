// `cmp` : les octets non ASCII, que le shell simulé ne peut pas fabriquer avec printf (relevés avec le vrai cmp 3.12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparerCmp, analyserOptionsCmp, tailleCmp } from '../js/shell-cmp.js';

const octets = (...x) => Uint8Array.from(x);
const base = { p: false, l: false, s: false, limite: null, saut1: 0, saut2: 0 };

test('cmp : octets ≥ 128 avec -b et -lb (M-^@, M-^?)', () => {
  const a = octets(0x61, 0x80, 0x63, 0x0a); const b = octets(0x61, 0xff, 0x63, 0x0a);
  assert.equal(comparerCmp(a, b, { ...base, l: true, p: true }, 'a', 'b').sortie, '2 200 M-^@ 377 M-^?\n');
  assert.equal(comparerCmp(a, b, { ...base, p: true }, 'a', 'b').sortie, 'a b differ: byte 2, line 1 is 200 M-^@ 377 M-^?\n');
});

test('cmp : tailles de GNU (suffixes, hexadécimal, octal) et options', () => {
  assert.equal(tailleCmp('1k'), 1024); assert.equal(tailleCmp('1kB'), 1000); assert.equal(tailleCmp('2M'), 2 * 1024 * 1024);
  assert.equal(tailleCmp('0x10'), 16); assert.equal(tailleCmp('010'), 8); assert.equal(tailleCmp('x'), null);
  const o = analyserOptionsCmp(['-i', '1:2', '-n', '5', 'a', 'b']);
  assert.deepEqual([o.saut1, o.saut2, o.limite, o.f1, o.f2], [1, 2, 5, 'a', 'b']);
  assert.match(analyserOptionsCmp(['-l', '-s', 'a', 'b']).erreur, /incompatible/);
});
