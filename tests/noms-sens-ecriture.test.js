// Audit du 10 décembre 2026 : U+202E (inversion du sens d'écriture) permettait de faire passer « x.exe » pour « x.png ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Disque, problemeDeNom, normaliser } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';

test('noms : les caractères qui changent le sens d’écriture sont refusés', () => {
  for (const c of ['‪', '‫', '‬', '‭', '‮', '⁦', '⁧', '⁨', '⁩']) {
    assert.equal(problemeDeNom(`fichier${c}gnp.exe`), 'sens', `U+${c.codePointAt(0).toString(16)}`);
    assert.throws(() => normaliser(`/p/a${c}b`), (e) => e.code === 'nom' && e.details?.motif === 'sens');
  }
});

test('noms : les marques U+200E et U+200F (hébreu, arabe) et les lettres de ces langues restent permises', () => {
  assert.equal(problemeDeNom('‏שלום‏.txt'), null);
  assert.equal(problemeDeNom('مرحبا.txt'), null);
  assert.equal(problemeDeNom('日本語 – ファイル.md'), null);
});

test('noms : un disque déjà enregistré garde un nom ancien qui contient ce caractère (lecture permissive)', async () => {
  const n = { chemin: '/p/a‮b', type: 'fichier', contenu: new Uint8Array([1]), modifie: 0 };
  const adaptateur = { toutCharger: async () => [{ chemin: '/p', type: 'dossier', modifie: 0 }, n], enregistrer: async () => {}, supprimer: async () => {}, vider: async () => {} };
  const d = new Disque(adaptateur); await d.charger();
  assert.equal(d.existe('/p/a‮b'), true);
  assert.throws(() => normaliser('/p/a‮b'));
});

test('shell : touch et redirection refusent un nom avec U+202E', async () => {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalFr, racine: '/p', couleurs: false });
  const r = await sh.executer("touch $'a\\u202eb'; echo x > $'c\\u202ed'");
  assert.notEqual(r.code, 0);
  assert.deepEqual(d.lister('/p').map((e) => e.nom), []);
});

test('noms : un ancien nom avec ce caractère reste lisible, renommable et supprimable ; les créations restent refusées', async () => {
  const adaptateur = { toutCharger: async () => [{ chemin: '/p', type: 'dossier', modifie: 0 }, { chemin: '/p/a‮b', type: 'fichier', contenu: new Uint8Array([1]), modifie: 0 }], appliquer: async () => {}, vider: async () => {} };
  const d = new Disque(adaptateur); await d.charger();
  assert.equal(d.existe('/p/a‮b'), true);
  assert.deepEqual([...d.lire('/p/a‮b')], [1]);
  await assert.rejects(() => d.ecrire('/p/neuf‮x', 'x'), (e) => e.details?.motif === 'sens');
  await assert.rejects(() => d.creerDossier('/p/d‮x'), (e) => e.details?.motif === 'sens');
  await assert.rejects(() => d.renommer('/p/a‮b', '/p/c‮d'), (e) => e.details?.motif === 'sens');
  await assert.rejects(() => d.copier('/p/a‮b', '/p/e‮f'), (e) => e.details?.motif === 'sens');
  await d.renommer('/p/a‮b', '/p/propre.txt');
  assert.equal(d.existe('/p/propre.txt'), true);
  assert.equal(d.existe('/p/a‮b'), false);
});

test('noms : importer refuse un dossier ou un fichier d’archive avec ce caractère', async () => {
  const d = new Disque(); await d.creerDossier('/p');
  await assert.rejects(() => d.importer([{ chemin: '/x‮y.txt', type: 'fichier', contenu: new Uint8Array([1]), modifie: 0 }], 'import', '/p'), (e) => e.details?.motif === 'sens');
});
