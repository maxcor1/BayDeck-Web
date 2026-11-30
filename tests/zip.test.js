import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, creerZip, lireZip } from '../js/zip.js';
import { ErreurDisque, LIMITES } from '../js/disque.js';

const enc = (t) => new TextEncoder().encode(t);
const f = (chemin, texte, modifie = Date.UTC(2026, 10, 30, 12, 0, 0)) => ({ chemin, type: 'fichier', contenu: enc(texte), modifie });
const d = (chemin) => ({ chemin, type: 'dossier', contenu: null, modifie: Date.UTC(2026, 10, 30) });
const erreur = async (p) => { try { await p; } catch (e) { return e; } return null; };
const python = spawnSync('python3', ['--version']).status === 0;
const ordonne = (liste) => liste.map((e) => `${e.type}:${e.chemin}:${e.contenu ? new TextDecoder().decode(e.contenu) : ''}`).sort();

test('CRC-32 : valeurs connues', () => {
  assert.equal(crc32(enc('')), 0);
  assert.equal(crc32(enc('123456789')), 0xcbf43926);
  assert.equal(crc32(enc('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

test('aller-retour : fichiers, dossiers, vide, accents, gros texte compressible', async () => {
  const entrees = [
    d('/site'), f('/site/index.html', '<h1>Été ✓ 日本語</h1>'), f('/vide.txt', ''), d('/site/img'),
    f('/site/grand.txt', 'abc '.repeat(50000)), f('/mon fichier (2).md', '# titre'),
  ];
  for (const compression of [true, false]) {
    const zip = await creerZip(entrees, { compression });
    const relu = await lireZip(zip);
    assert.deepEqual(ordonne(relu), ordonne(entrees), `compression=${compression}`);
  }
  const compresse = await creerZip(entrees);
  const stocke = await creerZip(entrees, { compression: false });
  assert.ok(compresse.length < stocke.length / 5, 'le texte répétitif est bien compressé');
});

test('octets quelconques (binaire) intacts', async () => {
  const octets = new Uint8Array(70000).map((_, i) => (i * 7 + (i >> 8)) & 255);
  const zip = await creerZip([{ chemin: '/b.bin', type: 'fichier', contenu: octets, modifie: 0 }]);
  const [e] = await lireZip(zip);
  assert.deepEqual(e.contenu, octets);
});

test('la date est conservée (à 2 s près, UTC)', async () => {
  const t = Date.UTC(2026, 10, 30, 12, 34, 56);
  const [e] = await lireZip(await creerZip([f('/a', 'x', t)]));
  assert.ok(Math.abs(e.modifie - t) <= 2000, `${e.modifie} vs ${t}`);
});

test('compatibilité : notre archive est valide pour le vrai Python (zipfile)', { skip: !python }, async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
  try {
    const chemin = path.join(dossier, 'notre.zip');
    fs.writeFileSync(chemin, await creerZip([d('/a'), f('/a/é.txt', 'bonjour'), f('/grand', 'x'.repeat(100000))]));
    const sortie = execFileSync('python3', ['-c', `
import zipfile, sys
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None, 'CRC faux'
print(sorted(z.namelist()))
print(z.read('a/é.txt').decode())
`, chemin]).toString();
    assert.match(sortie, /a\/é\.txt/);
    assert.match(sortie, /bonjour/);
  } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
});

test('compatibilité : on sait lire une archive faite par Python (stockée et compressée)', { skip: !python }, async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
  try {
    const chemin = path.join(dossier, 'python.zip');
    execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('lisez-moi.txt', 'salut', compress_type=zipfile.ZIP_STORED)
    z.writestr('src/', '')
    z.writestr('src/main.js', 'console.log(1);' * 500, compress_type=zipfile.ZIP_DEFLATED)
    z.writestr('__MACOSX/._lisez-moi.txt', 'ignoré')
    z.writestr('.DS_Store', 'ignoré')
`, chemin]);
    const relu = await lireZip(new Uint8Array(fs.readFileSync(chemin)));
    assert.deepEqual(relu.map((e) => e.chemin).sort(), ['/lisez-moi.txt', '/src', '/src/main.js']);
    assert.equal(new TextDecoder().decode(relu.find((e) => e.chemin === '/lisez-moi.txt').contenu), 'salut');
    assert.equal(relu.find((e) => e.chemin === '/src/main.js').contenu.length, 'console.log(1);'.length * 500);
  } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
});

/** Fabrique une archive à la main, avec le nom exact donné (pour les attaques). */
async function archiveAvecNom(nom, texte = 'x') {
  const zip = await creerZip([f('/ok', texte)], { compression: false });
  const octets = new Uint8Array(zip);
  const vue = new DataView(octets.buffer);
  const nomOctets = enc(nom);
  // Remplace « ok » (2 lettres) dans l'en-tête local et central : on reconstruit proprement.
  const local = zip.subarray(0, 30);
  const contenu = enc(texte);
  const nouveauLocal = new Uint8Array(30 + nomOctets.length + contenu.length);
  nouveauLocal.set(local); new DataView(nouveauLocal.buffer).setUint16(26, nomOctets.length, true);
  nouveauLocal.set(nomOctets, 30); nouveauLocal.set(contenu, 30 + nomOctets.length);
  const central = new Uint8Array(46 + nomOctets.length);
  central.set(zip.subarray(30 + 2 + contenu.length, 30 + 2 + contenu.length + 46));
  new DataView(central.buffer).setUint16(28, nomOctets.length, true);
  central.set(nomOctets, 46);
  const fin = new Uint8Array(22);
  fin.set(zip.subarray(zip.length - 22));
  const fv = new DataView(fin.buffer);
  fv.setUint32(12, central.length, true);
  fv.setUint32(16, nouveauLocal.length, true);
  const sortie = new Uint8Array(nouveauLocal.length + central.length + 22);
  sortie.set(nouveauLocal); sortie.set(central, nouveauLocal.length); sortie.set(fin, nouveauLocal.length + central.length);
  void vue;
  return sortie;
}

test('sécurité : chemins dangereux refusés (« .. », absolus, lecteurs Windows)', async () => {
  assert.equal((await lireZip(await archiveAvecNom('bon/nom.txt'))).length, 1, 'la fabrique d’archives marche');
  for (const nom of ['../evil.txt', 'a/../../evil.txt', '..\\evil.txt', 'a\\..\\..\\evil', 'C:\\Windows\\evil', 'c:/evil']) {
    const e = await erreur(lireZip(await archiveAvecNom(nom)));
    assert.ok(e instanceof ErreurDisque && e.code === 'zip', `${nom} devrait être refusé (obtenu : ${e?.message})`);
  }
  // Un « / » initial est simplement ignoré (le fichier reste dans le dossier d'import).
  const [e] = await lireZip(await archiveAvecNom('/abs/ok.txt'));
  assert.equal(e.chemin, '/abs/ok.txt');
});

test('sécurité : archive abîmée, tronquée ou qui n’en est pas une', async () => {
  const bon = await creerZip([f('/a', 'bonjour'.repeat(100))]);
  for (const mauvais of [new Uint8Array(0), enc('pas un zip du tout, juste du texte assez long....'), bon.subarray(0, 30), bon.subarray(0, bon.length - 5)]) {
    const e = await erreur(lireZip(mauvais));
    assert.ok(e instanceof ErreurDisque, `devrait échouer proprement (taille ${mauvais.length})`);
  }
  const abime = bon.slice();
  abime[40] ^= 0xff; // un octet des données change
  const e = await erreur(lireZip(abime));
  assert.ok(e instanceof ErreurDisque && e.code === 'zip', 'CRC ou compression faux détectés');
});

test('sécurité : tailles mensongères (bombe de décompression) refusées', async () => {
  const bon = await creerZip([f('/bombe', '0'.repeat(1_000_000))]);
  const vue = new DataView(bon.buffer, bon.byteOffset);
  // Dans l'annuaire central, on annonce une taille de 10 octets alors que le contenu en fait 1 Mo.
  let central = -1;
  for (let i = 0; i < bon.length - 4; i++) if (vue.getUint32(i, true) === 0x02014b50) { central = i; break; }
  const menti = bon.slice();
  new DataView(menti.buffer).setUint32(central + 24, 10, true);
  const e = await erreur(lireZip(menti));
  assert.ok(e instanceof ErreurDisque && e.code === 'zip', `obtenu : ${e?.message}`);
});

test('limites : trop de fichiers, fichier ou total trop gros', async () => {
  const peu = { ...LIMITES, nombre: 2 };
  const trois = await creerZip([f('/1', 'a'), f('/2', 'a'), f('/3', 'a')]);
  assert.equal((await erreur(lireZip(trois, peu)))?.code, 'taille');
  const grosFichier = await creerZip([f('/g', 'x'.repeat(100))]);
  assert.equal((await erreur(lireZip(grosFichier, { ...LIMITES, octetsFichier: 50 })))?.code, 'taille');
  const deux = await creerZip([f('/1', 'x'.repeat(60)), f('/2', 'x'.repeat(60))]);
  assert.equal((await erreur(lireZip(deux, { ...LIMITES, octetsTotal: 100 })))?.code, 'taille');
});

test('une archive chiffrée ou de méthode inconnue est refusée clairement', async () => {
  const bon = await creerZip([f('/a', 'x')], { compression: false });
  const chiffre = bon.slice();
  let central = -1;
  const vue = new DataView(chiffre.buffer);
  for (let i = 0; i < chiffre.length - 4; i++) if (vue.getUint32(i, true) === 0x02014b50) { central = i; break; }
  vue.setUint16(central + 8, 1, true);
  assert.match((await erreur(lireZip(chiffre))).message, /chiffrée/);
  const inconnu = bon.slice();
  new DataView(inconnu.buffer).setUint16(central + 10, 12, true);
  assert.match((await erreur(lireZip(inconnu))).message, /méthode/);
});

test('deux entrées de même nom : refusé', async () => {
  const e = await erreur(lireZip(await creerZip([f('/a', '1'), f('/a', '2')])));
  assert.ok(e instanceof ErreurDisque && e.code === 'zip');
});
