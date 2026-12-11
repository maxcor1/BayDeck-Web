import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { compterZlib, verifierPaquet, extrairePaquet, ErreurPaquet } from '../js/git-paquet.js';

const MO = 1048576;
const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();

function enteteObjet(genre, taille) {
  const o = []; let c = (genre << 4) | (taille & 15); taille = Math.floor(taille / 16);
  while (taille > 0) { o.push(c | 0x80); c = taille & 0x7f; taille = Math.floor(taille / 128); }
  o.push(c); return Buffer.from(o);
}
const varintLE = (n) => { const o = []; do { let c = n & 0x7f; n = Math.floor(n / 128); if (n > 0) c |= 0x80; o.push(c); } while (n > 0); return Buffer.from(o); };
function paquet(objets) { // objets : [genre, tailleAnnoncee, donneesCompressees, (prefixe pour delta: 20 octets)]
  const t = Buffer.alloc(12); t.write('PACK'); t.writeUInt32BE(2, 4); t.writeUInt32BE(objets.length, 8);
  return Buffer.concat([t, ...objets.map(([g, taille, z, extra]) => Buffer.concat([enteteObjet(g, taille), extra ?? Buffer.alloc(0), z])), Buffer.alloc(20)]);
}
const rejete = (promesse, code) => assert.rejects(promesse, (e) => { assert.ok(e instanceof ErreurPaquet, String(e)); assert.equal(e.code, code, e.message); return true; });

test('compterZlib : donne la vraie taille décompressée, quel que soit le niveau de compression', () => {
  const texte = Buffer.from('bonjour bonjour bonjour '.repeat(1000)); const alea = crypto.randomBytes(5000);
  for (const niveau of [0, 1, 6, 9]) for (const strategie of [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FIXED, zlib.constants.Z_HUFFMAN_ONLY, zlib.constants.Z_RLE]) {
    const z = zlib.deflateSync(Buffer.concat([texte, alea]), { level: niveau, strategy: strategie });
    const r = compterZlib(Buffer.concat([Buffer.from('xx'), z, Buffer.from('suite')]), 2, { plafond: MO, prefixe: 5 });
    assert.equal(r.sortie, texte.length + alea.length, `niveau ${niveau}`);
    assert.equal(r.fin, 2 + z.length, 'la fin du flux est exacte (il y a des octets derrière)');
    assert.equal(Buffer.from(r.debut).toString(), 'bonjo');
  }
  assert.equal(compterZlib(zlib.deflateSync(Buffer.alloc(0)), 0, { plafond: 10 }).sortie, 0);
});

test('compterZlib : s’arrête dès que le plafond est dépassé, sans rien garder ; refuse les flux abîmés', () => {
  const t0 = performance.now();
  const bombe = zlib.deflateSync(Buffer.alloc(300 * MO), { level: 9 });
  assert.ok(bombe.length < 400000);
  assert.throws(() => compterZlib(bombe, 0, { plafond: 21 * MO }), (e) => e.code === 'GitTropGros');
  assert.ok(performance.now() - t0 < 3000);
  assert.throws(() => compterZlib(Buffer.from([0x78, 0x9c, 1, 2, 3]), 0, { plafond: 100 }), (e) => e.code === 'GitPaquetInvalide');
  assert.throws(() => compterZlib(Buffer.from([0x00, 0x00]), 0, { plafond: 100 }), (e) => e.code === 'GitPaquetInvalide');
  const bon = zlib.deflateSync(Buffer.from('abcdef'.repeat(100)));
  assert.throws(() => compterZlib(bon.subarray(0, bon.length - 6), 0, { plafond: 10000 }), (e) => e.code === 'GitPaquetInvalide', 'flux coupé');
});

