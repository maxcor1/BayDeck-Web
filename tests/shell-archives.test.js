import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creerShell } from '../js/shell.js';
import { Disque } from '../js/disque.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

async function monde(fichiers = {}, textes = terminalFr) {
  const d = new Disque(null, () => Date.parse('2026-11-30T12:00:00Z'));
  await d.charger();
  await d.creerDossier('/p');
  for (const [chemin, contenu] of Object.entries(fichiers)) await d.ecrire(chemin, contenu);
  const sh = creerShell({ disque: d, textes, racine: '/p', maintenant: () => new Date('2026-11-30T12:00:00Z'), couleurs: false });
  return { d, sh, lancer: (l) => sh.executer(l) };
}
const sortie = async (m, l) => (await m.lancer(l)).sortie;
const texteDe = (d, c) => new TextDecoder().decode(d.lire(c));
const arbre = { '/p/a.txt': 'alpha\n', '/p/src/b.js': 'let b = 1;\n'.repeat(50), '/p/src/z/c.md': '# titre\n', '/p/vide.txt': '' };

test('gzip : compresser, lister, tester, décompresser, garder, refuser d’écraser', async () => {
  const m = await monde({ '/p/a.txt': 'bonjour '.repeat(300) });
  const r = await m.lancer('gzip a.txt');
  assert.equal(r.code, 0);
  assert.equal(m.d.existe('/p/a.txt'), false, 'l’original est remplacé');
  assert.equal(m.d.existe('/p/a.txt.gz'), true);
  const l = await sortie(m, 'gzip -l a.txt.gz');
  assert.match(l, /compressed +uncompressed +ratio uncompressed_name\n +\d+ +2400 +[\d.]+% a\.txt\n/);
  assert.equal((await m.lancer('gzip -t a.txt.gz')).code, 0);
  assert.equal(await sortie(m, 'zcat a.txt.gz | wc -c'), '2400\n');
  assert.equal((await m.lancer('gunzip a.txt.gz')).code, 0);
  assert.equal(texteDe(m.d, '/p/a.txt'), 'bonjour '.repeat(300));
  assert.equal(m.d.existe('/p/a.txt.gz'), false);
  await m.lancer('gzip -k a.txt');
  assert.equal(m.d.existe('/p/a.txt'), true, '-k garde l’original');
  const deja = await m.lancer('gzip -k a.txt');
  assert.equal(deja.code, 2);
  assert.match(deja.erreur, /existe déjà/);
  assert.equal((await m.lancer('gzip -kf a.txt')).code, 0, '-f écrase');
  assert.equal((await m.lancer('gzip -d -k a.txt.gz')).code, 2, 'a.txt existe : refusé sans -f');
  assert.equal((await m.lancer('gzip -dkf a.txt.gz')).code, 0);
  const v = await m.lancer('gzip -vk a.txt -f');
  assert.match(v.erreur, /a\.txt:\t +\d+\.\d% -- created a\.txt\.gz/);
});

test('gzip : erreurs (pas gzip, dossier, suffixe, binaire dans un tube, entrée standard)', async () => {
  const m = await monde({ '/p/t.txt': 'texte', '/p/d/x': 'x', '/p/faux.gz': 'pas du gzip du tout' });
  assert.match((await m.lancer('gunzip faux.gz')).erreur, /pas un fichier au format gzip/);
  assert.equal((await m.lancer('gunzip faux.gz')).code, 1);
  assert.match((await m.lancer('gzip d')).erreur, /dossier -- ignoré/);
  assert.match((await m.lancer('gunzip t.txt')).erreur, /suffixe inconnu/);
  assert.match((await m.lancer('gzip nope')).erreur, /nope/);
  assert.match((await m.lancer('gzip -c t.txt')).erreur, /tube/);
  assert.match((await m.lancer('echo x | gzip')).erreur, /texte/);
  await m.lancer('gzip -r d');
  assert.equal(m.d.existe('/p/d/x.gz'), true, '-r descend dans le dossier');
  assert.match((await m.lancer('gzip -z t.txt')).erreur, /option invalide/);
});

