// select : comparaison avec le VRAI bash (menu en colonnes sur l'erreur standard, PS3, REPLY, fin de fichier, break/continue),
// tests/shell-select-cas.json : { src, sortie, code } relevés avec `bash -c` (les scripts redirigent 2>&1 pour comparer le menu).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserScript } from '../js/shell-analyse.js';

const cas = JSON.parse(readFileSync(new URL('./shell-select-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr, options = {}) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false, ...options });
  return { sh, lancer: (l) => sh.executer(l) };
}

cas.forEach((c, i) => {
  test(`select : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const r = await (await monde()).lancer(c.src);
    assert.equal(r.sortie + r.erreur === '' ? '' : r.segments.map((s) => s.texte).join(''), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('select : l\'analyseur (select reste un mot ordinaire ailleurs qu\'en début de commande)', async () => {
  assert.equal(analyserScript('select x in a b; do echo $x; done').erreur, undefined);
  assert.equal(analyserScript('select x in a b; do').erreur?.incomplet, true);
  assert.ok(analyserScript('select 1x in a; do :; done').erreur);
  const m = await monde();
  assert.equal((await m.lancer('echo select x in')).sortie, 'select x in\n');
});

test('select : lecture interactive (terminal) : l\'invite PS3 est affichée par le shell, la ligne tapée vient de lireLigne', async () => {
  const reponses = ['2', ''];
  const lus = [];
  const m = await monde(terminalFr, { lireLigne: async (invite) => { lus.push(invite); return reponses.length ? reponses.shift() : null; } });
  const r = await m.lancer('select x in a b; do echo "[$x]"; break; done');
  assert.equal(r.sortie, '[b]\n');
  assert.match(r.erreur, /^1\) a\n2\) b\n#\? $/);
});

test('select : COLUMNS règle le nombre de colonnes, PS3 le texte de l\'invite (FR et EN identiques)', async () => {
  for (const t of [terminalFr, terminalEn]) {
    const m = await monde(t);
    const r = await m.lancer('COLUMNS=20; PS3="? "; select x in abc def ghi jkl mno; do :; done < /dev/null');
    assert.equal(r.erreur, '1) abc\t4) jkl\n2) def\t5) mno\n3) ghi\n? ');
  }
});
