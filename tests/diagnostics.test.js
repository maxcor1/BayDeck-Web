import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyser, analyserJson, ligneColonne, debutsDeLignes, MAX_DIAGNOSTICS } from '../js/diagnostics.js';

const codes = (texte, langue) => analyser(texte, langue).map((p) => p.code);
const un = (texte, langue) => { const l = analyser(texte, langue); assert.equal(l.length, 1, JSON.stringify(l.map((p) => p.code))); return l[0]; };

test('ligneColonne et debutsDeLignes', () => {
  const debuts = debutsDeLignes('ab\ncd\n\nf');
  assert.deepEqual(debuts, [0, 3, 6, 7]);
  assert.deepEqual(ligneColonne(debuts, 0), { ligne: 1, colonne: 1 });
  assert.deepEqual(ligneColonne(debuts, 4), { ligne: 2, colonne: 2 });
  assert.deepEqual(ligneColonne(debuts, 6), { ligne: 3, colonne: 1 });
  assert.deepEqual(ligneColonne(debuts, 8), { ligne: 4, colonne: 2 });
});

test('JSON valide : aucun problème (valeurs de tout type, imbrication, échappements, espaces)', () => {
  for (const ok of ['{}', '[]', '1', '-0.5e+10', 'true', 'null', '"é\\u00e9\\n\\"\\\\\\/"', '  {"a": [1, 2, {"b": null}], "c": "d"}  \n', '[[[[]]]]', '{"a":{"b":{"c":{}}}}', '0', '[0.5, 1E3, -1]']) {
    assert.deepEqual(analyserJson(ok), [], ok);
  }
});

test('JSON : vide, fin inattendue (avec l’ouvrant en cause), contenu après la valeur', () => {
  assert.deepEqual(codes('', 'json'), ['json-vide']);
  assert.deepEqual(codes('   \n ', 'json'), ['json-vide']);
  const f = un('{"a": [1, 2', 'json');
  assert.equal(f.code, 'json-fin-inattendue');
  assert.equal(f.params.ouvre, '[');
  assert.equal(un('{"a": ', 'json').code, 'json-fin-inattendue');
  assert.equal(un('{"a": 1} x', 'json').code, 'json-contenu-apres');
  assert.equal(un('1 2', 'json').code, 'json-contenu-apres');
});

test('JSON : virgule finale (objet et tableau) à la bonne position', () => {
  const a = un('{"a": 1,}', 'json');
  assert.equal(a.code, 'json-virgule-finale');
  assert.deepEqual([a.ligne, a.colonne], [1, 9]);
  assert.equal(un('[1, 2,]', 'json').code, 'json-virgule-finale');
  assert.equal(un('{\n  "a": 1,\n}', 'json').ligne, 3);
});

test('JSON : clés et guillemets', () => {
  assert.equal(un("{'a': 1}", 'json').code, 'json-guillemets-simples');
  assert.equal(un("{\"a\": 'x'}", 'json').code, 'json-guillemets-simples');
  assert.equal(un('{a: 1}', 'json').code, 'json-cle-sans-guillemets');
  assert.equal(un('{1: 1}', 'json').code, 'json-cle-attendue');
  assert.equal(un('{"a" 1}', 'json').code, 'json-deux-points-attendu');
  assert.equal(un('{"a": 1 "b": 2}', 'json').code, 'json-virgule-attendue');
  assert.equal(un('[1 2]', 'json').code, 'json-virgule-attendue');
});

test('JSON : valeurs et nombres invalides', () => {
  assert.equal(un('{"a": }', 'json').code, 'json-valeur-attendue');
  assert.equal(un('[,1]', 'json').code, 'json-valeur-attendue');
  for (const n of ['01', '+1', '.5', '1.', '1e', '-', '--1', '1.e3']) assert.equal(codes(`[${n}]`, 'json')[0], n.startsWith('+') || n.startsWith('.') ? 'json-caractere-inattendu' : 'json-nombre-invalide', n);
  const mot = un('{"a": undefined}', 'json');
  assert.equal(mot.code, 'json-mot-inconnu');
  assert.equal(mot.params.mot, 'undefined');
  assert.equal(un('[NaN]', 'json').params.mot, 'NaN');
  assert.equal(un('[True]', 'json').code, 'json-mot-inconnu');
  assert.equal(un('@', 'json').code, 'json-caractere-inattendu');
});

