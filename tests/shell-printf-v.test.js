// printf -v nom / printf -v 'tab[indice]' : cas relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-printf-v-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  return creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
}

cas.forEach((c, i) => {
  test(`printf -v : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const sh = await monde();
    const r = await sh.executer(c.src);
    sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('printf -v : identifiant invalide et lecture seule affichent une erreur sans arrêter le script', async () => {
  const sh = await monde();
  const r = await sh.executer('printf -v 1x "%s" a; echo "c=$?"; readonly r=1; printf -v r "%s" 2; echo "c=$?"');
  sh.fermer();
  assert.equal(r.sortie, 'c=2\nc=1\n');
  assert.match(r.erreur, /printf: .*1x/);
  assert.match(r.erreur, /r: readonly variable/);
});
