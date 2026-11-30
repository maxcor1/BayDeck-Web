// Les fenêtres de l'espace de travail : affichage, déplacement, redimensionnement, aimantation,
// bordures et ouverture/fermeture. Les positions sont gardées en fractions de l'espace de travail
// (elles suivent donc la taille de la page) et converties en pixels pour l'affichage.

import { FENETRES } from './layouts.js';
import { ICONES } from './icones.js';
import { T } from './textes.js';
import {
  aimanterDeplacement, aimanterRedimension, garderDedans, redimensionner, TAILLE_MINI,
} from './snap.js';

const POIGNEES = [
  { bords: { haut: true }, classe: 'n' },
  { bords: { bas: true }, classe: 's' },
  { bords: { gauche: true }, classe: 'o' },
  { bords: { droite: true }, classe: 'e' },
  { bords: { haut: true, gauche: true }, classe: 'no' },
  { bords: { haut: true, droite: true }, classe: 'ne' },
  { bords: { bas: true, gauche: true }, classe: 'so' },
  { bords: { bas: true, droite: true }, classe: 'se' },
];

const arrondi = (v) => Math.round(v * 10000) / 10000;

/**
 * @param {HTMLElement} espace  la zone où vivent les fenêtres
 * @param {object} options { etat, aimantation, bordures, auChangement }
 */
