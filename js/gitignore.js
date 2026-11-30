// Les règles d'un fichier .gitignore : quels fichiers et dossiers un projet Git laisse de côté. Sert à la
// recherche dans le projet (qui ignore par défaut ce que Git ignore). Fonctions pures, testées.
//
// Prises en charge : lignes vides et commentaires (#), négation (!), « / » final (dossiers seulement),
// « / » au début ou au milieu (motif relatif au dossier du .gitignore), *, ?, [abc], [!abc], ** , \ (échappement).
// Comme Git : si un dossier est ignoré, rien de ce qu'il contient ne peut être « réinclus ».

const SPECIAUX = /[\\^$.|+(){}]/;

/** Transforme un motif de .gitignore (sans « ! » ni « / » final) en expression régulière. */
function motifVersRegex(motif, ancre) {
  let r = '';
  let i = 0;
  const n = motif.length;
  while (i < n) {
    const c = motif[i];
    if (c === '\\' && i + 1 < n) { r += motif[i + 1].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); i += 2; continue; }
    if (c === '*') {
      if (motif[i + 1] === '*') {
        const avant = i === 0 || motif[i - 1] === '/';
        const apres = i + 2 >= n || motif[i + 2] === '/';
        if (avant && apres) {
          if (i + 2 >= n) { r += '.*'; i += 2; continue; } // « a/** » : tout ce qui est dans a
          r += '(?:.*/)?'; i += 3; continue; // « **/ » : zéro ou plusieurs dossiers
        }
      }
      r += '[^/]*'; i++; continue;
    }
    if (c === '?') { r += '[^/]'; i++; continue; }
    if (c === '[') {
      const fin = motif.indexOf(']', i + 2);
      if (fin > 0) {
        let classe = motif.slice(i + 1, fin);
        if (classe[0] === '!') classe = `^${classe.slice(1)}`;
        r += `[${classe.replace(/\\/g, '\\\\')}]`;
        i = fin + 1; continue;
      }
    }
    r += SPECIAUX.test(c) ? `\\${c}` : c;
    i++;
  }
  try { return new RegExp(ancre ? `^${r}$` : `(?:^|/)${r}$`); } catch { return null; }
}

/** Lit le texte d'un .gitignore : une liste de règles { regex, nie, dossier }. */
export function lireRegles(texte) {
  const regles = [];
  for (let ligne of texte.split(/\r?\n/)) {
    ligne = ligne.replace(/(?<!\\)\s+$/, ''); // espaces de fin non protégés
    if (ligne === '' || ligne[0] === '#') continue;
    let nie = false;
    if (ligne[0] === '!') { nie = true; ligne = ligne.slice(1); } else if (ligne.startsWith('\\!') || ligne.startsWith('\\#')) ligne = ligne.slice(1);
    let dossier = false;
    if (ligne.endsWith('/')) { dossier = true; ligne = ligne.replace(/\/+$/, ''); }
    if (ligne === '') continue;
    const ancre = ligne.includes('/');
    if (ligne[0] === '/') ligne = ligne.slice(1);
    const regex = motifVersRegex(ligne, ancre);
    if (regex) regles.push({ regex, nie, dossier });
  }
  return regles;
}

/**
 * @param fichiers [{ dossier, texte }] : chaque .gitignore, `dossier` étant son dossier relatif à la racine du projet
 *        ('' pour la racine, 'src' pour src/.gitignore)
 * @returns (chemin relatif, estDossier) => bool
 */
export function creerIgnoreur(fichiers) {
  const jeux = fichiers
    .map((f) => ({ dossier: f.dossier.replace(/^\/+|\/+$/g, ''), regles: lireRegles(f.texte) }))
    .filter((j) => j.regles.length > 0)
    .sort((a, b) => a.dossier.split('/').length - b.dossier.split('/').length);

  function ignoreSeul(chemin, estDossier) {
    let ignore = false;
    for (const j of jeux) {
      let relatif;
      if (j.dossier === '') relatif = chemin;
      else if (chemin.startsWith(`${j.dossier}/`)) relatif = chemin.slice(j.dossier.length + 1);
      else continue;
      for (const r of j.regles) {
        if (r.dossier && !estDossier) continue;
        if (r.regex.test(relatif)) ignore = !r.nie;
      }
    }
    return ignore;
  }

  return (chemin, estDossier = false) => {
    const morceaux = chemin.split('/').filter(Boolean);
    let courant = '';
    for (let i = 0; i < morceaux.length; i++) {
      courant = courant ? `${courant}/${morceaux[i]}` : morceaux[i];
      const dernier = i === morceaux.length - 1;
      if (ignoreSeul(courant, dernier ? estDossier : true)) return true;
    }
    return false;
  };
}
