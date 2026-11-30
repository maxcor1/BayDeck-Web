import test from 'node:test';
import assert from 'node:assert/strict';
import { proposer, MAX_SUGGESTIONS } from '../js/suggestions.js';
import { colorer } from '../js/coloration.js';

/** `|` marque le curseur dans le texte. */
function suggerer(texteAvecCurseur, langue) {
  const position = texteAvecCurseur.indexOf('|');
  const texte = texteAvecCurseur.replace('|', '');
  const r = proposer(texte, position, langue, colorer(texte, langue).tokens);
  return r && { ...r, textes: r.liste.map((x) => x.texte), texte };
}

test('JavaScript : mots-clés, globaux et mots du fichier ; deux lettres minimum', () => {
  const r = suggerer('const maVariable = 1;\nret|', 'js');
  assert.ok(r.textes.includes('return'));
  assert.deepEqual([r.de, r.a], [r.texte.length - 3, r.texte.length]);
  assert.ok(suggerer('const maVariable = 1;\nmaV|', 'js').textes.includes('maVariable'), 'un mot du fichier');
  assert.equal(suggerer('r|', 'js'), null, 'une seule lettre : rien');
  assert.ok(suggerer('cons|', 'js').textes.includes('console'));
  assert.equal(suggerer('let abcdef = 1; abcdef|', 'js'), null, 'on ne se propose pas soi-même');
});

test('JavaScript : après un point, les membres de l’objet connu', () => {
  const r = suggerer('console.lo|', 'js');
  assert.deepEqual(r.textes, ['log']);
  assert.ok(suggerer('Math.fl|', 'js').textes.includes('floor'));
  assert.ok(suggerer('x.fil|', 'js').textes.includes('filter'), 'membres courants pour un objet inconnu');
  assert.equal(suggerer('const a = 1.|', 'js'), null);
});

test('rien dans une chaîne, un commentaire ou une expression régulière ; rien au milieu d’un mot', () => {
  assert.equal(suggerer("const a = 'ret|';", 'js'), null);
  assert.equal(suggerer('// ret|', 'js'), null);
  assert.equal(suggerer('/* ret| */', 'js'), null);
  assert.equal(suggerer('const r = /ret|/;', 'js'), null);
  assert.equal(suggerer('ret|urn', 'js'), null, 'le mot continue après le curseur');
  assert.ok(suggerer('const a = `${ret|}`;', 'js'), 'mais dans le ${ } d’un gabarit : oui');
});

test('CSS : propriétés dans un bloc, valeurs selon la propriété, pseudo-classes, règles @', () => {
  assert.ok(suggerer('a { col|', 'css').textes.includes('color'));
  assert.ok(suggerer('a { color: red; bac|', 'css').textes.includes('background'));
  const v = suggerer('a { display: fl|', 'css');
  assert.deepEqual(v.textes.slice(0, 2), ['flex'], 'valeurs de display');
  assert.ok(v.liste.every((x) => x.genre === 'valeur' || x.genre === 'mot'));
  assert.ok(suggerer('a:ho|', 'css').textes.includes('hover'), 'pseudo-classe');
  assert.ok(suggerer('@me|', 'css').textes.includes('media'));
  assert.ok(suggerer('d|iv', 'css') === null);
  assert.ok(suggerer('bod|', 'css').textes.includes('body'), 'sélecteur : balises');
  assert.ok(suggerer(':root { --couleur-a: red; }\na { color: var(--cou|', 'css').textes.includes('--couleur-a'));
  assert.equal(suggerer('a { color: red; /* bac| */ }', 'css'), null);
});

test('HTML : balises après <, balise à fermer après </, attributs dans une balise ; rien dans une valeur', () => {
  assert.ok(suggerer('<di|', 'html').textes.includes('div'));
  assert.equal(suggerer('<|', 'html'), null, 'une lettre au moins');
  assert.deepEqual(suggerer('<ul><li>a</li></|', 'html').textes, ['ul']);
  assert.deepEqual(suggerer('<div><p>texte</|', 'html').textes, ['p']);
  assert.deepEqual(suggerer('<div><br><img src="a"></|', 'html').textes, ['div'], 'les balises vides ne comptent pas');
  assert.ok(suggerer('<a hr|', 'html').textes.includes('href'));
  assert.ok(suggerer('<input type="text" pla|', 'html').textes.includes('placeholder'));
  assert.equal(suggerer('<a href="ret|"', 'html'), null, 'dans une valeur d’attribut');
  assert.equal(suggerer('<p>du texte ret|</p>', 'html'), null, 'dans le texte de la page');
});

test('HTML : dans <script> on propose du JavaScript, dans <style> du CSS', () => {
  assert.ok(suggerer('<script>\nconst a = 1;\nret|\n</script>', 'html').textes.includes('return'));
  assert.ok(suggerer('<style>\na { col|\n</style>', 'html').textes.includes('color'));
  assert.equal(suggerer('<script>1</script><p>ret|</p>', 'html'), null, 'après </script> on est de retour en HTML');
});

test('JSON : true, false, null ; Markdown et texte brut : rien', () => {
  assert.deepEqual(suggerer('{"a": tr|', 'json').textes, ['true']);
  assert.equal(suggerer('{"a": "tr|"}', 'json'), null);
  assert.equal(suggerer('# titre ret|', 'md'), null);
  assert.equal(suggerer('ret|', null), null);
});

test('plafond de suggestions, aucun plantage sur des entrées étranges', () => {
  const r = suggerer('co|', 'js');
  assert.ok(r.liste.length <= MAX_SUGGESTIONS);
  for (const langue of ['js', 'css', 'html', 'json', 'md', null]) {
    for (const t of ['', '|', '<|', '</|', '{{{{ a|', '"|', '`${|', '<!-- a|', 'a'.repeat(5000) + '|']) {
      assert.doesNotThrow(() => suggerer(t, langue));
    }
  }
  assert.equal(proposer('abc', 99, 'js'), null);
  assert.equal(proposer('abc', -1, 'js'), null);
});

test('performance : 250 Ko de texte, une proposition en moins de 60 ms', () => {
  const gros = 'function ligne(a, b) { return a + b; }\n'.repeat(6500) + 'ret';
  const t0 = performance.now();
  const r = proposer(gros, gros.length, 'js', []);
  assert.ok(r);
  assert.ok(performance.now() - t0 < 60, `trop lent : ${performance.now() - t0} ms`);
});
