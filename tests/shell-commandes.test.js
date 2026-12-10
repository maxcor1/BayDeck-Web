import test from 'node:test';
import assert from 'node:assert/strict';
import { creerShell } from '../js/shell.js';
import { Disque } from '../js/disque.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { md5 } from '../js/shell-commandes-fichiers.js';

async function monde(fichiers = {}, { couleurs = false, textes = terminalFr, racine = '/p' } = {}) {
  const d = new Disque(null, () => Date.parse('2026-11-30T12:00:00Z'));
  await d.charger();
  await d.creerDossier(racine);
  for (const [chemin, contenu] of Object.entries(fichiers)) await d.ecrire(chemin, contenu);
  const sh = creerShell({ disque: d, textes, racine, maintenant: () => new Date('2026-11-30T12:00:00Z'), couleurs });
  return { d, sh, lancer: (l) => sh.executer(l) };
}
const sortie = async (m, l) => (await m.lancer(l)).sortie;
const lu = (d, c) => new TextDecoder().decode(d.lire(c));
const E = '\u001b';

const TEXTE = 'alpha\nBeta\ngamma\nalpha beta\ndelta\nEpsilon\nzeta\n';

test('grep : contexte -A -B -C avec séparateurs, -m, -o, -w, -x, -e multiples, -q, -L, -h/-H', async () => {
  const m = await monde({ '/p/t.txt': TEXTE, '/p/u.txt': 'rien\nalpha\n' });
  assert.equal(await sortie(m, 'grep -n -A1 gamma t.txt'), '3:gamma\n4-alpha beta\n');
  assert.equal(await sortie(m, 'grep -n -B1 gamma t.txt'), '2-Beta\n3:gamma\n');
  assert.equal(await sortie(m, 'grep -C1 zeta t.txt'), 'Epsilon\nzeta\n');
  assert.equal(await sortie(m, 'grep -A1 -e gamma -e zeta t.txt'), 'gamma\nalpha beta\n--\nzeta\n', 'groupes éloignés : séparés par --');
  assert.equal(await sortie(m, 'grep -A2 -e Beta -e gamma t.txt'), 'Beta\ngamma\nalpha beta\ndelta\n', 'groupes qui se touchent : pas de séparateur');
  assert.equal(await sortie(m, 'grep -A0 -e Beta -e zeta t.txt'), 'Beta\nzeta\n');
  assert.equal(await sortie(m, 'grep -B1 -e Beta -e zeta t.txt'), 'alpha\nBeta\n--\nEpsilon\nzeta\n');
  assert.equal(await sortie(m, 'grep -n -B1 -e Beta -e delta t.txt'), '1-alpha\n2:Beta\n--\n4-alpha beta\n5:delta\n', 'séparateur entre groupes');
  assert.equal(await sortie(m, 'grep -m1 alpha t.txt'), 'alpha\n');
  assert.equal(await sortie(m, 'grep -o "[a-z]*a" t.txt | head -3'), 'alpha\neta\ngamma\n', '-o : seulement les parties qui correspondent');
  assert.equal(await sortie(m, 'grep -ow "alpha" t.txt'), 'alpha\nalpha\n');
  assert.equal(await sortie(m, 'grep -w "alph" t.txt'), '', '-w : mot entier');
  assert.equal(await sortie(m, 'grep -x "alpha" t.txt'), 'alpha\n', '-x : ligne entière');
  assert.equal(await sortie(m, 'grep -iE "^(alpha|beta)$" t.txt'), 'alpha\nBeta\n');
  assert.equal(await sortie(m, 'grep -E "a{2}" t.txt'), '', 'aucun « aa » dans le texte');
  assert.equal(await sortie(m, 'grep -E "m{2}" t.txt'), 'gamma\n');
  assert.equal(await sortie(m, 'grep -F "a.b" t.txt'), '');
  assert.equal((await m.lancer('grep -q alpha t.txt')).sortie, '');
  assert.equal((await m.lancer('grep -q alpha t.txt')).code, 0);
  assert.equal((await m.lancer('grep -q zzz t.txt')).code, 1);
  assert.equal(await sortie(m, 'grep -L alpha t.txt u.txt'), '');
  assert.equal(await sortie(m, 'grep -L zeta t.txt u.txt'), 'u.txt\n');
  assert.equal(await sortie(m, 'grep -h alpha t.txt u.txt'), 'alpha\nalpha beta\nalpha\n');
  assert.equal(await sortie(m, 'grep -H gamma t.txt'), 't.txt:gamma\n');
  assert.equal(await sortie(m, 'grep -c alpha t.txt u.txt'), 't.txt:2\nu.txt:1\n');
  assert.equal(await sortie(m, 'grep --ignore-case --line-number beta t.txt'), '2:Beta\n4:alpha beta\n');
  assert.equal((await m.lancer('grep -s alpha nul.txt')).erreur, '', '-s : pas de message');
  assert.equal((await m.lancer('grep -s alpha nul.txt')).code, 2);
  assert.match((await m.lancer('grep --bidule x t.txt')).erreur, /option non reconnue/);
});

