import test from 'node:test';
import assert from 'node:assert/strict';
import { creerShell, resoudreChemin, jokerVersRegex, LIMITE_SORTIE } from '../js/shell.js';
import { analyserScript } from '../js/shell-analyse.js';
import { Disque } from '../js/disque.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

async function monde(fichiers = {}, racine = '/p', avecCouleurs = false) {
  const d = new Disque(null, () => Date.parse('2026-11-30T12:00:00Z'));
  await d.charger();
  await d.creerDossier(racine);
  for (const [chemin, contenu] of Object.entries(fichiers)) await d.ecrire(chemin, contenu);
  const ouverts = [];
  const sh = creerShell({ disque: d, textes: terminalFr, racine, ouvrir: (c) => ouverts.push(c), maintenant: () => new Date('2026-11-30T12:00:00Z'), couleurs: avecCouleurs });
  const lancer = async (ligne) => sh.executer(ligne);
  return { d, sh, lancer, ouverts };
}
const sortie = async (m, ligne) => (await m.lancer(ligne)).sortie;
const texteDe = (d, c) => new TextDecoder().decode(d.lire(c));

test('analyse : mots, guillemets, échappements, commentaires', () => {
  const mots = (ligne) => analyserScript(ligne).ast.cmds[0].mots.map((m) => m.map((p) => p.s).join(''));
  assert.deepEqual(mots('echo a  b\tc'), ['echo', 'a', 'b', 'c']);
  assert.deepEqual(mots('echo "a  b" \'c d\' e\\ f'), ['echo', 'a  b', 'c d', 'e f']);
  assert.deepEqual(mots('echo ab"cd"\'ef\''), ['echo', 'abcdef'], 'des parties collées forment un seul mot');
  assert.deepEqual(mots('echo a # un commentaire'), ['echo', 'a']);
  assert.deepEqual(mots('echo a#b'), ['echo', 'a#b'], '# au milieu d’un mot');
  assert.deepEqual(mots('echo ""'), ['echo', ''], 'un mot vide entre guillemets existe');
  assert.deepEqual(analyserScript('').ast.cmds, []);
  assert.deepEqual(analyserScript('   ').ast.cmds, []);
});

test('analyse : tubes, enchaînements, redirections', () => {
  const a = analyserScript('cat f | grep x > out.txt; ls && pwd || echo non').ast;
  assert.equal(a.cmds.length, 2);
  assert.equal(a.cmds[0].t, 'pipe');
  assert.deepEqual(a.cmds[0].cmds[1].redirs.map((r) => [r.fd, r.op]), [[1, '>']]);
  assert.deepEqual(a.cmds.map((c) => c.t), ['pipe', 'ou']);
  assert.equal(a.cmds[1].g.t, 'et', '« && » lie plus fort que « || » ? non : même niveau, de gauche à droite');
  const b = analyserScript('cmd 2> err.txt >> out.txt < in.txt 2>&1').ast.cmds[0];
  assert.deepEqual(b.redirs.map((r) => [r.fd, r.op]), [[2, '>'], [1, '>>'], [0, '<'], [2, '>&']]);
  assert.deepEqual(analyserScript('echo a>b').ast.cmds[0].redirs.map((r) => r.op), ['>'], '« > » collé');
  assert.equal(analyserScript('echo 2').ast.cmds[0].mots.length, 2, 'un chiffre seul est un mot');
});

test('analyse : erreurs de syntaxe', () => {
  assert.equal(analyserScript('echo "a').erreur.type, 'guillemet');
  assert.equal(analyserScript("echo 'a").erreur.type, 'guillemet');
  for (const l of ['| a', 'a |', 'a ||', '&& a', 'a > ', 'a | | b', '; a', 'a ; ; b', 'a && && b', 'a | ; b']) assert.equal(analyserScript(l).erreur?.type, 'syntaxe', l);
  for (const l of ['a ;', 'a;b', 'a && b || c', 'a | b | c', 'a > b', 'a\nb']) assert.equal(analyserScript(l).erreur, undefined, l);
  assert.equal(analyserScript('a ;').ast.cmds.length, 1, 'un point-virgule final est permis');
});

