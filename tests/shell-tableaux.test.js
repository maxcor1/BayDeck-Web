// Tableaux du shell (indexés et associatifs) : comparaison avec le VRAI bash (5.3), puis cas particuliers.
// tests/shell-tableaux-cas.json : { src, sortie, code } relevés en lançant chaque script avec `bash -c` (les sorties d'erreur ne sont pas comparées).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';

async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  await d.ecrire('/p/a.txt', 'x'); await d.ecrire('/p/b.txt', 'y');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  const lancer = async (l) => { const r = await sh.executer(l); return r; };
  return { d, sh, lancer };
}
const sortie = async (m, l) => (await m.lancer(l)).sortie;

const cas = JSON.parse(readFileSync(new URL('./shell-tableaux-cas.json', import.meta.url), 'utf8'));
cas.forEach((c, i) => {
  test(`tableaux : identique à bash (${i + 1}) ${c.src.slice(0, 60).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('tableaux : un tableau n\'est pas exporté, et les sous-shells et tubes ne modifient pas le père', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'a=(1 2); export a; printenv a; echo "code=$?"'), 'code=1\n');
  assert.equal(await sortie(m, 'a=(1 2); { a+=(3); } ; echo ${#a[@]}; echo x | while read l; do a+=(4); done; echo ${#a[@]}; (a=(); echo ${#a[@]}); echo ${#a[@]}'), '3\n3\n0\n3\n');
});

test('tableaux : lecture seule, indices négatifs et messages d\'erreur (comme bash : l\'erreur arrête le script)', async () => {
  const m = await monde();
  const r = await m.lancer('readonly t=(1 2); echo ${t[@]}; t[0]=9; echo "jamais affiché"');
  assert.match(r.erreur, /t : variable en lecture seule/);
  assert.equal(r.sortie, '1 2\n'); assert.equal(r.code, 1);
  assert.match((await m.lancer('readonly t=(1); t+=(3)')).erreur, /lecture seule/);
  assert.match((await m.lancer('readonly t=(1); unset t')).erreur, /lecture seule/);
  const n = await m.lancer('b=(a); b[-3]=x; echo "jamais affiché"');
  assert.match(n.erreur, /indice de tableau incorrect/);
  const e = await m.lancer('a=(a b c d e); echo ${a[@]:1:-1}');
  assert.equal(e.code, 1); assert.match(e.erreur, /sous-chaîne négative/);
  const l = await m.lancer('a=(x); echo "[${a[-2]}]"');
  assert.equal(l.sortie, '[]\n'); assert.match(l.erreur, /indice de tableau incorrect/);
});

test('tableaux : set -u, ${a[i]:=x}, ${!a[@]} et valeurs vides', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'a=(); echo "${a[3]:=trois}" ${#a[@]} ${!a[@]}'), 'trois 1 3\n');
  assert.equal(await sortie(m, 'a=("" x ""); echo ${#a[@]}; for v in "${a[@]}"; do echo "[$v]"; done'), '3\n[]\n[x]\n[]\n');
  const r = await m.lancer('set -u; a=(1); echo ${a[0]}; echo ${a[5]}');
  assert.match(r.erreur, /non définie/);
});

test('tableaux : declare -a / -A, -p, local et arithmétique', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'declare -A h; h["x y"]=1; h["a b"]=2; echo ${#h[@]} "${h[x y]}"; declare -a l=(1 2); declare -p l; typeset -A q=([k]=v); declare -p q'), '2 1\ndeclare -a l=([0]="1" [1]="2")\ndeclare -A q=([k]="v" )\n');
  assert.equal(await sortie(m, 'f() { local -a loc=(1 2 3); loc[1]=9; echo ${loc[@]} $((loc[0]+loc[2])); }; f; echo "[${loc[@]}]"'), '1 9 3 4\n[]\n');
  assert.equal(await sortie(m, 'a=(1 2 3); i=0; while ((i < ${#a[@]})); do ((a[i] *= 10)); ((i++)); done; echo ${a[@]}; let "a[1]=a[0]+1"; echo ${a[1]}'), '10 20 30\n11\n');
  assert.equal(await sortie(m, 'declare -a x; declare -a y=(); declare -p x y'), 'declare -a x\ndeclare -a y=()\n');
  assert.equal(await sortie(m, 'set | grep "^t=" ; t=(a b); set | grep "^t="'), 't=([0]="a" [1]="b")\n');
});

test('tableaux : read -a, mapfile / readarray et leurs options', async () => {
  const m = await monde();
  assert.equal(await sortie(m, 'echo "a b c" | { read -a t; echo ${#t[@]} ${t[1]}; }'), '3 b\n');
  assert.equal(await sortie(m, 'echo a,b,,d | { IFS=, read -ra t; echo ${#t[@]} "[${t[2]}]" ${t[3]}; }'), '4 [] d\n');
  assert.equal(await sortie(m, 'printf "1\\n2\\n3\\n4\\n" | { readarray -t -s 1 -n 2 L; echo ${L[@]}; }'), '2 3\n');
  assert.equal(await sortie(m, 'printf "a:b:c" | { mapfile -d : -t P; echo ${#P[@]} ${P[2]}; }'), '3 c\n');
  assert.equal(await sortie(m, 'printf "x\\ny\\n" > f.txt; mapfile -t LIG < f.txt; echo ${LIG[@]} ${#MAPFILE[@]}'), 'x y 0\n');
  const r = await m.lancer('mapfile T');
  assert.equal(r.code, 1);
});

test('tableaux : le message d\'ancien refus a disparu, l\'aide parle des tableaux', async () => {
  const m = await monde();
  assert.match(await sortie(m, 'help'), /declare \[-aAinrxgp\].*-A tableau associatif.*-n référence/);
  assert.match(await sortie(m, 'help'), /\n  mapfile \[-t\]/);
  const en = await monde(terminalEn);
  assert.match(await sortie(en, 'help'), /-A associative array/);
  assert.match((await en.lancer('a=(1 | 2)')).erreur, /malformed array/);
});
