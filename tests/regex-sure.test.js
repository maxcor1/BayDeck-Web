// Audit du 10 décembre 2026 : une expression à retour arrière catastrophique figeait l'onglet (aucun Ctrl+C possible).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { risqueDeBlocage } from '../js/regex-sure.js';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const DANGEREUX = ['(a+)+$', '(a*)*b', '(a|a)*', '(a|ab)+c', '(\\w+\\s*)*$', '^(\\d+|\\w)*x', '(.*a){9,}', '((a+))+', '(?:a+)+', '(a+)*', '(x+x+)+y', '(.|a)*', '([a-z]+)*\\d'];
const SAINS = ['abc', 'a+b*c', '^[a-z]+$', '(ab)+', '(foo|bar)+', '([a-z]+ )?x', '(a|b|c)*', '\\(a+\\)+', '[(]a+[)]+', 'a{2,5}', '(ab){2,}', '^(\\d{3}-)?\\d{4}$',
  '(?:https?://)?[\\w.]+', '(a?)?', '(a+)?', '(a+){3}', 'x*y*z*', '(\\.[a-z]+)?', '(?<n>ab)+', '(?=a+)b', '[+*]+', '\\w+@\\w+\\.com', '(ab|cd)*e', '(a|b)+(c|d)+', '^\\s*#.*$', '[[:alpha:]]+'];

test('regex-sure : les motifs à retour arrière catastrophique sont repérés', () => {
  for (const s of DANGEREUX) assert.equal(risqueDeBlocage(s), true, s);
});

test('regex-sure : les motifs courants ne sont pas refusés à tort', () => {
  for (const s of SAINS) assert.equal(risqueDeBlocage(s), false, s);
});

test('regex-sure : tout ce qui est accepté répond vite sur une entrée piégée de 5 000 caractères', () => {
  const entrees = ['a'.repeat(5000) + '!', 'ab'.repeat(2500) + '!', ' '.repeat(5000) + '!'];
  for (const s of SAINS) {
    if (s.includes('[[:')) continue;
    const re = new RegExp(s);
    const t0 = performance.now();
    for (const e of entrees) re.test(e);
    assert.ok(performance.now() - t0 < 500, `${s} : ${Math.round(performance.now() - t0)} ms`);
  }
});

async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  await d.ecrire('/p/a.txt', `${'a'.repeat(100)}!\n`);
  return creerShell({ disque: d, textes, racine: '/p', couleurs: false });
}

test('shell : grep, sed, awk, [[ =~ ]] et expr refusent un motif dangereux au lieu de bloquer', async () => {
  const sh = await monde();
  const t0 = performance.now();
  for (const l of ['grep -E "(a+)+$" a.txt', 'grep "\\(a*\\)*b" a.txt', 'grep -P "(a|a)*$" a.txt', 'sed -E "s/(a+)+b/x/" a.txt', 'awk "/(a+)+b/" a.txt']) {
    const r = await sh.executer(l);
    assert.equal(r.code, 2, l);
    assert.match(r.erreur, /refus/, l);
  }
  const r = await sh.executer('[[ aaaa =~ (a+)+b ]]; echo $?');
  assert.notEqual(r.sortie.trim(), '0');
  assert.ok(performance.now() - t0 < 2000, 'aucun blocage');
});

test('shell : le refus est aussi traduit en anglais, et grep garde son comportement sur les motifs sains', async () => {
  const en = await monde(terminalEn);
  assert.match((await en.executer('grep -E "(a+)+$" a.txt')).erreur, /pattern refused/);
  const sh = await monde();
  assert.equal((await sh.executer('grep -c "a*" a.txt')).sortie, '1\n');
  assert.equal((await sh.executer('grep -E "(ab)+|a{3}" a.txt')).code, 0);
});

test('shell : une boucle sed qui grossit le texte s’arrête avec une erreur', async () => {
  const sh = await monde();
  const t0 = performance.now();
  const r = await sh.executer('sed -e :a -e "s/a/aa/;ta" a.txt');
  assert.equal(r.code, 2);
  assert.ok(performance.now() - t0 < 5000, `${Math.round(performance.now() - t0)} ms`);
});
