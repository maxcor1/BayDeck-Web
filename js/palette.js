// La palette : une boîte avec un champ de saisie qui filtre une liste et en fait choisir un élément au clavier.
// Elle sert à trois choses : les commandes (Ctrl + Maj + P), l'ouverture rapide d'un fichier (Ctrl + P) et le plan
// du fichier (Ctrl + Maj + L). La recherche floue est une fonction pure, testée.

import { T } from './textes.js';

/** Minuscules sans accents, pour comparer « theme » et « Thème ». */
export function plier(texte) {
  return texte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Score d'un texte pour une saisie (plus grand = meilleur), null s'il ne correspond pas. Chaque mot saisi doit
 * apparaître : tel quel (mieux en début de mot), sinon comme suite de lettres dans l'ordre (« nfi » trouve « Nouveau fichier »).
 */
export function scoreFlou(requete, texte) {
  const t = plier(texte);
  let total = 0;
  for (const mot of plier(requete).split(/\s+/).filter(Boolean)) {
    const position = t.indexOf(mot);
    if (position >= 0) {
      const debutDeMot = position === 0 || !/[\p{L}\p{N}]/u.test(t[position - 1]);
      total += 100 + (debutDeMot ? 40 : 0) - Math.min(position, 60);
      continue;
    }
    let dernier = -1; let score = 30; let depart = 0;
    for (const lettre of mot) {
      const i = t.indexOf(lettre, depart);
      if (i < 0) return null;
      if (dernier >= 0) score -= Math.min(i - dernier - 1, 10);
      dernier = i; depart = i + 1;
    }
    total += Math.max(score, 1);
  }
  return total;
}

/** Les éléments qui correspondent à la saisie, les meilleurs d'abord (tous, dans l'ordre d'origine, si elle est vide). */
export function filtrer(requete, elements) {
  if (requete.trim() === '') return [...elements];
  return elements
    .map((e, i) => ({ e, i, s: scoreFlou(requete, e.libelle) }))
    .filter((x) => x.s !== null)
    .sort((x, y) => y.s - x.s || x.i - y.i)
    .map((x) => x.e);
}

const MAX_AFFICHES = 200;
let compteur = 0;

/**
 * Ouvre la palette.
 * @param {object} p { titre, indication (texte du champ), elements: [{ libelle, indice? }], vide (texte quand il n'y a rien à proposer) }
 * @returns l'élément choisi, ou null si on ferme
 */
export function ouvrirPalette({ titre, indication, elements, vide = T.palette.aucun }) {
  return new Promise((fini) => {
    const id = `palette-${++compteur}`;
    const dialogue = document.createElement('dialog');
    dialogue.className = 'palette';
    dialogue.setAttribute('aria-label', titre);
    const champ = document.createElement('input');
    champ.type = 'text';
    champ.className = 'palette-champ';
    champ.placeholder = indication;
    champ.setAttribute('aria-label', titre);
    champ.setAttribute('role', 'combobox');
    champ.setAttribute('aria-expanded', 'true');
    champ.setAttribute('aria-controls', `${id}-liste`);
    champ.setAttribute('aria-autocomplete', 'list');
    champ.autocomplete = 'off';
    champ.spellcheck = false;
    const liste = document.createElement('ul');
    liste.className = 'palette-liste';
    liste.id = `${id}-liste`;
    liste.setAttribute('role', 'listbox');
    liste.setAttribute('aria-label', titre);
    const etat = document.createElement('p');
    etat.className = 'palette-etat';
    etat.setAttribute('role', 'status');
    dialogue.append(champ, liste, etat);
    document.body.append(dialogue);

    let trouves = [];
    let index = 0;
    let resultat = null;
    let fait = false;
    const terminer = () => { if (fait) return; fait = true; dialogue.remove(); fini(resultat); };

    function marquer() {
      [...liste.children].forEach((li, i) => {
        li.setAttribute('aria-selected', String(i === index));
        if (i === index) { li.scrollIntoView?.({ block: 'nearest' }); champ.setAttribute('aria-activedescendant', li.id); }
      });
      if (liste.children.length === 0) champ.removeAttribute('aria-activedescendant');
    }
    function dessiner() {
      trouves = filtrer(champ.value, elements);
      index = Math.min(index, Math.max(0, trouves.length - 1));
      liste.replaceChildren();
      trouves.slice(0, MAX_AFFICHES).forEach((e, i) => {
        const li = document.createElement('li');
        li.id = `${id}-${i}`;
        li.className = 'palette-element';
        li.setAttribute('role', 'option');
        const nom = document.createElement('span');
        nom.className = 'palette-libelle';
        nom.textContent = e.libelle;
        li.append(nom);
        if (e.indice) { const x = document.createElement('span'); x.className = 'palette-indice'; x.textContent = e.indice; li.append(x); }
        li.addEventListener('mousemove', () => { if (index !== i) { index = i; marquer(); } });
        li.addEventListener('click', () => choisir(i));
        liste.append(li);
      });
      etat.textContent = trouves.length === 0 ? (elements.length === 0 ? vide : T.palette.aucun) : T.palette.resultats(trouves.length); // « vide » : il n'y a rien du tout à proposer ; sinon, la saisie ne correspond à rien
      marquer();
    }
    function choisir(i) {
      if (!trouves[i]) return;
      resultat = trouves[i];
      dialogue.close();
      terminer();
    }

    champ.addEventListener('input', () => { index = 0; dessiner(); });
    champ.addEventListener('keydown', (e) => {
      const n = Math.min(trouves.length, MAX_AFFICHES);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (n > 0) { index = (index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; marquer(); }
        e.preventDefault();
      } else if (e.key === 'PageDown' || e.key === 'PageUp') {
        if (n > 0) { index = Math.max(0, Math.min(n - 1, index + (e.key === 'PageDown' ? 8 : -8))); marquer(); }
        e.preventDefault();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choisir(index);
      }
    });
    dialogue.addEventListener('mousedown', (e) => { if (e.target === dialogue) { dialogue.close(); terminer(); } }); // un clic à côté ferme
    dialogue.addEventListener('close', terminer);
    dialogue.addEventListener('cancel', () => setTimeout(terminer, 0)); // Échap : on attend la fermeture native (elle rend le focus)
    dessiner();
    dialogue.showModal();
    champ.focus();
  });
}