test('grep : -r avec --include/--exclude, couleurs seulement à l’écran', async () => {
  const m = await monde({ '/p/a.js': 'let x = 1\n', '/p/b.txt': 'let y\n', '/p/s/c.js': 'let z\n' });
  assert.equal(await sortie(m, 'grep -r let --include=*.js'), 'a.js:let x = 1\ns/c.js:let z\n');
  assert.equal(await sortie(m, 'grep -r let --exclude=*.js'), 'b.txt:let y\n');
  assert.equal(await sortie(m, 'grep -rn let s'), 's/c.js:1:let z\n');
  const c = await monde({ '/p/a.txt': 'un deux un\nzéro\n' }, { couleurs: true });
  assert.equal(await sortie(c, 'grep un a.txt'), `${E}[1;31mun${E}[0m deux ${E}[1;31mun${E}[0m\n`, 'sur l’écran : les occurrences en rouge gras');
  assert.equal(await sortie(c, 'grep un a.txt | cat'), 'un deux un\n', 'dans un tube : pas de couleur');
  assert.equal(await sortie(c, 'grep un a.txt > b.txt; cat b.txt'), 'un deux un\n', 'redirigé : pas de couleur');
  assert.equal(await sortie(c, 'grep --color=never un a.txt'), 'un deux un\n');
  assert.equal(await sortie(c, 'grep --color=always -n un a.txt | cat'), `${E}[32m1${E}[0m${E}[36m:${E}[0m${E}[1;31mun${E}[0m deux ${E}[1;31mun${E}[0m\n`);
  assert.equal(await sortie(c, 'grep -H zéro a.txt'), `${E}[35ma.txt${E}[0m${E}[36m:${E}[0m${E}[1;31mzéro${E}[0m\n`);
});

test('sort : -k, -t, -n, -h, -V, -f, -u, -r, -c, -o', async () => {
  const m = await monde({
    '/p/p.txt': 'bob 30\nalice 25\ncarl 100\n', '/p/h.txt': '10K\n2M\n500\n1G\n', '/p/v.txt': 'v1.10\nv1.2\nv1.9\n',
    '/p/c.csv': 'b;2\na;10\nc;1\n', '/p/d.txt': 'b\nA\nB\na\n',
  });
  assert.equal(await sortie(m, 'sort -k2 -n p.txt'), 'alice 25\nbob 30\ncarl 100\n');
  assert.equal(await sortie(m, 'sort -k2,2nr p.txt'), 'carl 100\nbob 30\nalice 25\n');
  assert.equal(await sortie(m, 'sort -t ";" -k2 -n c.csv'), 'c;1\nb;2\na;10\n');
  assert.equal(await sortie(m, 'sort -t";" -k1,1 c.csv'), 'a;10\nb;2\nc;1\n');
  assert.equal(await sortie(m, 'sort -h h.txt'), '500\n10K\n2M\n1G\n');
  assert.equal(await sortie(m, 'sort -V v.txt'), 'v1.2\nv1.9\nv1.10\n');
  assert.equal(await sortie(m, 'sort -f d.txt'), 'A\na\nB\nb\n', '-f : majuscules et minuscules mêlées');
  assert.equal(await sortie(m, 'sort -fu d.txt'), 'A\nB\n');
  assert.equal((await m.lancer('sort -c p.txt')).code, 1);
  assert.match((await m.lancer('sort -c p.txt')).erreur, /désordre/);
  assert.equal((await m.lancer('sort -c d.txt | wc -l')).code, 0);
  await m.lancer('sort -o p.txt p.txt');
  assert.equal(lu(m.d, '/p/p.txt'), 'alice 25\nbob 30\ncarl 100\n', '-o : écrit dans le fichier (même le fichier d’entrée)');
  assert.match((await m.lancer('sort -k x p.txt')).erreur, /option invalide/);
  assert.equal(await sortie(m, 'printf "b\\na\\n" | sort --reverse'), 'b\na\n');
});