test('resoudreChemin et jokerVersRegex', () => {
  assert.equal(resoudreChemin('/p', 'a/b'), '/p/a/b');
  assert.equal(resoudreChemin('/p/a', '../b'), '/p/b');
  assert.equal(resoudreChemin('/p', '../../..'), '/', 'on ne sort pas de la racine');
  assert.equal(resoudreChemin('/p', '/x/./y'), '/x/y');
  assert.equal(resoudreChemin('/p', '.'), '/p');
  assert.ok(jokerVersRegex('*.js').test('a.js') && !jokerVersRegex('*.js').test('a.jsx') && !jokerVersRegex('*.js').test('a/b.js'));
  assert.ok(jokerVersRegex('a?c').test('abc') && !jokerVersRegex('a?c').test('ac'));
  assert.ok(jokerVersRegex('[ab]x').test('bx') && !jokerVersRegex('[!ab]x').test('ax'));
  assert.ok(jokerVersRegex('a.b').test('a.b') && !jokerVersRegex('a.b').test('axb'), 'le point est littéral');
});

test('pwd, cd, ls : dossier de départ, navigation, invite', async () => {
  const m = await monde({ '/p/a.txt': 'x', '/p/src/b.js': 'y', '/p/src/z/c.js': 'z', '/p/.cache': 'c' });
  assert.equal(await sortie(m, 'pwd'), '/p\n');
  assert.equal(m.sh.invite(), '~');
  assert.equal(await sortie(m, 'ls'), 'a.txt  src\n', 'ls : trié, cachés masqués');
  assert.equal(await sortie(m, 'ls -F'), 'a.txt  src/\n', '« -F » marque les dossiers');
  assert.equal(await sortie(m, 'ls -a'), '.  ..  a.txt  .cache  src\n', '« -a » montre aussi . et .. (ordre de glibc en_US/fr_FR : le point initial est ignoré)');
  assert.equal(await sortie(m, 'ls -A'), 'a.txt  .cache  src\n');
  assert.equal(await sortie(m, 'ls -1 src'), 'b.js\nz\n');
  assert.equal(await sortie(m, 'ls | wc -l'), '2\n', 'dans un tube : un nom par ligne, comme le vrai ls');
  await m.lancer('cd src/z');
  assert.equal(m.sh.invite(), '~/src/z');
  assert.equal(await sortie(m, 'pwd'), '/p/src/z\n');
  await m.lancer('cd ..');
  assert.equal(await sortie(m, 'pwd'), '/p/src\n');
  await m.lancer('cd -');
  assert.equal(await sortie(m, 'pwd'), '/p/src/z\n');
  await m.lancer('cd');
  assert.equal(await sortie(m, 'pwd'), '/p\n');
  await m.lancer('cd /');
  assert.equal(m.sh.invite(), '/');
  const r = await m.lancer('cd nulle-part');
  assert.equal(r.code, 1);
  assert.match(r.erreur, /cd : nulle-part : aucun fichier ou dossier/);
  const r2 = await m.lancer('cd p/a.txt');
  assert.match(r2.erreur, /n’est pas un dossier/);
});

test('ls -l, -R, plusieurs cibles, fichier unique, erreurs', async () => {
  const m = await monde({ '/p/a.txt': 'hello', '/p/src/b.js': 'y' });
  const l = await sortie(m, 'ls -l');
  assert.match(l, /^total 8\n-rw-r--r-- 1 dev dev {4}5 30 nov\. \d\d:\d\d a\.txt\ndrwxr-xr-x 2 dev dev 4096 30 nov\. \d\d:\d\d src\n$/);
  assert.equal(await sortie(m, 'ls a.txt'), 'a.txt\n');
  assert.match(await sortie(m, 'ls -R'), /\.:\na\.txt {2}src\n\n\.\/src:\nb\.js\n/);
  const e = await m.lancer('ls nul');
  assert.equal(e.code, 2);
  assert.match(e.erreur, /ls : nul : aucun fichier/);
  assert.match((await m.lancer('ls -z')).erreur, /option invalide/);
});

