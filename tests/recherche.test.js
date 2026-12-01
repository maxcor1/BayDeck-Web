import test from 'node:test';
import assert from 'node:assert/strict';
import { trouver, appliquer, decrire, rechercherProjet, estCache, MAX_OCCURRENCES } from '../js/recherche.js';
import { Disque } from '../js/disque.js';

test('trouver : casse, sans chevauchement, requête vide', () => {
  assert.deepEqual(trouver('Abc abc ABC', 'abc'), [{ d: 0, f: 3 }, { d: 4, f: 7 }, { d: 8, f: 11 }]);
  assert.deepEqual(trouver('Abc abc ABC', 'abc', { casse: true }), [{ d: 4, f: 7 }]);
  assert.deepEqual(trouver('aaaa', 'aa'), [{ d: 0, f: 2 }, { d: 2, f: 4 }], 'pas de chevauchement');
  assert.deepEqual(trouver('abc', ''), []);
  assert.deepEqual(trouver('', 'a'), []);
  assert.deepEqual(trouver('a.b*c', '.b*'), [{ d: 1, f: 4 }], 'aucune expression régulière : le texte tel quel');
  assert.deepEqual(trouver('a\nb', 'a\nb'), [{ d: 0, f: 3 }]);
});

test('trouver : lettres dont la minuscule est plus longue (İ), émojis, accents', () => {
  const t = 'xİx Éé';
  const r = trouver(t, 'x');
  assert.deepEqual(r.map((o) => t.slice(o.d, o.f)), ['x', 'x'], 'les positions restent celles du texte d’origine');
  const r2 = trouver(t, 'é');
  assert.deepEqual(r2.map((o) => t.slice(o.d, o.f)), ['É', 'é']);
  assert.deepEqual(trouver('a😀b😀', '😀').map((o) => [o.d, o.f]), [[1, 3], [4, 6]]);
  const u = 'İİ';
  for (const o of trouver(u, 'i')) assert.ok(o.f > o.d && o.f <= u.length);
});

test('trouver : plafonné à `max`', () => {
  assert.equal(trouver('a'.repeat(10000), 'a', { max: 50 }).length, 50);
  assert.equal(trouver('a'.repeat(10000), 'a').length, MAX_OCCURRENCES);
});

test('appliquer : une seule zone, texte obtenu correct (toutes ou quelques occurrences)', () => {
  const t = 'un chat, un chien, un chat';
  const occ = trouver(t, 'chat');
  const tout = appliquer(t, occ, 'lapin');
  assert.equal(tout.texte, 'un lapin, un chien, un lapin');
  assert.equal(tout.n, 2);
  assert.equal(t.slice(0, tout.de) + tout.par + t.slice(tout.a), tout.texte);
  const un = appliquer(t, [occ[1]], 'x');
  assert.equal(un.texte, 'un chat, un chien, un x');
  assert.deepEqual([un.de, un.a], [occ[1].d, occ[1].f]);
  assert.equal(appliquer(t, [], 'x').texte, t);
  assert.equal(appliquer('aaa', trouver('aaa', 'a'), '').texte, '', 'remplacer par rien supprime');
  assert.equal(appliquer('abab', trouver('abab', 'ab'), 'ab').texte, 'abab', 'le remplacement n’est pas re-cherché');
  assert.equal(appliquer('a$&b', trouver('a$&b', 'a'), '$&').texte, '$&$&b', 'pas de motif spécial dans le remplacement');
});

test('décrire : ligne, colonne, aperçu', () => {
  const t = 'ligne un\n  deuxième ligne\ntroisième';
  const d = decrire(t, trouver(t, 'ligne'));
  assert.deepEqual(d.map((o) => [o.ligne, o.colonne]), [[1, 1], [2, 12]]);
  assert.equal(d[1].avant, 'deuxième ');
  assert.equal(d[1].trouve, 'ligne');
  assert.equal(d[1].apres, '');
  const long = `${'x'.repeat(300)}cible${'y'.repeat(300)}`;
  const o = decrire(long, trouver(long, 'cible'))[0];
  assert.ok(o.avant.startsWith('…') && o.apres.endsWith('…'));
  assert.ok(o.avant.length < 100 && o.apres.length < 100);
});

async function projet(fichiers) {
  const d = new Disque(null);
  await d.charger();
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    const dossier = chemin.slice(0, chemin.lastIndexOf('/'));
    if (dossier) await d.creerDossier(dossier).catch(() => {});
    await d.ecrire(chemin, contenu);
  }
  return d;
}

