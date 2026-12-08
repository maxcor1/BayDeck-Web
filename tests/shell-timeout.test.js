// timeout et yes : durées, signaux, codes 124 / 125 / 126 / 127 / 137, --preserve-status, -v, imbrication, comparés au VRAI GNU timeout 9.12.
// tests/shell-timeout-cas.json : { src, sortie, code } relevés avec `bash -c` (locale C.UTF-8). Les durées sont courtes (0,1 à 0,5 s).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserOptionsTimeout, dureeEnSecondes } from '../js/shell-timeout.js';

const cas = JSON.parse(readFileSync(new URL('./shell-timeout-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');
const numero = (v) => ({ TERM: 15, KILL: 9, INT: 2, HUP: 1 }[v.toUpperCase().replace(/^SIG/, '')] ?? (/^\d+$/.test(v) ? Number(v) : null));

cas.forEach((c, i) => {
  test(`timeout : identique au vrai timeout (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('timeout : durées (unités, décimaux, exposant, inf)', () => {
  assert.equal(dureeEnSecondes('5'), 5);
  assert.equal(dureeEnSecondes('0.5'), 0.5);
  assert.equal(dureeEnSecondes('.5'), 0.5);
  assert.equal(dureeEnSecondes('1.'), 1);
  assert.equal(dureeEnSecondes('2m'), 120);
  assert.equal(dureeEnSecondes('1.5h'), 5400);
  assert.equal(dureeEnSecondes('1d'), 86400);
  assert.equal(dureeEnSecondes('1e1'), 10);
  assert.equal(dureeEnSecondes('+3s'), 3);
  assert.equal(dureeEnSecondes('inf'), Infinity);
  assert.equal(dureeEnSecondes('abc'), null);
  assert.equal(dureeEnSecondes('1x'), null);
  assert.equal(dureeEnSecondes('-1'), null);
  assert.equal(dureeEnSecondes(''), null);
});

test('timeout : lecture des options (s’arrêtent au premier mot, groupées, longues, valeurs collées)', () => {
  const o = analyserOptionsTimeout(['-vs', 'KILL', '--preserve-status', '2m', 'sleep', '5', '-v'], numero);
  assert.deepEqual([o.verbose, o.signal, o.preserve, o.duree, o.commande], [true, 9, true, 120, ['sleep', '5', '-v']]);
  assert.equal(analyserOptionsTimeout(['-sINT', '1', 'x'], numero).signal, 2);
  assert.equal(analyserOptionsTimeout(['--signal=HUP', '1', 'x'], numero).signal, 1);
  assert.equal(analyserOptionsTimeout(['--sig', 'HUP', '1', 'x'], numero).signal, 1);
  assert.equal(analyserOptionsTimeout(['-k', '3', '1', 'x'], numero).kill, 3);
  assert.deepEqual(analyserOptionsTimeout(['--', '1', 'x'], numero).commande, ['x']);
  assert.deepEqual(analyserOptionsTimeout(['1', '--', 'x'], numero).commande, ['--', 'x'], 'après la durée, tout est la commande');
  assert.equal(analyserOptionsTimeout([], numero).erreur, '');
  assert.equal(analyserOptionsTimeout(['1'], numero).erreur, '');
  assert.match(analyserOptionsTimeout(['abc', 'x'], numero).erreur, /invalid time interval ‘abc’/);
  assert.match(analyserOptionsTimeout(['-s', 'BOGUS', '1', 'x'], numero).erreur, /invalid signal/);
  assert.equal(analyserOptionsTimeout(['-z', '1', 'x'], numero).option, '-z');
  assert.equal(analyserOptionsTimeout(['--foo', '1', 'x'], numero).option, '--foo');
  assert.ok(analyserOptionsTimeout(['-1', 'x'], numero).aide);
});

test('timeout : une boucle sans fin est arrêtée, la sortie déjà produite reste, ce qui suit continue', async () => {
  const m = await monde();
  const t0 = Date.now();
  const r = await m.lancer('timeout 0.2 bash -c "echo avant; while true; do :; done"; echo "code=$?"; echo suite');
  assert.equal(sortie(r), 'avant\ncode=124\nsuite\n');
  assert.ok(Date.now() - t0 < 3000, 'arrêtée vers 0,2 s, pas à la limite des pas');
  m.sh.fermer();
});

test('timeout : l\'échéance du timeout extérieur arrête aussi un timeout intérieur plus long', async () => {
  const m = await monde();
  const r = await m.lancer('timeout 0.2 timeout 5 sleep 3; echo "ext=$?"; timeout 5 timeout 0.2 sleep 3; echo "int=$?"');
  assert.equal(sortie(r), 'ext=124\nint=124\n');
  m.sh.fermer();
});

test('timeout : une échéance abandonnée n\'arrête pas les commandes suivantes (liste vidée)', async () => {
  const m = await monde();
  await m.lancer('timeout 0.1 sleep 2');
  const r = await m.lancer('sleep 0.3; echo fini');
  assert.equal(sortie(r), 'fini\n');
  m.sh.fermer();
});

test('timeout : messages d\'erreur dans la langue, code 125 ; commande inconnue : 127', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('timeout -z 1 true');
  assert.equal(r1.code, 125);
  assert.match(erreur(r1), /timeout : option invalide -- 'z'/);
  assert.match(erreur(r1), /Saisissez « timeout --help »/);
  const r2 = await fr.lancer('timeout 1 inconnue');
  assert.equal(r2.code, 127);
  assert.match(erreur(r2), /failed to run command ‘inconnue’/);
  fr.sh.fermer();
});

test('yes : une ligne par texte, s\'arrête à la limite de sortie dans un tube', async () => {
  const m = await monde();
  const r = await m.lancer('yes ab cd | head -n 2; yes | wc -c');
  const [a, b, c] = sortie(r).split('\n');
  assert.equal(a, 'ab cd'); assert.equal(b, 'ab cd');
  assert.ok(Number(c) >= 1_000_000 && Number(c) < 1_000_100, 'environ 1 million de caractères');
  m.sh.fermer();
});

test('timeout et yes : l\'aide existe dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.timeout, /code 124/);
  assert.match(terminalEn.aide.commandes.timeout, /exit code 124/);
  assert.match(terminalFr.aide.commandes.yes, /yes \[texte/);
  assert.match(terminalEn.aide.commandes.yes, /yes \[text/);
});
