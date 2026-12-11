import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EN_TETES } from '../deploiement/en-tetes.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => fs.readFileSync(path.join(racine, 'deploiement', f), 'utf8');

test('deploiement : _headers et nginx.conf disent exactement ce que dit en-tetes.mjs', () => {
  const h = lire('_headers');
  const nginx = lire('nginx.conf');
  for (const [nom, valeur] of Object.entries(EN_TETES)) {
    assert.ok(h.includes(`  ${nom}: ${valeur}\n`), `_headers : ${nom}`);
    assert.ok(nginx.includes(`add_header ${nom} "${valeur}" always;`), `nginx.conf : ${nom}`);
  }
  assert.equal(h.split('\n').filter((l) => /^ {2}\S/.test(l)).length, Object.keys(EN_TETES).length, '_headers : aucun en-tête en trop');
});

test('deploiement : aucune règle de contenu qui casserait l’aperçu (les cadres srcdoc héritent de la règle de la page)', () => {
  const csp = EN_TETES['Content-Security-Policy'];
  assert.match(csp, /^frame-ancestors 'none'$/, 'seule frame-ancestors : voir l’audit du 10 décembre 2026');
  for (const interdit of ['script-src', 'default-src', 'style-src', 'img-src', 'connect-src', 'form-action', 'base-uri', 'object-src']) assert.ok(!csp.includes(interdit), interdit);
});

test('deploiement : preparer.mjs publie la page unique à jour, les en-têtes et robots.txt', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-site-'));
  try {
    execFileSync(process.execPath, [path.join(racine, 'deploiement', 'preparer.mjs'), path.join(tmp, 'site')], { cwd: racine });
    assert.deepEqual(fs.readdirSync(path.join(tmp, 'site')).sort(), ['_headers', 'index.html', 'robots.txt']);
    assert.equal(fs.readFileSync(path.join(tmp, 'site', 'index.html'), 'utf8'), fs.readFileSync(path.join(racine, 'baydeck-web.html'), 'utf8'));
    assert.match(fs.readFileSync(path.join(tmp, 'site', 'index.html'), 'utf8'), /<title>BayDeck IDE<\/title>/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
