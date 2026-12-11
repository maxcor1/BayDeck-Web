// Audit du 10 décembre 2026 : cloner un dépôt piégé (noms qui sortent du dossier, « .git » dans l'arbre, liens symboliques) ne doit
// RIEN écrire hors du dossier cloné, et le clone refusé ne laisse rien derrière lui. Les dépôts sont fabriqués à la main (objets Git bruts),
// servis par le vrai `git http-backend` (tests/serveur-git.mjs), sans réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { creerGit } from '../js/git.js';
import { Disque } from '../js/disque.js';
import { demarrerServeurGit } from './serveur-git.mjs';

const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
const charger = (fichier, args) => { const m = { exports: {} }; new Function(...args, fs.readFileSync(path.join(racineProjet, fichier), 'utf8'))(...(args[0] === 'self' ? [globalThis, m, m.exports] : [m.exports, m])); return m.exports; };
const GIT = charger('vendor/isomorphic-git.min.js', ['self', 'module', 'exports']);
const HTTP = charger('vendor/isomorphic-git-http-web.js', ['exports', 'module']);

function objet(depot, type, donnees) {
  const brut = Buffer.concat([Buffer.from(`${type} ${donnees.length}\0`), donnees]);
  const h = crypto.createHash('sha1').update(brut).digest('hex');
  fs.mkdirSync(path.join(depot, 'objects', h.slice(0, 2)), { recursive: true });
  fs.writeFileSync(path.join(depot, 'objects', h.slice(0, 2), h.slice(2)), zlib.deflateSync(brut));
  return h;
}
const blob = (d, t) => objet(d, 'blob', Buffer.from(t));
const arbre = (d, entrees) => objet(d, 'tree', Buffer.concat([...entrees].sort((a, b) => Buffer.compare(Buffer.from(a[1]), Buffer.from(b[1]))).map(([mode, nom, h]) => Buffer.concat([Buffer.from(`${mode} `), Buffer.from(nom), Buffer.from([0]), Buffer.from(h, 'hex')]))));
function depotPiege(dossier, nom, fabrique) {
  const d = path.join(dossier, `${nom}.git`);
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', d]);
  const t = fabrique(d);
  const c = objet(d, 'commit', Buffer.from(`tree ${t}\nauthor A <a@x> 1700000000 +0000\ncommitter A <a@x> 1700000000 +0000\n\npiege\n`));
  fs.writeFileSync(path.join(d, 'refs/heads/main'), `${c}\n`);
}

const CAS = {
  'dossier « .. »': (d) => arbre(d, [['40000', '..', arbre(d, [['100644', 'x', blob(d, 'PWNED')]])], ['100644', 'ok.txt', blob(d, 'ok')]]),
  'fichier « .. »': (d) => arbre(d, [['100644', '..', blob(d, 'PWNED')]]),
  'fichier « . »': (d) => arbre(d, [['100644', '.', blob(d, 'PWNED')]]),
  'antislash': (d) => arbre(d, [['100644', '..\\evil.txt', blob(d, 'PWNED')]]),
  'lecteur Windows': (d) => arbre(d, [['100644', 'C:\\evil.txt', blob(d, 'PWNED')]]),
  '.git dans l’arbre': (d) => arbre(d, [['40000', '.git', arbre(d, [['100644', 'config', blob(d, '[core]\n\thooksPath = /tmp/x\n')]])]]),
  '.GIT (autre casse)': (d) => arbre(d, [['40000', '.GIT', arbre(d, [['100644', 'config', blob(d, 'x')]])]]),
  'objet de 60 Mo qui se décompresse (bombe)': (d) => arbre(d, [['100644', 'gros.bin', objet(d, 'blob', Buffer.alloc(60 * 1048576))], ['100644', 'ok.txt', blob(d, 'ok')]]),
  'nom avec inversion du sens d’écriture': (d) => arbre(d, [['100644', '\u202eexe.txt', blob(d, 'x')]]),
};

