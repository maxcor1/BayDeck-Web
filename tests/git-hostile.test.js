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
  'lien symbolique vers /etc/passwd': (d) => arbre(d, [['120000', 'passwd', blob(d, '/etc/passwd')], ['100644', 'ok.txt', blob(d, 'ok')]]),
  'nom avec inversion du sens d’écriture': (d) => arbre(d, [['100644', '\u202eexe.txt', blob(d, 'x')]]),
};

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
    for (const [i, nom] of noms.entries()) {
      const muet = console.error; console.error = () => {}; // la bibliothèque écrit les tâches refusées sur la console
      try { await assert.rejects(g.cloner(`http://127.0.0.1:${serveur.port}/d${i}.git`, '/clone'), undefined, `${nom} : le clone doit être refusé`); } finally { console.error = muet; }
      assert.deepEqual(d.tout('/').map((n) => n.chemin).sort(), avant, `${nom} : rien ne doit rester sur le disque`);
      assert.equal(new TextDecoder().decode(d.lire('/autre/secret.txt')), 'SECRET');
    }
  } finally { await serveur?.arreter(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
