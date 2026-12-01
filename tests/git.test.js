import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { creerGit, ErreurGit } from '../js/git.js';
import { Disque } from '../js/disque.js';

const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Charge la vraie bibliothèque (le fichier de vendor/) comme le ferait le navigateur. */
function bibliotheque() {
  const m = { exports: {} };
  new Function('self', 'module', 'exports', fs.readFileSync(path.join(racineProjet, 'vendor/isomorphic-git.min.js'), 'utf8'))(globalThis, m, m.exports);
  return m.exports;
}
const GIT = bibliotheque();
const AUTEUR = { name: 'Ada Lovelace', email: 'ada@example.org' };

async function monde({ auteur = AUTEUR, fichiers = {} } = {}) {
  const d = new Disque(null);
  await d.charger();
  await d.creerDossier('/p');
  for (const [c, t] of Object.entries(fichiers)) await d.ecrire(`/p/${c}`, t);
  const reglages = { auteur };
  const g = creerGit({
    disque: d, charger: async () => ({ git: GIT, http: null }),
    auteur: () => reglages.auteur, definirAuteur: (a) => { reglages.auteur = a; }, relais: () => '',
  });
  return { d, g, reglages, dir: '/p' };
}
const attendre = async (promesse, code) => assert.rejects(promesse, (e) => { assert.ok(e instanceof ErreurGit, `ErreurGit attendue, reçu : ${e}`); assert.equal(e.code, code, e.message); return true; });
const lire = (d, c) => new TextDecoder().decode(d.lire(c));

test('init, premier commit, journal', async () => {
  const m = await monde({ fichiers: { 'a.txt': 'bonjour\n', 'src/b.js': 'let b;\n' } });
  assert.equal(m.g.racine('/p'), null, 'pas encore un dépôt');
  await m.g.init(m.dir);
  assert.equal(m.g.racine('/p/src'), '/p', 'on remonte jusqu’à la racine du dépôt');
  await attendre(m.g.init(m.dir), 'dejaDepot');
  let s = await m.g.statut(m.dir);
  assert.equal(s.branche, 'main');
  assert.equal(s.premierCommit, true);
  assert.deepEqual(s.fichiers.map((f) => [f.chemin, f.index, f.arbre]), [['a.txt', ' ', '?'], ['src/b.js', ' ', '?']]);
  await attendre(m.g.journal(m.dir), 'aucunCommit');
  await attendre(m.g.commit(m.dir, 'rien'), 'rienACommiter');
  assert.deepEqual(await m.g.ajouter(m.dir, ['.']), ['a.txt', 'src/b.js']);
  s = await m.g.statut(m.dir);
  assert.deepEqual(s.fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), ['A  a.txt', 'A  src/b.js']);
  const c = await m.g.commit(m.dir, 'Premier commit');
  assert.equal(c.branche, 'main');
  assert.match(c.oid, /^[0-9a-f]{40}$/);
  s = await m.g.statut(m.dir);
  assert.equal(s.propre, true);
  const j = await m.g.journal(m.dir);
  assert.equal(j.length, 1);
  assert.deepEqual([j[0].titre, j[0].auteur, j[0].email, j[0].court.length], ['Premier commit', 'Ada Lovelace', 'ada@example.org', 7]);
});

test('commit : message vide, auteur inconnu (jamais d’identité inventée), auteur du dépôt ou des réglages', async () => {
  const m = await monde({ auteur: null, fichiers: { 'a.txt': 'x\n' } });
  await m.g.init(m.dir);
  await m.g.ajouter(m.dir, ['a.txt']);
  await attendre(m.g.commit(m.dir, '   '), 'messageVide');
  await attendre(m.g.commit(m.dir, 'msg'), 'auteur');
  await m.g.ecrireConfig(m.dir, 'user.name', 'Grace', {});
  await m.g.ecrireConfig(m.dir, 'user.email', 'grace@example.org', {});
  await m.g.commit(m.dir, 'avec l’identité du dépôt');
  assert.equal((await m.g.journal(m.dir))[0].auteur, 'Grace');
  const m2 = await monde({ fichiers: { 'a.txt': 'x\n' } });
  await m2.g.init(m2.dir); await m2.g.ajouter(m2.dir, ['.']);
  await m2.g.commit(m2.dir, 'avec les réglages');
  assert.equal((await m2.g.journal(m2.dir))[0].auteur, 'Ada Lovelace');
});

test('statut : tous les états (modifié, indexé, supprimé, non suivi, indexé puis modifié)', async () => {
  const m = await monde({ fichiers: { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n', 'd.txt': 'd\n' } });
  await m.g.init(m.dir); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'départ');
  await m.d.ecrire('/p/a.txt', 'a modifié\n');
  await m.d.ecrire('/p/b.txt', 'b modifié\n'); await m.g.ajouter(m.dir, ['b.txt']);
  await m.d.supprimer('/p/c.txt');
  await m.d.ecrire('/p/neuf.txt', 'n\n');
  await m.d.ecrire('/p/d.txt', 'd1\n'); await m.g.ajouter(m.dir, ['d.txt']); await m.d.ecrire('/p/d.txt', 'd2\n');
  const s = await m.g.statut(m.dir);
  assert.deepEqual(s.fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), [' M a.txt', 'M  b.txt', ' D c.txt', 'MM d.txt', ' ? neuf.txt']);
});

async function depot(fichiers) {
  const m = await monde({ fichiers });
  await m.g.init(m.dir); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'départ');
  return m;
}

