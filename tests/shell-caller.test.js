// caller et la pile d'appels (FUNCNAME, BASH_LINENO, BASH_SOURCE), comparés au VRAI bash 5.3.
// tests/shell-caller-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8). Deux cas qui montrent le nom du shell en haut de pile
// (« bash » avec bash -c) ne sont pas dans le fichier : au terminal de DevStation, comme un bash interactif, c'est NULL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-caller-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`caller : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('caller : hors fonction code 1 sans rien dire ; dans une fonction : ligne et NULL au niveau du terminal', async () => {
  const m = await monde();
  const r1 = await m.lancer('caller; echo "code=$?"');
  assert.equal(sortie(r1), 'code=1\n');
  const r2 = await m.lancer('f() { caller; }\nf');
  assert.equal(sortie(r2), '2 NULL\n', 'appelée à la ligne 2, au niveau du terminal (pas de fichier source : NULL, comme un bash interactif)');
  m.sh.fermer();
});

test('caller : option ou nombre invalide → message dans la langue + usage, code 2', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('f() { caller -z; }; f');
  assert.equal(r1.code, 2);
  assert.match(erreur(r1), /caller : option invalide : « -z »/);
  assert.match(erreur(r1), /usage: caller \[expr\]/);
  const r2 = await fr.lancer('f() { caller abc; }; f');
  assert.equal(r2.code, 2);
  assert.match(erreur(r2), /abc/);
  fr.sh.fermer();
});

test('FUNCNAME : caché en dehors d\'une vraie fonction, visible dedans ; BASH_LINENO=(0) au niveau principal d\'un script', async () => {
  const m = await monde();
  await m.lancer("printf 'echo \"[${FUNCNAME[@]}][${BASH_LINENO[@]}]\"\\nf() { echo \"[${FUNCNAME[@]}][${BASH_LINENO[@]}]\"; }\\nf\\n' > s.sh");
  const r = await m.lancer('bash s.sh; source ./s.sh');
  assert.equal(sortie(r), '[][0]\n[f main][3 0]\n[][1]\n[f source][3 1]\n');
  m.sh.fermer();
});

test('caller : l\'aide existe dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.caller, /caller \[n\]/);
  assert.match(terminalEn.aide.commandes.caller, /caller \[n\]/);
});