test('uniq -d -u -i, cut -c --complement, head/tail variantes', async () => {
  const m = await monde({ '/p/u.txt': 'a\na\nB\nb\nc\n', '/p/c.txt': 'abcdef\nghijkl\n', '/p/n.txt': '1\n2\n3\n4\n5\n6\n' });
  assert.equal(await sortie(m, 'uniq -d u.txt'), 'a\n');
  assert.equal(await sortie(m, 'uniq -u u.txt'), 'B\nb\nc\n');
  assert.equal(await sortie(m, 'uniq -i u.txt'), 'a\nB\nc\n');
  assert.equal(await sortie(m, 'cut -c2-4 c.txt'), 'bcd\nhij\n');
  assert.equal(await sortie(m, 'cut -c1,6 c.txt'), 'af\ngl\n');
  assert.equal(await sortie(m, 'cut -c3- c.txt'), 'cdef\nijkl\n');
  assert.equal(await sortie(m, 'cut -c-2 c.txt'), 'ab\ngh\n');
  assert.equal(await sortie(m, 'cut --complement -c1-4 c.txt'), 'ef\nkl\n');
  assert.equal(await sortie(m, 'printf "a:b:c\\nx\\n" | cut -d: -f2'), 'b\nx\n', 'ligne sans séparateur : gardée');
  assert.equal(await sortie(m, 'printf "a:b:c\\nx\\n" | cut -s -d: -f2'), 'b\n');
  assert.equal(await sortie(m, 'head -2 n.txt'), '1\n2\n');
  assert.equal(await sortie(m, 'head -n -4 n.txt'), '1\n2\n', 'sauf les 4 dernières');
  assert.equal(await sortie(m, 'tail -2 n.txt'), '5\n6\n');
  assert.equal(await sortie(m, 'tail -n +5 n.txt'), '5\n6\n', 'à partir de la ligne 5');
  assert.equal(await sortie(m, 'head -c 5 c.txt'), 'abcde');
  assert.equal(await sortie(m, 'tail -c 4 c.txt'), 'jkl\n');
  assert.equal(await sortie(m, 'head -n1 n.txt c.txt'), '==> n.txt <==\n1\n\n==> c.txt <==\nabcdef\n');
  assert.equal(await sortie(m, 'head -q -n1 n.txt c.txt'), '1\nabcdef\n');
  assert.match((await m.lancer('head -n x n.txt')).erreur, /nombre de lignes incorrect/);
});

test('echo -e, printf (formats, répétition), basename -s / suffixe, dirname multiple', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'echo -e "a\\tb\\nc"'), 'a\tb\nc\n');
  assert.equal(await sortie(m, 'echo -ne "x\\ty"'), 'x\ty');
  assert.equal(await sortie(m, 'echo -e "avant\\capres"'), 'avant');
  assert.equal(await sortie(m, 'echo -E "a\\tb"'), 'a\\tb\n');
  assert.equal(await sortie(m, 'echo -n'), '');
  assert.equal(await sortie(m, 'echo -x'), '-x\n', 'une option inconnue est du texte');
  assert.equal(await sortie(m, 'printf "%-6s|%5.1f|%03d\\n" ab 3.14159 7'), 'ab    |  3.1|007\n');
  assert.equal(await sortie(m, 'printf "%s\\n" a b c'), 'a\nb\nc\n');
  assert.equal(await sortie(m, 'printf "%x %o %c\\n" 255 8 zed'), 'ff 10 z\n');
  assert.equal(await sortie(m, 'printf "\\u00e9\\n"'), 'é\n');
  assert.equal(await sortie(m, 'basename /a/b/c.txt .txt'), 'c\n');
  assert.equal(await sortie(m, 'basename -s .js a.js b.js'), 'a\nb\n');
  assert.equal(await sortie(m, 'basename -a /x/a /y/b'), 'a\nb\n');
  assert.equal(await sortie(m, 'dirname /a/b /c/d/e x'), '/a\n/c/d\n.\n');
});

