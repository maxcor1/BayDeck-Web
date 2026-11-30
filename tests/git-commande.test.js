import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerGit } from '../js/git.js';
import { creerCommandeGit } from '../js/git-commande.js';
import { creerShell } from '../js/shell.js';
import { Disque } from '../js/disque.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GIT = (() => { const m = { exports: {} }; new Function('self', 'module', 'exports', fs.readFileSync(path.join(racine, 'vendor/isomorphic-git.min.js'), 'utf8'))(globalThis, m, m.exports); return m.exports; })();

async function terminal(textes = terminalFr) {
  const d = new Disque(null); await d.charger(); await d.creerDossier('/p');
  await d.ecrire('/p/a.txt', 'un\n'); await d.ecrire('/p/src/b.js', 'let b;\n');
  const reglages = { auteur: { name: '', email: '' }, relais: '' };
  const g = creerGit({ disque: d, charger: async () => ({ git: GIT, http: null }), auteur: () => reglages.auteur, definirAuteur: (a) => { reglages.auteur = a; }, relais: () => reglages.relais, definirRelais: (r) => { reglages.relais = r; } });
  const sh = creerShell({ disque: d, textes, racine: '/p', git: creerCommandeGit({ git: g, textes }) });
  return { d, sh, reglages, run: (l) => sh.executer(l) };
}

test('git dans le terminal : init, identité, add, commit, status, log, diff, branches, fusion', async () => {
  const t = await terminal();
  assert.match((await t.run('git status')).erreur, /pas un dépôt Git/);
  assert.match((await t.run('git init')).sortie, /Dépôt Git initialisé dans \/p\/\.git/);
  assert.match((await t.run('git status')).sortie, /Sur la branche main\nAucun commit[\s\S]*Fichiers non suivis :\n {2}a\.txt\n {2}src\/b\.js/);
  assert.equal((await t.run('git status -s')).sortie, '?? a.txt\n?? src/b.js\n');
  assert.match((await t.run('git add .')).sortie, /2 fichiers ajoutés/);
  const sans = await t.run('git commit -m "premier"');
  assert.match(sans.erreur, /qui es-tu/);
  await t.run('git config --global user.name "Ada"'); await t.run('git config --global user.email ada@example.org');
  assert.equal((await t.run('git config --global user.name')).sortie, 'Ada\n');
  assert.match((await t.run('git commit -m "premier"')).sortie, /^\[main [0-9a-f]{7}\] premier\n$/);
  assert.match((await t.run('git status')).sortie, /Rien à valider/);
  await t.run('echo deux >> a.txt');
  assert.match((await t.run('git status')).sortie, /Modifications non indexées :\n {2}modifié : a\.txt/);
  assert.match((await t.run('git diff')).sortie, /diff --git a\/a\.txt b\/a\.txt\n--- a\/a\.txt\n\+\+\+ b\/a\.txt\n@@ -1,1 \+1,2 @@\n un\n\+deux\n/);
  await t.run('git add a.txt');
  assert.match((await t.run('git diff --staged')).sortie, /\+deux/);
  assert.match((await t.run('git commit -m "deux"')).sortie, /\] deux/);
  assert.equal((await t.run('git log --oneline')).sortie.trim().split('\n').length, 2);
  await t.run('cd src');
  assert.match((await t.run('git status')).sortie, /Rien à valider/, 'marche depuis un sous-dossier');
  await t.run('cd ..');
  assert.match((await t.run('git checkout -b dev')).sortie, /Basculé sur la branche « dev »/);
  await t.run('echo dev > d.txt'); await t.run('git add d.txt'); await t.run('git commit -m "sur dev"');
  assert.equal((await t.run('git branch')).sortie, '* dev\n  main\n');
  await t.run('git switch main');
  assert.equal(t.d.existe('/p/d.txt'), false);
  assert.match((await t.run('git merge dev')).sortie, /Avance rapide/);
  assert.equal(t.d.existe('/p/d.txt'), true);
  assert.match((await t.run('git tag v1 && git tag')).sortie, /v1/);
  assert.match((await t.run('git push')).erreur, /pas un dépôt|distant|relais/);
});

test('git : erreurs expliquées (codes de sortie, messages), jamais d’exception', async () => {
  const t = await terminal();
  await t.run('git init');
  assert.match((await t.run('git commit')).erreur, /message de commit manquant/);
  assert.match((await t.run('git frobnicate')).erreur, /n’est pas une commande git prise en charge/);
  assert.match((await t.run('git add nulle-part')).erreur, /aucun fichier ou dossier correspondant/);
  assert.match((await t.run('git branch x')).erreur, /aucun commit/);
  assert.match((await t.run('git remote add o https://exemple.org/x.git && git fetch o')).erreur, /serveur relais/);
  assert.equal((await t.run('git config --global devstation.relay pas-une-adresse')).code, 1);
  assert.equal((await t.run('git config --global devstation.relay https://relais.exemple.org')).code, 0);
  assert.equal(t.reglages.relais, 'https://relais.exemple.org');
  assert.equal((await t.run('git')).code, 0);
  for (const l of ['git add', 'git checkout', 'git merge', 'git rm', 'git restore', 'git clone', 'git tag -d x', 'git remote add', 'git log -n abc']) await assert.doesNotReject(() => t.run(l), l);
});

test('git : messages en anglais', async () => {
  const t = await terminal(terminalEn);
  assert.match((await t.run('git status')).erreur, /not a Git repository/);
  await t.run('git init');
  assert.match((await t.run('git commit -m x')).erreur, /nothing staged|who are you/);
});