test('rechercherProjet : fichiers cachés et .gitignore exclus par défaut, avec option pour les inclure', async () => {
  const d = await projet({
    '/p/a.txt': 'cible ici', '/p/src/b.js': 'let cible;', '/p/.cache/c.txt': 'cible cachée',
    '/p/build/d.txt': 'cible ignorée', '/p/.gitignore': 'build/\n', '/p/img.bin': new Uint8Array([0, 1, 2, 99]),
  });
  const noms = (r) => r.fichiers.map((f) => f.relatif);
  assert.deepEqual(noms(rechercherProjet({ disque: d, racine: '/p', requete: 'cible' })), ['a.txt', 'src/b.js']);
  assert.deepEqual(noms(rechercherProjet({ disque: d, racine: '/p', requete: 'cible', cache: true })), ['.cache/c.txt', 'a.txt', 'src/b.js']);
  assert.deepEqual(noms(rechercherProjet({ disque: d, racine: '/p', requete: 'cible', ignorer: false })), ['a.txt', 'build/d.txt', 'src/b.js']);
  assert.deepEqual(noms(rechercherProjet({ disque: d, racine: '/p', requete: 'cible', ignorer: false, cache: true })), ['.cache/c.txt', 'a.txt', 'build/d.txt', 'src/b.js']);
  assert.equal(rechercherProjet({ disque: d, racine: '/p', requete: 'cible' }).total, 2);
});

test('rechercherProjet : les modifications non enregistrées des fichiers ouverts comptent ; binaires et vide ignorés', async () => {
  const d = await projet({ '/p/a.txt': 'ancien', '/p/b.bin': new Uint8Array([0, 0, 0]) });
  const r = rechercherProjet({ disque: d, racine: '/p', requete: 'nouveau', ouverts: new Map([['/p/a.txt', 'texte nouveau non enregistré']]) });
  assert.equal(r.total, 1);
  assert.equal(r.fichiers[0].occurrences[0].colonne, 7);
  assert.equal(rechercherProjet({ disque: d, racine: '/p', requete: 'ancien', ouverts: new Map([['/p/a.txt', 'changé']]) }).total, 0, 'l’ancien texte du disque n’est plus cherché');
  assert.equal(rechercherProjet({ disque: d, racine: '/p', requete: '' }).total, 0);
});

test('rechercherProjet : plafond de résultats annoncé', async () => {
  const d = await projet({ '/p/a.txt': 'x'.repeat(5000) });
  const r = rechercherProjet({ disque: d, racine: '/p', requete: 'x' });
  assert.equal(r.total, MAX_OCCURRENCES);
  assert.equal(r.tronque, true);
});

test('estCache', () => {
  assert.equal(estCache('a/.b/c'), true);
  assert.equal(estCache('a/b.c'), false);
  assert.equal(estCache('.gitignore'), true);
});

test('regex : trouver, groupes, ignorer le vide, casse, invalide, motif coûteux', async () => {
  const { trouver, appliquer, developper, compilerRegex } = await import('../js/recherche.js');
  const t = 'a1 b22 c333\nA9';
  assert.deepEqual(trouver(t, '[0-9]+', { regex: true }).map((o) => [o.d, o.f]), [[1, 2], [4, 6], [8, 11], [13, 14]]);
  assert.deepEqual(trouver(t, '^[a-c]', { regex: true, casse: true }).map((o) => o.d), [0], '^ vaut pour chaque ligne ; casse respectée');
  assert.deepEqual(trouver(t, '^a', { regex: true }).map((o) => o.d), [0, 12], 'sans casse : « A » aussi');
  assert.deepEqual(trouver('abc', 'x*', { regex: true }), [], 'une correspondance vide n’est pas une occurrence');
  assert.deepEqual(trouver('abc', '(', { regex: true }), [], 'invalide : rien, sans erreur levée');
  assert.deepEqual(trouver('a.c abc', 'a.c', { regex: false }).map((o) => o.d), [0], 'sans regex : texte tel quel');
  assert.deepEqual(trouver('a.c abc', 'a.c', { regex: true }).map((o) => o.d), [0, 4]);
  assert.ok(compilerRegex('(').erreur);
  assert.equal(compilerRegex('(a+)+').erreur, 'imbriquee');
  assert.equal(compilerRegex('(a*)*b').erreur, 'imbriquee');
  assert.equal(compilerRegex('(a|b)+').erreur, undefined, 'une répétition simple d’un groupe est permise');
  assert.equal(compilerRegex('[(a+)]+').erreur, undefined, 'les crochets ne sont pas des groupes… mais ce motif est jugé sans danger');
  const occ = trouver('nom: Ada, nom: Alan', '(\\w+): (\\w+)', { regex: true });
  assert.equal(appliquer('nom: Ada, nom: Alan', occ, '$2 ($1)').texte, 'Ada (nom), Alan (nom)');
  assert.equal(developper('[$&] $$ $9 $0', occ[0].m), '[nom: Ada] $ $9 $0', 'groupe absent : le texte reste tel quel');
  assert.equal(developper('$<x>', { 0: 'z', length: 1, groups: { x: 'iks' } }), 'iks');
  assert.equal(appliquer('abc', trouver('abc', 'b', { regex: true }), '$1').texte, 'a$1c', 'pas de groupe 1 : « $1 » reste');
});
