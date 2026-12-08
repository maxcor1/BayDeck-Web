// find : comparaison avec le VRAI find (GNU findutils, LC_ALL=C) sur un petit arbre, puis cas particuliers.
// tests/shell-find-cas.json : { src, sortie, code } relevés avec `bash -c` dans un dossier réel contenant l'arbre de tests/shell-find-arbre.json
// (les sorties sont triées avec `sort` : l'ordre du vrai find suit le disque et n'est pas défini).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { motifFindVersRegex } from '../js/shell-find.js';

const lire = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const arbre = lire('./shell-find-arbre.json');
const cas = lire('./shell-find-cas.json');

async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  for (const [n, c] of Object.entries(arbre)) {
    if (n.endsWith('/')) { await d.creerDossier(`/p/${n.slice(0, -1)}`); continue; }
    const parent = `/p/${n}`.replace(/\/[^/]*$/, '');
    if (!d.existe(parent)) await d.creerDossier(parent);
    await d.ecrire(`/p/${n}`, c);
  }
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { d, sh, lancer: (l) => sh.executer(l) };
}

cas.forEach((c, i) => {
  test(`find : identique au vrai find (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('find : motifs (* traverse les /, [] , \\, classes niées)', () => {
  assert.equal(motifFindVersRegex('./src/*').test('./src/deep/z.js'), true);
  assert.equal(motifFindVersRegex('[!a]x').test('bx'), true);
  assert.equal(motifFindVersRegex('[!a]x').test('ax'), false);
  assert.equal(motifFindVersRegex('a\\*').test('a*'), true);
  assert.equal(motifFindVersRegex('a\\*').test('ab'), false);
  assert.equal(motifFindVersRegex('A?.JS', true).test('ab.js'), true);
});

test('find : messages d\'erreur de l\'expression (FR et EN)', async () => {
  const m = await monde();
  for (const [l, re] of [['find . -type x', /Argument inconnu pour -type/], ['find . -name', /argument manquant pour « -name »/], ['find . -exec echo {}', /doit se terminer par/], ["find . '(' -name a", /non fermée/], ['find . -foo', /prédicat inconnu « -foo »/], ['find . -size 1x', /taille invalide/], ['find . -maxdepth x', /nombre invalide/], ['find . -newer nope', /« nope »: Aucun fichier/]]) {
    const r = await m.lancer(l);
    assert.equal(r.code, 1, l); assert.match(r.erreur, re, l); assert.doesNotMatch(r.erreur, /find : find/, l);
    assert.equal(r.sortie, '', `${l} : rien n'est affiché si l'expression est fausse`);
  }
  const en = await monde(terminalEn);
  assert.match((await en.lancer('find . -type x')).erreur, /Unknown argument to -type: x/);
  assert.match((await en.lancer('find . -exec echo {}')).erreur, /must end with/);
});

test('find : -exec lance les fonctions et les alias du shell, -exec + groupe, 255 = interruption propre', async () => {
  const m = await monde();
  assert.equal((await m.lancer('f() { echo "fn:$1"; }; find src -name "*.md" -exec f {} \\;')).sortie, 'fn:src/deep/y.md\n');
  assert.equal((await m.lancer('find src -type f -exec echo {} +')).sortie, 'src/deep/y.md src/deep/z.js src/m.js src/n.txt\n');
  const r = await m.lancer('find . -name "*.txt" -exec false {} +; echo "code=$?"');
  assert.equal(r.sortie, 'code=1\n');
  assert.equal((await m.lancer('find . -name "*.md" -exec true {} \\; -print')).sortie, './src/deep/y.md\n');
  assert.equal((await m.lancer('find . -name "*.md" -exec false {} \\; -print')).sortie, '');
  assert.equal((await m.lancer('find . -name nomatch -exec echo x {} +')).sortie, '', 'aucun fichier : -exec + ne lance rien');
});

test('find : -delete (jamais le dossier courant ni la racine, jamais un dossier plein), -prune, -quit', async () => {
  const m = await monde();
  assert.equal((await m.lancer('find src -name "*.js" -delete; find src | sort')).sortie, 'src\nsrc/deep\nsrc/deep/y.md\nsrc/n.txt\n');
  const c = await m.lancer('find . -delete; ls -A | wc -l');
  assert.equal(c.sortie, '0\n', '« find . -delete » vide le dossier mais garde « . »');
  assert.equal(c.code, 0);
  const m2 = await monde();
  const r = await m2.lancer('cd src; find ../src -delete');
  assert.match(r.erreur, /impossible de supprimer/); assert.equal(r.code, 1);
  assert.equal((await m2.lancer('pwd; ls')).sortie, '/p/src\n', 'le contenu est supprimé (-delete va du fond vers la surface), le dossier courant reste');
  assert.equal((await m2.lancer('find / -maxdepth 0 -delete')).code, 1, 'la racine est protégée');
  assert.equal((await (await monde()).lancer('find . -name "*.js" -quit')).sortie, '', '-quit est une action : pas d\'affichage implicite');
  assert.equal((await (await monde()).lancer('find . -name "*.js" -print -quit')).sortie, './b.js\n');
});