test('sed : s, -n p, -i, -E, -e multiples, -f, plages, a/i/c, erreurs traduites', async () => {
  const m = await monde({ '/p/t.txt': 'un deux\ntrois quatre\ncinq six\n', '/p/s.sed': 's/deux/2/\n3d\n' });
  assert.equal(await sortie(m, 'sed s/un/1/ t.txt'), '1 deux\ntrois quatre\ncinq six\n');
  assert.equal(await sortie(m, "sed -n '2p' t.txt"), 'trois quatre\n');
  assert.equal(await sortie(m, "sed -n '/cinq/p' t.txt"), 'cinq six\n');
  assert.equal(await sortie(m, "sed '2,3d' t.txt"), 'un deux\n');
  assert.equal(await sortie(m, "sed -E 's/(\\w+) (\\w+)/\\2 \\1/' t.txt"), 'deux un\nquatre trois\nsix cinq\n');
  assert.equal(await sortie(m, "sed -e 's/un/1/' -e 's/cinq/5/' t.txt"), '1 deux\ntrois quatre\n5 six\n');
  assert.equal(await sortie(m, 'sed -f s.sed t.txt'), 'un 2\ntrois quatre\n');
  assert.equal(await sortie(m, "cat t.txt | sed 's/ .*//'"), 'un\ntrois\ncinq\n');
  assert.equal(await sortie(m, "sed '1i\\début' t.txt | head -2"), 'début\nun deux\n');
  assert.equal(await sortie(m, "sed '$a fin' t.txt | tail -1"), 'fin\n');
  assert.equal(await sortie(m, "sed 's/a/A/g;s/e/E/g' t.txt | head -1"), 'un dEux\n');
  assert.equal(await sortie(m, "sed -n '$=' t.txt"), '3\n');
  await m.lancer("sed -i 's/trois/3/' t.txt");
  assert.equal(lu(m.d, '/p/t.txt'), 'un deux\n3 quatre\ncinq six\n', '-i : modifie le fichier');
  await m.lancer("sed -i.bak 's/cinq/5/' t.txt");
  assert.equal(lu(m.d, '/p/t.txt.bak'), 'un deux\n3 quatre\ncinq six\n', '-i.bak : copie de sauvegarde');
  assert.equal(lu(m.d, '/p/t.txt'), 'un deux\n3 quatre\n5 six\n');
  const e = await m.lancer("sed 'k' t.txt");
  assert.equal(e.code, 2);
  assert.match(e.erreur, /sed: commande inconnue : k/);
  const en = await monde({ '/p/t.txt': 'x\n' }, { textes: terminalEn });
  assert.match((await en.lancer("sed 'k' t.txt")).erreur, /sed: unknown command: k/, 'messages en anglais');
  assert.match((await m.lancer('sed')).erreur, /script manquant/);
  assert.match((await m.lancer("sed 's/a/b' t.txt")).erreur, /inachevée/);
  assert.equal(await sortie(m, "printf 'sans fin' | sed 's/s/S/'"), 'Sans fin', 'pas de saut de ligne ajouté si absent');
});

test('tr : majuscules, suppression, compression, classes', async () => {
  const m = await monde({ '/p/t.txt': 'Bonjour le monde\n' });
  assert.equal(await sortie(m, "tr a-z A-Z < t.txt"), 'BONJOUR LE MONDE\n');
  assert.equal(await sortie(m, "cat t.txt | tr '[:lower:]' '[:upper:]'"), 'BONJOUR LE MONDE\n');
  assert.equal(await sortie(m, "echo hello | tr -d l"), 'heo\n');
  assert.equal(await sortie(m, "echo 'a   b' | tr -s ' '"), 'a b\n');
  assert.equal(await sortie(m, "echo a,b,c | tr ',' '\\n'"), 'a\nb\nc\n');
  assert.equal(await sortie(m, "echo abc123 | tr -cd '0-9'"), '123');
  assert.match((await m.lancer('tr a')).erreur, /Deux chaînes doivent être indiquées/);
  assert.match((await m.lancer('echo x | tr z-a b')).erreur, /à l’envers/);
});

test('diff : normal, -u, -q, -i, répertoires, code de sortie', async () => {
  const m = await monde({ '/p/a.txt': 'un\ndeux\ntrois\n', '/p/b.txt': 'un\n2\ntrois\nquatre\n', '/p/d1/x.txt': 'X\n', '/p/d1/y.txt': 'Y\n', '/p/d2/x.txt': 'X!\n', '/p/d2/z.txt': 'Z\n', '/p/m.txt': 'UN\n', '/p/n.txt': 'un\n' });
  let r = await m.lancer('diff a.txt b.txt');
  assert.equal(r.sortie, '2c2\n< deux\n---\n> 2\n3a4\n> quatre\n');
  assert.equal(r.code, 1);
  r = await m.lancer('diff a.txt a.txt');
  assert.deepEqual([r.sortie, r.code], ['', 0]);
  r = await m.lancer('diff -u a.txt b.txt');
  assert.match(r.sortie, /^--- a\.txt\t\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+ [+-]\d{4}\n\+\+\+ b\.txt\t.*\n@@ -1,3 \+1,4 @@\n un\n-deux\n\+2\n trois\n\+quatre\n$/);
  assert.equal((await m.lancer('diff -q a.txt b.txt')).sortie, 'Les fichiers a.txt et b.txt sont différents\n');
  assert.equal((await m.lancer('diff -i m.txt n.txt')).code, 0);
  assert.equal((await m.lancer('diff -s a.txt a.txt')).sortie, 'Les fichiers a.txt et a.txt sont identiques\n');
  r = await m.lancer('diff d1 d2');
  assert.equal(r.sortie, 'diff d1/x.txt d2/x.txt\n1c1\n< X\n---\n> X!\nSeulement dans d1 : y.txt\nSeulement dans d2 : z.txt\n', 'répertoires comparés fichier par fichier');
  assert.equal(r.code, 1);
  r = await m.lancer('diff nul a.txt');
  assert.equal(r.code, 2);
  assert.match(r.erreur, /Aucun fichier ou dossier/);
  const en = await monde({ '/p/a': 'x\n', '/p/b': 'y\n' }, { textes: terminalEn });
  assert.equal((await en.lancer('diff -q a b')).sortie, 'Files a and b differ\n');
  const c = await monde({ '/p/a': 'x\n', '/p/b': 'y\n' }, { couleurs: true });
  assert.match(await sortie(c, 'diff -u --color=always a b | cat'), new RegExp(`${E}\\[31m-x${E}\\[0m\\n${E}\\[32m\\+y${E}\\[0m`));
});

