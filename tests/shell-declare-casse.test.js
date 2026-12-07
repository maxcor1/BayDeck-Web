// declare / typeset / local -l -u -c : conversion automatique en minuscules, majuscules, majuscule initiale, comparée au VRAI bash 5.3.
// tests/shell-declare-casse-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-declare-casse-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`declare casse : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('declare casse : l\'attribut ne change pas une valeur déjà là, seulement les suivantes ; deux attributs ensemble s\'annulent', async () => {
  const m = await monde();
  const r = await m.lancer('x=ABC; declare -l x; echo "$x"; x=DEF; echo "$x"; declare -lu y=AbC; echo "$y"');
  assert.equal(sortie(r), 'ABC\ndef\nAbC\n');
  m.sh.fermer();
});

test('declare casse : un attribut local à une fonction disparaît à sa sortie, un sous-shell n\'a pas d\'effet dehors', async () => {
  const m = await monde();
  const r = await m.lancer('f() { local -u v=abc; echo "$v"; }; f; v=abc; echo "$v"; declare -l g=X; (declare -u g; g=y); g=Z; echo "$g"');
  assert.equal(sortie(r), 'ABC\nabc\nz\n');
  m.sh.fermer();
});
