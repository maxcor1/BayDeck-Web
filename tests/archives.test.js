import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzip, gunzip, infoGzip, estGzip, creerTar, lireTar, ErreurArchive } from '../js/archives.js';

const T = (s) => new TextEncoder().encode(s);
const S = (o) => new TextDecoder().decode(o);
const tarSysteme = spawnSync('tar', ['--version']).status === 0;

test('gzip : aller-retour, nom et date dans l’en-tête, fichier vide', async () => {
  const texte = 'bonjour '.repeat(500);
  const g = await gzip(T(texte), { nom: '/x/a.txt', modifie: Date.UTC(2026, 10, 30, 12) });
  assert.equal(estGzip(g), true);
  assert.ok(g.length < texte.length / 5, 'vraiment compressé');
  const r = await gunzip(g);
  assert.equal(S(r.contenu), texte);
  assert.equal(r.nom, 'a.txt', 'le nom est sans dossier');
  assert.equal(r.modifie, Date.UTC(2026, 10, 30, 12));
  const vide = await gunzip(await gzip(new Uint8Array(0)));
  assert.equal(vide.contenu.length, 0);
  const i = infoGzip(g);
  assert.equal(i.taille, texte.length);
  assert.equal(i.compresse, g.length);
});

test('gzip : compatible avec le vrai gzip (zlib de Node), dans les deux sens', async () => {
  const donnees = T('ligne\n'.repeat(1000) + 'fin');
  assert.equal(S(zlib.gunzipSync(await gzip(donnees, { nom: 'f.txt' }))), S(donnees), 'zlib lit notre gzip');
  const r = await gunzip(new Uint8Array(zlib.gzipSync(donnees)));
  assert.equal(S(r.contenu), S(donnees), 'on lit le gzip de zlib');
  const binaire = new Uint8Array(3000).map((_, k) => (k * 7919) % 251);
  assert.deepEqual([...await gunzip(await gzip(binaire)).then((x) => x.contenu)], [...binaire]);
});

test('gzip : refuse ce qui n’en est pas, ce qui est abîmé, et les bombes', async () => {
  await assert.rejects(() => gunzip(T('pas du gzip du tout, juste du texte')), (e) => e instanceof ErreurArchive && e.code === 'gzip-pas');
  const g = await gzip(T('abc'.repeat(100)));
  const abime = g.slice(); abime[abime.length - 1] ^= 0xff;
  await assert.rejects(() => gunzip(abime), (e) => e.code === 'gzip-taille' || e.code === 'gzip-crc' || e.code === 'gzip-abime' || e.code === 'trop-gros');
  const crcFaux = g.slice(); crcFaux[crcFaux.length - 8] ^= 1;
  await assert.rejects(() => gunzip(crcFaux), (e) => e.code === 'gzip-crc');
  const coupe = g.slice(0, 15);
  await assert.rejects(() => gunzip(coupe), (e) => e instanceof ErreurArchive);
  // Taille annoncée 4 Go pour 3 octets compressés : refusée sans rien décompresser
  const bombe = g.slice(); new DataView(bombe.buffer).setUint32(bombe.length - 4, 0xfffffff0, true);
  await assert.rejects(() => gunzip(bombe), (e) => e.code === 'trop-gros');
  // Taille annoncée plus petite que la réalité : on s'arrête dès qu'elle est dépassée
  const menteuse = g.slice(); new DataView(menteuse.buffer).setUint32(menteuse.length - 4, 10, true);
  await assert.rejects(() => gunzip(menteuse), (e) => e instanceof ErreurArchive);
  const methode = g.slice(); methode[2] = 7;
  await assert.rejects(() => gunzip(methode), (e) => e.code === 'gzip-methode');
});

test('tar : aller-retour (fichiers, dossiers, accents, dates), complété à 10 Ko', () => {
  const entrees = [
    { chemin: 'd', type: 'dossier', modifie: Date.UTC(2026, 10, 30, 12) },
    { chemin: 'd/a.txt', type: 'fichier', contenu: T('un\n'), modifie: Date.UTC(2026, 10, 30, 12) },
    { chemin: 'd/é à.txt', type: 'fichier', contenu: T('x'.repeat(1000)), modifie: 0 },
    { chemin: 'vide', type: 'fichier', contenu: new Uint8Array(0), modifie: 1000 },
  ];
  const t = creerTar(entrees);
  assert.equal(t.length % 10240, 0);
  const l = lireTar(t);
  assert.deepEqual(l.map((e) => [e.chemin, e.type]), [['d', 'dossier'], ['d/a.txt', 'fichier'], ['d/é à.txt', 'fichier'], ['vide', 'fichier']]);
  assert.equal(S(l[1].contenu), 'un\n');
  assert.equal(l[1].modifie, Date.UTC(2026, 10, 30, 12));
  assert.equal(l[2].contenu.length, 1000);
  assert.equal(l[0].mode & 0o777, 0o755);
  assert.equal(l[1].utilisateur, 'dev');
});

