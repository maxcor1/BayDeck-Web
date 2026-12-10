import test from 'node:test';
import assert from 'node:assert/strict';
import { colorer, detecterLangue, colorerJs, LIMITE_COLORATION } from '../js/coloration.js';

/** « [type:texte] » pour chaque jeton : lisible dans les assertions. */
function lire(texte, langue) {
  return colorer(texte, langue).tokens.map((j) => `${j.t}${j.x ? '!' : ''}:${texte.slice(j.d, j.f)}`);
}
const types = (texte, langue) => colorer(texte, langue).tokens.map((j) => j.t);

test('detecterLangue : par extension, sans tenir compte de la casse', () => {
  assert.equal(detecterLangue('app.js'), 'js');
  assert.equal(detecterLangue('a.MJS'), 'js');
  assert.equal(detecterLangue('package.json'), 'json');
  assert.equal(detecterLangue('style.css'), 'css');
  assert.equal(detecterLangue('index.HTML'), 'html');
  assert.equal(detecterLangue('page.htm'), 'html');
  assert.equal(detecterLangue('README.md'), 'md');
  assert.equal(detecterLangue('notes.txt'), null);
  assert.equal(detecterLangue('Makefile'), 'make');
  assert.equal(detecterLangue('.gitignore'), 'ignore');
  assert.equal(detecterLangue('x.constructor'), null, 'pas de piège avec les noms spéciaux');
  assert.equal(detecterLangue('x.__proto__'), null);
  assert.equal(detecterLangue('archive.tar.gz'), null);
});

test('JS : mots-clés, nombres, chaînes, commentaires, fonctions, constantes', () => {
  assert.deepEqual(lire('const x = 42; // fin', 'js'), ['motcle:const', 'operateur:=', 'nombre:42', 'commentaire:// fin']);
  assert.deepEqual(lire('return "a\\"b" + \'c\'', 'js'), ['motcle:return', 'chaine:"a\\"b"', 'operateur:+', "chaine:'c'"]);
  assert.deepEqual(lire('foo(1) + obj.bar(2) + obj.baz', 'js'), ['fonction:foo', 'nombre:1', 'operateur:+', 'fonction:bar', 'nombre:2', 'operateur:+', 'propriete:baz']);
  assert.deepEqual(lire('if (true) null', 'js'), ['motcle:if', 'constante:true', 'constante:null']);
  assert.deepEqual(lire('class Chat extends Animal {}', 'js'), ['motcle:class', 'type:Chat', 'motcle:extends', 'type:Animal']);
  assert.deepEqual(lire('new Map()', 'js'), ['motcle:new', 'type:Map']);
  assert.deepEqual(lire('/* a\nb */ x', 'js'), ['commentaire:/* a\nb */']);
});

test('JS : nombres (hexa, binaire, exposant, BigInt, séparateurs, .5)', () => {
  for (const n of ['0xFF', '0b1010', '0o17', '1_000_000', '3.14', '1e10', '2E-5', '.5', '10n']) {
    assert.deepEqual(lire(`x = ${n}`, 'js'), ['operateur:=', `nombre:${n}`], n);
  }
});

test('JS : gabarits avec interpolations imbriquées', () => {
  assert.deepEqual(lire('`a ${b + `c ${d}`} e`', 'js'), [
    'chaine:`a ', 'interpolation:${', 'operateur:+', 'chaine:`c ', 'interpolation:${', 'interpolation:}', 'chaine:`', 'interpolation:}', 'chaine: e`',
  ]);
  assert.deepEqual(lire('`x${ {a:1}.a }y`', 'js').filter((s) => s.startsWith('interpolation')), ['interpolation:${', 'interpolation:}'], 'les accolades d’un objet dans l’interpolation ne la ferment pas');
});

test('JS : division ou expression régulière selon le contexte', () => {
  assert.deepEqual(lire('a / b / c', 'js'), ['operateur:/', 'operateur:/']);
  assert.deepEqual(lire('x = /ab+c/gi.test(s)', 'js').slice(0, 2), ['operateur:=', 'regex:/ab+c/gi']);
  assert.deepEqual(lire('return /[/]/', 'js'), ['motcle:return', 'regex:/[/]/'], 'un « / » dans une classe ne ferme pas');
  assert.deepEqual(lire('(1) / 2', 'js').filter((s) => s.startsWith('regex')), [], 'après « ) » : division');
});