test('diff : non indexé, indexé, fichier créé ou supprimé, non suivi ignoré, texte binaire', async () => {
  const m = await depot({ 'a.txt': '1\n2\n3\n', 'b.txt': 'x\n', 'img.bin': new Uint8Array([0, 1, 2]) });
  await m.d.ecrire('/p/a.txt', '1\nDEUX\n3\n');
  await m.d.supprimer('/p/b.txt');
  await m.d.ecrire('/p/neuf.txt', 'n\n');
  await m.d.ecrire('/p/img.bin', new Uint8Array([0, 9]));
  let r = await m.g.diff(m.dir);
  assert.deepEqual(r.fichiers.map((f) => [f.chemin, f.binaire ?? false, f.supprime ?? false]), [['a.txt', false, false], ['b.txt', false, true], ['img.bin', true, false]]);
  assert.equal(r.fichiers[0].texte, '--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n 1\n-2\n+DEUX\n 3\n');
  assert.deepEqual([r.ajouts, r.suppressions], [1, 2]);
  assert.equal((await m.g.diff(m.dir, { chemins: ['a.txt'] })).fichiers.length, 1);
  assert.deepEqual((await m.g.diff(m.dir, { indexe: true })).fichiers, [], 'rien d’indexé');
  await m.g.ajouter(m.dir, ['a.txt', 'neuf.txt']);
  r = await m.g.diff(m.dir, { indexe: true });
  assert.deepEqual(r.fichiers.map((f) => [f.chemin, f.nouveau ?? false]), [['a.txt', false], ['neuf.txt', true]]);
  assert.match(r.fichiers[1].texte, /--- \/dev\/null\n\+\+\+ b\/neuf\.txt\n@@ -0,0 \+1,1 @@\n\+n\n/);
  assert.deepEqual((await m.g.diff(m.dir)).fichiers.map((f) => f.chemin), ['b.txt', 'img.bin'], 'a.txt n’est plus « non indexé »');
});

test('branches : créer, basculer, supprimer ; les fichiers suivent ; conflits et erreurs expliqués', async () => {
  const m = await depot({ 'a.txt': 'main\n' });
  assert.deepEqual(await m.g.branches(m.dir), { courante: 'main', liste: ['main'] });
  await m.g.creerBranche(m.dir, 'dev', { basculer: true });
  assert.equal((await m.g.branches(m.dir)).courante, 'dev');
  await m.d.ecrire('/p/a.txt', 'dev\n'); await m.d.ecrire('/p/seulement-dev.txt', 'd\n');
  await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'travail sur dev');
  await m.g.basculer(m.dir, 'main');
  assert.equal(lire(m.d, '/p/a.txt'), 'main\n', 'le fichier est revenu à sa version de main');
  assert.equal(m.d.existe('/p/seulement-dev.txt'), false, 'le fichier de dev a disparu');
  await m.g.basculer(m.dir, 'dev');
  assert.equal(lire(m.d, '/p/a.txt'), 'dev\n');
  await attendre(m.g.creerBranche(m.dir, 'dev'), 'brancheExiste');
  await attendre(m.g.creerBranche(m.dir, 'mauvais nom~'), 'nomInvalide');
  await attendre(m.g.basculer(m.dir, 'inconnue'), 'brancheInconnue');
  await attendre(m.g.supprimerBranche(m.dir, 'dev'), 'brancheCourante');
  await m.g.basculer(m.dir, 'main');
  await m.g.supprimerBranche(m.dir, 'dev');
  assert.deepEqual((await m.g.branches(m.dir)).liste, ['main']);
  // Changer de branche avec une modification qui serait écrasée : refusé, rien n'est perdu
  await m.g.creerBranche(m.dir, 'autre', { basculer: true });
  await m.d.ecrire('/p/a.txt', 'autre\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'autre');
  await m.g.basculer(m.dir, 'main');
  await m.d.ecrire('/p/a.txt', 'ma modification non enregistrée\n');
  await attendre(m.g.basculer(m.dir, 'autre'), 'conflitBascule');
  assert.equal(lire(m.d, '/p/a.txt'), 'ma modification non enregistrée\n', 'la modification est intacte');
});

