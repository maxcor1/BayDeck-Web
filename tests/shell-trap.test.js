// PIPESTATUS, FUNCNAME, BASH_VERSION, BASH_SOURCE et trap (ERR, RETURN, EXIT, signaux envoyés au shell lui-même) :
// cas relevés avec le VRAI bash 5.3 exécuté avec « bash -c » (LC_ALL=C) : { src, sortie, code }, plus des tests propres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-trap-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}
const bashC = (src) => `bash -c '${src.replace(/'/g, "'\\''")}'`;

cas.forEach((c, i) => {
  test(`trap : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(bashC(c.src));
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('trap : erreurs claires en anglais et en français (signal inconnu, option inconnue, DEBUG)', async () => {
  const en = await monde(terminalEn); const fr = await monde(terminalFr);
  const a = await en.lancer('trap x NOPE; echo "c=$?"; trap -x; echo "c=$?"; trap "echo d" DEBUG; echo "c=$?"');
  assert.equal(a.sortie, 'c=1\nc=2\nc=1\n');
  assert.match(a.erreur, /trap: NOPE: invalid signal specification/);
  assert.match(a.erreur, /trap: usage: trap \[-Plp\]/);
  assert.match(a.erreur, /only EXIT is supported/);
  const b = await fr.lancer('trap x NOPE');
  assert.match(b.erreur, /spécification de signal invalide/);
  en.sh.fermer(); fr.sh.fermer();
});

test('trap : au clavier, « kill -INT $$ » et « kill -TERM $$ » ne ferment pas le terminal ; « kill -HUP $$ » oui', async () => {
  const m = await monde();
  const a = await m.lancer('kill -INT $$; kill -TERM $$; echo vivant', { interactif: true });
  assert.equal(a.sortie, 'vivant\n');
  const b = await m.lancer('kill -HUP $$; echo mort', { interactif: true });
  assert.equal(b.sortie, '');
  assert.equal(b.code, 129);
  m.sh.fermer();
});

test('trap : un piège posé au clavier reste pour les lignes suivantes, et « trap - » le retire', async () => {
  const m = await monde();
  await m.lancer('trap "echo piège" USR1');
  assert.equal((await m.lancer('kill -USR1 $$; echo suite', { interactif: true })).sortie, 'piège\nsuite\n');
  await m.lancer('trap - USR1');
  assert.equal((await m.lancer('trap -p', { interactif: true })).sortie, '');
  m.sh.fermer();
});

test('PIPESTATUS et FUNCNAME : une affectation, un tableau recopié et une récursion', async () => {
  const m = await monde();
  const r = await m.lancer('false | true | false; r=("${PIPESTATUS[@]}"); echo "${r[@]} ${#r[@]}"; f() { [ $1 -gt 0 ] && f $(($1 - 1)) || echo "${#FUNCNAME[@]}"; }; f 4');
  assert.equal(r.sortie, '1 0 1 3\n5\n');
  m.sh.fermer();
});

test('FUNCNAME et BASH_SOURCE : les fichiers lus par « bash fichier » et « source » donnent « main » et le nom du fichier', async () => {
  const m = await monde();
  await m.d.ecrire('/p/e1.sh', 'f() { echo "f: [${BASH_SOURCE[@]}] [${FUNCNAME[@]}]"; }\necho "top: [${BASH_SOURCE[@]}]"\nf\nsource ./e2.sh\ng\n[[ "${BASH_SOURCE[0]}" == "$0" ]] && echo main-guard\n');
  await m.d.ecrire('/p/e2.sh', 'echo "e2 top: [${BASH_SOURCE[@]}]"\ng() { echo "g: [${BASH_SOURCE[@]}] [${FUNCNAME[@]}]"; f; }\n[[ "${BASH_SOURCE[0]}" == "$0" ]] || echo sourced\n');
  const r = await m.lancer('bash e1.sh');
  assert.equal(r.sortie, 'top: [e1.sh]\nf: [e1.sh e1.sh] [f main]\ne2 top: [./e2.sh e1.sh]\nsourced\ng: [./e2.sh e1.sh] [g main]\nf: [e1.sh ./e2.sh e1.sh] [f g main]\nmain-guard\n');
  m.sh.fermer();
});

test('trap et kill : l\'aide les décrit dans les deux langues', async () => {
  for (const t of [terminalFr, terminalEn]) {
    const m = await monde(t);
    assert.match((await m.lancer('help')).sortie, /\n  trap \[-lp\]/);
    m.sh.fermer();
  }
});
