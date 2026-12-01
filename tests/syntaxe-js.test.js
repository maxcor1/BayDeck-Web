import test from 'node:test';
import assert from 'node:assert/strict';
import { verifierSyntaxeJs, neutraliser } from '../js/syntaxe-js.js';
import { analyser } from '../js/diagnostics.js';

const ligne = (texte, r) => texte.slice(0, r.d).split('\n').length;

test('code valide : rien, y compris un module (import, export, await de premier niveau, import.meta)', () => {
  for (const t of [
    'let a = 1;\nconst f = (x) => x * 2;\nconsole.log(f(a));\n',
    'import a from "./a.js";\nimport { b, c as d } from \'./b.js\';\nimport * as e from "./e.js";\nimport "./effet.js";\nexport const x = 1;\nexport function g() {}\nexport default { a };\nexport { b };\nexport * from "./z.js";\nconst r = await fetch(import.meta.url);\n',
    'class A {\n  async m() {\n    return await this.n();\n  }\n}\n',
    'const t = `a ${1 + 2} b`;\nconst re = /ab+c/gi;\n',
    'function f() { return; }\n',
    '',
    '   \n',
  ]) assert.equal(verifierSyntaxeJs(t), null, JSON.stringify(t.slice(0, 60)));
});

test('la ligne de l’erreur est retrouvée', () => {
  const cas = [
    ['let a = 1;\nlet b = ;\nlet c = 3;\n', 2, /Unexpected token ';'/],
    ['foo(1 2)', 1, /missing \)/],
    ['function f() {\n  let a = 1;\n  let b = 2;\n  foo(a b);\n  return a;\n}\n', 4, /missing \)/],
    ['function f() {\n  x = (1 +);\n}\n', 2, /Unexpected token '\)'/],
    ['a\n+\n\nb c', 4, /Unexpected identifier/],
    ['const o = {\n  a: 1,\n  b: [1, 2,\n  c: 3\n};\n', 4, /Unexpected token ':'/],
    ['const s = "abc\n;', 1, /Invalid or unexpected token/],
    ['class A {\n  m() {\n    return await x;\n  }\n}\n', 3, /await/],
    ['const t = `a ${1 +} b`;', 1, /Unexpected token '}'/],
    ['import a from "./a.js";\nlet b = = 1;\n', 2, /Unexpected token '='/],
    ['if (x) {\n  y();\n', 2, /./],
  ];
  for (const [t, attendue, message] of cas) {
    const r = verifierSyntaxeJs(t);
    assert.ok(r, JSON.stringify(t));
    assert.equal(ligne(t, r), attendue, `${JSON.stringify(t.slice(0, 50))} : ${r.message}`);
    assert.match(r.message, message);
    assert.ok(r.d >= 0 && r.f > r.d && r.f <= t.length, 'plage dans le texte');
  }
});

test('neutraliser garde les lignes et les colonnes', () => {
  const t = 'import a from "./a.js";\nexport default {\n  x: 1,\n};\nexport const y = import.meta.url;\n';
  const n = neutraliser(t);
  assert.equal(n.length, t.length);
  assert.equal(n.split('\n').length, t.split('\n').length);
  assert.equal(n.indexOf('{'), t.indexOf('{'));
  assert.equal(n.indexOf('const y'), t.indexOf('const y'));
});

test('jamais exécuté : le code vérifié n’a aucun effet', () => {
  globalThis.__effet = 0;
  assert.equal(verifierSyntaxeJs('globalThis.__effet = 1;'), null);
  assert.ok(verifierSyntaxeJs('globalThis.__effet = 1; let x = ;'));
  assert.equal(globalThis.__effet, 0);
  delete globalThis.__effet;
});

test('diagnostics : une erreur de syntaxe que nos vérifications ne voyaient pas est signalée, en français', async () => {
  const codes = (t, l) => analyser(t, l).map((p) => p.code);
  assert.deepEqual(codes('let a = 1;\nlet b = ;\n', 'js'), ['js-syntaxe']);
  assert.deepEqual(codes('let a = 1;\nlet b = 2;\n', 'js'), [], 'code valide : rien');
  const p = analyser('x = 1;\nfoo(1 2);\n', 'js').find((x) => x.code === 'js-syntaxe');
  assert.equal(p.ligne, 2);
  assert.equal(p.severite, 'erreur');
  const { fr } = await import('../js/textes-fr.js');
  assert.match(fr.diagnostics.messages['js-syntaxe'](p.params), /il manque « \) » ou une virgule/);
  // Une faute déjà vue par nos vérifications (signe non fermé) n'est pas dite deux fois
  assert.deepEqual(codes('foo(1, 2;\n', 'js'), ['ouvert-non-ferme']);
  // Les scripts d'une page HTML
  const page = (script, attr = '') => `<!doctype html><html><head><title>t</title></head><body><script${attr}>${script}</script></body></html>`;
  assert.ok(codes(page('let b = ;'), 'html').includes('js-syntaxe'));
  assert.ok(!codes(page('let b = 1;'), 'html').includes('js-syntaxe'));
  assert.ok(!codes(page('let b = ;', ' src="a.js"'), 'html').includes('js-syntaxe'), 'script externe : rien à lire ici');
  assert.ok(!codes(page('{ "a": ; }', ' type="application/json"'), 'html').includes('js-syntaxe'), 'JSON : pas du JavaScript');
  assert.ok(codes(page('import x from "./x.js"; let b = ;', ' type="module"'), 'html').includes('js-syntaxe'));
  const h = analyser(page('let a = 1;\nlet b = ;'), 'html').find((x) => x.code === 'js-syntaxe');
  assert.equal(h.ligne, 2, 'la ligne est celle de la page, pas celle du script');
  // Pas de vérification pour TypeScript et JSX : la syntaxe n'est pas du JavaScript
  assert.deepEqual(codes('let a: number = 1;', 'ts'), []);
});

test('vitesse : un grand fichier valide et un grand fichier fautif sont vérifiés vite', () => {
  const grand = Array.from({ length: 5000 }, (_, i) => `function f${i}(a) {\n  return a + ${i};\n}`).join('\n');
  let t0 = performance.now();
  assert.equal(verifierSyntaxeJs(grand), null);
  assert.ok(performance.now() - t0 < 500, `valide : ${(performance.now() - t0).toFixed(0)} ms`);
  const faux = `${grand}\nlet x = ;\n${grand}`;
  t0 = performance.now();
  const r = verifierSyntaxeJs(faux);
  assert.equal(ligne(faux, r), 15001);
  assert.ok(performance.now() - t0 < 1500, `fautif : ${(performance.now() - t0).toFixed(0)} ms`);
});
