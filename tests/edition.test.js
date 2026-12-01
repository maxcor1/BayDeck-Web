import test from 'node:test';
import assert from 'node:assert/strict';
import { basculerCommentaire, dupliquerLignes, deplacerLignes, supprimerLignes, fermetureAuto, effacementPaire, positionDeLigne } from '../js/edition.js';

const appliquer = (t, r) => (r ? t.slice(0, r.de) + r.par + t.slice(r.a) : t);

test('commenter : une ligne, plusieurs, indentation gardée, décommenter, lignes vides', () => {
  let t = 'a\n  b\n\nc';
  let r = basculerCommentaire(t, 0, t.length, 'js');
  assert.equal(appliquer(t, r), '// a\n//   b\n\n// c'.replace('//   b', '//   b'));
  t = '  x = 1';
  assert.equal(appliquer(t, basculerCommentaire(t, 2, 2, 'py')), '  # x = 1');
  assert.equal(appliquer('  # x = 1', basculerCommentaire('  # x = 1', 3, 3, 'py')), '  x = 1');
  assert.equal(appliquer('// a\n// b', basculerCommentaire('// a\n// b', 0, 8, 'js')), 'a\nb');
  assert.equal(appliquer('a\n// b', basculerCommentaire('a\n// b', 0, 6, 'js')), '// a\n// // b', 'mélange : on commente tout');
  assert.equal(appliquer('SELECT 1', basculerCommentaire('SELECT 1', 0, 0, 'sql')), '-- SELECT 1');
  assert.equal(basculerCommentaire('\n\n', 0, 2, 'js'), null);
  assert.equal(basculerCommentaire('a', 0, 0, 'json'), null, 'JSON n’a pas de commentaires');
  assert.equal(appliquer('a { }', basculerCommentaire('a { }', 0, 0, 'css')), '/* a { } */');
  assert.equal(appliquer('/* a { } */', basculerCommentaire('/* a { } */', 0, 0, 'css')), 'a { }');
  assert.equal(appliquer('<p>x</p>', basculerCommentaire('<p>x</p>', 0, 0, 'html')), '<!-- <p>x</p> -->');
});

test('dupliquer, déplacer, supprimer des lignes', () => {
  assert.equal(appliquer('a\nb\nc', dupliquerLignes('a\nb\nc', 2, 2)), 'a\nb\nb\nc');
  assert.equal(appliquer('a\nb\nc', dupliquerLignes('a\nb\nc', 0, 3)), 'a\nb\na\nb\nc');
  assert.equal(appliquer('a\nb\nc', deplacerLignes('a\nb\nc', 2, 2, -1)), 'b\na\nc');
  assert.equal(appliquer('a\nb\nc', deplacerLignes('a\nb\nc', 2, 2, 1)), 'a\nc\nb');
  assert.equal(deplacerLignes('a\nb', 0, 0, -1), null);
  assert.equal(deplacerLignes('a\nb', 2, 2, 1), null);
  assert.equal(appliquer('a\nb\nc', deplacerLignes('a\nb\nc', 0, 3, 1)), 'c\na\nb');
  assert.equal(appliquer('a\nb\nc', supprimerLignes('a\nb\nc', 2, 2)), 'a\nc');
  assert.equal(appliquer('a\nb\nc', supprimerLignes('a\nb\nc', 4, 4)), 'a\nb', 'dernière ligne : le retour à la ligne précédent part aussi');
  assert.equal(appliquer('seule', supprimerLignes('seule', 1, 1)), '');
});

test('fermeture automatique : ouvrants, passage sur le fermant, sélection entourée, guillemets dans un mot', () => {
  assert.deepEqual(fermetureAuto('', 0, 0, '(', 'js'), { de: 0, a: 0, par: '()', debut: 1, fin: 1 });
  assert.equal(appliquer('a()', fermetureAuto('a()', 2, 2, ')', 'js')), 'a()', 'on saute le fermant');
  assert.equal(fermetureAuto('a()', 2, 2, ')', 'js').debut, 3);
  assert.equal(fermetureAuto('', 0, 0, ')', 'js'), null, 'un fermant seul reste normal');
  assert.equal(appliquer('abc', fermetureAuto('abc', 0, 3, '"', 'js')), '"abc"');
  assert.equal(fermetureAuto('l', 1, 1, "'", 'js'), null, 'pas dans un mot');
  assert.equal(fermetureAuto('', 0, 0, "'", 'md'), null, 'apostrophe de texte');
  assert.equal(fermetureAuto('', 0, 0, '"', 'js').par, '""');
  assert.equal(fermetureAuto('mot', 0, 0, '(', 'js'), null, 'devant un mot : pas de fermant');
  assert.equal(fermetureAuto('', 0, 0, '`', 'py'), null);
  assert.equal(fermetureAuto('', 0, 0, '`', 'js').par, '``');
  assert.equal(appliquer('x""', fermetureAuto('x""', 2, 2, '"', 'js')), 'x""');
});

