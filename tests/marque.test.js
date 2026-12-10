import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { separerNom, FAMILLE_MARQUE } from '../js/marque.js';
import { POLICE_MARQUE_WOFF2 } from '../js/police-donnees.js';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('separerNom : coupe à la dernière majuscule (BayDeck, DevStation) et laisse un nom d’un seul bloc entier', () => {
  assert.deepEqual(separerNom('DevStation'), ['Dev', 'Station']);
  assert.deepEqual(separerNom('BayDeck'), ['Bay', 'Deck']);
  assert.deepEqual(separerNom('Devstation'), ['Devstation', '']);
  assert.deepEqual(separerNom('Éclair'), ['Éclair', '']);
  assert.deepEqual(separerNom(''), ['', '']);
  for (const n of ['DevStation', 'BayDeck']) assert.equal(separerNom(n).join(''), n, 'rien ne se perd');
});

test('la police du nom : WOFF2 léger, renommée (le nom « Audiowide » est réservé), licence jointe, embarquée telle quelle', () => {
  const woff2 = fs.readFileSync(path.join(racine, 'polices/MarqueTitre-latin.woff2'));
  assert.equal(woff2.subarray(0, 4).toString('latin1'), 'wOF2');
  assert.ok(woff2.length < 20_000, `la police reste légère : ${woff2.length} octets`);
  assert.equal(POLICE_MARQUE_WOFF2, `data:font/woff2;base64,${woff2.toString('base64')}`, 'relancer : node tests/generer-police.mjs');
  assert.equal(FAMILLE_MARQUE, 'Marque Titre');
  const licence = fs.readFileSync(path.join(racine, 'polices/OFL-Audiowide.txt'), 'utf8');
  assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(licence, /Reserved Font Name/);
  assert.match(fs.readFileSync(path.join(racine, 'polices/LISEZ-MOI.md'), 'utf8'), /renommée « Marque Titre »/);
});
