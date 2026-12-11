import test from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirBase } from '../js/persistance.js';
import { Disque } from '../js/disque.js';

/** Un IndexedDB minimal (un seul magasin, clé « chemin ») : de quoi tester ce que `persistance.js` écrit et relit, sans navigateur. */
function fauxIndexedDB() {
  const bases = new Map();
  return {
    open(nom) {
      const demande = {};
      queueMicrotask(() => {
        let base = bases.get(nom);
        const neuve = !base;
        if (neuve) { base = { magasins: new Map() }; bases.set(nom, base); }
        const db = {
          createObjectStore(n) { base.magasins.set(n, new Map()); return {}; },
          close() {},
          transaction(n) {
            const donnees = base.magasins.get(n);
            const t = {};
            let resultat;
            t.objectStore = () => ({
              getAll() { resultat = { result: [...donnees.values()].map((v) => structuredClone(v)) }; return resultat; },
              put(v) { donnees.set(v.chemin, structuredClone(v)); },
              delete(c) { donnees.delete(c); },
              clear() { donnees.clear(); },
            });
            queueMicrotask(() => queueMicrotask(() => t.oncomplete?.()));
            return t;
          },
        };
        demande.result = db;
        if (neuve) demande.onupgradeneeded?.();
        demande.onsuccess?.();
      });
      return demande;
    },
  };
}

test('persistance : droits, liens symboliques et liens durs survivent à un rechargement du disque', async () => {
  const usine = fauxIndexedDB();
  const d1 = new Disque(await ouvrirBase('t', usine)); await d1.charger();
  await d1.creerDossier('/p', { mode: 0o700 });
  await d1.ecrire('/p/run.sh', '#!/bin/sh\n', { mode: 0o755 });
  await d1.ecrire('/p/cible.txt', 'contenu');
  await d1.creerLien('cible.txt', '/p/lien');
  await d1.creerLienDur('/p/cible.txt', '/p/dur.txt');
  const d2 = new Disque(await ouvrirBase('t', usine)); await d2.charger();
  assert.equal(d2.mode('/p/run.sh'), 0o755, 'le bit exécutable');
  assert.equal(d2.mode('/p'), 0o700, 'les droits d’un dossier');
  assert.equal(d2.cible('/p/lien'), 'cible.txt', 'le lien symbolique est toujours un lien');
  assert.equal(new TextDecoder().decode(d2.lire('/p/lien')), 'contenu');
  assert.equal(d2.meme('/p/cible.txt', '/p/dur.txt'), true, 'le lien dur est toujours le même fichier');
});

test('persistance : des enregistrements d’une ancienne version (sans mode, lien ni inode) se relisent', async () => {
  const usine = fauxIndexedDB();
  const base = await ouvrirBase('t', usine);
  await base.appliquer({ ecrire: [{ chemin: '/p', type: 'dossier', contenu: null, modifie: 1 }, { chemin: '/p/a.txt', type: 'fichier', contenu: new TextEncoder().encode('ancien'), modifie: 2 }], supprimer: [] });
  const d = new Disque(await ouvrirBase('t', usine)); await d.charger();
  assert.equal(new TextDecoder().decode(d.lire('/p/a.txt')), 'ancien');
  assert.equal(d.cible('/p/a.txt'), null);
  assert.equal(d.persistant, true);
});
