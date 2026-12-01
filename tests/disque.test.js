import test from 'node:test';
import assert from 'node:assert/strict';
import { Disque, ErreurDisque, LIMITES, normaliser, problemeDeNom, parent, nomDe, joindre } from '../js/disque.js';

const horloge = () => { let t = 1000; return () => ++t; };
const code = async (promesse) => { try { await promesse; } catch (e) { return e instanceof ErreurDisque ? e.code : `autre:${e.message}`; } return 'aucune'; };

/** Un faux « navigateur » : enregistre ce que le disque lui demande. */
function adaptateurMemoire(initial = []) {
  const base = new Map(initial.map((n) => [n.chemin, n]));
  return {
    base, appels: [], casse: false,
    async toutCharger() { return [...base.values()]; },
    async appliquer({ ecrire, supprimer }) {
      if (this.casse) throw new Error('quota dépassé');
      this.appels.push({ ecrire: ecrire.map((e) => e.chemin), supprimer });
      for (const e of ecrire) base.set(e.chemin, e);
      for (const c of supprimer) base.delete(c);
    },
  };
}

test('normaliser : chemins propres, jamais de « .. »', () => {
  assert.equal(normaliser('a/b'), '/a/b');
  assert.equal(normaliser('//a///b/./c/'), '/a/b/c');
  assert.equal(normaliser(''), '/');
  assert.equal(normaliser('/'), '/');
  assert.throws(() => normaliser('/a/../b'), (e) => e.code === 'interdit');
  assert.throws(() => normaliser('..'), (e) => e.code === 'interdit');
  assert.throws(() => normaliser('/a/b\\c'), (e) => e.code === 'nom');
  assert.throws(() => normaliser('/a/\u0000x'), (e) => e.code === 'nom');
  assert.throws(() => normaliser(`/${'x'.repeat(256)}`), (e) => e.code === 'nom');
  assert.throws(() => normaliser('/' + Array(40).fill('d').join('/')), (e) => e.code === 'profondeur');
  assert.throws(() => normaliser(42), (e) => e.code === 'nom');
});

test('noms de fichiers : ce qui est refusé', () => {
  for (const mauvais of ['', '  ', ' a', 'a ', '.', '..', 'a/b', 'a\\b', 'x\ny', 'x'.repeat(256)]) {
    assert.notEqual(problemeDeNom(mauvais), null, JSON.stringify(mauvais));
  }
  for (const bon of ['a', 'index.html', 'mon fichier (2).txt', 'été.md', '.gitignore', '日本語.txt', 'x'.repeat(255)]) {
    assert.equal(problemeDeNom(bon), null, bon);
  }
});

test('parent, nomDe, joindre', () => {
  assert.equal(parent('/a/b'), '/a');
  assert.equal(parent('/a'), '/');
  assert.equal(parent('/'), '/');
  assert.equal(nomDe('/a/b.txt'), 'b.txt');
  assert.equal(joindre('/', 'x'), '/x');
  assert.equal(joindre('/a', 'x'), '/a/x');
});

test('écrire, lire, lister (dossiers d’abord, tri naturel)', async () => {
  const d = new Disque(null, horloge());
  await d.ecrire('/site/index.html', '<h1>é</h1>');
  await d.ecrire('/site/b10.txt', 'x');
  await d.ecrire('/site/b2.txt', 'x');
  await d.ecrire('/site/Z.txt', 'x');
  await d.creerDossier('/site/img');
  assert.equal(d.lireTexte('/site/index.html'), '<h1>é</h1>');
  assert.deepEqual(d.lister('/site').map((n) => n.nom), ['img', 'b2.txt', 'b10.txt', 'index.html', 'Z.txt']);
  assert.deepEqual(d.lister('/').map((n) => n.nom), ['site']);
  assert.equal(d.type('/site'), 'dossier');
  assert.equal(d.type('/site/index.html'), 'fichier');
  assert.equal(d.type('/nope'), null);
  assert.equal(d.info('/site/index.html').taille, new TextEncoder().encode('<h1>é</h1>').length);
});

test('lire rend une copie : modifier le résultat ne change pas le disque', async () => {
  const d = new Disque();
  await d.ecrire('/a', new Uint8Array([1, 2, 3]));
  const lu = d.lire('/a');
  lu[0] = 99;
  assert.deepEqual([...d.lire('/a')], [1, 2, 3]);
  const source = new Uint8Array([7, 8]);
  await d.ecrire('/b', source);
  source[0] = 0;
  assert.equal(d.lire('/b')[0], 7);
});