test('echo, variables, tilde, guillemets, jokers', async () => {
  const m = await monde({ '/p/a.js': '', '/p/b.js': '', '/p/c.txt': '', '/p/.h.js': '', '/p/s/d.js': '' });
  assert.equal(await sortie(m, 'echo bonjour   le  monde'), 'bonjour le monde\n');
  assert.equal(await sortie(m, 'echo -n x'), 'x');
  assert.equal(await sortie(m, 'echo $HOME ${USER} "$PWD" \'$HOME\''), '/p dev /p $HOME\n');
  assert.equal(await sortie(m, 'echo ~ ~/a'), '/p /p/a\n');
  assert.equal(await sortie(m, 'echo *.js'), 'a.js b.js\n', 'joker : sans les fichiers cachés');
  assert.equal(await sortie(m, 'echo ?.txt [ab].js'), 'c.txt a.js b.js\n');
  assert.equal(await sortie(m, 'echo */*.js'), 's/d.js\n');
  assert.equal(await sortie(m, 'echo "*.js" \\*.js'), '*.js *.js\n', 'joker entre guillemets ou échappé : littéral');
  assert.equal(await sortie(m, 'echo *.rien'), '*.rien\n', 'sans correspondance : le motif reste');
  assert.equal(await sortie(m, 'echo $INCONNUE fin'), 'fin\n', 'une variable inconnue sans guillemets disparaît');
  assert.equal(await sortie(m, 'echo "$INCONNUE" fin'), ' fin\n', 'entre guillemets, elle laisse un mot vide');
  await m.lancer('export X=42');
  assert.equal(await sortie(m, 'echo $X'), '42\n');
  await m.lancer('unset X');
  assert.equal(await sortie(m, 'echo "[$X]"'), '[]\n');
  assert.equal(await sortie(m, 'echo $?'), '0\n');
  await m.lancer('false');
  assert.equal(await sortie(m, 'echo $?'), '1\n');
});

test('cat, head, tail, wc, avec fichiers, entrée standard, numéros, erreurs', async () => {
  const m = await monde({ '/p/a.txt': '1\n2\n3\n4\n5\n', '/p/b.txt': 'x y\nz\n', '/p/bin': new Uint8Array([0, 1, 2]) });
  assert.equal(await sortie(m, 'cat b.txt'), 'x y\nz\n');
  assert.equal(await sortie(m, 'cat -n b.txt'), '     1\tx y\n     2\tz\n');
  assert.equal(await sortie(m, 'cat a.txt b.txt | wc -l'), '7\n');
  assert.equal(await sortie(m, 'head -n 2 a.txt'), '1\n2\n');
  assert.equal(await sortie(m, 'tail -n 2 a.txt'), '4\n5\n');
  assert.equal(await sortie(m, 'cat a.txt | tail -n 1'), '5\n');
  assert.equal(await sortie(m, 'head -n 1 a.txt b.txt'), '==> a.txt <==\n1\n\n==> b.txt <==\nx y\n');
  assert.equal(await sortie(m, 'wc b.txt'), '2 3 6 b.txt\n');
  assert.equal(await sortie(m, 'wc -w b.txt'), '3 b.txt\n');
  assert.match((await m.lancer('cat nul')).erreur, /cat : nul : aucun fichier/);
  assert.match((await m.lancer('cat bin')).erreur, /fichier binaire/);
  assert.match((await m.lancer('cat src')).erreur, /nul|aucun/);
  assert.match((await m.lancer('head -n x a.txt')).erreur, /nombre invalide/);
});

