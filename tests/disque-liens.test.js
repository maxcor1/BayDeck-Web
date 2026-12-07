// Droits (mode), liens symboliques et liens durs du disque virtuel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Disque, ErreurDisque, MODE_FICHIER, MODE_DOSSIER, MODE_LIEN } from '../js/disque.js';

const texte = (d, c) => d.lireTexte(c);

test('droits : valeurs par défaut, chmod, conservés à la réécriture et à la copie, pas modifiés par la date', async () => {
  const d = new Disque(null, () => 1000);
  await d.ecrire('/a/f.txt', 'x');
  assert.equal(d.mode('/a/f.txt'), MODE_FICHIER);
  assert.equal(d.mode('/a'), MODE_DOSSIER);
  await d.definirMode('/a/f.txt', 0o755);
  assert.equal(d.mode('/a/f.txt'), 0o755);
  assert.equal(d.info('/a/f.txt').modifie, 1000, 'chmod ne change pas la date de modification');
  await d.ecrire('/a/f.txt', 'y');
  assert.equal(d.mode('/a/f.txt'), 0o755, 'réécrire garde les droits');
  await d.copier('/a/f.txt', '/a/g.txt');
  assert.equal(d.mode('/a/g.txt'), 0o755, 'la copie garde les droits');
  await d.renommer('/a/g.txt', '/a/h.txt');
  assert.equal(d.mode('/a/h.txt'), 0o755);
  await assert.rejects(() => d.definirMode('/a/f.txt', 0o10000), (e) => e instanceof ErreurDisque);
  await assert.rejects(() => d.definirMode('/absent', 0o644), (e) => e.code === 'introuvable');
  assert.equal(d.lister('/a').find((e) => e.nom === 'f.txt').mode, 0o755);
});

test('droits : enregistrés et relus par l\'adaptateur', async () => {
  const stock = new Map();
  const adaptateur = {
    toutCharger: async () => [...stock.values()],
    appliquer: async ({ ecrire, supprimer }) => { for (const n of ecrire) stock.set(n.chemin, structuredClone(n)); for (const c of supprimer) stock.delete(c); },
  };
  const d = new Disque(adaptateur); await d.charger();
  await d.ecrire('/f', 'x'); await d.definirMode('/f', 0o600); await d.creerLien('f', '/l'); await d.creerLienDur('/f', '/h');
  const d2 = new Disque(adaptateur); await d2.charger();
  assert.equal(d2.mode('/f'), 0o600);
  assert.equal(d2.cible('/l'), 'f');
  assert.equal(d2.info('/f').liens, 2);
  await d2.ecrire('/h', 'nouveau');
  assert.equal(texte(d2, '/f'), 'nouveau', 'les liens durs relus restent liés');
});

test('droits : des données anciennes (sans mode) se lisent avec les droits par défaut', async () => {
  const d = new Disque({ toutCharger: async () => [{ chemin: '/f', type: 'fichier', contenu: new Uint8Array([97]), modifie: 5 }, { chemin: '/r', type: 'dossier', modifie: 5 }], appliquer: async () => {} });
  await d.charger();
  assert.equal(d.mode('/f'), MODE_FICHIER); assert.equal(d.mode('/r'), MODE_DOSSIER);
});

test('lien symbolique : lecture et écriture passent par la cible, lstat voit le lien', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'abc');
  await d.creerLien('f', '/l');
  assert.equal(texte(d, '/l'), 'abc');
  assert.equal(d.type('/l'), 'fichier');
  const l = d.infoLien('/l');
  assert.deepEqual([l.lien, l.cible, l.taille, l.mode], [true, 'f', 1, MODE_LIEN]);
  assert.equal(d.info('/l').taille, 3, 'stat suit le lien');
  await d.ecrire('/l', 'zz');
  assert.equal(texte(d, '/f'), 'zz');
  assert.equal(d.infoLien('/l').lien, true, 'écrire dans le lien ne le remplace pas');
  assert.equal(d.cible('/f'), null);
});

