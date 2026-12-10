// Le nom de l'application, écrit en deux temps (« Bay » + « Deck ») dans la police du nom, aux couleurs du thème :
// la première partie a la couleur du texte, la seconde un dégradé qui suit l'accent du thème (comme le logo).
import { POLICE_MARQUE_WOFF2 } from './police-donnees.js';

export const FAMILLE_MARQUE = 'Marque Titre';

/** Coupe un nom en deux à sa dernière majuscule : « BayDeck » → [« Bay », « Deck »], « DevStation » → [« Dev », « Station »]. */
export function separerNom(nom) {
  const m = /^(.+?)([A-ZÀ-Ý][^A-ZÀ-Ý]*)$/.exec(nom);
  return m ? [m[1], m[2]] : [nom, ''];
}

/** Le nom en deux morceaux stylés (le texte reste « BayDeck » pour les lecteurs d'écran et la copie). */
export function creerNomMarque(nom) {
  const [debut, fin] = separerNom(nom);
  const e = document.createElement('span');
  e.className = 'marque';
  const a = document.createElement('span');
  a.className = 'marque-debut';
  a.textContent = debut;
  e.append(a);
  if (fin) {
    const b = document.createElement('span');
    b.className = 'marque-fin';
    b.textContent = fin;
    e.append(b);
  }
  return e;
}

/** Charge la police du nom (embarquée) ; sans elle, le nom s'affiche dans la police du système. */
export function chargerPoliceMarque() {
  if (typeof FontFace === 'undefined' || !document.fonts) return Promise.resolve(false);
  const face = new FontFace(FAMILLE_MARQUE, `url(${POLICE_MARQUE_WOFF2})`);
  return face.load().then(() => { document.fonts.add(face); return true; }).catch(() => false);
}
