// Les deux langues doivent rester complètes et cohérentes : mêmes clés, mêmes types, mêmes paramètres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fr } from '../js/textes-fr.js';
import { en } from '../js/textes-en.js';
import { LANGUES, choisirLangue, memoriserLangue, CLE_LANGUE, texteErreur } from '../js/textes.js';
import { ErreurDisque } from '../js/disque.js';
import { DISPOSITIONS } from '../js/layouts.js';
import { THEMES } from '../js/themes.js';

/** Toutes les clés d'un objet, à plat : « accueil.ouvert.hier », « aide.paragraphes.0 »… */
function cles(objet, prefixe = '') {
  const sortie = [];
  for (const [k, v] of Object.entries(objet)) {
    const chemin = prefixe ? `${prefixe}.${k}` : k;
    if (v !== null && typeof v === 'object') sortie.push(...cles(v, chemin));
    else sortie.push(chemin);
  }
  return sortie;
}
const lire = (objet, chemin) => chemin.split('.').reduce((o, k) => o[k], objet);

test('le français et l’anglais ont exactement les mêmes clés', () => {
  assert.deepEqual(cles(en).sort(), cles(fr).sort());
});

test('même type pour chaque clé (texte ou fonction), même nombre de paramètres', () => {
  for (const c of cles(fr)) {
    const a = lire(fr, c);
    const b = lire(en, c);
    assert.equal(typeof b, typeof a, `${c} : type différent`);
    if (typeof a === 'function') assert.equal(b.length, a.length, `${c} : nombre de paramètres différent`);
  }
});

test('aucun texte vide ; l’anglais n’est pas une copie du français (sauf noms propres et techniques)', () => {
  const identiquesAutorises = new Set([
    'app.nom', 'app.badge', 'fenetres.terminal', 'fenetres.diagnostics', 'disposition.liste.web.nom',
    'langue.code', 'fenetres.git', 'dialogues.valider', 'editeur.encodage', 'editeur.ligneColonne', 'diagnostics.titre', 'editeur.langues.html', 'editeur.langues.css', 'editeur.langues.json', 'editeur.langues.md', 'editeur.langues.js', 'recherche.casseCourt', 'apercu.appareils.mobile', 'suggestions.genres.global', 'suggestions.genres.type', 'suggestions.genres.section', 'apercu.console', 'apercu.niveaux.log', 'apercu.niveaux.info', 'terminal.titre', 'terminal.interrompu', 'terminal.aide.commandes.sleep', 'terminal.aide.commandes.date', 'terminal.aide.commandes.stat', 'terminal.aide.commandes.du', 'terminal.aide.commandes.tree', 'terminal.aide.commandes.printf', 'terminal.aide.commandes.type', // termes techniques ou identiques
  ]);
  // Les noms de langages des exemples de départ sont des noms propres.
  for (const id of ['javascript', 'typescript', 'python', 'c', 'cpp', 'java', 'csharp', 'go', 'rust', 'php']) identiquesAutorises.add(`accueil.exemplesListe.${id}.titre`);
  for (const c of cles(fr)) {
    const a = lire(fr, c);
    const b = lire(en, c);
    if (typeof a === 'string') {
      assert.ok(a.trim() !== '' && b.trim() !== '', `${c} : texte vide`);
      if (!identiquesAutorises.has(c) && c !== 'langue.nom') assert.notEqual(a, b, `${c} : l'anglais est identique au français`);
    }
  }
});

