// Substitution de processus « <(cmd) » et « >(cmd) » : cas relevés avec le VRAI bash (LC_ALL=C) : { src, sortie, code }.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const cas = JSON.parse(readFileSync(new URL('./shell-procsub-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}

cas.forEach((c, i) => {
  test(`<( ) : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('<( ) : rien n\'est écrit sur le disque ni listé, et le chemin est libéré après la commande', async () => {
  const m = await monde();
  const avant = JSON.stringify(m.d.tout('/').map((x) => x.chemin));
  const r = await m.lancer('f=<(echo x); cat "$f"; echo "c=$?"; cat <(echo y); ls /dev/fd 2>&1 | head -1; echo hi > >(cat); cat /dev/fd/63 2>&1');
  assert.equal(JSON.stringify(m.d.tout('/').map((x) => x.chemin)), avant);
  assert.match(r.sortie, /^c=1\ny\n/);
  assert.match(r.erreur, /no such file/i);
  m.sh.fermer();
});

test('<( ) : numéros /dev/fd/63, 62… et plafond de 50 en même temps', async () => {
  const m = await monde();
  assert.equal((await m.lancer('echo <(:) <(:) <(:)')).sortie, '/dev/fd/63 /dev/fd/62 /dev/fd/61\n');
  assert.equal((await m.lancer('echo <(:)')).sortie, '/dev/fd/60\n'.replace('60', '60'), 'la numérotation continue, comme bash');
  const trop = await m.lancer(`echo ${'<(:) '.repeat(60)}`);
  assert.equal(trop.code, 1);
  assert.match(trop.erreur, /too many process substitutions at once/);
  assert.equal((await m.lancer('echo <(:)')).code, 0, 'les fichiers fantômes ont été libérés malgré l\'erreur');
  const fr = await monde(terminalFr);
  assert.match((await fr.lancer(`echo ${'<(:) '.repeat(60)}`)).erreur, /trop de substitutions de processus/);
  m.sh.fermer(); fr.sh.fermer();
});

test('<( ) : état du shell parent intact, code de retour de la commande conservé', async () => {
  const m = await monde();
  const r = await m.lancer('v=1; cat <(v=2; cd /; echo "in:$v") ; echo "$v $PWD"; false; cat <(exit 5) > /dev/null; echo "c=$?"');
  assert.equal(r.sortie, 'in:2\n1 /p\nc=0\n');
  m.sh.fermer();
});

test('>( ) : la commande reçoit ce qui a été écrit, après la fin de la commande qui écrit', async () => {
  const m = await monde();
  const r = await m.lancer('echo un | tee >(sed s/un/deux/) >(cat) > /dev/null; echo fin');
  assert.equal(r.sortie, 'deux\nun\nfin\n');
  m.sh.fermer();
});

test('<( ) dans une tâche de fond et dans une fonction', async () => {
  const m = await monde();
  const r = await m.lancer('f() { cat <(echo "fn:$1"); }; f a; (cat <(echo bg)) & wait; f b');
  assert.equal(r.sortie, 'fn:a\nbg\nfn:b\n');
  m.sh.fermer();
});