test('tar : créer, lister, extraire (dossiers, -C, -v, --exclude, --strip-components, -O)', async () => {
  const m = await monde(arbre);
  const c = await m.lancer('tar -cvf t.tar a.txt src');
  assert.equal(c.sortie, 'a.txt\nsrc/\nsrc/b.js\nsrc/z/\nsrc/z/c.md\n');
  assert.equal(m.d.lire('/p/t.tar').length % 10240, 0);
  assert.equal(await sortie(m, 'tar -tf t.tar'), 'a.txt\nsrc/\nsrc/b.js\nsrc/z/\nsrc/z/c.md\n');
  assert.match(await sortie(m, 'tar -tvf t.tar a.txt'), /^-rw-r--r-- dev\/dev +6 2026-11-30 12:00 a\.txt\n$/);
  assert.match(await sortie(m, 'tar tvf t.tar src/z'), /^drwxr-xr-x dev\/dev +0 2026-11-30 12:00 src\/z\/\n-rw-r--r-- dev\/dev +8 .* src\/z\/c\.md\n$/);
  await m.lancer('mkdir out');
  const x = await m.lancer('tar -xvf t.tar -C out');
  assert.equal(x.code, 0);
  assert.equal(texteDe(m.d, '/p/out/src/z/c.md'), '# titre\n');
  assert.equal(texteDe(m.d, '/p/out/a.txt'), 'alpha\n');
  await m.lancer('mkdir o2');
  await m.lancer('tar xf t.tar -C o2 --strip-components=1');
  assert.equal(texteDe(m.d, '/p/o2/z/c.md'), '# titre\n');
  assert.equal(m.d.existe('/p/o2/a.txt'), false, 'un fichier à la racine disparaît avec --strip-components=1');
  assert.equal(await sortie(m, 'tar -xOf t.tar a.txt'), 'alpha\n');
  await m.lancer('tar -cf e.tar --exclude=*.md --exclude=z src');
  assert.equal(await sortie(m, 'tar -tf e.tar'), 'src/\nsrc/b.js\n');
  await m.lancer('mkdir o3');
  await m.lancer('tar -xf t.tar -C o3 src/z');
  assert.equal(m.d.existe('/p/o3/src/z/c.md'), true);
  assert.equal(m.d.existe('/p/o3/a.txt'), false, 'seul le membre demandé est extrait');
});

test('tar : -z (gzip), détection automatique, -a, .tgz', async () => {
  const m = await monde(arbre);
  assert.equal((await m.lancer('tar -czf s.tgz src a.txt')).code, 0);
  const brut = m.d.lire('/p/s.tgz');
  assert.equal(brut[0], 0x1f);
  assert.ok(brut.length < 2000, 'compressé');
  assert.equal(await sortie(m, 'tar -tzf s.tgz'), 'src/\nsrc/b.js\nsrc/z/\nsrc/z/c.md\na.txt\n');
  assert.equal(await sortie(m, 'tar -tf s.tgz | wc -l'), '5\n', 'sans -z : détecté tout seul');
  await m.lancer('tar -caf auto.tar.gz a.txt');
  assert.equal(m.d.lire('/p/auto.tar.gz')[0], 0x1f);
  await m.lancer('tar -cf plain.tgz a.txt');
  assert.equal(m.d.lire('/p/plain.tgz')[0], 0x61, '-c seul ne compresse jamais, quel que soit le nom');
  assert.match((await m.lancer('tar -xzf a.txt')).erreur, /gzip/);
  assert.match((await m.lancer('gzip s.tgz')).erreur, /déjà le suffixe/, 'un .tgz est déjà compressé');
});

