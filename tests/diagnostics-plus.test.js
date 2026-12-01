import test from 'node:test';
import assert from 'node:assert/strict';
import { analyser, LANGUES_ANALYSEES } from '../js/diagnostics.js';
import { NOMS_LANGUES } from '../js/lexiques.js';

const codes = (texte, langue) => analyser(texte, langue).map((p) => p.code);
/** Le texte, avec la position repérée par le problème. */
const lieu = (texte, langue, code) => { const p = analyser(texte, langue).find((x) => x.code === code); return p ? texte.slice(p.d, p.f) : null; };
const a = (texte, langue, ...attendus) => { const c = codes(texte, langue); for (const x of attendus) assert.ok(c.includes(x), `« ${x} » absent de ${JSON.stringify(c)} pour ${JSON.stringify(texte)}`); };
const pas = (texte, langue, ...refuses) => { const c = codes(texte, langue); for (const x of refuses) assert.ok(!c.includes(x), `« ${x} » présent à tort dans ${JSON.stringify(c)} pour ${JSON.stringify(texte)}`); };
const propre = (texte, langue) => assert.deepEqual(codes(texte, langue), [], `${langue} : ${JSON.stringify(texte)}`);

test('toutes les langues colorées sont analysées, sauf JSX et TSX (texte mêlé de HTML), diff et ignore', () => {
  for (const l of Object.keys(NOMS_LANGUES)) assert.equal(LANGUES_ANALYSEES.has(l), !['jsx', 'tsx', 'diff', 'ignore'].includes(l), l); // un diff et un fichier ignore n'ont rien à analyser
});

test('commentaires à traiter : TODO, FIXME, HACK, XXX dans tous les langages à commentaires', () => {
  a('// TODO: finir\nlet a;', 'js', 'commentaire-a-faire');
  a('# FIXME plus tard\nx = 1\n', 'py', 'commentaire-a-faire');
  a('/* HACK */ a { color: red; }', 'css', 'commentaire-a-faire');
  a('<!-- TODO -->', 'html', 'commentaire-a-faire');
  assert.equal(lieu('// TODO: finir', 'js', 'commentaire-a-faire'), 'TODO');
  pas('const todo = 1; const s = "TODO";', 'js', 'commentaire-a-faire');
});

test('JSON : clé en double (avertissement) ; valable sinon', () => {
  const p = analyser('{"a": 1, "b": {"a": 2}, "a": 3}', 'json');
  assert.deepEqual(p.map((x) => [x.code, x.severite]), [['json-cle-en-double', 'avertissement']]);
  assert.equal(p[0].params.cle, 'a');
  propre('{"a": {"a": 1}, "b": [{"a": 1}, {"a": 2}]}', 'json');
  a('{"a\\u0062": 1, "ab": 2}', 'json', 'json-cle-en-double');
});

test('JavaScript : égalité faible, var, console, debugger, eval, NaN', () => {
  a('if (a == b) {}', 'js', 'js-egalite-faible');
  a('if (a != b) {}', 'js', 'js-egalite-faible');
  pas('if (a === b || a !== c || a == null || null != b) {}', 'js', 'js-egalite-faible');
  a('var x = 1;', 'js', 'js-var');
  pas('const variable = 1; obj.var = 2;', 'js', 'js-var');
  a('console.log("a");', 'js', 'js-console');
  pas('console.error("a"); myconsole.log(1);', 'js', 'js-console');
  a('debugger;', 'js', 'js-debugger');
  a('eval("1")', 'js', 'js-eval');
  pas('obj.eval(1); const evaluate = 1;', 'js', 'js-eval');
  a('if (x === NaN) {}', 'js', 'js-comparaison-nan');
  pas('if (Number.isNaN(x)) {}', 'js', 'js-comparaison-nan');
  assert.equal(lieu('if (a == b) {}', 'js', 'js-egalite-faible'), '==');
});

