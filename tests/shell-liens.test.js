// Droits (chmod, umask), liens (ln, readlink, realpath), ls -l / -F, find -type l / -perm, test -L / -ef… comparés aux VRAIS outils GNU.
// tests/shell-liens-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8) ; chaque cas est entouré de « { … } | cat » pour que
// ls et les autres outils se comportent comme sans terminal des deux côtés. tests/shell-chmod-cas.json : [dossier ?, mode de départ, texte, mode obtenu] relevés avec le vrai `chmod`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { analyserMode, appliquerMode, droitsTexte } from '../js/shell-chmod.js';

const cas = JSON.parse(readFileSync(new URL('./shell-liens-cas.json', import.meta.url), 'utf8'));
const casChmod = JSON.parse(readFileSync(new URL('./shell-chmod-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`liens et droits : identique à GNU (${i + 1}) ${c.src.slice(2, 80).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test(`chmod : ${casChmod.length} modes (octal et symboliques, fichiers et dossiers) identiques au vrai chmod`, () => {
  for (const [dossier, depart, texte, attendu] of casChmod) {
    const ch = analyserMode(texte);
    assert.notEqual(ch, null, texte);
    assert.equal(appliquerMode(ch, depart, dossier === 1, 0o022), attendu, `${dossier ? 'dossier' : 'fichier'} ${depart.toString(8)} + « ${texte} »`);
  }
});

test('droitsTexte : s S t T', () => {
  assert.equal(droitsTexte(0o4755), 'rwsr-xr-x');
  assert.equal(droitsTexte(0o4644), 'rwSr--r--');
  assert.equal(droitsTexte(0o1777), 'rwxrwxrwt');
  assert.equal(droitsTexte(0o1776), 'rwxrwxrwT');
  assert.equal(droitsTexte(0o2755), 'rwxr-sr-x');
});

test('un lien suivi garde le contenu de la cible ; les droits sont refusés en français aussi', async () => {
  const m = await monde(terminalFr);
  const r = await m.lancer('echo salut > f; chmod 000 f; cat f; echo "code=$?"; chmod 600 f; cat f');
  assert.match(sortie(r), /code=1\nsalut\n/);
  m.sh.fermer();
});
