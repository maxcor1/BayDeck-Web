// Point d'entrée : charge les réglages, applique le thème et la langue, construit les deux barres
// (accueil et espace de travail), les fenêtres, les réglages, puis charge le disque et affiche la page
// demandée par l'adresse (« #projet/nom » = un projet ; sinon l'accueil).

import { charger, enregistrer, definirProjet, oublierProjet, renommerProjetReglages } from './store.js';
import { appliquerTheme, trouverTheme } from './themes.js';
import { FENETRES, etatDeDisposition } from './layouts.js';
import { creerFenetres } from './fenetres.js';
import { creerReglages } from './reglages.js';
import { creerAccueil } from './accueil.js';
import { creerExplorateur } from './explorateur.js';
import { ouvrirMenu } from './menu.js';
import { ICONES } from './icones.js';
import { T, LANGUES, langue, memoriserLangue } from './textes.js';
import { Disque } from './disque.js';
import { ouvrirBase } from './persistance.js';

const reglages = charger();
let minuterie = null;

/** Enregistre peu après le dernier changement (un glissement en produit des dizaines). */
function sauver() {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => enregistrer(reglages), 150);
}
/** Enregistre tout de suite (avant un rechargement). */
function sauverMaintenant() {
  clearTimeout(minuterie);
  enregistrer(reglages);
}

document.documentElement.lang = T.langue.code;
document.title = `${T.app.nom} ${T.app.badge}`;
appliquerTheme(document.documentElement, trouverTheme(reglages.theme));

const $ = (id) => document.getElementById(id);
const barreAccueil = $('barre-accueil');
const barre = $('barre');
const accueilEl = $('accueil');
const espace = $('espace');
const barreFenetres = $('fenetres-barre');
const boutonAimant = $('bouton-aimant');

// --- Barres : titres ---------------------------------------------------------------------------
$('logo-accueil').innerHTML = ICONES.logo;
const titreAccueil = $('titre-accueil');
titreAccueil.append(document.createTextNode(T.app.nom));
const exposant = document.createElement('sup');
exposant.textContent = T.app.badge;
titreAccueil.append(exposant);

const titre = $('titre');
titre.title = T.app.retourAccueil;
titre.setAttribute('aria-label', T.app.retourAccueil);
const logoPetit = document.createElement('span');
logoPetit.className = 'titre-logo';
logoPetit.innerHTML = ICONES.logo;
const nomTitre = document.createElement('span');
nomTitre.className = 'titre-nom';
nomTitre.textContent = T.app.nom;
const badge = document.createElement('span');
badge.className = 'badge-ide';
badge.textContent = T.app.badge;
titre.append(logoPetit, nomTitre, badge);
titre.addEventListener('click', () => { location.hash = ''; });

// --- Fenêtres de l'espace de travail -----------------------------------------------------------
const boutons = new Map();
function majBarre(etat) {
  for (const nom of FENETRES) boutons.get(nom).setAttribute('aria-pressed', String(etat[nom].visible));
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

// --- Langue et réglages (présents dans les deux barres) ---------------------------------------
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

function changerLangue(code) {
  if (code === langue) return;
  sauverMaintenant();
  if (memoriserLangue(code)) location.reload();
}

for (const outils of document.querySelectorAll('[data-outils]')) {
  const bLangue = document.createElement('button');
  bLangue.type = 'button';
  bLangue.className = 'bouton-icone bouton-langue';
  bLangue.innerHTML = ICONES.globe;
  bLangue.title = T.langue.changer;
  bLangue.setAttribute('aria-label', T.langue.changer);
  bLangue.setAttribute('aria-haspopup', 'menu');
  bLangue.setAttribute('aria-expanded', 'false');
  bLangue.addEventListener('click', () => ouvrirMenu(
    bLangue,
    Object.values(LANGUES).map((l) => ({ texte: l.langue.nom, coche: l.langue.code === langue, action: () => changerLangue(l.langue.code) })),
  ));
  const bReglages = document.createElement('button');
  bReglages.type = 'button';
  bReglages.className = 'bouton-icone bouton-reglages';
  bReglages.innerHTML = ICONES.reglages;
  bReglages.title = T.reglages;
  bReglages.setAttribute('aria-label', T.reglages);
  bReglages.setAttribute('aria-haspopup', 'dialog');
  bReglages.addEventListener('click', () => dialogueReglages.ouvrir());
  outils.append(bLangue, bReglages);
}

// Raccourci : Ctrl + virgule ouvre les réglages (comme DevStation).
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault();
    dialogueReglages.ouvrir();
  }
});