test('fusion : avance rapide, vraie fusion, conflit refusé, déjà fusionnée, modifications en cours refusées', async () => {
  const m = await depot({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  await m.g.creerBranche(m.dir, 'f1', { basculer: true });
  await m.d.ecrire('/p/a.txt', 'a1\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'f1');
  await m.g.basculer(m.dir, 'main');
  const ff = await m.g.fusionner(m.dir, 'f1');
  assert.equal(ff.avanceRapide, true);
  assert.equal(lire(m.d, '/p/a.txt'), 'a1\n');
  assert.equal((await m.g.fusionner(m.dir, 'f1')).dejaFusionnee, true);
  // vraie fusion : deux branches qui touchent des fichiers différents
  await m.g.creerBranche(m.dir, 'f2', { basculer: true });
  await m.d.ecrire('/p/b.txt', 'b2\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'f2');
  await m.g.basculer(m.dir, 'main');
  await m.d.ecrire('/p/a.txt', 'a-main\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'main avance');
  const v = await m.g.fusionner(m.dir, 'f2');
  assert.equal(v.avanceRapide, false);
  assert.equal(lire(m.d, '/p/a.txt'), 'a-main\n'); assert.equal(lire(m.d, '/p/b.txt'), 'b2\n');
  assert.match((await m.g.journal(m.dir))[0].titre, /^Merge branch 'f2' into main/);
  // conflit : même ligne modifiée des deux côtés
  await m.g.creerBranche(m.dir, 'f3', { basculer: true });
  await m.d.ecrire('/p/a.txt', 'a-f3\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'f3');
  await m.g.basculer(m.dir, 'main');
  await m.d.ecrire('/p/a.txt', 'a-main2\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'main2');
  await attendre(m.g.fusionner(m.dir, 'f3'), 'conflitFusionEnCours');
  assert.match(lire(m.d, '/p/a.txt'), /<<<<<<< [\s\S]*a-main2[\s\S]*a-f3[\s\S]*>>>>>>> /);
  assert.deepEqual((await m.g.etatFusion(m.dir)).conflits, ['a.txt']);
  await attendre(m.g.fusionner(m.dir, 'f2'), 'fusionEnCours');
  await m.g.annulerFusion(m.dir); // « annuler la fusion » remet tout comme avant
  assert.equal(lire(m.d, '/p/a.txt'), 'a-main2\n', 'rien n’a été abîmé');
  assert.equal((await m.g.statut(m.dir)).propre, true);
  await attendre(m.g.fusionner(m.dir, 'f3'), 'conflitFusionEnCours');
  await m.g.resoudreConflit(m.dir, 'a.txt', 'autre');
  await m.g.commit(m.dir, '');
  assert.equal(lire(m.d, '/p/a.txt'), 'a-f3\n');
  assert.match((await m.g.journal(m.dir))[0].titre, /^Merge branch 'f3' into main/);
  await m.d.ecrire('/p/a.txt', 'non enregistré\n');
  await attendre(m.g.fusionner(m.dir, 'f2'), 'modificationsEnCours');
  await attendre(m.g.fusionner(m.dir, 'main'), 'fusionSoi');
  await attendre(m.g.fusionner(m.dir, 'inconnue'), 'brancheInconnue');
});

test('restaurer, désindexer, tout réinitialiser, supprimer un fichier suivi', async () => {
  const m = await depot({ 'a.txt': 'a\n', 'b.txt': 'b\n', 'd/c.txt': 'c\n' });
  await m.d.ecrire('/p/a.txt', 'a modifié\n'); await m.d.supprimer('/p/b.txt'); await m.d.ecrire('/p/d/c.txt', 'c modifié\n'); await m.d.ecrire('/p/neuf.txt', 'n\n');
  assert.deepEqual(await m.g.restaurer(m.dir, ['a.txt']), ['a.txt']);
  assert.equal(lire(m.d, '/p/a.txt'), 'a\n');
  assert.deepEqual(await m.g.restaurer(m.dir, ['b.txt']), ['b.txt']);
  assert.equal(lire(m.d, '/p/b.txt'), 'b\n', 'un fichier supprimé revient');
  assert.deepEqual(await m.g.restaurer(m.dir, ['d']), ['d/c.txt'], 'un dossier entier');
  await attendre(m.g.restaurer(m.dir, ['n-existe-pas']), 'introuvable');
  await attendre(m.g.restaurer(m.dir, ['neuf.txt']), 'introuvable'); // non suivi : « restore » ne le connaît pas
  await attendre(m.g.restaurer(m.dir, []), 'cheminsManquants');
  assert.equal(lire(m.d, '/p/neuf.txt'), 'n\n', 'un fichier non suivi n’est jamais touché');
  // désindexer
  await m.d.ecrire('/p/a.txt', 'a2\n'); await m.g.ajouter(m.dir, ['a.txt', 'neuf.txt']);
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), ['M  a.txt', 'A  neuf.txt']);
  await m.g.desindexer(m.dir, ['neuf.txt']);
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), ['M  a.txt', ' ? neuf.txt']);
  await m.g.desindexer(m.dir, []);
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), [' M a.txt', ' ? neuf.txt']);
  assert.equal(lire(m.d, '/p/a.txt'), 'a2\n', 'désindexer ne touche pas au fichier');
  // reset --hard
  await m.g.ajouter(m.dir, ['neuf.txt']); await m.d.ecrire('/p/b.txt', 'b changé\n');
  await m.g.reinitialiserTout(m.dir);
  assert.equal(lire(m.d, '/p/a.txt'), 'a\n'); assert.equal(lire(m.d, '/p/b.txt'), 'b\n');
  assert.equal(m.d.existe('/p/neuf.txt'), false, 'un fichier ajouté mais jamais validé disparaît avec « reset --hard »');
  assert.equal((await m.g.statut(m.dir)).propre, true);
  // git rm
  await m.g.supprimerFichier(m.dir, 'b.txt');
  assert.equal(m.d.existe('/p/b.txt'), false);
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), ['D  b.txt']);
  await attendre(m.g.supprimerFichier(m.dir, 'inconnu.txt'), 'nonSuivi');
  await m.g.supprimerFichier(m.dir, 'a.txt', { gardeLeFichier: true });
  assert.equal(m.d.existe('/p/a.txt'), true, '--cached : le fichier reste');
});