test('erreurs : cas défavorables', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'x');
  await d.creerDossier('/d');
  assert.throws(() => d.lire('/nope'), (e) => e.code === 'introuvable');
  assert.throws(() => d.lire('/d'), (e) => e.code === 'dossier');
  assert.throws(() => d.lister('/f'), (e) => e.code === 'fichier');
  assert.throws(() => d.lister('/nope'), (e) => e.code === 'introuvable');
  assert.equal(await code(d.ecrire('/d', 'x')), 'dossier');
  assert.equal(await code(d.ecrire('/', 'x')), 'racine');
  assert.equal(await code(d.ecrire('/f/enfant', 'x')), 'fichier');
  assert.equal(await code(d.creerDossier('/f')), 'existe');
  assert.equal(await code(d.creerDossier('/f/x')), 'fichier');
  assert.equal(await code(d.creerDossier('/')), 'existe');
  assert.equal(await code(d.supprimer('/')), 'racine');
  assert.equal(await code(d.supprimer('/nope')), 'introuvable');
  assert.equal(await code(d.ecrire('/x/../y', 'x')), 'interdit');
  assert.equal(await code(d.ecrire('/a/b', 'x', { creerParents: false })), 'introuvable');
});

test('supprimer un dossier supprime tout ce qu’il contient, rien d’autre', async () => {
  const d = new Disque();
  await d.ecrire('/a/b/c.txt', '1');
  await d.ecrire('/a/d.txt', '2');
  await d.ecrire('/ab/e.txt', '3'); // « /ab » ne commence pas par « /a/ » : intact
  await d.supprimer('/a');
  assert.deepEqual(d.tout().map((n) => n.chemin), ['/ab', '/ab/e.txt']);
});

test('renommer : fichier, dossier avec contenu, jamais d’écrasement, jamais dans soi-même', async () => {
  const d = new Disque();
  await d.ecrire('/a/b.txt', '1');
  await d.ecrire('/a/sous/c.txt', '2');
  await d.ecrire('/autre.txt', '3');
  await d.renommer('/a/b.txt', '/a/z.txt');
  assert.equal(d.lireTexte('/a/z.txt'), '1');
  assert.equal(d.existe('/a/b.txt'), false);
  await d.renommer('/a', '/nouveau/a2');
  assert.equal(d.lireTexte('/nouveau/a2/sous/c.txt'), '2');
  assert.equal(d.existe('/a'), false);
  assert.equal(await code(d.renommer('/autre.txt', '/nouveau')), 'existe');
  assert.equal(await code(d.renommer('/nouveau', '/nouveau/dedans')), 'interdit');
  assert.equal(await code(d.renommer('/nope', '/x')), 'introuvable');
  assert.equal(await code(d.renommer('/', '/x')), 'racine');
  await d.renommer('/autre.txt', '/autre.txt'); // sans effet
  assert.equal(d.lireTexte('/autre.txt'), '3');
});

test('limites : fichier trop gros, disque plein, trop de fichiers', async () => {
  const d = new Disque();
  assert.equal(await code(d.ecrire('/gros', new Uint8Array(LIMITES.octetsFichier + 1))), 'taille');
  const petit = new Disque();
  const gros = new Uint8Array(LIMITES.octetsFichier);
  await petit.ecrire('/1', gros);
  await petit.ecrire('/2', gros);
  assert.equal(await code(petit.ecrire('/3', gros)), 'taille', 'dépasse 50 Mo au total');
  // Remplacer un fichier compte la différence, pas la somme.
  await petit.ecrire('/1', new Uint8Array(10));
  await petit.ecrire('/3', gros);
  const beaucoup = new Disque();
  for (let i = 0; i < LIMITES.nombre; i++) beaucoup.noeuds.set(`/f${i}`, { type: 'fichier', contenu: new Uint8Array(0), modifie: 0 });
  assert.equal(await code(beaucoup.ecrire('/de-trop', 'x')), 'taille');
});

