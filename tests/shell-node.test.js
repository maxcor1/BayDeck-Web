// La commande `node` du terminal : arguments, écritures rendues au disque, arrêt (Ctrl+C, délai, sortie trop longue), isolement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { executerNodeTest } from './aides-node.js';
import { SANDBOX_NODE, CSP_NODE } from '../js/node-isole.js';

async function monter(fichiers = {}, options = {}) {
  const d = new Disque(); await d.creerDossier('/p');
  for (const [n, c] of Object.entries(fichiers)) await d.ecrire(`/p/${n}`, c);
  const sh = creerShell({ disque: d, textes: options.textes ?? terminalFr, racine: '/p', couleurs: false, executerNode: executerNodeTest, ...options.shell });
  return { d, sh };
}
const sans = (t) => t.replace(/^BayDeck : node .*\n/m, '').replace(/^BayDeck: node .*\n/m, '');

test('node : version, -p, -e, script reçu par un tube', async () => {
  const { sh } = await monter();
  assert.equal((await sh.executer('node -v')).sortie, 'v26.13.1\n');
  assert.equal(sans((await sh.executer('node -p "[1,2].map(x => x * 2)"')).sortie), '[ 2, 4 ]\n');
  assert.equal(sans((await sh.executer('node -e "console.log(process.argv.length, typeof require)" a b')).sortie), '3 function\n');
  assert.equal(sans((await sh.executer('echo "console.log(6 * 7)" | node')).sortie), '42\n');
  assert.equal(sans((await sh.executer('echo "console.log(1)" | node -')).sortie), '1\n');
});

test('node : sans argument ni tube, ou option inconnue, ou fichier absent : message et code', async () => {
  const { sh } = await monter();
  const a = await sh.executer('node'); assert.equal(a.code, 1); assert.match(a.erreur, /mode interactif/);
  const b = await sh.executer('node --nope'); assert.equal(b.code, 9); assert.match(b.erreur, /bad option: --nope/);
  const c = await sh.executer('node absent.js'); assert.equal(c.code, 1); assert.match(c.erreur, /Cannot find module '\/p\/absent.js'/); assert.match(c.erreur, /MODULE_NOT_FOUND/);
  const e = await sh.executer('node -e'); assert.equal(e.code, 9);
});

test('node : l\'avertissement ne s\'affiche qu\'une fois par shell, en français et en anglais', async () => {
  const { sh } = await monter();
  const un = await sh.executer('node -e "1"'); assert.match(un.erreur, /cadre isolé/);
  const deux = await sh.executer('node -e "1"'); assert.equal(deux.erreur, '');
  const { sh: sh2 } = await monter({}, { textes: terminalEn });
  assert.match((await sh2.executer('node -e "1"')).erreur, /isolated frame/);
});

test('node : sans exécuteur, la commande n\'existe pas', async () => {
  const d = new Disque();
  const sh = creerShell({ disque: d, textes: terminalFr, racine: '/', couleurs: false });
  const r = await sh.executer('node -v'); assert.equal(r.code, 127);
});

test('node : le script lit et écrit le projet ; les changements arrivent sur le disque', async () => {
  const { d, sh } = await monter({
    'a.js': `const fs = require('fs');
fs.mkdirSync('sortie/sous', { recursive: true });
fs.writeFileSync('sortie/sous/x.txt', fs.readFileSync('entree.txt', 'utf8').toUpperCase());
fs.renameSync('vieux.txt', 'sortie/neuf.txt');
fs.unlinkSync('inutile.txt');
fs.appendFileSync('entree.txt', ' +fin');`,
    'entree.txt': 'bonjour', 'vieux.txt': 'v', 'inutile.txt': 'u',
  });
  const r = await sh.executer('node a.js'); assert.equal(r.code, 0, r.erreur);
  assert.equal(d.lireTexte('/p/sortie/sous/x.txt'), 'BONJOUR');
  assert.equal(d.lireTexte('/p/sortie/neuf.txt'), 'v');
  assert.equal(d.existe('/p/vieux.txt'), false);
  assert.equal(d.existe('/p/inutile.txt'), false);
  assert.equal(d.lireTexte('/p/entree.txt'), 'bonjour +fin');
  assert.equal((await sh.executer('cat sortie/sous/x.txt')).sortie, 'BONJOUR');
});

