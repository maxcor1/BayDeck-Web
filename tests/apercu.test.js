import test from 'node:test';
import assert from 'node:assert/strict';
import { construirePage, resoudre, pagesDuProjet, versBase64, mimeDe, APPAREILS, orienter, echelle } from '../js/apercu.js';
import { Disque } from '../js/disque.js';
import { colorer } from '../js/coloration.js';

async function projet(fichiers) {
  const d = new Disque(null);
  await d.charger();
  for (const [chemin, contenu] of Object.entries(fichiers)) await d.ecrire(chemin, contenu);
  return d;
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

test('resoudre : relatif, absolu dans le projet, .., externe, ancre, data, hors du projet', () => {
  const r = '/p';
  assert.equal(resoudre(r, '/p/index.html', 'style.css'), '/p/style.css');
  assert.equal(resoudre(r, '/p/index.html', './css/a.css?v=2#x'), '/p/css/a.css');
  assert.equal(resoudre(r, '/p/pages/a.html', '../img/b.png'), '/p/img/b.png');
  assert.equal(resoudre(r, '/p/pages/a.html', '/img/b.png'), '/p/img/b.png');
  assert.equal(resoudre(r, '/p/index.html', '../hors.css'), null, 'on ne sort pas du projet');
  assert.equal(resoudre(r, '/p/index.html', 'https://x.y/a.css'), null);
  assert.equal(resoudre(r, '/p/index.html', '//cdn.x/a.js'), null);
  assert.equal(resoudre(r, '/p/index.html', 'data:image/png;base64,AA'), null);
  assert.equal(resoudre(r, '/p/index.html', '#ancre'), null);
  assert.equal(resoudre(r, '/p/index.html', ''), null);
  assert.equal(resoudre(r, '/p/index.html', 'mailto:a@b.c'), null);
  assert.equal(resoudre(r, '/p/index.html', 'mon%20fichier.css'), '/p/mon fichier.css');
});

test('page simple : feuille de style, script et image sont insérés dans la page', async () => {
  const d = await projet({
    '/p/index.html': '<!doctype html>\n<html lang="fr"><head><link rel="stylesheet" href="style.css"><script src="app.js"></script></head><body><img src="logo.png" alt="x"><a href="autre.html">l</a></body></html>',
    '/p/style.css': 'body { color: red; background: url(logo.png); }\n@import "base.css";',
    '/p/base.css': 'h1 { margin: 0 }',
    '/p/app.js': 'console.log("salut </script> fin");',
    '/p/logo.png': PNG,
  });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.deepEqual(r.manquants, []);
  assert.doesNotMatch(r.html, /<link rel="stylesheet"/, 'la feuille est remplacée par un bloc style');
  assert.match(r.html, /<style data-ds-css>[\s\S]*body \{ color: red;/);
  assert.match(r.html, /h1 \{ margin: 0 \}/, '@import suivi');
  assert.match(r.html, /url\("data:image\/png;base64,/, 'url() remplacée par des données');
  assert.match(r.html, /<img src="data:image\/png;base64,iVBORwECAw==" alt="x">/);
  assert.doesNotMatch(r.html, /src="app\.js"/);
  assert.match(r.html, /console\.log\("salut <\\\/script> fin"\)/, '</script> dans le code est protégé');
  assert.match(r.html, /<a href="autre\.html">/, 'les liens ne sont pas touchés (interceptés à l’exécution)');
  assert.ok(r.html.startsWith('<!doctype html>'), 'le doctype reste en premier');
  assert.ok(r.html.indexOf('baydeck') > r.html.indexOf('<head>'), 'le script d’exécution est dans le head');
  assert.deepEqual(r.inseres.sort(), ['/p/app.js', '/p/base.css', '/p/logo.png', '/p/style.css']);
});

test('page valide : le résultat est un HTML bien formé (mêmes balises, aucune erreur)', async () => {
  const { analyser } = await import('../js/diagnostics.js');
  const d = await projet({
    '/p/index.html': '<!doctype html>\n<html lang="fr"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="a.css"></head><body><script src="a.js"></script><p>x</p></body></html>',
    '/p/a.css': 'p { color: red; }', '/p/a.js': 'let a = 1;',
  });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  const erreurs = analyser(r.html, 'html').filter((p) => p.severite === 'erreur');
  assert.deepEqual(erreurs.map((e) => e.code), []);
  const balises = colorer(r.html, 'html').balises.filter((b) => b.type === 'ouvre').map((b) => b.nom);
  assert.deepEqual(balises, ['html', 'head', 'script', 'meta', 'title', 'style', 'body', 'script', 'p']);
});

test('fichiers manquants : signalés, la balise est laissée telle quelle', async () => {
  const d = await projet({ '/p/index.html': '<link rel="stylesheet" href="nul.css"><script src="nul.js"></script><img src="nul.png">' });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.deepEqual(r.manquants.map((m) => m.chemin).sort(), ['/p/nul.css', '/p/nul.js', '/p/nul.png']);
  assert.match(r.html, /href="nul\.css"/);
  assert.match(r.html, /src="nul\.js"/);
});

test('adresses externes et data: restent intactes', async () => {
  const d = await projet({ '/p/index.html': '<link rel="stylesheet" href="https://cdn.x/a.css"><script src="https://cdn.x/a.js"></script><img src="data:image/png;base64,AAAA"><img srcset="//x.y/a.png 1x">' });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.deepEqual(r.manquants, []);
  assert.match(r.html, /href="https:\/\/cdn\.x\/a\.css"/);
  assert.match(r.html, /src="https:\/\/cdn\.x\/a\.js"/);
  assert.match(r.html, /srcset="\/\/x\.y\/a\.png 1x"/);
});

test('style en ligne et attribut style : url() remplacée ; srcset et poster', async () => {
  const d = await projet({
    '/p/index.html': '<style>a { background: url(a.png) }</style><div style="background:url(\'a.png\')"></div><img srcset="a.png 1x, b.png 2x"><video poster="a.png"></video>',
    '/p/a.png': PNG, '/p/b.png': PNG,
  });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.equal((r.html.match(/data:image\/png;base64/g) ?? []).length, 5);
  assert.doesNotMatch(r.html, /url\(a\.png\)/);
  assert.match(r.html, /srcset="data:image\/png;base64,[A-Za-z0-9+/=]+ 1x, data:image\/png;base64,[A-Za-z0-9+/=]+ 2x"/);
});

test('page dans un sous-dossier : les chemins relatifs partent de cette page', async () => {
  const d = await projet({ '/p/pages/a.html': '<link rel="stylesheet" href="../css/s.css"><img src="/img/l.png">', '/p/css/s.css': 'x{}', '/p/img/l.png': PNG });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/pages/a.html' });
  assert.deepEqual(r.manquants, []);
  assert.match(r.html, /<style data-ds-css>[\s\S]*x\{\}/);
  assert.match(r.html, /<img src="data:image/);
});

test('fetch : les fichiers de texte du projet sont embarqués seulement si un script s’en sert', async () => {
  const sans = await projet({ '/p/index.html': '<script>console.log(1)</script>', '/p/data.json': '{"a":1}' });
  const r1 = construirePage({ disque: sans, racine: '/p', page: '/p/index.html' });
  assert.doesNotMatch(r1.html, /"data\.json"/);
  const avec = await projet({ '/p/index.html': '<script>fetch("data.json")</script>', '/p/data.json': '{"a":1}', '/p/grosse.png': PNG });
  const r2 = construirePage({ disque: avec, racine: '/p', page: '/p/index.html' });
  assert.match(r2.html, /"data\.json":\{"t":"\{\\"a\\":1\}","m":"application\/json"\}/);
  assert.doesNotMatch(r2.html, /grosse\.png/, 'pas les images dans la table de fetch');
});

test('le script d’exécution est du JavaScript valide et ne casse pas la page (texte hostile dans les données)', async () => {
  const d = await projet({ '/p/index.html': '<script>fetch("a.txt")</script>', '/p/a.txt': '</script><script>alert(1)</script> <!--    ' });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  const scripts = [...r.html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2, 'les données ne ferment pas le script');
  for (const [, code] of scripts) assert.doesNotThrow(() => new Function(code), 'JavaScript valide');
  assert.doesNotMatch(r.html, /<\/script><script>alert/);
});

test('exécution : le script relaie la console, intercepte les liens et simule fetch (essai dans un faux navigateur)', async () => {
  const d = await projet({ '/p/index.html': '<script>fetch("d/x.json")</script>', '/p/d/x.json': '[1]' });
  const html = construirePage({ disque: d, racine: '/p', page: '/p/index.html' }).html;
  const runtime = /<script>(\(function \(\) \{[\s\S]*?\}\)\(\);)<\/script>/.exec(html)[1];
  const messages = []; const ecouteurs = {};
  const faux = {
    parent: { postMessage: (m) => messages.push(m) },
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    document: { addEventListener: (t, f) => { ecouteurs[t] = f; } },
    window: { addEventListener: (t, f) => { ecouteurs[`w:${t}`] = f; }, open: () => {}, fetch: async () => 'reseau' },
    Response: class { constructor(t, o) { this.t = t; this.status = o.status; } },
  };
  new Function('parent', 'console', 'document', 'window', 'Response', `${runtime}`)(faux.parent, faux.console, faux.document, faux.window, faux.Response);
  faux.console.log('a', { b: 1 }, new Error('x').message);
  assert.deepEqual(messages.at(-1), { baydeck: 'apercu', type: 'console', niveau: 'log', texte: 'a {"b":1} x' });
  ecouteurs['w:error']({ message: 'boum', lineno: 3, colno: 4 });
  assert.deepEqual(messages.at(-1), { baydeck: 'apercu', type: 'erreur', message: 'boum', ligne: 3, colonne: 4 });
  let empeche = false;
  ecouteurs.click({ target: { closest: () => ({ getAttribute: () => 'autre.html' }) }, defaultPrevented: false, button: 0, preventDefault: () => { empeche = true; } });
  assert.equal(empeche, true);
  assert.deepEqual(messages.at(-1), { baydeck: 'apercu', type: 'naviguer', href: 'autre.html' });
  ecouteurs.click({ target: { closest: () => ({ getAttribute: () => '#ancre' }) }, defaultPrevented: false, button: 0, preventDefault: () => { throw new Error('une ancre ne doit pas être interceptée'); } });
  const r1 = await faux.window.fetch('d/x.json');
  assert.equal(r1.t, '[1]');
  const r2 = await faux.window.fetch('absent.json');
  assert.equal(r2.status, 404);
  assert.equal(await faux.window.fetch('https://x.y/z'), 'reseau', 'les adresses externes passent par le vrai fetch');
});

test('pagesDuProjet : index.html d’abord, puis par nom ; seulement les pages HTML', async () => {
  const d = await projet({ '/p/z.html': '', '/p/index.html': '', '/p/a/b.htm': '', '/p/c.css': '', '/q/index.html': '' });
  assert.deepEqual(pagesDuProjet(d, '/p'), ['/p/index.html', '/p/a/b.htm', '/p/z.html']);
});

test('versBase64 et mimeDe', () => {
  assert.equal(versBase64(new Uint8Array([72, 105])), 'SGk=');
  assert.equal(versBase64(new Uint8Array(100000).fill(65)).length, Math.ceil(100000 / 3) * 4);
  assert.equal(mimeDe('/a/B.PNG'), 'image/png');
  assert.equal(mimeDe('/a/x'), 'application/octet-stream');
});

test('limites : un très gros fichier n’est pas inséré et le dit', async () => {
  const d = await projet({ '/p/index.html': '<img src="grosse.png">', '/p/grosse.png': new Uint8Array(3 * 1024 * 1024) });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.equal(r.trop, true);
  assert.match(r.html, /src="grosse\.png"/);
});

test('robustesse : entrées étranges, page absente, jamais d’exception', async () => {
  const d = await projet({ '/p/index.html': '<link rel=stylesheet href=><script src></script><img src="><style>@import url(' });
  for (const page of ['/p/index.html', '/p/absente.html']) assert.doesNotThrow(() => construirePage({ disque: d, racine: '/p', page }));
  for (const texte of ['', '<', '<script src="a.js">', '</script>', '<style>', '<link rel="stylesheet">', '@import', '<img srcset=",,,">']) {
    const d2 = await projet({ '/p/index.html': texte });
    assert.doesNotThrow(() => construirePage({ disque: d2, racine: '/p', page: '/p/index.html' }), JSON.stringify(texte));
  }
});

test('extraireCss : le squelette ne change pas quand seul le CSS d’une feuille liée change', async () => {
  const { extraireCss, avecDefilement } = await import('../js/apercu.js');
  const page = '<!doctype html><html><head><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css" media="print"><style>inline { x: 1 }</style><script>fetch("data.json")</script></head><body>x</body></html>';
  const d = await projet({ '/p/index.html': page, '/p/a.css': 'body { color: red; }', '/p/b.css': 'p { margin: 0; }', '/p/data.json': '{"a":1}' });
  const un = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  const a = extraireCss(un.html);
  assert.deepEqual(a.css, ['body { color: red; }', 'p { margin: 0; }'], 'deux feuilles liées, dans l’ordre ; le <style> du fichier n’en fait pas partie');
  await d.ecrire('/p/a.css', 'body { color: blue; } /* </style> piège */');
  const deux = extraireCss(construirePage({ disque: d, racine: '/p', page: '/p/index.html' }).html);
  assert.equal(deux.squelette, a.squelette, 'seul le CSS a changé : même squelette');
  assert.deepEqual(deux.css, ['body { color: blue; } /* </style> piège */', 'p { margin: 0; }'], 'le texte est rendu tel quel (le </style> protégé est rétabli)');
  // Un autre changement : un fichier de données lu par fetch, le HTML ou une nouvelle feuille
  await d.ecrire('/p/data.json', '{"a":2}');
  assert.notEqual(extraireCss(construirePage({ disque: d, racine: '/p', page: '/p/index.html' }).html).squelette, a.squelette, 'un fichier de données change : rechargement nécessaire');
  await d.ecrire('/p/data.json', '{"a":1}');
  await d.ecrire('/p/index.html', page.replace('>x<', '>y<'));
  assert.notEqual(extraireCss(construirePage({ disque: d, racine: '/p', page: '/p/index.html' }).html).squelette, a.squelette, 'le HTML change : rechargement nécessaire');
  await d.ecrire('/p/index.html', page);
  await d.ecrire('/p/b.css', 'p { margin: 1px; }');
  assert.equal(extraireCss(construirePage({ disque: d, racine: '/p', page: '/p/index.html' }).html).squelette, a.squelette, 'un changement de CSS dans le fichier lié reste du CSS');
  // Le défilement s'ajoute au chargement, hors du squelette de construction
  assert.equal(avecDefilement('<script>var D = {"defilement":null,"page":"x"};</script>', { x: 0, y: 340.6 }), '<script>var D = {"defilement":{"x":0,"y":341},"page":"x"};</script>');
  assert.equal(avecDefilement('"defilement":null', { x: 0, y: 0 }), '"defilement":null', 'en haut de la page : rien à rétablir');
  assert.equal(avecDefilement('"defilement":null', null), '"defilement":null');
  assert.equal(avecDefilement('"defilement":null', { x: 'a', y: -5 }), '"defilement":null', 'valeur invalide ignorée');
});

test('construirePage : le cache évite de relire et de recoder une image qui n’a pas changé', async () => {
  const d = await projet({ '/p/index.html': '<img src="a.png"><img src="b.png">', '/p/a.png': PNG, '/p/b.png': PNG });
  let lectures = 0;
  const lire = d.lire.bind(d);
  d.lire = (c) => { if (c.endsWith('.png')) lectures++; return lire(c); };
  const cache = new Map();
  const un = construirePage({ disque: d, racine: '/p', page: '/p/index.html', cache });
  assert.equal(lectures, 2);
  const deux = construirePage({ disque: d, racine: '/p', page: '/p/index.html', cache });
  assert.equal(lectures, 2, 'deuxième construction : tout vient du cache');
  assert.equal(deux.html, un.html, 'même page');
  assert.deepEqual(deux.inseres.sort(), ['/p/a.png', '/p/b.png'], 'les fichiers sont comptés comme insérés');
  await d.ecrire('/p/a.png', new Uint8Array([9, 9, 9]));
  const trois = construirePage({ disque: d, racine: '/p', page: '/p/index.html', cache });
  assert.equal(lectures, 3, 'une image modifiée est relue (et seulement elle)');
  assert.notEqual(trois.html, un.html);
});

test('tailles d’appareil : mêmes que la version native, pivotées en paysage', () => {
  assert.deepEqual(APPAREILS.map((a) => [a.id, a.largeur, a.hauteur]), [['mobile', 375, 667], ['mobileLarge', 430, 932], ['tablette', 768, 1024], ['ordinateur', 1280, 800]]);
  assert.deepEqual(orienter(APPAREILS[0], false), APPAREILS[0]);
  assert.deepEqual(orienter(APPAREILS[0], true), { id: 'mobile', largeur: 667, hauteur: 375 });
});

test('échelle : réduit pour entrer dans le panneau, n’agrandit jamais, reste sûre sans place', () => {
  assert.equal(echelle(375, 667, 1000, 1000), 1);
  assert.equal(echelle(1280, 800, 640, 800), 0.5);
  assert.equal(echelle(375, 667, 1000, 333.5), 0.5, 'la hauteur limite');
  assert.equal(echelle(375, 667, 0, 500), 1, 'panneau sans largeur : pas de division par zéro');
  assert.equal(echelle(375, 667, NaN, 500), 1);
});

test('construirePage : des milliers de balises ne coûtent pas un temps quadratique (audit du 10 décembre 2026, point B)', async () => {
  const N = 3000;
  const d = await projet({
    '/p/index.html': `<!doctype html><html><head>${'<style>a{color:red}</style>'.repeat(N)}</head><body>${'<link rel="stylesheet" href="s.css"><script src="a.js"></script><img src="i.png">'.repeat(N)}${'<script>1</script>'.repeat(N)}</body></html>`,
    '/p/s.css': 'a{}', '/p/a.js': '1', '/p/i.png': PNG,
  });
  const t0 = performance.now();
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.ok(performance.now() - t0 < 4000, `${Math.round(performance.now() - t0)} ms`);
  assert.equal((r.html.match(/<style data-ds-css>/g) ?? []).length, N, 'toutes les feuilles de style sont insérées');
  assert.equal((r.html.match(/data:image\/png;base64,/g) ?? []).length, N, 'toutes les images sont insérées');
  assert.equal(r.html.includes('src="a.js"'), false, 'les scripts externes sont insérés dans la page');
});

test('construirePage : le même fichier manquant cité des milliers de fois n’est signalé qu’une fois', async () => {
  const d = await projet({ '/p/index.html': `<body>${'<img src="absent.png">'.repeat(2000)}${'<script src="absent.js"></script>'.repeat(500)}`, '/p/autre.html': '<img src="absent.png">' });
  const r = construirePage({ disque: d, racine: '/p', page: '/p/index.html' });
  assert.deepEqual(r.manquants.map((m) => m.chemin).sort(), ['/p/absent.js', '/p/absent.png']);
});