test('JavaScript : const sans valeur, instruction vide, déclaration en double', () => {
  a('const x;', 'js', 'js-const-sans-valeur');
  pas('const x = 1; for (const k of l) {}', 'js', 'js-const-sans-valeur');
  a('if (a);', 'js', 'js-instruction-vide');
  pas('do { x++; } while (x < 3);', 'js', 'js-instruction-vide');
  a('let a = 1;\nlet a = 2;', 'js', 'js-declaration-en-double');
  a('const a = 1;\nfunction f() {}\nclass a {}', 'js', 'js-declaration-en-double');
  pas('let a = 1;\n{ let a = 2; }\nfunction f() { let a = 3; }', 'js', 'js-declaration-en-double');
  pas('for (let i = 0; i < 3; i++) {}\nfor (let i = 0; i < 3; i++) {}', 'js', 'js-declaration-en-double');
  pas('var a = 1;\nvar a = 2;', 'js', 'js-declaration-en-double');
});

test('JavaScript : typeof invalide, code inatteignable, affectation dans une condition, catch vide', () => {
  a('if (typeof x === "strng") {}', 'js', 'js-typeof-invalide');
  pas('if (typeof x === "string" || typeof y !== "undefined" || typeof z == "function") {}', 'js', 'js-typeof-invalide');
  a('function f() {\n  return 1;\n  g();\n}', 'js', 'js-code-inatteignable');
  a('while (1) {\n  break;\n  x++;\n}', 'js', 'js-code-inatteignable');
  pas('function f() {\n  if (a) return 1;\n  g();\n}', 'js', 'js-code-inatteignable');
  pas('function f() {\n  return 1;\n}\nfunction g() {}', 'js', 'js-code-inatteignable');
  pas('switch (x) {\n  case 1:\n    return 1;\n  case 2:\n    break;\n  default:\n    return 3;\n}', 'js', 'js-code-inatteignable');
  a('if (a = b) {}', 'js', 'affectation-condition');
  a('while (x = next()) {}', 'js', 'affectation-condition');
  pas('if (a === b && c <= d && e >= f && g != h) {}', 'js', 'affectation-condition');
  pas('if (items.some((x) => x = 1)) {}', 'js', 'affectation-condition');
  a('try { a(); } catch (e) {}', 'js', 'catch-vide');
  pas('try { a(); } catch (e) { log(e); }', 'js', 'catch-vide');
});

test('TypeScript : les mêmes règles ; JSX et TSX ne sont pas analysés', () => {
  a('let a: number = 1;\nlet a: string = "x";', 'ts', 'js-declaration-en-double');
  a('if (a == b) {}', 'ts', 'js-egalite-faible');
  propre('interface A { x: number }\nconst a: A = { x: 1 };\n', 'ts');
  assert.deepEqual(codes('const a = <div>It\'s</div>;', 'jsx'), []);
});

test('Python : indentation, deux-points, affectation, print Python 2', () => {
  propre('def f(x):\n    if x:\n        return 1\n    return 2\n\nclass A:\n    def m(self):\n        pass\n', 'py');
  a('def f():\nreturn 1\n', 'py', 'py-indentation-manquante');
  a('x = 1\n    y = 2\n', 'py', 'py-indentation-inattendue');
  a('def f():\n        a = 1\n    b = 2\n', 'py', 'py-indentation-incoherente');
  a('if x:\n\ty = 1\n \tz = 2\n', 'py', 'py-indentation-melangee');
  a('def f()\n    pass\n', 'py', 'py-deux-points-manquants');
  a('if x == 1\n    pass\n', 'py', 'py-deux-points-manquants');
  a('else\n', 'py', 'py-deux-points-manquants');
  propre('if x: return 1\nd = {"a": 1}\nl = lambda: 2\nx = d["a"] if d else 3\n', 'py');
  a('if x = 1:\n    pass\n', 'py', 'py-affectation-condition');
  pas('if x == 1:\n    pass\nif (y := f()):\n    pass\nf(a=1)\n', 'py', 'py-affectation-condition');
  a('print "bonjour"\n', 'py', 'py-print-python2');
  a('print x\n', 'py', 'py-print-python2');
  pas('print("a")\nprint\nprint = 3\n', 'py', 'py-print-python2');
  pas('x = (1 +\n     2)\ny = [\n    1,\n  2,\n]\n', 'py', 'py-indentation-incoherente', 'py-indentation-inattendue');
  pas('s = """\n   texte\n  indenté bizarrement\n"""\nx = 1\n', 'py', 'py-indentation-inattendue', 'py-indentation-incoherente');
  pas('x = 1 + \\\n    2\n', 'py', 'py-indentation-inattendue');
});

