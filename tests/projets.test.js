import test from 'node:test';
import assert from 'node:assert/strict';
import { Disque } from '../js/disque.js';
import {
  listerProjets, filtrerProjets, texteOuverture, teintes, initiale, nomLibre, entreesDepuisFichiers, DOSSIERS_IGNORES,
} from '../js/projets.js';
import { reglagesParDefaut, assainir, definirProjet, oublierProjet, renommerProjetReglages } from '../js/store.js';
import { fr } from '../js/textes-fr.js';
import { en } from '../js/textes-en.js';

const horloge = () => { let t = 0; return () => ++t; };

async function disqueTest() {
  const d = new Disque(null, horloge());
  await d.ecrire('/alpha/index.html', 'a');
  await d.ecrire('/alpha/css/s.css', 'b');
  await d.ecrire('/Beta/x.txt', 'c');
  await d.ecrire('/été/y.txt', 'd');
  await d.ecrire('/fichier-a-la-racine.txt', 'e'); // pas un projet
  return d;
}

test('listerProjets : seulement les dossiers de premier niveau, compte des éléments', async () => {
  const d = await disqueTest();
  const liste = listerProjets(d, {});
  assert.deepEqual(liste.map((p) => p.nom).sort(), ['Beta', 'alpha', 'été']);
  assert.equal(liste.find((p) => p.nom === 'alpha').elements, 3, 'index.html, css, css/s.css');
  assert.equal(liste.find((p) => p.nom === 'Beta').chemin, '/Beta');
});

test('listerProjets : le plus récemment ouvert d’abord, puis par nom (sans casse ni accents gênants)', async () => {
  const d = await disqueTest();
  const meta = { Beta: { ouvert: 500 }, alpha: { ouvert: 100 } };
  assert.deepEqual(listerProjets(d, meta).map((p) => p.nom), ['Beta', 'alpha', 'été']);
  assert.deepEqual(listerProjets(d, {}).map((p) => p.nom), ['alpha', 'Beta', 'été']);
});

test('listerProjets : un nom de projet comme « constructor » ou « __proto__ » ne se confond pas avec l’objet', async () => {
  const d = new Disque();
  await d.ecrire('/constructor/a', '1');
  await d.ecrire('/__proto__/a', '1');
  await d.ecrire('/toString/a', '1');
  const liste = listerProjets(d, {});
  assert.equal(liste.length, 3);
  assert.ok(liste.every((p) => p.ouvert === 0));
  const reglages = reglagesParDefaut();
  definirProjet(reglages, '__proto__', 99);
  assert.equal(Object.getPrototypeOf(reglages.projets), Object.prototype, 'le prototype reste intact');
  assert.equal(listerProjets(d, reglages.projets).find((p) => p.nom === '__proto__').ouvert, 99);
});

test('filtrerProjets : sans tenir compte des majuscules ni des accents', async () => {
  const d = await disqueTest();
  const liste = listerProjets(d, {});
  assert.deepEqual(filtrerProjets(liste, 'BET').map((p) => p.nom), ['Beta']);
  assert.deepEqual(filtrerProjets(liste, 'ete').map((p) => p.nom), ['été']);
  assert.deepEqual(filtrerProjets(liste, 'été').map((p) => p.nom), ['été']);
  assert.equal(filtrerProjets(liste, '   ').length, 3, 'une recherche vide ne filtre rien');
  assert.equal(filtrerProjets(liste, 'zzz').length, 0);
});

test('texteOuverture : aujourd’hui, hier, il y a N jours, jamais (français et anglais)', () => {
  const maintenant = new Date(2026, 10, 30, 15, 0, 0).getTime();
  const il = (jours, h = 9) => new Date(2026, 10, 30 - jours, h, 0, 0).getTime();
  assert.equal(texteOuverture(il(0, 1), maintenant, fr.accueil.ouvert), 'Ouvert aujourd’hui');
  assert.equal(texteOuverture(il(1, 23), maintenant, fr.accueil.ouvert), 'Ouvert hier', 'hier 23 h : hier, même à 16 h de distance');
  assert.equal(texteOuverture(il(5), maintenant, fr.accueil.ouvert), 'Ouvert il y a 5 jours');
  assert.equal(texteOuverture(0, maintenant, fr.accueil.ouvert), 'Jamais ouvert');
  assert.equal(texteOuverture(il(0), maintenant, en.accueil.ouvert), 'Opened today');
  assert.equal(texteOuverture(il(1), maintenant, en.accueil.ouvert), 'Opened yesterday');
  assert.equal(texteOuverture(il(12), maintenant, en.accueil.ouvert), 'Opened 12 days ago');
  assert.equal(texteOuverture(maintenant + 10 * 86400000, maintenant, en.accueil.ouvert), 'Opened today', 'une date future (horloge déréglée) ne donne pas un nombre négatif');
});

