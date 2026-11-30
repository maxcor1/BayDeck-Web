// Différences entre deux textes, ligne par ligne, au format « unifié » de `git diff`. Algorithme de Myers (celui de Git),
// avec retrait préalable du début et de la fin communs. Fonctions pures, testées avec `node --test`.

const LIMITE_LIGNES = 40000;
const LIMITE_DISTANCE = 3000; // au-delà : les textes sont trop différents, on les montre comme un remplacement complet

/** Découpe en lignes (sans les fins de ligne) ; retourne aussi si le texte se termine par une fin de ligne. */
export function lignesDe(texte) {
  if (texte === '') return { lignes: [], finDeLigne: true };
  const brut = texte.split('\n');
  const fin = brut.at(-1) === '';
  if (fin) brut.pop();
  return { lignes: brut.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l)), finDeLigne: fin };
}

/**
 * Les opérations qui transforment `a` en `b` : [{ t: '=' | '-' | '+', i, j }] (i : indice dans a, j : indice dans b).
 * Retourne null si les textes sont trop gros ou trop différents (l'appelant montre alors un remplacement complet).
 */
export function operations(a, b) {
  let debut = 0;
  while (debut < a.length && debut < b.length && a[debut] === b[debut]) debut++;
  let finA = a.length; let finB = b.length;
  while (finA > debut && finB > debut && a[finA - 1] === b[finB - 1]) { finA--; finB--; }
  const ops = [];
  for (let k = 0; k < debut; k++) ops.push({ t: '=', i: k, j: k });
  const n = finA - debut; const m = finB - debut;
  if (n + m > LIMITE_LIGNES) return null;
  if (n === 0 || m === 0) {
    for (let k = 0; k < n; k++) ops.push({ t: '-', i: debut + k, j: debut });
    for (let k = 0; k < m; k++) ops.push({ t: '+', i: debut + n, j: debut + k });
  } else {
    // Myers : trace[d] = copie de V après l'étape d
    const max = Math.min(n + m, LIMITE_DISTANCE);
    const decalage = max + 1;
    let v = new Int32Array(2 * max + 3);
    const trace = [];
    let trouve = -1;
    for (let d = 0; d <= max && trouve < 0; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && v[decalage + k - 1] < v[decalage + k + 1])) x = v[decalage + k + 1];
        else x = v[decalage + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[debut + x] === b[debut + y]) { x++; y++; }
        v[decalage + k] = x;
        if (x >= n && y >= m) { trouve = d; break; }
      }
    }
    if (trouve < 0) return null;
    // Retour en arrière
    const inverses = [];
    let x = n; let y = m;
    for (let d = trouve; d > 0; d--) {
      const vd = trace[d];
      const k = x - y;
      const precedent = (k === -d || (k !== d && vd[decalage + k - 1] < vd[decalage + k + 1])) ? k + 1 : k - 1;
      const xPrec = vd[decalage + precedent];
      const yPrec = xPrec - precedent;
      while (x > xPrec && y > yPrec) { x--; y--; inverses.push({ t: '=', i: debut + x, j: debut + y }); }
      if (x === xPrec) { y--; inverses.push({ t: '+', i: debut + x, j: debut + y }); } else { x--; inverses.push({ t: '-', i: debut + x, j: debut + y }); }
    }
    while (x > 0 && y > 0) { x--; y--; inverses.push({ t: '=', i: debut + x, j: debut + y }); }
    ops.push(...inverses.reverse());
  }
  for (let k = 0; k < a.length - finA; k++) ops.push({ t: '=', i: finA + k, j: finB + k });
  return ops;
}

/**
 * Le « diff unifié » entre deux textes.
 * @param opts { nomA, nomB, contexte, existeA, existeB } : « existeA: false » : fichier créé (--- /dev/null)
 * @returns { texte, ajouts, suppressions } ; texte === '' si les deux textes sont identiques
 */
export function diffUnifie(ancien, nouveau, { nomA = 'a', nomB = 'b', contexte = 3, existeA = true, existeB = true } = {}) {
  if (ancien === nouveau && existeA === existeB) return { texte: '', ajouts: 0, suppressions: 0 };
  const A = lignesDe(ancien); const B = lignesDe(nouveau);
  let ops = operations(A.lignes, B.lignes);
  if (ops === null) {
    ops = [...A.lignes.map((_, i) => ({ t: '-', i, j: 0 })), ...B.lignes.map((_, j) => ({ t: '+', i: A.lignes.length, j }))];
  }
  const sortie = [`--- ${existeA ? `a/${nomA}` : '/dev/null'}`, `+++ ${existeB ? `b/${nomB}` : '/dev/null'}`];
  let ajouts = 0; let suppressions = 0;
  // Regroupe les opérations en blocs (hunks) avec `contexte` lignes autour des changements
  let indicesChanges = ops.map((o, k) => (o.t === '=' ? -1 : k)).filter((k) => k >= 0);
  if (indicesChanges.length === 0) {
    if (ops.length === 0) return { texte: `${sortie.join('\n')}\n`, ajouts: 0, suppressions: 0 };
    // Mêmes lignes, mais la dernière a (ou n'a plus) sa fin de ligne : comme Git, on montre la dernière ligne retirée puis ajoutée.
    const dernier = ops.pop();
    ops.push({ t: '-', i: dernier.i, j: dernier.j }, { t: '+', i: dernier.i + 1, j: dernier.j });
    indicesChanges = [ops.length - 2, ops.length - 1];
  }
  const blocs = [];
  let courant = null;
  for (const k of indicesChanges) {
    const d = Math.max(0, k - contexte); const f = Math.min(ops.length, k + contexte + 1);
    if (courant && d <= courant.f) courant.f = f; else { courant = { d, f }; blocs.push(courant); }
  }
  for (const b of blocs) {
    const lignes = ops.slice(b.d, b.f);
    const debutA = lignes.find((o) => o.t !== '+')?.i ?? (ops[b.d]?.i ?? 0);
    const debutB = lignes.find((o) => o.t !== '-')?.j ?? (ops[b.d]?.j ?? 0);
    const nA = lignes.filter((o) => o.t !== '+').length;
    const nB = lignes.filter((o) => o.t !== '-').length;
    sortie.push(`@@ -${nA === 0 ? debutA : debutA + 1},${nA} +${nB === 0 ? debutB : debutB + 1},${nB} @@`);
    for (const o of lignes) {
      if (o.t === '=') sortie.push(` ${A.lignes[o.i]}`);
      else if (o.t === '-') { sortie.push(`-${A.lignes[o.i]}`); suppressions++; if (o.i === A.lignes.length - 1 && !A.finDeLigne) sortie.push('\\ No newline at end of file'); }
      else { sortie.push(`+${B.lignes[o.j]}`); ajouts++; if (o.j === B.lignes.length - 1 && !B.finDeLigne) sortie.push('\\ No newline at end of file'); }
    }
  }
  return { texte: `${sortie.join('\n')}\n`, ajouts, suppressions };
}
