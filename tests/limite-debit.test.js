import test from 'node:test';
import assert from 'node:assert/strict';
import { creerLimiteDeDebit } from '../js/limite-debit.js';

test('limite de débit : une rafale passe jusqu’à la capacité, le reste est refusé et compté', () => {
  let t = 0;
  const l = creerLimiteDeDebit({ capacite: 5, parSeconde: 10, maintenant: () => t });
  const resultats = Array.from({ length: 8 }, () => l.admettre());
  assert.deepEqual(resultats, [true, true, true, true, true, false, false, false]);
  assert.equal(l.ignores(), 3);
  l.remettreAZero();
  assert.equal(l.ignores(), 0);
});

test('limite de débit : le seau se remplit avec le temps, sans dépasser la capacité', () => {
  let t = 0;
  const l = creerLimiteDeDebit({ capacite: 5, parSeconde: 10, maintenant: () => t });
  for (let i = 0; i < 5; i++) l.admettre();
  assert.equal(l.admettre(), false);
  t = 100; // 0,1 s : un jeton
  assert.equal(l.admettre(), true);
  assert.equal(l.admettre(), false);
  t = 60000; // très longtemps : plein, pas plus
  const passes = Array.from({ length: 8 }, () => l.admettre()).filter(Boolean).length;
  assert.equal(passes, 5);
});

test('limite de débit : un million de messages en 1 s ne passent pas plus que capacité + débit', () => {
  let t = 0;
  const l = creerLimiteDeDebit({ capacite: 600, parSeconde: 300, maintenant: () => t });
  let passes = 0;
  for (let i = 0; i < 1_000_000; i++) { t = i / 1000; if (l.admettre()) passes++; } // 1000 messages par ms
  assert.ok(passes <= 600 + 300 * 1000 + 1, `${passes} messages passés`);
  assert.equal(passes + l.ignores(), 1_000_000);
});

test('limite de débit : une horloge qui recule ne bloque pas et ne donne pas de jetons en trop', () => {
  let t = 1000;
  const l = creerLimiteDeDebit({ capacite: 2, parSeconde: 1, maintenant: () => t });
  assert.equal(l.admettre(), true);
  assert.equal(l.admettre(), true);
  t = 0;
  assert.equal(l.admettre(), false);
  t = 1000; // une seconde depuis le nouveau repère
  assert.equal(l.admettre(), true);
});
