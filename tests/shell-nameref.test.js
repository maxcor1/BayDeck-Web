// Références de nom (declare -n / local -n / typeset -n) : cas relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-nameref-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  return creerShell({ disque: d, textes, racine: '/p', couleurs: false });
}

cas.forEach((c, i) => {
  test(`nameref : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const sh = await monde();
    const r = await sh.executer(c.src);
    sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('nameref : messages d\'erreur dans les deux langues', async () => {
  const en = await monde(terminalEn);
  const e = await en.executer('declare -n r=1x; declare -n s=s');
  assert.match(e.erreur, /declare: “1x”: invalid variable name for name reference/);
  assert.match(e.erreur, /declare: s: nameref variable self references not allowed/);
  const fr = await monde(terminalFr);
  const f = await fr.executer('declare -n r=1x; declare -n s=s');
  assert.match(f.erreur, /« 1x » : nom de variable invalide pour une référence de nom/);
  assert.match(f.erreur, /s : une référence de nom ne peut pas se désigner elle-même/);
  en.fermer(); fr.fermer();
});

test('nameref : une boucle a -> b -> a s\'arrête, sans bloquer le shell', async () => {
  const sh = await monde();
  const r = await sh.executer('declare -n a=b; declare -n b=a; echo "[$a]"; echo fin');
  sh.fermer();
  assert.match(r.sortie, /fin\n$/);
});

test('nameref : copiée dans un sous-shell et dans une tâche de fond, sans fuite vers le père', async () => {
  const sh = await monde();
  const r = await sh.executer('v=1; declare -n r=v; (r=2; echo "in:$v"); echo "out:$v"; (declare -n q=v; q=9) & wait; echo "after:$v"; { r=5; } & wait; echo "bg:$v"');
  sh.fermer();
  assert.equal(r.sortie, 'in:2\nout:1\nafter:1\nbg:1\n');
});

test('[[ ]] : « ; », « && » et « || » collés à « ]] »', async () => {
  const sh = await monde();
  const r = await sh.executer('[[ a == a ]]; echo 1; [[ a == a ]]&& echo 2; [[ a == b ]]|| echo 3');
  sh.fermer();
  assert.equal(r.sortie, '1\n2\n3\n');
});
