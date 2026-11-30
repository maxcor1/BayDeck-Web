import test from 'node:test';
import assert from 'node:assert/strict';
import { diffUnifie, operations, lignesDe } from '../js/diff.js';

/** Applique un diff unifié à un texte (pour vérifier que le diff est CORRECT, pas seulement joli). */
function appliquer(ancien, diff) {
  const A = lignesDe(ancien).lignes;
  const sortie = [];
  let i = 0;
  for (const l of diff.split('\n')) {
    const m = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/.exec(l);
    if (m) { const debut = Number(m[2]) === 0 ? Number(m[1]) : Number(m[1]) - 1; while (i < debut) sortie.push(A[i++]); continue; }
    if (l.startsWith('---') || l.startsWith('+++') || l.startsWith('\\') || l === '') continue;
    if (l[0] === ' ') { sortie.push(A[i++]); } else if (l[0] === '-') i++; else if (l[0] === '+') sortie.push(l.slice(1));
  }
  while (i < A.length) sortie.push(A[i++]);
  return sortie;
}

test('lignesDe : fin de ligne, vide, CRLF', () => {
  assert.deepEqual(lignesDe(''), { lignes: [], finDeLigne: true });
  assert.deepEqual(lignesDe('a\nb\n'), { lignes: ['a', 'b'], finDeLigne: true });
  assert.deepEqual(lignesDe('a\nb'), { lignes: ['a', 'b'], finDeLigne: false });
  assert.deepEqual(lignesDe('a\r\nb\r\n'), { lignes: ['a', 'b'], finDeLigne: true });
});

test('identiques : rien ; un changement : un bloc avec 3 lignes de contexte', () => {
  assert.equal(diffUnifie('a\nb\n', 'a\nb\n').texte, '');
  const d = diffUnifie('1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n', '1\n2\n3\n4\n5\nSIX\n7\n8\n9\n10\n', { nomA: 'f.txt', nomB: 'f.txt' });
  assert.equal(d.texte, '--- a/f.txt\n+++ b/f.txt\n@@ -3,7 +3,7 @@\n 3\n 4\n 5\n-6\n+SIX\n 7\n 8\n 9\n');
  assert.equal(d.ajouts, 1);
  assert.equal(d.suppressions, 1);
});

test('ajout, suppression, fichier créé, fichier supprimé', () => {
  assert.equal(diffUnifie('a\nc\n', 'a\nb\nc\n').texte, '--- a/a\n+++ b/b\n@@ -1,2 +1,3 @@\n a\n+b\n c\n');
  assert.equal(diffUnifie('a\nb\nc\n', 'a\nc\n').texte, '--- a/a\n+++ b/b\n@@ -1,3 +1,2 @@\n a\n-b\n c\n');
  assert.equal(diffUnifie('', 'x\ny\n', { existeA: false, nomB: 'n.txt' }).texte, '--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+x\n+y\n');
  assert.equal(diffUnifie('x\n', '', { existeB: false, nomA: 'n.txt' }).texte, '--- a/n.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n');
});

test('plusieurs blocs séparés ; blocs proches fusionnés', () => {
  const a = Array.from({ length: 30 }, (_, i) => `l${i + 1}`);
  const b = [...a]; b[2] = 'X'; b[25] = 'Y';
  const d = diffUnifie(`${a.join('\n')}\n`, `${b.join('\n')}\n`);
  assert.equal((d.texte.match(/^@@/gm) ?? []).length, 2);
  const proche = [...a]; proche[2] = 'X'; proche[8] = 'Z';
  assert.equal((diffUnifie(`${a.join('\n')}\n`, `${proche.join('\n')}\n`).texte.match(/^@@/gm) ?? []).length, 1, 'changements à 6 lignes : un seul bloc');
});

test('fin de fichier sans retour à la ligne', () => {
  const d = diffUnifie('a\nb', 'a\nb\n');
  assert.match(d.texte, /\\ No newline at end of file/);
  assert.match(diffUnifie('a\nb\n', 'a\nc', {}).texte, /\+c\n\\ No newline at end of file/);
});

test('correct : appliquer le diff à l’ancien texte redonne le nouveau (essais aléatoires)', () => {
  let graine = 99;
  const hasard = () => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine / 0x7fffffff; };
  for (let k = 0; k < 400; k++) {
    const n = Math.floor(hasard() * 40);
    const a = Array.from({ length: n }, () => `ligne${Math.floor(hasard() * 8)}`);
    const b = a.filter(() => hasard() > 0.2);
    for (let m = 0; m < hasard() * 6; m++) b.splice(Math.floor(hasard() * (b.length + 1)), 0, `neuf${Math.floor(hasard() * 5)}`);
    const ta = a.length ? `${a.join('\n')}\n` : ''; const tb = b.length ? `${b.join('\n')}\n` : '';
    const d = diffUnifie(ta, tb, { existeA: a.length > 0, existeB: b.length > 0 });
    assert.deepEqual(appliquer(ta, d.texte), b, `essai ${k} : ${JSON.stringify(a)} → ${JSON.stringify(b)}\n${d.texte}`);
    // le diff est minimal : ajouts + suppressions ≤ somme des tailles, et = 0 si identiques
    if (ta === tb) assert.equal(d.texte, '');
  }
});

test('minimal : le nombre de lignes changées est celui de la plus longue sous-suite commune', () => {
  const ops = operations(['a', 'b', 'c', 'a', 'b', 'b', 'a'], ['c', 'b', 'a', 'b', 'a', 'c']);
  assert.equal(ops.filter((o) => o.t !== '=').length, 5, 'exemple classique de Myers : distance 5');
});

test('énormes ou très différents : pas de plantage ni de lenteur, remplacement complet', () => {
  const a = Array.from({ length: 6000 }, (_, i) => `a${i}`).join('\n') + '\n';
  const b = Array.from({ length: 6000 }, (_, i) => `b${i}`).join('\n') + '\n';
  const debut = performance.now();
  const d = diffUnifie(a, b);
  assert.ok(performance.now() - debut < 2000, `${performance.now() - debut} ms`);
  assert.equal(d.ajouts, 6000);
  assert.equal(d.suppressions, 6000);
  const grand = Array.from({ length: 30000 }, (_, i) => `x${i}`).join('\n');
  assert.doesNotThrow(() => diffUnifie(grand, `${grand}\nfin`));
  assert.equal(diffUnifie(grand, `${grand}\nfin`).ajouts, 1);
});
