import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES, trouverTheme, teinte, rotationLogo, appliquerTheme, FOND_TUILE_LOGO } from '../js/themes.js';
import { LOGO_PNG } from '../js/logo-donnees.js';
import { ICONES } from '../js/icones.js';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const lirePng = (p) => fs.readFileSync(path.join(racine, p));
const dimensions = (png) => ({ l: png.readUInt32BE(16), h: png.readUInt32BE(20) });
const SIGNATURE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('teinte : rouge, vert, bleu, gris', () => {
  assert.equal(teinte([255, 0, 0]), 0);
  assert.equal(teinte([0, 255, 0]), 120);
  assert.equal(teinte([0, 0, 255]), 240);
  assert.equal(teinte([128, 128, 128]), 0);
});

test('rotationLogo : le logo (teinte 221°) suit l’accent de chaque thème', () => {
  const rotation = (id) => rotationLogo(trouverTheme(id).couleurs.accent);
  assert.ok(Math.abs(rotation('menthe') + 60) <= 3, `menthe : ${rotation('menthe')}`);
  assert.ok(Math.abs(rotation('minuit')) <= 8, `minuit : ${rotation('minuit')}`);
  assert.ok(Math.abs(rotation('clair') + 58) <= 3, `clair : ${rotation('clair')}`);
  for (const t of THEMES) assert.ok(rotationLogo(t.couleurs.accent) >= -180 && rotationLogo(t.couleurs.accent) <= 180, t.id);
  assert.equal(rotationLogo([0, 0, 255]), 19, 'bleu pur : 240 - 221');
  assert.equal(rotationLogo([255, 0, 0]), 139, 'rouge : 0 - 221 = -221, soit +139 (la rotation la plus courte)');
});

test('appliquerTheme : variables du logo (teinte, halo, tuile sombre seulement sur un thème clair)', () => {
  const poser = (id) => {
    const v = {};
    const racineFausse = { style: { setProperty: (k, x) => { v[k] = x; } }, dataset: {} };
    appliquerTheme(racineFausse, trouverTheme(id));
    return v;
  };
  const menthe = poser('menthe');
  assert.equal(menthe['--logo-teinte'], `${rotationLogo(trouverTheme('menthe').couleurs.accent)}deg`);
  assert.equal(menthe['--logo-halo'], 'rgb(107, 220, 183)');
  assert.equal(menthe['--logo-fond'], 'transparent');
  assert.equal(menthe['--logo-marge'], '0px');
  const clair = poser('clair');
  assert.equal(clair['--logo-fond'], FOND_TUILE_LOGO);
  assert.notEqual(clair['--logo-marge'], '0px');
});

test('le logo : icones/logo.png (192 × 143) est bien celui qui est embarqué dans js/logo-donnees.js', () => {
  const png = lirePng('icones/logo.png');
  assert.deepEqual(png.subarray(0, 8), SIGNATURE_PNG);
  assert.deepEqual(dimensions(png), { l: 192, h: 143 });
  assert.equal(LOGO_PNG, `data:image/png;base64,${png.toString('base64')}`, 'relancer : node tests/generer-logo.mjs');
  assert.ok(png.length < 60_000, 'le logo reste léger (il est dans le fichier unique)');
});

test('le logo : le HTML fourni est une image locale (aucune adresse extérieure), décorative', () => {
  assert.match(ICONES.logo, /^<img class="logo-marque" src="data:image\/png;base64,/);
  assert.match(ICONES.logo, /alt=""/);
  assert.doesNotMatch(ICONES.logo, /https?:/);
});

test('l’icône de l’onglet (favicon) est un PNG carré', () => {
  const png = lirePng('icones/devstation.png');
  assert.deepEqual(png.subarray(0, 8), SIGNATURE_PNG);
  const { l, h } = dimensions(png);
  assert.equal(l, h);
  assert.ok(l >= 32);
  assert.match(fs.readFileSync(path.join(racine, 'index.html'), 'utf8'), /<link rel="icon" href="icones\/devstation\.png" type="image\/png">/);
});
