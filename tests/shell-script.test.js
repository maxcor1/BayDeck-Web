import test from 'node:test';
import assert from 'node:assert/strict';
import { creerShell } from '../js/shell.js';
import { Disque } from '../js/disque.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

async function monde(fichiers = {}, { lireLigne = null, textes = terminalFr } = {}) {
  const d = new Disque(null, () => Date.parse('2026-11-30T12:00:00Z'));
  await d.charger();
  await d.creerDossier('/p');
  for (const [chemin, contenu] of Object.entries(fichiers)) await d.ecrire(chemin, contenu);
  const sh = creerShell({ disque: d, textes, racine: '/p', maintenant: () => new Date('2026-11-30T12:00:00Z'), couleurs: false, lireLigne });
  return { d, sh, lancer: (l) => sh.executer(l) };
}
const sortie = async (m, l) => (await m.lancer(l)).sortie;
const texteDe = (d, c) => new TextDecoder().decode(d.lire(c));

test('variables : affectation, expansions, guillemets, valeurs par défaut', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'x=5; echo $x ${x} "$x" \'$x\' \\$x'), '5 5 5 $x $x\n');
  assert.equal(await sortie(m, 'echo ${absent:-defaut} ${x:+oui} ${absent:+non}.'), 'defaut oui .\n');
  assert.equal(await sortie(m, 'echo ${absent:=posé}; echo $absent'), 'posé\nposé\n');
  assert.equal(await sortie(m, 'f=archive.tar.gz; echo ${f%.gz} ${f%%.*} ${f#*.} ${f##*.} ${#f}'), 'archive.tar archive tar.gz gz 14\n');
  assert.equal(await sortie(m, 'echo ${f/tar/TAR} ${f//a/A} ${f:0:7} ${f: -2} ${f^^}'), 'archive.TAR.gz Archive.tAr.gz archive gz ARCHIVE.TAR.GZ\n');
  assert.equal(await sortie(m, 'a=1 b=2; echo $a$b'), '12\n');
  assert.equal(await sortie(m, 'X=temp sh -c \'echo $X\'; echo [$X]'), 'temp\n[]\n');
  assert.equal(await sortie(m, 'echo "${jamais:?perdu}"; echo suite'), '');
  assert.match((await m.lancer('echo "${jamais:?perdu}"')).erreur, /jamais : perdu/);
  assert.equal(await sortie(m, 'v=a; v+=b; echo $v'), 'ab\n');
});

test('substitutions $(…), `…` et arithmétique $((…))', async () => {
  const m = await monde({ '/p/a.txt': 'un\ndeux\n' });
  assert.equal(await sortie(m, 'echo $(echo salut) `echo ici` "$(cat a.txt | wc -l)"'), 'salut ici 2\n');
  assert.equal(await sortie(m, 'echo $((2 + 3 * 4)) $(( (2+3) * 4 )) $((7 / 2)) $((7 % 3)) $((2 ** 10))'), '14 20 3 1 1024\n');
  assert.equal(await sortie(m, 'n=3; echo $((n * n)) $((n++)) $n $((--n))'), '9 3 4 3\n');
  assert.equal(await sortie(m, 'echo "[$(echo a b)]" [$(echo a   b)]'), '[a b] [a b]\n');
  assert.equal(await sortie(m, 'echo $(echo x; echo y)'), 'x y\n');
  assert.match((await m.lancer('echo $((1/0))')).erreur, /division par 0/);
  assert.equal(await sortie(m, 'x=$(false); echo $?'), '1\n');
});

test('découpage des mots, jokers, accolades, tilde', async () => {
  const m = await monde({ '/p/a.txt': '', '/p/b.txt': '', '/p/c.md': '' });
  assert.equal(await sortie(m, 'echo *.txt'), 'a.txt b.txt\n');
  assert.equal(await sortie(m, 'echo "*.txt" \'*.md\' \\*'), '*.txt *.md *\n');
  assert.equal(await sortie(m, 'l="x y  z"; set -- $l; echo $#; set -- "$l"; echo $#'), '3\n1\n');
  assert.equal(await sortie(m, 'echo {a,b,c} f{1..3}.js x{01..03} {a..e} pre{1,2}{x,y}'), 'a b c f1.js f2.js f3.js x01 x02 x03 a b c d e pre1x pre1y pre2x pre2y\n');
  assert.equal(await sortie(m, 'echo ~ ~/x "~"'), '/p /p/x ~\n');
  assert.equal(await sortie(m, 'IFS=:; l=a:b:c; for p in $l; do echo $p; done'), 'a\nb\nc\n');
  assert.equal(await sortie(m, 'echo $inconnue|wc -w'), '0\n');
  assert.equal(await sortie(m, 'echo "" | wc -c'), '1\n');
});