test('JSON : chaînes non terminées, échappements et caractères de contrôle', () => {
  assert.equal(un('{"a": "abc', 'json').code, 'json-chaine-non-terminee');
  assert.equal(un('{"a": "abc\n"}', 'json').code, 'json-chaine-non-terminee');
  assert.equal(un('"\\x"', 'json').code, 'json-echappement-invalide');
  assert.equal(un('"\\u12G4"', 'json').code, 'json-echappement-invalide');
  assert.equal(un('"a\tb"', 'json').code, 'json-controle-dans-chaine');
  assert.equal(un('"abc\\', 'json').code, 'json-echappement-invalide');
});

test('JSON : les commentaires sont signalés, et la suite est quand même vérifiée', () => {
  assert.deepEqual(codes('// c\n{"a": 1}', 'json'), ['json-commentaire']);
  assert.deepEqual(codes('{"a": 1, /* x */ "b": 2}', 'json'), ['json-commentaire']);
  assert.deepEqual(codes('// c\n{"a": 1,}', 'json'), ['json-commentaire', 'json-virgule-finale']);
});

test('JSON : trop profond', () => {
  assert.equal(un('['.repeat(300) + ']'.repeat(300), 'json').code, 'json-trop-profond');
  assert.deepEqual(analyserJson('['.repeat(150) + ']'.repeat(150)), []);
});

test('JS : signes bien fermés, y compris dans chaînes, commentaires, expressions régulières et gabarits', () => {
  for (const ok of ['f(a, [1, 2], {x: 1})', 'const s = "(" + \'[\' + `{`; // )]}', '/* ( [ { */ x', 'x = /[(]/.test(y)', '`a ${f({b: 1})} (`', 'if (a) { b(); } else { c[0]; }']) {
    assert.deepEqual(codes(ok, 'js'), [], ok);
  }
});

test('JS : fermant sans ouvrant, ouvrant jamais fermé, mauvais fermant', () => {
  const a = un('foo(1))', 'js');
  assert.equal(a.code, 'ferme-sans-ouvrir');
  assert.equal(a.params.c, ')');
  assert.deepEqual([a.ligne, a.colonne], [1, 7]);
  const l = analyser('function f() {\n  if (x) {\n', 'js');
  assert.deepEqual(l.map((p) => [p.code, p.ligne, p.colonne]), [['ouvert-non-ferme', 1, 14], ['ouvert-non-ferme', 2, 10]], 'les deux accolades sont signalées, chacune à sa place');
  const c = un('f([1, 2)', 'js');
  assert.equal(c.code, 'mauvaise-fermeture');
  assert.equal(c.params.attendu, ']');
  assert.equal(c.params.trouve, ')');
});

test('JS : chaînes, commentaires, gabarits et expressions régulières non terminés', () => {
  assert.equal(un('x = "abc', 'js').code, 'chaine-non-terminee');
  assert.equal(un('x = 1; /* oubli', 'js').code, 'commentaire-non-termine');
  assert.equal(un('x = `abc', 'js').code, 'gabarit-non-termine');
  assert.equal(un('x = /abc', 'js').code, 'regex-non-termine');
  assert.equal(analyser('x = "a" + \'b', 'js')[0].colonne, 11, 'la position est celle du guillemet ouvrant');
});

test('CSS : accolades et éléments non fermés', () => {
  assert.deepEqual(codes('a { color: red; } b { margin: 0 }', 'css'), []);
  assert.equal(un('a { color: red;', 'css').code, 'ouvert-non-ferme');
  assert.equal(un('a { color: red; }}', 'css').code, 'ferme-sans-ouvrir');
  // La chaîne jamais fermée avale le « } » : l'accolade ouvrante reste donc ouverte, elle aussi.
  assert.deepEqual(codes('a { content: "x; }', 'css'), ['ouvert-non-ferme', 'chaine-non-terminee']);
  assert.equal(un('/* x\na { color: red; }', 'css').code, 'commentaire-non-termine');
  assert.deepEqual(codes('a { width: calc((1 + 2) * 3px); background: url(a.png); }', 'css'), []);
  assert.deepEqual(codes('a[href="x"] > b:not(.c) { color: red; }', 'css'), []);
});

test('HTML : un document bien formé n’a aucun problème (balises vides, facultatives, imbriquées)', () => {
  const ok = '<!doctype html>\n<html lang="fr">\n<head><meta charset="utf-8"><title>t</title></head>\n<body>\n<ul><li>un<li>deux</ul>\n<p>a<p>b\n<table><tr><td>1<td>2<tr><td>3</table>\n<img src="a.png" alt=""><br/>\n<div id="a" class="b"><span>x</span></div>\n</body>\n</html>\n';
  assert.deepEqual(codes(ok, 'html'), []);
});