test('node : un script qui échoue garde ce qu\'il a déjà écrit, et rend son code de sortie', async () => {
  const { d, sh } = await monter({ 'a.js': `require('fs').writeFileSync('trace.txt', 'ok'); throw new Error('boum');`, 'b.js': 'process.exit(5)' });
  const r = await sh.executer('node a.js; echo "code=$?"');
  assert.match(r.erreur, /Error: boum/); assert.match(r.sortie, /code=1/); assert.equal(d.lireTexte('/p/trace.txt'), 'ok');
  assert.equal((await sh.executer('node b.js; echo $?')).sortie, '5\n');
});

test('node : les tubes et les redirections voient la sortie du script', async () => {
  const { d, sh } = await monter({ 'a.js': `console.log('un'); console.log('deux'); console.error('err');` });
  assert.equal((await sh.executer('node a.js 2>/dev/null | wc -l')).sortie.trim(), '2');
  await sh.executer('node a.js > out.txt 2> err.txt');
  assert.equal(d.lireTexte('/p/out.txt'), 'un\ndeux\n'); assert.equal(d.lireTexte('/p/err.txt').replace(/^BayDeck.*\n/, ''), 'err\n');
});

test('node : les arguments et le dossier courant du shell passent au script', async () => {
  const { sh } = await monter({ 'a.js': `console.log(process.argv.slice(2), process.cwd(), require('path').basename(__filename))` });
  await sh.executer('mkdir sous; cp a.js sous/a.js');
  assert.equal(sans((await sh.executer('cd sous; node a.js un "deux trois"')).sortie), "[ 'un', 'deux trois' ] /p/sous a.js\n");
});

test('node : isolement : aucun accès à l\'extérieur du disque virtuel, ni aux programmes', async () => {
  const { sh } = await monter({ 'a.js': `
for (const f of [() => require('fs').readFileSync('/etc/passwd'), () => require('child_process').execSync('ls'), () => require('net'), () => require('fs').readFileSync('../../etc/passwd')]) {
  try { f(); console.log('accès !'); } catch (e) { console.log(e.code); }
}` });
  assert.equal(sans((await sh.executer('node a.js')).sortie), 'ENOENT\nERR_FEATURE_UNAVAILABLE_ON_PLATFORM\nMODULE_NOT_FOUND\nENOENT\n');
});

test('node : boucle infinie : arrêtée après le délai, rien n\'est écrit', async () => {
  const { d, sh } = await monter({ 'a.js': `require('fs').writeFileSync('x.txt', 'ne doit pas exister'); while (true) {}` }, { shell: { delaiNodeMs: 400 } });
  const t0 = Date.now();
  const r = await sh.executer('node a.js');
  assert.ok(Date.now() - t0 < 5000); assert.equal(r.code, 124); assert.match(r.erreur, /dépassé 0 s|arrêté/); assert.equal(d.existe('/p/x.txt'), false);
});

test('node : Ctrl+C arrête un script qui attend (minuterie infinie)', async () => {
  const { sh } = await monter({ 'a.js': `console.log('prêt'); setInterval(() => {}, 1000);` });
  const attente = sh.executer('node a.js');
  await new Promise((ok) => setTimeout(ok, 500));
  sh.interrompre();
  const r = await attente;
  assert.equal(r.code, 130); assert.match(r.sortie, /prêt/);
});

test('node : sortie sans fin : coupée par la limite du terminal, le script est arrêté', async () => {
  const { sh } = await monter({ 'a.js': `while (true) console.log('x'.repeat(200));` });
  const t0 = Date.now();
  const r = await sh.executer('node a.js');
  assert.ok(Date.now() - t0 < 8000); assert.equal(r.code, 1); assert.match(r.erreur, /Sortie trop longue/);
});

test('node : les écritures reçues du Worker sont revérifiées (chemins hors disque, contenus truqués)', async () => {
  const faux = () => ({ promesse: Promise.resolve({ code: 0, ecritures: [
    { op: 'fichier', chemin: '/../hors.txt', contenu: new Uint8Array([1]) },
    { op: 'fichier', chemin: '/p/ok.txt', contenu: new Uint8Array([111, 107]) },
    { op: 'fichier', chemin: '/p/mauvais.txt', contenu: 'pas des octets' },
    { op: 'supprimer', chemin: '/' }, { op: 'inconnue', chemin: '/p/z' }, null, { op: 'fichier', chemin: 42 },
  ] }), arreter() {} });
  const { d, sh } = await monter({}, { shell: { executerNode: faux } });
  const r = await sh.executer('node -e 1');
  assert.equal(d.lireTexte('/p/ok.txt'), 'ok'); assert.equal(d.existe('/p/mauvais.txt'), false); assert.equal(d.existe('/hors.txt'), false); assert.equal(d.existe('/p'), true);
  assert.equal(r.code, 1); assert.match(r.erreur, /écriture refusée/);
});