test('if / elif / else, test, [ ], [[ ]], && et ||', async () => {
  const m = await monde({ '/p/f.txt': 'x', '/p/d/g': 'y' });
  assert.equal(await sortie(m, 'if [ -f f.txt ]; then echo oui; else echo non; fi'), 'oui\n');
  assert.equal(await sortie(m, 'if [ -d f.txt ]; then echo oui; elif [ -d d ]; then echo dossier; else echo non; fi'), 'dossier\n');
  assert.equal(await sortie(m, 'x=5; [ $x -gt 3 ] && echo grand || echo petit'), 'grand\n');
  assert.equal(await sortie(m, 'x=abc; [[ $x == a* ]] && echo ok; [[ $x =~ ^a(b)c$ ]] && echo regex; [[ -n $x && ! -z $x ]] && echo plein'), 'ok\nregex\nplein\n');
  assert.equal(await sortie(m, 'test "a" = "a" && echo egal; test 3 -lt 2 || echo faux'), 'egal\nfaux\n');
  assert.equal(await sortie(m, 'if ! grep -q zzz f.txt; then echo absent; fi'), 'absent\n');
  assert.equal(await sortie(m, 'if (( 3 > 2 )); then echo math; fi'), 'math\n');
  assert.match((await m.lancer('[ 3 -gt abc ]')).erreur, /nombre entier attendu/);
  assert.equal((await m.lancer('[ 3 -gt abc ]')).code, 2);
  assert.match((await m.lancer('[ -f f.txt')).erreur, /« \] » manquant/);
});

test('for, while, until, break, continue, for arithmétique', async () => {
  const m = await monde({ '/p/a': '', '/p/b': '' });
  assert.equal(await sortie(m, 'for i in 1 2 3; do echo $i; done'), '1\n2\n3\n');
  assert.equal(await sortie(m, 'for f in *; do echo "f:$f"; done'), 'f:a\nf:b\n');
  assert.equal(await sortie(m, 'for i in $(seq 5); do [ $i = 2 ] && continue; [ $i = 4 ] && break; echo $i; done; echo fin $i'), '1\n3\nfin 4\n');
  assert.equal(await sortie(m, 'for ((i=0; i<3; i++)); do echo -n "$i "; done; echo'), '0 1 2 \n');
  assert.equal(await sortie(m, 'n=0; while [ $n -lt 3 ]; do n=$((n+1)); done; echo $n'), '3\n');
  assert.equal(await sortie(m, 'n=3; until [ $n -le 0 ]; do echo -n $n; n=$((n-1)); done; echo'), '321\n');
  assert.equal(await sortie(m, 'for i in 1 2; do for j in a b; do [ $j = b ] && continue 2; echo $i$j; done; done'), '1a\n2a\n');
  assert.equal(await sortie(m, 'for i in 1 2 3; do for j in a b; do echo $i$j; break 2; done; done'), '1a\n');
  assert.equal(await sortie(m, 'set -- x y z; for a; do echo $a; done'), 'x\ny\nz\n');
  assert.equal(await sortie(m, 'while read l; do echo "[$l]"; done < /dev/null; echo ok'), 'ok\n');
});

test('case', async () => {
  const m = await monde();
  const script = 'f() { case "$1" in\n  a|b) echo ab;;\n  [0-9]*) echo nombre;;\n  *.txt) echo texte;;\n  *) echo autre;;\nesac; }\nf a; f 12; f x.txt; f zzz';
  assert.equal(await sortie(m, script), 'ab\nnombre\ntexte\nautre\n');
  assert.equal(await sortie(m, 'case x in y) echo non;; esac; echo $?'), '0\n');
});

