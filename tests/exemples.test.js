import test from 'node:test';
import assert from 'node:assert/strict';
import { EXEMPLES, creerExemple } from '../js/exemple.js';
import { detecterLangue, colorer } from '../js/coloration.js';
import { analyser } from '../js/diagnostics.js';
import { fr } from '../js/textes-fr.js';
import { en } from '../js/textes-en.js';

// Les fichiers de projet sans coloration propre (go.mod) ne sont pas vérifiés ; le README non plus.
const SOURCES = (id) => Object.entries(EXEMPLES[id].fichiers).filter(([nom]) => nom !== 'README.md' && nom !== 'go.mod');

test('les exemples de départ : une douzaine de langages, chacun avec un titre et une description en français et en anglais', () => {
  const ids = Object.keys(EXEMPLES);
  assert.equal(ids.length, 12);
  for (const langue of [fr, en]) {
    assert.deepEqual(Object.keys(langue.accueil.exemplesListe), ids);
    for (const id of ids) {
      assert.ok(langue.accueil.exemplesListe[id].titre, id);
      assert.ok(langue.accueil.exemplesListe[id].aide, id);
    }
  }
});

test('chaque exemple a un nom de dossier propre, un README et au moins un fichier source reconnu, sans erreur de syntaxe', () => {
  const noms = new Set();
  for (const id of Object.keys(EXEMPLES)) {
    const e = EXEMPLES[id];
    assert.match(e.nom, /^[a-z0-9-]+$/, id);
    assert.ok(!noms.has(e.nom), `nom en double : ${e.nom}`);
    noms.add(e.nom);
    assert.ok('README.md' in e.fichiers, `${id} : README manquant`);
    assert.ok(SOURCES(id).length >= 1, id);
    for (const [fichier, texte] of SOURCES(id)) {
      assert.ok(texte.endsWith('\n'), `${id}/${fichier} : pas de saut de ligne final`);
      const langue = detecterLangue(fichier.split('/').pop());
      assert.ok(langue, `${id}/${fichier} : langage non reconnu`);
      const { tokens } = colorer(texte, langue);
      assert.ok(tokens.length >= 1, `${id}/${fichier} : aucun jeton coloré`);
      assert.deepEqual(analyser(texte, langue).filter((p) => p.severite === 'erreur'), [], `${id}/${fichier} : erreur de syntaxe signalée`);
    }
  }
});

test('creerExemple écrit tous les fichiers dans un dossier libre', async () => {
  const ecrits = new Map();
  const disque = { ecrire: async (c, t) => { ecrits.set(c, t); } };
  const nom = await creerExemple(disque, 'rust', (_d, base) => `${base}-2`);
  assert.equal(nom, 'exemple-rust-2');
  assert.deepEqual([...ecrits.keys()].sort(), ['/exemple-rust-2/Cargo.toml', '/exemple-rust-2/README.md', '/exemple-rust-2/src/main.rs']);
});
