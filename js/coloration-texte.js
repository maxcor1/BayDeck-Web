// Découpeurs dédiés des formats « de texte » qui ne ressemblent pas à un langage de programmation : un différentiel (diff),
// un fichier ignore (.gitignore) et LaTeX. Fonctions pures, même format de jetons que coloration.js : { d, f, t, x? }.

function ajouter(sortie, d, f, t, x) {
  if (f > d) sortie.push(x ? { d, f, t, x } : { d, f, t });
}

const estLettre = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

// ------------------------------------------------------------------------------------------- Diff
const EN_TETE_DIFF = /^(diff |index |new file mode|deleted file mode|old mode|new mode|similarity index|dissimilarity index|rename from|rename to|copy from|copy to|Binary files)/;

/**
 * Un différentiel (format « unifié ») : en-têtes, blocs « @@ », lignes ajoutées (+) et retirées (-).
 * Les compteurs de chaque bloc (« @@ -1,3 +1,4 @@ ») disent combien de lignes lui appartiennent : « --- » et « +++ » à l'intérieur
 * d'un bloc sont des lignes retirées et ajoutées (« -- x » et « ++ y »), pas des en-têtes de fichier.
 */
export function colorerDiff(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  let anciennes = 0; let nouvelles = 0; // lignes qu'il reste à lire dans le bloc courant
  while (i < f0) {
    let e = t.indexOf('\n', i);
    if (e < 0 || e > f0) e = f0;
    const debut = t.slice(i, Math.min(e, i + 200));
    let type = null;
    const dansBloc = anciennes > 0 || nouvelles > 0;
    if (dansBloc && debut[0] === '+') { nouvelles--; type = 'diffajout'; }
    else if (dansBloc && debut[0] === '-') { anciennes--; type = 'diffretrait'; }
    else if (dansBloc && debut[0] === ' ') { anciennes--; nouvelles--; }
    else if (debut.startsWith('@@')) {
      type = 'motcle';
      const m = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(debut);
      anciennes = m ? Number(m[1] ?? 1) : 0;
      nouvelles = m ? Number(m[2] ?? 1) : 0;
    } else if (debut.startsWith('--- ') || debut.startsWith('+++ ') || EN_TETE_DIFF.test(debut)) { type = 'titre'; anciennes = nouvelles = 0; }
    else if (debut.startsWith('\\')) type = 'commentaire'; // « \ No newline at end of file »
    else if (debut[0] === '+') type = 'diffajout';
    else if (debut[0] === '-') type = 'diffretrait';
    if (type) ajouter(sortie, i, t[e - 1] === '\r' ? e - 1 : e, type);
    i = e + 1;
  }
  return sortie;
}

// -------------------------------------------------------------------------------------- Fichier ignore
/** Un fichier ignore : commentaires « # », négation « ! », jokers « * ? [ ] ». */
export function colorerIgnore(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  while (i < f0) {
    let e = t.indexOf('\n', i);
    if (e < 0 || e > f0) e = f0;
    let j = i;
    while (j < e && (t[j] === ' ' || t[j] === '\t')) j++;
    if (t[j] === '#') ajouter(sortie, j, e, 'commentaire');
    else {
      if (t[j] === '!') { ajouter(sortie, j, j + 1, 'motcle'); j++; }
      while (j < e) {
        const c = t[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '*' || c === '?') { let k = j + 1; while (c === '*' && k < e && t[k] === '*') k++; ajouter(sortie, j, k, 'attribut'); j = k; continue; }
        if (c === '[') { const k = t.indexOf(']', j + 1); if (k >= 0 && k < e) { ajouter(sortie, j, k + 1, 'attribut'); j = k + 1; continue; } }
        j++;
      }
    }
    i = e + 1;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------- LaTeX
const TITRES_TEX = new Set(['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'title', 'caption']);
const BRUTS_TEX = new Set(['verbatim', 'lstlisting', 'minted', 'comment']);

/** Le groupe « { … } » qui commence en i (accolades équilibrées, sur au plus 400 caractères) : sa fin, ou -1. */
function groupeTex(t, i, f0) {
  if (t[i] !== '{') return -1;
  let prof = 0;
  for (let j = i; j < f0 && j < i + 400; j++) {
    const c = t[j];
    if (c === '\\') { j++; continue; }
    if (c === '{') prof++;
    else if (c === '}') { prof--; if (prof === 0) return j + 1; }
  }
  return -1;
}

/** LaTeX : commentaires « % », commandes « \nom », environnements, titres de sections, formules mathématiques. */
export function colorerLatex(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  while (i < f0) {
    const c = t[i];
    if (c === '%') {
      let e = t.indexOf('\n', i);
      if (e < 0 || e > f0) e = f0;
      ajouter(sortie, i, e, 'commentaire');
      i = e + 1; continue;
    }
    if (c === '$') {
      const double = t[i + 1] === '$';
      const marque = double ? '$$' : '$';
      let j = i + marque.length;
      let fin = -1;
      for (; j < f0 && j < i + 3000; j++) {
        if (t[j] === '\\') { j++; continue; }
        if (t[j] === '\n' && /^\n[ \t\r]*\n/.test(t.slice(j, j + 40))) break; // une ligne vide finit le paragraphe
        if (t.startsWith(marque, j)) { fin = j + marque.length; break; }
      }
      if (fin > 0) { ajouter(sortie, i, fin, 'chaine'); i = fin; continue; }
      i++; continue;
    }
    if (c !== '\\') { i++; continue; }
    const suivant = t[i + 1];
    if (suivant === '[' || suivant === '(') {
      const fermeture = suivant === '[' ? '\\]' : '\\)';
      const k = t.indexOf(fermeture, i + 2);
      if (k >= 0 && k < f0 && k - i < 3000) { ajouter(sortie, i, k + 2, 'chaine'); i = k + 2; continue; }
      i += 2; continue;
    }
    if (!estLettre(suivant?.charCodeAt(0))) { i += 2; continue; } // « \\ », « \% », « \{ »… : un seul signe protégé
    let j = i + 1;
    while (j < f0 && estLettre(t.charCodeAt(j))) j++;
    const nom = t.slice(i + 1, j);
    if (t[j] === '*') j++;
    ajouter(sortie, i, j, 'motcle');
    i = j;
    if (nom === 'begin' || nom === 'end') {
      const g = groupeTex(t, i, f0);
      if (g > 0) {
        ajouter(sortie, i + 1, g - 1, 'type');
        const env = t.slice(i + 1, g - 1);
        i = g;
        if (nom === 'begin' && BRUTS_TEX.has(env)) {
          const fermeture = `\\end{${env}}`;
          const k = t.indexOf(fermeture, i);
          const fin = k >= 0 && k < f0 ? k : f0;
          ajouter(sortie, i, fin, env === 'comment' ? 'commentaire' : 'code');
          i = fin;
        }
      }
    } else if (TITRES_TEX.has(nom)) {
      let k = i;
      if (t[k] === '[') { const e = t.indexOf(']', k); if (e >= 0 && e < f0 && e - k < 200) k = e + 1; }
      const g = groupeTex(t, k, f0);
      if (g > 0) { ajouter(sortie, k + 1, g - 1, 'titre'); i = g; }
    }
  }
  return sortie;
}
