import test from 'node:test';
import assert from 'node:assert/strict';
import { plier, scoreFlou, filtrer } from '../js/palette.js';
import { plan } from '../js/edition.js';

test('plier : minuscules sans accents', () => {
  assert.equal(plier('Thème Éteint'), 'theme eteint');
  assert.equal(plier('ÇA'), 'ca');
});

test('scoreFlou : un mot entier, un début de mot, des lettres dans l’ordre, aucun résultat', () => {
  assert.ok(scoreFlou('fichier', 'Nouveau fichier') > 0);
  assert.ok(scoreFlou('fic', 'Nouveau fichier') > scoreFlou('ich', 'Nouveau fichier'), 'début de mot meilleur qu’au milieu d’un mot');
  assert.ok(scoreFlou('nfi', 'Nouveau fichier') > 0, 'lettres dans l’ordre');
  assert.equal(scoreFlou('xyz', 'Nouveau fichier'), null);
  assert.equal(scoreFlou('ifn', 'Nouveau fichier'), null, 'l’ordre des lettres compte');
  assert.ok(scoreFlou('theme', 'Thème : Menthe') > 0, 'accents ignorés');
  assert.ok(scoreFlou('nouv fich', 'Nouveau fichier') > 0, 'plusieurs mots : chacun doit être trouvé');
  assert.equal(scoreFlou('nouv zzz', 'Nouveau fichier'), null);
  assert.equal(scoreFlou('', 'x'), 0, 'saisie vide : accepté');
});

test('filtrer : tout si vide, les meilleurs d’abord, ordre d’origine à score égal', () => {
  const e = [{ libelle: 'Aller à la ligne' }, { libelle: 'Nouveau fichier' }, { libelle: 'Fichier suivant' }, { libelle: 'Enregistrer' }];
  assert.deepEqual(filtrer('', e), e);
  assert.deepEqual(filtrer('  ', e), e);
  assert.deepEqual(filtrer('fichier', e).map((x) => x.libelle), ['Fichier suivant', 'Nouveau fichier'], 'début de libellé d’abord');
  assert.deepEqual(filtrer('zzzz', e), []);
  const idem = [{ libelle: 'ab 1' }, { libelle: 'ab 2' }];
  assert.deepEqual(filtrer('ab', idem), idem, 'ordre d’origine à score égal');
});

test('plan : Rust, JavaScript, Python, Markdown ; rien pour HTML, JSON, texte brut', () => {
  assert.deepEqual(
    plan('use x;\npub struct Point {\n}\n\nimpl Point {\n    pub async fn new() {}\n}\nfn main() {}\n', 'rs').map((p) => [p.ligne, p.titre]),
    [[2, 'struct Point'], [5, 'impl Point'], [6, 'fn new'], [8, 'fn main']],
  );
  assert.deepEqual(
    plan('export const f = (a) => 1;\nexport default function g() {}\nclass K {}\nconst x = 3;\nlet h = async x => x;\nconst v = function () {};\n// function morte() {}', 'js').map((p) => p.titre),
    ['function f', 'function g', 'class K', 'function h', 'function v'],
  );
  assert.deepEqual(plan('def f():\n  pass\nclass A:\n  def m(self):\n    pass', 'py').map((p) => p.titre), ['def f', 'class A', 'def m']);
  assert.deepEqual(
    plan('# A\n```\n# pas un titre\n```\n## B ##\n####### sept\ntexte\n#sans-espace', 'md').map((p) => [p.ligne, p.titre]),
    [[1, 'A'], [5, '  B']],
  );
  assert.deepEqual(plan('<div>class A</div>', 'html'), []);
  assert.deepEqual(plan('{"type": "x"}', 'json'), []);
  assert.deepEqual(plan('class A', null), []);
  assert.deepEqual(plan('', 'js'), []);
});
