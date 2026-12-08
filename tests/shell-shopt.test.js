// shopt et les motifs étendus : cas relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }, plus des tests propres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { motifEtendu } from '../js/shell-motif.js';
import { analyserScript } from '../js/shell-analyse.js';

const cas = JSON.parse(readFileSync(new URL('./shell-shopt-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false, variablesDepart: { LC_ALL: 'C.UTF-8' } }); // cas relevés avec le vrai bash en LC_ALL=C.UTF-8
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}

cas.forEach((c, i) => {
  test(`shopt : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('shopt : erreurs claires en anglais et en français (nom inconnu, option inconnue, -s et -u ensemble)', async () => {
  const en = await monde(terminalEn); const fr = await monde(terminalFr);
  const a = await en.lancer('shopt -s nope; echo "c=$?"; shopt -x; echo "c=$?"; shopt -s -u extglob; echo "c=$?"; set -o nope; echo "c=$?"');
  assert.equal(a.sortie, 'c=1\nc=2\nc=1\nc=2\n');
  assert.match(a.erreur, /shopt: nope: invalid shell option name/);
  assert.match(a.erreur, /shopt: usage: shopt \[-pqsu\]/);
  assert.match(a.erreur, /cannot set and unset shell options simultaneously/);
  const b = await fr.lancer('shopt -s nope');
  assert.match(b.erreur, /nom d’option du shell invalide/);
  en.sh.fermer(); fr.sh.fermer();
});

test('failglob : le message dit quel motif ne correspond à rien, en anglais et en français', async () => {
  const en = await monde(terminalEn); const fr = await monde(terminalFr);
  assert.match((await en.lancer('shopt -s failglob; echo *.zz; echo suite')).erreur, /no match: \*\.zz/);
  const b = await fr.lancer('shopt -s failglob; echo *.zz; echo suite');
  assert.match(b.erreur, /pas de correspondance : \*\.zz/);
  assert.equal(b.sortie, '');
  en.sh.fermer(); fr.sh.fermer();
});

test('extglob : un groupe jamais fermé laisse le terminal attendre la suite, une parenthèse isolée reste une erreur', async () => {
  assert.equal(analyserScript('echo @(a|b').erreur?.incomplet, true);
  assert.equal(analyserScript('echo @(a|b)').erreur, undefined);
  assert.equal(analyserScript('echo a(b)').erreur?.incomplet, false);
});

test('extglob : la correspondance est bornée, un motif vicieux ne gèle pas la page', () => {
  const m = motifEtendu('*(a|aa)*(a|aa)*(a|aa)*(a|aa)c');
  const debut = Date.now();
  assert.equal(m.test('a'.repeat(60)), false);
  assert.ok(Date.now() - debut < 3000);
  assert.equal(motifEtendu('!(a|b)').test('c'), true);
  assert.equal(motifEtendu('*', { segment: true }).test('a/x'), false); // dans un nom de fichier, « * » et « !(…) » ne franchissent pas un « / »
  assert.equal(motifEtendu('!(z)', { segment: true }).test('a/x'), false);
  assert.equal(motifEtendu('!(z)').test('a/x'), true);
});

test('shopt : les options appartiennent au shell qui les change (sous-shell, fonction, tâche de fond)', async () => {
  const m = await monde();
  const r = await m.lancer('(shopt -s nullglob); shopt nullglob; f() { shopt -s extglob; }; f; shopt extglob; shopt -u extglob; shopt -q extglob; echo "q=$?"');
  assert.equal(r.sortie, 'nullglob            \toff\nextglob             \ton\nq=1\n');
  m.sh.fermer();
});

test('shopt et set -o : l\'aide les décrit dans les deux langues', async () => {
  for (const t of [terminalFr, terminalEn]) {
    const m = await monde(t);
    assert.match((await m.lancer('help')).sortie, /\n  shopt \[-pqsu\]/);
    m.sh.fermer();
  }
});