test('importer : crée un dossier neuf, n’écrase jamais, numérote les doublons', async () => {
  const d = new Disque(null, horloge());
  await d.ecrire('/projet/existant.txt', 'garde-moi');
  const entrees = [
    { chemin: '/index.html', type: 'fichier', contenu: new TextEncoder().encode('a'), modifie: 5 },
    { chemin: '/css', type: 'dossier', contenu: null, modifie: 5 },
    { chemin: '/css/s.css', type: 'fichier', contenu: new TextEncoder().encode('b'), modifie: 5 },
    { chemin: '/profond/er/f.txt', type: 'fichier', contenu: new TextEncoder().encode('c'), modifie: 5 },
  ];
  assert.equal(await d.importer(entrees, 'projet'), '/projet (2)');
  assert.equal(await d.importer(entrees, 'projet'), '/projet (3)');
  assert.equal(d.lireTexte('/projet/existant.txt'), 'garde-moi');
  assert.equal(d.lireTexte('/projet (2)/css/s.css'), 'b');
  assert.equal(d.type('/projet (2)/profond/er'), 'dossier');
  assert.equal(d.info('/projet (2)/index.html').modifie, 5);
  assert.equal(await d.importer([], '../mauvais'), '/import', 'un nom invalide devient « import »');
});

test('importer : une archive incohérente n’en laisse aucune trace', async () => {
  const d = new Disque();
  const f = (chemin) => ({ chemin, type: 'fichier', contenu: new Uint8Array([1]), modifie: 0 });
  const avant = d.nombre();
  assert.equal(await code(d.importer([f('/a'), f('/a/b')], 'x')), 'fichier', 'fichier et dossier à la fois');
  assert.equal(await code(d.importer([f('/a'), f('/a')], 'x')), 'existe', 'deux fois le même chemin');
  assert.equal(await code(d.importer([f('/ok'), f('/../evil')], 'x')), 'interdit');
  assert.equal(d.nombre(), avant, 'rien n’a été ajouté');
});

test('enregistrement : chaque changement est transmis au navigateur', async () => {
  const a = adaptateurMemoire();
  const d = new Disque(a, horloge());
  await d.charger();
  await d.ecrire('/x/y.txt', 'hello');
  assert.deepEqual(a.appels.at(-1), { ecrire: ['/x', '/x/y.txt'], supprimer: [] });
  await d.renommer('/x', '/z');
  assert.deepEqual(a.appels.at(-1), { ecrire: ['/z', '/z/y.txt'], supprimer: ['/x', '/x/y.txt'] });
  await d.supprimer('/z');
  assert.deepEqual([...a.base.keys()], []);
  assert.equal(d.persistant, true);
});

test('chargement : relit le disque, ignore les données abîmées, recrée les dossiers manquants', async () => {
  const octets = new Uint8Array([104, 105]);
  const a = adaptateurMemoire([
    { chemin: '/proj/a/f.txt', type: 'fichier', contenu: octets, modifie: 3 }, // parents manquants
    { chemin: '/../evil', type: 'fichier', contenu: octets, modifie: 0 },
    { chemin: '/mauvais-type', type: 'lien', contenu: octets, modifie: 0 },
    { chemin: '/pas-des-octets', type: 'fichier', contenu: 'texte', modifie: 0 },
    { chemin: '/', type: 'dossier', modifie: 0 },
  ]);
  const d = new Disque(a);
  await d.charger();
  assert.deepEqual(d.tout().map((n) => n.chemin), ['/proj', '/proj/a', '/proj/a/f.txt']);
  assert.equal(d.lireTexte('/proj/a/f.txt'), 'hi');
});

test('si le navigateur refuse d’enregistrer, le disque continue en mémoire et le signale', async () => {
  const a = adaptateurMemoire();
  a.casse = true;
  const d = new Disque(a);
  let prevenu = 0;
  d.surChangement(() => prevenu++);
  await d.ecrire('/f', 'x');
  assert.equal(d.lireTexte('/f'), 'x');
  assert.equal(d.persistant, false);
  assert.ok(prevenu >= 2);
  const mort = { async toutCharger() { throw new Error('refusé'); }, async appliquer() {} };
  const d2 = new Disque(mort);
  await d2.charger();
  assert.equal(d2.persistant, false);
  assert.equal(d2.nombre(), 0);
});

test('vider, tout(depuis), nombre', async () => {
  const d = new Disque();
  await d.ecrire('/a/1', 'x');
  await d.ecrire('/b/2', 'y');
  assert.deepEqual(d.tout('/a').map((n) => n.chemin), ['/a', '/a/1']);
  assert.equal(d.nombre(), 4);
  await d.vider();
  assert.equal(d.nombre(), 0);
  assert.equal(d.octets, 0);
});

