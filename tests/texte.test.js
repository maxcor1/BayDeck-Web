import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITE_EDITION, decoder, encoder, positionCurseur, nombreDeLignes, debutDeLigne, finDeLigneDe,
  detecterIndentation, indentationDeLigne, indenter, desindenter, entree, appliquer,
} from '../js/texte.js';

const octets = (t) => new TextEncoder().encode(t);

test('decoder : texte UTF-8 simple, accents et émojis', () => {
  const r = decoder(octets('héllo ✓ 😀\nligne 2\n'));
  assert.equal(r.binaire, false);
  assert.equal(r.texte, 'héllo ✓ 😀\nligne 2\n');
  assert.equal(r.finDeLigne, 'lf');
  assert.equal(r.bom, false);
  assert.equal(r.mixte, false);
});

test('decoder : un fichier vide est un texte vide', () => {
  const r = decoder(new Uint8Array(0));
  assert.deepEqual([r.binaire, r.texte, r.finDeLigne], [false, '', 'lf']);
});

test('decoder : CRLF reconnu et normalisé en \\n ; encoder le remet', () => {
  const brut = 'a\r\nb\r\nc';
  const r = decoder(octets(brut));
  assert.equal(r.finDeLigne, 'crlf');
  assert.equal(r.texte, 'a\nb\nc');
  assert.equal(r.mixte, false);
  assert.deepEqual(encoder(r.texte, r), octets(brut), 'aller-retour exact');
});

test('decoder : fins de ligne mélangées → majorité, signalé « mixte »', () => {
  const r = decoder(octets('a\r\nb\r\nc\nd'));
  assert.equal(r.finDeLigne, 'crlf');
  assert.equal(r.mixte, true);
  assert.equal(r.texte, 'a\nb\nc\nd');
  const r2 = decoder(octets('a\nb\nc\r\nd'));
  assert.equal(r2.finDeLigne, 'lf');
  assert.equal(r2.mixte, true);
  const ancienMac = decoder(octets('a\rb\rc'));
  assert.equal(ancienMac.texte, 'a\nb\nc', 'les « \\r » seuls deviennent des « \\n »');
});

test('decoder : BOM UTF-8 retiré et mémorisé ; encoder le remet', () => {
  const brut = new Uint8Array([0xef, 0xbb, 0xbf, ...octets('bonjour')]);
  const r = decoder(brut);
  assert.equal(r.texte, 'bonjour');
  assert.equal(r.bom, true);
  assert.deepEqual(encoder(r.texte, r), brut);
  assert.deepEqual(encoder('x', { bom: false }), octets('x'));
});

test('decoder : binaire (octet nul), UTF-8 invalide, trop gros', () => {
  assert.deepEqual(decoder(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0])), { binaire: true, raison: 'binaire' });
  assert.equal(decoder(new Uint8Array([0x66, 0xff, 0xfe, 0x6f])).raison, 'encodage', 'Latin-1 / octets invalides');
  assert.equal(decoder(new Uint8Array([0xc3])).raison, 'encodage', 'séquence UTF-8 coupée');
  const gros = decoder(new Uint8Array(LIMITE_EDITION + 1).fill(97));
  assert.equal(gros.raison, 'trop-gros');
  assert.equal(gros.taille, LIMITE_EDITION + 1);
  assert.equal(decoder(new Uint8Array(LIMITE_EDITION).fill(97)).binaire, false, 'pile à la limite : accepté');
  assert.equal(decoder(new Uint8Array(10).fill(97), 5).raison, 'trop-gros', 'limite personnalisée');
});

test('decoder : un octet nul tout au bout d’un gros fichier n’est pas cherché (seul le début compte)', () => {
  const o = new Uint8Array(20000).fill(97);
  o[19999] = 0;
  assert.equal(decoder(o).binaire, false);
  o[100] = 0;
  assert.equal(decoder(o).binaire, true);
});

