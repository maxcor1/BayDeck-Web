import test from 'node:test';
import assert from 'node:assert/strict';
import { regexPosix, echappements, formaterPrintf, tr, analyserSed, executerSed, diffNormal, diffUnifie, formaterDate, lireDate, calendrier, ErreurTexte } from '../js/shell-texte.js';

const sed = (script, entree, opts = {}) => {
  const lignes = entree.split('\n'); if (lignes.at(-1) === '') lignes.pop();
  return executerSed(analyserSed(script, opts), lignes, opts).sortie;
};

test('regex POSIX : BRE, ERE, classes, ancres et références', () => {
  assert.equal(regexPosix('a(b)c').test('a(b)c'), true, 'BRE : les parenthèses sont ordinaires');
  assert.equal(regexPosix('a\\(b\\)c').test('abc'), true, 'BRE : \\( \\) groupent');
  assert.equal(regexPosix('a+').test('a+'), true, 'BRE : + ordinaire');
  assert.equal(regexPosix('a\\+').test('aaa'), true);
  assert.equal(regexPosix('a|b', { etendu: true }).test('b'), true, 'ERE : | alterne');
  assert.equal(regexPosix('a|b').test('b'), false, 'BRE : | ordinaire');
  assert.equal(regexPosix('^[[:digit:]]\\{3\\}$').test('123'), true);
  assert.equal(regexPosix('^[[:upper:]][[:lower:]]*$').test('Bonjour'), true);
  assert.equal(regexPosix('*a').test('*a'), true, 'BRE : * au début est ordinaire');
  assert.equal(regexPosix('\\(ab\\)\\1').test('abab'), true, 'référence arrière');
  assert.equal(regexPosix('x{2}', { etendu: true }).test('xx'), true);
  assert.equal(regexPosix('a{', { etendu: true }).test('a{'), true, 'ERE : « { » qui n’est pas un intervalle est ordinaire');
  assert.equal(regexPosix('\\<mot\\>').test('un mot ici'), true);
  assert.equal(regexPosix('\\<mot\\>').test('motus'), false);
  assert.equal(regexPosix('ABC', { insensible: true }).test('abc'), true);
  assert.equal(regexPosix('a.c').test('a\nc'), false);
  assert.equal(regexPosix('1$2').test('1$2'), true, 'BRE : $ au milieu est ordinaire');
  assert.throws(() => regexPosix('[abc'), ErreurTexte);
  assert.throws(() => regexPosix('[[:nope:]]'), ErreurTexte);
});

test('echo -e et printf : échappements, formats, largeur, répétition du format', () => {
  assert.equal(echappements('a\\tb\\n\\x41\\u00e9\\0101\\e[0m').texte, 'a\tb\nAéA\u001b[0m');
  assert.deepEqual(echappements('ab\\cde'), { texte: 'ab', fin: true });
  assert.equal(formaterPrintf('%s a %d ans\n', ['Zoé', '12']), 'Zoé a 12 ans\n');
  assert.equal(formaterPrintf('%5d|%-5d|%05d|%+d\n', ['42', '42', '42', '42']), '   42|42   |00042|+42\n');
  assert.equal(formaterPrintf('%.2f %8.3f %e\n', ['3.14159', '2.5', '1234.5']), '3.14    2.500 1.234500e+03\n');
  assert.equal(formaterPrintf('%x %X %o %#x %c\n', ['255', '255', '8', '255', 'zèbre']), 'ff FF 10 0xff z\n');
  assert.equal(formaterPrintf('%s\n', ['a', 'b', 'c']), 'a\nb\nc\n', 'le format se répète');
  assert.equal(formaterPrintf('%s-%s\n', ['a']), 'a-\n', 'argument manquant : vide');
  assert.equal(formaterPrintf('%d%%\n', ['50']), '50%\n');
  assert.equal(formaterPrintf('%*d|%-*s|\n', ['4', '7', '3', 'x']), '   7|x  |\n');
  assert.equal(formaterPrintf('%b\n', ['a\\tb']), 'a\tb\n');
  assert.equal(formaterPrintf('%q\n', ['a b']), 'a\\ b\n');
  assert.equal(formaterPrintf('\\033[31mrouge\\033[0m\n', []), '\u001b[31mrouge\u001b[0m\n');
  assert.equal(formaterPrintf('%d\n', ['abc']), '0\n');
});