test('tar : noms longs (préfixe ustar, puis en-tête PAX)', () => {
  const dossierLong = `${'a'.repeat(60)}/${'b'.repeat(60)}`;
  const moyen = `${dossierLong}/${'c'.repeat(50)}.txt`; // ~172 octets : se coupe en préfixe + nom
  const enorme = `${'d'.repeat(120)}${'e'.repeat(120)}.txt`; // 244 octets sans « / » : PAX
  const l = lireTar(creerTar([
    { chemin: moyen, type: 'fichier', contenu: T('1'), modifie: 0 },
    { chemin: enorme, type: 'fichier', contenu: T('2'), modifie: 0 },
  ]));
  assert.deepEqual(l.map((e) => e.chemin), [moyen, enorme]);
  assert.equal(S(l[1].contenu), '2');
});

test('tar : refuse ce qui n’en est pas, les sommes fausses, les archives coupées et les tailles menteuses', () => {
  assert.throws(() => lireTar(T('ceci n’est pas une archive tar, loin de là'.padEnd(600, '.'))), (e) => e instanceof ErreurArchive && e.code === 'tar-pas');
  const t = creerTar([{ chemin: 'a', type: 'fichier', contenu: T('abc'), modifie: 0 }, { chemin: 'b', type: 'fichier', contenu: T('def'), modifie: 0 }]);
  const faux = t.slice(); faux[1030] = 0x41; // dans l'en-tête du 2e fichier
  assert.throws(() => lireTar(faux), (e) => e.code === 'tar-somme');
  assert.throws(() => lireTar(t.slice(0, 700)), (e) => e.code === 'tar-coupe');
  assert.throws(() => lireTar(t, { octetsFichier: 2, octetsTotal: 100, nombre: 10 }), (e) => e.code === 'trop-gros');
  assert.throws(() => lireTar(t, { octetsFichier: 100, octetsTotal: 4, nombre: 10 }), (e) => e.code === 'trop-gros');
  assert.throws(() => lireTar(t, { octetsFichier: 100, octetsTotal: 100, nombre: 1 }), (e) => e.code === 'trop-gros');
  assert.deepEqual(lireTar(new Uint8Array(10240)), [], 'une archive vide est valide');
});

test('tar : compatible avec le vrai tar du système, dans les deux sens', { skip: !tarSysteme && 'tar absent' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'archives-test-'));
  try {
    const t = creerTar([
      { chemin: 'p', type: 'dossier', modifie: 0 },
      { chemin: 'p/a.txt', type: 'fichier', contenu: T('salut\n'), modifie: Date.UTC(2026, 0, 2) },
      { chemin: `p/${'x'.repeat(130)}.txt`, type: 'fichier', contenu: T('long\n'), modifie: 0 },
    ]);
    writeFileSync(path.join(dir, 'nous.tar'), t);
    const liste = spawnSync('tar', ['-tf', path.join(dir, 'nous.tar')], { encoding: 'utf8' });
    assert.equal(liste.status, 0, liste.stderr);
    assert.deepEqual(liste.stdout.trim().split('\n'), ['p/', 'p/a.txt', `p/${'x'.repeat(130)}.txt`]);
    mkdirSync(path.join(dir, 'sortie'));
    assert.equal(spawnSync('tar', ['-xf', path.join(dir, 'nous.tar'), '-C', path.join(dir, 'sortie')]).status, 0);
    assert.equal(readFileSync(path.join(dir, 'sortie', 'p', 'a.txt'), 'utf8'), 'salut\n');
    // Dans l'autre sens : un tar fabriqué par le vrai programme (avec un nom long et un lien, ignoré)
    mkdirSync(path.join(dir, 'src', 'dossier'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'dossier', 'f.txt'), 'réel\n');
    writeFileSync(path.join(dir, 'src', `${'n'.repeat(180)}.txt`), 'nom très long\n');
    spawnSync('ln', ['-s', 'dossier/f.txt', path.join(dir, 'src', 'lien')]);
    assert.equal(spawnSync('tar', ['-cf', path.join(dir, 'reel.tar'), '-C', path.join(dir, 'src'), '.']).status, 0);
    const l = lireTar(new Uint8Array(readFileSync(path.join(dir, 'reel.tar'))));
    const noms = l.map((e) => e.chemin).sort();
    assert.ok(noms.includes('./dossier/f.txt') && noms.includes(`./${'n'.repeat(180)}.txt`), noms.join(','));
    assert.equal(S(l.find((e) => e.chemin === './dossier/f.txt').contenu), 'réel\n');
    assert.equal(l.find((e) => e.chemin === './lien').type, 'lien');
    // tar.gz
    assert.equal(spawnSync('tar', ['-czf', path.join(dir, 'reel.tgz'), '-C', path.join(dir, 'src'), 'dossier']).status, 0);
    const interne = lireTar((await gunzip(new Uint8Array(readFileSync(path.join(dir, 'reel.tgz'))))).contenu);
    assert.equal(interne.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