test('les fonctions de texte produisent un texte non vide et mentionnent leurs paramètres', () => {
  for (const langue of [fr, en]) {
    for (const c of cles(langue)) {
      const f = lire(langue, c);
      if (typeof f !== 'function' || c.startsWith('erreurs.') || c.startsWith('diagnostics.messages.') || c.startsWith('diagnostics.conseils.')) continue;
      const numerique = /compte|elements|jours|resume|position|aller|tropDeProblemes|problemes|ligneColonne|selection|lignes|indentationEspaces|remplacerSelection|remplacees|cocher|affichage|confirmation/.test(c);
      const args = ['alpha', 'beta', 'gamma', 'delta'].slice(0, f.length).map((v, i) => (numerique || (c.endsWith('supprimerDossier') && i === 1) ? i + 2 : v));
      const texte = f(...args);
      assert.equal(typeof texte, 'string', `${c}`);
      assert.ok(texte.length > 2, `${c} : trop court`);
      assert.doesNotMatch(texte, /undefined|NaN|\[object/, `${c} : ${texte}`);
    }
  }
});

test('les pluriels et accords : 1 élément / n éléments, 1 item / n items', () => {
  assert.equal(fr.accueil.elements(1), '1 élément');
  assert.equal(fr.accueil.elements(4), '4 éléments');
  assert.equal(en.accueil.elements(1), '1 item');
  assert.equal(en.accueil.elements(4), '4 items');
  assert.match(fr.explorateur.supprimerDossier('d', 1), /son seul élément/);
  assert.match(en.explorateur.supprimerDossier('d', 1), /its only item/);
  assert.match(en.explorateur.supprimerDossier('d', 5), /its 5 items/);
});

test('chaque thème et chaque disposition a un nom et une description dans les deux langues', () => {
  for (const langue of [fr, en]) {
    for (const t of THEMES) assert.ok(langue.themes.liste[t.id]?.nom && langue.themes.liste[t.id]?.description, `thème ${t.id}`);
    for (const d of DISPOSITIONS) assert.ok(langue.disposition.liste[d.id]?.nom && langue.disposition.liste[d.id]?.description, `disposition ${d.id}`);
    assert.equal(Object.keys(langue.themes.liste).length, THEMES.length, 'pas de thème en trop');
    assert.equal(Object.keys(langue.disposition.liste).length, DISPOSITIONS.length, 'pas de disposition en trop');
  }
});

test('on ne propose que français et anglais, avec leurs noms', () => {
  assert.deepEqual(Object.keys(LANGUES), ['fr', 'en']);
  assert.equal(fr.langue.nom, 'Français');
  assert.equal(en.langue.nom, 'English');
  assert.equal(fr.langue.code, 'fr');
  assert.equal(en.langue.code, 'en');
});

test('le badge est « IDE » dans les deux langues (comme la version lite)', () => {
  assert.equal(fr.app.badge, 'IDE');
  assert.equal(en.app.badge, 'IDE');
});

test('choisirLangue : le choix enregistré d’abord, sinon la langue du navigateur', () => {
  assert.equal(choisirLangue('en', 'fr-FR'), 'en');
  assert.equal(choisirLangue('fr', 'en-US'), 'fr');
  assert.equal(choisirLangue(null, 'fr-CA'), 'fr');
  assert.equal(choisirLangue(undefined, 'FR'), 'fr');
  assert.equal(choisirLangue(null, 'en-GB'), 'en');
  assert.equal(choisirLangue(null, 'de-DE'), 'en', 'langue non prise en charge : anglais');
  assert.equal(choisirLangue('klingon', 'fr'), 'fr', 'un choix enregistré inconnu est ignoré');
  assert.equal(choisirLangue('__proto__', 'de'), 'en', 'pas de piège avec les noms spéciaux');
  assert.equal(choisirLangue(null, undefined), 'en');
});

test('memoriserLangue : accepte fr et en, refuse le reste, supporte un stockage cassé', () => {
  const memoire = new Map();
  const stockage = { setItem: (k, v) => memoire.set(k, v) };
  assert.equal(memoriserLangue('en', stockage), true);
  assert.equal(memoire.get(CLE_LANGUE), 'en');
  assert.equal(memoriserLangue('de', stockage), false);
  assert.equal(memoriserLangue('toString', stockage), false);
  assert.equal(memoriserLangue('fr', { setItem() { throw new Error('plein'); } }), false);
});

test('texteErreur : les messages d’erreur du disque sont traduits d’après le code et les détails', () => {
  // La langue active dans Node vient du navigateur absent : anglais ; on teste les deux tables directement.
  for (const [langue, tables] of [['fr', fr.erreurs], ['en', en.erreurs]]) {
    const cas = [
      ['existe', { chemin: '/a' }], ['introuvable', { chemin: '/a' }], ['nom', { nom: 'x' }], ['dossier', { chemin: '/a' }],
      ['fichier', { chemin: '/a' }], ['racine', {}], ['profondeur', {}], ['interdit', { chemin: '/a/..' }], ['interdit', {}],
    ];
    for (const [code, d] of cas) assert.match(tables[code](d), /\S/, `${langue}/${code}`);
    for (const motif of ['nombre', 'disque-plein', 'fichier', 'nombre-archive', 'fichier-archive', 'total-archive']) {
      assert.doesNotMatch(tables.taille({ motif, nom: 'f' }), /^C’est trop gros|^It is too big/, `${langue}/taille/${motif} a un texte propre`);
    }
    for (const motif of ['trop-court', 'pas-zip', 'zip64', 'annuaire', 'chiffree', 'methode', 'chemin-absolu', 'chemin-dangereux', 'nom-invalide', 'doublon', 'entete', 'tailles', 'crc', 'taille-annoncee', 'compression']) {
      assert.doesNotMatch(tables.zip({ motif, nom: 'f' }), /^archive invalide|^invalid archive/, `${langue}/zip/${motif} a un texte propre`);
    }
  }
  // Une erreur inconnue retombe sur son message ; une erreur quelconque aussi.
  assert.equal(texteErreur(new Error('boum')), 'boum');
  assert.equal(texteErreur(new ErreurDisque('inconnue', 'repli')), 'repli');
  assert.match(texteErreur(new ErreurDisque('introuvable', 'x', { chemin: '/z' })), /\/z/);
});

test('tous les motifs d’erreur lancés par le code ont une traduction', async () => {
  // On parcourt les sources : chaque « motif: '…' » doit exister dans les tables des deux langues.
  const { readFileSync } = await import('node:fs');
  const sources = ['../js/disque.js', '../js/zip.js'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const lances = new Set([...sources.matchAll(/motif: '([\w-]+)'/g)].map((m) => m[1]));
  // Les motifs que les tables de traduction savent écrire (dans chacune des deux langues).
  const motifsTaille = ['nombre', 'disque-plein', 'fichier', 'nombre-archive', 'fichier-archive', 'total-archive'];
  const motifsZip = ['trop-court', 'pas-zip', 'zip64', 'annuaire', 'chiffree', 'methode', 'chemin-absolu', 'chemin-dangereux', 'nom-invalide', 'doublon', 'entete', 'tailles', 'crc', 'taille-annoncee', 'compression'];
  const connus = new Set([...motifsTaille, ...motifsZip, 'double']);
  for (const m of lances) {
    // Les motifs de nom (vide, espaces…) viennent de problemeDeNom et sont traduits par `problemesDeNom`.
    if (['vide', 'espaces', 'point', 'separateur', 'controle', 'long'].includes(m)) continue;
    assert.ok(connus.has(m), `le motif « ${m} » lancé par le code n'est pas dans la liste des motifs traduits`);
  }
  // Et chaque motif de la liste a un VRAI texte dans les deux langues (pas le texte de repli).
  for (const [nom, langue] of [['fr', fr], ['en', en]]) {
    for (const m of motifsTaille) assert.doesNotMatch(langue.erreurs.taille({ motif: m, nom: 'f' }), /^C’est trop gros|^It is too big/, `${nom}/taille/${m}`);
    for (const m of motifsZip) assert.doesNotMatch(langue.erreurs.zip({ motif: m, nom: 'f' }), /^archive invalide|^invalid archive/, `${nom}/zip/${m}`);
  }
});

test('diagnostics : chaque message et chaque conseil, appelé avec de vrais paramètres, est un texte complet', () => {
  const params = {
    c: '(', mot: 'NaN', nom: 'class', id: 'menu', ouvre: '{', attendu: ')', trouve: ']', cle: 'a', op: '==', valeur: 'x', apres: 'return', chemin: 'fmt',
    ferme: 'fi', section: 's', image: 'node', couleur: '#12', selecteur: 'a', type: 'text', de: 2, vers: 4, titre: 'T', ',': 0,
    vrai: 'TRUE', numero: 3, annonce: 2, reel: 1, message: 'missing ) after argument list',
  };
  for (const [nom, langue] of [['fr', fr], ['en', en]]) {
    for (const table of ['messages', 'conseils']) {
      for (const [code, f] of Object.entries(langue.diagnostics[table])) {
        const texte = f(params);
        assert.equal(typeof texte, 'string', `${nom}/${table}/${code}`);
        assert.ok(texte.trim().length > 8, `${nom}/${table}/${code} : trop court`);
        if (!['js-typeof-invalide', 'hs-undefined'].includes(code)) assert.doesNotMatch(texte, /undefined/, `${nom}/${table}/${code} : « ${texte} »`); // (ces textes citent le mot undefined de JavaScript ou de Haskell)
        if (table === 'messages') assert.match(texte, /[.]$/, `${nom}/${code} : un message se termine par un point`);
      }
    }
    assert.equal(langue.diagnostics.problemes(0), nom === 'fr' ? 'aucun problème' : 'no problems');
    assert.match(langue.diagnostics.resume(2, 1), /2 .*1/);
    assert.equal(langue.diagnostics.resume(0, 0), '');
  }
  // Les messages qui citent le mot reçu le montrent bien.
  assert.match(fr.diagnostics.messages['json-mot-inconnu'](params), /NaN/);
  assert.match(en.diagnostics.messages['attribut-en-double'](params), /class/);
  assert.match(fr.diagnostics.messages['mauvaise-fermeture'](params), /\].*\)/);
});