test('encoder : \\n devient \\r\\n seulement en mode crlf', () => {
  assert.deepEqual(encoder('a\nb', { finDeLigne: 'crlf' }), octets('a\r\nb'));
  assert.deepEqual(encoder('a\nb', { finDeLigne: 'lf' }), octets('a\nb'));
  assert.deepEqual(encoder('é', {}), octets('é'));
});

test('positionCurseur : lignes et colonnes à partir de 1', () => {
  const t = 'abc\nde\n\nfin';
  assert.deepEqual(positionCurseur(t, 0), { ligne: 1, colonne: 1 });
  assert.deepEqual(positionCurseur(t, 3), { ligne: 1, colonne: 4 }, 'juste avant le \\n');
  assert.deepEqual(positionCurseur(t, 4), { ligne: 2, colonne: 1 });
  assert.deepEqual(positionCurseur(t, 7), { ligne: 3, colonne: 1 }, 'ligne vide');
  assert.deepEqual(positionCurseur(t, 8), { ligne: 4, colonne: 1 });
  assert.deepEqual(positionCurseur(t, t.length), { ligne: 4, colonne: 4 });
  assert.deepEqual(positionCurseur(t, -5), { ligne: 1, colonne: 1 }, 'hors limites : ramené');
  assert.deepEqual(positionCurseur(t, 999), { ligne: 4, colonne: 4 });
  assert.deepEqual(positionCurseur('', 0), { ligne: 1, colonne: 1 });
});

test('nombreDeLignes, debutDeLigne, finDeLigneDe', () => {
  assert.equal(nombreDeLignes(''), 1);
  assert.equal(nombreDeLignes('a'), 1);
  assert.equal(nombreDeLignes('a\n'), 2);
  assert.equal(nombreDeLignes('a\nb\nc'), 3);
  const t = 'ab\ncde\nf';
  assert.equal(debutDeLigne(t, 0), 0);
  assert.equal(debutDeLigne(t, 2), 0);
  assert.equal(debutDeLigne(t, 3), 3);
  assert.equal(debutDeLigne(t, 5), 3);
  assert.equal(finDeLigneDe(t, 3), 6);
  assert.equal(finDeLigneDe(t, 7), 8);
});

test('detecterIndentation : tabulations, 2 / 4 espaces, défaut', () => {
  assert.equal(detecterIndentation('a\n\tb\n\t\tc\n'), '\t');
  assert.equal(detecterIndentation('a\n  b\n    c\n  d\n'), '  ');
  assert.equal(detecterIndentation('a\n    b\n        c\n    d\n'), '    ');
  assert.equal(detecterIndentation('pas indenté\nrien\n'), '  ', 'rien d’indenté : 2 espaces');
  assert.equal(detecterIndentation(''), '  ');
  assert.equal(detecterIndentation('a\n\tb\n  c\n\td\n'), '\t', 'majorité de tabulations');
  assert.equal(detecterIndentation('a\n   b\n'), '   ', '3 espaces');
});

test('indentationDeLigne', () => {
  assert.equal(indentationDeLigne('  \tx\ny', 4), '  \t');
  assert.equal(indentationDeLigne('  x\n    y', 7), '    ');
  assert.equal(indentationDeLigne('x', 0), '');
});

test('indenter sans sélection : jusqu’au prochain taquet (espaces) ou une tabulation', () => {
  assert.equal(appliquer('ab', indenter('ab', 2, 2, '  ')), 'ab  ');
  assert.equal(appliquer('a', indenter('a', 1, 1, '    ')), 'a   ', 'colonne 1 → 3 espaces pour atteindre 4');
  assert.equal(appliquer('abcd', indenter('abcd', 4, 4, '    ')), 'abcd    ');
  const r = indenter('x', 1, 1, '\t');
  assert.equal(appliquer('x', r), 'x\t');
  assert.deepEqual([r.debut, r.fin], [2, 2]);
});

