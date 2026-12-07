// BASH_COMMAND et le piège DEBUG, comparés au VRAI bash 5.3.
// tests/shell-debug-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8). Le cas « echo c & wait » n'y est pas :
// l'ordre de la sortie d'une tâche de fond par rapport à `wait` dépend de la vitesse du système chez bash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-debug-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`DEBUG / BASH_COMMAND : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('DEBUG : un piège qui boucle sur lui-même ne se relance pas (il ne se déclenche pas dans le piège)', async () => {
  const m = await monde();
  const r = await m.lancer('n=0; trap \'n=$((n+1)); echo "t$n"\' DEBUG; echo a; echo b');
  assert.equal(sortie(r), 't1\na\nt2\nb\n');
  m.sh.fermer();
});

test('DEBUG : trap -p et trap - DEBUG, y compris au clavier d\'une autre langue', async () => {
  const fr = await monde(terminalFr);
  const r = await fr.lancer('trap \'echo dbg\' DEBUG; trap -p DEBUG >/dev/null; trap - DEBUG; echo fin');
  assert.match(sortie(r), /fin\n$/);
  assert.equal((await fr.lancer('echo "[$BASH_COMMAND]"')).code, 0);
  fr.sh.fermer();
});

test('BASH_COMMAND : vide au tout début, le texte de la commande en cours ensuite', async () => {
  const m = await monde();
  const r = await m.lancer('echo "[$BASH_COMMAND]"');
  assert.equal(sortie(r), '[echo "[$BASH_COMMAND]"]\n');
  m.sh.fermer();
});