test('mkdir, touch, rm, rmdir, cp, mv', async () => {
  const m = await monde({ '/p/a.txt': 'A', '/p/d/e.txt': 'E' });
  await m.lancer('mkdir x y');
  assert.equal(m.d.type('/p/x'), 'dossier');
  assert.match((await m.lancer('mkdir x')).erreur, /existe déjà/);
  assert.equal((await m.lancer('mkdir -p x u/v/w')).code, 0);
  assert.equal(m.d.type('/p/u/v/w'), 'dossier');
  assert.match((await m.lancer('mkdir s/t')).erreur, /aucun fichier ou dossier/);
  await m.lancer('touch n.txt');
  assert.equal(texteDe(m.d, '/p/n.txt'), '');
  await m.lancer('touch a.txt');
  assert.equal(texteDe(m.d, '/p/a.txt'), 'A', 'touch ne vide pas un fichier existant');
  await m.lancer('cp a.txt b.txt');
  assert.equal(texteDe(m.d, '/p/b.txt'), 'A');
  await m.lancer('cp a.txt x');
  assert.equal(texteDe(m.d, '/p/x/a.txt'), 'A', 'copie dans un dossier');
  assert.match((await m.lancer('cp d y2')).erreur, /c’est un dossier/);
  await m.lancer('cp -r d d2');
  assert.equal(texteDe(m.d, '/p/d2/e.txt'), 'E');
  assert.match((await m.lancer('cp -r d d/dedans')).erreur, /.+/, 'pas dans lui-même');
  await m.lancer('mv b.txt c.txt');
  assert.equal(m.d.existe('/p/b.txt'), false);
  assert.equal(texteDe(m.d, '/p/c.txt'), 'A');
  await m.lancer('mv c.txt n.txt');
  assert.equal(texteDe(m.d, '/p/n.txt'), 'A', 'mv sur un fichier existant le remplace (comme un vrai mv)');
  await m.lancer('mv n.txt a.txt d2');
  assert.equal(m.d.existe('/p/d2/n.txt') && m.d.existe('/p/d2/a.txt'), true);
  assert.match((await m.lancer('mv nul x')).erreur, /nul : aucun fichier/);
  assert.match((await m.lancer('rm d2')).erreur, /c’est un dossier/);
  await m.lancer('rm -r d2');
  assert.equal(m.d.existe('/p/d2'), false);
  await m.lancer('rm nul');
  assert.equal((await m.lancer('rm nul')).code, 1);
  assert.equal((await m.lancer('rm -f nul')).code, 0);
  assert.match((await m.lancer('rmdir d')).erreur, /non vide/);
  await m.lancer('rmdir y');
  assert.equal(m.d.existe('/p/y'), false);
  const racine = await m.lancer('rm -rf /');
  assert.match(racine.erreur, /refus de toucher à la racine/);
  assert.equal(m.d.existe('/p/d/e.txt'), true, 'rien n’a été supprimé');
});

test('supprimer le dossier courant ramène au parent ; mv du dossier courant suit', async () => {
  const m = await monde({ '/p/d/e.txt': 'E' });
  await m.lancer('cd d');
  await m.lancer('rm -r ../d');
  assert.equal(m.sh.cwd(), '/p');
  const m2 = await monde({ '/p/d/e.txt': 'E' });
  await m2.lancer('cd d');
  await m2.lancer('mv ../d ../renomme');
  assert.equal(m2.sh.cwd(), '/p/renomme');
});

test('grep : simple, -i -n -v -c -l -r, tube, plusieurs fichiers, motif invalide', async () => {
  const m = await monde({ '/p/a.txt': 'Alpha\nbeta\nGamma\nalpha beta\n', '/p/s/b.txt': 'beta\ndelta\n' });
  assert.equal(await sortie(m, 'grep beta a.txt'), 'beta\nalpha beta\n');
  assert.equal(await sortie(m, 'grep -i alpha a.txt'), 'Alpha\nalpha beta\n');
  assert.equal(await sortie(m, 'grep -n beta a.txt'), '2:beta\n4:alpha beta\n');
  assert.equal(await sortie(m, 'grep -v a a.txt'), '', 'toutes les lignes contiennent « a »');
  assert.equal(await sortie(m, 'grep -c beta a.txt'), '2\n');
  assert.equal(await sortie(m, 'grep -l beta a.txt s/b.txt'), 'a.txt\ns/b.txt\n');
  assert.equal(await sortie(m, 'grep beta a.txt s/b.txt'), 'a.txt:beta\na.txt:alpha beta\ns/b.txt:beta\n');
  assert.equal(await sortie(m, 'grep -r delta .'), 's/b.txt:delta\n');
  assert.equal(await sortie(m, 'cat a.txt | grep ^G'), 'Gamma\n');
  assert.equal((await m.lancer('grep zzz a.txt')).code, 1, 'aucune correspondance : code 1');
  assert.equal(await sortie(m, 'grep "a.p" a.txt'), 'Alpha\nalpha beta\n'.replace('Alpha\n', '') || '', 'regex : « a.p » = alp en minuscule');
  assert.equal(await sortie(m, 'grep "(" a.txt'), '', 'motif invalide : cherché tel quel');
  assert.match((await m.lancer('grep')).erreur, /motif manquant/);
});

