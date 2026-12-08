// mktemp : -d -u -q -p -t --suffix --tmpdir, modèles, TMPDIR, comparé au VRAI GNU mktemp 9.12. Les noms sont au hasard : les cas du JSON
// ramènent tous les caractères alphanumériques à « a » (`| tr A-Za-z0-9 a`) pour ne comparer que la forme.
// tests/shell-mktemp-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserOptionsMktemp, construireNomTemporaire, caracteresAuHasard } from '../js/shell-mktemp.js';

const cas = JSON.parse(readFileSync(new URL('./shell-mktemp-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, disque: d, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`mktemp : identique au vrai mktemp (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('mktemp : lecture des options (groupées, longues, abréviations, valeurs collées)', () => {
  const o = analyserOptionsMktemp(['-udq', '-p/var', '--suffix=.txt', 'fooXXX']);
  assert.deepEqual([o.dossier, o.sec, o.silence, o.tmpdir, o.suffixe, o.modele], [true, true, true, '/var', '.txt', 'fooXXX']);
  assert.equal(analyserOptionsMktemp(['--tmpdir']).tmpdir, '');
  assert.equal(analyserOptionsMktemp(['--tmp=/x']).tmpdir, '/x');
  assert.equal(analyserOptionsMktemp(['--suffix', '.a']).suffixe, '.a');
  assert.equal(analyserOptionsMktemp(['-t']).t, true);
  assert.equal(analyserOptionsMktemp(['--', '-fooXXX']).modele, '-fooXXX');
  assert.equal(analyserOptionsMktemp(['-z']).option, '-z');
  assert.equal(analyserOptionsMktemp(['--foo']).option, '--foo');
  assert.equal(analyserOptionsMktemp(['a', 'b']).erreur, 'too many templates');
  assert.ok(analyserOptionsMktemp(['-p']).erreur);
});

test('mktemp : construction du nom (sans hasard : des « Z »)', () => {
  const z = (n) => 'Z'.repeat(n);
  const nom = (args, def = '/tmp') => construireNomTemporaire(analyserOptionsMktemp(args), def, z);
  assert.equal(nom([]).chemin, '/tmp/tmp.ZZZZZZZZZZ');
  assert.equal(nom(['fooXXXXXX']).chemin, 'fooZZZZZZ', 'relatif au dossier courant : tel quel');
  assert.equal(nom(['fooXXXbar']).chemin, 'fooZZZbar', 'le suffixe suit la dernière suite de X');
  assert.equal(nom(['-t', 'fooXXX']).chemin, '/tmp/fooZZZ');
  assert.equal(nom(['-p', '/var/', 'bXXX']).chemin, '/var/bZZZ');
  assert.equal(nom(['--suffix=.txt', 'fooXXX']).chemin, 'fooZZZ.txt');
  assert.equal(nom([], '/srv').chemin, '/srv/tmp.ZZZZZZZZZZ', 'TMPDIR');
  assert.equal(nom(['fooXXX'], '/srv').modele, 'fooXXX');
  assert.equal(nom(['-p', '/v', 'fooXXX']).modele, '/v/fooXXX');
  assert.match(nom(['fooXX']).erreur, /too few X's in template/);
  assert.match(nom(['foo']).erreur, /too few X's/);
  assert.match(nom(['fooXXXbarXX']).erreur, /too few X's/);
  assert.match(nom(['-t', 'a/bXXX']).erreur, /contains directory separator/);
  assert.match(nom(['--suffix=.t', 'fooXXXbar']).erreur, /must end in X/);
  assert.match(nom(['--suffix=a/b', 'fooXXX']).erreur, /invalid suffix/);
});

test('mktemp : caractères au hasard parmi les lettres et chiffres, jamais deux noms égaux de suite', () => {
  const a = caracteresAuHasard(12); const b = caracteresAuHasard(12);
  assert.match(a, /^[A-Za-z0-9]{12}$/);
  assert.notEqual(a, b);
});

test('mktemp : crée /tmp au besoin, un fichier vide, un dossier avec -d, rien avec -u', async () => {
  const m = await monde();
  const r = await m.lancer('f=$(mktemp); d=$(mktemp -d); u=$(mktemp -u); echo "$f"; echo "$d"; echo "$u"');
  const [f, d, u] = sortie(r).trim().split('\n');
  assert.match(f, /^\/tmp\/tmp\.[A-Za-z0-9]{10}$/);
  assert.equal(m.disque.type(f), 'fichier');
  assert.equal(m.disque.lire(f).length, 0);
  assert.equal(m.disque.type(d), 'dossier');
  assert.equal(m.disque.existe(u), false);
  m.sh.fermer();
});

test('mktemp : erreurs dans la langue, code 1 ; -q tait seulement l\'échec de création', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('mktemp -z');
  assert.equal(r1.code, 1);
  assert.match(erreur(r1), /mktemp : option invalide -- 'z'/);
  const r2 = await fr.lancer('mktemp inexistant/fooXXX');
  assert.equal(r2.code, 1);
  assert.match(erreur(r2), /failed to create file via template ‘inexistant\/fooXXX’/);
  const r3 = await fr.lancer('mktemp -q inexistant/fooXXX');
  assert.equal(r3.code, 1);
  assert.equal(erreur(r3), '');
  const r4 = await fr.lancer('mktemp -q foo');
  assert.match(erreur(r4), /too few X's/, 'le modèle invalide est signalé même avec -q (comme GNU)');
  fr.sh.fermer();
  const en = await monde(terminalEn);
  const r5 = await en.lancer('mktemp --nope');
  assert.match(erreur(r5), /mktemp: unrecognized option '--nope'/);
  en.sh.fermer();
});

test('mktemp : l\'aide existe dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.mktemp, /mktemp \[-dqu\]/);
  assert.match(terminalEn.aide.commandes.mktemp, /mktemp \[-dqu\]/);
});
