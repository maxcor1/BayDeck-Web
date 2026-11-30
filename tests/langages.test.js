import test from 'node:test';
import assert from 'node:assert/strict';
import { colorer, detecterLangue } from '../js/coloration.js';
import { NOMS_LANGUES, EXTENSIONS } from '../js/lexiques.js';

/** Les jetons d'un texte sous la forme « type:texte ». */
function jetons(texte, langue) {
  return colorer(texte, langue).tokens.map((j) => `${j.t}${j.x ? '!' : ''}:${texte.slice(j.d, j.f)}`);
}
const a = (liste, ...attendus) => { for (const x of attendus) assert.ok(liste.includes(x), `« ${x} » absent de ${JSON.stringify(liste)}`); };

test('détection : extensions et noms de fichiers des nouveaux langages', () => {
  const cas = {
    'a.ts': 'ts', 'a.tsx': 'tsx', 'a.jsx': 'jsx', 'a.py': 'py', 'a.rs': 'rs', 'main.go': 'go', 'a.c': 'c', 'a.h': 'c', 'a.cpp': 'cpp', 'a.hpp': 'cpp',
    'A.cs': 'cs', 'A.java': 'java', 'a.kt': 'kt', 'a.swift': 'swift', 'a.dart': 'dart', 'index.php': 'php', 'a.rb': 'rb', 'a.lua': 'lua',
    'run.sh': 'sh', 'q.sql': 'sql', 'a.yml': 'yaml', 'a.yaml': 'yaml', 'Cargo.toml': 'toml', 'a.ini': 'ini', '.env': 'ini', '.env.local': 'ini',
    Dockerfile: 'dockerfile', 'Dockerfile.dev': 'dockerfile', Makefile: 'make', 'a.mk': 'make', 'logo.svg': 'xml', 'a.xml': 'xml', 'a.scss': 'scss', 'a.less': 'less',
  };
  for (const [nom, langue] of Object.entries(cas)) assert.equal(detecterLangue(nom), langue, nom);
  assert.equal(detecterLangue('notes.txt'), null);
  for (const langue of Object.values(EXTENSIONS)) assert.ok(Object.hasOwn(NOMS_LANGUES, langue), `nom de ${langue}`);
});

test('TypeScript : mots-clés et types en plus de JavaScript', () => {
  a(jetons('interface Point { x: number; }\nconst p: Point = { x: 1 };', 'ts'), 'motcle:interface', 'type:Point', 'type:number', 'motcle:const');
  a(jetons('type Id = string | number;', 'ts'), 'motcle:type', 'type:Id', 'type:string');
});

test('JSX : « </div> » et « /> » ne sont pas des expressions régulières', () => {
  const j = jetons('const a = <div className="x">{b}</div>;\nconst c = <Foo />;', 'jsx');
  assert.ok(!j.some((x) => x.startsWith('regex')), JSON.stringify(j));
});

test('Python : commentaires, chaînes triples, décorateurs, mots-clés', () => {
  const t = '@app.route("/")\ndef f(x):  # note\n    """doc\n    suite"""\n    return None if x else 42\n';
  a(jetons(t, 'py'), 'attribut:@app.route', 'motcle:def', 'fonction:f', 'commentaire:# note', 'chaine:"""doc\n    suite"""', 'motcle:return', 'constante:None', 'nombre:42');
  a(jetons('s = """jamais fermée', 'py'), 'chaine!:"""jamais fermée');
});

test('Rust : durées de vie, caractères, macros, attributs, commentaires imbriqués', () => {
  const t = "#[derive(Debug)]\nfn f<'a>(x: &'a str) -> char { println!(\"{}\", x); 'z' }\n/* a /* b */ c */";
  a(jetons(t, 'rs'), 'attribut:#[derive(Debug)]', 'motcle:fn', "type:'a", 'fonction:println!', "chaine:'z'", 'commentaire:/* a /* b */ c */');
  assert.ok(jetons('/* a /* b */', 'rs').some((x) => x.startsWith('commentaire!')), 'imbriqué non fermé');
});

