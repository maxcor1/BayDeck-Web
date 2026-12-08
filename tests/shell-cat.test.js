// cat : options -A -b -e -E -n -s -t -T -u -v et noms longs, comparées au VRAI GNU cat 9.12.
// tests/shell-cat-cas.json : { src, sortie, code } relevés avec `bash -c` (sortie standard et code de retour, locale C).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserOptionsCat, catTexte } from '../js/shell-texte.js';

const cas = JSON.parse(readFileSync(new URL('./shell-cat-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, disque: d, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`cat : identique au vrai cat (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('cat : lecture des options (groupées, longues, abréviations, --, -)', () => {
  const o = analyserOptionsCat(['-nE', '--squeeze', 'a', '-', '--', '-n']);
  assert.deepEqual([o.n, o.E, o.s, o.b, o.T, o.v], [true, true, true, false, false, false]);
  assert.deepEqual(o.fichiers, ['a', '-', '-n']);
  const a = analyserOptionsCat(['-A']);
  assert.deepEqual([a.v, a.E, a.T], [true, true, true]);
  const b = analyserOptionsCat(['-nb']);
  assert.deepEqual([b.b, b.n], [true, false], '-b l\'emporte sur -n');
  assert.equal(analyserOptionsCat(['--number']).n, true, '--number est exact, pas ambigu avec --number-nonblank');
  assert.equal(analyserOptionsCat(['--num']).erreur, '--num', 'ambigu');
  assert.equal(analyserOptionsCat(['--sh']).erreur, '--sh', 'ambigu');
  assert.equal(analyserOptionsCat(['-z']).erreur, '-z');
  assert.equal(analyserOptionsCat(['-5']).erreur, '-5', 'un nombre n\'est pas une option de cat');
  assert.equal(analyserOptionsCat(['--']).erreur, undefined);
  assert.equal(analyserOptionsCat(['--=']).erreur, '--=');
});

test('cat : mise en forme directe (texte vide, dernière ligne sans saut, suite des numéros)', () => {
  assert.equal(catTexte('', { n: true }), '');
  assert.equal(catTexte('a\nb', { n: true }), '     1\ta\n     2\tb');
  assert.equal(catTexte('a\nb', { E: true }), 'a$\nb');
  assert.equal(catTexte('a\n\n\nb\n', { s: true }), 'a\n\nb\n');
  assert.equal(catTexte('\ta\n', { T: true }), '^Ia\n');
  assert.equal(catTexte('é\n', { v: true }), 'M-CM-)\n');
});

test('cat : option invalide → message dans la langue, code 1 (comme GNU cat), rien n\'est affiché sur la sortie', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('printf "a\\n" | cat -z');
  assert.equal(r1.code, 1);
  assert.equal(sortie(r1), '');
  assert.match(erreur(r1), /cat : option invalide -- 'z'/);
  const en = await monde(terminalEn);
  const r2 = await en.lancer('printf "a\\n" | cat --nu');
  assert.equal(r2.code, 1);
  assert.match(erreur(r2), /cat: unrecognized option '--nu'/);
  fr.sh.fermer(); en.sh.fermer();
});

test('cat : un fichier absent n\'empêche pas les autres, et la suite des numéros continue', async () => {
  const m = await monde();
  await m.lancer('printf "a\\n" > f1; printf "b\\n" > f2');
  const r = await m.lancer('cat -n f1 absent f2');
  assert.equal(sortie(r), '     1\ta\n     2\tb\n');
  assert.equal(r.code, 1);
  assert.match(erreur(r), /absent/);
  m.sh.fermer();
});

test('cat : ne modifie jamais les fichiers lus', async () => {
  const m = await monde();
  await m.lancer('printf "a\\t\\n\\n\\nb" > f');
  const avant = new TextDecoder().decode(m.disque.lire('/p/f'));
  await m.lancer('cat -A f; cat -sn f; cat -b f');
  assert.equal(new TextDecoder().decode(m.disque.lire('/p/f')), avant);
  m.sh.fermer();
});

test('cat : l\'aide donne les options dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.cat, /-AbeEnstTv/);
  assert.match(terminalEn.aide.commandes.cat, /-AbeEnstTv/);
});