test('tar : erreurs et garde-fous (noms, options, formats, archives abîmées, chemins dangereux)', async () => {
  const m = await monde(arbre);
  assert.match((await m.lancer('tar -cf t.tar')).erreur, /archive vide/);
  assert.match((await m.lancer('tar -cf t.tar nope')).erreur, /nope : impossible de lire/);
  const q = await m.lancer('tar -cf t.tar a.txt nope');
  assert.equal(q.code, 2);
  assert.match(q.erreur, /échec/);
  assert.equal(m.d.existe('/p/t.tar'), true, 'comme GNU tar : l’archive est écrite avec ce qui existe');
  assert.match((await m.lancer('tar -f t.tar')).erreur, /-c \(créer\)/);
  assert.match((await m.lancer('tar -cxf t.tar a.txt')).erreur, /exclusives/);
  assert.match((await m.lancer('tar -cjf t.tar a.txt')).erreur, /bzip2/);
  assert.match((await m.lancer('tar --xz -cf t.tar a.txt')).erreur, /xz/);
  assert.match((await m.lancer('tar -rf t.tar a.txt')).erreur, /-r n’est pas prise en charge/);
  assert.match((await m.lancer('tar -cf - a.txt')).erreur, /tube/);
  assert.match((await m.lancer('tar -xf nope.tar')).erreur, /nope\.tar/);
  assert.match((await m.lancer('tar -xf a.txt')).erreur, /ne ressemble pas à une archive tar/);
  const c = await m.lancer('tar -cf /p/abs.tar /p/a.txt');
  assert.match(c.erreur, /suppression du « \/ » initial/);
  assert.equal(await sortie(m, 'tar -tf abs.tar'), 'p/a.txt\n');
  await m.lancer('tar -cf src/in.tar a.txt');
  const auto = await m.lancer('tar -cf src/in.tar src a.txt');
  assert.match(auto.erreur, /src\/in\.tar : c’est l’archive elle-même/);
  assert.equal(await sortie(m, 'tar -tf src/in.tar | grep -c in.tar'), '0\n');
  // Archive dangereuse fabriquée à la main : « ../ » et chemin absolu
  const { creerTar } = await import('../js/archives.js');
  const T = (s) => new TextEncoder().encode(s);
  await m.d.ecrire('/p/mal.tar', creerTar([
    { chemin: '../evade.txt', type: 'fichier', contenu: T('x'), modifie: 0 },
    { chemin: '/abs/ok.txt', type: 'fichier', contenu: T('y'), modifie: 0 },
  ]));
  await m.lancer('mkdir sable');
  const e = await m.lancer('tar -xf mal.tar -C sable');
  assert.match(e.erreur, /contient « \.\. »/);
  assert.equal(e.code, 2);
  assert.equal(m.d.existe('/p/evade.txt'), false);
  assert.equal(m.d.existe('/p/sable/evade.txt'), false);
  assert.equal(m.d.existe('/p/sable/abs/ok.txt'), true, 'le « / » initial est retiré, le fichier reste dans le dossier cible');
  const k = await m.lancer('tar -xkf mal.tar -C sable');
  assert.match(k.erreur, /existe déjà/);
});

test('tar : écrase par défaut, -k garde ; un fichier ne remplace pas un dossier', async () => {
  const m = await monde({ '/p/a.txt': 'nouveau\n' });
  await m.lancer('tar -cf t.tar a.txt');
  await m.d.ecrire('/p/a.txt', 'ancien\n');
  await m.lancer('tar -xf t.tar');
  assert.equal(texteDe(m.d, '/p/a.txt'), 'nouveau\n');
  await m.d.ecrire('/p/a.txt', 'ancien\n');
  const k = await m.lancer('tar -xkf t.tar');
  assert.equal(k.code, 2);
  assert.equal(texteDe(m.d, '/p/a.txt'), 'ancien\n');
  await m.lancer('rm a.txt; mkdir a.txt');
  assert.match((await m.lancer('tar -xf t.tar')).erreur, /c’est un dossier/);
});

test('zip : créer, ajouter, mettre à jour, lister, -j, -x, -d, -0', async () => {
  const m = await monde(arbre);
  const c = await m.lancer('zip -r s.zip a.txt src vide.txt');
  assert.equal(c.code, 0);
  assert.match(c.sortie, /^  adding: a\.txt \((stored|deflated) \d+%\)\n  adding: src\/ \(stored 0%\)\n  adding: src\/b\.js \(deflated 9\d%\)\n/);
  assert.match(c.sortie, /  adding: vide\.txt \(stored 0%\)\n$/);
  await m.lancer('echo neuf > n.txt');
  const u = await m.lancer('zip s.zip n.txt a.txt');
  assert.match(u.sortie, /  adding: n\.txt .*\n  updating: a\.txt /);
  const l = await sortie(m, 'unzip -l s.zip');
  assert.match(l, /^Archive:  s\.zip\n  Length      Date    Time    Name\n---------  ---------- -----   ----\n/);
  assert.match(l, /\n        6  2026-11-30 12:00   a\.txt\n/);
  assert.match(l, /\n        0  2026-11-30 12:00   src\/\n/);
  assert.match(l, /---------                     -------\n +\d+                     7 files\n$/);
  assert.equal((await m.lancer('zip -q q.zip a.txt')).sortie, '', '-q : silence');
  await m.lancer('zip -rj plat.zip src');
  assert.equal(await sortie(m, 'unzip -Z1 plat.zip 2>/dev/null; unzip -l plat.zip | grep -c "src/"'), '0\n', '-j : sans les dossiers');
  await m.lancer('zip -r x.zip src -x "*.md"');
  assert.doesNotMatch(await sortie(m, 'unzip -l x.zip'), /c\.md/);
  const d = await m.lancer('zip -d s.zip n.txt');
  assert.equal(d.sortie, 'deleting: n.txt\n');
  assert.doesNotMatch(await sortie(m, 'unzip -l s.zip'), /n\.txt/);
  assert.equal((await m.lancer('zip -d s.zip rien')).code, 12);
  await m.lancer('zip -0 stock.zip a.txt');
  assert.match(await sortie(m, 'unzip -o stock.zip -d dec'), /extracting: a\.txt/);
  await m.lancer('zip auto a.txt');
  assert.equal(m.d.existe('/p/auto.zip'), true, '« .zip » ajouté tout seul');
});

