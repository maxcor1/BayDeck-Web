// Outils communs des analyses : fabrication d'un problème, texte « masqué » (sans commentaires ni contenu des
// chaînes) pour pouvoir chercher des motifs sans se tromper. Fonctions pures.

/** Un problème : { code, severite: 'erreur' | 'avertissement', d, f, params }. */
export function creer(code, severite, d, f, params = {}) {
  return { code, severite, d, f, params };
}

/**
 * Le texte avec les commentaires et l'intérieur des chaînes remplacés par des espaces (les fins de ligne et les
 * positions restent les mêmes : un décalage du texte masqué est un décalage du texte d'origine). Les guillemets
 * sont gardés pour les chaînes courtes (on voit qu'il y avait une chaîne) ; les chaînes à triples guillemets
 * disparaissent entièrement.
 */
export function masquer(t, tokens) {
  const vider = (s) => s.replace(/[^\n]/g, ' ');
  let sortie = '';
  let pos = 0;
  for (const j of tokens) {
    if (j.d < pos || j.f > t.length) continue;
    if (j.t === 'commentaire') {
      sortie += t.slice(pos, j.d) + vider(t.slice(j.d, j.f));
    } else if (j.t === 'chaine' || j.t === 'regex' || j.t === 'code' || j.t === 'bloc' || (j.t === 'propriete' && (t[j.d] === '"' || t[j.d] === "'" || t[j.d] === '`') && j.f - j.d > 1)) {
      const texte = t.slice(j.d, j.f);
      const triple = texte.length >= 6 && /^("""|''')/.test(texte);
      // Un texte à triples guillemets ne garde que son premier caractère : la ligne reste une « instruction » (docstring Python).
      if (j.t === 'code' || j.t === 'bloc') sortie += t.slice(pos, j.d) + vider(texte);
      else if (triple) sortie += t.slice(pos, j.d) + texte[0] + vider(texte.slice(1));
      else if (texte.length >= 2) sortie += t.slice(pos, j.d) + texte[0] + vider(texte.slice(1, -1)) + texte.at(-1);
      else sortie += t.slice(pos, j.d) + texte;
    } else continue;
    pos = j.f;
  }
  return sortie + t.slice(pos);
}

/** Les analyses ligne par ligne ignorent les lignes plus longues (fichiers minifiés ou données) : elles seraient lentes et sans intérêt. */
export const LIGNE_MAX = 4000;

/** Début de chaque ligne (positions). */
export function debuts(t) {
  const d = [0];
  for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) d.push(i + 1);
  return d;
}

/** Les lignes d'un texte avec leur décalage de début : [{ texte, d }]. */
export function lignes(t) {
  const sortie = [];
  let d = 0;
  for (;;) {
    const fin = t.indexOf('\n', d);
    if (fin < 0) { sortie.push({ texte: t.slice(d), d }); break; }
    sortie.push({ texte: t.slice(d, fin), d });
    d = fin + 1;
  }
  return sortie;
}

/** Applique une expression régulière globale et appelle `f(match)` pour chaque correspondance (protégé contre les boucles vides). */
export function chaqueCorrespondance(re, texte, f) {
  re.lastIndex = 0;
  for (let m = re.exec(texte); m !== null; m = re.exec(texte)) {
    if (m[0] === '') { re.lastIndex++; continue; }
    f(m);
  }
}