test('Python : self manquant, comparaison avec None, except nu, import *, valeur par défaut modifiable, import inutile', () => {
  a('class A:\n    def m(x):\n        pass\n', 'py', 'py-self-manquant');
  pas('class A:\n    def m(self):\n        pass\n    @staticmethod\n    def s(x):\n        pass\n    @classmethod\n    def c(cls):\n        pass\n', 'py', 'py-self-manquant');
  pas('def f(x):\n    pass\n', 'py', 'py-self-manquant');
  a('if x == None:\n    pass\n', 'py', 'py-comparaison-none');
  a('try:\n    pass\nexcept:\n    pass\n', 'py', 'py-except-nu');
  pas('try:\n    pass\nexcept ValueError:\n    pass\n', 'py', 'py-except-nu');
  a('from os import *\n', 'py', 'py-import-etoile');
  a('def f(a=[]):\n    pass\n', 'py', 'py-defaut-mutable');
  a('def f(a={}):\n    pass\n', 'py', 'py-defaut-mutable');
  pas('def f(a=None, b=1):\n    pass\n', 'py', 'py-defaut-mutable');
  a('import os\nimport sys\nprint(sys.argv)\n', 'py', 'py-import-inutilise');
  assert.equal(lieu('import os\nimport sys\nprint(sys.argv)\n', 'py', 'py-import-inutilise'), 'os');
  pas('import os\nprint(os.name)\nfrom a import b as c\nprint(c)\nimport x.y\nx.y.z()\n', 'py', 'py-import-inutilise');
  a('from m import a, b\nprint(a)\n', 'py', 'py-import-inutilise');
  pas('from __future__ import annotations\n', 'py', 'py-import-inutilise');
});

test('Go : package, imports inutilisés (bibliothèque standard), else sur sa ligne', () => {
  a('func main() {}\n', 'go', 'go-package-manquant');
  propre('package main\n\nimport (\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tfmt.Println(os.Args)\n}\n', 'go');
  a('package main\n\nimport (\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tfmt.Println(1)\n}\n', 'go', 'go-import-inutilise');
  assert.equal(lieu('package main\nimport "os"\nfunc main() {}\n', 'go', 'go-import-inutilise'), '"os"');
  pas('package main\nimport "net/http"\nfunc main() { http.Get("x") }\n', 'go', 'go-import-inutilise');
  pas('package main\nimport (\n\t_ "embed"\n\tx "github.com/a/b"\n)\n', 'go', 'go-import-inutilise');
  a('package main\nfunc f() {\n\tif a {\n\t}\n\telse {\n\t}\n}\n', 'go', 'go-else-ligne');
  pas('package main\nfunc f() {\n\tif a {\n\t} else {\n\t}\n}\n', 'go', 'go-else-ligne');
});

test('Rust, C, Java, C#, Kotlin, Swift, PHP : règles propres', () => {
  a('fn f() { let x = a.unwrap(); }', 'rs', 'rs-unwrap');
  a('fn f() { dbg!(x); todo!(); }', 'rs', 'rs-dbg', 'rs-todo-macro');
  pas('fn f() { let x = a.unwrap_or(1); }', 'rs', 'rs-unwrap');
  a('int main() { char b[3]; gets(b); strcpy(b, "x"); }', 'c', 'c-fonction-dangereuse');
  pas('int main() { fgets(b, 3, f); }', 'c', 'c-fonction-dangereuse');
  a('int main() { if (a = 1) {} }', 'c', 'affectation-condition');
  a('class A { void f() { if (s == "x") {} } }', 'java', 'java-egalite-chaine');
  a('class A { void f() { try {} catch (Exception e) { e.printStackTrace(); } } }', 'java', 'java-printstacktrace');
  a('class A { async void F() {} }', 'cs', 'cs-async-void');
  a('fun f() { val x = a!! }', 'kt', 'kt-double-bang');
  pas('fun f() { if (a != b) {} }', 'kt', 'kt-double-bang');
  a('func f() { let x = try! g() }', 'swift', 'swift-force');
  a('<?php\nif ($a == $b) {}\nvar_dump($a);\neval($c);\nmysql_query("x");\n', 'php', 'php-egalite-faible', 'php-debug', 'php-eval', 'php-mysql-obsolete');
  propre('<p>L\'apostrophe</p>\n<?php\n$a = 1;\n?>\n', 'php');
});

