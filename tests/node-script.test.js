// `node fichier.js` du terminal : comparaison avec le VRAI Node. Les sorties attendues (tests/node-cas.json : sortie, erreurs sans les
// lignes de pile, code de retour) ont été relevées en lançant les mêmes scripts avec le vrai Node (v26.13.1) puis vérifiées identiques.
// Le script s'exécute dans un vrai Worker (aides-node.js) avec exactement le texte de Worker que reçoit le navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { executerNodeTest } from './aides-node.js';

const cas = JSON.parse(readFileSync(new URL('./node-cas.json', import.meta.url), 'utf8'));
const normaliser = (t) => t.split('\n').filter((l) => !/^\s+at /.test(l)).join('\n');

for (const c of cas) {
  test(`node : ${c.nom} (identique au vrai Node)`, async () => {
    const d = new Disque(); await d.creerDossier('/p');
    for (const [n, contenu] of Object.entries(c.fichiers)) await d.ecrire(`/p/${n === 'stdin' ? 'stdin.in' : n}`, contenu);
    const sh = creerShell({ disque: d, textes: terminalFr, racine: '/p', couleurs: false, executerNode: executerNodeTest });
    const principal = Object.keys(c.fichiers).find((n) => n !== 'stdin' && /^main\./.test(n));
    const r = await sh.executer(`node ${principal} arg1 arg2${c.fichiers.stdin !== undefined ? ' < stdin.in' : ''}`);
    assert.equal(r.sortie, c.sortie);
    assert.equal(normaliser(r.erreur.replace(/^DevStation : node .*\n/, '')), c.erreur);
    assert.equal(r.code, c.code);
  });
}
