// Échappements d'octets : `printf '\303\251'`, `printf '\xc3\xa9'`, `echo -e '\0303\0251'`, `printf %b`, `${v@E}` donnent les OCTETS de bash ;
// plusieurs octets de suite forment un caractère UTF-8 (é). `echo -e` n'accepte pas `\NNN` sans zéro initial.
// tests/shell-octets-cas.json : { src, sortie, code } relevés avec `bash -c` en locale C.UTF-8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { echappements, fusionnerOctets, formaterPrintf } from '../js/shell-texte.js';

const cas = JSON.parse(readFileSync(new URL('./shell-octets-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalFr, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`octets : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('octets : echappements fusionne les octets en UTF-8 (sauf en mode brut)', () => {
  assert.equal(echappements('\\303\\251').texte, 'é');
  assert.equal(echappements('\\xc3\\xa9').texte, 'é');
  assert.equal(echappements('\\xe2\\x82\\xac').texte, '€');
  assert.equal(echappements('a\\303\\251b').texte, 'aéb');
  assert.equal(echappements('\\101\\x42').texte, 'AB', 'sous 128 : le caractère lui-même');
  assert.equal(echappements('\\351').texte, '�', 'octet invalide en UTF-8 : U+FFFD (comme $\'…\')');
  assert.equal(echappements('\\400').texte, '\0', 'seuls les 8 derniers bits comptent');
  assert.equal(echappements('\\u00e9').texte, 'é');
  const brut = echappements('\\303', { brut: true }).texte;
  assert.equal(brut, '\uDCC3', 'brut : l\'octet reste un marqueur, pour être fusionné avec la suite');
  assert.equal(fusionnerOctets(brut + echappements('\\251', { brut: true }).texte), 'é');
});

test('octets : echo -e ne connaît que \\0NNN et \\xHH, pas \\NNN', () => {
  assert.equal(echappements('\\303', { echo: true }).texte, '\\303');
  assert.equal(echappements('\\0303\\0251', { echo: true }).texte, 'é');
  assert.equal(echappements('\\303').texte, '�', 'printf et %b gardent \\NNN');
});

test('octets : printf assemble les octets venus de plusieurs morceaux du format et de %b', () => {
  assert.equal(formaterPrintf('\\303\\251', []), 'é');
  assert.equal(formaterPrintf('%b', ['\\303\\251']), 'é');
  assert.equal(formaterPrintf('\\303%b', ['\\251']), 'é');
  assert.equal(formaterPrintf('\\303%s', ['x']), '�x');
  assert.equal(formaterPrintf('%s', ['é']), 'é');
});
