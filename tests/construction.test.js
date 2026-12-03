// Le fichier unique `devstation-web.html` est fabriqué à partir des sources : il ne doit jamais
// rester en retard sur elles. Si ce test échoue : `node construire.mjs`, puis recommiter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { construire } from '../construire.mjs';
import { assembler } from '../vendor/assembler-buffer.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('devstation-web.html est à jour par rapport aux sources', () => {
  const actuel = fs.readFileSync(path.join(racine, 'devstation-web.html'), 'utf8');
  assert.equal(actuel, construire(), 'lance « node construire.mjs » puis recommite devstation-web.html');
});

/** La page sans les bibliothèques tierces embarquées comme texte (vendor/) : c'est le code de l'application. */
const sansVendor = (html) => html.replace(/<script type="text\/plain" id="vendor-[a-z-]+">\n[\s\S]*?\n<\/script>\n/g, '');

test('le fichier unique est autonome : aucun fichier, module ni adresse extérieure', () => {
  const html = sansVendor(construire());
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
  assert.ok(Buffer.byteLength(construire()) < 1600 * 1024, 'reste raisonnable (avec la bibliothèque Git et les commandes du terminal)');
});

test('bibliothèques tierces : fichiers inchangés (empreintes) et embarquées telles quelles dans le fichier unique', () => {
  const empreinte = (f) => createHash('sha256').update(fs.readFileSync(path.join(racine, f))).digest('hex');
  assert.equal(empreinte('vendor/isomorphic-git.min.js'), '7ed5cdf180e6d09b85f14be25b6f6b874358e5466cf5ef36431cba84d5e0dcb2');
  assert.equal(empreinte('vendor/isomorphic-git-http-web.js'), '90fab305e89896e25de8a7f51fbb3abe036a4974e2256107afd51774f998061e');
  assert.equal(empreinte('vendor/buffer.js'), '2efc10d00b6233d8b525b72cfef9d1ef13dea22526aca31cb0ba1a4cc4d0a484');
  assert.equal(fs.readFileSync(path.join(racine, 'vendor/buffer.js'), 'utf8'), assembler(), 'buffer.js est exactement ce que produit vendor/assembler-buffer.mjs'); // reproductible
  // Les paquets d'origine sont inchangés (empreintes SHA-256 de leurs fichiers)
  assert.equal(empreinte('vendor/sources-buffer/buffer.index.js'), 'c25853fd31addfce188b01061fe85bfe667d5fb6c7a7bbb1c83d0ddfd8627acc');
  assert.equal(empreinte('vendor/sources-buffer/base64-js.index.js'), '829eadd8a1a441d25be0cb93b00e16a0d0c20fd294db95d8f2ed87e6954b7182');
  assert.equal(empreinte('vendor/sources-buffer/ieee754.index.js'), 'fe3e2b20c1ebb57c3b390c8f685ad1e04e6f493517fa7e432f4351bb77a1a4d0');
  const html = construire();
  const blocs = [...html.matchAll(/<script type="text\/plain" id="(vendor-[a-z-]+)">\n([\s\S]*?)\n<\/script>\n/g)];
  assert.deepEqual(blocs.map((b) => b[1]), ['vendor-buffer', 'vendor-git', 'vendor-git-http']);
  assert.equal(blocs[0][2], fs.readFileSync(path.join(racine, 'vendor/buffer.js'), 'utf8'));
  assert.equal(blocs[1][2], fs.readFileSync(path.join(racine, 'vendor/isomorphic-git.min.js'), 'utf8'));
  assert.equal(blocs[2][2], fs.readFileSync(path.join(racine, 'vendor/isomorphic-git-http-web.js'), 'utf8'));
  assert.match(fs.readFileSync(path.join(racine, 'vendor/isomorphic-git.LICENSE.md'), 'utf8'), /Permission is hereby granted/);
});

test('le fichier unique est du JavaScript valide (module)', async () => {
  const html = sansVendor(construire());
  const js = html.match(/<script type="module">\n([\s\S]*)\n<\/script>/)[1];
  // `new Function` ne sait pas lire un module ; on vérifie la syntaxe en l'enveloppant dans une fonction asynchrone.
  assert.doesNotThrow(() => new Function(`return async () => {\n${js}\n}`));
});