test('unzip : extraire, -d, -o, -n, -p, -t, -j, motifs, -x', async () => {
  const m = await monde(arbre);
  await m.lancer('zip -qr s.zip a.txt src');
  await m.lancer('mkdir out');
  const x = await m.lancer('unzip s.zip -d out');
  assert.equal(x.code, 0);
  assert.match(x.sortie, /^Archive:  s\.zip\n( extracting|  inflating|   creating): /);
  assert.match(x.sortie, /   creating: src\/\n/);
  assert.equal(texteDe(m.d, '/p/out/src/z/c.md'), '# titre\n');
  assert.equal(texteDe(m.d, '/p/out/a.txt'), 'alpha\n');
  const encore = await m.lancer('unzip s.zip -d out');
  assert.equal(encore.code, 1);
  assert.match(encore.erreur, /a\.txt existe déjà/);
  await m.d.ecrire('/p/out/a.txt', 'modifié\n');
  await m.lancer('unzip -n s.zip -d out');
  assert.equal(texteDe(m.d, '/p/out/a.txt'), 'modifié\n', '-n garde');
  await m.lancer('unzip -oq s.zip -d out');
  assert.equal(texteDe(m.d, '/p/out/a.txt'), 'alpha\n', '-o écrase');
  assert.equal(await sortie(m, 'unzip -p s.zip a.txt'), 'alpha\n');
  assert.equal(await sortie(m, 'unzip -qp s.zip "src/*.md"'), '# titre\n');
  const t = await sortie(m, 'unzip -t s.zip');
  assert.match(t, /    testing: a\.txt   OK\n/);
  assert.match(t, /Aucune erreur détectée dans les données compressées de s\.zip\.\n$/);
  await m.lancer('mkdir plat');
  await m.lancer('unzip -qj s.zip -d plat');
  assert.equal(m.d.existe('/p/plat/c.md'), true, '-j : sans les dossiers');
  assert.equal(m.d.existe('/p/plat/src'), false);
  await m.lancer('mkdir sel');
  await m.lancer('unzip -q s.zip "src/z/*" -d sel');
  assert.equal(m.d.existe('/p/sel/src/z/c.md'), true);
  assert.equal(m.d.existe('/p/sel/a.txt'), false);
  await m.lancer('mkdir ex');
  await m.lancer('unzip -q s.zip -x "src/*" -d ex');
  assert.equal(m.d.existe('/p/ex/a.txt'), true);
  assert.equal(m.d.existe('/p/ex/src'), false);
  assert.equal(await sortie(m, 'unzip -q s -d auto; echo $?'), '0\n', 'le « .zip » manquant est deviné');
  assert.equal(texteDe(m.d, '/p/auto/a.txt'), 'alpha\n');
});

test('unzip et zip : erreurs (introuvable, pas un zip, abîmé, motif, chemin dangereux, chiffrement)', async () => {
  const m = await monde({ '/p/faux.zip': 'ceci n’est pas un zip du tout, vraiment pas', '/p/a.txt': 'a' });
  const n = await m.lancer('unzip nope.zip');
  assert.equal(n.code, 9);
  assert.match(n.erreur, /impossible de trouver ou d’ouvrir nope\.zip/);
  const f = await m.lancer('unzip faux.zip');
  assert.equal(f.code, 9);
  assert.match(f.erreur, /pas un fichier zip valide/);
  const z = await m.lancer('zip faux.zip a.txt');
  assert.equal(z.code, 3);
  await m.lancer('zip -q ok.zip a.txt');
  const motif = await m.lancer('unzip ok.zip rien');
  assert.equal(motif.code, 11);
  assert.match(motif.erreur, /aucun fichier de l’archive ne correspond à « rien »/);
  assert.match((await m.lancer('zip -e c.zip a.txt')).erreur, /chiffrement/);
  assert.equal((await m.lancer('zip c.zip')).code, 12);
  const sans = await m.lancer('zip c.zip nope');
  assert.equal(sans.code, 12);
  assert.match(sans.erreur, /« nope » : rien ne correspond/);
  assert.match((await m.lancer('unzip -z ok.zip')).erreur, /option invalide/);
  // Archive abîmée : un octet de données changé -> CRC faux
  const octets = m.d.lire('/p/ok.zip'); octets[40] ^= 0xff;
  await m.d.ecrire('/p/casse.zip', octets);
  const c = await m.lancer('unzip casse.zip');
  assert.notEqual(c.code, 0);
  assert.ok(c.erreur.length > 0);
  // Chemin dangereux : refusé en bloc
  const { creerZip } = await import('../js/zip.js');
  const bad = await creerZip([{ chemin: 'ok.txt', type: 'fichier', contenu: new Uint8Array([1]), modifie: 0 }]);
  const txt = new TextDecoder('latin1').decode(bad).replaceAll('ok.txt', '../a.x');
  await m.d.ecrire('/p/mal.zip', Uint8Array.from(txt, (ch) => ch.charCodeAt(0)));
  const mal = await m.lancer('unzip mal.zip');
  assert.notEqual(mal.code, 0);
  assert.match(mal.erreur, /dangereux/);
  assert.equal(m.d.existe('/evade.txt'), false);
});

