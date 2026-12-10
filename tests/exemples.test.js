import test from 'node:test';
import assert from 'node:assert/strict';
import { EXEMPLES, creerExemple } from '../js/exemple.js';
import { detecterLangue, colorer } from '../js/coloration.js';
import { analyser } from '../js/diagnostics.js';
import { fr } from '../js/textes-fr.js';
import { en } from '../js/textes-en.js';

const LANGUES = ['fr', 'en'];
const IDS = Object.keys(EXEMPLES.fr);
// Les fichiers de projet sans coloration propre (go.mod) ne sont pas vérifiés ; le README non plus.
const SOURCES = (langue, id) => Object.entries(EXEMPLES[langue][id].fichiers).filter(([nom]) => nom !== 'README.md' && nom !== 'go.mod');

test('les exemples de départ : une douzaine de langages, chacun avec un titre et une description en français et en anglais', () => {
  assert.equal(IDS.length, 12);
  assert.deepEqual(Object.keys(EXEMPLES.en), IDS, 'mêmes exemples dans les deux langues');
  for (const langue of [fr, en]) {
    assert.deepEqual(Object.keys(langue.accueil.exemplesListe), IDS);
    for (const id of IDS) {
      assert.ok(langue.accueil.exemplesListe[id].titre, id);
      assert.ok(langue.accueil.exemplesListe[id].aide, id);
    }
  }
});

test('chaque exemple, dans chaque langue : nom de dossier propre, README, mêmes fichiers, aucune erreur de syntaxe signalée', () => {
  for (const langue of LANGUES) {
    const noms = new Set();
    for (const id of IDS) {
      const e = EXEMPLES[langue][id];
      assert.match(e.nom, /^[a-z0-9-]+$/, `${langue}/${id}`);
      assert.ok(!noms.has(e.nom), `nom en double : ${e.nom}`);
      noms.add(e.nom);
      // Mêmes fichiers dans les deux langues (seul le nom du script shell est traduit : salut.sh / greet.sh).
      assert.equal(Object.keys(e.fichiers).length, Object.keys(EXEMPLES.fr[id].fichiers).length, `${langue}/${id} : même nombre de fichiers que le français`);
      assert.ok('README.md' in e.fichiers, `${langue}/${id} : README manquant`);
      assert.ok(SOURCES(langue, id).length >= 1, id);
      for (const [fichier, texte] of SOURCES(langue, id)) {
        assert.ok(texte.endsWith('\n'), `${langue}/${id}/${fichier} : pas de saut de ligne final`);
        const l = detecterLangue(fichier.split('/').pop());
        assert.ok(l, `${langue}/${id}/${fichier} : langage non reconnu`);
        assert.ok(colorer(texte, l).tokens.length >= 1, `${langue}/${id}/${fichier} : aucun jeton coloré`);
        assert.deepEqual(analyser(texte, l).filter((p) => p.severite === 'erreur'), [], `${langue}/${id}/${fichier} : erreur de syntaxe signalée`);
      }
    }
  }
});

test('la version anglaise est vraiment traduite : plus aucun mot français, ni dans les fichiers ni dans les noms', () => {
  const francais = /\b(Bonjour|petit|Un petit|exemple|Exemple|salut|Salut|noms?|Modifie|ordinateur|première|depuis|gens|Personne|presenter|ans)\b/;
  for (const id of IDS) {
    const e = EXEMPLES.en[id];
    assert.doesNotMatch(e.nom, /exemple|mon-/, `${id} : nom du dossier`);
    for (const [fichier, texte] of Object.entries(e.fichiers)) {
      // « Alan », « Ada » et « Grace » sont des prénoms ; les noms de projet techniques (go.mod, Cargo.toml) sont vérifiés comme les autres.
      assert.doesNotMatch(texte, francais, `en/${id}/${fichier} : reste du français`);
    }
  }
  assert.match(EXEMPLES.en.site.fichiers['index.html'], /<html lang="en">/);
  assert.match(EXEMPLES.fr.site.fichiers['index.html'], /<html lang="fr">/);
  assert.match(EXEMPLES.en.python.fichiers['main.py'], /Hello \{name\}!/);
  assert.match(EXEMPLES.fr.python.fichiers['main.py'], /Bonjour \{nom\} !/);
  assert.match(EXEMPLES.en.shell.fichiers['greet.sh'], /A small bash script\./);
  assert.ok('salut.sh' in EXEMPLES.fr.shell.fichiers);
  assert.match(EXEMPLES.fr.php.fichiers['index.php'], /Un petit script PHP\./);
  assert.match(EXEMPLES.en.php.fichiers['index.php'], /A small PHP script\./);
});

test('creerExemple écrit tous les fichiers dans un dossier libre, dans la langue demandée (français par défaut)', async () => {
  const ecrits = new Map();
  const disque = { ecrire: async (c, t) => { ecrits.set(c, t); } };
  const nom = await creerExemple(disque, 'rust', (_d, base) => `${base}-2`, 'en');
  assert.equal(nom, 'example-rust-2');
  assert.deepEqual([...ecrits.keys()].sort(), ['/example-rust-2/Cargo.toml', '/example-rust-2/README.md', '/example-rust-2/src/main.rs']);
  assert.match(ecrits.get('/example-rust-2/src/main.rs'), /Hello \{\}!/);
  ecrits.clear();
  assert.equal(await creerExemple(disque, 'rust', (_d, base) => base), 'exemple-rust');
  assert.match(ecrits.get('/exemple-rust/src/main.rs'), /Bonjour \{\} !/);
});
