// od : formats a c d u o x f, tailles, -A -j -N -w -v -t -z, --endian, noms longs, comparés au VRAI GNU od 9.12.
// tests/shell-od-cas.json : commandes du shell { src, sortie, code } relevées avec `bash -c` (locale C.UTF-8, entrées en UTF-8 valide).
// tests/shell-od-octets-cas.json : { args, entree (octets en hexadécimal), sortie } relevées avec le vrai od, pour les octets que le shell
// ne peut pas produire (UTF-8 invalide : nombres à virgule, 0xff…) : on appelle directement `analyserOptionsOd` et `formaterOd`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserOptionsOd, analyserTypes, chainesOd, formaterG, formaterOd, nombreOd, plusCourt } from '../js/shell-od.js';

const cas = JSON.parse(readFileSync(new URL('./shell-od-cas.json', import.meta.url), 'utf8'));
const casOctets = JSON.parse(readFileSync(new URL('./shell-od-octets-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, disque: d, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`od : identique au vrai od (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde(terminalEn); // en anglais : un cas redirige les erreurs (2>&1) et elles sont comparées au vrai od
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

casOctets.forEach((c, i) => {
  test(`od : octets bruts identiques au vrai od (${i + 1}) od ${c.args.join(' ')} <${c.entree.slice(0, 24)}`, () => {
    const o = analyserOptionsOd(c.args);
    assert.equal(o.erreur, undefined);
    const tout = Uint8Array.from(Buffer.from(c.entree, 'hex'));
    if (o.saut > tout.length) return;
    const utiles = tout.subarray(o.saut, o.longueur === null ? undefined : o.saut + o.longueur);
    assert.equal(formaterOd(utiles, o, o.saut).sortie, c.sortie);
  });
});

// tests/shell-od-ld-cas.json : même forme, pour les « long double » de 16 octets (-t fL, valeurs spéciales et au hasard) et les chaînes (-S).
const casLd = JSON.parse(readFileSync(new URL('./shell-od-ld-cas.json', import.meta.url), 'utf8'));
casLd.forEach((c, i) => {
  test(`od : long double et chaînes identiques au vrai od (${i + 1}) od ${c.args.join(' ')} <${c.entree.slice(0, 24)}`, () => {
    const o = analyserOptionsOd(c.args);
    assert.equal(o.erreur, undefined);
    const tout = Uint8Array.from(Buffer.from(c.entree, 'hex'));
    if (o.saut > tout.length) return;
    const utiles = tout.subarray(o.saut, o.longueur === null ? undefined : o.saut + o.longueur);
    const sortie = o.chaines !== null ? chainesOd(utiles, o, o.saut, o.longueur !== null && utiles.length === o.longueur) : formaterOd(utiles, o, o.saut).sortie;
    assert.equal(sortie, c.sortie);
  });
});

test('od : nombres de -j et -N (décimal, 0x, octal, unités)', () => {
  assert.equal(nombreOd('10'), 10);
  assert.equal(nombreOd('0x10'), 16);
  assert.equal(nombreOd('010'), 8);
  assert.equal(nombreOd('0'), 0);
  assert.equal(nombreOd('2b'), 1024);
  assert.equal(nombreOd('1k'), 1024);
  assert.equal(nombreOd('1M'), 1048576);
  assert.equal(nombreOd('x'), null);
  assert.equal(nombreOd(''), null);
  assert.equal(nombreOd('-1'), null);
  assert.equal(nombreOd('09'), null, 'un chiffre 9 n\'existe pas en octal');
});

test('od : types -t (lettres, tailles, z, suites)', () => {
  assert.deepEqual(analyserTypes('x1z'), [{ genre: 'x', taille: 1, z: true }]);
  assert.deepEqual(analyserTypes('dI'), [{ genre: 'd', taille: 4, z: false }]);
  assert.deepEqual(analyserTypes('fD'), [{ genre: 'f', taille: 8, z: false }]);
  assert.deepEqual(analyserTypes('o'), [{ genre: 'o', taille: 4, z: false }], 'taille par défaut : un int (4 octets)');
  assert.deepEqual(analyserTypes('f'), [{ genre: 'f', taille: 8, z: false }], 'par défaut : double');
  assert.deepEqual(analyserTypes('x1c').map((s) => s.genre), ['x', 'c']);
  assert.equal(analyserTypes('x3'), null);
  assert.equal(analyserTypes('q'), null);
  assert.equal(analyserTypes(''), null);
  assert.equal(analyserTypes('f2'), null);
});

test('od : lecture des options (raccourcis, longues, valeurs collées, erreurs)', () => {
  assert.deepEqual(analyserOptionsOd(['-c']).specs, [{ genre: 'c', taille: 1, z: false }]);
  assert.deepEqual(analyserOptionsOd([]).specs, [{ genre: 'o', taille: 2, z: false }], 'défaut : -t o2');
  assert.equal(analyserOptionsOd(['-Ax']).radix, 'x');
  assert.equal(analyserOptionsOd(['-A', 'n']).radix, 'n');
  assert.equal(analyserOptionsOd(['-j2', '-N3']).saut, 2);
  assert.equal(analyserOptionsOd(['--skip-bytes=1k']).saut, 1024);
  assert.equal(analyserOptionsOd(['--address-rad', 'd']).radix, 'd', 'abréviation');
  assert.equal(analyserOptionsOd(['-w']).largeur, 32);
  assert.equal(analyserOptionsOd(['-w8']).largeur, 8);
  assert.equal(analyserOptionsOd(['--width']).largeur, 32);
  assert.equal(analyserOptionsOd(['--endian=big']).gros, true);
  assert.equal(analyserOptionsOd(['-v']).tout, true);
  assert.deepEqual(analyserOptionsOd(['-c', '--', '-x', 'f']).fichiers, ['-x', 'f']);
  assert.equal(analyserOptionsOd(['-z']).option, '-z');
  assert.equal(analyserOptionsOd(['--foo']).option, '--foo');
  assert.match(analyserOptionsOd(['-A', 'q']).erreur, /invalid output address radix/);
  assert.match(analyserOptionsOd(['-t', 'q']).erreur, /invalid type string/);
  assert.match(analyserOptionsOd(['-j', 'x']).erreur, /invalid -j argument/);
  assert.match(analyserOptionsOd(['--endian=zz']).erreur, /endian/);
  assert.ok(analyserOptionsOd(['-t']).erreur, 'valeur manquante');
});

test('od : nombres à virgule (le plus court qui se relit à l\'identique, forme du C)', () => {
  assert.equal(formaterG(0.1, 17), '0.10000000000000001');
  assert.equal(formaterG(1e22, 6), '1e+22');
  assert.equal(formaterG(1.5e-7, 6), '1.5e-07');
  assert.equal(formaterG(0.0001, 6), '0.0001');
  assert.equal(formaterG(0.00001, 6), '1e-05');
  assert.equal(formaterG(123456, 6), '123456');
  assert.equal(formaterG(1234567, 6), '1.23457e+06');
  assert.equal(formaterG(-0, 6), '-0');
  assert.equal(formaterG(NaN, 6), 'nan');
  assert.equal(formaterG(-Infinity, 6), '-inf');
  assert.equal(plusCourt(Math.fround(3.1415927), true), '3.1415927');
  assert.equal(plusCourt(Math.fround(1.234), true), '1.234');
  assert.equal(plusCourt(0.1, false), '0.1');
  assert.equal(plusCourt(1e-45, true), '1e-45');
});

test('od : option invalide ou fichier absent → message dans la langue, code 1 ; entrée vide → l\'adresse seule', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('printf "a" | od -z');
  assert.equal(r1.code, 1);
  assert.equal(sortie(r1), '');
  assert.match(erreur(r1), /od : option invalide -- 'z'/);
  const r2 = await fr.lancer('od absent');
  assert.equal(r2.code, 1);
  assert.equal(sortie(r2), '', 'aucune entrée lisible : même pas l\'adresse de fin');
  const r3 = await fr.lancer('printf "" | od');
  assert.equal(sortie(r3), '0000000\n');
  fr.sh.fermer();
  const en = await monde(terminalEn);
  const r4 = await en.lancer('printf "a" | od --nope');
  assert.equal(r4.code, 1);
  assert.match(erreur(r4), /od: unrecognized option '--nope'/);
  en.sh.fermer();
});

test('od : ne modifie jamais le fichier lu, montre les octets exacts (BOM, \\r)', async () => {
  const m = await monde();
  await m.lancer("printf '\\xef\\xbb\\xbfa\\r\\n' > f");
  const avant = [...m.disque.lire('/p/f')];
  const r = await m.lancer('od -An -t x1 f');
  assert.equal(sortie(r), ' ef bb bf 61 0d 0a\n');
  assert.deepEqual([...m.disque.lire('/p/f')], avant);
  m.sh.fermer();
});

test('od : l\'aide donne les options dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.od, /-t a\|c\|d/);
  assert.match(terminalEn.aide.commandes.od, /-t a\|c\|d/);
});
