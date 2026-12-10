import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES, trouverTheme, teinte, rotationLogo, appliquerTheme } from '../js/themes.js';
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

test('appliquerTheme : la teinte du logo suit l’accent de chaque thème (et rien d’autre : ni halo, ni tuile)', () => {
  const poser = (id) => {
    const v = {};
    const racineFausse = { style: { setProperty: (k, x) => { v[k] = x; } }, dataset: {} };
    appliquerTheme(racineFausse, trouverTheme(id));
    return v;
  };
  const menthe = poser('menthe');
  assert.equal(menthe['--logo-teinte'], `${rotationLogo(trouverTheme('menthe').couleurs.accent)}deg`);
  assert.equal(poser('minuit')['--logo-teinte'], '-3deg');
  assert.equal(poser('clair')['--logo-teinte'], '-58deg');
  for (const t of THEMES) assert.deepEqual(Object.keys(poser(t.id)).filter((k) => k.startsWith('--logo')), ['--logo-teinte'], `${t.id} : seule la teinte est posée`);
  // Le nom : dégradé éclairci sur un thème sombre, assombri sur un thème clair.
  assert.equal(poser('menthe')['--marque-lum'], '1.25');
  assert.equal(poser('minuit')['--marque-lum'], '1.25');
  assert.equal(poser('clair')['--marque-lum'], '0.75');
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
  const png = lirePng('icones/baydeck.png');
  assert.deepEqual(png.subarray(0, 8), SIGNATURE_PNG);
  const { l, h } = dimensions(png);
  assert.equal(l, h);
  assert.ok(l >= 32);
  assert.match(fs.readFileSync(path.join(racine, 'index.html'), 'utf8'), /<link rel="icon" href="icones\/baydeck\.png" type="image\/png">/);
});