test('verifierPaquet : un objet qui annonce trop, ou qui ment sur sa taille, ou un delta qui annonce des Go, est refusé', async () => {
  await rejete(verifierPaquet(paquet([[3, 400 * MO, zlib.deflateSync(Buffer.alloc(1000))]])), 'GitTropGros'); // annonce 400 Mo
  await rejete(verifierPaquet(paquet([[3, 10, zlib.deflateSync(Buffer.alloc(50 * MO))]])), 'GitTropGros'); // annonce 10 octets, en produit 50 Mo
  await rejete(verifierPaquet(paquet([[3, 10, zlib.deflateSync(Buffer.alloc(5))]])), 'GitPaquetInvalide'); // annonce 10, produit 5
  const delta = Buffer.concat([varintLE(10), varintLE(3 * 1024 * MO), Buffer.from([0x90, 0x0a])]); // source 10 octets, cible 3 Go
  await rejete(verifierPaquet(paquet([[7, delta.length, zlib.deflateSync(delta), Buffer.alloc(20)]])), 'GitTropGros');
  const petit = Buffer.concat([varintLE(10), varintLE(10), Buffer.from([0x90, 0x0a])]);
  assert.deepEqual(await verifierPaquet(paquet([[7, petit.length, zlib.deflateSync(petit), Buffer.alloc(20)]])), { objets: 1, total: petit.length + 10 }, 'un petit delta passe');
  await rejete(verifierPaquet(paquet([[3, 5, zlib.deflateSync(Buffer.alloc(5))]]), { nombreMax: 0 }), 'GitTropGros');
  const mille = Array.from({ length: 30 }, () => [3, 20 * MO, zlib.deflateSync(Buffer.alloc(20 * MO))]);
  await rejete(verifierPaquet(paquet(mille), { plafondTotal: 100 * MO }), 'GitTropGros'); // chaque objet passe, la somme non
  await rejete(verifierPaquet(Buffer.from('pas un paquet du tout, rien du tout, vraiment rien du tout')), 'GitPaquetInvalide');
});

test('verifierPaquet : un paquet produit par `git pack-objects` (deltas inclus) est accepté', { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-paquet-'));
  try {
    const env = { ...process.env, HOME: tmp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const git = (args, input) => execFileSync('git', args, { cwd: tmp, env, input, maxBuffer: 1 << 28 });
    git(['init', '-q', '-b', 'main']); git(['config', 'user.name', 'T']); git(['config', 'user.email', 't@x']);
    for (let i = 0; i < 6; i++) { fs.writeFileSync(path.join(tmp, 'a.txt'), 'ligne\n'.repeat(2000) + `version ${i}\n`); fs.writeFileSync(path.join(tmp, `b${i}.txt`), 'x'.repeat(5000 + i)); git(['add', '.']); git(['commit', '-q', '-m', `c${i}`]); }
    for (const options of [[], ['--delta-base-offset'], ['--no-reuse-delta', '--window=50', '--depth=50']]) {
      const octets = git(['pack-objects', '--stdout', '--revs', ...options], 'main\n');
      const r = await verifierPaquet(new Uint8Array(octets));
      assert.ok(r.objets >= 20, `${options.join(' ')} : ${r.objets} objets`);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('extrairePaquet : avec « side-band » (canal 1 = données, 2 = progression), sans « side-band », et sans paquet', () => {
  const pkt = (octets) => Buffer.concat([Buffer.from((octets.length + 4).toString(16).padStart(4, '0')), octets]);
  const p = paquet([[3, 5, zlib.deflateSync(Buffer.from('hello'))]]);
  const moitie = Math.floor(p.length / 2);
  const reponse = Buffer.concat([pkt(Buffer.from('NAK\n')), pkt(Buffer.concat([Buffer.from([2]), Buffer.from('progression')])), pkt(Buffer.concat([Buffer.from([1]), p.subarray(0, moitie)])), pkt(Buffer.concat([Buffer.from([1]), p.subarray(moitie)])), Buffer.from('0000')]);
  assert.deepEqual(Buffer.from(extrairePaquet(new Uint8Array(reponse))), p);
  assert.deepEqual(Buffer.from(extrairePaquet(new Uint8Array(Buffer.concat([pkt(Buffer.from('NAK\n')), p])))), p, 'sans side-band');
  assert.equal(extrairePaquet(new Uint8Array(Buffer.concat([pkt(Buffer.from('NAK\n')), Buffer.from('0000')]))), null);
  assert.throws(() => extrairePaquet(new Uint8Array(Buffer.from('00ffabc'))), (e) => e.code === 'GitPaquetInvalide');
});
