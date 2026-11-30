// Le fichier unique `devstation-web.html` est fabriqué à partir des sources : il ne doit jamais
// rester en retard sur elles. Si ce test échoue : `node construire.mjs`, puis recommiter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { construire } from '../construire.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('devstation-web.html est à jour par rapport aux sources', () => {
  const actuel = fs.readFileSync(path.join(racine, 'devstation-web.html'), 'utf8');
  assert.equal(actuel, construire(), 'lance « node construire.mjs » puis recommite devstation-web.html');
});

test('le fichier unique est autonome : aucun fichier, module ni adresse extérieure', () => {
  const html = construire();
  // Une seule balise <script> dans la page : le code assemblé. (Le texte « <script src=… » du projet
  // d'exemple est dans une chaîne JavaScript, dont le « </script> » est protégé.)
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1, 'un seul </script>');
  assert.equal((html.match(/<script type="module">/g) ?? []).length, 1);
  const js = html.match(/<script type="module">\n([\s\S]*)\n<\/script>/)[1];
  assert.doesNotMatch(js, /<!--/, 'un <!-- dans un script change la lecture de la page par le navigateur');
  assert.doesNotMatch(js, /<\/script/i, 'aucun </script> non protégé dans le code');
  const horsCode = html.replace(/<script type="module">[\s\S]*<\/script>/, '');
  assert.doesNotMatch(horsCode, /<link[^>]+rel="stylesheet"/, 'aucune feuille de style externe');
  assert.doesNotMatch(html, /^\s*import\s.+from\s/m, 'plus aucun « import » : tout est assemblé');
  assert.doesNotMatch(html, /\bhttps?:\/\/(?!www\.w3\.org)/, 'aucune adresse web (hors espace de noms SVG)');
  assert.match(html, /^<!doctype html>/i);
  assert.ok(Buffer.byteLength(html) < 700 * 1024, 'reste léger');
});

test('le fichier unique est du JavaScript valide (module)', async () => {
  const html = construire();
  const js = html.match(/<script type="module">\n([\s\S]*)\n<\/script>/)[1];
  // `new Function` ne sait pas lire un module ; on vérifie la syntaxe en l'enveloppant dans une fonction asynchrone.
  assert.doesNotThrow(() => new Function(`return async () => {\n${js}\n}`));
});
