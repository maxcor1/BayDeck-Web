// Point d'entrée : charge les réglages, applique le thème et la langue, construit les deux barres
// (accueil et espace de travail), les fenêtres, les réglages, puis charge le disque et affiche la page
// demandée par l'adresse (« #projet/nom » = un projet ; sinon l'accueil).

import {
  charger, enregistrer, definirProjet, definirDeplies, oublierProjet, renommerProjetReglages, diagnosticsDe, aDiagnosticsProjet, definirDiagnosticsProjet,
} from './store.js';
import { appliquerTheme, trouverTheme, THEMES } from './themes.js';
import { FENETRES, DISPOSITIONS, etatDeDisposition } from './layouts.js';
import { creerFenetres } from './fenetres.js';
import { creerReglages } from './reglages.js';
import { lirePersistance, demanderPersistance } from './stockage.js';
import { creerAccueil } from './accueil.js';
import { creerExplorateur } from './explorateur.js';
import { creerEditeur } from './editeur.js';
import { creerPanneauDiagnostics } from './panneau-diagnostics.js';
import { creerPanneauGit } from './panneau-git.js';
import { creerApercu } from './apercu-ui.js';
import { creerTerminal } from './terminal-ui.js';
import { chargerGit } from './git-lib.js';
import { creerGit } from './git.js';
import { creerCommandeGit } from './git-commande.js';
import { creerSystemeDeFichiers } from './git-fs.js';
import { ouvrirMenu } from './menu.js';
import { ICONES } from './icones.js';
import { creerNomMarque, chargerPoliceMarque } from './marque.js';
import { T, LANGUES, langue, memoriserLangue } from './textes.js';
import { Disque } from './disque.js';
import { choisir, demanderNom } from './dialogues.js';
import { ouvrirPalette } from './palette.js';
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
chargerPoliceMarque();
$('logo-accueil').innerHTML = ICONES.logo;
const titreAccueil = $('titre-accueil');
titreAccueil.append(creerNomMarque(T.app.nom));

const titre = $('titre');
titre.title = T.app.retourAccueil;
titre.setAttribute('aria-label', T.app.retourAccueil);
const logoPetit = document.createElement('span');
logoPetit.className = 'titre-logo';
logoPetit.innerHTML = ICONES.logo;
const nomTitre = document.createElement('span');
nomTitre.className = 'titre-nom';
nomTitre.append(creerNomMarque(T.app.nom));
const badge = document.createElement('span');
badge.className = 'badge-ide';
badge.textContent = T.app.badge;
titre.append(logoPetit, nomTitre, badge);
titre.addEventListener('click', () => { location.hash = ''; });

// --- Fenêtres de l'espace de travail -----------------------------------------------------------
const boutons = new Map();
/** La fenêtre Git relit le dépôt quand on l'ouvre, quand on change de projet et quand le disque change (regroupé). */
let panneauGit = null;
let minuterieGit = null;
let gitVisibleAvant = reglages.fenetres.git.visible;
function majGit() {
  if (panneauGit === null || !fenetres.visible('git')) return;
  clearTimeout(minuterieGit);
  minuterieGit = setTimeout(() => panneauGit.rafraichir(), 300);
}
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
    if (etat.git.visible && !gitVisibleAvant) majGit();
    gitVisibleAvant = etat.git.visible;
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
function appliquerDispositionChoisie(id) {
  reglages.disposition = id;
  fenetres.appliquerEtat(etatDeDisposition(id));
}
/** Le mode d'enregistrement (manuel, après la frappe, en quittant la page) : choisi dans les réglages ou dans la barre d'état de l'éditeur. */
function choisirEnregistrement(mode) {
  reglages.editeur.enregistrement = mode;
  for (const e of editeurs.values()) e.appliquerEnregistrement();
  sauver();
}
function appliquerThemeChoisi(id) {
  reglages.theme = id;
  appliquerTheme(document.documentElement, trouverTheme(id));
  sauver();
}