test('find et tree', async () => {
  const m = await monde({ '/p/a.js': '', '/p/s/b.js': '', '/p/s/t/c.txt': '', '/p/.h': '' });
  assert.equal(await sortie(m, 'find . -name "*.js"'), './a.js\n./s/b.js\n');
  assert.equal(await sortie(m, 'find s -type f'), 's/b.js\ns/t/c.txt\n');
  assert.equal(await sortie(m, 'find . -type d'), '.\n./s\n./s/t\n');
  assert.equal(await sortie(m, 'find . -maxdepth 1 -name "*.js"'), './a.js\n');
  assert.equal(await sortie(m, 'find . -iname "A.JS"'), './a.js\n');
  assert.match((await m.lancer('find . -bidule')).erreur, /option invalide/);
  const t = await sortie(m, 'tree');
  assert.equal(t, '.\n├── a.js\n└── s\n    ├── b.js\n    └── t\n        └── c.txt\n\n2 dossiers, 3 fichiers\n');
});

test('sort, uniq, cut, basename, dirname, stat, du, type, history, env', async () => {
  const m = await monde({ '/p/l.txt': 'b\na\nb\nc\n', '/p/n.txt': '10\n9\n100\n', '/p/csv': 'a,b,c\n1,2,3\n' });
  assert.equal(await sortie(m, 'sort l.txt'), 'a\nb\nb\nc\n');
  assert.equal(await sortie(m, 'sort -r l.txt'), 'c\nb\nb\na\n');
  assert.equal(await sortie(m, 'sort -u l.txt'), 'a\nb\nc\n');
  assert.equal(await sortie(m, 'sort -n n.txt'), '9\n10\n100\n');
  assert.equal(await sortie(m, 'sort l.txt | uniq -c'), '      1 a\n      2 b\n      1 c\n');
  assert.equal(await sortie(m, 'cut -d , -f 1,3 csv'), 'a,c\n1,3\n');
  assert.equal(await sortie(m, 'basename /a/b/c.txt'), 'c.txt\n');
  assert.equal(await sortie(m, 'dirname /a/b/c.txt'), '/a/b\n');
  assert.equal(await sortie(m, 'dirname c.txt'), '.\n');
  const texteStat = await sortie(m, 'stat l.txt'); // le texte de GNU stat (les dates sont à l'heure locale)
  assert.match(texteStat, /^ {2}File: l\.txt\n {2}Size: 8 {9}\tBlocks: 8 {9} IO Block: 4096 {3}regular file\nDevice: 0,0\tInode: \d+ +Links: 1\nAccess: \(0644\/-rw-r--r--\) {2}Uid: \( 1000\/ +\w+\) {3}Gid: \( 1000\/ +\w+\)\nAccess: 2026-11-30 \d\d:00:00\.000000000 [+-]\d{4}\nModify: /);
  assert.equal(await sortie(m, 'du l.txt'), '8\tl.txt\n');
  assert.equal(await sortie(m, 'type ls cat'), 'ls est /usr/bin/ls\ncat est /usr/bin/cat\n');
  assert.match((await m.lancer('type nulle')).erreur, /nulle : introuvable/);
  assert.match(await sortie(m, 'history'), /1 {2}sort l\.txt[\s\S]*type ls cat/);
  assert.match(await sortie(m, 'env'), /^HOME=\/p\nHOSTNAME=devstation\nPATH=\/usr\/local\/sbin:\/usr\/local\/bin:\/usr\/bin\nPWD=\/p\nSHELL=\/bin\/devsh\nUSER=dev\n$/);
  assert.equal(await sortie(m, 'whoami'), 'dev\n');
  assert.equal(await sortie(m, 'printf "%s a %d\\n" x 7'), 'x a 7\n');
});