test('HTML : balise non fermée, fermante orpheline, mauvaise imbrication', () => {
  const a = un('<div><span>x</div>', 'html');
  assert.equal(a.code, 'balise-mal-fermee');
  assert.deepEqual([a.params.attendu, a.params.trouve], ['span', 'div']);
  assert.equal(un('<div>x', 'html').code, 'balise-non-fermee');
  assert.equal(un('<div>x</div></div>', 'html').code, 'balise-fermante-orpheline');
  assert.equal(un('x</p>', 'html').code, 'balise-fermante-orpheline');
  assert.deepEqual(codes('<b><i>x</b></i>', 'html'), ['balise-mal-fermee', 'balise-fermante-orpheline']);
});

test('HTML : casse des noms, balises auto-fermantes, et « <br> » n’est jamais « non fermé »', () => {
  assert.deepEqual(codes('<DIV>x</div>', 'html'), []);
  assert.deepEqual(codes('<div/><span/>', 'html'), []);
  assert.deepEqual(codes('a<br>b<hr>c<input type=text>', 'html'), []);
  assert.deepEqual(codes('<br></br>', 'html'), [], 'la fermante d’un élément vide est ignorée');
});

test('HTML : éléments non terminés (balise, attribut, commentaire)', () => {
  assert.equal(codes('<div class="a', 'html').includes('attribut-non-ferme'), true);
  assert.equal(codes('<div class="a"', 'html').includes('balise-incomplete'), true);
  assert.equal(codes('<!-- oubli', 'html')[0], 'commentaire-html-non-termine');
});

test('HTML : avertissements (attribut ou identifiant en double, doctype manquant)', () => {
  const d = analyser('<div class="a" class="b"></div>', 'html');
  assert.deepEqual(d.map((p) => [p.code, p.severite]), [['attribut-en-double', 'avertissement']]);
  assert.equal(d[0].params.nom, 'class');
  const ids = analyser('<p id="x"></p><p id="x"></p>', 'html');
  assert.deepEqual(ids.map((p) => p.code), ['id-en-double']);
  assert.equal(ids[0].params.id, 'x');
  assert.deepEqual(codes('<html lang="fr"><body></body></html>', 'html'), ['doctype-manquant']);
  assert.deepEqual(codes('<p>un fragment, sans html</p>', 'html'), [], 'un fragment n’a pas besoin de doctype');
  assert.deepEqual(codes('<!-- c --><!DOCTYPE html><html lang="fr"></html>', 'html'), [], 'un commentaire avant le doctype est permis');
});

test('HTML : les signes dans <script> et <style> sont vérifiés, ceux du texte ordinaire ne le sont pas', () => {
  assert.deepEqual(codes('<p>Voir (plus bas ] et } ici</p>', 'html'), [], 'la ponctuation du texte n’est pas analysée');
  assert.deepEqual(codes('<script>if (a) { b(</script>', 'html'), ['ouvert-non-ferme', 'ouvert-non-ferme']);
  assert.deepEqual(codes('<style>a { color: red; </style>', 'html'), ['ouvert-non-ferme']);
  assert.deepEqual(codes('<script>x = "abc</script>', 'html'), ['chaine-non-terminee']);
  assert.deepEqual(codes('<script>if (a) { b(); }</script><p>ok</p>', 'html'), []);
});

test('Markdown : bloc de code non fermé', () => {
  assert.deepEqual(codes('# t\n\n```js\nconst a = 1;\n', 'md'), ['bloc-code-non-ferme']);
  assert.deepEqual(codes('```\nok\n```\n', 'md'), []);
  assert.deepEqual(codes('Du texte (avec des signes [ { jamais fermés.', 'md'), [], 'pas d’analyse de signes en Markdown');
});

test('un texte brut ou une langue inconnue n’a aucun problème', () => {
  assert.deepEqual(analyser('{[(', null), []);
  assert.deepEqual(analyser('{[(', 'python'), []);
});

test('les problèmes sont triés par position et plafonnés', () => {
  const l = analyser('}\n{\n)', 'js');
  assert.deepEqual(l.map((p) => p.d), [...l.map((p) => p.d)].sort((a, b) => a - b));
  const beaucoup = analyser(')'.repeat(1000), 'js');
  assert.equal(beaucoup.length, MAX_DIAGNOSTICS);
});