export function creerFenetres(espace, options) {
  let etat = structuredClone(options.etat);
  let aimantation = options.aimantation;
  const elements = new Map();
  let ordre = 1;

  const limites = () => ({ w: espace.clientWidth, h: espace.clientHeight });

  function rectPx(nom) {
    const { w, h } = limites();
    const [fx, fy, fw, fh] = etat[nom].rect;
    return { x: Math.round(fx * w), y: Math.round(fy * h), w: Math.round(fw * w), h: Math.round(fh * h) };
  }

  function appliquerPx(element, r) {
    element.style.left = `${r.x}px`;
    element.style.top = `${r.y}px`;
    element.style.width = `${r.w}px`;
    element.style.height = `${r.h}px`;
  }

  function placer(nom) {
    const element = elements.get(nom);
    element.hidden = !etat[nom].visible;
    appliquerPx(element, rectPx(nom));
  }

  function placerTout() {
    for (const nom of FENETRES) placer(nom);
  }

  function enregistrerRect(nom, r) {
    const { w, h } = limites();
    if (w === 0 || h === 0) return;
    etat[nom].rect = [arrondi(r.x / w), arrondi(r.y / h), arrondi(r.w / w), arrondi(r.h / h)];
    options.auChangement?.(etat);
  }

  /** Les rectangles (px) des AUTRES fenêtres visibles : les cibles de l'aimantation. */
  function autres(nom) {
    return FENETRES.filter((n) => n !== nom && etat[n].visible).map(rectPx);
  }

  function monter(nom) {
    elements.get(nom).style.zIndex = String(++ordre);
  }

  /** Démarre un geste (déplacement ou redimensionnement) sur la fenêtre `nom`. */
  function geste(evenement, nom, appliquer) {
    if (evenement.button !== undefined && evenement.button !== 0) return;
    const element = elements.get(nom);
    const depart = rectPx(nom);
    const x0 = evenement.clientX;
    const y0 = evenement.clientY;
    const cibles = autres(nom);
    const cadre = limites();
    monter(nom);
    element.classList.add('en-geste');
    espace.classList.add('en-geste');
    const identifiant = evenement.pointerId;
    element.setPointerCapture?.(identifiant);
    let dernier = depart;

    const bouger = (e) => {
      if (e.pointerId !== identifiant) return;
      dernier = appliquer(depart, e.clientX - x0, e.clientY - y0, cadre, cibles);
      appliquerPx(element, dernier);
    };
    const finir = (e) => {
      if (e.pointerId !== identifiant) return;
      element.removeEventListener('pointermove', bouger);
      element.removeEventListener('pointerup', finir);
      element.removeEventListener('pointercancel', finir);
      element.classList.remove('en-geste');
      espace.classList.remove('en-geste');
      enregistrerRect(nom, dernier);
    };
    element.addEventListener('pointermove', bouger);
    element.addEventListener('pointerup', finir);
    element.addEventListener('pointercancel', finir);
    evenement.preventDefault();
  }

  const calculerDeplacement = (depart, dx, dy, cadre, cibles) => {
    let r = garderDedans({ ...depart, x: depart.x + dx, y: depart.y + dy }, cadre);
    if (aimantation) r = garderDedans(aimanterDeplacement(r, cadre, cibles), cadre);
    return r;
  };

  const calculerRedimension = (bords) => (depart, dx, dy, cadre, cibles) => {
    const r = redimensionner(depart, bords, dx, dy, cadre);
    if (!aimantation) return r;
    // Le collage ne doit jamais ramener la fenêtre sous la taille minimale.
    const colle = aimanterRedimension(r, bords, cadre, cibles);
    return colle.w >= TAILLE_MINI.w && colle.h >= TAILLE_MINI.h ? colle : r;
  };

  /** Déplacement ou redimensionnement au clavier (fleches ; Ctrl : taille ; Maj : grand pas). */
  function touche(e, nom) {
    const fleches = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const sens = fleches[e.key];
    if (!sens) return;
    const pas = e.shiftKey ? 50 : 10;
    const depart = rectPx(nom);
    const cadre = limites();
    const r = e.ctrlKey
      ? redimensionner(depart, { droite: true, bas: true }, sens[0] * pas, sens[1] * pas, cadre)
      : garderDedans({ ...depart, x: depart.x + sens[0] * pas, y: depart.y + sens[1] * pas }, cadre);
    appliquerPx(elements.get(nom), r);
    enregistrerRect(nom, r);
    e.preventDefault();
  }

  function construire(nom) {
    const titre = T.fenetres[nom];
    const element = document.createElement('section');
    element.className = `fenetre fenetre-${nom}`;
    element.dataset.fenetre = nom;
    element.setAttribute('role', 'region');
    element.setAttribute('aria-label', titre);
    element.innerHTML =
      `<header class="fenetre-entete" tabindex="0" aria-label="${T.deplacerFenetre(titre)}">` +
      `<span class="fenetre-icone">${ICONES[nom]}</span>` +
      `<span class="fenetre-titre">${titre}</span>` +
      `<button type="button" class="fenetre-fermer bouton-icone" aria-label="${T.fermerFenetre(titre)}">${ICONES.fermer}</button>` +
      `</header>` +
      `<div class="fenetre-contenu"><p class="bientot">${T.bientot[nom] ?? ""}</p></div>`;
    for (const poignee of POIGNEES) {
      const p = document.createElement('div');
      p.className = `poignee poignee-${poignee.classe}`;
      p.addEventListener('pointerdown', (e) => geste(e, nom, calculerRedimension(poignee.bords)));
      element.append(p);
    }
    const entete = element.querySelector('.fenetre-entete');
    entete.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      geste(e, nom, calculerDeplacement);
    });
    entete.addEventListener('keydown', (e) => touche(e, nom));
    element.addEventListener('pointerdown', () => monter(nom), true);
    element.querySelector('.fenetre-fermer').addEventListener('click', () => definirVisible(nom, false));
    elements.set(nom, element);
    espace.append(element);
  }

  function definirVisible(nom, visible) {
    if (etat[nom].visible === visible) return;
    etat[nom].visible = visible;
    placer(nom);
    if (visible) monter(nom);
    options.auChangement?.(etat);
  }

  for (const nom of FENETRES) construire(nom);
  placerTout();
  espace.classList.toggle('sans-bordures', !options.bordures);
  new ResizeObserver(placerTout).observe(espace);

  return {
    /** État actuel : { fenetre: { rect, visible } } (copie). */
    etat: () => structuredClone(etat),
    visible: (nom) => etat[nom].visible,
    /** La zone de contenu d'une fenêtre : les outils s'y installent. */
    contenu: (nom) => elements.get(nom).querySelector('.fenetre-contenu'),
    basculer: (nom) => definirVisible(nom, !etat[nom].visible),
    appliquerEtat(nouveau) {
      etat = structuredClone(nouveau);
      placerTout();
      options.auChangement?.(etat);
    },
    definirAimantation(valeur) { aimantation = valeur; },
    definirBordures(valeur) { espace.classList.toggle('sans-bordures', !valeur); },
  };
}
