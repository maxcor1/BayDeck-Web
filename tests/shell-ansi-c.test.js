// $'…' (guillemets ANSI-C) : comparaison avec le VRAI bash (LC_ALL=C.UTF-8) puis cas particuliers de l'analyseur.
// tests/shell-ansi-c-cas.json : { src, sortie, code } relevés avec `bash -c`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { decoderAnsiC, analyserScript } from '../js/shell-analyse.js';

const cas = JSON.parse(readFileSync(new URL('./shell-ansi-c-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalFr, racine: '/p', couleurs: false });
  return { lancer: (l) => sh.executer(l) };
}

cas.forEach((c, i) => {
  test(`$'…' : identique à bash (${i + 1}) ${c.src.slice(0, 60).replace(/\n/g, ' ')}`, async () => {
    const r = await (await monde()).lancer(c.src);
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('$\'…\' : decoderAnsiC', () => {
  assert.equal(decoderAnsiC('a\\tb\\n'), 'a\tb\n');
  assert.equal(decoderAnsiC('\\x41\\101\\u00e9\\U0001F600'), 'AAé\u{1F600}');
  assert.equal(decoderAnsiC('\\xc3\\xa9'), 'é', 'des octets UTF-8 se recomposent');
  assert.equal(decoderAnsiC('\\e[0m\\a\\b\\f\\v\\r'), '\x1b[0m\x07\b\f\v\r');
  assert.equal(decoderAnsiC('\\\\ \\\' \\" \\?'), '\\ \' " ?');
  assert.equal(decoderAnsiC('\\cA\\c['), '\x01\x1b');
  assert.equal(decoderAnsiC('av\\0ap'), 'av', 'un \\0 coupe la chaîne');
  assert.equal(decoderAnsiC('\\q\\z\\x\\u'), '\\q\\z\\x\\u', 'séquence inconnue : gardée telle quelle');
  assert.equal(decoderAnsiC('fin\\'), 'fin\\');
});

test('$\'…\' : un guillemet non fermé attend la suite, et il n\'est jamais découpé ni développé', async () => {
  assert.equal(analyserScript("echo $'abc").erreur?.incomplet, true);
  assert.equal(analyserScript("echo $'a\\'").erreur?.incomplet, true, "l'apostrophe échappée ne ferme pas");
  const m = await monde();
  assert.equal((await m.lancer("x=1; echo $'$x `no` *' ; echo $'a  b' | cat")).sortie, '$x `no` *\na  b\n');
  assert.equal((await m.lancer("echo \"$'a'\" '$'\"'x'\"")).sortie, "$'a' $'x'\n");
  assert.equal((await m.lancer("echo $(echo $'q\\'q')")).sortie, "q'q\n");
});