const dialogueReglages = creerReglages({
  lireReglages: () => reglages,
  choisirDisposition: (id) => appliquerDispositionChoisie(id),
  choisirTheme: (id) => appliquerThemeChoisi(id),
  definirBordures(valeur) {
    reglages.bordures = valeur;
    fenetres.definirBordures(valeur);
    sauver();
  },
  projetCourant: () => projetCourant,
  diagnosticsDuProjet: () => ({
    valeurs: diagnosticsDe(reglages, projetCourant),
    personnalise: projetCourant !== null && aDiagnosticsProjet(reglages, projetCourant),
  }),
  choisirEnregistrement: (mode) => choisirEnregistrement(mode),
  definirSuggestions(oui) {
    reglages.editeur.suggestions = oui;
    sauver();
  },
  definirIndicateur: definirIndicateur,
  personnaliserProjet(oui) {
    if (projetCourant === null) return;
    // On part des réglages de l'application ; en retirant la personnalisation, le projet revient à ceux-ci.
    definirDiagnosticsProjet(reglages, projetCourant, oui ? reglages.diagnostics : null);
    indicateursChanges();
  },
});

/** Écrit un indicateur là où il s'applique : pour le projet s'il a ses propres réglages, sinon pour l'application. */
function definirIndicateur(cle, valeur) {
  if (projetCourant !== null && aDiagnosticsProjet(reglages, projetCourant)) reglages.projets[projetCourant].diagnostics[cle] = valeur;
  else reglages.diagnostics[cle] = valeur;
  indicateursChanges();
}
function indicateursChanges() {
  sauver();
  editeurs.get(projetCourant)?.rafraichirDiagnostics();
  majPanneau();
}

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
  const bPalette = document.createElement('button');
  bPalette.type = 'button';
  bPalette.className = 'bouton-icone bouton-palette';
  bPalette.innerHTML = ICONES.chercher;
  bPalette.title = `${T.palette.commandes.titre} (Ctrl + Maj + P)`;
  bPalette.setAttribute('aria-label', T.palette.commandes.titre);
  bPalette.setAttribute('aria-haspopup', 'dialog');
  bPalette.addEventListener('click', () => ouvrirCommandes());
  outils.append(bPalette, bLangue, bReglages);
}

// Raccourcis : Ctrl + virgule ouvre les réglages (comme BayDeck) ; Ctrl + S enregistre le fichier actif
// où que soit le focus dans l'espace de travail (et empêche le navigateur d'enregistrer la page).
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  if (e.key === ',') {
    e.preventDefault();
    dialogueReglages.ouvrir();
  } else if (e.key.toLowerCase() === 's' && projetCourant !== null && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    editeurs.get(projetCourant)?.enregistrerActif();
  }
});

// --- Palette de commandes, ouverture rapide, plan du fichier -----------------------------------
// Ctrl + Maj + P : toutes les commandes ; Ctrl + P : un fichier par son nom ; Ctrl + Maj + L : le plan du fichier.
// Alt + W ferme le fichier, Alt + Page suivante / précédente change de fichier (Ctrl + W et Ctrl + Tab sont gardés par le navigateur).
async function ouvrirCommandes() {
  const projet = projetCourant !== null;
  const ed = projet ? editeurs.get(projetCourant) : null;
  const C = T.palette.commande;
  const liste = [];
  const ajouter = (libelle, indice, action) => liste.push({ libelle, indice, action });
  ajouter(C.reglages, 'Ctrl+,', () => dialogueReglages.ouvrir());
  if (projet) {
    ajouter(C.accueil, '', () => { location.hash = ''; });
    ajouter(C.enregistrer, 'Ctrl+S', () => ed.enregistrerActif());
    ajouter(C.enregistrerTout, '', () => ed.enregistrerTout());
    ajouter(C.rechercher, 'Ctrl+F', () => ed.rechercher());
    ajouter(C.ouvrirRapide, 'Ctrl+P', () => ouvrirFichiers());
    ajouter(C.plan, 'Ctrl+Maj+L', () => ouvrirPlan());
    ajouter(C.allerLigne, 'Ctrl+G', () => ed.executer('allerLigne'));
    ajouter(C.commenter, 'Ctrl+/', () => ed.executer('commenter'));
    ajouter(C.dupliquer, 'Alt+Maj+Bas', () => ed.executer('dupliquer'));
    ajouter(C.monter, 'Alt+Haut', () => ed.executer('monter'));
    ajouter(C.descendre, 'Alt+Bas', () => ed.executer('descendre'));
    ajouter(C.supprimerLigne, 'Ctrl+Maj+K', () => ed.executer('supprimerLigne'));
    ajouter(C.crochet, 'Ctrl+Maj+B', () => ed.executer('crochet'));
    ajouter(C.deuxFichiers, '', () => ed.diviser(!ed.division().divise));
    ajouter(C.fermerOnglet, 'Alt+W', () => ed.fermerActif());
    ajouter(C.ongletSuivant, 'Alt+Page suiv.', () => ed.changerOnglet(1));
    ajouter(C.ongletPrecedent, 'Alt+Page préc.', () => ed.changerOnglet(-1));
    ajouter(C.nouveauFichier, '', () => explorateur?.nouveau('fichier'));
    ajouter(C.nouveauDossier, '', () => explorateur?.nouveau('dossier'));
    ajouter(C.caches, '', () => explorateur?.basculerCaches());
    for (const nom of FENETRES) ajouter(C.fenetre(T.fenetres[nom]), '', () => fenetres.basculer(nom));
    ajouter(C.aimant, '', () => boutonAimant.click());
    for (const d of DISPOSITIONS) ajouter(C.disposition(T.disposition.liste[d.id].nom), C.categorieDisposition, () => appliquerDispositionChoisie(d.id));
  }
  for (const t of THEMES) ajouter(C.theme(T.themes.liste[t.id].nom), C.categorieTheme, () => appliquerThemeChoisi(t.id));
  for (const l of Object.values(LANGUES)) ajouter(C.langue(l.langue.nom), C.categorieLangue, () => changerLangue(l.langue.code));
  const choix = await ouvrirPalette({ titre: T.palette.commandes.titre, indication: T.palette.commandes.indication, elements: liste });
  if (choix) choix.action();
}