const DEPOT_LIENS = (d) => arbre(d, [
  ['120000', 'dedans', blob(d, 'ok.txt')], ['120000', 'dossier-lien', blob(d, 'src')], ['40000', 'src', arbre(d, [['120000', 'remonte', blob(d, '../ok.txt')], ['100644', 'f.txt', blob(d, 'f')]])],
  ['120000', 'passwd', blob(d, '/etc/passwd')], ['120000', 'haut', blob(d, '../../..')], ['120000', 'sort', blob(d, 'src/../../x')], ['100644', 'ok.txt', blob(d, 'ok')],
]);

test('git : cloner un dépôt piégé n’écrit rien hors du dossier cloné et ne laisse rien derrière lui', { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-hostile-'));
  const depots = path.join(tmp, 'depots'); fs.mkdirSync(depots);
  let serveur;
  try {
    const noms = Object.keys(CAS);
    noms.forEach((nom, i) => depotPiege(depots, `d${i}`, CAS[nom]));
    serveur = await demarrerServeurGit({ dossierDepots: depots, env: { PATH: process.env.PATH, HOME: tmp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
    const d = new Disque(null); await d.charger();
    await d.creerDossier('/autre'); await d.ecrire('/autre/secret.txt', 'SECRET');
    const g = creerGit({ disque: d, charger: async () => ({ git: GIT, http: { request: HTTP.request } }), auteur: () => ({ name: 'T', email: 't@x' }), relais: () => `http://127.0.0.1:${serveur.port}/relais` });
    const avant = d.tout('/').map((n) => n.chemin).sort();
    const erreurs = {};
    for (const [i, nom] of noms.entries()) {
      const muet = console.error; console.error = () => {}; // la bibliothèque écrit les tâches refusées sur la console
      try { await assert.rejects(g.cloner(`http://127.0.0.1:${serveur.port}/d${i}.git`, '/clone'), (e) => { erreurs[nom] = e; return true; }, `${nom} : le clone doit être refusé`); } finally { console.error = muet; }
      assert.deepEqual(d.tout('/').map((n) => n.chemin).sort(), avant, `${nom} : rien ne doit rester sur le disque`);
      assert.equal(new TextDecoder().decode(d.lire('/autre/secret.txt')), 'SECRET');
    }
    // Des messages que l'on peut lire : jamais le texte anglais « There are multiple errors… » de la bibliothèque
    for (const [nom, e] of Object.entries(erreurs)) { assert.equal(e.name, 'ErreurGit', `${nom} : ${e.message}`); assert.doesNotMatch(String(e.message), /multiple errors/i); }
    assert.equal(erreurs['.git dans l’arbre'].code, 'cheminDangereux');
    assert.equal(erreurs['objet de 60 Mo qui se décompresse (bombe)'].code, 'tropGros');
    assert.equal(erreurs['nom avec inversion du sens d’écriture'].code, 'depotRefuse');
  } finally { await serveur?.arreter(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('git : les liens symboliques d’un dépôt restent dans le projet ; ceux qui en sortent deviennent de simples fichiers (comme core.symlinks=false)', { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-liens-'));
  const depots = path.join(tmp, 'depots'); fs.mkdirSync(depots);
  let serveur;
  try {
    depotPiege(depots, 'liens', DEPOT_LIENS);
    serveur = await demarrerServeurGit({ dossierDepots: depots, env: { PATH: process.env.PATH, HOME: tmp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
    const d = new Disque(null); await d.charger();
    await d.creerDossier('/autre'); await d.ecrire('/autre/secret.txt', 'SECRET');
    const g = creerGit({ disque: d, charger: async () => ({ git: GIT, http: { request: HTTP.request } }), auteur: () => ({ name: 'T', email: 't@x' }), relais: () => `http://127.0.0.1:${serveur.port}/relais` });
    await g.cloner(`http://127.0.0.1:${serveur.port}/liens.git`, '/clone');
    assert.equal(d.cible('/clone/dedans'), 'ok.txt', 'un lien vers un fichier du projet est un vrai lien');
    assert.equal(new TextDecoder().decode(d.lire('/clone/dedans')), 'ok');
    assert.equal(d.cible('/clone/dossier-lien'), 'src');
    assert.equal(d.cible('/clone/src/remonte'), '../ok.txt', 'remonter d’un niveau reste dans le projet');
    for (const [nom, texte] of [['passwd', '/etc/passwd'], ['haut', '../../..'], ['sort', 'src/../../x']]) {
      assert.equal(d.cible(`/clone/${nom}`), null, `${nom} : pas un lien`);
      assert.equal(new TextDecoder().decode(d.lire(`/clone/${nom}`)), texte, `${nom} : le texte de la cible dans un fichier ordinaire`);
    }
    assert.equal(new TextDecoder().decode(d.lire('/autre/secret.txt')), 'SECRET');
    assert.equal((await g.statut('/clone')).propre, true, 'le dépôt cloné est propre');
    // supprimer un lien (même vers un dossier) ne touche pas à sa cible
    await d.supprimer('/clone/dossier-lien');
    assert.equal(d.existe('/clone/src/f.txt'), true);
  } finally { await serveur?.arreter(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('git : un serveur qui ne répond jamais est abandonné après le délai, et Ctrl + C (annulerReseau) interrompt aussitôt', async () => {
  const http = await import('node:http');
  const sockets = new Set();
  const suspendu = http.createServer((req) => { req.on('error', () => {}); }); // ne répond jamais
  suspendu.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok) => suspendu.listen(0, '127.0.0.1', ok));
  try {
    const port = suspendu.address().port;
    const creer = (delaiReseau) => creerGit({ disque, charger: async () => ({ git: GIT, http: { request: HTTP.request } }), auteur: () => null, relais: () => `http://127.0.0.1:${port}/relais`, delaiReseau });
    const disque = new Disque(null); await disque.charger();
    const t0 = Date.now();
    await assert.rejects(creer(400).cloner(`http://127.0.0.1:${port}/x.git`, '/c'), (e) => { assert.equal(e.code, 'delai'); assert.equal(e.details.secondes, 0); return true; });
    assert.ok(Date.now() - t0 < 5000, 'abandonné vite');
    assert.equal(disque.existe('/c'), false, 'rien ne reste');
    const g = creer(60_000);
    const attente = assert.rejects(g.cloner(`http://127.0.0.1:${port}/x.git`, '/c2'), (e) => { assert.equal(e.code, 'annule'); return true; });
    await new Promise((ok) => setTimeout(ok, 300));
    g.annulerReseau();
    await attente;
    assert.equal(disque.existe('/c2'), false);
  } finally { for (const s of sockets) s.destroy(); await new Promise((ok) => suspendu.close(ok)); }
});

test('git : un serveur qui répond sans fin est coupé (clone), avec une erreur claire et sans rien garder', async () => {
  const http = await import('node:http');
  const sockets = new Set();
  const serveur = http.createServer((req, res) => {
    res.writeHead(200, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*', 'content-type': 'application/x-git-upload-pack-advertisement' });
    const bloc = Buffer.alloc(1 << 16, 0x30); const boucle = () => { while (!res.destroyed && res.write(bloc)); if (!res.destroyed) res.once('drain', boucle); }; boucle();
  });
  serveur.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  try {
    const port = serveur.address().port;
    const disque = new Disque(null); await disque.charger();
    const g = creerGit({ disque, charger: async () => ({ git: GIT, http: { request: HTTP.request } }), auteur: () => null, relais: () => `http://127.0.0.1:${port}/relais`, plafondAutreReponse: 1048576 });
    await assert.rejects(g.cloner(`http://127.0.0.1:${port}/x.git`, '/c'), (e) => { assert.equal(e.code, 'tropGros'); return true; });
    assert.equal(disque.existe('/c'), false);
  } finally { for (const s of sockets) s.destroy(); await new Promise((ok) => serveur.close(ok)); }
});
