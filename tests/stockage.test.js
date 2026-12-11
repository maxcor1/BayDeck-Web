import test from 'node:test';
import assert from 'node:assert/strict';
import { stockage, lirePersistance, demanderPersistance, surChangementStockage } from '../js/stockage.js';

const faux = (etat) => ({ storage: { persisted: async () => etat.persiste, persist: async () => { etat.demandes++; return etat.accorde; } } });

test('stockage : lire ne demande rien ; demander ne redemande pas quand c’est déjà accordé', async () => {
  const e = { persiste: false, accorde: true, demandes: 0 };
  assert.equal(await lirePersistance(faux(e)), false);
  assert.equal(e.demandes, 0);
  assert.equal(stockage.persistant, false);
  assert.equal(await demanderPersistance(faux(e)), true);
  assert.equal(e.demandes, 1);
  assert.equal(stockage.persistant, true);
  e.persiste = true;
  assert.equal(await demanderPersistance(faux(e)), true);
  assert.equal(e.demandes, 1, 'déjà persistant : pas de nouvelle demande');
});

test('stockage : refus du navigateur, navigateur sans la fonction, erreurs : jamais de plantage', async () => {
  assert.equal(await demanderPersistance(faux({ persiste: false, accorde: false, demandes: 0 })), false);
  assert.equal(await demanderPersistance({}), null);
  assert.equal(await lirePersistance({ storage: {} }), null);
  assert.equal(await demanderPersistance({ storage: { persisted: async () => { throw new Error('non'); }, persist: async () => true } }), null);
  assert.equal(stockage.persistant, null);
});

test('stockage : les abonnés sont prévenus des changements seulement', async () => {
  const vus = []; const quitter = surChangementStockage((v) => vus.push(v));
  await lirePersistance(faux({ persiste: true })); await lirePersistance(faux({ persiste: true })); await lirePersistance(faux({ persiste: false }));
  quitter(); await lirePersistance(faux({ persiste: true }));
  assert.deepEqual(vus, [true, false]);
});