test('teintes : toujours les mêmes pour un nom, dans [0, 360)', () => {
  assert.deepEqual(teintes('mon-site'), teintes('mon-site'));
  assert.notDeepEqual(teintes('mon-site'), teintes('autre'));
  for (const nom of ['a', 'mon-site', 'été', '日本語', '😀', 'x'.repeat(200)]) {
    const [a, b] = teintes(nom);
    assert.ok(Number.isInteger(a) && a >= 0 && a < 360, nom);
    assert.ok(Number.isInteger(b) && b >= 0 && b < 360, nom);
  }
});

test('initiale : première lettre ou chiffre, en majuscule', () => {
  assert.equal(initiale('mon-site'), 'M');
  assert.equal(initiale('été'), 'É');
  assert.equal(initiale('_ 3d'), '3');
  assert.equal(initiale('日本'), '日');
  assert.equal(initiale('---'), '-', 'aucun caractère alphanumérique : le premier signe');
});

test('nomLibre : numérote les doublons et remplace un nom invalide', async () => {
  const d = new Disque();
  await d.ecrire('/projet/a', '1');
  await d.ecrire('/projet (2)/a', '1');
  assert.equal(nomLibre(d, 'neuf'), 'neuf');
  assert.equal(nomLibre(d, 'projet'), 'projet (3)');
  assert.equal(nomLibre(d, '../mauvais'), 'projet (3)', 'un nom invalide devient « projet »');
  assert.equal(nomLibre(d, 'a', '/projet'), 'a (2)', 'dans un dossier donné');
});

function faux(chemin, texte, nom = chemin.split('/').pop()) {
  return { name: nom, webkitRelativePath: chemin, lastModified: 1234, arrayBuffer: async () => new TextEncoder().encode(texte).buffer };
}

test('entreesDepuisFichiers : nom du dossier, sous-dossiers, .git et node_modules ignorés', async () => {
  const { nom, entrees, ignores } = await entreesDepuisFichiers([
    faux('site/index.html', '<p>é</p>'),
    faux('site/css/s.css', 'b'),
    faux('site/node_modules/x/index.js', 'x'),
    faux('site/.git/config', 'c'),
    faux('site/css/node_modules/y.js', 'y'),
    faux('site/.gitignore', 'g'), // un fichier dont le nom COMMENCE par .git n'est pas un dossier .git
  ]);
  assert.equal(nom, 'site');
  assert.deepEqual(entrees.map((e) => e.chemin).sort(), ['/.gitignore', '/css/s.css', '/index.html']);
  assert.equal(ignores, 3);
  assert.equal(new TextDecoder().decode(entrees.find((e) => e.chemin === '/index.html').contenu), '<p>é</p>');
  assert.equal(entrees[0].modifie, 1234);
  assert.ok(DOSSIERS_IGNORES.has('.git') && DOSSIERS_IGNORES.has('node_modules'));
});

test('entreesDepuisFichiers : des fichiers isolés (sans dossier) n’ont pas de nom', async () => {
  const { nom, entrees } = await entreesDepuisFichiers([faux('', 'A', 'a.txt'), faux('', 'B', 'b.txt')]);
  assert.equal(nom, null);
  assert.deepEqual(entrees.map((e) => e.chemin), ['/a.txt', '/b.txt']);
  assert.deepEqual((await entreesDepuisFichiers([])).entrees, []);
});

test('réglages des projets : assainissement, définition, oubli, renommage', () => {
  const brut = {
    projets: {
      ok: { ouvert: 5 }, mauvais: 'x', negatif: { ouvert: -1 }, texte: { ouvert: '5' }, infini: { ouvert: Infinity }, nul: null,
    },
  };
  const r = assainir(brut);
  assert.deepEqual(Object.keys(r.projets), ['ok']);
  assert.deepEqual(assainir({ projets: [1, 2] }).projets, {}, 'un tableau n’est pas une table de projets');
  assert.deepEqual(assainir({ projets: 'x' }).projets, {});
  const trop = {};
  for (let i = 0; i < 700; i++) trop[`p${i}`] = { ouvert: i };
  assert.ok(Object.keys(assainir({ projets: trop }).projets).length <= 500, 'au plus 500 projets mémorisés');
  definirProjet(r, 'nouveau', 10);
  renommerProjetReglages(r, 'nouveau', 'renomme');
  assert.deepEqual(r.projets.renomme, { ouvert: 10 });
  assert.equal(Object.hasOwn(r.projets, 'nouveau'), false);
  renommerProjetReglages(r, 'absent', 'x'); // sans effet
  assert.equal(Object.hasOwn(r.projets, 'x'), false);
  oublierProjet(r, 'ok');
  assert.equal(Object.hasOwn(r.projets, 'ok'), false);
});

test('réglages JSON hostiles : « __proto__ » dans les projets ne pollue rien', () => {
  const brut = JSON.parse('{"projets": {"__proto__": {"ouvert": 5, "pollue": true}, "ok": {"ouvert": 1}}}');
  const r = assainir(brut);
  assert.equal({}.pollue, undefined, 'aucune pollution globale');
  assert.equal(r.projets.pollue, undefined);
  assert.equal(Object.getPrototypeOf(r.projets), Object.prototype);
  assert.equal(r.projets.ok.ouvert, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(r.projets)).ok, { ouvert: 1 });
});
