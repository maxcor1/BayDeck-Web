// Chaque cas ci-dessous est un FAUX POSITIF trouvé par l'audit indépendant des diagnostics : du code correct et courant qui était
// signalé à tort. Ils ne doivent plus rien produire (ou ne plus produire le code précis cité).
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyser } from '../js/diagnostics.js';

const codes = (texte, langue) => analyser(texte, langue).map((p) => p.code);
const rien = (texte, langue, ...autorises) => {
  const c = codes(texte, langue).filter((x) => !autorises.includes(x));
  assert.deepEqual(c, [], `${langue} : ${JSON.stringify(texte)}`);
};
const pas = (texte, langue, ...refuses) => {
  const c = codes(texte, langue);
  for (const x of refuses) assert.ok(!c.includes(x), `${langue} : « ${x} » à tort dans ${JSON.stringify(c)} pour ${JSON.stringify(texte)}`);
};
const a = (texte, langue, ...attendus) => { const c = codes(texte, langue); for (const x of attendus) assert.ok(c.includes(x), `${langue} : « ${x} » absent de ${JSON.stringify(c)}`); };

test('shell : chaînes sur plusieurs lignes, here-docs, apostrophes échappées, case sur une ligne', () => {
  rien("awk '\n/x/ {print}\n' f\n", 'sh');
  rien("cat <<EOF\nit's un texte\nif truc\nVAR = x\ncase y\nEOF\necho fin\n", 'sh');
  rien("cat <<-EOF\n\tit's\n\tEOF\n", 'sh');
  rien("cat <<'FIN'\n$HOME { ( \"\nFIN\n", 'sh');
  rien("echo it\\'s ok\necho 'it'\\''s'\n", 'sh');
  rien('echo "ligne un\nligne deux"\n', 'sh');
  rien('case $x in\n  a) if b; then c; fi ;;\n  *) echo z ;;\nesac\n', 'sh');
  a("cat <<EOF\njamais fermé\n", 'sh', 'chaine-non-terminee'); // un here-doc jamais terminé est signalé
  a('if [ -f x ]; then\n  echo\n', 'sh', 'sh-bloc-non-ferme'); // et le vrai défaut reste vu
});

test('ruby : here-docs, expressions régulières, littéraux %w, méthodes sans corps', () => {
  rien("puts <<~EOS\n  it's un def\n  if x\nEOS\nputs 1\n", 'rb');
  rien("x = s.gsub(/'/, '')\ny = s =~ /[\"']/\nz = /end$/.match(s)\n", 'rb');
  rien("puts %w(it's a b)\nputs %r{a/b}\n", 'rb');
  rien('def carre(x) = x * x\nputs carre(2)\n', 'rb');
  rien("def f\n  puts 'a'\nend\n", 'rb');
  a('def f\n  puts 1\n', 'rb', 'rb-end-manquant');
  rien('a = 5\nb = a / 2 / 1\nputs "#{a}"\n', 'rb');
});

test('php : here-docs, chaînes sur plusieurs lignes, HTML autour sans règles PHP', () => {
  rien("<?php\n$a = <<<EOT\nit's {\nEOT;\n$b = \"a\nb\";\n?>\n", 'php');
  rien("<?php $a = 1; ?>\n<script>\nif (a == b) { eval(x); }\n</script>\n", 'php');
  a('<?php if ($a == $b) {} ?>', 'php', 'php-egalite-faible');
});

test('python : docstring seule, match / case, import utilisé dans un f-string ou une annotation', () => {
  rien('class A(Exception):\n    """Une doc."""\n\nclass B:\n    """Autre."""\n    x = 1\n', 'py');
  rien('def f():\n    """Doc\n    sur deux lignes."""\n', 'py');
  rien('match cmd:\n    case "a":\n        pass\n    case _:\n        pass\n', 'py');
  rien('import os\nprint(f"{os.getcwd()}")\n', 'py');
  rien('from m import Bar\ndef f(x: "Bar"): pass\n', 'py');
  a('import os\nx = 1\n', 'py', 'py-import-inutilise'); // un import vraiment inutilisé reste signalé
  a('def f():\nreturn 1\n', 'py', 'py-indentation-manquante');
});

test('yaml : plusieurs documents, clés entre guillemets, lignes de bloc', () => {
  rien('a: 1\nb: 2\n---\na: 3\nb: 4\n', 'yaml');
  rien('"foo": 1\n"bar": 2\n', 'yaml');
  rien('texte: |\n  a:\n  a:\n  b: x\nfin: ok\n', 'yaml');
  a('"foo": 1\n"foo": 2\n', 'yaml', 'yaml-cle-en-double');
  a('a: 1\na: 2\n', 'yaml', 'yaml-cle-en-double');
});

test('toml : chaîne sur plusieurs lignes, clés entre guillemets', () => {
  rien('a = """\nx\n"""\nb = 1\n', 'toml');
  rien('"foo" = 1\n"bar" = 2\n', 'toml');
  a('"foo" = 1\n"foo" = 2\n', 'toml', 'toml-cle-en-double');
});

test('go : cgo, math/rand/v2, fichier vide', () => {
  rien('package main\n\nimport "C"\n\nfunc main() {}\n', 'go');
  rien('package main\n\nimport "math/rand/v2"\n\nfunc main() { _ = rand.IntN(3) }\n', 'go');
  assert.deepEqual(codes('', 'go'), []);
  a('package main\nimport "os"\nfunc main() {}\n', 'go', 'go-import-inutilise');
});

