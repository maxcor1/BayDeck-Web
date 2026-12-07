// « commande --help » et « commande --version » : le texte des VRAIS outils GNU (coreutils 9.12, grep 3.12, sed, findutils…), en anglais, relevé par tests/generer-aide-gnu.mjs.
// tests/shell-aide-gnu-cas.json : { src, sortie, code } relevés avec `bash -c` (LC_ALL=C.UTF-8) ; le 1er cas compare les empreintes md5 de l'aide et de la version des 57 commandes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-aide-gnu-cas.json', import.meta.url), 'utf8'));
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`--help / --version : identique aux vrais outils (${i + 1}) ${c.src.slice(2, 70).replace(/\n/g, ' ')}`, async () => {
    const d = new Disque(); await d.creerDossier('/p');
    const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
    const r = await sh.executer(c.src); sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('--help : une option inconnue avant, `--` ou un écho gardent leur sens', async () => {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
  assert.equal(sortie(await sh.executer('echo --help; printf "%s\\n" --version')), '--help\n--version\n');
  sh.fermer();
});