test('effacer une paire vide d’un coup ; aller à une ligne', () => {
  assert.deepEqual(effacementPaire('a()', 2, 2), { de: 1, a: 3, par: '', debut: 1, fin: 1 });
  assert.equal(effacementPaire('a(b)', 2, 2), null);
  assert.equal(effacementPaire('()', 0, 0), null);
  assert.equal(positionDeLigne('a\nbb\nccc', 1), 0);
  assert.equal(positionDeLigne('a\nbb\nccc', 3), 5);
  assert.equal(positionDeLigne('a\nbb', 99), 4, 'au-delà : la fin');
  assert.equal(positionDeLigne('a', 0), null);
  assert.equal(positionDeLigne('a', 1.5), null);
});

test('fermeture d’une balise : « > » après une balise ouverte écrit la fermante', async () => {
  const { fermetureBalise } = await import('../js/edition.js');
  let t = '<div class="a"';
  assert.equal(appliquer(t, fermetureBalise(t, t.length, t.length, 'html')), '<div class="a"></div>');
  const r = fermetureBalise(t, t.length, t.length, 'html');
  assert.equal(r.debut, t.length + 1, 'le curseur reste entre les deux balises');
  assert.equal(fermetureBalise('<br', 3, 3, 'html'), null, 'balise vide');
  assert.equal(appliquer('<br', fermetureBalise('<br', 3, 3, 'xml')), '<br></br>', 'XML : toute balise se ferme');
  assert.equal(fermetureBalise('<img src="a" /', 15, 15, 'html'), null, 'auto-fermante');
  assert.equal(fermetureBalise('<div>', 5, 5, 'html'), null, 'balise déjà terminée');
  assert.equal(fermetureBalise('a <', 3, 3, 'html'), null, 'pas de nom');
  assert.equal(fermetureBalise('</div', 5, 5, 'html'), null, 'fermante');
  assert.equal(fermetureBalise('x > y', 3, 3, 'html'), null, 'comparaison hors balise');
  assert.equal(fermetureBalise('<div', 4, 4, 'js'), null, 'seulement HTML et XML');
  t = '<a>';
  assert.equal(fermetureBalise(t, 1, 3, 'html'), null, 'avec une sélection : rien');
});

test('guillemets en HTML : seulement dans une balise', () => {
  assert.equal(fermetureAuto('<p>', 3, 3, '"', 'html'), null);
  assert.equal(appliquer('<a href=', fermetureAuto('<a href=', 8, 8, '"', 'html')), '<a href=""');
  assert.equal(fermetureAuto('<p>', 3, 3, "'", 'html'), null);
});

test('crochet correspondant : dans les deux sens, imbriqué, hors chaînes et commentaires', async () => {
  const { crochetCorrespondant } = await import('../js/edition.js');
  const t = 'f(a, [b, {c}])';
  assert.deepEqual(crochetCorrespondant(t, 1), { a: 1, b: 13 }, 'curseur avant « ( »');
  assert.deepEqual(crochetCorrespondant(t, 2), { a: 1, b: 13 }, 'curseur après « ( »');
  assert.deepEqual(crochetCorrespondant(t, 14), { a: 13, b: 1 }, 'curseur après « ) »');
  assert.deepEqual(crochetCorrespondant(t, 9), { a: 9, b: 11 }, 'imbriqué : { avec }');
  assert.equal(crochetCorrespondant(t, 0), null, 'ni signe devant ni derrière');
  assert.equal(crochetCorrespondant('f(a', 1), null, 'sans correspondant');
  assert.equal(crochetCorrespondant('a)', 2), null, 'fermant sans ouvrant');
  // Un « ) » dans une chaîne ne compte pas.
  const s = 'f(")")';
  assert.deepEqual(crochetCorrespondant(s, 1, [{ d: 2, f: 5, t: 'chaine' }]), { a: 1, b: 5 });
  assert.equal(crochetCorrespondant(s, 4, [{ d: 2, f: 5, t: 'chaine' }]), null, 'le signe est lui-même dans une chaîne');
  assert.deepEqual(crochetCorrespondant('(a // )\n)', 0, [{ d: 3, f: 7, t: 'commentaire' }]), { a: 0, b: 8 });
  assert.deepEqual(crochetCorrespondant('(x)', 3), { a: 2, b: 0 }, 'curseur en fin de texte');
});