test('javascript : « / » après un opérateur, division après ++', () => {
  rien("if (!/'/.test(s)) { a(); }\n", 'js');
  rien('const ok = a && /"/.test(s);\nconst re = /["\']/;\n', 'js');
  rien('let x = 1;\nx++ / 2;\ny = x-- / 2;\n', 'js');
  rien('const ratio = a / b / c;\n', 'js');
});

test('make : lignes continuées par une barre oblique inverse', () => {
  rien('all: a.o \\\n     b.o\n\t$(CC) -o x a.o b.o\n', 'make');
  rien('OBJS = $(patsubst %.c, %.o, \\\n  $(SRCS))\n', 'make');
  a('all: a.o\n    $(CC) -o x\n', 'make', 'make-tabulation-manquante');
});

test('dockerfile : commentaire dans une continuation, here-doc, étape nommée', () => {
  rien('FROM node:20 AS base\nRUN apt-get update \\\n  # un commentaire\n  && apt-get install -y x\nFROM base AS dev\n', 'dockerfile');
  rien('FROM node:20\nRUN <<EOF\necho a\nexit 0\nEOF\n', 'dockerfile');
  a('FROM node\n', 'dockerfile', 'docker-latest');
});

test('rust : attribut sur plusieurs lignes, chaîne brute', () => {
  rien('#[derive(\n  Debug,\n  Clone,\n)]\nstruct A;\n', 'rs');
  rien('fn main() { let s = r#"x "y" {"#; }\n', 'rs');
  a('fn main() {', 'rs', 'ouvert-non-ferme');
});

test('c# : chaînes verbatim et brutes sur plusieurs lignes', () => {
  rien('class A { string a = @"x\ny"; string b = @"C:\\dir\\"; string c = """\nz\n"""; }\n', 'cs');
});

test('css : variable vide, propriétés récentes ou SVG, valeurs de repli avec chaînes différentes', () => {
  rien(':root { --tw-ring-inset: ; --x:; }\n', 'css');
  rien('a { text-rendering: auto; accent-color: red; stop-color: red; text-anchor: middle; }\n@page { size: A4; }\n', 'css');
  rien('a { content: "a"; content: "b"; }\n', 'css');
  a('a { color: red; color: red; }', 'css', 'css-declaration-en-double');
  a('a { colour: red; }', 'css', 'css-propriete-inconnue');
});

test('c et c++ : déclaration dans une condition, #if / #else', () => {
  rien('void f() { if (auto it = m.find(k); it != m.end()) {} }\n', 'cpp');
  rien('void f() { if (const char *p = strchr(s, \'=\')) {} }\n', 'c');
  rien('#if A\nint f() {\n#else\nint f() {\n#endif\n  return 1;\n}\n', 'c');
  a('void f() { if (a = b) {} }\n', 'c', 'affectation-condition');
});

test('html : ancre posée par <a name>', () => {
  rien('<a name="c1">ici</a><a href="#c1">là</a>', 'html', 'html-lang-manquant');
  a('<a href="#nulle">x</a>', 'html', 'html-ancre-inconnue');
});

test('divers : gestionnaire d’événement C#, catch commenté, INI à sections, titres répétés, tableaux, références, EXISTS', () => {
  rien('class A { async void OnClick(object sender, EventArgs e) {} }\n', 'cs');
  a('class A { async void Faire() {} }\n', 'cs', 'cs-async-void');
  rien('try { a(); } catch (e) { /* ignoré */ }\n', 'js');
  a('try { a(); } catch (e) {}\n', 'js', 'catch-vide');
  rien('[php]\nextension=a\nextension=b\n', 'ini');
  rien('# Journal\n## 1.1\n### Added\n- a\n## 1.0\n### Added\n- b\n', 'md');
  a('# T\n## A\ntexte\n## A\n', 'md', 'md-titre-en-double');
  rien('| a | b |\n|---|---|\n| x \\| y | z |\n| seul |\n', 'md');
  rien('Voir arr[i][j] et tab[0][1] dans le code.\n', 'md');
  a('[texte][ref]\n', 'md', 'md-reference-inconnue');
  rien('SELECT a FROM t WHERE EXISTS (SELECT * FROM u WHERE u.id = t.id);\n', 'sql');
  a('SELECT * FROM t;\n', 'sql', 'sql-select-etoile');
});

test('performance : lignes pathologiques de 50 000 caractères analysées en moins de 500 ms', () => {
  const cas = [
    ['js', `try {} catch${' '.repeat(50000)}x`],
    ['md', '['.repeat(50000)],
    ['yaml', ' '.repeat(50000)],
    ['ini', ' '.repeat(50000)],
    ['toml', ' '.repeat(50000)],
    ['go', '\n'.repeat(50000)],
  ];
  for (const [langue, texte] of cas) {
    const debut = performance.now();
    analyser(texte, langue);
    assert.ok(performance.now() - debut < 500, `${langue} : ${(performance.now() - debut).toFixed(0)} ms`);
  }
});

test('diagnostics Ruby : une très longue ligne de « if » ne coûte pas un temps quadratique (audit du 10 décembre 2026)', async () => {
  const { analyser } = await import('../js/diagnostics.js');
  const t0 = performance.now();
  analyser('if ('.repeat(75000), 'rb');
  assert.ok(performance.now() - t0 < 3000, `${Math.round(performance.now() - t0)} ms`);
  // le comportement normal est conservé : « if » en début de ligne ouvre un bloc, un modificateur non
  const ok = analyser('x = 1 if y\nif z\n  puts 1\nend\n', 'rb');
  assert.deepEqual(ok.map((p) => p.code ?? p.id ?? p.regle), []);
  assert.equal(analyser('if z\n  puts 1\n', 'rb').length, 1, 'un « end » manquant est signalé');
});
