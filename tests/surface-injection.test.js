// Audit du 10 décembre 2026, point « pas de CSP » : une règle de sécurité de contenu stricte sur la page de l'IDE n'est pas possible
// aujourd'hui, car les cadres d'aperçu (`srcdoc`) HÉRITENT de la règle de la page qui les contient : leurs scripts en ligne, leurs styles
// et leurs images seraient bloqués. À défaut, ce test fige la liste des endroits où du texte devient du HTML ou du code. Chacun a été
// relu : il n'y entre que des icônes dessinées par nous, des textes de l'interface, ou du texte échappé (`echapper`, `echapperHtml`),
// jamais un nom de fichier ni un contenu de projet tel quel. AJOUTER UN ENDROIT FAIT ÉCHOUER CE TEST : relire le nouvel endroit
// (que reçoit-il ? est-ce échappé ?), puis mettre à jour la liste ci-dessous.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const MOTIF = /\.(?:innerHTML|outerHTML|srcdoc)\s*=(?!=)|insertAdjacentHTML\s*\(|document\.write\s*\(|(?<![.\w])eval\s*\(|new Function\s*\(|\bsetAttribute\(\s*['"]on/g;
const RELUS = {
  'accueil.js': 2, 'apercu-ui.js': 7, 'editeur.js': 6, 'explorateur.js': 4, 'fenetres.js': 1, 'main.js': 7, 'menu.js': 1, 'node-isole.js': 1,
  'node-rt.js': 1, 'panneau-diagnostics.js': 3, 'panneau-recherche.js': 1, 'reglages.js': 1, 'shell-interprete.js': 1, 'terminal-ui.js': 4,
};

test('surface d’injection : les endroits où du texte devient du HTML ou du code sont ceux qui ont été relus', () => {
  const dossier = new URL('../js/', import.meta.url);
  const trouves = {};
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.js')).sort()) {
    const texte = fs.readFileSync(new URL(f, dossier), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const n = (texte.match(MOTIF) ?? []).length;
    if (n) trouves[f] = n;
  }
  assert.deepEqual(trouves, RELUS, 'un endroit a été ajouté ou retiré : relire qu’il n’y entre aucun texte venant d’un projet sans échappement');
});

test('surface d’injection : aucune ressource externe n’est chargée par la page, aucun gestionnaire en ligne dans index.html', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(/<(script|link|img|iframe)[^>]+(?:src|href)=["']https?:/i.test(html), false);
  assert.equal(/\son[a-z]+\s*=/i.test(html), false);
});