test('tac, rev, nl, paste, comm, tee, seq, fold, column', async () => {
  const m = await monde({ '/p/a.txt': '1\n2\n3\n', '/p/b.txt': 'x\ny\n', '/p/s1.txt': 'a\nb\nd\n', '/p/s2.txt': 'b\nc\nd\n' });
  assert.equal(await sortie(m, 'tac a.txt'), '3\n2\n1\n');
  assert.equal(await sortie(m, 'echo bonjour | rev'), 'ruojnob\n');
  assert.equal(await sortie(m, 'printf "a\\n\\nb\\n" | nl'), '     1\ta\n       \n     2\tb\n');
  assert.equal(await sortie(m, 'printf "a\\nb\\n" | nl -ba -w2 -s:'), ' 1:a\n 2:b\n');
  assert.equal(await sortie(m, 'paste a.txt b.txt'), '1\tx\n2\ty\n3\t\n');
  assert.equal(await sortie(m, 'paste -d, a.txt b.txt'), '1,x\n2,y\n3,\n');
  assert.equal(await sortie(m, 'paste -s -d, a.txt'), '1,2,3\n');
  assert.equal(await sortie(m, 'comm s1.txt s2.txt'), 'a\n\t\tb\n\tc\n\t\td\n', 'colonnes : seulement 1, seulement 2, communes');
  assert.equal(await sortie(m, 'comm -12 s1.txt s2.txt'), 'b\nd\n');
  assert.equal(await sortie(m, 'comm -3 s1.txt s2.txt'), 'a\n\tc\n');
  assert.equal(await sortie(m, 'echo hi | tee o.txt'), 'hi\n');
  assert.equal(lu(m.d, '/p/o.txt'), 'hi\n');
  await m.lancer('echo plus | tee -a o.txt > /dev/null');
  assert.equal(lu(m.d, '/p/o.txt'), 'hi\nplus\n');
  assert.equal(await sortie(m, 'seq 3'), '1\n2\n3\n');
  assert.equal(await sortie(m, 'seq 2 5'), '2\n3\n4\n5\n');
  assert.equal(await sortie(m, 'seq 10 -3 1'), '10\n7\n4\n1\n');
  assert.equal(await sortie(m, 'seq 0 0.5 2'), '0.0\n0.5\n1.0\n1.5\n2.0\n');
  assert.equal(await sortie(m, 'seq -s, 3'), '1,2,3\n');
  assert.equal(await sortie(m, 'seq -w 8 11'), '08\n09\n10\n11\n');
  assert.equal(await sortie(m, 'seq 5 1'), '');
  assert.match((await m.lancer('seq 1 0 5')).erreur, /nombre invalide/);
  assert.equal(await sortie(m, 'echo "aaaa bbbb cccc" | fold -w 9'), 'aaaa bbbb\n cccc\n');
  assert.equal(await sortie(m, 'echo "aaaa bbbb cccc" | fold -s -w 9'), 'aaaa \nbbbb cccc\n');
  assert.equal(await sortie(m, 'printf "a bbb\\ncc d\\n" | column -t'), 'a   bbb\ncc  d\n');
  assert.equal(await sortie(m, 'printf "a;b\\nccc;d\\n" | column -t -s ";"'), 'a    b\nccc  d\n');
});

