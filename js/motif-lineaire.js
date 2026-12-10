// Un motif de joker (« * », « ? », classes, caractères) testé SANS expression régulière contenant « .* ».
// Avec une expression régulière, « a*a*a*a*a*a*b » sur un nom long demande un temps qui croît comme la puissance du nombre d'étoiles
// (plus de 60 s sur 200 noms de 240 caractères : audit du 10 décembre 2026, point I). Ici : une seule reprise en arrière par étoile,
// donc au pire (longueur du texte) × (longueur du motif).
//
// `elements` : { c: 'x' } un caractère, { q: true } « ? », { cl: RegExp } une classe, { etoile: true, horsBarre?: true } « * ».
// `horsBarre` : l'étoile (et « ? ») ne franchit jamais un « / » (noms de fichiers) ; sinon tout est permis (comme fnmatch sans FNM_PATHNAME).

/** @returns {{ test(texte: string): boolean }} */
export function motifLineaire(elements, { nocase = false, horsBarre = false } = {}) {
  // Plusieurs étoiles de suite valent une seule étoile
  const el = [];
  for (const e of elements) { if (e.etoile && el.at(-1)?.etoile) continue; el.push(e); }
  const meme = nocase ? (a, b) => a === b || a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
  const un = (e, ch) => (e.q ? !(horsBarre && ch === '/') : e.cl ? e.cl.test(ch) : meme(e.c, ch));
  return {
    test(t) {
      const n = t.length; const m = el.length;
      let i = 0; let k = 0; let etoileK = -1; let reprise = 0;
      while (i < n) {
        if (k < m && el[k].etoile) { etoileK = k++; reprise = i; }
        else if (k < m && un(el[k], t[i])) { i++; k++; }
        else if (etoileK >= 0 && !(horsBarre && t[reprise] === '/')) { k = etoileK + 1; i = ++reprise; }
        else return false;
      }
      while (k < m && el[k].etoile) k++;
      return k === m;
    },
  };
}