async function ouvrirFichiers() {
  if (projetCourant === null) return;
  const racine = `/${projetCourant}`;
  const elements = disque.fichiers(racine)
    .map((f) => ({ libelle: f.chemin.slice(racine.length + 1), chemin: f.chemin }))
    .filter((f) => !f.libelle.startsWith('.git/') && !f.libelle.split('/').includes('node_modules'))
    .sort((a, b) => (a.libelle < b.libelle ? -1 : 1));
  const choix = await ouvrirPalette({ titre: T.palette.fichiers.titre, indication: T.palette.fichiers.indication, elements, vide: T.palette.fichiers.aucun });
  if (choix) editeurs.get(projetCourant)?.ouvrir(choix.chemin);
}

async function ouvrirPlan() {
  const ed = projetCourant === null ? null : editeurs.get(projetCourant);
  if (!ed?.aFichierTexte()) return;
  const elements = ed.plan().map((p) => ({ libelle: p.titre, indice: T.palette.plan.ligne(p.ligne), ligne: p.ligne }));
  const choix = await ouvrirPalette({ titre: T.palette.plan.titre, indication: T.palette.plan.indication, elements, vide: T.palette.plan.aucun });
  if (choix) ed.allerLigne(choix.ligne);
}

document.addEventListener('keydown', (e) => {
  if (e.isComposing || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && !e.altKey && k === 'p') {
    e.preventDefault();
    if (e.shiftKey) ouvrirCommandes(); else if (projetCourant !== null) ouvrirFichiers();
  } else if (mod && !e.altKey && e.shiftKey && k === 'l' && projetCourant !== null) {
    e.preventDefault();
    ouvrirPlan();
  } else if (!mod && e.altKey && !e.shiftKey && projetCourant !== null) {
    const ed = editeurs.get(projetCourant);
    if (k === 'w') { e.preventDefault(); ed?.fermerActif(); }
    else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); ed?.changerOnglet(e.key === 'PageDown' ? 1 : -1); }
  }
});

// --- Pages : accueil et projet -----------------------------------------------------------------
let disque = null;
let accueil = null;
let explorateur = null;
let apercu = null;
let terminal = null;
let projetCourant = null;

const contenuEditeur = fenetres.contenu('editeur');
const contenuExplorateur = fenetres.contenu('explorateur');
contenuExplorateur.classList.add('sans-marge');
contenuEditeur.classList.add('sans-marge');
contenuEditeur.querySelector('.bientot')?.remove();
/** Un éditeur par projet : ses onglets et ses modifications non enregistrées restent quand on passe par l'accueil. */
const editeurs = new Map();

/** La fenêtre Diagnostics montre les problèmes du fichier actif du projet ouvert. */
const panneauDiagnostics = creerPanneauDiagnostics(fenetres.contenu('diagnostics'), {
  aller: (chemin, d, f) => editeurs.get(projetCourant)?.aller(chemin, d, f),
  avertissementsAffiches: () => diagnosticsDe(reglages, projetCourant).avertissements,
  basculerAvertissements: () => definirIndicateur('avertissements', !diagnosticsDe(reglages, projetCourant).avertissements),
});
function majPanneau() {
  const liste = projetCourant === null || diagnosticsDe(reglages, projetCourant).liste;
  panneauDiagnostics.afficher(
    !liste ? { mode: 'desactivee' } : projetCourant !== null ? (editeurs.get(projetCourant)?.etatDiagnostics() ?? null) : null,
  );
}