test('Go, C, C++, Java, C#, Kotlin, Swift, Dart : chaînes, commentaires, mots-clés', () => {
  a(jetons('func main() { s := `brut\nsuite`; /* c */ }', 'go'), 'motcle:func', 'chaine:`brut\nsuite`', 'commentaire:/* c */');
  a(jetons('#include <stdio.h>\nint main(void) { return 0; } // fin', 'c'), 'motcle:#include', 'chaine:<stdio.h>', 'type:int', 'motcle:return', 'commentaire:// fin');
  a(jetons('class A : public B { };', 'cpp'), 'motcle:class', 'motcle:public');
  a(jetons('public class A { @Override void f() {} }', 'java'), 'motcle:public', 'motcle:class', 'attribut:@Override');
  a(jetons('namespace N { var x = "a"; }', 'cs'), 'motcle:namespace', 'motcle:var');
  a(jetons('fun main() { val x = 1 }', 'kt'), 'motcle:fun', 'motcle:val');
  a(jetons('func f() -> Int { let x = 1 }', 'swift'), 'motcle:func', 'type:Int', 'motcle:let');
  a(jetons("void main() { final x = 'a'; }", 'dart'), 'motcle:final', "chaine:'a'");
});

test('PHP : seul le code entre <?php et ?> est découpé', () => {
  const j = jetons("<p>L'apostrophe</p>\n<?php $a = 'x'; // ok\nfunction f() {} ?>\n<b>fin</b>", 'php');
  a(j, 'motcle:<?php', 'propriete:$a', "chaine:'x'", 'commentaire:// ok', 'motcle:function', 'motcle:?>');
  assert.ok(!j.some((x) => x.startsWith('chaine!')), 'le texte HTML autour n’est pas lu comme du code');
});

test('Ruby, Lua, Shell : commentaires, symboles, variables, chaînes longues', () => {
  a(jetons('def f(x)\n  puts :ok, @a # c\nend\n=begin\nnote\n=end\n', 'rb'), 'motcle:def', 'constante::ok', 'propriete:@a', 'commentaire:# c', 'commentaire:=begin\nnote\n=end');
  a(jetons('-- c\nlocal s = [[a\nb]]\nfunction f() end', 'lua'), 'commentaire:-- c', 'motcle:local', 'chaine:[[a\nb]]', 'motcle:function');
  a(jetons('#!/bin/sh\nif [ "$a" = \'x y\' ]; then echo ${b} # fin\nfi', 'sh'), 'commentaire:#!/bin/sh', 'motcle:if', 'chaine:"$a"', "chaine:'x y'", 'propriete:${b}', 'commentaire:# fin', 'motcle:fi');
  assert.ok(!jetons('echo a#b $#', 'sh').some((x) => x.startsWith('commentaire')), '# au milieu d’un mot');
});

test('SQL : mots-clés sans tenir compte de la casse, chaînes, identifiants', () => {
  a(jetons("SELECT id, 'a''b' FROM \"t\" where x = 1; -- c", 'sql'), 'motcle:SELECT', "chaine:'a''b'", 'motcle:FROM', 'propriete:"t"', 'motcle:where', 'nombre:1', 'commentaire:-- c');
});

test('YAML : clés, chaînes, booléens, nombres, ancres, blocs, commentaires', () => {
  const t = 'nom: "Ada"  # qui\nactif: true\nn: 12\nliste:\n  - a: &x 1\n  - *x\ntexte: |\n  ligne: pas une clé\nfin: ok\n';
  const j = jetons(t, 'yaml');
  a(j, 'propriete:nom', 'chaine:"Ada"', 'commentaire:# qui', 'constante:true', 'nombre:12', 'propriete:liste', 'constante:&x', 'constante:*x', 'chaine:ligne: pas une clé', 'propriete:fin');
  assert.ok(!j.includes('propriete:ligne'), 'le contenu d’un bloc n’est pas du YAML');
});