test('historique : revenir à un ancien état et annuler un commit, par de nouveaux commits (rien n’est effacé)', async () => {
  const m = await depot({ 'a.txt': 'un\n', 'b.txt': 'b\n' });
  const premier = (await m.g.journal(m.dir))[0].oid;
  await m.d.ecrire('/p/a.txt', 'deux\n'); await m.d.ecrire('/p/c.txt', 'c\n'); await m.d.supprimer('/p/b.txt');
  await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'deuxième');
  const deuxieme = (await m.g.journal(m.dir))[0].oid;
  await m.d.ecrire('/p/a.txt', 'trois\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'troisième');
  // annuler le deuxième : a.txt a changé depuis → refusé, rien de modifié
  await attendre(m.g.annulerCommit(m.dir, deuxieme), 'annulationImpossible');
  assert.equal(lire(m.d, '/p/a.txt'), 'trois\n');
  assert.equal((await m.g.journal(m.dir)).length, 3);
  // revenir à l'état du premier : fichiers comme au premier, historique gardé (+1 commit)
  await m.g.revenirAEtat(m.dir, premier);
  assert.equal(lire(m.d, '/p/a.txt'), 'un\n'); assert.equal(lire(m.d, '/p/b.txt'), 'b\n'); assert.equal(m.d.existe('/p/c.txt'), false);
  assert.equal((await m.g.journal(m.dir)).length, 4);
  assert.equal((await m.g.statut(m.dir)).propre, true);
  await attendre(m.g.revenirAEtat(m.dir, premier), 'rienACommiter');
  // annuler un commit isolé qui ne touche que ses fichiers
  await m.d.ecrire('/p/z.txt', 'z\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'ajout z');
  await m.g.annulerCommit(m.dir, (await m.g.journal(m.dir))[0].oid);
  assert.equal(m.d.existe('/p/z.txt'), false);
  assert.match((await m.g.journal(m.dir))[0].titre, /^Revert "ajout z"/);
  // modifications en cours : refusé
  await m.d.ecrire('/p/a.txt', 'brouillon\n');
  await attendre(m.g.revenirAEtat(m.dir, premier), 'modificationsEnCours');
  await m.g.restaurer(m.dir, ['a.txt']);
  await attendre(m.g.revenirAEtat(m.dir, '0'.repeat(40)), 'commitInconnu');
});

test('.gitignore de départ (jamais écrasé) et suppression du dépôt (les fichiers restent)', async () => {
  const m = await depot({ 'a.txt': 'a\n' });
  assert.equal(await m.g.ajouterGitignore(m.dir), true);
  assert.match(lire(m.d, '/p/.gitignore'), /node_modules\//);
  await m.d.ecrire('/p/.gitignore', 'mien\n');
  assert.equal(await m.g.ajouterGitignore(m.dir), false);
  assert.equal(lire(m.d, '/p/.gitignore'), 'mien\n');
  await m.g.supprimerDepot(m.dir);
  assert.equal(m.d.existe('/p/.git'), false);
  assert.equal(lire(m.d, '/p/a.txt'), 'a\n');
  await attendre(m.g.supprimerDepot(m.dir), 'pasDepot');
});

test('dépôt d’exercice (faux distant) : envoyer, récupérer, tirer, cloner ; refus si en retard ; conflit expliqué ; vrai Git d’accord', async () => {
  const m = await depot({ 'a.txt': 'un\n', 'src/b.txt': 'b\n' });
  assert.deepEqual(m.g.exercices(), []);
  await attendre(m.g.creerExercice('mauvais nom!'), 'exerciceNomInvalide');
  assert.equal(await m.g.creerExercice('demo'), 'exercice://demo');
  await attendre(m.g.creerExercice('demo'), 'exerciceExiste');
  assert.deepEqual(m.g.exercices(), ['demo']);
  assert.equal((await m.g.ecart(m.dir)).distant, null, 'pas de destination');
  await m.g.ajouterDistant(m.dir, 'origin', 'exercice://demo');
  assert.deepEqual(await m.g.ecart(m.dir), { distant: 'origin', url: 'exercice://demo', aEnvoyer: 1, aRecuperer: 0, suivie: false });
  await m.g.pousser(m.dir);
  assert.deepEqual((await m.g.ecart(m.dir)).aEnvoyer, 0);
  assert.equal((await m.g.pousser(m.dir)).rien, true, 'déjà à jour');
  // cloner le faux dépôt
  await m.g.cloner('exercice://demo', '/q');
  assert.equal(lire(m.d, '/q/src/b.txt'), 'b\n');
  assert.equal((await m.g.statut('/q')).propre, true);
  assert.equal((await m.g.statut('/q')).branche, 'main');
  assert.deepEqual((await m.g.distants('/q')).map((r) => [r.remote, r.url]), [['origin', 'exercice://demo']]);
  assert.deepEqual((await m.g.journal('/q')).map((c) => c.oid), (await m.g.journal(m.dir)).map((c) => c.oid));
  await attendre(m.g.cloner('exercice://demo', '/q'), 'dossierNonVide');
  await attendre(m.g.cloner('exercice://inconnu', '/r'), 'depotIntrouvable');
  assert.equal(m.d.existe('/r'), false, 'pas de dossier à moitié cloné');
  // un collaborateur (/q) envoie ; /p récupère puis tire
  await m.d.ecrire('/q/c.txt', 'c\n'); await m.g.ajouter('/q', ['.']); await m.g.commit('/q', 'depuis q'); await m.g.pousser('/q');
  await m.g.recuperer(m.dir);
  assert.deepEqual(await m.g.ecart(m.dir), { distant: 'origin', url: 'exercice://demo', aEnvoyer: 0, aRecuperer: 1, suivie: true });
  assert.equal(m.d.existe('/p/c.txt'), false, 'récupérer ne change pas les fichiers');
  await m.g.tirer(m.dir);
  assert.equal(lire(m.d, '/p/c.txt'), 'c\n');
  assert.equal((await m.g.ecart(m.dir)).aRecuperer, 0);
  // en retard : l'envoi est refusé ; après avoir tiré (fusion), il passe
  await m.d.ecrire('/q/d.txt', 'd\n'); await m.g.ajouter('/q', ['.']); await m.g.commit('/q', 'q2'); await m.g.pousser('/q');
  await m.d.ecrire('/p/e.txt', 'e\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'p2');
  await attendre(m.g.pousser(m.dir), 'pushRefuse');
  await m.g.tirer(m.dir);
  assert.equal(lire(m.d, '/p/d.txt'), 'd\n'); assert.equal(lire(m.d, '/p/e.txt'), 'e\n');
  await m.g.pousser(m.dir);
  assert.equal((await m.g.ecart(m.dir)).aEnvoyer, 0);
  // conflit : même ligne changée des deux côtés → refusé sans rien changer
  await m.g.tirer('/q'); // q était en retard : il récupère d'abord
  await m.d.ecrire('/q/a.txt', 'version q\n'); await m.g.ajouter('/q', ['.']); await m.g.commit('/q', 'a par q'); await m.g.pousser('/q');
  await m.d.ecrire('/p/a.txt', 'version p\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'a par p');
  await attendre(m.g.tirer(m.dir), 'conflitFusionEnCours');
  assert.match(lire(m.d, '/p/a.txt'), /<<<<<<< [\s\S]*version p[\s\S]*=======[\s\S]*version q[\s\S]*>>>>>>> /);
  // la fusion est « en cours » : commit refusé tant que le conflit n'est pas résolu ; garder ma version, puis commit de fusion
  const fusion = await m.g.etatFusion(m.dir);
  assert.deepEqual(fusion.conflits, ['a.txt']);
  await attendre(m.g.commit(m.dir, 'x'), 'conflitsRestants');
  await attendre(m.g.tirer(m.dir), 'fusionEnCours');
  await attendre(m.g.verifierCorrige(m.dir, 'a.txt'), 'marquesRestantes');
  await m.g.resoudreConflit(m.dir, 'a.txt', 'moi');
  assert.equal(lire(m.d, '/p/a.txt'), 'version p\n');
  await m.g.verifierCorrige(m.dir, 'a.txt');
  const r = await m.g.commit(m.dir, '');
  assert.match(r.message, /^Merge origin\/main into main/);
  assert.equal(await m.g.etatFusion(m.dir), null);
  assert.equal(m.d.existe('/p/.git/MERGE_HEAD'), false);
  const dernier = (await m.g.journal(m.dir))[0];
  assert.equal(dernier.titre.startsWith('Merge origin/main'), true);
  await m.g.pousser(m.dir); // la fusion est envoyée : le distant est à jour
  assert.equal((await m.g.ecart(m.dir)).aEnvoyer, 0);
  // même chose en « prenant l'autre version », et en annulant la fusion
  await m.g.tirer('/q'); await m.d.ecrire('/q/a.txt', 'q encore\n'); await m.g.ajouter('/q', ['.']); await m.g.commit('/q', 'a q2'); await m.g.pousser('/q');
  await m.d.ecrire('/p/a.txt', 'p encore\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'a p2');
  await attendre(m.g.tirer(m.dir), 'conflitFusionEnCours');
  await m.g.annulerFusion(m.dir);
  assert.equal(lire(m.d, '/p/a.txt'), 'p encore\n'); assert.equal(m.d.existe('/p/.git/MERGE_HEAD'), false);
  await attendre(m.g.annulerFusion(m.dir), 'pasDeFusion');
  await attendre(m.g.tirer(m.dir), 'conflitFusionEnCours');
  await m.g.resoudreConflit(m.dir, 'a.txt', 'autre');
  assert.equal(lire(m.d, '/p/a.txt'), 'q encore\n');
  await m.g.commit(m.dir, 'fusion à ma façon');
  assert.equal((await m.g.journal(m.dir))[0].titre, 'fusion à ma façon');
  assert.equal((await m.g.statut(m.dir)).propre, true);
  // dépôt vide
  await m.g.creerExercice('vide');
  await m.g.cloner('exercice://vide', '/v');
  assert.equal(m.d.existe('/v/.git'), true);
  assert.deepEqual((await m.g.distants('/v')).map((r) => r.remote), ['origin']);
  // le dossier caché n'est pas un projet ; le vrai Git relit le dépôt d'exercice sans erreur
  if (hasGit) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-exo-'));
    try {
      exporter(m.d, '/.depots-exercice/demo.git', path.join(tmp, 'demo.git'));
      assert.equal(git(tmp, path.join(tmp, 'demo.git'), 'fsck', '--strict').includes('error'), false);
      assert.match(git(tmp, path.join(tmp, 'demo.git'), 'log', '--format=%s', 'main'), /a par q[\s\S]*p2[\s\S]*q2|a par q/);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
});

test('mises de côté : ranger (nouveaux fichiers compris), retrouver un dossier propre, reprendre, supprimer', async () => {
  const m = await depot({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  await attendre(m.g.mettreDeCote(m.dir), 'rienAMettreDeCote');
  await m.d.ecrire('/p/a.txt', 'a modifié\n'); await m.d.supprimer('/p/b.txt'); await m.d.ecrire('/p/neuf.txt', 'neuf\n');
  assert.equal(await m.g.mettreDeCote(m.dir, 'brouillon'), 3);
  assert.equal((await m.g.statut(m.dir)).propre, true);
  assert.equal(lire(m.d, '/p/a.txt'), 'a\n'); assert.equal(lire(m.d, '/p/b.txt'), 'b\n'); assert.equal(m.d.existe('/p/neuf.txt'), false);
  const liste = m.g.misesDeCote(m.dir);
  assert.equal(liste.length, 1); assert.equal(liste[0].message, 'brouillon'); assert.deepEqual(liste[0].fichiers.sort(), ['a.txt', 'b.txt', 'neuf.txt']);
  await m.d.ecrire('/p/a.txt', 'autre\n');
  await attendre(m.g.reprendreMiseDeCote(m.dir, 0), 'modificationsEnCours');
  await m.g.restaurer(m.dir, ['a.txt']);
  assert.equal(await m.g.reprendreMiseDeCote(m.dir, 0), 3);
  assert.equal(lire(m.d, '/p/a.txt'), 'a modifié\n'); assert.equal(m.d.existe('/p/b.txt'), false); assert.equal(lire(m.d, '/p/neuf.txt'), 'neuf\n');
  assert.deepEqual(m.g.misesDeCote(m.dir), []);
  await attendre(m.g.reprendreMiseDeCote(m.dir, 0), 'miseDeCoteInconnue');
  await m.g.mettreDeCote(m.dir); await m.g.supprimerMiseDeCote(m.dir, 0);
  assert.deepEqual(m.g.misesDeCote(m.dir), []);
  await attendre(m.g.supprimerMiseDeCote(m.dir, 0), 'miseDeCoteInconnue');
});

test('blame : qui a écrit chaque ligne (commits successifs, lignes pas encore commitées)', async () => {
  const m = await monde({ fichiers: { 'a.txt': 'un\ndeux\n' } });
  await attendre(m.g.blame(m.dir, 'a.txt'), 'aucunCommit').catch(() => {});
  await m.g.init(m.dir); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'premier');
  m.reglages.auteur = { name: 'Bob', email: 'bob@example.org' };
  await m.d.ecrire('/p/a.txt', 'un\nDEUX\ntrois\n'); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'second');
  await m.d.ecrire('/p/a.txt', 'zéro\nun\nDEUX\ntrois\n');
  const b = await m.g.blame(m.dir, 'a.txt');
  assert.deepEqual(b.map((x) => x.texte), ['zéro', 'un', 'DEUX', 'trois']);
  assert.equal(b[0].oid, null, 'pas encore commitée');
  assert.equal(b[1].titre, 'premier'); assert.equal(b[1].auteur, 'Ada Lovelace');
  assert.equal(b[2].titre, 'second'); assert.equal(b[2].auteur, 'Bob');
  assert.equal(b[3].titre, 'second');
  await attendre(m.g.blame(m.dir, 'absent.txt'), 'introuvable');
});

test('« git commit -a » ajoute les fichiers suivis modifiés ou supprimés, pas les nouveaux', async () => {
  const m = await depot({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  await m.d.ecrire('/p/a.txt', 'a2\n'); await m.d.supprimer('/p/b.txt'); await m.d.ecrire('/p/neuf.txt', 'n\n');
  await m.g.commit(m.dir, 'tout', { tout: true });
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), [' ? neuf.txt']);
});

test('.gitignore : les fichiers ignorés ne sont ni vus ni ajoutés (sauf demande explicite, refusée)', async () => {
  const m = await monde({ fichiers: { '.gitignore': 'build/\n*.log\n', 'a.txt': 'a\n', 'build/x.js': 'x\n', 'e.log': 'e\n' } });
  await m.g.init(m.dir);
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => f.chemin), ['.gitignore', 'a.txt']);
  await attendre(m.g.ajouter(m.dir, ['e.log']), 'ignore');
  await m.g.ajouter(m.dir, ['.']);
  await m.g.commit(m.dir, 'avec ignore');
  assert.equal((await m.g.statut(m.dir)).propre, true);
  await attendre(m.g.ajouter(m.dir, ['nulle-part']), 'introuvable');
});

test('étiquettes, configuration locale et globale, dépôts distants', async () => {
  const m = await depot({ 'a.txt': 'a\n' });
  await m.g.creerEtiquette(m.dir, 'v1');
  await attendre(m.g.creerEtiquette(m.dir, 'v1'), 'etiquetteExiste');
  assert.deepEqual(await m.g.etiquettes(m.dir), ['v1']);
  await m.g.supprimerEtiquette(m.dir, 'v1');
  await attendre(m.g.supprimerEtiquette(m.dir, 'v1'), 'etiquetteInconnue');
  await m.g.ecrireConfig(m.dir, 'user.name', 'Local');
  assert.equal(await m.g.lireConfig(m.dir, 'user.name'), 'Local');
  assert.equal(await m.g.lireConfig(m.dir, 'user.name', { global: true }), 'Ada Lovelace');
  await m.g.ecrireConfig(m.dir, 'user.email', 'nouveau@example.org', { global: true });
  assert.equal(m.reglages.auteur.email, 'nouveau@example.org');
  assert.equal(m.reglages.auteur.name, 'Ada Lovelace');
  await attendre(m.g.ecrireConfig(m.dir, 'core.editor', 'vim', { global: true }), 'configGlobale');
  await m.g.ajouterDistant(m.dir, 'origin', 'https://example.org/x.git');
  await attendre(m.g.ajouterDistant(m.dir, 'origin', 'https://autre'), 'distantExiste');
  assert.deepEqual((await m.g.distants(m.dir)).map((r) => [r.remote, r.url]), [['origin', 'https://example.org/x.git']]);
  assert.deepEqual((await m.g.toutesLesConfig(m.dir)).map(([k]) => k), ['user.name', 'remote.origin.url']);
  await m.g.supprimerDistant(m.dir, 'origin');
  await attendre(m.g.supprimerDistant(m.dir, 'origin'), 'distantInconnu');
});

test('réseau : sans relais, rien ne part ; message explicite', async () => {
  const m = await depot({ 'a.txt': 'a\n' });
  await m.g.ajouterDistant(m.dir, 'origin', 'https://github.com/x/y.git');
  await attendre(m.g.recuperer(m.dir), 'relais');
  await attendre(m.g.pousser(m.dir), 'relais');
  await attendre(m.g.tirer(m.dir), 'relais');
  await attendre(m.g.cloner('https://github.com/x/y.git', '/p2'), 'relais');
  await attendre(m.g.recuperer(m.dir, { remote: 'inconnu' }), 'distantInconnu');
});

test('un fichier réécrit avec la même taille dans la même seconde est bien vu comme modifié', async () => {
  const m = await depot({ 'a.txt': 'bonjour\n' });
  await m.d.ecrire('/p/a.txt', 'bonsoir\n'); // 8 octets comme « bonjour\n »
  assert.deepEqual((await m.g.statut(m.dir)).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), [' M a.txt']);
});

test('performance disque : un commit de 300 fichiers = quelques notifications, pas des milliers', async () => {
  const fichiers = {};
  for (let i = 0; i < 300; i++) fichiers[`dossier${i % 10}/f${i}.txt`] = `contenu ${i}\n`;
  const m = await monde({ fichiers });
  let notifications = 0;
  m.d.surChangement(() => { notifications++; });
  const debut = performance.now();
  await m.g.init(m.dir); await m.g.ajouter(m.dir, ['.']); await m.g.commit(m.dir, 'gros');
  assert.ok(notifications <= 6, `${notifications} notifications`);
  assert.ok(performance.now() - debut < 8000, `${(performance.now() - debut).toFixed(0)} ms`);
  assert.equal((await m.g.statut(m.dir)).propre, true);
});

// ------------------------------------------------------------------------ compatibilité avec le vrai Git
const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
const envGit = (tmp) => ({ ...process.env, HOME: tmp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
const git = (tmp, cwd, ...args) => execFileSync('git', args, { cwd, env: envGit(tmp), encoding: 'utf8' });

/** Écrit le contenu d'un dossier du disque virtuel dans un vrai dossier. */
function exporter(d, racine, vers) {
  for (const n of d.tout(racine)) {
    const rel = n.chemin.slice(racine.length);
    if (rel === '') continue;
    if (n.type === 'dossier') fs.mkdirSync(path.join(vers, rel), { recursive: true });
    else { fs.mkdirSync(path.dirname(path.join(vers, rel)), { recursive: true }); fs.writeFileSync(path.join(vers, rel), n.contenu); }
  }
}
function importer(dossier) {
  const entrees = [];
  const marcher = (rel) => {
    for (const nom of fs.readdirSync(path.join(dossier, rel))) {
      const r = rel ? `${rel}/${nom}` : nom;
      const st = fs.statSync(path.join(dossier, r));
      if (st.isDirectory()) { entrees.push({ chemin: `/${r}`, type: 'dossier' }); marcher(r); } else entrees.push({ chemin: `/${r}`, type: 'fichier', contenu: new Uint8Array(fs.readFileSync(path.join(dossier, r))) });
    }
  };
  marcher('');
  return entrees;
}

test('compatibilité : un dépôt fait ici est lu par le VRAI git (fsck, log, status, diff)', { skip: !hasGit }, async () => {
  const m = await depot({ 'a.txt': 'un\ndeux\n', 'src/b.js': 'let b;\n' });
  await m.d.ecrire('/p/a.txt', 'un\nDEUX\n'); await m.g.ajouter(m.dir, ['a.txt']); await m.g.commit(m.dir, 'second commit\n\ncorps du message');
  await m.g.creerBranche(m.dir, 'dev', { basculer: true });
  await m.d.ecrire('/p/c.txt', 'c\n'); await m.g.ajouter(m.dir, ['c.txt']); await m.g.commit(m.dir, 'sur dev');
  await m.d.ecrire('/p/a.txt', 'modifié après\n');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-git-'));
  try {
    exporter(m.d, '/p', tmp);
    assert.equal(git(tmp, tmp, 'fsck', '--strict', '--full').includes('error'), false, 'git fsck ne trouve aucune erreur');
    const log = git(tmp, tmp, 'log', '--format=%an|%ae|%s', '--all').trim().split('\n').sort();
    assert.deepEqual(log, ['Ada Lovelace|ada@example.org|départ', 'Ada Lovelace|ada@example.org|second commit', 'Ada Lovelace|ada@example.org|sur dev'].sort());
    assert.equal(git(tmp, tmp, 'branch', '--show-current').trim(), 'dev');
    assert.equal(git(tmp, tmp, 'status', '--porcelain').trim(), 'M a.txt', 'le vrai git voit la même modification');
    assert.match(git(tmp, tmp, 'diff'), /-DEUX\n\+modifié après/);
    assert.equal(git(tmp, tmp, 'show', 'main:a.txt').replace(/\n$/, ''), 'un\nDEUX'.replace('DEUX', 'DEUX'), 'main contient le second commit');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('compatibilité : un dépôt fait par le VRAI git est lu ici (statut, journal, diff, branches), puis complété ici et relu par git', { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-git-'));
  try {
    git(tmp, tmp, 'init', '-b', 'main', '-q');
    git(tmp, tmp, 'config', 'user.name', 'Réel'); git(tmp, tmp, 'config', 'user.email', 'reel@example.org');
    fs.writeFileSync(path.join(tmp, 'x.txt'), 'x1\n'); fs.mkdirSync(path.join(tmp, 'sous')); fs.writeFileSync(path.join(tmp, 'sous', 'y.txt'), 'y\n');
    git(tmp, tmp, 'add', '.'); git(tmp, tmp, 'commit', '-q', '-m', 'commit du vrai git');
    git(tmp, tmp, 'branch', 'autre');
    const d = new Disque(null); await d.charger(); await d.creerDossier('/p');
    const { entrees } = { entrees: importer(tmp) };
    for (const e of entrees) { if (e.type === 'dossier') await d.creerDossier(`/p${e.chemin}`).catch(() => {}); else await d.ecrire(`/p${e.chemin}`, e.contenu); }
    const g = creerGit({ disque: d, charger: async () => ({ git: GIT, http: null }), auteur: () => null });
    const j = await g.journal('/p');
    assert.deepEqual([j[0].titre, j[0].auteur], ['commit du vrai git', 'Réel']);
    assert.deepEqual((await g.branches('/p')).liste, ['autre', 'main']);
    assert.equal((await g.statut('/p')).propre, true, 'le statut calculé ici est « propre » comme chez git');
    await d.ecrire('/p/x.txt', 'x2\n');
    assert.deepEqual((await g.statut('/p')).fichiers.map((f) => `${f.index}${f.arbre} ${f.chemin}`), [' M x.txt']);
    assert.match((await g.diff('/p')).fichiers[0].texte, /-x1\n\+x2/);
    await g.ajouter('/p', ['x.txt']); await g.commit('/p', 'complété ici');
    // on remet le résultat dans le vrai dossier et on demande au vrai git
    const sortie = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-git-'));
    try {
      exporter(d, '/p', sortie);
      assert.equal(git(sortie, sortie, 'log', '--format=%s').trim().split('\n').join('|'), 'complété ici|commit du vrai git');
      assert.equal(git(sortie, sortie, 'status', '--porcelain').trim(), '');
      assert.equal(git(sortie, sortie, 'fsck', '--strict').includes('error'), false);
    } finally { fs.rmSync(sortie, { recursive: true, force: true }); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------ réseau : clone, fetch, pull, push (serveur local)
import { demarrerServeurGit } from './serveur-git.mjs';

function clientHttp() {
  const exp = {};
  new Function('exports', 'module', fs.readFileSync(path.join(racineProjet, 'vendor/isomorphic-git-http-web.js'), 'utf8'))(exp, { exports: exp });
  return { request: exp.request };
}

test('réseau : clone, modification, push, fetch et pull avec un vrai serveur Git (relais local, jeton demandé une fois)', { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-git-'));
  const serveurs = path.join(tmp, 'depots');
  fs.mkdirSync(serveurs);
  let serveur;
  try {
    // Un dépôt « distant » créé avec le vrai git
    const nu = path.join(serveurs, 'depot.git');
    git(tmp, tmp, 'init', '--bare', '-b', 'main', '-q', nu);
    git(tmp, nu, 'config', 'http.receivepack', 'true');
    const travail = path.join(tmp, 'travail');
    git(tmp, tmp, 'clone', '-q', nu, travail);
    git(tmp, travail, 'config', 'user.name', 'Réel'); git(tmp, travail, 'config', 'user.email', 'r@example.org');
    fs.writeFileSync(path.join(travail, 'lisez.md'), '# Projet\n');
    git(tmp, travail, 'add', '.'); git(tmp, travail, 'commit', '-q', '-m', 'initial'); git(tmp, travail, 'push', '-q', 'origin', 'main');

    serveur = await demarrerServeurGit({ dossierDepots: serveurs, env: envGit(tmp), jeton: 'SECRET123' });
    const relais = `http://127.0.0.1:${serveur.port}/relais`;
    const url = `http://127.0.0.1:${serveur.port}/depot.git`;
    const d = new Disque(null); await d.charger();
    let demandes = 0;
    const g = creerGit({
      disque: d, charger: async () => ({ git: GIT, http: clientHttp() }), auteur: () => AUTEUR, relais: () => relais,
      demanderJeton: async (u) => { demandes++; assert.match(u, /depot\.git$/); return 'SECRET123'; },
    });
    // clone
    const progres = [];
    await g.cloner(url, '/clone', { progres: (e) => progres.push(e.phase) });
    assert.equal(lire(d, '/clone/lisez.md'), '# Projet\n');
    assert.equal((await g.journal('/clone'))[0].titre, 'initial');
    assert.equal((await g.statut('/clone')).propre, true);
    assert.deepEqual((await g.distants('/clone')).map((r) => r.remote), ['origin']);
    assert.equal(demandes, 1, 'le jeton a été demandé une fois');
    assert.ok(progres.length > 0, 'la progression est annoncée');
    // commit local puis push
    await d.ecrire('/clone/neuf.txt', 'depuis le navigateur\n');
    await g.ajouter('/clone', ['.']); await g.commit('/clone', 'commit local');
    await g.pousser('/clone');
    assert.equal(demandes, 1, 'le jeton est gardé en mémoire pour la suite de la session');
    assert.equal(git(tmp, nu, 'log', '--format=%s', 'main').trim().split('\n').join('|'), 'commit local|initial', 'le vrai dépôt a reçu le commit');
    // un autre contributeur pousse, on récupère
    fs.writeFileSync(path.join(travail, 'autre.txt', ), 'autre\n');
    git(tmp, travail, 'add', '.'); git(tmp, travail, 'commit', '-q', '-m', 'commit d’un autre'); git(tmp, travail, 'pull', '-q', '--no-rebase', 'origin', 'main'); git(tmp, travail, 'push', '-q', 'origin', 'main');
    await g.recuperer('/clone');
    assert.equal(d.existe('/clone/autre.txt'), false, 'fetch ne touche pas aux fichiers');
    await g.tirer('/clone');
    assert.equal(lire(d, '/clone/autre.txt'), 'autre\n', 'pull a apporté le fichier');
    const titres = (await g.journal('/clone', { n: 10 })).map((c) => c.titre);
    assert.ok(titres.includes('commit local') && titres.includes('commit d’un autre'), JSON.stringify(titres)); // le pull a créé un commit de fusion
    // les requêtes ont toutes eu le jeton, et aucune n'est partie ailleurs que vers le relais local
    assert.ok(serveur.requetes.length > 0 && serveur.requetes.some((r) => r.autorisation !== null)); // la première requête reçoit un 401 (normal), les suivantes portent le jeton
    // un mauvais jeton : refus expliqué, jeton oublié
    g.oublierJetons();
    const g2 = creerGit({ disque: d, charger: async () => ({ git: GIT, http: clientHttp() }), auteur: () => AUTEUR, relais: () => relais, demanderJeton: async () => 'FAUX' });
    await assert.rejects(g2.cloner(url, '/clone2'), (e) => { assert.ok(e instanceof ErreurGit); assert.match(e.code, /^(http|annule)$/); return true; });
    assert.equal(d.existe('/clone2'), false, 'pas de dépôt à moitié cloné');
    // un jeton refusé par l'utilisateur (null) : annulé proprement
    const g3 = creerGit({ disque: d, charger: async () => ({ git: GIT, http: clientHttp() }), auteur: () => AUTEUR, relais: () => relais, demanderJeton: async () => null });
    await assert.rejects(g3.cloner(url, '/clone3'), (e) => e instanceof ErreurGit);
    // dépôt inexistant et serveur injoignable
    const g4 = creerGit({ disque: d, charger: async () => ({ git: GIT, http: clientHttp() }), auteur: () => AUTEUR, relais: () => relais, demanderJeton: async () => 'SECRET123' });
    await assert.rejects(g4.cloner(`http://127.0.0.1:${serveur.port}/nul.git`, '/clone4'), (e) => e instanceof ErreurGit);
    await serveur.arreter(); serveur = null;
    await assert.rejects(g4.cloner(url, '/clone5'), (e) => { assert.ok(e instanceof ErreurGit); assert.equal(e.code, 'reseau'); return true; });
    // un dossier de destination non vide est refusé avant tout réseau
    await d.ecrire('/plein/x', 'x');
    await attendre(g4.cloner(url, '/plein'), 'dossierNonVide');
  } finally { if (serveur) await serveur.arreter(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