test('Ruby, Lua, Shell : blocs non fermés ou en trop', () => {
  propre('def f(x)\n  if x\n    puts 1\n  end\nend\n', 'rb');
  a('def f(x)\n  if x\n    puts 1\nend\n', 'rb', 'rb-end-manquant');
  a('def f\nend\nend\n', 'rb', 'rb-end-en-trop');
  propre('x = 1 if y\nputs 2 unless z\n[1].each do |i|\n  puts i\nend\n', 'rb');
  propre('while x do\n  y\nend\n', 'rb');
  propre('function f()\n  if a then\n    for i = 1, 3 do\n      g()\n    end\n  end\nend\n', 'lua');
  a('function f()\n  if a then\n    g()\nend\n', 'lua', 'lua-end-manquant');
  a('end\n', 'lua', 'lua-end-en-trop');
  propre('repeat\n  x = x + 1\nuntil x > 3\n', 'lua');
  a('if a != b then end', 'lua', 'lua-different-invalide');
  a('x += 1', 'lua', 'lua-operateur-invalide');
  pas('if a ~= b and c <= d then end', 'lua', 'lua-different-invalide', 'lua-operateur-invalide');
  propre('if [ "$a" = b ]; then\n  echo ok\nfi\nfor i in 1 2; do\n  echo $i\ndone\ncase $x in\n  a) echo a;;\nesac\n', 'sh');
  a('if [ "$a" = b ]; then\n  echo ok\n', 'sh', 'sh-bloc-non-ferme');
  a('echo ok\nfi\n', 'sh', 'sh-fermeture-inattendue');
  a('for i in 1 2; do\n  echo $i\n', 'sh', 'sh-bloc-non-ferme');
  a('nom = "x"\n', 'sh', 'sh-affectation-espaces');
  pas('nom="x"\necho "if fi done"\n# if sans fin\n', 'sh', 'sh-bloc-non-ferme', 'sh-fermeture-inattendue');
});

test('SQL : DELETE / UPDATE sans WHERE, SELECT *, = NULL', () => {
  a('DELETE FROM t;', 'sql', 'sql-delete-sans-where');
  a('update t set a = 1;', 'sql', 'sql-update-sans-where');
  pas('DELETE FROM t WHERE id = 1; UPDATE t SET a = 1 WHERE b = 2;', 'sql', 'sql-delete-sans-where', 'sql-update-sans-where');
  a('SELECT * FROM t;', 'sql', 'sql-select-etoile');
  pas('SELECT count(*) FROM t;', 'sql', 'sql-select-etoile');
  a('SELECT a FROM t WHERE b = NULL;', 'sql', 'sql-egal-null');
  pas("SELECT a FROM t WHERE b IS NULL AND c = 'NULL';", 'sql', 'sql-egal-null');
});

test('YAML : tabulation, clés en double, espace après les deux-points', () => {
  propre('a: 1\nb:\n  c: 2\n  d: [1, 2]\nliste:\n  - x: 1\n    y: 2\n  - x: 3\n    y: 4\ntexte: |\n  a: pas une clé\n  a: encore\n', 'yaml');
  a('a: 1\na: 2\n', 'yaml', 'yaml-cle-en-double');
  a('a:\n  b: 1\n  b: 2\n', 'yaml', 'yaml-cle-en-double');
  pas('a:\n  b: 1\nc:\n  b: 2\n', 'yaml', 'yaml-cle-en-double');
  a('a:\n\tb: 1\n', 'yaml', 'yaml-tabulation');
  a('a:b\n', 'yaml', 'yaml-espace-apres-deux-points');
  pas('url: http://x.y/z\nheure: "12:30"\n', 'yaml', 'yaml-espace-apres-deux-points');
});

