// coproc : la commande tourne quand on lit sa sortie, l'attend ou à la fin de la ligne (voir js/shell-interprete.js) ; ici, l'usage ligne par ligne du terminal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

test('coproc cat utilisé sur plusieurs lignes du terminal', async () => {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
  const sortie = async (ligne) => (await sh.executer(ligne, { interactif: true })).segments.map((s) => s.texte).join('');
  assert.match(await sortie('coproc cat'), /^\[1\] \d+\n$/);
  assert.equal(await sortie('echo hi >&${COPROC[1]}'), '');
  assert.equal(await sortie('read -u ${COPROC[0]} l; echo "[$l]"'), '[hi]\n');
  assert.equal(await sortie('echo yo >&${COPROC[1]}'), '');
  assert.equal(await sortie('read -u ${COPROC[0]} l; echo "[$l]"'), '[yo]\n');
  assert.equal(await sortie('jobs'), '[1]+  Running                    coproc cat &\n');
  assert.equal(await sortie('exec {COPROC[1]}>&-'), '[1]+  Done                       coproc cat\n');
  assert.equal(await sortie('wait $COPROC_PID; echo rc=$?; echo "[${COPROC[*]}]"'), 'rc=0\n[]\n');
  sh.fermer();
});