test('JS : éléments non terminés signalés', () => {
  assert.deepEqual(lire('x = "abc\ny', 'js'), ['operateur:=', 'chaine!:"abc']);
  assert.deepEqual(lire('/* jamais fermé', 'js'), ['commentaire!:/* jamais fermé']);
  assert.deepEqual(lire('`jamais fermé', 'js'), ['chaine!:`jamais fermé']);
  assert.deepEqual(lire('x = /abc', 'js'), ['operateur:=', 'regex!:/abc']);
});

test('JS : l’opérateur ?. et les points de suspension', () => {
  assert.deepEqual(lire('a?.b ?? c', 'js'), ['operateur:?.', 'propriete:b', 'operateur:??']);
  assert.deepEqual(lire('f(...args)', 'js'), ['fonction:f', 'operateur:...']);
});

test('JSON : clés, chaînes, nombres, constantes, commentaires interdits mais colorés', () => {
  assert.deepEqual(lire('{"a": [1, -2.5e3, true, null], "b" : "x"}', 'json'), ['propriete:"a"', 'nombre:1', 'nombre:-2.5e3', 'constante:true', 'constante:null', 'propriete:"b"', 'chaine:"x"']);
  assert.deepEqual(lire('// c\n{"a":1}', 'json')[0], 'commentaire:// c');
  assert.deepEqual(lire('"ouvert', 'json'), ['chaine!:"ouvert']);
});

test('CSS : sélecteurs, propriétés, valeurs, unités, couleurs, @-règles, !important', () => {
  assert.deepEqual(lire('a.b:hover { color: #FF0; margin: 0 10px !important; }', 'css'), [
    'balise:a', 'fonction:.b', 'attribut::hover', 'propriete:color', 'nombre:#FF0', 'propriete:margin', 'nombre:0', 'nombre:10px', 'motcle:!important',
  ]);
  assert.deepEqual(lire('@media (min-width: 600px) { p { x: 1 } }', 'css').slice(0, 3), ['motcle:@media', 'nombre:600px', 'balise:p']);
  assert.deepEqual(lire('p { background: url(img/a.png) no-repeat; }', 'css').filter((s) => /^(fonction|chaine)/.test(s)), ['fonction:url', 'chaine:img/a.png']);
  assert.deepEqual(lire('p { content: "x"; --couleur: red; }', 'css').filter((s) => s.startsWith('propriete')), ['propriete:content', 'propriete:--couleur']);
  assert.deepEqual(lire('/* c */ p {}', 'css')[0], 'commentaire:/* c */');
  assert.deepEqual(lire('p { width: calc(100% - 2rem); }', 'css').filter((s) => /^(fonction|nombre)/.test(s)), ['fonction:calc', 'nombre:100%', 'nombre:2rem']);
});

test('CSS : une règle imbriquée dans un bloc est un sélecteur, pas une propriété', () => {
  const j = lire('.a { color: red; &:hover { color: blue; } }', 'css');
  assert.ok(j.includes('fonction:.a'));
  assert.ok(j.includes('attribut::hover'), JSON.stringify(j));
  assert.equal(j.filter((s) => s === 'propriete:color').length, 2);
});

test('CSS : éléments non terminés signalés', () => {
  assert.deepEqual(lire('/* x', 'css'), ['commentaire!:/* x']);
  assert.deepEqual(lire('p { content: "abc\n}', 'css').filter((s) => s.includes('!')), ['chaine!:"abc']);
});

test('HTML : balises, attributs, valeurs, commentaires, doctype, entités', () => {
  assert.deepEqual(lire('<!doctype html><p class="a" id=b hidden>x &amp; y</p><!-- c -->', 'html'), [
    'motcle:<!doctype html>', 'balise:<p', 'attribut:class', 'chaine:"a"', 'attribut:id', 'chaine:b', 'attribut:hidden', 'balise:>',
    'constante:&amp;', 'balise:</p>', 'commentaire:<!-- c -->',
  ]);
  assert.deepEqual(lire('<br/>', 'html'), ['balise:<br', 'balise:/>']);
  assert.deepEqual(lire('a < b et c > d', 'html'), [], 'un « < » suivi d’un espace est du texte');
  assert.deepEqual(lire('<!-- jamais fermé', 'html'), ['commentaire!:<!-- jamais fermé']);
  assert.deepEqual(lire('<a href="x', 'html').filter((s) => s.includes('!')), ['balise!:<a', 'chaine!:"x']);
});

