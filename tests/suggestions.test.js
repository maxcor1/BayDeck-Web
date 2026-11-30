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

// ------------------------------------------------------------------------- langages supplémentaires et extraits
import { appliquerExtrait, candidatsExtraits, EXTRAITS } from '../js/suggestions-langages.js';
import { NOMS_LANGUES } from '../js/lexiques.js';

const genres = (r) => r.liste.map((x) => `${x.genre}:${x.texte}`);

test('Python, Go, Rust, SQL, Shell, Java : mots-clés, noms courants, membres', () => {
  assert.ok(suggerer('pri|', 'py').textes.includes('print'));
  assert.ok(suggerer('def f(x):\n    retu|', 'py').textes.includes('return'));
  assert.ok(suggerer('import os\nos.pa|', 'py').textes.includes('path'));
  assert.ok(suggerer('x = []\nx.app|', 'py').textes.includes('append'));
  assert.deepEqual(suggerer('fmt.Pri|', 'go').textes, ['Println', 'Printf', 'Print']);
  assert.ok(suggerer('printl|', 'rs').textes.includes('println!'));
  assert.ok(suggerer('let v = a.unw|', 'rs').textes.includes('unwrap'));
  assert.ok(suggerer('sel|', 'sql').textes.includes('SELECT'), 'SQL : mots-clés en majuscules');
  assert.ok(suggerer('ech|', 'sh').textes.includes('echo'));
  assert.ok(suggerer('System.out.pri|', 'java').textes.includes('println'));
  assert.ok(suggerer('int main() { prin| }', 'c').textes.includes('printf'));
  assert.ok(suggerer('interf|', 'ts').textes.includes('interface'), 'mots-clés TypeScript');
  assert.ok(suggerer('let a: numb|', 'ts').textes.includes('number'));
  assert.ok(suggerer('const maVariableLongue = 1;\nmaVar|', 'rs').textes.includes('maVariableLongue'), 'mots du fichier');
});

test('PHP : seulement dans <?php … ?> ; Python : jamais dans une chaîne ou un commentaire', () => {
  assert.equal(suggerer('<p>ech|</p>', 'php'), null);
  assert.ok(suggerer('<?php\nech|', 'php').textes.includes('echo'));
  assert.equal(suggerer('<?php ?>\n<p>ech|</p>', 'php'), null);
  assert.equal(suggerer('x = "pri|"', 'py'), null);
  assert.equal(suggerer('# pri|', 'py'), null);
  assert.equal(suggerer('"""pri|"""', 'py'), null);
});

test('balises et attributs HTML : l’insertion complète (fermante, guillemets) sauf si on modifie une balise existante', () => {
  const r = suggerer('<di|', 'html');
  assert.deepEqual(r.liste.find((x) => x.texte === 'div').insertion, 'div>$0</div>');
  assert.equal(suggerer('<di|>', 'html').liste.find((x) => x.texte === 'div').insertion, undefined, 'la balise est déjà complète');
  assert.equal(suggerer('<im|', 'html').liste.find((x) => x.texte === 'img').insertion, 'img src="$0" alt="">');
  assert.equal(suggerer('<b|', 'html').liste.find((x) => x.texte === 'br').insertion, 'br>', 'élément vide : pas de fermante');
  assert.equal(suggerer('<a hr|', 'html').liste[0].insertion, 'href="$0"');
  assert.equal(suggerer('<input dis|', 'html').liste[0].insertion, undefined, 'attribut booléen : rien à compléter');
  assert.equal(suggerer('<a hr|=""', 'html').liste[0].insertion, undefined, 'l’attribut a déjà son signe égal');
});

test('CSS : une propriété s’écrit avec « : ; » sauf si les deux-points suivent déjà', () => {
  assert.equal(suggerer('a { col|', 'css').liste.find((x) => x.texte === 'color').insertion, 'color: $0;');
  assert.equal(suggerer('a { col|: red; }', 'css').liste.find((x) => x.texte === 'color').insertion, undefined);
  assert.ok(suggerer('a { fle|', 'css').liste.some((x) => x.genre === 'extrait' && x.texte === 'flex'), 'extrait flex dans un bloc');
  assert.ok(suggerer('med|', 'css').liste.some((x) => x.genre === 'extrait' && x.texte === 'media'), 'extrait @media hors bloc');
  assert.ok(suggerer('a { col|', 'scss').textes.includes('color'), 'SCSS comme CSS');
});

test('extraits : proposés avec leur nom, écrits avec indentation et curseur', () => {
  const r = suggerer('fo|', 'js');
  const e = r.liste.find((x) => x.genre === 'extrait' && x.texte === 'for');
  assert.equal(e.affichage, 'for (let i…)');
  assert.ok(r.liste.some((x) => x.genre === 'motcle' && x.texte === 'for'), 'le mot-clé reste proposé');
  assert.ok(suggerer('htm|', 'html').liste.some((x) => x.texte === 'html5'), 'page HTML complète');
  assert.ok(suggerer('forof|', 'js').liste.some((x) => x.genre === 'extrait' && x.texte === 'forof'), 'un extrait reste proposé quand on a tapé son nom en entier');
  const ex = appliquerExtrait('if ($0) {\n\t\n}', { indentLigne: '    ', unite: '  ' });
  assert.equal(ex.par, 'if () {\n      \n    }');
  assert.equal(ex.curseur, 4);
  assert.deepEqual(appliquerExtrait('a\n\tb', { indentLigne: '', unite: '\t' }), { par: 'a\n\tb', curseur: 4 }, 'sans $0 : le curseur va à la fin');
  for (const [langue, liste] of Object.entries(EXTRAITS)) {
    for (const e2 of liste) {
      assert.ok(e2.declencheur.length >= 1 && e2.nom && e2.code, `${langue}/${e2.declencheur}`);
      assert.ok((e2.code.match(/\$0/g) ?? []).length <= 1, `${langue}/${e2.declencheur} : un seul $0`);
    }
  }
  assert.ok(candidatsExtraits('py').length > 5);
});

test('XML : balises du fichier, balise à fermer, attributs utilisés', () => {
  assert.deepEqual(suggerer('<a><b></|', 'xml').textes, ['b']);
  assert.ok(suggerer('<Racine><Item/><Ite|', 'xml').textes.includes('Item'));
  assert.ok(suggerer('<a titre="x"><b ti|', 'xml').textes.includes('titre'));
});

test('tous les langages : aucun plantage ni boucle, même sur des textes étranges', () => {
  const langues = [...Object.keys(NOMS_LANGUES), 'md', null];
  for (const langue of langues) {
    for (const t of ['', '|', '.|', '::|', '->|', '<|', '</|', '$|', '"|', 'fn(|', '{{{{ a|', 'a.b.c.|', 'x'.repeat(5000) + '|', '<?php |', '--|', '@|']) {
      assert.doesNotThrow(() => suggerer(t, langue), `${langue} : ${t.slice(0, 20)}`);
    }
  }
});