test('chaque problème a une position valide (ligne, colonne, début ≤ fin ≤ longueur)', () => {
  const t = '{"a": [1,, 2}\n';
  for (const langue of ['json', 'js']) {
    for (const p of analyser(t, langue)) {
      assert.ok(p.ligne >= 1 && p.colonne >= 1);
      assert.ok(p.d >= 0 && p.d <= p.f && p.f <= t.length);
      assert.ok(['erreur', 'avertissement'].includes(p.severite));
    }
  }
});

function aleatoire(graine) { let s = graine >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const MORCEAUX = ['{', '}', '[', ']', '(', ')', '"', "'", '`', '${', ',', ':', '<', '>', '</', '/>', '<!--', '-->', 'div', 'p', 'li', 'script', 'style', '=', ' ', '\n', '1', 'a', '-', '.', 'e', '\\', '/*', '*/', '```', 'true', 'é', '\u0000'];

test('robustesse : sur des entrées aléatoires, aucune analyse ne plante et toutes les positions sont valides', () => {
  const alea = aleatoire(777);
  for (const langue of ['json', 'js', 'css', 'html', 'md']) {
    for (let essai = 0; essai < 500; essai++) {
      let texte = '';
      for (let k = Math.floor(alea() * 50); k > 0; k--) texte += MORCEAUX[Math.floor(alea() * MORCEAUX.length)];
      for (const p of analyser(texte, langue)) {
        assert.ok(p.d >= 0 && p.d <= p.f && p.f <= texte.length, `${langue} ${JSON.stringify(texte)} : ${JSON.stringify(p)}`);
        assert.ok(p.ligne >= 1 && p.colonne >= 1 && typeof p.code === 'string');
      }
    }
  }
});

test('performance : 250 Ko analysés en moins de 500 ms', () => {
  let json = '[';
  while (json.length < 250000) json += '{"nom": "valeur", "n": [1, 2, 3], "ok": true},';
  json += '{}]';
  let debut = performance.now();
  assert.deepEqual(analyserJson(json), []);
  assert.ok(performance.now() - debut < 500, `JSON : ${(performance.now() - debut).toFixed(0)} ms`);
  let js = '';
  while (js.length < 250000) js += 'function f(a) { return [a, (a + 1), {x: "y"}]; }\n';
  debut = performance.now();
  assert.deepEqual(analyser(js, 'js'), []);
  assert.ok(performance.now() - debut < 500, `JS : ${(performance.now() - debut).toFixed(0)} ms`);
});

test('tous les codes produits par le code ont un message et un conseil dans les deux langues', async () => {
  const { fr } = await import('../js/textes-fr.js');
  const { en } = await import('../js/textes-en.js');
  const fichiers = ['diagnostics.js', 'diag-regles.js', 'diag-langages.js', 'diag-langages-plus.js'].map((f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8')).join('\n');
  // Tout texte entre apostrophes qui commence par le préfixe d'un code (langage, ou famille d'erreurs).
  const prefixes = 'json|ferme|ouvert|mauvaise|balise|attribut|doctype|id|bloc|commentaire|regex|gabarit|chaine|catch|affectation|js|rs|c|java|cs|kt|swift|php|sql|lua|sh|go|py|rb|yaml|toml|ini|docker|make|xml|css|html|md|tex|cmake|objc|scala|groovy|zig|nim|hs|ml|fs|ex|erl|clj|jl|r|pl|sol|ps1|bat|asm|graphql|proto|tf|nix|vim|diff|ignore|jsonc|dart|cpp';
  const produits = new Set([...fichiers.matchAll(new RegExp(`'((?:${prefixes})-[a-z0-9]+(?:-[a-z0-9]+)*)'`, 'g'))].map((m) => m[1]).filter((c) => c !== 'non-termine'));
  assert.ok(produits.size >= 120, `${produits.size} codes trouvés`);
  for (const [nom, langue] of [['fr', fr], ['en', en]]) {
    for (const code of produits) {
      assert.equal(typeof langue.diagnostics.messages[code], 'function', `${nom} : message de « ${code} »`);
      assert.equal(typeof langue.diagnostics.conseils[code], 'function', `${nom} : conseil de « ${code} »`);
    }
    for (const code of Object.keys(langue.diagnostics.messages)) assert.ok(produits.has(code), `${nom} : « ${code} » n'est produit par aucune analyse`);
  }
});