test('fonctions : arguments, return, local, récursion', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'saluer() { echo "salut $1 ($#)"; }; saluer Zoé; saluer a b'), 'salut Zoé (1)\nsalut a (2)\n');
  assert.equal(await sortie(m, 'x=global; f() { local x=local; echo $x; }; f; echo $x'), 'local\nglobal\n');
  assert.equal(await sortie(m, 'f() { return 3; echo jamais; }; f; echo $?'), '3\n');
  assert.equal(await sortie(m, 'fact() { if [ $1 -le 1 ]; then echo 1; else echo $(( $1 * $(fact $(( $1 - 1 ))) )); fi; }; fact 5'), '120\n');
  assert.equal(await sortie(m, 'function g { echo "g:$@"; }; g 1 2 3; g "a b" c'), 'g:1 2 3\ng:a b c\n');
  assert.equal(await sortie(m, 'f() { for a in "$@"; do echo "<$a>"; done; }; f "a b" c'), '<a b>\n<c>\n');
  assert.equal(await sortie(m, 'f() { shift; echo $1 $#; }; f a b c'), 'b 2\n');
  assert.match((await m.lancer('r() { r; }; r')).erreur, /récursion/);
});

test('redirections : >, >>, <, 2>, 2>&1, &>, /dev/null, here-document, here-string', async () => {
  const m = await monde({ '/p/in.txt': 'ligne\n' });
  await m.lancer('echo un > o.txt; echo deux >> o.txt');
  assert.equal(texteDe(m.d, '/p/o.txt'), 'un\ndeux\n');
  assert.equal(await sortie(m, 'cat < in.txt'), 'ligne\n');
  assert.equal(await sortie(m, 'cat nope 2> e.txt; cat e.txt | wc -l'), '1\n');
  const r = await m.lancer('cat nope 2>&1 | wc -l');
  assert.equal(r.sortie, '1\n');
  await m.lancer('cat nope in.txt &> tout.txt');
  assert.match(texteDe(m.d, '/p/tout.txt'), /nope[\s\S]*ligne/);
  assert.equal(await sortie(m, 'echo caché > /dev/null; echo visible'), 'visible\n');
  assert.equal(m.d.existe('/dev/null'), false, '« /dev/null » n’est pas un vrai fichier du disque');
  assert.equal(await sortie(m, 'cat <<FIN\nbonjour $USER\nFIN'), 'bonjour dev\n');
  assert.equal(await sortie(m, "cat <<'FIN'\nbonjour $USER\nFIN"), 'bonjour $USER\n');
  assert.equal(await sortie(m, 'cat <<-FIN\n\tindenté\n\tFIN'), 'indenté\n');
  assert.equal(await sortie(m, 'cat <<< "ici $((1+1))"'), 'ici 2\n');
  assert.equal(await sortie(m, 'tr a-z A-Z <<< abc'), 'ABC\n');
  assert.equal(await sortie(m, 'echo err >&2; echo ok 2>/dev/null'), 'ok\n');
  const e = await m.lancer('echo err >&2');
  assert.equal(e.erreur, 'err\n');
  assert.equal(e.sortie, '');
  await m.lancer('{ echo a; echo b; } > grp.txt');
  assert.equal(texteDe(m.d, '/p/grp.txt'), 'a\nb\n');
  await m.lancer('for i in 1 2; do echo $i; done > boucle.txt');
  assert.equal(texteDe(m.d, '/p/boucle.txt'), '1\n2\n');
});

test('groupes { } et sous-shells ( ) : isolation des variables et du dossier', async () => {
  const m = await monde({ '/p/sous/x': '' });
  assert.equal(await sortie(m, 'x=1; (x=2; echo dedans $x); echo dehors $x'), 'dedans 2\ndehors 1\n');
  assert.equal(await sortie(m, 'x=1; { x=2; }; echo $x'), '2\n');
  assert.equal(await sortie(m, '(cd sous; pwd); pwd'), '/p/sous\n/p\n');
  assert.equal(await sortie(m, 'echo a | { read v; echo "[$v]"; }; echo "$v"'), '[a]\n\n');
  assert.equal(await sortie(m, '(exit 3); echo $?'), '3\n');
  assert.equal((await m.lancer('echo avant; exit 4')).quitter, true);
});

