// L'historique de bash (expansion « !! », history, fc) : les sorties attendues viennent d'un vrai « bash -i » (voir shell-historique-cas.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-historique-cas.json', import.meta.url), 'utf8'));

for (const [k, c] of cas.entries()) {
  test(`historique n° ${k + 1} identique à bash`, async () => {
    const d = new Disque(); await d.creerDossier('/p');
    const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false, variablesDepart: { LC_ALL: 'C.UTF-8', HISTCONTROL: '', HISTTIMEFORMAT: '' } });
    let sortie = '';
    for (const l of c.script.split('\n')) { const r = await sh.executer(l, { interactif: true }); sortie += r.segments.map((s) => s.texte).join(''); }
    sh.fermer();
    assert.equal(sortie, c.attendu);
  });
}