test('TOML : tables, clés, chaînes, nombres, chaînes multilignes', () => {
  const t = '# c\n[serveur]\nport = 8080\nnom = "x"\nactif = true\ntexte = """a\nb"""\nsuite = 1\n[[liste]]\n';
  const j = jetons(t, 'toml');
  a(j, 'commentaire:# c', 'type:[serveur]', 'propriete:port', 'nombre:8080', 'chaine:"x"', 'constante:true', 'chaine:"""a\nb"""', 'propriete:suite', 'type:[[liste]]');
});

test('INI et .env : sections, clés, commentaires', () => {
  a(jetons('; c\n[a]\nk = "v"\nn=3\n# d\nexport X=1\n', 'ini'), 'commentaire:; c', 'type:[a]', 'propriete:k', 'chaine:"v"', 'nombre:3', 'commentaire:# d', 'propriete:X');
});

test('XML : casse respectée, CDATA, déclaration', () => {
  const r = colorer('<?xml version="1.0"?>\n<Racine a="1"><Item/><![CDATA[ <pas> une balise ]]></Racine>', 'xml');
  assert.deepEqual(r.balises.map((b) => `${b.type}:${b.nom}`), ['ouvre:Racine', 'ouvre:Item', 'ferme:Racine']);
  assert.ok(r.tokens.some((x) => x.t === 'chaine'));
});

test('Dockerfile et Makefile', () => {
  a(jetons('FROM node:20\nRUN echo $HOME # x\n# note\n', 'dockerfile'), 'motcle:FROM', 'motcle:RUN', 'propriete:$HOME', 'commentaire:# note');
  a(jetons('all: main.o\n\t$(CC) -o $@ $^\nifeq ($(X),1)\nendif\n', 'make'), 'propriete:$', 'motcle:ifeq', 'motcle:endif');
});

test('SCSS et Less : commentaire de ligne', () => {
  a(jetons('// note\na { color: red; }', 'scss'), 'commentaire:// note');
});

test('robustesse : jamais d’exception, jetons triés et sans chevauchement, quelle que soit l’entrée', () => {
  const langues = Object.keys(NOMS_LANGUES);
  const morceaux = ['"', "'", '`', '/*', '*/', '//', '#', '--', '"""', '<?php', '?>', '[[', ']]', '=begin', '{', '}', '(', ')', '\n', ' ', 'a', '1', '$', '@', ':', '-', '\\', '<', '>', '&', '|', '!', '*', '=end', '---', '[a]', 'é', '😀'];
  let graine = 12345;
  const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };
  for (const langue of langues) {
    for (let k = 0; k < 120; k++) {
      let texte = '';
      const n = 1 + Math.floor(hasard() * 40);
      for (let m = 0; m < n; m++) texte += morceaux[Math.floor(hasard() * morceaux.length)];
      const r = colorer(texte, langue);
      let fin = 0;
      for (const j of r.tokens) {
        assert.ok(j.d >= fin && j.f > j.d && j.f <= texte.length, `${langue} : jeton invalide sur ${JSON.stringify(texte)}`);
        fin = j.f;
      }
    }
  }
});

test('performance : 250 Ko de Python, Rust et YAML en moins de 500 ms chacun', () => {
  const sources = {
    py: 'def f(a, b):\n    """doc"""\n    return a + b  # somme\n'.repeat(5500),
    rs: 'fn f<\'a>(x: &\'a str) -> usize { x.len() } // c\n'.repeat(5000),
    yaml: 'cle: "valeur"  # note\nliste:\n  - a: 1\n'.repeat(6000),
  };
  for (const [langue, texte] of Object.entries(sources)) {
    const debut = performance.now();
    colorer(texte, langue);
    assert.ok(performance.now() - debut < 500, `${langue} : ${(performance.now() - debut).toFixed(0)} ms`);
  }
});
