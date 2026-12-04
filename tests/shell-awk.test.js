// La commande awk : cas relevés avec le VRAI gawk (LC_ALL=C, et C.UTF-8 pour les accents) : { src, sortie, code }, plus des tests propres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

const lire = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
async function monde(textes = terminalEn) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}

for (const [fichier, nom] of [['./shell-awk-cas.json', 'awk'], ['./shell-awk-utf8-cas.json', 'awk (accents)']]) {
  lire(fichier).forEach((c, i) => {
    test(`${nom} : identique à gawk (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
      const m = await monde();
      const r = await m.lancer(c.src);
      m.sh.fermer();
      assert.equal(r.sortie, c.sortie);
      assert.equal(r.code, c.code);
    });
  });
}

test('awk : erreurs de syntaxe et d\'exécution, en français et en anglais, sans lever d\'exception', async () => {
  const en = await monde(terminalEn); const fr = await monde(terminalFr);
  const a = await en.lancer('awk "BEGIN { print 1 +* 2 }"; echo "c=$?"; awk "BEGIN { print 1 / 0 }"; echo "c=$?"; awk "BEGIN { foo(1) }"; echo "c=$?"');
  assert.equal(a.sortie, 'c=1\nc=2\nc=2\n');
  assert.match(a.erreur, /awk: syntax error/);
  assert.match(a.erreur, /awk: division by zero/);
  assert.match(a.erreur, /function “foo” is not defined/);
  const b = await fr.lancer('awk "BEGIN { print 1 / 0 }"; awk "BEGIN { print }" ; awk');
  assert.match(b.erreur, /awk : division par zéro/);
  assert.match(b.erreur, /aucun programme donné/);
  en.sh.fermer(); fr.sh.fermer();
});

test('awk : system() et « commande | getline » signalent clairement qu\'ils ne sont pas pris en charge', async () => {
  const m = await monde();
  const r = await m.lancer('awk "BEGIN { system(\\"echo x\\") }"; echo "c=$?"; awk "BEGIN { \\"date\\" | getline d }"; echo "c=$?"');
  assert.equal(r.sortie, 'c=2\nc=2\n');
  assert.match(r.erreur, /system\(\) is not supported here/);
  m.sh.fermer();
});

test('awk : une boucle infinie s\'arrête avec un message (30 millions d\'opérations)', async () => {
  const m = await monde();
  const r = await m.lancer('awk "BEGIN { while (1) ; print 1 }"; echo "c=$?"');
  assert.equal(r.sortie, 'c=2\n');
  assert.match(r.erreur, /program ran too long/);
  m.sh.fermer();
});

test('awk : fichiers, redirections et programmes de fichier, sur le disque virtuel', async () => {
  const m = await monde();
  await m.d.ecrire('/p/in.txt', 'a 1\nb 2\n');
  await m.d.ecrire('/p/prog.awk', 'BEGIN { total = 0 }\n{ total += $2 }\nEND { print "total", total > "out.txt" }\n');
  const r = await m.lancer('awk -f prog.awk in.txt; cat out.txt; awk \'{ print $1 >> "out.txt" }\' in.txt; cat out.txt; awk -f nope.awk; echo "c=$?"; awk "{print}" nofile; echo "c=$?"');
  assert.equal(r.sortie, 'total 3\ntotal 3\na\nb\nc=2\nc=2\n');
  assert.match(r.erreur, /nope\.awk/);
  m.sh.fermer();
});

test('awk : n\'écrit rien en dehors de ce que le programme redirige, et rien sur disque en cas d\'erreur de syntaxe', async () => {
  const m = await monde();
  const avant = JSON.stringify(m.d.tout('/').map((x) => x.chemin));
  await m.lancer('awk "BEGIN { print 1 > \\"x.txt\\" "'); // programme incomplet : rien n'est créé
  assert.equal(JSON.stringify(m.d.tout('/').map((x) => x.chemin)), avant);
  m.sh.fermer();
});

test('awk : aide dans les deux langues', async () => {
  for (const t of [terminalFr, terminalEn]) {
    const m = await monde(t);
    assert.match((await m.lancer('help')).sortie, /\n  awk /);
    m.sh.fermer();
  }
});