test('redirections : >, >>, <, 2>, 2>&1 ; fichier existant écrasé ou complété', async () => {
  const m = await monde({ '/p/in.txt': 'entrée\n' });
  await m.lancer('echo un > f.txt');
  assert.equal(texteDe(m.d, '/p/f.txt'), 'un\n');
  await m.lancer('echo deux >> f.txt');
  assert.equal(texteDe(m.d, '/p/f.txt'), 'un\ndeux\n');
  await m.lancer('echo trois > f.txt');
  assert.equal(texteDe(m.d, '/p/f.txt'), 'trois\n', '> écrase');
  assert.equal((await m.lancer('echo x > f.txt')).sortie, '', 'rien à l’écran quand on redirige');
  assert.equal(await sortie(m, 'cat < in.txt'), 'entrée\n');
  assert.equal(await sortie(m, 'wc -l < in.txt'), '1\n');
  await m.lancer('ls nul 2> err.txt');
  assert.match(texteDe(m.d, '/p/err.txt'), /ls : nul : aucun fichier/);
  const r = await m.lancer('ls nul 2>&1 | wc -l');
  assert.equal(r.sortie, '1\n', '2>&1 : les erreurs passent dans le tube');
  const e = await m.lancer('cat < nul');
  assert.equal(e.code, 1);
  assert.match(e.erreur, /nul/);
  await m.lancer('cat in.txt > copie.txt');
  assert.equal(texteDe(m.d, '/p/copie.txt'), 'entrée\n');
  assert.match((await m.lancer('echo x > /p')).erreur, /redirection impossible/);
  assert.equal((await m.lancer('echo x > nouveau/dossier/f.txt')).code, 0);
  assert.equal(texteDe(m.d, '/p/nouveau/dossier/f.txt'), 'x\n', 'les dossiers manquants sont créés (comportement du disque virtuel)');
});

test('enchaînements : ; && ||, code de sortie', async () => {
  const m = await monde({ '/p/a': '' });
  assert.equal(await sortie(m, 'echo 1; echo 2'), '1\n2\n');
  assert.equal(await sortie(m, 'true && echo oui'), 'oui\n');
  assert.equal(await sortie(m, 'false && echo oui'), '');
  assert.equal(await sortie(m, 'false || echo plan-b'), 'plan-b\n');
  assert.equal(await sortie(m, 'true || echo non'), '');
  assert.equal(await sortie(m, 'ls nul || echo echec'), 'echec\n');
  assert.equal((await m.lancer('false; true')).code, 0);
  assert.equal((await m.lancer('cmdinconnue')).code, 127);
  assert.match((await m.lancer('cmdinconnue')).erreur, /commande introuvable/);
  assert.equal(await sortie(m, 'cmdinconnue || echo repli'), 'repli\n');
});

test('syntaxe : erreurs affichées, jamais d’exception', async () => {
  const m = await monde();
  const g = await m.lancer('echo "a');
  assert.equal(g.code, 2);
  assert.match(g.erreur, /guillemet non fermé/);
  assert.match((await m.lancer('| ls')).erreur, /erreur de syntaxe/);
  assert.match((await m.lancer('ls |')).erreur, /erreur de syntaxe/);
  assert.match((await m.lancer('echo >')).erreur, /erreur de syntaxe/);
  assert.equal((await m.lancer('')).code, 0);
  assert.equal((await m.lancer('   ')).segments.length, 0);
  assert.equal((await m.lancer('# commentaire')).code, 0);
});