test('read : entrée redirigée, découpage en variables, REPLY, lignes', async () => {
  const m = await monde({ '/p/l.txt': 'a 1\nb 2\nc 3' });
  assert.equal(await sortie(m, 'while read nom n; do echo "$nom=$n"; done < l.txt'), 'a=1\nb=2\n', 'comme bash : la dernière ligne sans retour à la ligne n’est pas lue par la boucle');
  assert.equal(await sortie(m, 'while read nom n || [ -n "$nom" ]; do echo "$nom=$n"; done < l.txt'), 'a=1\nb=2\nc=3\n');
  assert.equal(await sortie(m, 'echo "un deux trois quatre" | { read a b c; echo "$a|$b|$c"; }'), 'un|deux|trois quatre\n');
  assert.equal(await sortie(m, 'echo salut | { read; echo $REPLY; }'), 'salut\n');
  assert.equal(await sortie(m, 'printf "x\\ny\\n" | while read -r l; do echo "> $l"; done'), '> x\n> y\n');
  assert.equal(await sortie(m, 'read v < /dev/null; echo $?'), '1\n');
  assert.equal(await sortie(m, 'cat l.txt | while read a b; do n=$((n+1)); done; echo ${n:-0}'), '0\n', 'la boucle d’un tube est un sous-shell');
  const interactif = await monde({}, { lireLigne: async (invite) => (invite === 'nom ? ' ? 'Zoé' : 'inconnu') });
  const lu = await interactif.lancer('read -p "nom ? " n; echo "salut $n"');
  assert.equal(lu.sortie, 'salut Zoé\n');
  assert.equal(lu.erreur, 'nom ? ', 'l’invite va sur la sortie d’erreur, comme dans bash');
});

test('tubes : code de sortie, pipefail, !', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'false | true; echo $?'), '0\n');
  assert.equal(await sortie(m, 'set -o pipefail; false | true; echo $?'), '1\n');
  assert.equal(await sortie(m, '! false; echo $?'), '0\n');
  assert.equal(await sortie(m, 'true && false; echo $?'), '1\n');
  assert.equal(await sortie(m, 'echo a | cat | cat | tr a b'), 'b\n');
});

test('set -e, -u, -x ; trap EXIT ; exit dans un script', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'sh -c \'set -e; echo avant; false; echo après\''), 'avant\n');
  assert.equal(await sortie(m, 'sh -c \'set -e; false || echo toléré; echo suite\''), 'toléré\nsuite\n');
  assert.equal(await sortie(m, 'sh -c \'set -e; if false; then :; fi; echo ok\''), 'ok\n');
  assert.match((await m.lancer('sh -c \'set -u; echo $inconnue\'')).erreur, /inconnue : variable non définie/);
  assert.match((await m.lancer('sh -c \'set -x; echo hop\'')).erreur, /\+ echo hop/);
  assert.equal(await sortie(m, 'sh -c \'trap "echo nettoyage" EXIT; echo travail\''), 'travail\nnettoyage\n');
  assert.equal(await sortie(m, 'sh -c \'exit 7\'; echo $?'), '7\n');
});

test('scripts : sh fichier, ./fichier, source, arguments, eval, alias, type', async () => {
  const m = await monde({
    '/p/s.sh': '#!/bin/sh\necho "args: $# $1 $2 $0"\nx=modifié\n',
    '/p/lib.sh': 'ajouter() { echo $(($1 + $2)); }\nconstante=42\n',
  });
  assert.equal(await sortie(m, 'x=orig; sh s.sh a b; echo $x'), 'args: 2 a b s.sh\norig\n');
  assert.equal((await m.lancer('./s.sh u v')).code, 126, 'sans le droit d\'exécution : Permission denied');
  assert.equal(await sortie(m, 'chmod +x s.sh; ./s.sh u v'), 'args: 2 u v ./s.sh\n');
  assert.equal(await sortie(m, 'source lib.sh; ajouter 2 3; echo $constante; . lib.sh'), '5\n42\n');
  assert.equal(await sortie(m, 'eval "y=5; echo \\$y"'), '5\n');
  assert.equal(await sortie(m, 'alias ll="ls -1"; ll; type ll'), 'lib.sh\ns.sh\nll est un alias pour « ls -1 »\n');
  assert.equal(await sortie(m, 'unalias ll; ll'), '');
  assert.match((await m.lancer('ll')).erreur, /introuvable/);
  assert.match((await m.lancer('./nope.sh')).erreur, /aucun fichier/);
  assert.equal(await sortie(m, 'f() { :; }; type f; type -t f; type -t cat; type -t nope'), 'f est une fonction\nf () \n{ \n    :\n}\nfunction\nfile\n'); // comme bash : « type » montre aussi le corps
  assert.equal(await sortie(m, 'command -v cat; command echo direct'), '/usr/bin/cat\ndirect\n');
});