test('base64, sommes de contrôle, md5', async () => {
  const m = await monde({ '/p/t.txt': 'abc', '/p/v.txt': '' });
  assert.equal(await sortie(m, 'echo -n Bonjour | base64'), 'Qm9uam91cg==\n');
  assert.equal(await sortie(m, 'echo Qm9uam91cg== | base64 -d'), 'Bonjour');
  assert.equal(await sortie(m, 'echo -n "é" | base64'), 'w6k=\n');
  assert.equal(await sortie(m, 'base64 -w 4 t.txt'), 'YWJj\n');
  assert.match((await m.lancer('echo "!!" | base64 -d')).erreur, /base64 ?: invalid input/);
  assert.equal(md5(new Uint8Array()), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5(new TextEncoder().encode('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')), '9e107d9d372bb6826bd81d3542a419d6');
  assert.equal(md5(new TextEncoder().encode('a'.repeat(1000))), 'cabe45dcc9ae5b66ba86600cca6b8ba8');
  assert.equal(await sortie(m, 'md5sum t.txt'), '900150983cd24fb0d6963f7d28e17f72  t.txt\n');
  assert.equal(await sortie(m, 'sha1sum t.txt'), 'a9993e364706816aba3e25717850c26c9cd0d89d  t.txt\n');
  assert.equal(await sortie(m, 'sha256sum t.txt'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  t.txt\n');
  assert.equal(await sortie(m, 'echo -n abc | sha256sum'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  -\n');
  assert.equal((await sortie(m, 'sha512sum t.txt')).slice(0, 16), 'ddaf35a193617aba');
  assert.match((await m.lancer('md5sum nul')).erreur, /No such file or directory/);
});

test('date, cal, uname, which, file, realpath, printenv, xxd', async () => {
  const m = await monde({ '/p/a.html': '<p>é</p>\n', '/p/b.json': '{}\n', '/p/c.txt': 'texte\n', '/p/vide': '', '/p/run.sh': '#!/bin/bash\necho\n' });
  await m.d.ecrire('/p/img.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
  assert.equal(await sortie(m, 'date -u +%F'), '2026-11-30\n');
  assert.equal(await sortie(m, 'date -u "+%d/%m/%Y %H:%M:%S"'), '30/11/2026 12:00:00\n');
  assert.equal(await sortie(m, 'date -u -d "2 days ago" +%F'), '2026-11-28\n', '-d : date relative');
  assert.equal(await sortie(m, 'date -d 2026-12-25 +%A'), 'vendredi\n');
  assert.equal(await sortie(m, 'date -u -I'), '2026-11-30\n');
  assert.match(await sortie(m, 'date -u -R'), /^Mon, 30 Nov 2026 12:00:00 \+0000\n$/);
  assert.match(await sortie(m, 'date'), /^lun\. 30 nov\. 2026 \d\d:\d\d:\d\d \S+\n$/);
  assert.match((await m.lancer('date -d nimporte')).erreur, /date « nimporte » incorrecte/);
  const cal = await sortie(m, 'cal 12 2026');
  assert.match(cal, /décembre 2026\nlu ma me je ve sa di\n {4}1  2  3  4  5  6\n/);
  assert.match(cal, / 7  8  9 10 11 12 13\n/);
  assert.equal((await sortie(m, 'cal 2 2026')).split('\n').length, 8, 'février 2026 : titre, jours, 4 semaines + fin');
  assert.equal(await sortie(m, 'uname'), 'BayDeck\n');
  assert.equal(await sortie(m, 'uname -n'), 'baydeck\n');
  assert.match(await sortie(m, 'which ls'), /^\/usr\/bin\/ls\n$/);
  assert.equal((await m.lancer('which rienrien')).code, 1);
  assert.equal(await sortie(m, 'file c.txt'), 'c.txt: ASCII text\n');
  assert.equal(await sortie(m, 'file a.html'), 'a.html: HTML document, Unicode text, UTF-8 text\n');
  assert.equal(await sortie(m, 'file b.json'), 'b.json: JSON text data\n');
  assert.equal(await sortie(m, 'file vide'), 'vide: empty\n');
  assert.equal(await sortie(m, 'file img.png'), 'img.png: PNG image data\n');
  assert.equal(await sortie(m, 'file run.sh'), 'run.sh: Bourne-Again shell script, ASCII text\n');
  assert.equal(await sortie(m, 'file -b c.txt'), 'ASCII text\n');
  assert.equal(await sortie(m, 'file .'), '.: directory\n');
  assert.equal(await sortie(m, 'realpath ../p/./c.txt'), '/p/c.txt\n');
  assert.equal(await sortie(m, 'realpath -m nouveau'), '/p/nouveau\n');
  assert.equal(await sortie(m, 'realpath nul'), '/p/nul\n', 'comme GNU : seul le dernier nom peut manquer');
  assert.equal((await m.lancer('realpath -e nul')).code, 1);
  assert.equal((await m.lancer('realpath nul/x')).code, 1);
  assert.equal(await sortie(m, 'printenv USER'), 'dev\n');
  assert.equal((await m.lancer('printenv RIEN')).code, 1);
  assert.equal(await sortie(m, 'xxd c.txt'), `00000000: 7465 7874 650a${' '.repeat(27)}texte.\n`);
  assert.equal(await sortie(m, 'xxd -l 2 c.txt'), `00000000: 7465${' '.repeat(37)}te\n`);
});

test('ls : -l -h -t -S -r -d -F, couleurs à l’écran, entrée standard / sortie redirigée', async () => {
  const m = await monde({ '/p/petit.txt': 'x', '/p/gros.bin': 'y'.repeat(2048), '/p/src/a.js': '1', '/p/img.png': 'p', '/p/arch.zip': 'z' });
  assert.equal(await sortie(m, 'ls -S'), 'src  gros.bin  arch.zip  img.png  petit.txt\n', 'par taille décroissante (le dossier compte 4096)');
  assert.equal(await sortie(m, 'ls -r'), 'src  petit.txt  img.png  gros.bin  arch.zip\n');
  assert.match(await sortie(m, 'ls -lh gros.bin'), /^-rw-r--r-- 1 dev dev 2\.0K .* gros\.bin\n$/);
  assert.equal(await sortie(m, 'ls -d src'), 'src\n');
  assert.equal(await sortie(m, 'ls -d s*'), 'src\n');
  assert.equal(await sortie(m, 'ls --classify'), 'arch.zip  gros.bin  img.png  petit.txt  src/\n');
  const c = await monde({ '/p/a.txt': '1', '/p/src/a.js': '1', '/p/i.png': 'p', '/p/z.zip': 'z' }, { couleurs: true });
  assert.equal(await sortie(c, 'ls'), `a.txt  ${E}[1;35mi.png${E}[0m  ${E}[1;34msrc${E}[0m  ${E}[1;31mz.zip${E}[0m\n`);
  assert.equal(await sortie(c, 'ls | cat'), 'a.txt\ni.png\nsrc\nz.zip\n');
  assert.equal(await sortie(c, 'ls --color=never'), 'a.txt  i.png  src  z.zip\n');
  assert.match(await sortie(c, 'ls -l src'), new RegExp(`^total 4\\n-rw-r--r-- 1 dev dev 1 .* a\\.js\\n$`));
  assert.equal(await sortie(c, 'tree'), `${E}[1;34m.${E}[0m\n├── a.txt\n├── ${E}[1;35mi.png${E}[0m\n├── ${E}[1;34msrc${E}[0m\n│   └── a.js\n└── ${E}[1;31mz.zip${E}[0m\n\n1 dossier, 4 fichiers\n`);
  assert.equal(await sortie(c, 'tree -d | cat'), '.\n└── src\n\n1 dossier, 0 fichier\n');
  assert.equal(await sortie(c, 'tree -L 1 | cat'), '.\n├── a.txt\n├── i.png\n├── src\n└── z.zip\n\n1 dossier, 3 fichiers\n');
  assert.equal(await sortie(c, "tree -I '*.png|*.zip' | cat"), '.\n├── a.txt\n└── src\n    └── a.js\n\n1 dossier, 2 fichiers\n');
});

test('« - » désigne l’entrée standard dans les commandes de texte', async () => {
  const m = await monde({ '/p/a.txt': 'x\ny\n' });
  assert.equal(await sortie(m, 'echo z | cat a.txt -'), 'x\ny\nz\n');
  assert.equal(await sortie(m, 'seq 3 | paste -s -d+'), '1+2+3\n');
  assert.equal(await sortie(m, 'echo q | sort - a.txt'), 'q\nx\ny\n');
});

test('toutes les nouvelles commandes ont une aide dans les deux langues', async () => {
  const m = await monde();
  for (const cmd of ['tsort', 'strings', 'basenc', 'fmt', 'csplit', 'shuf', 'sha224sum', 'sha384sum', 'b2sum', 'egrep', 'fgrep', 'split', 'truncate', 'link', 'unlink', 'nproc', 'arch', 'logname', 'chmod', 'ln', 'readlink', 'umask', 'realpath', 'sed', 'tr', 'diff', 'tac', 'rev', 'nl', 'paste', 'comm', 'tee', 'seq', 'cal', 'fold', 'column', 'base64', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum', 'uname', 'which', 'file', 'realpath', 'printenv', 'xxd']) {
    assert.ok(terminalFr.aide.commandes[cmd], `aide FR : ${cmd}`);
    assert.ok(terminalEn.aide.commandes[cmd], `aide EN : ${cmd}`);
    assert.equal((await m.lancer(`type ${cmd}`)).code, 0, `${cmd} est une commande`);
  }
  assert.match(await sortie(m, 'help'), /sed \[-nE\]/);
});

// ----- Audit du 10 décembre 2026 : points M, N, O, P ------------------------------------------------------------------------------
import { Disque as DisqueAudit, LIMITES as LIMITES_AUDIT } from '../js/disque.js';
import { creerShell as creerShellAudit } from '../js/shell.js';
import { terminalFr as terminalFrAudit } from '../js/textes-terminal-fr.js';

async function mondeAudit(fichiers = {}) {
  const d = new DisqueAudit(); await d.creerDossier('/p');
  for (const [c, t] of Object.entries(fichiers)) await d.ecrire(`/p/${c}`, t);
  return { d, sh: creerShellAudit({ disque: d, textes: terminalFrAudit, racine: '/p', couleurs: false }) };
}

test('shell : tar, zip et split ne créent plus en douce les dossiers manquants (point M)', async () => {
  const { d, sh } = await mondeAudit({ 'f.txt': 'F' });
  for (const c of ['tar -cf nope/a.tar f.txt', 'zip nope/a.zip f.txt', 'split f.txt nope/x']) {
    const r = await sh.executer(c);
    assert.notEqual(r.code, 0, c);
    assert.match(r.erreur, /Aucun fichier ou dossier|No such file/, c);
  }
  assert.equal(d.existe('/p/nope'), false);
  assert.equal((await sh.executer('mkdir -p nope/x')).code, 0, 'mkdir -p crée toujours les parents');
  assert.equal((await sh.executer('install -D f.txt nope2/y')).code, 0, 'install -D aussi');
});

test('shell : cp -r est « tout ou rien » quand le disque est plein (point N)', async () => {
  const { d, sh } = await mondeAudit();
  for (let i = 0; i < 20; i++) await d.ecrire(`/p/src/f${i}.txt`, 'x'.repeat(1000));
  const avant = LIMITES_AUDIT.octetsTotal;
  try {
    LIMITES_AUDIT.octetsTotal = d.octets + 12_000;
    const r = await sh.executer('cp -r src dst');
    assert.equal(r.code, 1);
    assert.equal(d.existe('/p/dst'), false, 'rien n’est copié, pas même le dossier');
  } finally { LIMITES_AUDIT.octetsTotal = avant; }
});

test('shell : mv qui remplace un fichier ne perd jamais l’ancien si le déplacement échoue (point O)', async () => {
  const { d, sh } = await mondeAudit({ 'f.txt': 'F', 'g.txt': 'G' });
  assert.equal((await sh.executer('mv f.txt g.txt')).code, 0);
  assert.equal(d.lireTexte('/p/g.txt'), 'F');
  assert.deepEqual(d.lister('/p').map((e) => e.nom), ['g.txt'], 'aucun fichier de réserve ne reste');
  const { d: d2, sh: sh2 } = await mondeAudit({ 'f.txt': 'F', 'g.txt': 'G' });
  const vrai = d2.renommer.bind(d2);
  d2.renommer = async (a, b) => { if (a === '/p/f.txt') throw new Error('échec simulé'); return vrai(a, b); };
  const r = await sh2.executer('mv f.txt g.txt');
  assert.notEqual(r.code, 0);
  assert.equal(d2.lireTexte('/p/g.txt'), 'G', 'l’ancien fichier est intact');
  assert.equal(d2.lireTexte('/p/f.txt'), 'F');
  assert.deepEqual(d2.lister('/p').map((e) => e.nom).sort(), ['f.txt', 'g.txt']);
});

test('shell : les commandes qui touchent beaucoup de fichiers ne donnent qu’une notification (point P)', async () => {
  const fichiers = {}; for (let i = 0; i < 400; i++) fichiers[`src/d${i % 10}/f${i}.txt`] = 'x';
  const { d, sh } = await mondeAudit(fichiers);
  let n = 0; d.surChangement(() => { n++; });
  for (const c of ['cp -r src dst', 'chmod -R 700 src', 'find src -name "*.txt" -delete', 'rm -rf dst']) {
    n = 0; assert.equal((await sh.executer(c)).code, 0, c);
    assert.equal(n, 1, `${c} : ${n} notifications`);
  }
});
