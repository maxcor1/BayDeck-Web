// [[ x =~ regex ]] avec parenthèses et BASH_REMATCH ; declare -i (attribut entier). Cas relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-regex-entier-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  return creerShell({ disque: d, textes, racine: '/p', couleurs: false });
}

cas.forEach((c, i) => {
  test(`regex / entier : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const sh = await monde();
    const r = await sh.executer(c.src);
    sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('[[ =~ ]] : une expression régulière invalide donne le code 2 et un message, sans lever d\'exception', async () => {
  const en = await monde(terminalEn); const fr = await monde(terminalFr);
  const e = await en.executer('[[ x =~ "(" ]]; echo "c=$?"; [[ x =~ "[" ]]; echo "c=$?"; [[ x =~ "a**(" ]]; echo "c=$?"');
  assert.equal(e.sortie, 'c=2\nc=2\nc=2\n');
  assert.match(e.erreur, /\[\[: “\(”: invalid regular expression/);
  assert.match((await fr.executer('[[ x =~ "(" ]]')).erreur, /« \( » : expression régulière invalide/);
  en.fermer(); fr.fermer();
});

test('declare -p affiche l\'attribut entier', async () => {
  const sh = await monde();
  const r = await sh.executer('declare -i n=4; declare -p n; export -n 2>/dev/null; declare -ix e=1; declare -p e');
  sh.fermer();
  assert.match(r.sortie, /^declare -i n="4"\ndeclare -ix e="1"\n/);
});

test('declare -i : copié dans un sous-shell sans fuite vers le père', async () => {
  const sh = await monde();
  const r = await sh.executer('declare -i n=1; (n+=2; echo $n); n+=5; echo $n');
  sh.fermer();
  assert.equal(r.sortie, '3\n6\n');
});