test('tr : plages, classes, suppression, compression, complément', () => {
  assert.equal(tr('Bonjour', 'a-z', 'A-Z'), 'BONJOUR');
  assert.equal(tr('Bonjour', '[:lower:]', '[:upper:]'), 'BONJOUR');
  assert.equal(tr('a1b22c', '0-9', null, { supprimer: true }), 'abc');
  assert.equal(tr('aabbcc', 'a-z', null, { compresser: true }), 'abc');
  assert.equal(tr('a  b   c', ' ', ' ', { compresser: true }), 'a b c');
  assert.equal(tr('abc123', 'a-z', '*', {}), '***123', 'ensemble 2 plus court : dernier signe répété');
  assert.equal(tr('abc123', 'a-z', null, { supprimer: true, complementer: true }), 'abc');
  assert.equal(tr('a,b\n', ',\\n', ';_'), 'a;b_');
  assert.throws(() => tr('x', 'z-a', 'b'), ErreurTexte);
});

test('sed : s, g, numéro, p, d, adresses, plages, a/i/c, y, hold space, boucle', () => {
  assert.equal(sed('s/o/0/', 'foo\nbar\n'), 'f0o\nbar\n');
  assert.equal(sed('s/o/0/g', 'foo\n'), 'f00\n');
  assert.equal(sed('s/o/0/2', 'foo\n'), 'fo0\n');
  assert.equal(sed('s/\\(a\\)\\(b\\)/\\2\\1/', 'ab\n'), 'ba\n');
  assert.equal(sed('s/(a)(b)/\\2\\1/', 'ab\n', { etendu: true }), 'ba\n');
  assert.equal(sed('s/b/[&]/', 'abc\n'), 'a[b]c\n');
  assert.equal(sed('s|/usr|/opt|', '/usr/bin\n'), '/opt/bin\n');
  assert.equal(sed('s/A/x/I', 'a\n'), 'x\n');
  assert.equal(sed('2d', 'a\nb\nc\n'), 'a\nc\n');
  assert.equal(sed('$d', 'a\nb\nc\n'), 'a\nb\n');
  assert.equal(sed('/b/d', 'a\nb\nc\n'), 'a\nc\n');
  assert.equal(sed('2,3d', 'a\nb\nc\nd\n'), 'a\nd\n');
  assert.equal(sed('/b/,/c/d', 'a\nb\nx\nc\nd\n'), 'a\nd\n');
  assert.equal(sed('2,+1d', 'a\nb\nc\nd\n'), 'a\nd\n');
  assert.equal(sed('1~2d', 'a\nb\nc\nd\n'), 'b\nd\n');
  assert.equal(sed('2!d', 'a\nb\nc\n'), 'b\n');
  assert.equal(sed('2p', 'a\nb\nc\n', { silencieux: true }), 'b\n');
  assert.equal(sed('/b/p', 'a\nb\n', { silencieux: true }), 'b\n');
  assert.equal(sed('s/a/b/p', 'a\nc\n', { silencieux: true }), 'b\n');
  assert.equal(sed('2i\\inséré', 'a\nb\n'), 'a\ninséré\nb\n');
  assert.equal(sed('1a ajouté', 'a\nb\n'), 'a\najouté\nb\n');
  assert.equal(sed('2c remplacé', 'a\nb\nc\n'), 'a\nremplacé\nc\n');
  assert.equal(sed('y/abc/xyz/', 'aabbcc\n'), 'xxyyzz\n');
  assert.equal(sed('=', 'a\nb\n'), '1\na\n2\nb\n');
  assert.equal(sed('2q', 'a\nb\nc\n'), 'a\nb\n');
  assert.equal(sed('1!G;h;$!d', 'a\nb\nc\n'), 'c\nb\na\n', 'inverser un fichier (tac)');
  assert.equal(sed('$!N;s/\\n/ /', 'a\nb\nc\nd\n'), 'a b\nc d\n');
  assert.equal(sed(':a;N;$!ba;s/\\n/,/g', 'a\nb\nc\n'), 'a,b,c\n', 'boucle avec étiquette');
  assert.equal(sed('/a/{s/a/A/;s/$/!/}', 'a\nb\n'), 'A!\nb\n', 'bloc');
  assert.equal(sed('s/x*/-/g', 'abc\n'), '-a-b-c-\n', 'correspondances vides');
  assert.equal(sed('s/^/> /', 'a\nb\n'), '> a\n> b\n');
  assert.equal(sed('s/ *$//', 'a  \n'), 'a\n');
  assert.equal(sed('1d;$d', 'a\nb\nc\n'), 'b\n');
  assert.throws(() => analyserSed('k'), ErreurTexte);
  assert.throws(() => analyserSed('s/a/b'), ErreurTexte);
  assert.throws(() => analyserSed('{p'), ErreurTexte);
});