test('indenter une sélection de plusieurs lignes', () => {
  const t = 'a\nb\nc';
  const r = indenter(t, 0, 5, '  ');
  assert.equal(appliquer(t, r), '  a\n  b\n  c');
  assert.deepEqual([r.debut, r.fin], [2, 11], 'la sélection garde les mêmes caractères');
  // Sélection au milieu de la 1re et de la 2e ligne seulement.
  const r2 = indenter('abc\ndef\nghi', 1, 5, '  ');
  assert.equal(appliquer('abc\ndef\nghi', r2), '  abc\n  def\nghi');
  assert.deepEqual([r2.debut, r2.fin], [3, 9]);
});

test('indenter : une sélection qui finit en début de ligne ne touche pas cette ligne ; les lignes vides restent vides', () => {
  const t = 'a\nb\nc';
  const r = indenter(t, 0, 4, '  '); // « a\nb\n » : finit au début de « c »
  assert.equal(appliquer(t, r), '  a\n  b\nc');
  const v = 'a\n\nb';
  assert.equal(appliquer(v, indenter(v, 0, 4, '  ')), '  a\n\n  b', 'pas d’espaces sur la ligne vide');
});

test('desindenter : retire une indentation, sans toucher les lignes qui n’en ont pas', () => {
  const t = '    a\n  b\nc\n\td';
  const r = desindenter(t, 0, t.length, '  ');
  assert.equal(appliquer(t, r), '  a\nb\nc\nd');
  assert.equal(desindenter('abc', 0, 3, '  '), null, 'rien à retirer');
  const un = desindenter('  ab', 4, 4, '  ');
  assert.equal(appliquer('  ab', un), 'ab');
  assert.deepEqual([un.debut, un.fin], [2, 2]);
  // Le curseur ne passe jamais avant le début de sa ligne.
  const bord = desindenter('x\n  y', 3, 3, '    ');
  assert.equal(appliquer('x\n  y', bord), 'x\ny');
  assert.equal(bord.debut, 2);
  // Tabulations.
  assert.equal(appliquer('\ta\n\t\tb', desindenter('\ta\n\t\tb', 0, 6, '\t')), 'a\n\tb');
});

test('indenter puis désindenter ramènent le texte d’origine', () => {
  const t = 'un\ndeux\n\ntrois';
  for (const unite of ['  ', '    ', '\t']) {
    const i = indenter(t, 0, t.length, unite);
    const indente = appliquer(t, i);
    const d = desindenter(indente, i.debut, i.fin, unite);
    assert.equal(appliquer(indente, d), t, JSON.stringify(unite));
  }
});

test('entree : garde l’indentation de la ligne', () => {
  const t = '  abc';
  const r = entree(t, 5, 5, '  ');
  assert.equal(appliquer(t, r), '  abc\n  ');
  assert.deepEqual([r.debut, r.fin], [8, 8]);
  assert.equal(appliquer('\tx', entree('\tx', 2, 2, '\t')), '\tx\n\t');
  assert.equal(appliquer('', entree('', 0, 0, '  ')), '\n');
});

test('entree : un niveau de plus après { [ ( ; la fermeture passe sur sa ligne entre deux signes d’une paire', () => {
  assert.equal(appliquer('if (x) {', entree('if (x) {', 8, 8, '  ')), 'if (x) {\n  ');
  assert.equal(appliquer('  a = [', entree('  a = [', 7, 7, '  ')), '  a = [\n    ');
  const t = '  f() {}';
  const r = entree(t, 7, 7, '  '); // entre { et }
  assert.equal(appliquer(t, r), '  f() {\n    \n  }');
  assert.equal(r.debut, 7 + 1 + 4, 'le curseur est sur la ligne du milieu, indentée');
  assert.equal(appliquer('a(', entree('a(', 2, 2, '  ')), 'a(\n  ');
  assert.equal(appliquer('x {  ', entree('x {  ', 5, 5, '  ')), 'x {  \n  ', 'espaces après l’accolade ignorés');
});

