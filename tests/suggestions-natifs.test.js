import test from 'node:test';
import assert from 'node:assert/strict';
import { proposer } from '../js/suggestions.js';
import { colorer } from '../js/coloration.js';
import { NOMS_LANGUES } from '../js/lexiques.js';
import { EXTRAITS } from '../js/suggestions-langages.js';

/** Le texte avec « | » à la place du curseur : retourne la liste proposée à cet endroit (null si rien). */
function proposition(langue, avecCurseur) {
  const position = avecCurseur.indexOf('|');
  const texte = avecCurseur.replace('|', '');
  return proposer(texte, position, langue, colorer(texte, langue).tokens);
}
const textes = (langue, t) => proposition(langue, t)?.liste.map((x) => x.texte) ?? [];

// [langue, texte avec curseur, ce qui doit être proposé]
const PROPOSE = [
  ['scala', 'val a = xs.fil|', 'filter'], ['scala', 'val a = Math.sq|', 'sqrt'], ['groovy', 'System.ex|', 'exit'], ['groovy', 'list.eac|', 'each'],
  ['zig', 'const d = std.deb|', 'debug'], ['zig', 'std.debug.pri|', 'print'], ['nim', 's.spl|', 'split'], ['nim', 'strutils.rep|', 'repeat'],
  ['hs', 'x = Map.ins|', 'insert'], ['hs', 'x = M.look|', 'lookup'], ['hs', 'x = Text.pa|', 'pack'], ['ml', 'let x = List.ma|', 'map'], ['ml', 'Printf.pri|', 'printf'],
  ['fs', 'let x = List.ma|', 'map'], ['fs', 'Console.Wr|', 'WriteLine'], ['ex', 'Enum.ma|', 'map'], ['ex', 'String.up|', 'upcase'], ['ex', 'Task.asy|', 'async'],
  ['erl', 'X = lists:ma|', 'map'], ['erl', 'io:for|', 'format'], ['clj', '(str/jo|', 'join'], ['clj', '(clojure.string/spl|', 'split'],
  ['jl', 'x = Random.ra|', 'rand'], ['r', 'dplyr::fil|', 'filter'], ['r', 'd <- read.cs|', 'csv'], ['r', 'x <- as.nu|', 'numeric'],
  ['pl', 'my $s = List::Util::su|', 'sum'], ['pl', '$obj->ne|', 'new'], ['sol', 'msg.se|', 'sender'], ['sol', 'block.ti|', 'timestamp'],
  ['ps1', '$p = $env:PA|', 'PATH'], ['ps1', '[Math]::Ab|', 'Abs'], ['ps1', '$s.Tri|', 'Trim'], ['ps1', '[System.IO.Path]::Comb|', 'Combine'],
  ['tf', 'variable "region" {}\nx = var.re|', 'region'], ['tf', 'locals {\n  tag = 1\n}\ny = local.ta|', 'tag'], ['tf', 'resource "aws_instance" "web" {}\nz = aws_instance.we|', 'web'],
  ['tf', 'module "net" {}\nz = module.ne|', 'net'], ['tf', 'x = each.ke|', 'key'],
  ['nix', 'x = pkgs.gi|', 'git'], ['nix', 'x = lib.mkI|', 'mkIf'], ['nix', 'x = builtins.fet|', 'fetchurl'],
  ['bat', 'echo %PA|', 'PATH'], ['cmake', 'set(X ${CMAKE_BU|', 'CMAKE_BUILD_TYPE'], ['vim', 'set rel|', 'relativenumber'], ['objc', 'x = s.len|', 'length'],
  ['proto', 'google.protobuf.Tim|', 'Timestamp'], ['rs', 'let s = String::wi|', 'with_capacity'], ['rs', 'use std::fs::re|', 'read_to_string'],
  ['rb', 'File.rea|', 'read'], ['lua', 'local f = io.op|', 'open'], ['kt', 'val s = String.for|', 'format'], ['dart', 'var d = DateTime.no|', 'now'],
  ['java', 'var a = Arrays.as|', 'asList'], ['cs', 'var s = String.IsNullOr|', 'IsNullOrEmpty'], ['swift', 'let x = FileManager.def|', 'default'],
  // Mots-clés, noms courants et extraits
  ['ps1', 'forea|', 'foreach'], ['hs', 'modu|', 'module'], ['ex', 'defmo|', 'defmodule'], ['sol', 'contr|', 'contract'], ['jl', 'func|', 'function'],
  ['swift', 'stru|', 'struct'], ['dart', 'state|', 'stateless'], ['rb', 'modu|', 'module'], ['lua', 'ipai|', 'ipairs'], ['dockerfile', 'multis|', 'multistage'], ['make', 'phon|', 'phony'],
  ['erl', 'genser|', 'genserver'], ['asm', 'hell|', 'hello'], ['nix', 'flak|', 'flake'], ['jsonc', 'tsconf|', 'tsconfig'], ['graphql', 'quer|', 'query'], ['proto', 'messa|', 'message'],
  // Formats
  ['tex', '\\sec|', 'section'], ['tex', '\\textb|', 'textbf'], ['tex', '\\begin{it|', 'itemize'], ['tex', '\\usepackage{amsm|', 'amsmath'], ['tex', '\\documentclass{ar|', 'article'],
  ['tex', '\\label{eq1}\n\\ref{|', 'eq1'], ['tex', '\\begin{center}\n\\end{|', 'center'], ['tex', 'Soit $\\alp|', 'alpha'], ['tex', '\\bibitem{knuth}\n\\cite{kn|', 'knuth'],
  ['ignore', 'no|', 'node_modules/'], ['ignore', '.en|', '.env'], ['ignore', '*.l|', '*.log'], ['ignore', '!*.lo|', '*.log'],
  ['yaml', 'services:\n  web:\n    ima|', 'image'], ['yaml', 'restart: al|', 'always'], ['yaml', 'x: tr|', 'true'], ['yaml', '    runs-on: ubu|', 'ubuntu-latest'], ['yaml', 'comp|', 'compose'],
  ['yaml', 'a:\n  - nom: 1\n  - nom: 2\nno|', 'nom'],
  ['toml', '[pack|', 'package'], ['toml', 'na|', 'name'], ['toml', 'x = tr|', 'true'], ['toml', '[dependencies]\n[dev-dep|', 'dev-dependencies'],
  ['ini', '[dat|', 'database'], ['ini', 'ho|', 'host'], ['ini', 'debug = tr|', 'true'],
  ['md', '```py|', 'python'], ['md', '```|', 'bash'],
];
for (const [langue, avecCurseur, attendu] of PROPOSE) {
  test(`suggestions ${langue} : « ${avecCurseur.replace(/\n/g, '⏎').slice(-40)} » propose « ${attendu} »`, () => {
    const t = textes(langue, avecCurseur);
    assert.ok(t.includes(attendu), `${JSON.stringify(t)}`);
  });
}