function editeurDe(nom) {
  let e = editeurs.get(nom);
  if (!e) {
    // Les réglages d'indicateurs sont ceux du projet de CET éditeur (le nom suit un éventuel renommage).
    const nomProjet = () => [...editeurs].find(([, x]) => x === e)?.[0] ?? null;
    e = creerEditeur(contenuEditeur, disque, {
      auDiagnostics: () => { majPanneau(); apercu?.suivre(editeurs.get(projetCourant)?.actif() ?? null); },
      surMarque: (chemin, ligne) => { if (!fenetres.visible('diagnostics')) fenetres.basculer('diagnostics'); panneauDiagnostics.mettreEnValeur(chemin, ligne); },
      soulignement: () => diagnosticsDe(reglages, nomProjet()).soulignement,
      marge: () => diagnosticsDe(reglages, nomProjet()).marge,
      modeEnregistrement: () => reglages.editeur.enregistrement,
      choisirEnregistrement: (mode) => choisirEnregistrement(mode),
      racine: () => `/${nomProjet()}`,
      suggestions: () => reglages.editeur.suggestions,
    });
    e.afficher(false);
    editeurs.set(nom, e);
  }
  return e;
}

/** Y a-t-il des modifications non enregistrées, dans un projet quelconque ? */
const aDesModifications = () => [...editeurs.values()].some((e) => e.modifies().length > 0);
// Fermer ou recharger la page avec des modifications non enregistrées : le navigateur demande confirmation
// (le texte du message est choisi par lui, pas par la page).
window.addEventListener('beforeunload', (e) => {
  if (aDesModifications()) { e.preventDefault(); e.returnValue = T.editeur.quitter; }
});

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
  apercu?.definirRacine(null);
  terminal?.definirRacine(null);
  explorateur?.detruire();
  explorateur = null;
  if (projetCourant !== null) editeurs.get(projetCourant)?.afficher(false);
  projetCourant = null;
  majPanneau();
  majGit();
}

function ouvrirProjetPage(nom) {
  if (projetCourant !== nom) {
    quitterProjet();
    projetCourant = nom;
    const editeur = editeurDe(nom);
    editeur.afficher(true);
    explorateur = creerExplorateur(contenuExplorateur, disque, {
      racine: `/${nom}`,
      auOuvrir: (chemin) => editeur.ouvrir(chemin),
      auRenommer: (ancien, nouveau) => editeur.renommer(ancien, nouveau),
      auSupprime: (chemin) => editeur.supprime(chemin),
      cachesAffiches: () => reglages.explorateur.caches,
      auChangementCaches: (oui) => { reglages.explorateur.caches = oui; sauver(); },
      deplies: () => (Object.hasOwn(reglages.projets, nom) ? reglages.projets[nom].deplies ?? [] : []),
      auChangementDeplies: (liste) => { definirDeplies(reglages, nom, liste); sauver(); },
    });
    majPanneau();
    apercu?.definirRacine(`/${nom}`);
    apercu?.suivre(editeur.actif());
    terminal?.definirRacine(`/${nom}`);
    majGit();
  }
  definirProjet(reglages, nom, Date.now());
  sauver();
  document.title = `${nom} — ${T.app.nom} ${T.app.badge}`;
  afficher('projet');
}

/**
 * Quitter un projet qui a des fichiers modifiés : on propose de les enregistrer, de fermer sans enregistrer
 * (les onglets du projet sont alors fermés) ou d'annuler. Retourne true si on peut quitter le projet.
 */
async function accepterFermeture(nom) {
  const e = editeurs.get(nom);
  const n = e?.modifies().length ?? 0;
  if (n === 0) return true;
  const F = T.editeur.fermetureProjet;
  const choix = await choisir({
    titre: F.titre,
    message: F.message(nom, n),
    defaut: 0,
    boutons: [
      { texte: F.enregistrer, valeur: 'enregistrer', classe: 'principal' },
      { texte: F.abandonner, valeur: 'abandonner', classe: 'danger' },
      { texte: F.annuler, valeur: 'annuler' },
    ],
  });
  if (choix === 'enregistrer') {
    await e.enregistrerTout();
    return e.modifies().length === 0; // un enregistrement refusé garde le projet ouvert
  }
  if (choix === 'abandonner') { e.detruire(); editeurs.delete(nom); return true; }
  return false;
}