test('TOML : tables et clés en double, valeurs invalides ou absentes', () => {
  propre('titre = "x"\n[a]\nb = 1\nc = [1,\n  2]\n[[liste]]\nd = true\n[[liste]]\nd = false\n', 'toml');
  a('[a]\nb = 1\n[a]\nc = 2\n', 'toml', 'toml-table-en-double');
  a('[a]\nb = 1\nb = 2\n', 'toml', 'toml-cle-en-double');
  pas('[a]\nb = 1\n[c]\nb = 2\n', 'toml', 'toml-cle-en-double');
  a('a =\n', 'toml', 'toml-valeur-manquante');
  a('a = bonjour\n', 'toml', 'toml-valeur-invalide');
  a('quelque chose\n', 'toml', 'toml-ligne-invalide');
});

test('INI : section non fermée, clé en double', () => {
  a('[section\na = 1\n', 'ini', 'ini-section-non-fermee');
  a('A=1\nB=2\nA=3\n', 'ini', 'ini-cle-en-double');
  pas('[s]\na = 1\na = 2\n', 'ini', 'ini-cle-en-double'); // fichier à sections : des clés répétées sont normales (php.ini, systemd…)
  pas('[s]\na = 1\n[t]\na = 2\n', 'ini', 'ini-cle-en-double');
});

test('Dockerfile : FROM, instructions, version, ADD, CMD multiples', () => {
  propre('FROM node:20-alpine\nWORKDIR /app\nCOPY . .\nRUN npm install && \\\n    npm run build\nCMD ["node", "x.js"]\n', 'dockerfile');
  a('RUN echo\nFROM node:20\n', 'dockerfile', 'docker-from-manquant');
  pas('ARG V=1\nFROM node:$V\n', 'dockerfile', 'docker-from-manquant');
  a('FROM node:20\nRUNN echo\n', 'dockerfile', 'docker-instruction-inconnue');
  a('FROM node\n', 'dockerfile', 'docker-latest');
  a('FROM node:latest\n', 'dockerfile', 'docker-latest');
  pas('FROM scratch\nFROM node:20 AS build\n', 'dockerfile', 'docker-latest');
  a('FROM node:20\nADD . /app\n', 'dockerfile', 'docker-add');
  pas('FROM node:20\nADD https://x.y/z.txt /a\nADD app.tar.gz /a\n', 'dockerfile', 'docker-add');
  a('FROM node:20\nCMD a\nCMD b\n', 'dockerfile', 'docker-cmd-multiple');
});

test('Makefile : tabulation manquante, variable non fermée', () => {
  propre('all: main.o\n\t$(CC) -o app main.o\n\nclean:\n\trm -f *.o\n', 'make');
  a('all: main.o\n    $(CC) -o app main.o\n', 'make', 'make-tabulation-manquante');
  pas('ifeq ($(X),1)\n    A = 2\nendif\n', 'make', 'make-tabulation-manquante');
  a('A = $(B\n', 'make', 'make-variable-non-fermee');
});

test('XML : balises, racine unique, entités, attributs sans guillemets, déclaration', () => {
  propre('<?xml version="1.0"?>\n<racine a="1"><item/><item>x &amp; y</item><![CDATA[ a < b ]]></racine>\n', 'xml');
  a('<a><b></a>', 'xml', 'balise-mal-fermee');
  a('<a>', 'xml', 'balise-non-fermee');
  a('<a/><b/>', 'xml', 'xml-plusieurs-racines');
  a('<a>x & y</a>', 'xml', 'xml-entite-invalide');
  a('<a b=1/>', 'xml', 'xml-attribut-sans-guillemets');
  a('\n<?xml version="1.0"?><a/>', 'xml', 'xml-declaration-tardive');
  a('<a><br></a>', 'xml', 'balise-mal-fermee');
  a('<A></a>', 'xml', 'balise-fermante-orpheline');
  pas('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>', 'xml', 'balise-mal-fermee');
});