test('node : le script ne voit que son projet (audit du 10 décembre 2026 : il lisait les autres projets)', async () => {
  const { d, sh } = await monter({ 'a.txt': 'A' });
  await d.ecrire('/q/secret.txt', 'SECRET');
  const r = await sh.executer(`node -e "console.log(require('fs').readdirSync('/').join(), require('fs').existsSync('/q/secret.txt'))"`);
  assert.equal(sans(r.sortie), 'p false\n');
  // un terminal placé dans un autre projet voit CE projet-là, et plus le premier
  await sh.executer('cd /q');
  const r2 = await sh.executer(`node -e "console.log(require('fs').readdirSync('/').join(), require('fs').readFileSync('/q/secret.txt', 'utf8'))"`);
  assert.equal(sans(r2.sortie), 'q SECRET\n');
  const r3 = await sh.executer(`node -e "console.log(require('fs').existsSync('/p/a.txt'))"`);
  assert.equal(sans(r3.sortie), 'false\n');
});

test('node : les écritures hors du projet sont refusées, liens symboliques compris', async () => {
  const faux = () => ({ promesse: Promise.resolve({ code: 0, ecritures: [
    { op: 'fichier', chemin: '/q/pirate.txt', contenu: new Uint8Array([1]) },
    { op: 'supprimer', chemin: '/q/secret.txt' },
    { op: 'dossier', chemin: '/q/nouveau' },
    { op: 'fichier', chemin: '/p/lien-fichier', contenu: new Uint8Array([88]) }, // un lien vers /q/secret.txt
    { op: 'fichier', chemin: '/p/lien-dossier/neuf.txt', contenu: new Uint8Array([89]) }, // un lien vers le dossier /q
    { op: 'fichier', chemin: '/p/propre.txt', contenu: new Uint8Array([111]) },
    { op: 'supprimer', chemin: '/p/lien-supprimable' }, // supprimer un lien ne touche pas sa cible
  ] }), arreter() {} });
  const { d, sh } = await monter({}, { shell: { executerNode: faux } });
  await d.ecrire('/q/secret.txt', 'SECRET');
  await d.creerLien('/q/secret.txt', '/p/lien-fichier');
  await d.creerLien('/q', '/p/lien-dossier');
  await d.creerLien('/q/secret.txt', '/p/lien-supprimable');
  const r = await sh.executer('node -e 1');
  assert.equal(d.lireTexte('/q/secret.txt'), 'SECRET', 'le secret est intact');
  assert.equal(d.existe('/q/pirate.txt'), false);
  assert.equal(d.existe('/q/nouveau'), false);
  assert.equal(d.existe('/q/neuf.txt'), false, 'pas d’écriture à travers un lien de dossier');
  assert.equal(d.existe('/p/lien-supprimable'), false, 'le lien lui-même peut être supprimé');
  assert.equal(d.lireTexte('/p/propre.txt'), 'o', 'une écriture dans le projet passe');
  assert.equal(r.code, 1);
  assert.equal((r.erreur.match(/écriture refusée : en dehors du projet/g) ?? []).length, 5);
});

test('node : un cadre qui ne démarre pas donne un message clair', async () => {
  const { sh } = await monter({}, { shell: { executerNode: () => ({ promesse: Promise.resolve({ erreur: 'Worker bloqué' }), arreter() {} }) } });
  const r = await sh.executer('node -e 1'); assert.equal(r.code, 1); assert.match(r.erreur, /impossible d’exécuter.*Worker bloqué/);
});

test('node : le cadre isolé n\'a jamais allow-same-origin et interdit le réseau', () => {
  assert.equal(SANDBOX_NODE, 'allow-scripts');
  assert.ok(!/same-origin|top-navigation|popups|forms|modals/.test(SANDBOX_NODE));
  assert.match(CSP_NODE, /default-src 'none'/); assert.match(CSP_NODE, /connect-src 'none'/);
  assert.ok(!/http/.test(CSP_NODE));
});