// --- Pages : accueil et projet -----------------------------------------------------------------
let disque = null;
let accueil = null;
let explorateur = null;
let projetCourant = null;

const contenuEditeur = fenetres.contenu('editeur');
const contenuExplorateur = fenetres.contenu('explorateur');
contenuExplorateur.classList.add('sans-marge');

/** Lit l'adresse : { page: 'accueil' } ou { page: 'projet', nom }. */
function lireRoute() {
  const m = location.hash.match(/^#projet\/(.+)$/);
  if (!m) return { page: 'accueil' };
  try { return { page: 'projet', nom: decodeURIComponent(m[1]) }; } catch { return { page: 'accueil' }; }
}

const adresseProjet = (nom) => `#projet/${encodeURIComponent(nom)}`;

function afficher(page) {
  const accueilVisible = page === 'accueil';
  barreAccueil.hidden = !accueilVisible;
  accueilEl.hidden = !accueilVisible;
  barre.hidden = accueilVisible;
  espace.hidden = accueilVisible;
}

function quitterProjet() {
  explorateur?.detruire();
  explorateur = null;
  projetCourant = null;
}

function ouvrirProjetPage(nom) {
  if (projetCourant !== nom) {
    quitterProjet();
    projetCourant = nom;
    contenuEditeur.querySelector('.bientot').textContent = T.bientot.editeur;
    explorateur = creerExplorateur(contenuExplorateur, disque, {
      racine: `/${nom}`,
      auOuvrir(chemin) {
        contenuEditeur.querySelector('.bientot').textContent = `${T.explorateur.fichierOuvert(chemin)} — ${T.bientot.editeur}`;
      },
    });
  }
  definirProjet(reglages, nom, Date.now());
  sauver();
  document.title = `${nom} — ${T.app.nom} ${T.app.badge}`;
  afficher('projet');
}

function route() {
  if (disque === null) return; // le disque n'est pas encore chargé
  const r = lireRoute();
  if (r.page === 'projet' && disque.type(`/${r.nom}`) === 'dossier') {
    ouvrirProjetPage(r.nom);
    return;
  }
  if (r.page === 'projet') { history.replaceState(null, '', location.pathname + location.search); } // projet inconnu
  quitterProjet();
  document.title = `${T.app.nom} ${T.app.badge}`;
  accueil.dessiner();
  afficher('accueil');
}
window.addEventListener('hashchange', route);

afficher('accueil'); // en attendant le disque

// --- Le disque virtuel -------------------------------------------------------------------------
// L'interface est utilisable pendant qu'il se charge. Si IndexedDB tarde trop ou refuse, on continue
// en mémoire : l'explorateur prévient alors que les fichiers seront perdus à la fermeture.
async function demarrerDisque() {
  const adaptateur = await Promise.race([ouvrirBase(), new Promise((ok) => setTimeout(() => ok(null), 4000))]);
  disque = new Disque(adaptateur);
  await disque.charger();
  accueil = creerAccueil(accueilEl, {
    disque,
    meta: () => reglages.projets,
    maintenant: () => Date.now(),
    ouvrirProjet(nom) { location.hash = adresseProjet(nom); },
    apresRenommage(ancien, nouveau) {
      renommerProjetReglages(reglages, ancien, nouveau);
      sauver();
      accueil.dessiner();
    },
    apresSuppression(nom) {
      oublierProjet(reglages, nom);
      sauver();
      accueil.dessiner();
    },
  });
  route();
  return disque;
}

// Pour les tests dans un vrai navigateur : `pret` se réalise quand le disque est chargé.
window.devstationWeb = { reglages, fenetres, disque: null, pret: null };
window.devstationWeb.pret = demarrerDisque().then((d) => { window.devstationWeb.disque = d; return true; });