test('help, clear, exit, open, sleep, date', async () => {
  const m = await monde({ '/p/f.js': '' });
  const h = await sortie(m, 'help');
  assert.match(h, /Commandes disponibles/);
  for (const c of ['ls', 'cd', 'grep', 'mkdir', 'tree']) assert.match(h, new RegExp(`\\b${c}\\b`));
  assert.equal((await m.lancer('clear')).effacer, true);
  assert.equal((await m.lancer('exit')).quitter, true);
  await m.lancer('open f.js');
  assert.deepEqual(m.ouverts, ['/p/f.js']);
  assert.match((await m.lancer('open nul')).erreur, /nul/);
  assert.match((await m.lancer('open')).erreur, /fichier manquant/);
  assert.match(await sortie(m, 'date'), /2026/);
  const debut = Date.now();
  await m.lancer('sleep 0.05');
  assert.ok(Date.now() - debut >= 40);
  assert.match((await m.lancer('sleep abc')).erreur, /nombre invalide/);
});

test('complétion : commandes, fichiers, dossiers, après un tube, cachés seulement si demandés', async () => {
  const m = await monde({ '/p/alpha.txt': '', '/p/alb/x': '', '/p/.cache': '', '/p/src/main.js': '' });
  assert.deepEqual(m.sh.completer('gr').candidats, ['grep', 'groups']);
  assert.ok(m.sh.completer('c').candidats.includes('cat') && m.sh.completer('c').candidats.includes('cd'));
  assert.deepEqual(m.sh.completer('cat al').candidats, ['alb/', 'alpha.txt']);
  assert.deepEqual(m.sh.completer('cat s').candidats, ['src/']);
  assert.deepEqual(m.sh.completer('cat src/m').candidats, ['src/main.js']);
  assert.deepEqual(m.sh.completer('cat .c').candidats, ['.cache']);
  assert.ok(!m.sh.completer('cat ').candidats.includes('.cache'));
  assert.ok(m.sh.completer('ls | gr').candidats.includes('grep'), 'après un tube : une commande');
  assert.deepEqual(m.sh.completer('cat al', 6), { debut: 4, fin: 6, candidats: ['alb/', 'alpha.txt'] });
  assert.deepEqual(m.sh.completer('cat zzz').candidats, []);
  const c = m.sh.completer('cat src/');
  assert.equal(c.debut, 4);
});

test('sécurité : on ne sort jamais du disque ; la sortie est plafonnée ; aucune exception', async () => {
  const m = await monde({ '/p/gros.txt': 'x'.repeat(2_000_000) });
  assert.equal(await sortie(m, 'cd ../../.. ; pwd'), '/\n');
  const r = await m.lancer('cat /p/gros.txt');
  assert.equal(r.sortie.length, LIMITE_SORTIE);
  assert.match(r.erreur, /Sortie trop longue/);
  const bizarres = ['echo $(', 'echo ${', 'ls ***', 'cat [', 'grep [ x', 'echo \\', 'cd ""', 'mkdir ""', 'echo `x`', 'echo "\\', '>', '<', '2>&', 'echo a >& 1', 'rm -rf', 'cp', 'mv a', 'echo ' + 'a'.repeat(100000)];
  for (const l of bizarres) await assert.doesNotReject(() => m.lancer(l), l);
});

test('textes du terminal : mêmes clés en français et en anglais, fonctions de même arité, rien de vide', () => {
  const cles = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? cles(v, `${p}${k}.`) : [`${p}${k}`]));
  const lire = (o, c) => c.split('.').reduce((x, k) => x[k], o);
  assert.deepEqual(cles(terminalEn).sort(), cles(terminalFr).sort());
  for (const c of cles(terminalFr)) {
    const a = lire(terminalFr, c); const b = lire(terminalEn, c);
    assert.equal(typeof a, typeof b, c);
    if (typeof a === 'function') {
      assert.equal(a.length, b.length, `${c} : arité`);
      const args = Array.from({ length: a.length }, (_, k) => (k === 0 ? 'x' : 'y'));
      assert.ok(String(a(...args)).length > 2 && String(b(...args)).length > 2, c);
      assert.doesNotMatch(String(a(...args)) + String(b(...args)), /undefined/, c);
    } else assert.ok(String(a).trim() !== '' && String(b).trim() !== '', c);
  }
  // Chaque commande a sa description dans les deux langues
  const commandes = Object.keys(terminalFr.aide.commandes);
  assert.ok(commandes.length >= 35);
});