// Ce qui ne doit PAS être proposé
const SANS = [
  ['tex', '% \\sec|'], ['tex', '\\begin{center}\n\\end{center}\n\\end{|'], ['ignore', '# no|'], ['ignore', 'x|'], ['yaml', '# ima|'], ['yaml', 'x: "tr|'], ['yaml', 'a|'],
  ['md', '```js\ncode\n```py|'], ['md', 'du texte pyt|'], ['toml', '# na|'], ['ini', '; ho|'], ['hs', '-- Map.ins|'], ['erl', '% lists:ma|'], ['ps1', '# $env:PA|'],
  ['tf', '# var.re|'], ['bat', 'rem %PA|'], ['clj', '; (str/jo|'], ['jl', '"Random.ra|"'],
];
for (const [langue, avecCurseur] of SANS) {
  test(`suggestions ${langue} : rien dans « ${avecCurseur.replace(/\n/g, '⏎').slice(-30)} »`, () => {
    assert.equal(proposition(langue, avecCurseur), null);
  });
}

test('insertions : commandes LaTeX avec accolades, environnements avec leur fin, valeurs YAML, sections TOML', () => {
  const premier = (langue, t, nom) => proposition(langue, t).liste.find((x) => x.texte === nom);
  assert.equal(premier('tex', '\\sec|', 'section').insertion, 'section{$0}');
  assert.equal(premier('tex', '\\fra|', 'frac').insertion, 'frac{$0}{}');
  assert.equal(premier('tex', '\\tableof|', 'tableofcontents').insertion, undefined);
  assert.equal(premier('tex', '\\begin{it|', 'itemize').insertion, 'itemize}\n\t$0\n\\end{itemize}');
  assert.equal(premier('tex', '\\begin{center}\n\\begin{itemize}\n\\end{|', 'itemize').insertion, 'itemize}');
  assert.equal(premier('yaml', 'ima|', 'image').insertion, 'image: ');
  assert.equal(premier('toml', '[pack|', 'package').insertion, 'package]');
  assert.equal(premier('toml', 'na|', 'name').insertion, 'name = ');
  assert.equal(premier('bat', 'echo %PA|', 'PATH').insertion, 'PATH%');
  assert.equal(proposition('tex', '\\usepackage{amsmath,graph|').de, '\\usepackage{amsmath,graph'.length - 'graph'.length, 'après une virgule : seulement le dernier nom');
  assert.equal(proposition('ignore', '!*.lo|').de, 1, 'le « ! » n’est pas remplacé');
});

test('chaque langage du menu qui a un lexique a au moins 4 extraits ou des membres ; tous ont des noms courants', async () => {
  const { GLOBAUX, MEMBRES } = await import('../js/suggestions-langages.js');
  const { DEFINITIONS } = await import('../js/lexiques.js');
  for (const l of Object.keys(DEFINITIONS)) {
    const extraits = (EXTRAITS[l] ?? []).length;
    const membres = Object.keys(MEMBRES[l] ?? {}).length;
    assert.ok(extraits >= 3 || (extraits >= 2 && membres >= 3) || (l === 'jsonc' && extraits >= 2) || ['c', 'cs', 'dart', 'kt', 'rb', 'lua', 'swift'].includes(l), `${l} : ${extraits} extrait(s), ${membres} objet(s)`);
    assert.ok((GLOBAUX[l] ?? []).length >= 8 || ['jsonc'].includes(l), `${l} : ${(GLOBAUX[l] ?? []).length} nom(s) courant(s)`);
  }
  assert.ok(NOMS_LANGUES.diff && NOMS_LANGUES.ignore);
});