test('HTML : le contenu de <script> est du JavaScript, celui de <style> du CSS', () => {
  const j = lire('<script>const a = 1;</script><style>p { color: red }</style>', 'html');
  assert.ok(j.includes('motcle:const'), JSON.stringify(j));
  assert.ok(j.includes('nombre:1'));
  assert.ok(j.includes('propriete:color'));
  assert.ok(j.includes('balise:</script>'));
  assert.deepEqual(lire('<script type="application/json">{"a":1}</script>', 'html').filter((s) => s.startsWith('propriete')), ['propriete:"a"']);
  assert.deepEqual(lire('<script type="text/template"><b>x</b></script>', 'html').filter((s) => s.startsWith('motcle')), [], 'un type inconnu n’est pas coloré comme du JS');
  assert.deepEqual(lire('<script>if (a < b) {}</script>', 'html').filter((s) => s.startsWith('balise')), ['balise:<script', 'balise:>', 'balise:</script>'], 'un « < » dans le script ne crée pas de balise');
  assert.deepEqual(lire('<SCRIPT>var x</SCRIPT>', 'html').filter((s) => s === 'motcle:var'), ['motcle:var'], 'insensible à la casse');
});

test('HTML : les balises sont collectées pour les diagnostics', () => {
  const { balises } = colorer('<ul><li class="a" id="x">a<br><img src=b.png></li></ul><p/>', 'html');
  assert.deepEqual(balises.map((b) => `${b.type}:${b.nom}${b.auto ? '/' : ''}`), ['ouvre:ul', 'ouvre:li', 'ouvre:br', 'ouvre:img', 'ferme:li', 'ferme:ul', 'ouvre:p/']);
  assert.deepEqual(balises[1].attrs.map((a) => [a.nom, a.valeur]), [['class', 'a'], ['id', 'x']]);
  assert.equal(balises[1].ferme, true);
});

test('Markdown : titres, code, gras, italique, liens, listes, citations', () => {
  const j = lire('# Titre\n\nUn **gras**, du *relief* et `code`.\n- item\n> cité\n[texte](http://x.fr)\n', 'md');
  assert.ok(j.includes('titre:# Titre'));
  assert.ok(j.includes('gras:**gras**'));
  assert.ok(j.includes('italique:*relief*'));
  assert.ok(j.includes('code:`code`'));
  assert.ok(j.includes('operateur:-'));
  assert.ok(j.includes('citation:> '));
  assert.ok(j.includes('lien:[texte]'));
  assert.ok(j.includes('chaine:http://x.fr'));
  assert.deepEqual(lire('snake_case_name et 2*3*4', 'md').filter((s) => /^(italique|gras)/.test(s)), ['italique:*3*'], '« _ » au milieu d’un mot n’est pas de l’italique');
});

test('Markdown : bloc de code avec langage (coloré), sans langage, non fermé', () => {
  const j = lire('```js\nconst a = 1;\n```\n', 'md');
  assert.ok(j.includes('motcle:const'));
  assert.ok(j.includes('nombre:1'));
  assert.ok(lire('```\nbrut\n```', 'md').includes('code:brut\n'));
  assert.ok(lire('```js\nconst a', 'md').some((s) => s.startsWith('code!:```js')), 'barrière ouvrante marquée non terminée');
  assert.deepEqual(lire('````\n```\ndedans\n````', 'md').filter((s) => s.includes('!')), [], 'une barrière plus longue contient une plus courte');
});

test('un texte brut n’a aucun jeton', () => {
  assert.deepEqual(colorer('rien à colorer ici', null).tokens, []);
  assert.deepEqual(colorer('', 'js').tokens, []);
  assert.deepEqual(colorer('', 'html').tokens, []);
});

test('colorerJs peut colorer une portion d’un texte (pour les langages imbriqués)', () => {
  const t = 'xx const a = 1 yy';
  const jetons = colorerJs(t, 3, 14);
  assert.deepEqual(jetons.map((j) => t.slice(j.d, j.f)), ['const', '=', '1']);
});