test('CSS : propriété inconnue, valeur manquante, point-virgule oublié, couleur, unité, doublon, règle vide', () => {
  propre('a { color: red; margin: 0 auto; background: url(data:image/png;base64,AAAA); --x: 1; -webkit-appearance: none; }\n@media (min-width: 600px) { b { width: 50%; } }\n', 'css');
  a('a { colour: red; }', 'css', 'css-propriete-inconnue');
  pas('a { --couleur: red; -moz-box-sizing: border-box; }', 'css', 'css-propriete-inconnue');
  a('a { color: ; }', 'css', 'css-valeur-manquante');
  a('a {\n  color: red\n  margin: 0;\n}', 'css', 'css-point-virgule-manquant');
  a('a { color: #12; }', 'css', 'css-couleur-invalide');
  a('a { color: #gggggg; }', 'css', 'css-couleur-invalide');
  pas('a { color: #123; background: #1234; border-color: #123456; outline-color: #12345678; }', 'css', 'css-couleur-invalide');
  a('a { width: 10; }', 'css', 'css-unite-manquante');
  pas('a { width: 0; line-height: 1.5; margin: 0 10px; z-index: 3; }', 'css', 'css-unite-manquante');
  a('a { color: red; color: red; }', 'css', 'css-declaration-en-double');
  pas('a { display: block; display: flex; }', 'css', 'css-declaration-en-double');
  a('a { }', 'css', 'css-regle-vide');
  pas('a { b { color: red; } }', 'css', 'css-regle-vide');
  a('@bidule { }', 'css', 'css-regle-inconnue');
  pas('@media print { a { color: red; } } @font-face { font-family: x; src: url(a.woff); }', 'css', 'css-regle-inconnue', 'css-propriete-inconnue');
});

test('HTML : accessibilité et qualité de la page', () => {
  propre('<!doctype html>\n<html lang="fr">\n<head><meta charset="utf-8"><title>t</title></head>\n<body><h1>a</h1><h2>b</h2><img src="a.png" alt="x"><a href="#b" target="_blank" rel="noopener">l</a><h2 id="b">c</h2></body>\n</html>\n', 'html');
  a('<img src="a.png">', 'html', 'html-img-sans-alt');
  a('<html><body></body></html>', 'html', 'html-lang-manquant');
  a('<head></head>', 'html', 'html-title-manquant', 'html-charset-manquant');
  a('<a href="x" target="_blank">l</a>', 'html', 'html-target-blank');
  pas('<a href="x" target="_blank" rel="noreferrer">l</a>', 'html', 'html-target-blank');
  a('<center>x</center>', 'html', 'html-balise-obsolete');
  a('<dvi>x</dvi>', 'html', 'html-balise-inconnue');
  pas('<mon-bouton>x</mon-bouton><svg><linearGradient/></svg>', 'html', 'html-balise-inconnue');
  a('<input type="txt">', 'html', 'html-input-type-invalide');
  a('<p tabindex="3"></p>', 'html', 'html-tabindex-positif');
  a('<p id="a b"></p>', 'html', 'html-id-espace');
  a('<h1>a</h1><h1>b</h1>', 'html', 'html-plusieurs-h1');
  a('<h1>a</h1><h3>b</h3>', 'html', 'html-titre-saute');
  a('<a href="#nulle-part">l</a>', 'html', 'html-ancre-inconnue');
  pas('<a href="#ici">l</a><p id="ici"></p><a href="#top">t</a>', 'html', 'html-ancre-inconnue');
  a('<label for="champ">x</label>', 'html', 'html-label-cible-inconnue');
  pas('<label for="champ">x</label><input id="champ">', 'html', 'html-label-cible-inconnue');
});