test('entree : remplace la sélection', () => {
  const t = 'abcdef';
  const r = entree(t, 2, 4, '  ');
  assert.equal(appliquer(t, r), 'ab\nef');
});

test('entree : Python et YAML ouvrent un bloc après « : »', () => {
  assert.equal(appliquer('if x:', entree('if x:', 5, 5, '    ', 'py')), 'if x:\n    ');
  assert.equal(appliquer('  def f():', entree('  def f():', 10, 10, '  ', 'py')), '  def f():\n    ');
  assert.equal(appliquer('a = {', entree('a = {', 5, 5, '    ', 'py')), 'a = {\n', 'sans « : » ni délimiteur : seulement l’indentation de la ligne');
  assert.equal(appliquer('cle:', entree('cle:', 4, 4, '  ', 'yaml')), 'cle:\n  ');
  assert.equal(appliquer('x = 1', entree('x = 1', 5, 5, '  ', 'py')), 'x = 1\n');
});

test('entree : HTML, un cran après une balise ouvrante, et le contenu entre <div> et </div> sur sa ligne', () => {
  assert.equal(appliquer('<ul>', entree('<ul>', 4, 4, '  ', 'html')), '<ul>\n  ');
  assert.equal(appliquer('<br>', entree('<br>', 4, 4, '  ', 'html')), '<br>\n', 'balise vide : pas de cran');
  assert.equal(appliquer('</div>', entree('</div>', 6, 6, '  ', 'html')), '</div>\n', 'balise fermante : pas de cran');
  assert.equal(appliquer('<a href="x" />', entree('<a href="x" />', 14, 14, '  ', 'xml')), '<a href="x" />\n');
  const t = '  <div></div>';
  const r = entree(t, 7, 7, '  ', 'html');
  assert.equal(appliquer(t, r), '  <div>\n    \n  </div>');
  assert.equal(r.debut, 7 + 1 + 4, 'curseur sur la ligne du milieu');
  assert.equal(appliquer('<br>', entree('<br>', 4, 4, '  ', 'xml')), '<br>\n  ', 'en XML toute balise ouvrante ouvre un bloc');
});

test('entree : Markdown continue une liste, numérote, et termine la liste sur un élément vide', () => {
  assert.equal(appliquer('- un', entree('- un', 4, 4, '  ', 'md')), '- un\n- ');
  assert.equal(appliquer('  * deux', entree('  * deux', 8, 8, '  ', 'md')), '  * deux\n  * ');
  assert.equal(appliquer('9. neuf', entree('9. neuf', 7, 7, '  ', 'md')), '9. neuf\n10. ');
  assert.equal(appliquer('1) a', entree('1) a', 4, 4, '  ', 'md')), '1) a\n2) ');
  assert.equal(appliquer('a\n- ', entree('a\n- ', 4, 4, '  ', 'md')), 'a\n', 'élément vide : le marqueur disparaît');
  assert.equal(appliquer('texte', entree('texte', 5, 5, '  ', 'md')), 'texte\n');
  assert.equal(appliquer('-tiret', entree('-tiret', 6, 6, '  ', 'md')), '-tiret\n', 'sans espace : pas une liste');
});

test('entree : Ruby et Lua ouvrent un bloc après def, do, then, function', () => {
  assert.equal(appliquer('def f', entree('def f', 5, 5, '  ', 'rb')), 'def f\n  ');
  assert.equal(appliquer('items.each do |x|', entree('items.each do |x|', 17, 17, '  ', 'rb')), 'items.each do |x|\n  ');
  assert.equal(appliquer('x = 1', entree('x = 1', 5, 5, '  ', 'rb')), 'x = 1\n');
  assert.equal(appliquer('if a then', entree('if a then', 9, 9, '  ', 'lua')), 'if a then\n  ');
  assert.equal(appliquer('local function f()', entree('local function f()', 18, 18, '  ', 'lua')), 'local function f()\n  ');
});