// ---------------------------------------------------------------------------- robustesse
/** Générateur pseudo-aléatoire reproductible. */
function aleatoire(graine) {
  let s = graine >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const MORCEAUX = ['<', '>', '</', '/>', '"', "'", '`', '${', '}', '{', '(', ')', '[', ']', '/*', '*/', '//', '/', '*', '\\', '\n', ' ', '=', ':', ';', '#', '@', '!', '&', '&amp;', 'a', 'div', 'script', 'style', 'const', '1', '0x', '.', ',', '-', '_', '**', '```', '- ', '> ', '<!--', '-->', '<!', 'é', '😀', '\u0000', '\t'];

test('robustesse : sur des entrées aléatoires, aucun analyseur ne plante et les jetons sont toujours valides', () => {
  const alea = aleatoire(12345);
  for (const langue of ['js', 'json', 'css', 'html', 'md']) {
    for (let essai = 0; essai < 400; essai++) {
      const longueur = Math.floor(alea() * 60);
      let texte = '';
      for (let k = 0; k < longueur; k++) texte += MORCEAUX[Math.floor(alea() * MORCEAUX.length)];
      const { tokens } = colorer(texte, langue);
      let fin = 0;
      for (const j of tokens) {
        assert.ok(Number.isInteger(j.d) && Number.isInteger(j.f), `${langue} : positions entières`);
        assert.ok(j.d >= fin, `${langue} : jetons triés et sans chevauchement dans ${JSON.stringify(texte)}`);
        assert.ok(j.f > j.d && j.f <= texte.length, `${langue} : jeton non vide dans les limites dans ${JSON.stringify(texte)}`);
        assert.equal(typeof j.t, 'string');
        fin = j.f;
      }
    }
  }
});

test('robustesse : de longs textes pathologiques se découpent vite et sans boucler', () => {
  const cas = {
    js: ['"'.repeat(50000), '/*'.repeat(30000), '`${'.repeat(10000), '('.repeat(100000), 'a/'.repeat(30000)],
    css: ['{'.repeat(50000), '@'.repeat(50000), 'a{'.repeat(30000), '"'.repeat(50000), '/*'.repeat(30000)],
    html: ['<'.repeat(50000), '<a '.repeat(20000), '<script>'.repeat(5000), '<!--'.repeat(20000), '<a b="'.repeat(10000)],
    md: ['`'.repeat(50000), '*'.repeat(50000), '[a](b'.repeat(10000), '```\n'.repeat(10000), '> '.repeat(50000)],
    json: ['['.repeat(50000), '"'.repeat(50000), '-'.repeat(50000)],
  };
  for (const [langue, textes] of Object.entries(cas)) {
    for (const texte of textes) {
      const debut = performance.now();
      colorer(texte, langue);
      const duree = performance.now() - debut;
      assert.ok(duree < 1500, `${langue} : ${duree.toFixed(0)} ms pour ${texte.length} caractères (${JSON.stringify(texte.slice(0, 12))}…)`);
    }
  }
});

test('performance : un fichier réaliste de 250 Ko se colore en moins de 400 ms (JS et HTML)', () => {
  const ligneJs = 'function calcul(a, b) { const total = a * 2 + b; // somme\n  return `${total} éléments` + "x" + 0xFF; }\n';
  let js = '';
  while (js.length < 250000) js += ligneJs;
  let debut = performance.now();
  colorer(js, 'js');
  assert.ok(performance.now() - debut < 400, `JS : ${(performance.now() - debut).toFixed(0)} ms`);
  const ligneHtml = '<div class="a b" id="x"><p>Un <b>texte</b> &amp; un <a href="u">lien</a></p></div>\n';
  let html = '';
  while (html.length < 250000) html += ligneHtml;
  debut = performance.now();
  colorer(html, 'html');
  assert.ok(performance.now() - debut < 400, `HTML : ${(performance.now() - debut).toFixed(0)} ms`);
  assert.ok(LIMITE_COLORATION >= 250000);
});

test('coloration : des marques Markdown non fermées sur une longue ligne ne coûtent pas un temps quadratique (audit du 10 décembre 2026)', () => {
  for (const motif of ['**a ', '*a ', '_a ', '[', '[a](', '<!-- ', '`a ']) {
    const t0 = performance.now();
    colorer(motif.repeat(Math.floor(300000 / motif.length)), 'md');
    assert.ok(performance.now() - t0 < 4000, `${JSON.stringify(motif)} : ${Math.round(performance.now() - t0)} ms`);
  }
  // le comportement normal ne change pas
  const jetons = colorer('un **gras** et *italique* et `code` et [lien](http://x.y)', 'md').tokens.map((j) => j.type ?? j.t ?? j.classe);
  assert.ok(jetons.length >= 4);
});
