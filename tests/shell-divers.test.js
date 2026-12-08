// Petits écarts corrigés un par un, chacun comparé au VRAI outil : tous les fichiers tests/shell-divers-*-cas.json ({ src, sortie, code }, relevés avec `bash -c`
// en LC_ALL=C.UTF-8, chaque cas entouré de « { … } | cat »). Un fichier par sujet : wc --files0-from, printf --, od, declare, tr…
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

process.env.TZ = 'UTC'; // les cas de `touch -d/-t` ont été relevés en UTC (les dates sans fuseau sont lues dans celui du processus)

const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const dossier = new URL('./', import.meta.url);
for (const f of readdirSync(dossier).filter((n) => /^shell-divers-.*-cas\.json$/.test(n)).sort()) {
  const sujet = f.replace(/^shell-divers-/, '').replace(/-cas\.json$/, '');
  JSON.parse(readFileSync(new URL(f, dossier), 'utf8')).forEach((c, i) => {
    test(`${sujet} : identique au vrai outil (${i + 1}) ${c.src.slice(2, 70).replace(/\n/g, ' ')}`, async () => {
      const d = new Disque(); await d.creerDossier('/p');
      const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false, variablesDepart: { LC_ALL: c.loc ?? 'C.UTF-8' } });
      const r = await sh.executer(c.src); sh.fermer();
      assert.equal(sortie(r), c.sortie);
      assert.equal(r.code, c.code);
    });
  });
}
