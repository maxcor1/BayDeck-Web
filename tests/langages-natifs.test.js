import test from 'node:test';
import assert from 'node:assert/strict';
import { colorer, detecterLangue } from '../js/coloration.js';
import { analyser } from '../js/diagnostics.js';
import { proposer } from '../js/suggestions.js';
import { basculerCommentaire, plan } from '../js/edition.js';
import { NOMS_LANGUES, DEFINITIONS } from '../js/lexiques.js';

// Les langages ajoutés pour être au niveau de la version native : un exemple VALIDE de chacun (avec les pièges du langage).

const EXEMPLES = {
  jsonc: '// réglages\n{\n  /* bloc */\n  "nom": "x", "actif": true, "liste": [1, 2, null]\n}\n',
  tex: '% commentaire\n\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nUn prix de 5\\% et $x^2 + y^2$.\n\\begin{itemize}\n\\item un\n\\end{itemize}\n\\[ a = b \\]\n\\end{document}\n',
  objc: '#import <Foundation/Foundation.h>\n// salut\n@interface Point : NSObject\n@property (nonatomic) int x;\n@end\n@implementation Point\n- (void)log { NSLog(@"x = %d", self.x); }\n@end\n',
  scala: '// salut\nobject Main {\n  def main(args: Array[String]): Unit = {\n    val s = "texte"\n    /* bloc /* imbriqué */ */\n    println(s)\n  }\n}\n',
  groovy: '// salut\ndef nom = \'Ada\'\nprintln "Bonjour ${nom}"\n/* bloc */\nclass A { String x }\n',
  zig: 'const std = @import("std");\n// salut\npub fn main() void {\n    const x: u8 = \'a\';\n    std.debug.print("{}\\n", .{x});\n}\n',
  nim: '# salut\n#[ bloc\n#[ imbriqué ]# ]#\nproc add(a, b: int): int =\n  result = a + b\nlet x = 10\'i32\necho "x"\n',
  hs: '-- salut\n{- bloc {- imbriqué -} -}\nmodule Main where\nimport Data.List (sort)\nfoldl\' :: (b -> a -> b) -> b -> [a] -> b\nmain :: IO ()\nmain = putStrLn "Bonjour"\n',
  ml: '(* salut (* imbriqué *) *)\nlet rec fact n = if n <= 1 then 1 else n * fact (n - 1)\nlet f (x : \'a) = x\nlet () = print_endline "Bonjour"\n',
  fs: '// salut\n(* bloc *)\nlet add x y = x + y\nlet s = "texte"\nlet f (x: \'a) = x\n',
  ex: '# salut\ndefmodule Salut do\n  def dire(nom) do\n    "Bonjour #{nom}"\n  end\nend\n',
  erl: '%% salut\n-module(salut).\n-export([dire/1]).\ndire(Nom) -> io:format("Bonjour ~s~n", [Nom]), \'ok\'.\n',
  clj: '; salut\n(ns salut.core)\n(defn dire [nom]\n  (str "Bonjour " nom))\n(println (dire "Ada"))\n',
  jl: '# salut\n#= bloc =#\nfunction dire(nom)\n    println("Bonjour $nom")\nend\nxs = [x^2 for x in 1:3]\nA = [1 2; 3 4]\'\n',
  r: '# salut\nsalut <- function(nom) {\n  paste("Bonjour", nom)\n}\nx <- c(1, 2, 3)\nprint(salut(\'Ada\'))\n',
  pl: '#!/usr/bin/perl\n# salut\nuse strict;\nmy $nom = "Ada";\nmy @liste = (1, 2);\nprint "Bonjour $nom\\n";\n$_ =~ s/a(b/c/;\nprint \'ok\';\n=pod\n\nDoc\n\n=cut\n',
  sol: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;\ncontract Coffre {\n    uint256 public valeur; // salut\n    function set(uint256 v) public { valeur = v; }\n}\n',
  ps1: '# salut\n<# bloc #>\nfunction Dire($nom) {\n    Write-Host "Bonjour $nom"\n}\n$x = \'it\'\'s\'\nforeach ($i in 1..3) { $i }\n',
  bat: '@echo off\nrem salut\n:: autre commentaire\nset NOM=Ada\necho Bonjour %NOM%\nremove x\nif exist "a.txt" goto fin\n:fin\n',
  asm: '; salut\nsection .text\nglobal _start\n_start:\n    mov eax, 1 ; commentaire\n    mov ebx, [esp+4]\n    int 0x80\nmsg db "Bonjour", 0\n',
  graphql: '# salut\nquery Utilisateur($id: ID!) {\n  utilisateur(id: $id) @include(if: true) {\n    nom\n  }\n}\n"""doc"""\ntype A { x: Int }\n',
  proto: '// salut\nsyntax = "proto3";\nmessage Point {\n  int32 x = 1;\n  string nom = 2; /* bloc */\n}\n',
  tf: '# salut\nresource "aws_instance" "web" {\n  ami = "abc-${var.nom}"\n  tags = { Name = "web" }\n}\n// autre\nvariable "n" { default = true }\n',
  nix: '# salut\n{ pkgs ? import <nixpkgs> {} }:\nlet\n  x = "texte ${toString 1}";\n  y = \'\'\n    plusieurs lignes\n  \'\';\nin pkgs.mkShell { buildInputs = [ pkgs.git ]; }\n',
  cmake: '# salut\ncmake_minimum_required(VERSION 3.20)\nproject(Salut)\nset(SOURCES main.c)\nif(WIN32)\n  message("windows ${SOURCES}")\nendif()\n#[[ bloc ]]\nadd_executable(salut ${SOURCES})\n',
  vim: '" salut\nlet g:nom = \'Ada\'\nlet s = "texte"\nfunction! Dire()\n  echo "Bonjour" " commentaire de fin\nendfunction\nnnoremap <leader>w :w<CR>\n',
  diff: 'diff --git a/x.txt b/x.txt\nindex 1..2 100644\n--- a/x.txt\n+++ b/x.txt\n@@ -1,2 +1,2 @@\n-ancien\n+nouveau\n contexte\n',
  ignore: '# dépendances\nnode_modules/\n*.log\n!important.log\nbuild/**\n[Tt]emp?\n',
};

const AJOUTES = Object.keys(EXEMPLES);
const jetons = (langue) => colorer(EXEMPLES[langue], langue).tokens;
const texteDe = (langue, j) => EXEMPLES[langue].slice(j.d, j.f);
const lesTextes = (langue, type) => jetons(langue).filter((j) => j.t === type).map((j) => texteDe(langue, j));

test('les 28 langages de la version native sont tous là, avec un nom', () => {
  assert.equal(AJOUTES.length, 28);
  for (const l of AJOUTES) assert.ok(NOMS_LANGUES[l], l);
  assert.equal(Object.keys(NOMS_LANGUES).length, 59);
});

test('chaque exemple valide : des jetons colorés, rien de « non terminé » (sauf langages tolérants), aucune erreur d’analyse', () => {
  for (const l of AJOUTES) {
    const { tokens } = colorer(EXEMPLES[l], l);
    assert.ok(tokens.length >= 5, `${l} : ${tokens.length} jetons`);
    if (!DEFINITIONS[l]?.tolerant) assert.deepEqual(tokens.filter((j) => j.x).map((j) => texteDe(l, j)), [], `${l} : jeton non terminé`);
    // Les jetons ne se chevauchent pas et restent dans le texte.
    let fin = 0;
    for (const j of tokens) { assert.ok(j.d >= fin && j.f > j.d && j.f <= EXEMPLES[l].length, `${l} : jeton hors place ${JSON.stringify(j)}`); fin = j.f; }
    if (l === 'diff' || l === 'ignore') continue;
    const erreurs = analyser(EXEMPLES[l], l).filter((p) => p.severite === 'erreur');
    assert.deepEqual(erreurs.map((p) => `${p.code}@${p.ligne}`), [], `${l} : erreur à tort`);
  }
});

test('commentaires reconnus : de ligne, de bloc, imbriqués, au début de ligne seulement', () => {
  assert.deepEqual(lesTextes('bat', 'commentaire'), ['rem salut', ':: autre commentaire'], '« remove » n’est pas un commentaire');
  assert.deepEqual(lesTextes('vim', 'commentaire'), ['" salut'], 'un « " » en cours de ligne est une chaîne ou un commentaire de fin, jamais pris pour un début');
  assert.equal(lesTextes('nim', 'commentaire')[1], '#[ bloc\n#[ imbriqué ]# ]#', 'Nim : bloc imbriqué');
  assert.equal(lesTextes('hs', 'commentaire')[1], '{- bloc {- imbriqué -} -}', 'Haskell : bloc imbriqué');
  assert.equal(lesTextes('ml', 'commentaire')[0], '(* salut (* imbriqué *) *)', 'OCaml : bloc imbriqué');
  assert.equal(lesTextes('scala', 'commentaire')[1], '/* bloc /* imbriqué */ */', 'Scala : bloc imbriqué');
  assert.ok(lesTextes('jl', 'commentaire').includes('#= bloc =#'), 'Julia');
  assert.ok(lesTextes('cmake', 'commentaire').includes('#[[ bloc ]]'), 'CMake');
  assert.ok(lesTextes('pl', 'commentaire').some((c) => c.startsWith('=pod') && c.endsWith('=cut')), 'Perl : bloc POD');
  assert.ok(lesTextes('ps1', 'commentaire').includes('<# bloc #>'), 'PowerShell');
  assert.deepEqual(lesTextes('erl', 'commentaire'), ['%% salut']);
  assert.deepEqual(lesTextes('asm', 'commentaire'), ['; salut', '; commentaire']);
  assert.deepEqual(lesTextes('tex', 'commentaire'), ['% commentaire']);
  assert.deepEqual(lesTextes('clj', 'commentaire'), ['; salut']);
});

test('chaînes : apostrophes qui n’en sont pas, chaînes sur plusieurs lignes, doublement', () => {
  assert.deepEqual(lesTextes('hs', 'chaine'), ['"Bonjour"'], 'foldl\' n’ouvre pas une chaîne');
  assert.ok(lesTextes('nix', 'chaine').some((c) => c.startsWith("''") && c.includes('plusieurs lignes')), 'Nix : chaîne indentée');
  assert.ok(lesTextes('ps1', 'chaine').includes("'it''s'"), 'PowerShell : apostrophe doublée');
  assert.ok(lesTextes('groovy', 'chaine').includes("'Ada'"));
  assert.ok(lesTextes('graphql', 'chaine').includes('"""doc"""'));
  assert.ok(lesTextes('tf', 'chaine').includes('"abc-${var.nom}"'), 'Terraform : l’interpolation reste dans la chaîne');
});

test('mots-clés, types et constantes colorés ; les mots d’un autre sens ne le sont pas', () => {
  assert.ok(lesTextes('hs', 'motcle').includes('module') && lesTextes('hs', 'motcle').includes('where'));
  assert.ok(lesTextes('ex', 'motcle').includes('defmodule') && lesTextes('ex', 'motcle').includes('end'));
  assert.ok(lesTextes('sol', 'motcle').includes('contract') && lesTextes('sol', 'type').includes('uint256'));
  assert.ok(lesTextes('zig', 'attribut').includes('@import'), 'Zig : fonctions intégrées');
  assert.ok(lesTextes('scala', 'motcle').includes('def') && lesTextes('scala', 'type').includes('Array'));
  assert.ok(lesTextes('jsonc', 'constante').includes('true') && lesTextes('jsonc', 'constante').includes('null'));
  assert.ok(lesTextes('cmake', 'motcle').includes('project') && lesTextes('cmake', 'propriete').includes('${SOURCES}'));
  assert.ok(lesTextes('ps1', 'propriete').includes('$nom'));
  assert.ok(lesTextes('erl', 'motcle').includes('-module'), 'Erlang : attributs en début de ligne');
  assert.ok(lesTextes('objc', 'attribut').includes('@interface') && lesTextes('objc', 'motcle').includes('#import'));
  assert.ok(lesTextes('asm', 'constante').includes('eax') && lesTextes('asm', 'motcle').includes('mov'));
  assert.ok(lesTextes('proto', 'type').includes('int32') && lesTextes('proto', 'motcle').includes('message'));
});

test('diff, fichier ignore et LaTeX : découpeurs dédiés', () => {
  assert.deepEqual(lesTextes('diff', 'diffajout'), ['+nouveau']);
  assert.deepEqual(lesTextes('diff', 'diffretrait'), ['-ancien']);
  assert.deepEqual(lesTextes('diff', 'titre').map((t) => t.split(' ')[0]), ['diff', 'index', '---', '+++']);
  assert.deepEqual(lesTextes('diff', 'motcle'), ['@@ -1,2 +1,2 @@']);
  // Une ligne retirée qui commence par « -- » n'est pas un en-tête.
  assert.deepEqual(colorer('@@ -1 +1 @@\n--- b\n+++ c\n', 'diff').tokens.map((j) => j.t), ['motcle', 'diffretrait', 'diffajout']);
  assert.deepEqual(lesTextes('ignore', 'commentaire'), ['# dépendances']);
  assert.deepEqual(lesTextes('ignore', 'motcle'), ['!']);
  assert.ok(lesTextes('ignore', 'attribut').includes('[Tt]') && lesTextes('ignore', 'attribut').includes('**'));
  assert.deepEqual(lesTextes('tex', 'type'), ['document', 'itemize', 'itemize', 'document']);
  assert.deepEqual(lesTextes('tex', 'titre'), ['Intro']);
  assert.deepEqual(lesTextes('tex', 'chaine'), ['$x^2 + y^2$', '\\[ a = b \\]']);
  assert.deepEqual(colorer('5\\% de $a$', 'tex').tokens.map((j) => j.t), ['chaine'], '« \\% » protège le signe ; le « $ » ouvre une formule');
  assert.deepEqual(colorer('\\begin{verbatim}\n% pas un commentaire\n\\end{verbatim}', 'tex').tokens.map((j) => j.t), ['motcle', 'type', 'code', 'motcle', 'type']);
});

test('analyse : chaîne non fermée, signe oublié, bloc non fermé — et rien à tort dans les langages tolérants', () => {
  const codes = (t, l) => analyser(t, l).map((p) => p.code).filter((c) => !/^(?:sol|pl|tex)-/.test(c)); // seuls les signes et les textes non fermés nous intéressent ici
  assert.deepEqual(codes('contract A { function f() public { }', 'sol'), ['ouvert-non-ferme']);
  assert.ok(codes('let s = "abc\nlet t = 1', 'hs').includes('chaine-non-terminee'));
  assert.ok(codes('{- jamais fermé', 'hs').includes('commentaire-non-termine'));
  assert.ok(codes('object A { def f = (1 }', 'scala').includes('mauvaise-fermeture'));
  assert.deepEqual(codes('x <- c(1, 2', 'r'), ['ouvert-non-ferme']);
  assert.deepEqual(codes("let a = 10'i32\necho \"x\"", 'nim'), [], 'Nim : suffixe numérique avec apostrophe');
  assert.deepEqual(codes('" commentaire de fin\nlet s = "a" " d\'un autre', 'vim'), [], 'Vim : apostrophe dans un commentaire');
  assert.deepEqual(codes('echo "il dit \'oui\'" & echo %x%\nif "%a%"=="b" (echo (1)', 'bat'), [], 'Batch : parenthèses non vérifiées');
  assert.deepEqual(codes('mov eax, [ebx\n', 'asm'), [], 'Assembleur : non vérifié');
  assert.deepEqual(codes("my $x = s/a(b/c/;\nprint 'ok';", 'pl'), [], 'Perl : expressions régulières non vérifiées');
  assert.ok(codes('{- à faire : TODO -}\nmain = 1', 'hs').includes('commentaire-a-faire'));
});

test('JSONC : commentaires et virgules finales permis, le reste vérifié comme du JSON', () => {
  const codes = (t) => analyser(t, 'jsonc').map((p) => p.code);
  assert.deepEqual(codes('{\n  // c\n  "a": 1, /* b */\n  "l": [1, 2,],\n}\n'), ['jsonc-virgule-finale', 'jsonc-virgule-finale'], 'permises, mais signalées (avertissement)');
  assert.deepEqual(codes('{\n  // c\n  "a": 1, /* b */\n  "l": [1, 2]\n}\n'), []);
  assert.ok(codes('{ "a": 1 "b": 2 }').length > 0, 'une virgule oubliée est signalée');
  assert.ok(codes('{ "a": 1, "a": 2 }').includes('json-cle-en-double'));
  assert.ok(codes('{ "a": 1 /* jamais fermé').includes('commentaire-non-termine'));
  assert.ok(analyser('{ // c\n "a": 1 }', 'json').length > 0, 'en JSON strict les commentaires restent une erreur');
});

test('LaTeX : environnements et accolades', () => {
  const codes = (t) => analyser(t, 'tex').map((p) => p.code).filter((c) => c !== 'tex-classe-manquante');
  assert.deepEqual(codes('\\begin{a}\\begin{b}\\end{b}\\end{a}'), []);
  assert.deepEqual(codes('\\begin{document}\n\\textbf{ok}'), ['tex-environnement-non-ferme']);
  assert.deepEqual(codes('texte \\end{document}'), ['tex-fin-sans-debut']);
  assert.deepEqual(codes('\\begin{a}\\begin{b}\\end{a}\\end{b}'), ['tex-environnement-croise', 'tex-fin-sans-debut']);
  assert.deepEqual(codes('\\textbf{gras'), ['ouvert-non-ferme']);
  assert.deepEqual(codes('gras}'), ['ferme-sans-ouvrir']);
  assert.deepEqual(codes('\\{ \\} % { commentaire\n\\\\{x}'), [], 'accolades protégées et commentaires ignorés');
  assert.deepEqual(codes('\\begin{verbatim}\n{ pas fermé\n\\end{verbatim}'), [], 'texte brut ignoré');
  assert.deepEqual(codes('$\\{x\\}$ et \\[ \\frac{1}{2} \\]'), []);
});

test('CMake : chaque bloc a sa fin', () => {
  const codes = (t) => analyser(t, 'cmake').map((p) => p.code);
  assert.deepEqual(codes('IF(A)\n  foreach(x ${L})\n  endforeach()\nENDIF()\nfunction(f)\nendfunction()'), []);
  assert.deepEqual(codes('if(A)\nmessage("x")\n'), ['cmake-bloc-non-ferme']);
  assert.deepEqual(codes('endif()'), ['cmake-fin-en-trop']);
  assert.deepEqual(codes('if(A)\nforeach(x ${L})\nendif()'), ['cmake-bloc-non-ferme']);
  assert.deepEqual(codes('# if(A)\nmessage("if(B)")\n'), [], 'commentaires et chaînes ignorés');
});

test('reconnaissance par extension et par nom de fichier', () => {
  const cas = {
    'a.tex': 'tex', 'a.sty': 'tex', 'a.m': 'objc', 'a.mm': 'objc', 'a.scala': 'scala', 'build.sbt': 'scala', 'a.groovy': 'groovy', 'build.gradle': 'groovy',
    Jenkinsfile: 'groovy', 'a.zig': 'zig', 'a.nim': 'nim', 'a.hs': 'hs', 'a.ml': 'ml', 'a.mli': 'ml', 'a.fs': 'fs', 'a.fsx': 'fs', 'a.ex': 'ex', 'a.exs': 'ex',
    'a.erl': 'erl', 'a.hrl': 'erl', 'a.clj': 'clj', 'a.cljs': 'clj', 'a.edn': 'clj', 'a.jl': 'jl', 'a.R': 'r', 'a.pl': 'pl', 'a.pm': 'pl', 'a.sol': 'sol',
    'a.ps1': 'ps1', 'a.psm1': 'ps1', 'a.bat': 'bat', 'a.CMD': 'bat', 'a.asm': 'asm', 'a.s': 'asm', 'a.graphql': 'graphql', 'a.gql': 'graphql',
    'a.proto': 'proto', 'main.tf': 'tf', 'a.tfvars': 'tf', 'a.hcl': 'tf', 'a.nix': 'nix', 'a.cmake': 'cmake', 'CMakeLists.txt': 'cmake', 'a.vim': 'vim', '.vimrc': 'vim',
    'a.diff': 'diff', 'a.patch': 'diff', '.gitignore': 'ignore', '.dockerignore': 'ignore', '.npmignore': 'ignore', '.ignore': 'ignore', 'a.jsonc': 'jsonc',
    'tsconfig.json': 'jsonc', 'a.vue': 'html', 'a.svelte': 'html', 'a.mdx': 'md', 'Pipfile': 'toml', 'justfile': 'make', '.bash_profile': 'sh', 'Podfile': 'rb', '.npmrc': 'ini',
  };
  for (const [nom, langue] of Object.entries(cas)) assert.equal(detecterLangue(nom), langue, nom);
  assert.equal(detecterLangue('a.json'), 'json');
  assert.equal(detecterLangue('x.json5'), null, 'JSON5 n’est pas du JSONC : on ne le signale pas à tort');
});

test('suggestions : mots-clés dans la casse du langage, extraits', () => {
  const liste = (t, l) => proposer(t, t.length, l, [])?.liste.map((x) => x.texte) ?? [];
  assert.ok(liste('func', 'ps1').includes('function'), 'PowerShell : en minuscules malgré la casse indifférente');
  assert.ok(liste('endi', 'cmake').includes('endif'), 'CMake : en minuscules');
  assert.ok(liste('SEL', 'sql').includes('SELECT'), 'SQL : toujours en majuscules');
  assert.ok(liste('defmo', 'ex').includes('defmodule'));
  assert.ok(liste('contr', 'sol').includes('contract'));
  assert.ok(liste('proje', 'cmake').includes('project'));
  assert.ok(liste('fold', 'hs').includes('foldl'));
  assert.equal(proposer('x = "defmo', 9, 'ex', colorer('x = "defmo', 'ex').tokens), null, 'jamais dans une chaîne');
  assert.ok(proposer('defmodule', 9, 'ex', [])?.liste.some((x) => x.genre === 'extrait' && x.insertion.includes('do')));
});

test('commenter / décommenter : le bon signe pour chaque langage', () => {
  const appliquer = (t, l) => { const r = basculerCommentaire(t, 0, t.length, l); return r ? t.slice(0, r.de) + r.par + t.slice(r.a) : null; };
  const marques = { hs: '--', erl: '%', clj: ';', tex: '%', bat: '::', asm: ';', vim: '"', ex: '#', jl: '#', r: '#', pl: '#', ps1: '#', nix: '#', cmake: '#', tf: '#', ignore: '#', graphql: '#', nim: '#', zig: '//', scala: '//', fs: '//', sol: '//', proto: '//', jsonc: '//', objc: '//', groovy: '//' };
  for (const [l, m] of Object.entries(marques)) {
    const commente = appliquer('x', l);
    assert.equal(commente, `${m} x`, l);
    assert.equal(appliquer(commente, l), 'x', `${l} : retour`);
  }
  assert.equal(appliquer('let a = 1', 'ml'), '(* let a = 1 *)', 'OCaml : commentaire de bloc');
  assert.equal(appliquer('x', 'diff'), null, 'un diff ne se commente pas');
});

test('plan : repères propres à chaque langage', () => {
  const titres = (t, l) => plan(t, l).map((p) => p.titre);
  assert.deepEqual(titres('module Main where\nfoo :: Int\nfoo = 1\n  where bar :: Int\ndata A = B', 'hs'), ['module Main', 'foo', 'data A']);
  assert.deepEqual(titres('let rec f x = x\ntype t = A\n(* let z *)', 'ml'), ['let f', 'type t']);
  assert.deepEqual(titres('# c\nsalut <- function(x) {\n  y <- function() 1\n}', 'r'), ['function salut']);
  assert.deepEqual(titres('function(mon_fn arg)\nendfunction()\n# function(non)', 'cmake'), ['function mon_fn']);
  assert.deepEqual(titres('resource "aws_instance" "web" {\n}\nvariable "n" {\n}', 'tf'), ['resource aws_instance.web', 'variable n']);
  assert.deepEqual(titres('type A {\n}\nquery Q {\n}', 'graphql'), ['type A', 'query Q']);
  assert.deepEqual(titres('message P {\n}\nenum E {\n}', 'proto'), ['message P', 'enum E']);
  assert.deepEqual(titres('contract C {\n  function f() public {}\n}', 'sol'), ['contract C', 'function f']);
  assert.deepEqual(titres('defmodule A do\n  def f(x) do\n  end\nend', 'ex'), ['defmodule A', 'def f']);
  assert.deepEqual(titres('f(X) -> 1;\nf(Y) -> 2.\ng() -> ok.', 'erl'), ['f', 'g']);
  assert.deepEqual(titres('(ns a.b)\n(defn f [x] x)\n(def ^:private y 1)', 'clj'), ['ns a.b', 'defn f', 'def y']);
  assert.deepEqual(titres('\\section{A}\n\\subsection*{B}\n% \\section{non}', 'tex'), ['A', '  B']);
  assert.deepEqual(titres('\\chapter{A}\n\\section{B}', 'tex'), ['A', '  B']);
  assert.deepEqual(titres('function! Dire()\nendfunction\n" function! X', 'vim'), ['function Dire']);
  assert.deepEqual(titres('function Dire {\n}\n# function No', 'ps1'), ['function Dire']);
  assert.deepEqual(titres('proc add(a: int): int =\n  1\ntype X = int', 'nim'), ['proc add', 'type X']);
  assert.deepEqual(titres('x', 'diff'), []);
  assert.deepEqual(titres('node_modules/', 'ignore'), []);
});
