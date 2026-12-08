// Fonctions de js/shell-outils-gnu.js, à la place où les tubes de texte du simulateur ne suffisent pas (octets bruts, très grands nombres).
// Valeurs de référence relevées avec les vrais outils : cksum, sum, base32, factor, expand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crcPosix, sommeSum, encoderBase32, decoderBase32, ligneFactor, lireTabulations, developperTabs, reduireTabs, lireOptions } from '../js/shell-outils-gnu.js';

const octets = (s) => new TextEncoder().encode(s);

test('cksum : CRC de POSIX', () => {
  assert.equal(crcPosix(octets('hello\n')), 3015617425);
  assert.equal(crcPosix(new Uint8Array()), 4294967295);
  assert.equal(crcPosix(octets('abc')), 1219131554);
});

test('sum : BSD et System V', () => {
  assert.deepEqual(sommeSum(octets('hello\n'), false), { somme: 36979, blocs: 1 });
  assert.deepEqual(sommeSum(octets('hello\n'), true), { somme: 542, blocs: 1 });
});

test('base32 : aller-retour sur des octets quelconques', () => {
  const tout = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let n = 0; n <= 20; n++) assert.deepEqual(decoderBase32(encoderBase32(tout.subarray(n, n + 17)), false).octets, tout.subarray(n, n + 17));
  assert.equal(encoderBase32(octets('hello\n')), 'NBSWY3DPBI======');
  assert.deepEqual(decoderBase32('nbswy3dp', false), { octets: new Uint8Array(), complet: false });
  assert.deepEqual(decoderBase32('MFRGG', false), { octets: octets('abc'), complet: true }); // sans le remplissage « = », le vrai base32 -d accepte aussi
  assert.deepEqual(decoderBase32('MFRG', false), { octets: octets('ab'), complet: false }); // fin tronquée : « ab » puis erreur
});

test('factor : petits et grands nombres', () => {
  assert.equal(ligneFactor(12n, false), '12: 2 2 3');
  assert.equal(ligneFactor(360n, true), '360: 2^3 3^2 5');
  assert.equal(ligneFactor(0n, false), '0:');
  assert.equal(ligneFactor(18446744073709551615n, false), '18446744073709551615: 3 5 17 257 641 65537 6700417');
  assert.equal(ligneFactor(99999999999999999999n, false), '99999999999999999999: 3 3 11 41 101 271 3541 9091 27961');
});

test('expand et unexpand : listes de tabulations', () => {
  assert.equal(lireTabulations('0').erreur, 'tab size cannot be 0');
  assert.equal(lireTabulations('4,2').erreur, 'tab sizes must be ascending');
  assert.match(lireTabulations('x').erreur, /invalid character/);
  const t8 = lireTabulations('8');
  assert.equal(developperTabs('a\tb\n', t8, false), 'a       b\n');
  assert.equal(reduireTabs('a       b\n', t8, true), 'a\tb\n');
});

test('options : noms longs abrégés, valeurs répétées, erreurs de getopt', () => {
  assert.deepEqual(lireOptions(['--ign', 'x'], { longues: { 'ignore-case': 'i' } }), { o: { i: true }, reste: ['x'] });
  assert.deepEqual(lireOptions(['-a', '1', '-a2'], { courtes: { a: 'a:' }, repetees: ['a'] }).o, { a: ['1', '2'] });
  assert.match(lireOptions(['-q'], { courtes: {} }).erreur, /invalid option -- 'q'/);
  assert.match(lireOptions(['--zz'], { longues: {} }).erreur, /unrecognized option '--zz'/);
});
