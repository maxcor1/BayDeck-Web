// getopts : comparaison avec le VRAI bash (options groupées, valeurs collées ou séparées, « -- », « : » initial, OPTIND, fonctions),
// puis messages d'erreur. tests/shell-getopts-cas.json : { src, sortie, code } relevés avec `bash -c` (sortie standard seulement).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-getopts-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  await d.ecrire('/p/outil.sh', 'while getopts "ab:" o; do echo "$o=[$OPTARG]"; done\nshift $((OPTIND-1))\necho "reste:$*"\n');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { lancer: (l) => sh.executer(l) };
}

cas.forEach((c, i) => {
  test(`getopts : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const r = await (await monde()).lancer(c.src);
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('getopts : messages d\'erreur (FR et EN), OPTERR=0 les supprime', async () => {
  const m = await monde();
  const r = await m.lancer('set -- -z -b; while getopts "ab:" o; do echo "[$o]"; done');
  assert.equal(r.sortie, '[?]\n[?]\n');
  assert.match(r.erreur, /devsh : option invalide -- z/);
  assert.match(r.erreur, /devsh : l’option exige un argument -- b/);
  assert.equal((await m.lancer('OPTERR=0; set -- -z; getopts "a" o; echo "[$o]"')).erreur, '');
  const en = await monde(terminalEn);
  const e = await en.lancer('set -- -z -b; while getopts "ab:" o; do :; done');
  assert.match(e.erreur, /illegal option -- z/); assert.match(e.erreur, /option requires an argument -- b/);
  assert.match((await m.lancer('getopts')).erreur, /optstring manquant/);
  assert.equal((await m.lancer('getopts a 1x')).code, 1);
});

test('getopts : dans un script lancé par « sh » (le nom du script sert de préfixe) et dans l\'aide', async () => {
  const m = await monde();
  const r = await m.lancer('sh outil.sh -a -b x y');
  assert.equal(r.sortie, 'a=[]\nb=[x]\nreste:y\n');
  const e = await m.lancer('sh outil.sh -z');
  assert.match(e.erreur, /outil\.sh : option invalide -- z/);
  assert.match((await m.lancer('help')).sortie, /\n  getopts optstring nom/);
  assert.match((await (await monde(terminalEn)).lancer('help')).sortie, /\n  getopts optstring name/);
});