test('lien symbolique : lien cassé = absent pour stat, présent pour lstat ; écrire le crée à la cible', async () => {
  const d = new Disque();
  await d.creerLien('nulle', '/c');
  assert.equal(d.existe('/c'), false);
  assert.equal(d.infoLien('/c').lien, true);
  assert.throws(() => d.lire('/c'), (e) => e.code === 'introuvable');
  await d.ecrire('/c', 'né');
  assert.equal(texte(d, '/nulle'), 'né');
  assert.equal(d.existe('/c'), true);
});

test('lien symbolique : vers un dossier (relatif avec « .. », absolu), lister et ecrire à travers', async () => {
  const d = new Disque();
  await d.creerDossier('/p/q'); await d.ecrire('/p/q/f', 'x');
  await d.creerLien('p/q', '/ld');
  assert.equal(d.type('/ld'), 'dossier');
  assert.deepEqual(d.lister('/ld').map((e) => e.nom), ['f']);
  await d.ecrire('/ld/g', 'y');
  assert.equal(texte(d, '/p/q/g'), 'y');
  await d.creerLien('../p/q/f', '/p/up');
  assert.equal(texte(d, '/p/up'), 'x');
  await d.creerLien('/p/q', '/abs');
  assert.deepEqual(d.lister('/abs').map((e) => e.nom), ['f', 'g']);
  assert.equal(d.cheminReel('/ld/f'), '/p/q/f');
  assert.equal(d.cheminReel('/p/up', { existant: true }), '/p/q/f', 'un « .. » de la cible se lit sur le chemin réel');
});

test('lien symbolique : supprimer ou renommer touche le lien, pas la cible ; boucle = erreur', async () => {
  const d = new Disque();
  await d.creerDossier('/dd'); await d.ecrire('/dd/f', 'x'); await d.creerLien('dd', '/ln');
  await d.supprimer('/ln');
  assert.equal(d.existe('/dd/f'), true);
  await d.creerLien('dd', '/ln'); await d.renommer('/ln', '/ln2');
  assert.equal(d.cible('/ln2'), 'dd');
  await d.creerLien('b', '/a'); await d.creerLien('a', '/b');
  assert.equal(d.type('/a'), null);
  assert.throws(() => d.lire('/a'), (e) => e.code === 'boucle');
  await assert.rejects(() => d.creerLien('x', '/a'), (e) => e.code === 'existe');
});

test('lien symbolique : copier suit le lien pour un fichier, le garde pour un dossier copié', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'x'); await d.creerLien('f', '/l');
  await d.copier('/l', '/c1');
  assert.equal(d.infoLien('/c1').lien, false);
  await d.copier('/l', '/c2', { suivre: false });
  assert.equal(d.infoLien('/c2').lien, true);
  await d.creerDossier('/r'); await d.creerLien('x', '/r/k'); await d.copier('/r', '/r2');
  assert.equal(d.cible('/r2/k'), 'x');
});

test('lien dur : même contenu, écriture partagée, droits partagés, un seul compte d\'octets, pas pour un dossier', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'abcd');
  await d.creerLienDur('/f', '/h');
  assert.equal(d.info('/f').liens, 2); assert.equal(d.info('/h').liens, 2);
  assert.equal(d.octets, 4);
  await d.ecrire('/h', 'xy');
  assert.equal(texte(d, '/f'), 'xy');
  await d.definirMode('/f', 0o700);
  assert.equal(d.mode('/h'), 0o700);
  await d.supprimer('/f');
  assert.equal(texte(d, '/h'), 'xy'); assert.equal(d.info('/h').liens, 1);
  await d.creerDossier('/dir');
  await assert.rejects(() => d.creerLienDur('/dir', '/dl'), (e) => e.code === 'lien-dossier');
  await assert.rejects(() => d.creerLienDur('/h', '/h'), (e) => e.code === 'existe');
  await assert.rejects(() => d.creerLienDur('/absent', '/z'), (e) => e.code === 'introuvable');
});

test('lien dur d\'un lien symbolique : on lie le lien lui-même (comme ln sous Linux)', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'x'); await d.creerLien('f', '/l'); await d.creerLienDur('/l', '/h');
  assert.equal(d.infoLien('/h').lien, true); assert.equal(d.cible('/h'), 'f');
  assert.equal(d.infoLien('/l').liens, 2);
});
