import test from 'node:test';
import assert from 'node:assert/strict';
import { analyserAnsi, appliquerSgr, couleur256, presentation, trouverLiens, trouverOccurrences, STYLE_VIDE, MAX_OCCURRENCES } from '../js/ansi.js';

const E = '\u001b';

test('ansi : un texte sans séquence reste un seul morceau, retours chariot retirés', () => {
  const { morceaux } = analyserAnsi('a\r\nb\rc\u0007d\te\n');
  assert.deepEqual(morceaux.map((m) => m.texte), ['a\nbcd\te\n']);
  assert.deepEqual(analyserAnsi('').morceaux, []);
});

test('ansi : couleurs, gras, retour à la normale', () => {
  const { morceaux, style } = analyserAnsi(`avant ${E}[1;31mrouge${E}[0m après`);
  assert.deepEqual(morceaux.map((m) => m.texte), ['avant ', 'rouge', ' après']);
  assert.equal(morceaux[1].style.fg, 1);
  assert.equal(morceaux[1].style.gras, true);
  assert.deepEqual(morceaux[2].style, STYLE_VIDE);
  assert.deepEqual(style, STYLE_VIDE);
});

test('ansi : couleurs vives, fond, 256 couleurs et 24 bits', () => {
  assert.equal(appliquerSgr(STYLE_VIDE, '92').fg, 10);
  assert.equal(appliquerSgr(STYLE_VIDE, '44').bg, 4);
  assert.equal(appliquerSgr(STYLE_VIDE, '105').bg, 13);
  assert.equal(appliquerSgr(STYLE_VIDE, '38;5;9').fg, 9);
  assert.equal(appliquerSgr(STYLE_VIDE, '38;5;196').fg, 'rgb(255, 0, 0)');
  assert.equal(appliquerSgr(STYLE_VIDE, '38;5;240').fg, 'rgb(88, 88, 88)');
  assert.equal(appliquerSgr(STYLE_VIDE, '48;2;10;20;30').bg, 'rgb(10, 20, 30)');
  assert.equal(appliquerSgr(STYLE_VIDE, '38;2;300;0;0').fg, 'rgb(255, 0, 0)', 'valeurs bornées');
  assert.equal(couleur256(5), 5);
  assert.equal(couleur256(16), 'rgb(0, 0, 0)');
});

test('ansi : 39 et 49 rendent la couleur par défaut, 22 retire gras et faible', () => {
  let s = appliquerSgr(STYLE_VIDE, '31;42;1;2;4;7');
  assert.deepEqual(s, { fg: 1, bg: 2, gras: true, faible: true, souligne: true, inverse: true });
  s = appliquerSgr(s, '39;49;22;24;27');
  assert.deepEqual(s, STYLE_VIDE);
  assert.deepEqual(appliquerSgr({ ...STYLE_VIDE, fg: 3 }, ''), STYLE_VIDE, '« ESC [ m » seul remet à zéro');
});

test('ansi : le style continue d’un appel à l’autre ; les autres séquences sont retirées', () => {
  const a = analyserAnsi(`${E}[32mvert`);
  const b = analyserAnsi(`encore${E}[2J${E}[H${E}]0;titre\u0007${E}[0m fin`, a.style);
  assert.equal(b.morceaux[0].texte, 'encore');
  assert.equal(b.morceaux[0].style.fg, 2);
  assert.deepEqual(b.morceaux.map((m) => m.texte).join(''), 'encore fin');
});

test('ansi : une séquence coupée ou inconnue ne fait ni erreur ni texte parasite', () => {
  assert.equal(analyserAnsi(`a${E}`).morceaux.map((m) => m.texte).join(''), 'a');
  assert.equal(analyserAnsi(`a${E}[`).morceaux.map((m) => m.texte).join(''), 'a[');
  assert.equal(analyserAnsi(`a${E}[999;999;999mb`).morceaux.map((m) => m.texte).join(''), 'ab');
});

test('ansi : présentation (classes, couleurs en ligne, vidéo inverse)', () => {
  assert.deepEqual(presentation(STYLE_VIDE), { classes: [], couleur: null, fond: null });
  assert.deepEqual(presentation({ ...STYLE_VIDE, fg: 1, gras: true }).classes, ['ansi-fg-1', 'ansi-gras']);
  assert.deepEqual(presentation({ ...STYLE_VIDE, fg: 'rgb(1, 2, 3)' }), { classes: [], couleur: 'rgb(1, 2, 3)', fond: null });
  assert.deepEqual(presentation({ ...STYLE_VIDE, inverse: true }).classes, ['ansi-inverse-texte', 'ansi-inverse-fond']);
  const inv = presentation({ ...STYLE_VIDE, fg: 2, inverse: true });
  assert.deepEqual(inv.classes, ['ansi-inverse-texte', 'ansi-bg-2'], 'le texte et le fond sont échangés');
});

test('liens : adresses http(s), sans ponctuation finale ni parenthèse fermante', () => {
  const t = 'Voir https://exemple.org/a?b=1, puis (http://localhost:8080/x). Et https://x.io. Pas ftp://x.org ni javascript:alert(1) ni https://';
  assert.deepEqual(trouverLiens(t).map((l) => l.url), ['https://exemple.org/a?b=1', 'http://localhost:8080/x', 'https://x.io']);
  for (const l of trouverLiens(t)) assert.equal(t.slice(l.debut, l.fin), l.url);
  assert.deepEqual(trouverLiens('rien ici'), []);
});

test('recherche : occurrences sans tenir compte de la casse, qui ne se chevauchent pas', () => {
  assert.deepEqual(trouverOccurrences('Abc abc ABC', 'abc'), [0, 4, 8]);
  assert.deepEqual(trouverOccurrences('aaaa', 'aa'), [0, 2]);
  assert.deepEqual(trouverOccurrences('abc', ''), []);
  assert.deepEqual(trouverOccurrences('abc', 'xyz'), []);
  assert.equal(trouverOccurrences('a'.repeat(10000), 'a').length, MAX_OCCURRENCES, 'plafonné');
});
