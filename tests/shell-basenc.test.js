// Les codages de basenc : valeurs relevées avec le vrai `basenc` (coreutils 9.12) ; décodage « à la GNU » (octets complets écrits avant l'erreur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encoder, decoder } from '../js/shell-basenc.js';

const octets = (s) => new TextEncoder().encode(s);
const texte = (o) => new TextDecoder().decode(o);

test('basenc : encodages, valeurs du vrai outil', () => {
  const m = octets('Hello, world!\n');
  assert.equal(encoder(m, 'base64'), 'SGVsbG8sIHdvcmxkIQo=');
  assert.equal(encoder(octets('\xfb\xff'), 'base64url'), 'w7vDvw==');
  assert.equal(encoder(octets('Hello'), 'base32'), 'JBSWY3DP');
  assert.equal(encoder(octets('Hello'), 'base32hex'), '91IMOR3F');
  assert.equal(encoder(octets('Hello'), 'base16'), '48656C6C6F');
  assert.equal(encoder(octets('a'), 'base2msbf'), '01100001');
  assert.equal(encoder(octets('a'), 'base2lsbf'), '10000110');
  assert.equal(encoder(octets('Hell'), 'z85'), 'nm=QN');
  assert.equal(encoder(octets('Hello'), 'z85'), null, 'z85 veut un multiple de 4 octets');
  assert.equal(encoder(octets('Hello'), 'base58'), '9Ajdvzr');
  assert.equal(encoder(Uint8Array.of(0, 0, 97, 98), 'base58'), '11' + encoder(octets('ab'), 'base58'), 'chaque octet nul de tête donne un « 1 »');
});

test('basenc : décodage, erreurs et sortie partielle', () => {
  for (const g of ['base64', 'base64url', 'base32', 'base32hex', 'base16', 'base2msbf', 'base2lsbf', 'base58', 'z85']) {
    const src = octets('Hell');
    const r = decoder(encoder(src, g), g);
    assert.ok(r.ok, g);
    assert.equal(texte(r.octets), 'Hell', g);
  }
  assert.deepEqual([...decoder('SGVsbG8', 'base64').octets], [...octets('Hello')], 'un dernier bloc canonique sans « = » est accepté');
  const partiel = decoder('QUJDRA=', 'base64');
  assert.equal(partiel.ok, false);
  assert.equal(texte(partiel.octets), 'ABCD', 'les octets complets sont écrits avant l’erreur');
  assert.equal(decoder('4865 6c6c6f', 'base16').ok, false);
  assert.equal(texte(decoder('4865 6c6c6f', 'base16').octets), 'He');
  assert.equal(texte(decoder('4865 6c6c6f', 'base16', true).octets), 'Hello', '-i saute les caractères hors alphabet');
  assert.equal(decoder('0OIl', 'base58').octets.length, 0, 'base58 : rien d’écrit si l’entrée est invalide');
  assert.equal(decoder('%nSc1', 'z85').ok, false, 'z85 : une valeur au-delà de 32 bits est refusée');
});