test('plusieurs lignes, commentaires, continuation, erreurs de syntaxe, estIncomplet', async () => {
  const m = await monde();
  assert.equal(await sortie(m, '# début\nx=1 # fin de ligne\nif [ $x = 1 ]; then\n  echo un\nfi'), 'un\n');
  assert.equal(await sortie(m, 'echo a \\\nb'), 'a b\n');
  assert.equal(await sortie(m, 'echo a &&\n echo b |\n cat'), 'a\nb\n');
  for (const l of ['if true', 'if true; then', 'for i in 1 2; do', 'while true; do', 'echo "a', "echo 'a", 'echo $(', 'f() {', 'a |', 'a &&', 'case x in', 'cat <<EOF\nx']) assert.equal(m.sh.estIncomplet(l), true, l);
  for (const l of ['echo a', 'if true; then :; fi', 'x=1', '', '# c', 'for i in 1; do :; done']) assert.equal(m.sh.estIncomplet(l), false, l);
  const r = await m.lancer('if true; then fi');
  assert.equal(r.code, 2);
  assert.match(r.erreur, /erreur de syntaxe/);
  assert.equal(await sortie(m, 'echo }'), '}\n');
  assert.match((await m.lancer('fi')).erreur, /erreur de syntaxe/);
  const t = await m.lancer('a=(1 | 2)');
  assert.match(t.erreur, /tableau mal formé/);
});

test('autres commandes : xargs, printf -v, let, expr, declare, readonly, env, export, unset', async () => {
  const m = await monde({ '/p/a.txt': 'x', '/p/b.txt': 'y' });
  assert.equal(await sortie(m, 'echo a b c | xargs -n 1 echo'), 'a\nb\nc\n');
  assert.equal(await sortie(m, 'ls *.txt | xargs cat'), 'xy');
  assert.equal(await sortie(m, 'printf "%s\\n" 1 2 | xargs -I {} echo n{}'), 'n1\nn2\n');
  assert.equal(await sortie(m, 'printf -v v "%03d" 7; echo $v'), '007\n');
  assert.equal(await sortie(m, 'let "a = 2 + 3" b=a*2; echo $a $b'), '5 10\n');
  assert.equal(await sortie(m, 'expr 2 + 3; expr length abcd; expr substr hello 2 3; expr 5 \\> 3'), '5\n4\nell\n1\n');
  assert.equal(await sortie(m, 'readonly K=1; echo $K'), '1\n');
  assert.match((await m.lancer('readonly Q=1; Q=2')).erreur, /lecture seule/);
  assert.equal(await sortie(m, 'declare -i n=2+3; echo $n'), '5\n');
  assert.equal(await sortie(m, 'export FOO=bar; env | grep ^FOO; printenv FOO; unset FOO; echo [$FOO]'), 'FOO=bar\nbar\n[]\n');
  assert.equal(await sortie(m, 'env A=1 sh -c \'echo $A\'; echo [$A]'), '1\n[]\n');
  assert.equal(await sortie(m, 'false; echo $?; true; echo $?'), '1\n0\n');
  assert.equal(await sortie(m, 'echo $$ | grep -c "^[0-9]*$"'), '1\n');
});

test('interruption et limites : boucle infinie, sortie trop grosse', async () => {
  const m = await monde();
  const p = m.lancer('while true; do :; done');
  await new Promise((ok) => setTimeout(ok, 30));
  m.sh.interrompre();
  const r = await p;
  assert.equal(r.code, 130);
  assert.match(r.erreur, /\^C/);
  const longue = await m.lancer('while true; do echo xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx; done');
  assert.match(longue.erreur, /trop longue/);
  assert.equal((await m.lancer('echo encore là')).sortie, 'encore là\n', 'le shell reste utilisable après une interruption');
});

test('sortie en continu : surSegment reçoit les morceaux à mesure', async () => {
  const m = await monde();
  const vus = [];
  await m.sh.executer('for i in 1 2 3; do echo $i; done', { surSegment: (s) => vus.push(s.texte) });
  assert.deepEqual(vus, ['1\n', '2\n', '3\n']);
});

test('textes anglais : les erreurs du scripting sont traduites', async () => {
  const m = await monde({}, { textes: terminalEn });
  assert.match((await m.lancer('echo $((1/0))')).erreur, /division by 0/);
  assert.match((await m.lancer('[ 1 -eq x ]')).erreur, /integer expression expected/);
  assert.match((await m.lancer('if true; then fi')).erreur, /syntax error/);
  assert.match((await m.lancer('readonly Q=1; Q=2')).erreur, /readonly/);
});