test('archives : sortie binaire refusée, zcat et unzip -p sur du binaire, anglais', async () => {
  const m = await monde({ '/p/t.txt': 'bonjour\n' });
  await m.d.ecrire('/p/bin.dat', new Uint8Array([0, 1, 2, 255, 254, 0, 3]));
  await m.lancer('gzip -k bin.dat; zip -q b.zip bin.dat; tar -cf b.tar bin.dat');
  assert.match((await m.lancer('zcat bin.dat.gz')).erreur, /binaire/);
  assert.match((await m.lancer('unzip -p b.zip')).erreur, /binaire/);
  assert.match((await m.lancer('tar -xOf b.tar')).erreur, /binaire/);
  await m.lancer('tar -xf b.tar -C . ; unzip -oq b.zip');
  assert.deepEqual([...m.d.lire('/p/bin.dat')], [0, 1, 2, 255, 254, 0, 3], 'extraire un binaire dans un fichier marche');
  const en = await monde({ '/p/t.txt': 'x' }, terminalEn);
  assert.match((await en.lancer('gunzip t.txt')).erreur, /unknown suffix/);
  assert.match((await en.lancer('tar -f x')).erreur, /you must specify one of -c/);
  assert.match((await en.lancer('unzip nope.zip')).erreur, /cannot find or open nope\.zip/);
  assert.match((await en.lancer('zip -e a.zip t.txt')).erreur, /encryption is not supported/);
});

test('archives : on peut les enchaîner dans un script (boucle, tube, variables)', async () => {
  const m = await monde(arbre);
  const s = 'for d in src a.txt; do tar -czf "$d.tgz" "$d"; done; for f in *.tgz; do echo "$f: $(tar -tzf $f | wc -l)"; done';
  assert.equal(await sortie(m, s), 'a.txt.tgz: 1\nsrc.tgz: 4\n');
});

// --- Le vrai unzip / zip / gzip / tar du système, quand ils sont installés : les archives doivent passer dans les deux sens ---
const present = (c) => spawnSync(c, ['--help'], { encoding: 'utf8' }).error === undefined;
test('compatibilité avec les vrais outils du système (si présents)', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'archives-shell-'));
  try {
    const m = await monde(arbre);
    await m.lancer('tar -czf s.tgz src a.txt; zip -qr s.zip src a.txt; gzip -k a.txt');
    for (const f of ['s.tgz', 's.zip', 'a.txt.gz']) writeFileSync(path.join(dir, f), m.d.lire(`/p/${f}`));
    if (present('tar')) {
      mkdirSync(path.join(dir, 't'));
      const r = spawnSync('tar', ['-xzf', path.join(dir, 's.tgz'), '-C', path.join(dir, 't')], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(readFileSync(path.join(dir, 't', 'src', 'z', 'c.md'), 'utf8'), '# titre\n');
    } else t.diagnostic('tar absent');
    if (present('unzip')) {
      mkdirSync(path.join(dir, 'u'));
      const r = spawnSync('unzip', ['-q', path.join(dir, 's.zip'), '-d', path.join(dir, 'u')], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr + r.stdout);
      assert.equal(readFileSync(path.join(dir, 'u', 'a.txt'), 'utf8'), 'alpha\n');
      assert.equal(spawnSync('unzip', ['-tq', path.join(dir, 's.zip')]).status, 0);
    } else t.diagnostic('unzip absent');
    if (present('gzip')) {
      const r = spawnSync('gzip', ['-dc', path.join(dir, 'a.txt.gz')], { encoding: 'utf8' });
      assert.equal(r.stdout, 'alpha\n');
      assert.equal(spawnSync('gzip', ['-t', path.join(dir, 'a.txt.gz')]).status, 0);
    } else t.diagnostic('gzip absent');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
