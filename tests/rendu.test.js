import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlDeCoupe, echapper } from '../js/rendu.js';
import { colorer } from '../js/coloration.js';

const brut = (html) => html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('echapper', () => {
  assert.equal(echapper('a < b && c > d'), 'a &lt; b &amp;&amp; c &gt; d');
  assert.equal(echapper('"\''), '"\'');
});

test('un texte sans jeton ni problème est rendu tel quel (échappé)', () => {
  assert.equal(htmlDeCoupe('a<b', [], 0, 3), 'a&lt;b');
  assert.equal(htmlDeCoupe('abc', [], 2, 2), '');
  assert.equal(htmlDeCoupe('abc', [], 3, 1), '');
});

test('les jetons deviennent des <span class="t-…">, le reste reste du texte', () => {
  const t = 'const x = 1;';
  const { tokens } = colorer(t, 'js');
  assert.equal(htmlDeCoupe(t, tokens, 0, t.length), '<span class="t-motcle">const</span> x <span class="t-operateur">=</span> <span class="t-nombre">1</span>;');
});

test('une portion coupe les jetons aux bornes (jeton à cheval sur le début ou la fin)', () => {
  const t = 'a /* long\ncommentaire */ b';
  const { tokens } = colorer(t, 'js');
  const html = htmlDeCoupe(t, tokens, 5, 18);
  assert.equal(brut(html), t.slice(5, 18));
  assert.match(html, /^<span class="t-commentaire">/);
  assert.equal(htmlDeCoupe(t, tokens, 0, 4), 'a <span class="t-commentaire">/*</span>');
});

test('les problèmes sont soulignés ; l’erreur l’emporte sur l’avertissement ; un jeton garde sa couleur', () => {
  const t = 'x = "a";';
  const { tokens } = colorer(t, 'js');
  const html = htmlDeCoupe(t, tokens, 0, t.length, [{ d: 4, f: 7, severite: 'avertissement' }, { d: 5, f: 6, severite: 'erreur' }]);
  assert.equal(brut(html), t);
  assert.match(html, /class="t-chaine diag-avertissement">"<\/span>/);
  assert.match(html, /class="t-chaine diag-erreur">a<\/span>/);
  assert.equal(htmlDeCoupe('abc', [], 0, 3, [{ d: 1, f: 1, severite: 'erreur' }]), 'abc', 'un problème de largeur nulle ne souligne rien');
  assert.equal(htmlDeCoupe('abc', [], 0, 3, [{ d: 5, f: 9, severite: 'erreur' }]), 'abc', 'hors de la portion : ignoré');
});

test('le HTML est échappé même à l’intérieur des jetons', () => {
  const t = '<a href="x&y">';
  const { tokens } = colorer(t, 'html');
  const html = htmlDeCoupe(t, tokens, 0, t.length);
  assert.ok(!/<a /.test(html.replace(/<span[^>]*>|<\/span>/g, '')), html);
  assert.equal(brut(html), t);
});

function aleatoire(graine) { let s = graine >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const MORCEAUX = ['<', '>', '&', '"', "'", '`', '${', '}', '{', '(', ')', '/*', '*/', '//', '\n', ' ', '=', ':', 'const', '1', '<div>', '</div>', '**', '# ', '```', 'é', '😀'];

test('invariant : le texte affiché est toujours EXACTEMENT celui du fichier, pour toute portion et tout langage', () => {
  const alea = aleatoire(4242);
  for (const langue of ['js', 'json', 'css', 'html', 'md']) {
    for (let essai = 0; essai < 300; essai++) {
      let t = '';
      for (let k = Math.floor(alea() * 50); k > 0; k--) t += MORCEAUX[Math.floor(alea() * MORCEAUX.length)];
      const { tokens } = colorer(t, langue);
      const de = Math.floor(alea() * (t.length + 1));
      const a = de + Math.floor(alea() * (t.length - de + 1));
      const soulignes = [{ d: Math.floor(alea() * (t.length + 1)), f: Math.floor(alea() * (t.length + 1)), severite: alea() > 0.5 ? 'erreur' : 'avertissement' }];
      const html = htmlDeCoupe(t, tokens, de, a, soulignes);
      assert.equal(brut(html), t.slice(de, a), `${langue} ${JSON.stringify(t)} [${de}, ${a})`);
    }
  }
});

test('htmlDeCoupe : les deux signes d’une paire sont marqués, le texte reste identique', () => {
  const texte = 'f(a)';
  const html = htmlDeCoupe(texte, [], 0, texte.length, [], [], [1, 3]);
  assert.equal(html, 'f<span class="crochet">(</span>a<span class="crochet">)</span>');
  assert.equal(htmlDeCoupe(texte, [], 2, 4, [], [], [1, 3]), 'a<span class="crochet">)</span>', 'une portion qui ne contient pas le premier signe');
  assert.equal(htmlDeCoupe(texte, [{ d: 1, f: 2, t: 'motcle' }], 0, 4, [], [], [1]), 'f<span class="t-motcle crochet">(</span>a)');
});