test('importer : dans un dossier donné (un projet), jamais à côté', async () => {
  const d = new Disque(null, horloge());
  await d.creerDossier('/projet');
  await d.ecrire('/projet/a.txt', 'x');
  const entrees = [{ chemin: '/z.txt', type: 'fichier', contenu: new Uint8Array([1]), modifie: 1 }];
  assert.equal(await d.importer(entrees, 'import', '/projet'), '/projet/import');
  assert.equal(await d.importer(entrees, 'import', '/projet'), '/projet/import (2)');
  assert.equal(d.type('/projet/import/z.txt'), 'fichier');
  assert.equal(d.type('/import'), null, 'rien n’a été créé à la racine');
  assert.equal(await code(d.importer(entrees, 'x', '/absent')), 'introuvable');
  assert.equal(await code(d.importer(entrees, 'x', '/projet/a.txt')), 'introuvable', 'un fichier n’est pas un dossier d’accueil');
});

test('les erreurs portent des détails pour être traduites (code + motif + chemin ou nom)', async () => {
  const d = new Disque();
  await d.ecrire('/f', 'x');
  const attrape = async (p) => { try { await p; } catch (e) { return e; } return null; };
  assert.deepEqual((await attrape(d.creerDossier('/f'))).details, { chemin: '/f' });
  assert.deepEqual((await attrape(d.renommer('/nope', '/x'))).details, { chemin: '/nope' });
  assert.deepEqual((await attrape(d.ecrire('/gros', new Uint8Array(LIMITES.octetsFichier + 1)))).details, { motif: 'fichier', chemin: '/gros' });
  assert.equal((await attrape(d.ecrire('/f/enfant', 'x'))).details.chemin, '/f');
  assert.throws(() => d.lire('/absent'), (e) => e.details.chemin === '/absent');
  assert.throws(() => normaliser('/a/b\\c'), (e) => e.code === 'nom' && e.details.nom === 'b\\c');
  assert.throws(() => normaliser('/x/../y'), (e) => e.code === 'interdit' && typeof e.details.chemin === 'string');
});

test('copier : un fichier ou un dossier entier, sans rien écraser ni boucler, tout ou rien', async () => {
  const d = new Disque(null, horloge()); await d.charger();
  await d.ecrire('/p/a.txt', 'a'); await d.ecrire('/p/src/b.js', 'bb'); await d.ecrire('/p/src/sous/c.js', 'ccc');
  await d.copier('/p/a.txt', '/p/a (copie).txt');
  assert.equal(d.lireTexte('/p/a (copie).txt'), 'a');
  await d.ecrire('/p/a (copie).txt', 'modifié');
  assert.equal(d.lireTexte('/p/a.txt'), 'a', 'la copie est indépendante');
  await d.copier('/p/src', '/p/lib');
  assert.deepEqual(d.tout('/p/lib').map((n) => n.chemin), ['/p/lib', '/p/lib/b.js', '/p/lib/sous', '/p/lib/sous/c.js']);
  assert.equal(d.lireTexte('/p/lib/sous/c.js'), 'ccc');
  await d.copier('/p/src', '/autre/src'); // les dossiers manquants sont créés
  assert.equal(d.lireTexte('/autre/src/b.js'), 'bb');
  assert.equal(await code(d.copier('/p/src', '/p/lib')), 'existe');
  assert.equal(await code(d.copier('/p/src', '/p/src/dedans')), 'interdit');
  assert.equal(await code(d.copier('/p/src', '/p/src')), 'interdit');
  assert.equal(await code(d.copier('/p/nexiste-pas', '/p/x')), 'introuvable');
  assert.equal(await code(d.copier('/', '/x')), 'racine');
  assert.equal(await code(d.copier('/p/a.txt', '/')), 'racine');
  // tout ou rien : le disque plein ne garde rien de la copie
  const petit = new Disque(null, horloge()); await petit.charger();
  await petit.ecrire('/x/gros1.bin', new Uint8Array(LIMITES.octetsFichier)); await petit.ecrire('/x/gros2.bin', new Uint8Array(LIMITES.octetsFichier));
  const avant = petit.nombre();
  assert.equal(await code(petit.copier('/x', '/y')), 'taille');
  assert.equal(petit.nombre(), avant);
  assert.equal(petit.existe('/y'), false);
});
