// Point d'entrée : charge les réglages, applique le thème, crée la barre, les fenêtres et les réglages.

import { charger, enregistrer } from './store.js';
import { appliquerTheme, trouverTheme } from './themes.js';
import { FENETRES, etatDeDisposition } from './layouts.js';
import { creerFenetres } from './fenetres.js';
import { creerReglages } from './reglages.js';
import { ICONES } from './icones.js';
import { T } from './textes.js';

const reglages = charger();
let minuterie = null;

/** Enregistre peu après le dernier changement (un glissement en produit des dizaines). */
function sauver() {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => enregistrer(reglages), 150);
}

appliquerTheme(document.documentElement, trouverTheme(reglages.theme));

const espace = document.getElementById('espace');
const barreFenetres = document.getElementById('fenetres-barre');
const boutonAimant = document.getElementById('bouton-aimant');
const boutonReglages = document.getElementById('bouton-reglages');

const boutons = new Map();

function majBarre(etat) {
  for (const nom of FENETRES) {
    const b = boutons.get(nom);
    b.setAttribute('aria-pressed', String(etat[nom].visible));
  }
}

const fenetres = creerFenetres(espace, {
  etat: reglages.fenetres,
  aimantation: reglages.aimantation,
  bordures: reglages.bordures,
  auChangement(etat) {
    reglages.fenetres = structuredClone(etat);
    majBarre(etat);
    sauver();
  },
});

for (const nom of FENETRES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `bouton-fenetre bouton-fenetre-${nom}`;
  b.dataset.bouton = nom;
  b.innerHTML = `<span class="bouton-icone-fenetre">${ICONES[nom]}</span><span>${T.fenetres[nom]}</span>`;
  b.addEventListener('click', () => fenetres.basculer(nom));
  boutons.set(nom, b);
  barreFenetres.append(b);
}
majBarre(fenetres.etat());

function majAimant() {
  boutonAimant.setAttribute('aria-pressed', String(reglages.aimantation));
  boutonAimant.title = reglages.aimantation ? T.aimantOn : T.aimantOff;
  boutonAimant.setAttribute('aria-label', boutonAimant.title);
}
boutonAimant.innerHTML = ICONES.aimant;
majAimant();
boutonAimant.addEventListener('click', () => {
  reglages.aimantation = !reglages.aimantation;
  fenetres.definirAimantation(reglages.aimantation);
  majAimant();
  sauver();
});

boutonReglages.innerHTML = ICONES.reglages;
boutonReglages.title = T.reglages;
boutonReglages.setAttribute('aria-label', T.reglages);

const dialogueReglages = creerReglages({
  lireReglages: () => reglages,
  choisirDisposition(id) {
    reglages.disposition = id;
    fenetres.appliquerEtat(etatDeDisposition(id));
  },
  choisirTheme(id) {
    reglages.theme = id;
    appliquerTheme(document.documentElement, trouverTheme(id));
    sauver();
  },
  definirBordures(valeur) {
    reglages.bordures = valeur;
    fenetres.definirBordures(valeur);
    sauver();
  },
});
boutonReglages.addEventListener('click', () => dialogueReglages.ouvrir());

// Raccourci : Ctrl + virgule ouvre les réglages (comme DevStation).
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault();
    dialogueReglages.ouvrir();
  }
});

// Pour les tests dans un vrai navigateur.
window.devstationWeb = { reglages, fenetres };
