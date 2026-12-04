// Tâches de fond : « cmd & », jobs, wait, kill, fg, bg, disown, $!.
// Les cas de tests/shell-taches-fond-cas.json sont relevés avec le VRAI bash (non interactif, LC_ALL=C) : { src, sortie, code }.
// Comme dans bash, une tâche de fond est un sous-shell : copie des variables, des fonctions et du dossier, qui tourne en parallèle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserScript } from '../js/shell-analyse.js';

const cas = JSON.parse(readFileSync(new URL('./shell-taches-fond-cas.json', import.meta.url), 'utf8'));
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function monde(textes = terminalEn, options = {}) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false, ...options });
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}

cas.forEach((c, i) => {
  test(`tâches de fond : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('analyse : « & » enveloppe toute la liste ET/OU ou le tube, avec son texte', () => {
  const ast = analyserScript('a && b | c & d; { x; y; } & echo z &').ast;
  assert.deepEqual(ast.cmds.map((c) => c.t), ['fond', 'simple', 'fond', 'fond']);
  assert.equal(ast.cmds[0].texte, 'a && b | c');
  assert.equal(ast.cmds[0].cmd.t, 'et');
  assert.equal(ast.cmds[2].texte, '{ x; y; }');
  assert.equal(ast.cmds[3].texte, 'echo z');
  assert.equal(analyserScript('sleep 1 &').erreur, undefined);
  assert.ok(analyserScript('& a').erreur, 'séparateur sans commande avant lui');
});

test('copie du shell : variables, tableaux, fonctions, dossier ; rien ne revient au père', async () => {
  const m = await monde();
  const r = await m.lancer('v=1; t=(a b); f() { echo "F:$v:${t[1]}"; }; mkdir d; (v=2; t[1]=z; cd d; f; pwd) & wait; echo "$v ${t[1]} $(pwd)"; f & wait');
  m.sh.fermer();
  assert.equal(r.sortie, 'F:2:z\n/p/d\n1 b /p\nF:1:b\n');
});

test('entrée vide : une tâche de fond ne lit pas le clavier du terminal', async () => {
  let lectures = 0;
  const m = await monde(terminalEn, { lireLigne: async () => { lectures++; return 'tapé'; } });
  const r = await m.lancer('read x & wait; echo "[$x]"; cat & wait; echo fin');
  m.sh.fermer();
  assert.equal(lectures, 0);
  assert.equal(r.sortie, '[]\nfin\n');
});

test('sortie : pendant une commande elle s\'affiche tout de suite ; entre deux commandes elle va à surSortieFond ou attend la suivante', async () => {
  const m = await monde();
  const r = await m.lancer('(sleep 0.05; echo pendant) & sleep 0.25; echo fin');
  assert.equal(r.sortie, 'pendant\nfin\n');
  // sans surSortieFond : mise de côté, rendue avec la commande suivante
  await m.lancer('(sleep 0.05; echo tard) &');
  await pause(200);
  const s = await m.lancer('echo suite');
  assert.equal(s.sortie, 'tard\nsuite\n');
  m.sh.fermer();
  // avec surSortieFond : envoyée au terminal dès qu'elle arrive
  const recu = [];
  const m2 = await monde(terminalEn, { surSortieFond: (seg) => recu.push(seg) });
  await m2.lancer('(sleep 0.05; echo direct; echo oups >&2) &');
  await pause(250);
  assert.deepEqual(recu, [{ flux: 'sortie', texte: 'direct\n' }, { flux: 'erreur', texte: 'oups\n' }]);
  m2.sh.fermer();
});

test('interactif : « [1] pid » au lancement, « Done » avant l\'invite suivante, ligne vide comprise ; pas de « Done » en script', async () => {
  const m = await monde();
  const r = await m.lancer('sleep 0.05 &', { interactif: true });
  assert.match(r.erreur, /^\[1\] \d+\n$/);
  await pause(150);
  const vide = await m.lancer('   ', { interactif: true });
  assert.equal(vide.erreur, '[1]+  Done                       sleep 0.05\n');
  assert.equal((await m.lancer('jobs', { interactif: true })).sortie, '', 'la tâche signalée a quitté la table');
  const apres = await m.lancer('(exit 3) & sleep 0.1; echo ligne', { interactif: true });
  assert.equal(apres.sortie, 'ligne\n');
  assert.match(apres.erreur, /\n\[2\]\+? ? Exit 3 +\( exit 3 \)\n$|\[1\]\+ {2}Exit 3 +\( exit 3 \)\n$/);
  // non interactif : rien d'écrit à la volée, la liste vient de « jobs »
  const n = await m.lancer('sleep 0.05 & sleep 0.15; jobs; jobs');
  assert.equal(n.sortie, '[1]+  Done                       sleep 0.05\n');
  m.sh.fermer();
});

test('fg et bg : seulement dans un terminal ; fg attend, Ctrl + C arrête la tâche (pas le terminal)', async () => {
  const m = await monde();
  assert.match((await m.lancer('sleep 0.1 & fg')).erreur, /fg: no job control/);
  assert.match((await m.lancer('bg')).erreur, /bg: no job control/);
  const r = await m.lancer('(sleep 0.1; echo fini) & fg; echo "code=$?"', { interactif: true });
  assert.equal(r.sortie, '(sleep 0.1; echo fini)\nfini\ncode=0\n');
  assert.match((await m.lancer('fg', { interactif: true })).erreur, /fg: current: no such job/);
  const b = await m.lancer('sleep 0.3 & bg; bg %9', { interactif: true });
  assert.match(b.sortie, /^\[1\]\+ sleep 0\.3 &\n$/); assert.match(b.erreur, /bg: %9: no such job/);
  await m.lancer('wait');
  const p = m.lancer('sleep 2 & fg; echo "code=$?"', { interactif: true });
  await pause(100); m.sh.interrompre();
  const f = await p;
  assert.equal(f.sortie, 'sleep 2\n', 'comme bash : une tâche tuée par Ctrl + C abandonne le reste de la ligne');
  assert.equal(f.code, 130);
  assert.equal((await m.lancer('jobs')).sortie, '', 'la tâche arrêtée par Ctrl + C a disparu');
  m.sh.fermer();
});

test('wait interrompu par Ctrl + C : code 130, la tâche continue', async () => {
  const m = await monde();
  const p = m.lancer('sleep 0.4 & wait; echo "jamais affiché (comme bash : Ctrl + C arrête la ligne)"');
  await pause(100); m.sh.interrompre();
  const r = await p;
  assert.equal(r.code, 130); assert.equal(r.sortie, '');
  assert.match((await m.lancer('jobs')).sortie, /^\[1\]\+  Running +sleep 0\.4 &\n$/);
  assert.equal((await m.lancer('wait; echo "fin=$?"')).sortie, 'fin=0\n');
  m.sh.fermer();
});

test('kill : signaux, numéros, erreurs en français et en anglais ; les tâches de fond ignorent INT hors terminal', async () => {
  const m = await monde(terminalFr);
  const r = await m.lancer('kill 424242; echo "c=$?"; kill %4; echo "c=$?"; kill -FOO 1; echo "c=$?"; wait 424242; echo "c=$?"; jobs %7');
  assert.equal(r.sortie, 'c=1\nc=1\nc=1\nc=127\n');
  assert.match(r.erreur, /kill : \(424242\) - aucun processus de ce numéro/);
  assert.match(r.erreur, /kill : %4 : tâche inexistante/);
  assert.match(r.erreur, /kill : FOO : signal invalide/);
  assert.match(r.erreur, /wait : le processus 424242 n’est pas un fils de ce shell/);
  assert.match(r.erreur, /jobs : %7 : tâche inexistante/);
  const e = await monde(terminalEn);
  assert.match((await e.lancer('kill 424242')).erreur, /kill: \(424242\) - No such process/);
  assert.match((await e.lancer('kill %2')).erreur, /kill: %2: no such job/);
  assert.match((await e.lancer('kill -l 9')).sortie, /^KILL\n$/);
  const l = (await e.lancer('kill -l')).sortie.split('\n'); // comme bash : cinq signaux par ligne, séparés par des tabulations
  assert.equal(l[1].split('\t')[3], ' 9) SIGKILL');
  assert.equal(l[12], '63) SIGRTMAX-1\t64) SIGRTMAX\t');
  // INT ignoré dans un script, pris en compte dans le terminal
  assert.equal((await e.lancer('sleep 0.2 & kill -INT %1; wait %1; echo $?')).sortie, '0\n');
  const t = await e.lancer('sleep 2 & kill -INT %1; wait %1; echo $?', { interactif: true });
  assert.equal(t.sortie, '130\n');
  assert.doesNotMatch(t.erreur, /\^C/, 'la tâche tuée n\'écrit pas « ^C » dans le terminal');
  m.sh.fermer(); e.sh.fermer();
});

test('plafonds : 32 tâches en même temps, 4 niveaux d\'imbrication ; fermer() arrête tout', async () => {
  const m = await monde();
  const r = await m.lancer('for i in $(seq 40); do sleep 1 & done; echo "dernier=$?"; jobs | wc -l');
  assert.match(r.erreur, /too many background jobs at once/);
  assert.equal(r.sortie, 'dernier=1\n32\n');
  m.sh.fermer();
  await pause(150);
  const k = await m.lancer('jobs');
  assert.match(k.sortie, /Hangup/, 'fermer() a envoyé HUP à chacune');
  const n = await monde();
  const c = await n.lancer('f() { echo d; f & }; f & sleep 0.3');
  assert.equal(c.sortie, 'd\nd\nd\nd\n');
  assert.match(c.erreur, /too many background jobs at once/);
  n.sh.fermer();
});

test('disown, wait -n, $!, numéros réutilisés', async () => {
  const m = await monde();
  assert.equal((await m.lancer('echo "[$!]"')).sortie, '[]\n');
  const r = await m.lancer('sleep 0.05 & wait; sleep 0.05 & echo "n=$(jobs | wc -l)"; wait; sleep 0.3 & sleep 0.05 & wait -n; echo "premier=$?"; jobs');
  assert.equal(r.sortie, 'n=1\npremier=0\n[1]+  Running                    sleep 0.3 &\n');
  m.sh.fermer();
});

test('texte d\'aide : jobs, wait, kill, fg, bg, disown dans les deux langues', async () => {
  for (const t of [terminalFr, terminalEn]) {
    const h = (await (await monde(t)).lancer('help')).sortie;
    for (const n of ['jobs', 'wait', 'kill', 'fg', 'bg', 'disown']) assert.match(h, new RegExp(`\\n  ${n} `), n);
  }
  assert.doesNotMatch((await (await monde(terminalFr)).lancer('help')).sortie, /ne fait rien \(pas de tâches/);
});
