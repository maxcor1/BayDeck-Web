// Opérande de ${v:-…}, ${v:=…}, ${v:+…} (guillemets conservés, découpage), « type » et mots-clés, COLUMNS.
// Les cas de tests/shell-operande-cas.json sont relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-operande-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, lancer: (l, o) => sh.executer(l, o) };
}

cas.forEach((c, i) => {
  test(`opérande : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('type et command -v : les mots réservés sont des mots-clés, un alias les masque', async () => {
  const m = await monde();
  const r = await m.lancer('type if; type -t select; type -t cd; type -t nope; echo "c=$?"; command -v while; command -v nope; echo "c=$?"; alias if=x; type if');
  assert.equal(r.sortie, 'if is a shell keyword\nkeyword\nbuiltin\nc=1\nwhile\nc=1\nif is aliased to “x”\n');
  const f = await monde(terminalFr);
  assert.equal((await f.lancer('type for')).sortie, 'for est un mot-clé du shell\n');
});

test('COLUMNS : défini par le terminal (option colonnes, mode interactif seulement) et lu par select', async () => {
  const m = await monde();
  assert.equal((await m.lancer('echo "[$COLUMNS]"')).sortie, '[]\n');
  assert.equal((await m.lancer('echo "[$COLUMNS]"', { interactif: true, colonnes: 33.7 })).sortie, '[33]\n');
  const large = await m.lancer('printf "1\\n" | select x in aaaaaaaa bbbbbbbb cccccccc dddddddd; do break; done', { interactif: true, colonnes: 120 });
  const etroit = await m.lancer('printf "1\\n" | select x in aaaaaaaa bbbbbbbb cccccccc dddddddd; do break; done', { interactif: true, colonnes: 30 });
  // mêmes sorties que bash avec COLUMNS=120 et COLUMNS=30
  assert.equal(large.erreur, '1) aaaaaaaa\n2) bbbbbbbb\n3) cccccccc\n4) dddddddd\n#? ');
  assert.equal(etroit.erreur, '1) aaaaaaaa  3) cccccccc\n2) bbbbbbbb  4) dddddddd\n#? ');
  m.sh.fermer();
});