let questionEnCours = false;
async function route() {
  if (disque === null || questionEnCours) return; // le disque n'est pas encore chargé, ou une question est posée
  let r = lireRoute();
  if (projetCourant !== null && !(r.page === 'projet' && r.nom === projetCourant)) {
    questionEnCours = true;
    let ok = false;
    try { ok = await accepterFermeture(projetCourant); } finally { questionEnCours = false; }
    if (!ok) { history.replaceState(null, '', location.pathname + location.search + adresseProjet(projetCourant)); return; }
    r = lireRoute(); // l'adresse a pu changer pendant la question
  }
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
  apercu = creerApercu(fenetres.contenu('apercu'), { disque });
  // Git : la bibliothèque se charge à la première commande. Le réseau passe seulement par le relais que l'utilisateur a défini ;
  // le jeton d'accès est demandé à ce moment-là et gardé en mémoire (jamais enregistré).
  const gitOps = creerGit({
    disque, charger: chargerGit,
    auteur: () => reglages.git.auteur,
    definirAuteur: (a) => { reglages.git.auteur = { name: a.name, email: a.email }; sauver(); },
    relais: () => reglages.git.relais,
    definirRelais: (r) => { reglages.git.relais = r; sauver(); },
    demanderJeton: (url) => demanderNom({
      titre: T.terminal.jeton.titre, etiquette: T.terminal.jeton.etiquette(url), bouton: T.dialogues.valider,
      valider: (v) => (v.trim() === '' ? T.terminal.jeton.vide : null),
    }),
  });
  const commandeGit = creerCommandeGit({ git: gitOps, textes: T.terminal });
  terminal = creerTerminal(fenetres.contenu('terminal'), {
    disque, ouvrir: (chemin) => editeurs.get(projetCourant)?.ouvrir(chemin), git: commandeGit,
  });
  panneauGit = creerPanneauGit(fenetres.contenu('git'), {
    git: gitOps,
    dir: () => (projetCourant === null ? null : `/${projetCourant}`),
    messageErreur: (e) => commandeGit.messageErreur(e),
    lireFichier: (chemin) => disque.lire(chemin),
  });
  // Un fichier a pu être modifié ou supprimé depuis le terminal : les onglets le voient (et la fenêtre Git aussi).
  disque.surChangement(() => { for (const e of editeurs.values()) e.verifierDisque(); majGit(); });
  majGit();
  accueil = creerAccueil(accueilEl, {
    disque,
    cloner: (url, chemin) => gitOps.cloner(url, chemin),
    exercices: () => gitOps.exercices(),
    messageGit: (e) => commandeGit.messageErreur(e),
    meta: () => reglages.projets,
    maintenant: () => Date.now(),
    ouvrirProjet(nom) { location.hash = adresseProjet(nom); },
    apresRenommage(ancien, nouveau) {
      const e = editeurs.get(ancien);
      if (e) { e.renommerRacine(`/${ancien}`, `/${nouveau}`); editeurs.delete(ancien); editeurs.set(nouveau, e); }
      apercu?.renommer(`/${ancien}`, `/${nouveau}`);
      terminal?.oublier(`/${ancien}`);
      renommerProjetReglages(reglages, ancien, nouveau);
      sauver();
      accueil.dessiner();
    },
    apresSuppression(nom) {
      terminal?.oublier(`/${nom}`);
      editeurs.get(nom)?.detruire();
      editeurs.delete(nom);
      oublierProjet(reglages, nom);
      sauver();
      accueil.dessiner();
    },
  });
  route();
  return disque;
}

// Pour les tests dans un vrai navigateur : `pret` se réalise quand le disque est chargé.
window.baydeckWeb = {
  reglages, fenetres, disque: null, pret: null, editeurs, apercu: () => apercu, terminal: () => terminal,
  // Pour les tests : la bibliothèque Git et son système de fichiers sur le disque virtuel.
  gitBas: async () => ({ ...(await chargerGit()), fs: creerSystemeDeFichiers(disque) }),
};
// Stockage persistant : lu au démarrage ; demandé au premier geste de l'utilisateur (Firefox pose alors une question, jamais au chargement)
lirePersistance();
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { demanderPersistance(); }, { once: true });
window.baydeckWeb.pret = demarrerDisque().then((d) => { window.baydeckWeb.disque = d; return true; });