test('diff : format normal et unifié', () => {
  assert.equal(diffNormal(['a', 'b', 'c'], ['a', 'x', 'c']), '2c2\n< b\n---\n> x\n');
  assert.equal(diffNormal(['a', 'b'], ['a', 'b', 'c']), '2a3\n> c\n');
  assert.equal(diffNormal(['a', 'b', 'c'], ['a', 'c']), '2d1\n< b\n');
  assert.equal(diffNormal(['a'], ['a']), '');
  const u = diffUnifie(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], ['1', '2', '3', '4', 'cinq', '6', '7', '8', '9', '10'], 'a', 'b');
  assert.equal(u, '--- a\n+++ b\n@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+cinq\n 6\n 7\n 8\n');
  assert.equal(diffUnifie(['a'], ['a'], 'x', 'y'), '');
  assert.equal(diffUnifie([], ['a'], 'x', 'y'), '--- x\n+++ y\n@@ -0,0 +1 @@\n+a\n');
  assert.equal(diffNormal(['A'], ['a'], { insensible: true }), '');
});

test('dates : strftime, formats français et anglais, date -d', () => {
  const d = new Date(2026, 11, 3, 9, 5, 7); // jeudi 3 décembre 2026
  assert.equal(formaterDate(d, '%Y-%m-%d %H:%M:%S'), '2026-12-03 09:05:07');
  assert.equal(formaterDate(d, '%A %d %B %Y', { langue: 'fr' }), 'jeudi 03 décembre 2026');
  assert.equal(formaterDate(d, '%A %e %B %Y', { langue: 'en' }), 'Thursday  3 December 2026');
  assert.equal(formaterDate(d, '%a %b', { langue: 'en' }), 'Thu Dec');
  assert.equal(formaterDate(d, '%F %T|%D|%R|%j|%u|%y|%I %p'), '2026-12-03 09:05:07|12/03/26|09:05|337|4|26|09 AM');
  assert.equal(formaterDate(d, '%-d/%-m %_H|%^a', { langue: 'en' }), '3/12  9|THU');
  assert.equal(formaterDate(new Date(Date.UTC(2026, 0, 2, 3, 4, 5)), '%F %T %Z %z', { utc: true }), '2026-01-02 03:04:05 UTC +0000');
  assert.equal(formaterDate(d, '100%%'), '100%');
  assert.equal(formaterDate(d, '%Q'), '%Q', 'directive inconnue : gardée');
  const maintenant = new Date(2026, 11, 3, 12, 0, 0);
  assert.equal(lireDate('2026-01-02', maintenant).getDate(), 2);
  assert.equal(lireDate('2026-01-02 03:04:05', maintenant).getHours(), 3);
  assert.equal(lireDate('yesterday', maintenant).getDate(), 2);
  assert.equal(lireDate('2 days ago', maintenant).getDate(), 1);
  assert.equal(lireDate('+1 week', maintenant).getDate(), 10);
  assert.equal(lireDate('@0', maintenant).getTime(), 0);
  assert.equal(lireDate('n’importe quoi', maintenant), null);
});

test('cal : décembre 2026 (lundi en tête en français, dimanche en anglais)', () => {
  const fr = calendrier(2026, 11, { langue: 'fr' });
  assert.match(fr, /^ *décembre 2026\nlu ma me je ve sa di\n/);
  assert.match(fr, /\n {3} 1  2  3  4  5  6\n/, 'en français le mardi 1er est en 2e colonne');
  const en = calendrier(2026, 11, { langue: 'en' });
  assert.match(en, /Su Mo Tu We Th Fr Sa\n/);
  assert.match(en, /\n {7}1  2  3  4  5\n/, 'le 1er décembre 2026 est un mardi');
  assert.match(calendrier(2026, 1, { langue: 'en' }), /\n 1  2  3  4  5  6  7\n/, 'février 2026 commence un dimanche');
});