test('Markdown : titres, liens, images, références, tableaux', () => {
  propre('# Titre\n\n## Sous-titre\n\n[lien](http://x.y) et ![image](a.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n', 'md');
  a('#Titre\n', 'md', 'md-titre-sans-espace');
  a('# A\n### B\n', 'md', 'md-titre-saute');
  a('# A\n# A\n', 'md', 'md-titre-en-double');
  a('un [lien](http://x.y\n', 'md', 'md-lien-non-ferme');
  a('un [lien] (http://x.y)\n', 'md', 'md-lien-espace');
  a('![](a.png)\n', 'md', 'md-image-sans-texte');
  a('[lien]()\n', 'md', 'md-lien-vide');
  a('[texte][ref]\n', 'md', 'md-reference-inconnue');
  pas('[texte][ref]\n\n[ref]: http://x.y\n', 'md', 'md-reference-inconnue');
  a('| a | b |\n|---|---|\n| 1 | 2 | 3 |\n', 'md', 'md-tableau-colonnes');
  pas('```\n#pas un titre\n[x]()\n```\n', 'md', 'md-titre-sans-espace', 'md-lien-vide');
  pas('`[x]()` et `#a`', 'md', 'md-lien-vide');
});

test('erreurs de signes dans les nouveaux langages (chaînes, commentaires et accolades)', () => {
  a('fn main() { println!("a"); ', 'rs', 'ouvert-non-ferme');
  a('def f(:\n    pass\n', 'py', 'ouvert-non-ferme');
  a('x = "jamais fermée\n', 'py', 'chaine-non-terminee');
  a('s = """jamais fermée', 'py', 'chaine-non-terminee');
  a('/* jamais fermé', 'c', 'commentaire-non-termine');
  a('class A { void f() { } ', 'java', 'ouvert-non-ferme');
  pas("fn f<'a>(x: &'a str) -> char { 'z' }", 'rs', 'chaine-non-terminee', 'ouvert-non-ferme');
  pas('echo "(" ; echo \')\'\n', 'sh', 'ouvert-non-ferme', 'ferme-sans-ouvrir');
  pas('case $x in\n  a) echo a;;\nesac\n', 'sh', 'ferme-sans-ouvrir');
});

test('robustesse : aucune exception ni boucle sur des entrées aléatoires, dans toutes les langues analysées', () => {
  const morceaux = ['"', "'", '`', '/*', '*/', '//', '#', '--', '"""', '<?php', '?>', '{', '}', '(', ')', '[', ']', '\n', ' ', '\t', 'a', '1', '$', ':', '-', '\\', '<', '>', '=', '==', 'if ', 'end', 'fi', 'def f():', 'import os', 'function', 'return;', 'var x', 'FROM x', 'color: red;', '<div>', '</div>', '[a]', 'a = 1', '&', '```'];
  let graine = 777;
  const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };
  for (const langue of LANGUES_ANALYSEES) {
    for (let k = 0; k < 150; k++) {
      let texte = '';
      const n = 1 + Math.floor(hasard() * 50);
      for (let m = 0; m < n; m++) texte += morceaux[Math.floor(hasard() * morceaux.length)];
      const r = analyser(texte, langue);
      for (const p of r) assert.ok(p.d >= 0 && p.f >= p.d && p.f <= texte.length && p.ligne >= 1, `${langue} : position invalide ${JSON.stringify(p)} pour ${JSON.stringify(texte)}`);
    }
  }
});

test('performance : 250 Ko de Python, de CSS et de YAML analysés en moins d’une seconde chacun', () => {
  const sources = {
    py: 'def f(a, b):\n    """doc"""\n    return a + b  # somme\n\n'.repeat(5000),
    css: 'a.classe { color: #123456; margin: 0 auto; padding: 10px; }\n'.repeat(4500),
    yaml: 'cle-1: "valeur"  # note\nliste:\n  - a: 1\n    b: 2\n'.repeat(5000),
    js: 'function f(a) { let x = a; return [x, (x + 1), {y: "z"}]; }\n'.repeat(4000),
  };
  for (const [langue, texte] of Object.entries(sources)) {
    const debut = performance.now();
    analyser(texte, langue);
    assert.ok(performance.now() - debut < 1000, `${langue} : ${(performance.now() - debut).toFixed(0)} ms`);
  }
});
