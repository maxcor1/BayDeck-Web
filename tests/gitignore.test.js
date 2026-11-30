import test from 'node:test';
import assert from 'node:assert/strict';
import { creerIgnoreur } from '../js/gitignore.js';

const ignore = (texte, dossier = '') => creerIgnoreur([{ dossier, texte }]);

test('gitignore : noms simples, commentaires, lignes vides', () => {
  const i = ignore('# un commentaire\n\nnode_modules\n*.log\n');
  assert.equal(i('node_modules', true), true);
  assert.equal(i('src/node_modules/x.js'), true, 'à n’importe quelle profondeur');
  assert.equal(i('debug.log'), true);
  assert.equal(i('src/a/debug.log'), true);
  assert.equal(i('debug.logs'), false);
  assert.equal(i('src/main.js'), false);
});

test('gitignore : « / » final = dossiers seulement ; « / » au début = relatif à la racine', () => {
  const i = ignore('build/\n/dist\ndocs/*.tmp\n');
  assert.equal(i('build', true), true);
  assert.equal(i('build', false), false, 'un FICHIER nommé build n’est pas ignoré');
  assert.equal(i('build/a.js'), true, 'le contenu d’un dossier ignoré l’est aussi');
  assert.equal(i('dist', true), true);
  assert.equal(i('src/dist', true), false, '« /dist » ne vaut qu’à la racine');
  assert.equal(i('docs/a.tmp'), true);
  assert.equal(i('docs/sous/a.tmp'), false, '« * » ne traverse pas les dossiers');
});

test('gitignore : négation, joker ?, classes, **', () => {
  const i = ignore('*.log\n!garde.log\nfichier?.txt\nv[0-9].js\nv[!0-9].js\n**/cache\nout/**\na/**/b\n');
  assert.equal(i('x.log'), true);
  assert.equal(i('garde.log'), false);
  assert.equal(i('fichier1.txt'), true);
  assert.equal(i('fichier10.txt'), false);
  assert.equal(i('v3.js'), true);
  assert.equal(i('vx.js'), true);
  assert.equal(i('cache', true), true);
  assert.equal(i('x/y/cache', true), true);
  assert.equal(i('out/a.txt'), true);
  assert.equal(i('a/b'), true);
  assert.equal(i('a/x/y/b'), true);
  assert.equal(i('c/b'), false);
});

test('gitignore : on ne peut pas réinclure ce qui est dans un dossier ignoré (comme Git)', () => {
  const i = ignore('build/\n!build/garde.txt\n');
  assert.equal(i('build/garde.txt'), true);
});

test('gitignore : un .gitignore imbriqué ne vaut que pour son dossier', () => {
  const i = creerIgnoreur([{ dossier: '', texte: '*.tmp\n' }, { dossier: 'src', texte: 'secret.js\n!a.tmp\n' }]);
  assert.equal(i('src/secret.js'), true);
  assert.equal(i('secret.js'), false);
  assert.equal(i('src/a.tmp'), false, 'le fichier plus profond a le dernier mot');
  assert.equal(i('b.tmp'), true);
});

test('gitignore : échappements et motifs étranges ne plantent pas', () => {
  const i = ignore('\\#fichier\n\\!x\n[abc\n(a+b)\n**\n*\n');
  assert.equal(typeof i('quelque/chose'), 'boolean');
  assert.equal(creerIgnoreur([{ dossier: '', texte: '\\#fichier\n' }])('#fichier'), true);
  assert.equal(creerIgnoreur([{ dossier: '', texte: '(a+b)\n' }])('(a+b)'), true);
  assert.equal(creerIgnoreur([{ dossier: '', texte: '' }])('rien'), false);
});
