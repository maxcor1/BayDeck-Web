// L'éditeur de texte : des onglets, un champ de saisie par fichier, des numéros de ligne, la ligne
// courante, l'indentation, les fins de ligne, l'enregistrement.
//
// Choix de conception : la saisie, le curseur, la sélection, le copier-coller, la méthode de saisie
// (clavier virtuel, langues asiatiques), annuler / rétablir et l'accessibilité viennent du <textarea> natif
// du navigateur ; tout le reste est écrit ici. Un champ par fichier ouvert : chacun garde SON historique
// d'annulation. Il y a un éditeur par projet (voir main.js) : les modifications non enregistrées
// restent quand on passe par l'accueil.

import { ICONES } from './icones.js';
import { choisir, demanderNom } from './dialogues.js';
import { basculerCommentaire, dupliquerLignes, deplacerLignes, supprimerLignes, fermetureAuto, fermetureBalise, effacementPaire, positionDeLigne, crochetCorrespondant, plan } from './edition.js';
import { texteErreur, T } from './textes.js';
import { nomDe } from './disque.js';
import { detecterLangue, colorer, LIMITE_COLORATION } from './coloration.js';
import { ouvrirMenu } from './menu.js';
import { NOMS_LANGUES } from './lexiques.js';
import { analyser, debutsDeLignes, LANGUES_ANALYSEES } from './diagnostics.js';
import { htmlDeCoupe } from './rendu.js';
import { creerRecherche } from './panneau-recherche.js';
import { proposer } from './suggestions.js';
import { appliquerExtrait } from './suggestions-langages.js';
import {
  decoder, encoder, positionCurseur, nombreDeLignes, detecterIndentation, indenter, desindenter, entree,
} from './texte.js';

const E = T.editeur;
let compteurSuggestions = 0;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** Une taille lisible, avec la virgule ou le point de la langue (« 1,0 Mo » ou « 1.0 MB »). */
function formaterTaille(n) {
  const nombre = (v) => v.toLocaleString(T.langue.code, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (n < 1024) return E.taille.octets(n);
  if (n < 1024 * 1024) return E.taille.ko(nombre(n / 1024));
  return E.taille.mo(nombre(n / 1024 / 1024));
}

/** Remplace une zone du champ de texte en gardant l'historique d'annulation (une seule étape). */
function remplacer(ta, r) {
  ta.focus();
  ta.setSelectionRange(r.de, r.a);
  let fait = false;
  try { fait = document.execCommand('insertText', false, r.par); } catch { fait = false; }
  if (!fait || ta.value.slice(r.de, r.de + r.par.length) !== r.par) {
    // Repli (navigateur sans execCommand) : le texte change, mais pas dans l'historique d'annulation.
    ta.setRangeText(r.par, r.de, r.a, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  ta.setSelectionRange(r.debut, r.fin);
}

/**
 * @param {HTMLElement} racine  où installer l'éditeur (la zone de contenu de la fenêtre)
 * @param {Disque} disque
 * @param {object} options { auChangement() : appelé quand l'état « modifié » change ; auDiagnostics() ;
 *   soulignement() / marge() : indicateurs de problèmes dans le code ; modeEnregistrement() : 'manuel' | 'auto' | 'focus' ;
 *   choisirEnregistrement(mode) : le choix fait dans la barre d'état }
 */
export function creerEditeur(racine, disque, options = {}) {
  const onglets = []; // { chemin, nom, ... } dans l'ordre d'affichage
  let actif = null; // l'onglet du volet qui a le focus (barre d'état, diagnostics et recherche le suivent)
  let divise = false; // deux fichiers côte à côte ?
  let vues = [null, null]; // l'onglet affiché dans chaque volet
  let volet = 0; // le volet qui a le focus
  let tabLibre = false; // Échap a été pressé : le prochain Tab déplace le focus au lieu d'indenter
  let minuterie = null;
  let largeurCar = 0; // largeur d'un caractère du code, mesurée à la demande

  // La sélection change aussi autrement qu'au clavier et à la souris (méthode de saisie, poignées tactiles) :
  // on suit le document entier plutôt que quelques événements.
  const surSelection = () => actif?.surSelection?.();
  /** Mode « en quittant la page » : on quitte l'onglet ou la fenêtre, ou on clique hors de la page : les fichiers modifiés sont enregistrés. */
  const enregistrerEnPartant = () => {
    if (mode() !== 'focus') return;
    for (const o of [...onglets]) if (o.textarea && modifie(o) && !o.supprime && !o.conflit) enregistrer(o);
  };
  const surVisibilite = () => { if (document.visibilityState === 'hidden') enregistrerEnPartant(); };
  window.addEventListener('blur', enregistrerEnPartant);
  window.addEventListener('pagehide', enregistrerEnPartant);
  document.addEventListener('visibilitychange', surVisibilite);
  document.addEventListener('selectionchange', surSelection);

  const conteneur = el('div', 'editeur');
  const barre = el('div', 'editeur-onglets');
  barre.setAttribute('role', 'tablist');
  barre.setAttribute('aria-label', E.onglets);
  const entete = el('div', 'editeur-entete');
  const boutonRecherche = el('button', 'bouton-icone editeur-recherche');
  boutonRecherche.type = 'button';
  boutonRecherche.innerHTML = ICONES.chercher;
  boutonRecherche.title = E.rechercher;
  boutonRecherche.setAttribute('aria-label', E.rechercher);
  const boutonDivision = el('button', 'bouton-icone editeur-division');
  boutonDivision.type = 'button';
  boutonDivision.innerHTML = ICONES.cote;
  boutonDivision.setAttribute('aria-pressed', 'false');
  entete.append(barre, boutonDivision, boutonRecherche);
  const bandeau = el('div', 'editeur-bandeau');
  bandeau.hidden = true;
  const bandeauTexte = el('span', 'editeur-bandeau-texte');
  const bandeauActions = el('span', 'editeur-bandeau-actions');
  const boutonRecharger = el('button', 'bouton secondaire', E.conflit.recharger);
  boutonRecharger.type = 'button';
  const boutonGarder = el('button', 'bouton secondaire', E.conflit.garder);
  boutonGarder.type = 'button';
  bandeauActions.append(boutonRecharger, boutonGarder);
  bandeau.append(bandeauTexte, bandeauActions);
  boutonRecharger.addEventListener('click', () => { if (actif?.conflit) resoudreConflit(actif, 'recharger'); });
  boutonGarder.addEventListener('click', () => { if (actif?.conflit) resoudreConflit(actif, 'garder'); });
  const corps = el('div', 'editeur-corps');
  const vide = el('div', 'editeur-vide');
  vide.append(el('p', 'titre-vide', E.vide), el('p', 'aide', E.videAide));
  const videDroite = el('div', 'editeur-vide editeur-volet-vide'); // le volet de droite quand il n'a pas encore de fichier
  videDroite.append(el('p', 'titre-vide', E.videDroite), el('p', 'aide', E.videDroiteAide));
  videDroite.hidden = true;
  videDroite.tabIndex = 0;
  videDroite.addEventListener('click', () => { if (divise && volet !== 1) { volet = 1; actif = vues[1]; majVues(); majStatut(); majBandeau(); options.auDiagnostics?.(); recherche.actualiser(); } });
  videDroite.addEventListener('focus', () => videDroite.click());
  const statut = el('div', 'editeur-statut');
  const statutGauche = el('span', 'statut-gauche');
  const statutDroite = el('span', 'statut-droite');
  const statutInfos = el('span', 'statut-infos');
  const statutEncodage = el('span', 'statut-encodage'); // tout à droite, comme dans l'appli native
  const boutonLangue = el('button', 'statut-langue');
  boutonLangue.type = 'button';
  boutonLangue.setAttribute('aria-haspopup', 'menu');
  boutonLangue.setAttribute('aria-expanded', 'false');
  const boutonEnregistrement = el('button', 'statut-bouton statut-enregistrement');
  boutonEnregistrement.type = 'button';
  boutonEnregistrement.setAttribute('aria-haspopup', 'menu');
  boutonEnregistrement.setAttribute('aria-expanded', 'false');
  statutDroite.append(statutInfos, boutonEnregistrement, boutonLangue, statutEncodage);
  const message = el('span', 'statut-message');
  message.setAttribute('role', 'status');
  statut.append(statutGauche, message, statutDroite);
  corps.append(vide, videDroite);
  const recherche = creerRecherche({
    disque,
    racine: () => options.racine?.() ?? '/',
    fichiers: () => new Map(onglets.filter((o) => o.textarea).map((o) => [o.chemin, o.textarea.value])),
    actif: () => (actif?.textarea ? actif.chemin : null),
    selection: () => (actif?.textarea ? { d: actif.textarea.selectionStart, f: actif.textarea.selectionEnd } : null),
    marquer: (chemin, marques) => marquerOnglet(chemin, marques),
    aller: (chemin, d, f, { focus = true } = {}) => { if (!onglets.some((o) => o.chemin === chemin)) ouvrir(chemin); aller(chemin, d, f, { focus }); },
    remplacer: (chemin, de, a, par) => remplacerDans(chemin, de, a, par),
    focus: () => actif?.textarea?.focus(),
    nomDe,
  });
  boutonRecherche.addEventListener('click', () => (recherche.estOuvert() ? recherche.fermer(true) : recherche.ouvrir(selectionUneLigne())));
  conteneur.append(entete, recherche.element, bandeau, corps, statut);
  racine.append(conteneur);

  // --- Aides ----------------------------------------------------------------------------------
  /** Le mode d'enregistrement : « manuel » (Ctrl + S), « auto » (une demi-seconde après la frappe) ou « focus » (en quittant la page). */
  const mode = () => options.modeEnregistrement?.() ?? 'manuel';
  const modifie = (o) => o.textarea !== undefined && o.textarea.value !== o.base;

  function dire(texte, erreur = false) {
    clearTimeout(minuterie);
    message.textContent = texte;
    message.classList.toggle('erreur', erreur);
    if (texte) minuterie = setTimeout(() => { message.textContent = ''; }, erreur ? 8000 : 3500);
  }

  function prevenir() {
    options.auChangement?.();
  }

  // --- Barre d'onglets ------------------------------------------------------------------------
  function dessinerOnglet(o) {
    const sale = modifie(o);
    o.element.classList.toggle('modifie', sale);
    o.element.classList.toggle('supprime', o.supprime);
    o.element.classList.toggle('autre-volet', divise && o !== actif && vues.includes(o));
    o.element.setAttribute('aria-selected', String(o === actif));
    o.element.tabIndex = o === actif ? 0 : -1;
    o.titre.textContent = o.nom;
    o.titre.title = o.chemin;
    // Un point pour « modifié » (avec son texte pour les lecteurs d'écran) ; « supprimé » = nom barré.
    o.etat.hidden = !sale;
    o.etat.innerHTML = sale ? `${ICONES.point}<span class="sr-seul">${E.modifie}</span>` : '';
    o.etat.title = sale ? E.modifie : '';
    o.element.title = o.supprime ? E.supprime : '';
    o.fermer.setAttribute('aria-label', E.fermerOnglet(o.nom));
    o.fermer.title = E.fermerOnglet(o.nom);
    if (o.textarea) o.textarea.setAttribute('aria-label', E.champ(o.nom));
  }

  function creerOnglet(o) {
    const element = el('div', 'onglet');
    element.setAttribute('role', 'tab');
    element.dataset.chemin = o.chemin;
    const titre = el('button', 'onglet-titre');
    titre.type = 'button';
    titre.tabIndex = -1;
    const etat = el('span', 'onglet-etat');
    const fermer = el('button', 'bouton-icone onglet-fermer');
    fermer.type = 'button';
    fermer.tabIndex = -1;
    fermer.innerHTML = ICONES.fermer;
    element.append(titre, etat, fermer);
    o.element = element; o.titre = titre; o.etat = etat; o.fermer = fermer;
    titre.addEventListener('click', () => activer(o));
    fermer.addEventListener('click', (e) => { e.stopPropagation(); fermerOnglet(o); });
    element.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); fermerOnglet(o); } });
    element.addEventListener('keydown', (e) => {
      const i = onglets.indexOf(o);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const suivant = onglets[(i + (e.key === 'ArrowRight' ? 1 : -1) + onglets.length) % onglets.length];
        activer(suivant);
        suivant.element.focus();
        e.preventDefault();
      } else if (e.key === 'Home' || e.key === 'End') {
        const cible = e.key === 'Home' ? onglets[0] : onglets.at(-1);
        activer(cible); cible.element.focus(); e.preventDefault();
      } else if (e.key === 'Delete') { fermerOnglet(o); e.preventDefault(); }
      else if ((e.key === 'Enter' || e.key === ' ') && o.textarea) { o.textarea.focus(); e.preventDefault(); }
    });
    barre.append(element);
  }

  // --- Coloration et problèmes -----------------------------------------------------------------
  const HAUTEUR_LIGNE = 20;
  const MARGE_LIGNES = 12; // lignes dessinées au-dessus et au-dessous de la zone visible

  /** Découpe le texte (jetons + balises) ; sans coloration pour un texte brut ou un fichier trop gros. */
  function retokeniser(o) {
    const texte = o.textarea.value;
    o.coloree = texte.length <= LIMITE_COLORATION; // le texte brut passe aussi par la couche (pour marquer les résultats de recherche)
    o.zone.classList.toggle('colore', o.coloree);
    if (!o.coloree) { o.tokens = []; o.balises = []; o.couche.hidden = true; o.pre.textContent = ''; o.rendue = null; return; }
    const r = colorer(texte, o.langue);
    o.tokens = r.tokens;
    o.balises = r.balises;
    o.debuts = debutsDeLignes(texte);
    o.couche.hidden = false;
  }

  /** Dessine les lignes visibles (plus une marge) de la couche colorée, alignée sur le champ de saisie. */
  function rendre(o, { force = false } = {}) {
    if (!o.coloree) return;
    const ta = o.textarea;
    const premiere = Math.max(0, Math.floor(ta.scrollTop / HAUTEUR_LIGNE) - MARGE_LIGNES);
    const visibles = Math.ceil((ta.clientHeight || 400) / HAUTEUR_LIGNE) + 2 * MARGE_LIGNES;
    const derniere = Math.min(o.debuts.length, premiere + visibles); // exclue
    const deja = o.rendue;
    // Si la fenêtre dessinée couvre encore la zone visible, il suffit de déplacer la couche.
    const couvre = deja && deja.premiere <= Math.max(0, Math.floor(ta.scrollTop / HAUTEUR_LIGNE) - 2)
      && deja.derniere >= Math.min(o.debuts.length, Math.ceil((ta.scrollTop + (ta.clientHeight || 400)) / HAUTEUR_LIGNE) + 2);
    if (force || !couvre) {
      const de = o.debuts[premiere] ?? ta.value.length;
      const a = derniere >= o.debuts.length ? ta.value.length : o.debuts[derniere] - 1;
      o.pre.innerHTML = htmlDeCoupe(ta.value, o.tokens, de, Math.max(de, a), o.soulignes, o.marques, o.crochets);
      o.rendue = { premiere, derniere };
    }
    // Même décalage que le champ : son remplissage (8 px, 12 px) moins son défilement.
    o.pre.dataset.premiere = String(o.rendue.premiere);
    o.pre.style.transform = `translate(${12 - ta.scrollLeft}px, ${8 + o.rendue.premiere * HAUTEUR_LIGNE - ta.scrollTop}px)`;
  }

  function dessinerGouttiere(o) {
    const n = o.lignes;
    const marques = new Map();
    // Seules les erreurs sont signalées dans l'éditeur ; les avertissements restent dans le panneau Diagnostics.
    // L'icône dans la marge est un indicateur réglable.
    if (options.marge?.() !== false) for (const p of o.diags) if (p.severite === 'erreur') marques.set(p.ligne, 'erreur');
    let sortie = '';
    for (let i = 1; i <= n; i++) {
      const g = marques.get(i);
      sortie += (i > 1 ? '\n' : '') + (g ? `<span class="g-${g}" data-ligne="${i}">${i}</span>` : i);
    }
    o.gouttiereTexte.innerHTML = sortie;
    o.zone.style.setProperty('--chiffres', String(Math.max(3, String(n).length)));
  }

  /** Analyse le texte (après une pause de frappe) et met à jour marques, soulignements et fenêtre Diagnostics. */
  function analyserOnglet(o) {
    const texte = o.textarea.value;
    o.diags = o.langue && LANGUES_ANALYSEES.has(o.langue) && texte.length <= LIMITE_COLORATION
      ? analyser(texte, o.langue, o.coloree ? { tokens: o.tokens, balises: o.balises } : null)
      : [];
    // Soulignement dans le code : désactivé par défaut, réglable ; erreurs seulement.
    o.soulignes = options.soulignement?.()
      ? o.diags.filter((p) => p.severite === 'erreur').map((p) => ({ d: p.d, f: Math.max(p.f, Math.min(p.d + 1, texte.length)), severite: p.severite }))
      : [];
    dessinerGouttiere(o);
    rendre(o, { force: true });
    if (o === actif) majStatut();
    options.auDiagnostics?.();
  }

  function planifierAnalyse(o) {
    clearTimeout(o.minuterieAnalyse);
    o.minuterieAnalyse = setTimeout(() => analyserOnglet(o), 300);
  }

  // --- Zone de saisie d'un fichier ------------------------------------------------------------
  function creerZone(o, texte) {
    const zone = el('div', 'editeur-zone');
    const gouttiere = el('div', 'gouttiere');
    gouttiere.setAttribute('aria-hidden', 'true');
    const gouttiereTexte = el('div', 'gouttiere-texte');
    gouttiere.append(gouttiereTexte);
    // Une marque d'erreur : le survol montre le problème dans la barre d'état ; le clic ouvre la fenêtre Diagnostics sur ce problème.
    const marqueDe = (e) => e.target.closest?.('.g-erreur');
    const problemeDe = (ligne) => o.diags.find((p) => p.severite === 'erreur' && p.ligne === ligne);
    gouttiere.addEventListener('mouseover', (e) => {
      const m = marqueDe(e); const p = m && problemeDe(Number(m.dataset.ligne));
      if (!p) return;
      clearTimeout(minuterie);
      message.classList.remove('erreur');
      message.textContent = T.editeur.marqueErreur(p.ligne, (T.diagnostics.messages[p.code] ?? (() => p.code))(p.params));
    });
    gouttiere.addEventListener('mouseout', (e) => { if (marqueDe(e)) message.textContent = ''; });
    gouttiere.addEventListener('click', (e) => { const m = marqueDe(e); if (m) options.surMarque?.(o.chemin, Number(m.dataset.ligne)); });
    const saisie = el('div', 'editeur-saisie');
    const ligneCourante = el('div', 'ligne-courante');
    ligneCourante.setAttribute('aria-hidden', 'true');
    const couche = el('div', 'coloration');
    couche.setAttribute('aria-hidden', 'true');
    const pre = el('pre', 'coloration-pre');
    couche.append(pre);
    const ta = el('textarea', 'editeur-champ');
    ta.value = texte;
    ta.setSelectionRange(0, 0); // affecter `value` place le curseur à la FIN : on repart du début du fichier
    ta.spellcheck = false;
    ta.setAttribute('wrap', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.setAttribute('aria-multiline', 'true');
    const popup = el('div', 'suggestions');
    popup.setAttribute('role', 'listbox');
    popup.setAttribute('aria-label', T.suggestions.liste);
    popup.id = `suggestions-${++compteurSuggestions}`;
    popup.hidden = true;
    popup.addEventListener('mousedown', (e) => e.preventDefault()); // garde le focus (et la sélection) dans le champ
    ta.setAttribute('aria-autocomplete', 'list');
    ta.setAttribute('aria-controls', popup.id);
    ta.setAttribute('aria-expanded', 'false');
    saisie.append(ligneCourante, couche, ta, popup);
    zone.append(gouttiere, saisie);
    Object.assign(o, {
      zone, gouttiere, gouttiereTexte, ligneCourante, couche, pre, popup, sugg: null, textarea: ta, lignes: 0,
      tokens: [], balises: [], debuts: [0], diags: [], soulignes: [], marques: [], crochets: [], coloree: false, rendue: null,
    });

    const majGouttiere = () => {
      const n = nombreDeLignes(ta.value);
      if (n === o.lignes) return;
      o.lignes = n;
      dessinerGouttiere(o);
    };
    const majDefilement = () => {
      gouttiere.scrollTop = ta.scrollTop;
      if (o.sugg) placerSuggestions(o);
      // La barre de défilement horizontale réduit la hauteur visible : la gouttière doit pouvoir descendre autant.
      gouttiereTexte.style.paddingBottom = `${ta.offsetHeight - ta.clientHeight + 8}px`;
      majLigneCourante();
      rendre(o);
    };
    /** Met en valeur la paire de signes (parenthèses, crochets, accolades) près du curseur. */
    const majCrochets = () => {
      const paire = ta.selectionStart === ta.selectionEnd && o.coloree ? crochetCorrespondant(ta.value, ta.selectionStart, o.tokens) : null;
      const nouveaux = paire ? [paire.a, paire.b].sort((x, y) => x - y) : [];
      if (nouveaux.length === o.crochets.length && nouveaux.every((p, i) => p === o.crochets[i])) return;
      o.crochets = nouveaux;
      rendre(o, { force: true });
    };
    const majLigneCourante = () => {
      const vide = ta.selectionStart !== ta.selectionEnd;
      ligneCourante.hidden = vide;
      majCrochets();
      if (vide) return;
      const { ligne } = positionCurseur(ta.value, ta.selectionStart);
      ligneCourante.style.transform = `translateY(${(ligne - 1) * HAUTEUR_LIGNE - ta.scrollTop}px)`;
    };
    /** Après une modification du texte : recolore, recompte les lignes, met à jour l'état. */
    o.mettreAJour = () => {
      retokeniser(o);
      majGouttiere();
      majLigneCourante();
      rendre(o, { force: true });
      if (o === actif) majStatut();
      dessinerOnglet(o);
    };
    /** Quand l'onglet redevient visible : sans recolorer (le texte n'a pas changé). */
    o.afficher = () => { majDefilement(); majLigneCourante(); rendre(o, { force: true }); };
    ta.addEventListener('input', (e) => {
      o.mettreAJour(); planifierAnalyse(o); programmerAuto(o); recherche.actualiser(); prevenir();
      if (o.sansSuggestion || !['insertText', 'deleteContentBackward'].includes(e.inputType)) fermerSuggestions(o); else majSuggestions(o);
    });
    ta.addEventListener('scroll', majDefilement);
    for (const evenement of ['keyup', 'mouseup', 'focus', 'select']) ta.addEventListener(evenement, () => { majLigneCourante(); if (o === actif) majStatut(); });
    o.surSelection = () => {
      if (document.activeElement !== ta) return;
      majLigneCourante(); if (o === actif) majStatut();
      if (o.sugg && (ta.selectionStart !== ta.selectionEnd || ta.selectionStart !== o.sugg.a)) fermerSuggestions(o); // le curseur a bougé
    };
    ta.addEventListener('keydown', (e) => touche(e, o));
    ta.addEventListener('blur', () => { tabLibre = false; fermerSuggestions(o); });
    // Cliquer ou tabuler dans un volet lui donne le focus : la barre d'état, les diagnostics et la recherche le suivent.
    zone.addEventListener('focusin', () => { if (divise && actif !== o && vues.includes(o)) activer(o); });
    // Saisie par méthode de saisie : le texte en cours de composition doit rester visible (le champ a un texte
    // transparent quand la couche colorée est affichée) : on montre le champ et on cache la couche pendant la composition.
    ta.addEventListener('compositionstart', () => zone.classList.add('composition'));
    ta.addEventListener('compositionend', () => { zone.classList.remove('composition'); o.mettreAJour(); planifierAnalyse(o); programmerAuto(o); fermerSuggestions(o); });
    o.observateur = new ResizeObserver(() => { majDefilement(); rendre(o, { force: true }); });
    o.observateur.observe(zone);
    o.lignes = 0;
    retokeniser(o);
    majGouttiere();
    majDefilement();
    rendre(o, { force: true });
    analyserOnglet(o);
    return zone;
  }

  // --- Enregistrement automatique (réglage global : manuel par défaut) -------------------------------
  const DELAI_AUTO = 500; // une demi-seconde : l'aperçu suit vite, sans enregistrer à chaque lettre
  function programmerAuto(o) {
    clearTimeout(o.minuterieAuto);
    if (mode() !== 'auto' || o.supprime || !o.textarea) return;
    // Un fichier modifié ailleurs attend le choix de l'utilisateur : l'enregistrement automatique ne l'écrase pas.
    o.minuterieAuto = setTimeout(() => { if (onglets.includes(o) && modifie(o) && !o.supprime && !o.conflit) enregistrer(o); }, DELAI_AUTO);
  }

  // --- Suggestions de code (sans IA) ------------------------------------------------------------
  /** Largeur d'un caractère de la police du code (police à chasse fixe). */
  function largeurCaractere(ta) {
    if (largeurCar > 0) return largeurCar;
    const mesure = document.createElement('span');
    mesure.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:13px/20px var(--mono)';
    mesure.textContent = 'M'.repeat(50);
    ta.parentElement.append(mesure);
    largeurCar = mesure.getBoundingClientRect().width / 50 || 8;
    mesure.remove();
    return largeurCar;
  }

  function fermerSuggestions(o) {
    if (!o.sugg) return;
    o.sugg = null;
    o.popup.hidden = true;
    o.popup.replaceChildren();
    o.textarea.setAttribute('aria-expanded', 'false');
    o.textarea.removeAttribute('aria-activedescendant');
  }

  /** Place la liste sous le curseur (la police est à chasse fixe, l'interligne de 20 px : la position se calcule). */
  function placerSuggestions(o) {
    const ta = o.textarea;
    const texte = ta.value;
    const { ligne } = positionCurseur(texte, o.sugg.a);
    const debut = texte.lastIndexOf('\n', o.sugg.a - 1) + 1;
    let colonne = 0;
    for (let i = debut; i < o.sugg.a; i++) colonne += texte[i] === '\t' ? 4 - (colonne % 4) : 1;
    const l = largeurCaractere(ta);
    const x = 12 + colonne * l - ta.scrollLeft;
    const y = 8 + ligne * HAUTEUR_LIGNE - ta.scrollTop;
    const maxX = Math.max(0, ta.clientWidth - o.popup.offsetWidth - 4);
    const dessous = y + o.popup.offsetHeight <= ta.clientHeight;
    o.popup.style.left = `${Math.max(0, Math.min(x - 6, maxX))}px`;
    o.popup.style.top = `${dessous ? y : Math.max(0, y - HAUTEUR_LIGNE - o.popup.offsetHeight)}px`;
  }

  function dessinerSuggestions(o) {
    const s = o.sugg;
    o.popup.replaceChildren();
    s.liste.forEach((x, i) => {
      const ligne = el('div', 'suggestion');
      ligne.id = `${o.popup.id}-${i}`;
      ligne.setAttribute('role', 'option');
      ligne.setAttribute('aria-selected', String(i === s.index));
      ligne.append(el('span', 'suggestion-texte', x.affichage ?? x.texte), el('span', 'suggestion-genre', T.suggestions.genres[x.genre] ?? ''));
      ligne.addEventListener('click', () => { s.index = i; accepterSuggestion(o); });
      o.popup.append(ligne);
    });
    o.textarea.setAttribute('aria-activedescendant', `${o.popup.id}-${s.index}`);
    o.popup.hidden = false;
    o.textarea.setAttribute('aria-expanded', 'true');
    placerSuggestions(o);
  }

  function majSuggestions(o) {
    const ta = o.textarea;
    if (!options.suggestions?.() || o !== actif || ta.selectionStart !== ta.selectionEnd || !o.langue || !o.coloree) { fermerSuggestions(o); return; }
    const r = proposer(ta.value, ta.selectionStart, o.langue, o.tokens);
    if (!r) { fermerSuggestions(o); return; }
    o.sugg = { de: r.de, a: r.a, liste: r.liste, index: 0 };
    dessinerSuggestions(o);
  }

  function accepterSuggestion(o) {
    const s = o.sugg;
    if (!s) return;
    const ta = o.textarea;
    const choix = s.liste[s.index];
    let par = choix.texte;
    let curseur = null;
    if (choix.insertion) {
      // Extrait ou balise complète : « $0 » marque la place du curseur ; les lignes suivantes gardent l'indentation de la ligne.
      const debutLigne = ta.value.lastIndexOf('\n', s.de - 1) + 1;
      const indentLigne = /^[ \t]*/.exec(ta.value.slice(debutLigne, s.de))[0];
      const r = appliquerExtrait(choix.insertion, { indentLigne, unite: o.indent });
      par = r.par; curseur = r.curseur;
    } else if (choix.genre === 'balise' && ta.value[s.de - 1] === '/' && ta.value[s.de - 2] === '<' && ta.value[s.a] !== '>') par += '>'; // « </ » : on ferme aussi la balise avec « > »
    fermerSuggestions(o);
    o.sansSuggestion = true; // l'insertion déclenche un « input » : pas de nouvelle liste pour le mot qu'on vient de compléter
    const place = s.de + (curseur ?? par.length);
    try { remplacer(ta, { de: s.de, a: s.a, par, debut: place, fin: place }); } finally { o.sansSuggestion = false; }
  }

  /** Touches quand la liste est ouverte. Retourne true si la touche est prise en charge. */
  function toucheSuggestions(e, o) {
    const s = o.sugg;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      s.index = (s.index + (e.key === 'ArrowDown' ? 1 : -1) + s.liste.length) % s.liste.length;
      dessinerSuggestions(o);
      e.preventDefault();
      return true;
    }
    if (e.key === 'Enter' && !e.shiftKey && s.liste[s.index].genre === 'extrait') { fermerSuggestions(o); return false; } // Entrée ne déclenche jamais un extrait par accident : seulement Tab ou un clic
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); accepterSuggestion(o); return true; }
    if (e.key === 'Escape') { e.preventDefault(); fermerSuggestions(o); return true; }
    return false;
  }

  function touche(e, o) {
    const ta = o.textarea;
    if (e.isComposing) return; // saisie par méthode de saisie en cours : on n'y touche pas
    if (o.sugg && toucheSuggestions(e, o)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); enregistrer(o); return; }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); recherche.ouvrir(selectionUneLigne()); return; }
    if (e.key === 'Escape') {
      // Piège du clavier : Échap rend sa liberté à la touche Tab (norme d'accessibilité des éditeurs).
      tabLibre = true;
      dire(E.tabulationLibre);
      return;
    }
    if (e.key === 'Tab' && !mod && !e.altKey) {
      if (tabLibre) return; // Tab fait son travail normal : le focus quitte l'éditeur
      e.preventDefault();
      const unite = o.indent;
      const r = e.shiftKey ? desindenter(ta.value, ta.selectionStart, ta.selectionEnd, unite) : indenter(ta.value, ta.selectionStart, ta.selectionEnd, unite);
      if (r) remplacer(ta, r);
      return;
    }
    tabLibre = false;
    if (editionLignes(e, o)) return;
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      remplacer(ta, entree(ta.value, ta.selectionStart, ta.selectionEnd, o.indent, o.langue));
    }
  }

  /** Les actions d'édition de lignes : chacune retourne un remplacement (ou null s'il n'y a rien à faire). */
  const ACTIONS = {
    commenter: (ta, o) => basculerCommentaire(ta.value, ta.selectionStart, ta.selectionEnd, o.langue),
    supprimerLigne: (ta) => supprimerLignes(ta.value, ta.selectionStart, ta.selectionEnd),
    dupliquer: (ta) => dupliquerLignes(ta.value, ta.selectionStart, ta.selectionEnd),
    monter: (ta) => deplacerLignes(ta.value, ta.selectionStart, ta.selectionEnd, -1),
    descendre: (ta) => deplacerLignes(ta.value, ta.selectionStart, ta.selectionEnd, 1),
  };

  /** Lance une action d'édition sur le fichier actif (depuis la palette). Retourne false s'il n'y a pas de fichier modifiable. */
  function executer(nom) {
    const o = actif;
    if (!o?.textarea) return false;
    if (nom === 'crochet') { allerAuCrochet(o); o.textarea.focus(); return true; }
    if (nom === 'allerLigne') { allerALaLigne(o); return true; }
    const r = ACTIONS[nom]?.(o.textarea, o);
    o.textarea.focus();
    if (r) remplacer(o.textarea, r);
    return true;
  }

  /** Fonctions d'édition courantes. Retourne true si la touche a été prise en charge. */
  function editionLignes(e, o) {
    const ta = o.textarea;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const d = ta.selectionStart; const f = ta.selectionEnd;
    let r = null;
    let pris = false;
    const action = (nom) => { pris = true; r = ACTIONS[nom](ta, o); };
    if (mod && !e.altKey && !e.shiftKey && k === '/') action('commenter');
    else if (mod && !e.altKey && e.shiftKey && k === 'k') action('supprimerLigne');
    else if (!mod && e.altKey && e.shiftKey && k === 'ArrowDown') action('dupliquer');
    else if (!mod && e.altKey && !e.shiftKey && k === 'ArrowUp') action('monter');
    else if (!mod && e.altKey && !e.shiftKey && k === 'ArrowDown') action('descendre');
    else if (mod && !e.altKey && e.shiftKey && k === 'b') { e.preventDefault(); allerAuCrochet(o); return true; }
    else if (mod && !e.altKey && !e.shiftKey && k === 'g') { e.preventDefault(); allerALaLigne(o); return true; }
    else if (!mod && !e.altKey && k === 'Backspace') { r = effacementPaire(ta.value, d, f); pris = r !== null; }
    else if (!mod && !e.altKey && e.key === '>') { r = fermetureBalise(ta.value, d, f, o.langue); pris = r !== null; }
    else if (!mod && !e.altKey && e.key.length === 1 && '([{)]}"\'`'.includes(e.key)) { r = fermetureAuto(ta.value, d, f, e.key, o.langue); pris = r !== null; }
    if (!pris) return false;
    e.preventDefault();
    if (r) remplacer(ta, r);
    return true;
  }

  /** Ctrl + Maj + B : saute à la parenthèse, au crochet ou à l'accolade qui correspond à celui du curseur. */
  function allerAuCrochet(o) {
    const ta = o.textarea;
    const paire = ta.selectionStart === ta.selectionEnd && o.coloree ? crochetCorrespondant(ta.value, ta.selectionStart, o.tokens) : null;
    if (!paire) { dire(E.pasDeCrochet); return; }
    const place = paire.b > paire.a ? paire.b + 1 : paire.b; // vers l'avant : après le signe fermant ; vers l'arrière : avant le signe ouvrant
    ta.setSelectionRange(place, place);
    const hauteur = HAUTEUR_LIGNE;
    const { ligne } = positionCurseur(ta.value, place);
    if ((ligne - 1) * hauteur < ta.scrollTop || ligne * hauteur > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, (ligne - 1) * hauteur - ta.clientHeight / 2);
    o.surSelection();
  }

  /** Ctrl + G : demande un numéro de ligne et y place le curseur. */
  async function allerALaLigne(o) {
    const ta = o.textarea;
    const total = nombreDeLignes(ta.value);
    const reponse = await demanderNom({
      titre: E.allerLigne.titre, etiquette: E.allerLigne.etiquette(total), bouton: E.allerLigne.bouton,
      valider: (v) => (/^\s*\d+\s*$/.test(v) && Number(v) >= 1 ? null : E.allerLigne.invalide),
    });
    if (reponse === null) { ta.focus(); return; }
    const pos = positionDeLigne(ta.value, Math.min(Number(reponse), total));
    if (pos === null) { ta.focus(); return; }
    // Le navigateur rend le focus au champ juste après la fermeture du dialogue (et rétablit l'ancienne sélection) : on place le curseur après.
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(pos, pos);
      const hauteur = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      ta.scrollTop = Math.max(0, (positionCurseur(ta.value, pos).ligne - 1) * hauteur - ta.clientHeight / 2);
      o.surSelection();
    }, 0);
  }

  /** Deux fichiers côte à côte : le deuxième volet montre un autre onglet, ou attend qu'on lui en donne un. */
  function basculerDivision(oui = !divise) {
    if (oui === divise || (oui && onglets.length === 0)) return;
    if (oui) {
      divise = true;
      const autre = onglets.find((x) => x !== vues[0]) ?? null;
      vues = [vues[0] ?? onglets[0], autre];
      volet = autre ? 0 : 1; // sans autre fichier, le volet vide a le focus : le prochain fichier ouvert y va
    } else {
      divise = false;
      vues = [actif ?? vues[0] ?? vues[1], null];
      volet = 0;
    }
    actif = vues[volet];
    majVues();
    majStatut(); majBandeau(); recherche.actualiser();
    options.auDiagnostics?.();
  }
  boutonDivision.addEventListener('click', () => basculerDivision());

  /** Le texte sélectionné dans l'éditeur s'il tient sur une ligne (il devient le texte recherché). */
  function selectionUneLigne() {
    const ta = actif?.textarea;
    if (!ta || ta.selectionStart === ta.selectionEnd) return '';
    const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    return t.includes('\n') || t.length > 200 ? '' : t;
  }

  /** Marque les résultats d'une recherche dans un onglet (null : efface). */
  function marquerOnglet(chemin, marques) {
    const o = onglets.find((x) => x.chemin === chemin);
    if (!o?.textarea) return;
    const nouvelles = marques ?? [];
    if (nouvelles.length === 0 && o.marques.length === 0) return;
    o.marques = nouvelles;
    if (o.coloree) rendre(o, { force: true });
  }

  /** Remplace une zone d'un fichier (ouvert si besoin) par l'éditeur : une seule étape d'annulation, jamais écrit sans enregistrement. */
  function remplacerDans(chemin, de, a, par) {
    let o = onglets.find((x) => x.chemin === chemin);
    if (!o) { ouvrir(chemin); o = onglets.find((x) => x.chemin === chemin); }
    if (!o?.textarea) return;
    const avant = document.activeElement;
    remplacer(o.textarea, { de, a, par, debut: de, fin: de + par.length });
    if (avant && avant !== o.textarea && avant.isConnected) avant.focus();
  }

  // --- Barre d'état ---------------------------------------------------------------------------
  function majBoutonEnregistrement() {
    const libelle = E.enregistrementEtat(E.modesEnregistrement[mode()]);
    boutonEnregistrement.textContent = libelle;
    boutonEnregistrement.title = E.changerEnregistrement;
    boutonEnregistrement.setAttribute('aria-label', `${E.changerEnregistrement} : ${libelle}`);
    boutonEnregistrement.hidden = !actif?.textarea;
    boutonEnregistrement.classList.toggle('actif', mode() !== 'manuel'); // en couleur d'accent quand l'enregistrement est automatique
    statutEncodage.textContent = actif?.textarea ? E.encodage : '';
  }
  boutonEnregistrement.addEventListener('click', () => ouvrirMenu(
    boutonEnregistrement,
    ['manuel', 'auto', 'focus'].map((m) => ({ texte: E.modesEnregistrement[m], coche: mode() === m, action: () => options.choisirEnregistrement?.(m) })),
    null, { auDessus: true },
  ));

  function majStatut() {
    majBoutonEnregistrement();
    if (!actif || !actif.textarea) { statutGauche.textContent = ''; statutInfos.textContent = ''; boutonLangue.hidden = true; return; }
    boutonLangue.hidden = false;
    const nomLangue = nomDeLangue(actif.langue);
    boutonLangue.textContent = actif.langueManuelle !== undefined ? nomLangue : E.langueAuto(nomLangue);
    boutonLangue.title = E.changerLangue;
    boutonLangue.setAttribute('aria-label', `${E.changerLangue} : ${nomLangue}`);
    const ta = actif.textarea;
    const { ligne, colonne } = positionCurseur(ta.value, ta.selectionEnd);
    const n = Math.abs(ta.selectionEnd - ta.selectionStart);
    statutGauche.textContent = E.ligneColonne(ligne, colonne) + (n > 0 ? `  ·  ${E.selection(n)}` : '');
    statutInfos.textContent = '';
    const indent = actif.indent === '\t' ? E.indentationTab : E.indentationEspaces(actif.indent.length);
    const morceaux = [E.lignes(actif.lignes), indent, actif.finDeLigne === 'crlf' ? 'CRLF' : 'LF'];
    const erreurs = actif.diags.filter((p) => p.severite === 'erreur').length;
    if (erreurs > 0) morceaux.unshift(T.diagnostics.resume(erreurs, 0));
    statutInfos.textContent = morceaux.join('  ·  ');
  }

  // --- Langue du fichier : détectée d'après le nom, changeable à la main ------------------------------
  const nomDeLangue = (id) => (id ? NOMS_LANGUES[id] ?? id : E.langues.brut);
  const CHOIX_LANGUES = ['brut', ...Object.keys(NOMS_LANGUES).sort((x, y) => NOMS_LANGUES[x].localeCompare(NOMS_LANGUES[y], 'en'))];
  function definirLangue(o, choix) {
    // choix : undefined = automatique ; null = texte brut ; sinon l'identifiant du langage
    if (choix === undefined) delete o.langueManuelle; else o.langueManuelle = choix;
    o.langue = choix === undefined ? detecterLangue(o.nom) : choix;
    o.mettreAJour();
    analyserOnglet(o);
  }
  boutonLangue.addEventListener('click', () => {
    if (!actif?.textarea) return;
    const o = actif;
    const auto = o.langueManuelle === undefined;
    ouvrirMenu(boutonLangue, [
      { texte: E.langueAuto(nomDeLangue(detecterLangue(o.nom))), coche: auto, action: () => definirLangue(o, undefined) },
      ...CHOIX_LANGUES.map((id) => ({
        texte: nomDeLangue(id === 'brut' ? null : id), coche: !auto && (o.langue ?? 'brut') === id, action: () => definirLangue(o, id === 'brut' ? null : id),
      })),
    ], null, { auDessus: true });
  });

  function majBandeau() {
    let texte = '';
    if (actif?.supprime) texte = E.bandeauSupprime;
    else if (actif?.conflit) texte = E.conflit.message(actif.nom);
    else if (actif?.mixte && !actif.mixteVu) texte = E.bandeauMixte;
    bandeauTexte.textContent = texte;
    bandeauActions.hidden = !(actif?.conflit && !actif.supprime);
    bandeau.hidden = texte === '';
  }

  /**
   * Le fichier a changé sur le disque alors qu'il a des modifications non enregistrées dans l'éditeur.
   * « recharger » prend la version du disque (Ctrl + Z rend la nôtre) ; « garder » garde la nôtre : l'enregistrement remplacera celle du disque.
   */
  function resoudreConflit(o, choix) {
    const lu = o.conflit;
    if (!lu || !o.textarea) return;
    const ta = o.textarea;
    delete o.conflit;
    if (choix === 'recharger') {
      const d = Math.min(ta.selectionStart, lu.texte.length); const f = Math.min(ta.selectionEnd, lu.texte.length);
      remplacer(ta, { de: 0, a: ta.value.length, par: lu.texte, debut: d, fin: f });
      Object.assign(o, { finDeLigne: lu.finDeLigne, bom: lu.bom, mixte: lu.mixte });
    }
    o.base = lu.texte;
    dessinerOnglet(o);
    majBandeau();
    prevenir();
    ta.focus();
  }

  // --- Ouverture, activation, fermeture -------------------------------------------------------
  /** Montre les onglets des volets (un seul, ou deux côte à côte) et cache les autres. */
  function majVues() {
    for (const autre of onglets) {
      const i = vues.indexOf(autre);
      for (const e of [autre.zone, autre.panneau]) {
        if (!e) continue;
        e.hidden = i < 0;
        e.style.order = String(Math.max(i, 0));
        e.classList.toggle('volet-droit', divise && i === 1);
        e.classList.toggle('volet-actif', divise && i === volet);
        if (i >= 0) e.setAttribute('aria-label', divise ? E.volet(i + 1) : '');
      }
      dessinerOnglet(autre);
    }
    videDroite.hidden = !(divise && vues[1] === null);
    videDroite.style.order = '1';
    videDroite.classList.toggle('volet-droit', true);
    videDroite.classList.toggle('volet-actif', divise && volet === 1);
    corps.classList.toggle('divise', divise);
    vide.hidden = onglets.length > 0;
    boutonDivision.setAttribute('aria-pressed', String(divise));
    boutonDivision.title = divise ? E.fermerDivision : E.diviser;
    boutonDivision.setAttribute('aria-label', boutonDivision.title);
    boutonDivision.disabled = onglets.length === 0;
    for (const v of vues) if (v?.textarea) v.afficher();
  }

  function activer(o, { focus = false } = {}) {
    if (o && divise) {
      const deja = vues.indexOf(o);
      if (deja >= 0) volet = deja; else vues[volet] = o; // déjà affiché dans l'autre volet : on lui donne le focus
    } else { vues = [o, null]; volet = 0; }
    actif = vues[volet];
    majVues();
    o?.element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    recherche.actualiser();
    if (o?.textarea) { o.afficher(); if (focus) o.textarea.focus(); }
    majStatut();
    majBandeau();
    options.auDiagnostics?.(); // la fenêtre Diagnostics suit l'onglet actif
  }

  /** Ouvre un fichier du disque dans un onglet (ou active celui qui est déjà ouvert). */
  function ouvrir(chemin) {
    let o = onglets.find((x) => x.chemin === chemin);
    if (!o) {
      let octets;
      try { octets = disque.lire(chemin); } catch (e) { dire(E.illisible(texteErreur(e)), true); return; }
      o = { chemin, nom: nomDe(chemin), base: '', supprime: false, indent: '  ', finDeLigne: 'lf', bom: false, mixte: false, mixteVu: false, langue: detecterLangue(nomDe(chemin)) };
      creerOnglet(o);
      onglets.push(o);
      const lu = decoder(octets);
      if (lu.binaire) {
        const panneau = el('div', 'editeur-nontexte');
        panneau.append(el('p', 'titre-vide', E.nonTexte.titre));
        panneau.append(el('p', '', lu.raison === 'trop-gros' ? E.nonTexte.tropGros(formaterTaille(lu.taille)) : lu.raison === 'encodage' ? E.nonTexte.encodage : E.nonTexte.binaire));
        o.panneau = panneau;
        corps.append(panneau);
      } else {
        Object.assign(o, { base: lu.texte, finDeLigne: lu.finDeLigne, bom: lu.bom, mixte: lu.mixte, indent: detecterIndentation(lu.texte) });
        corps.append(creerZone(o, lu.texte));
      }
      dessinerOnglet(o);
    }
    activer(o, { focus: true });
  }

  async function fermerOnglet(o) {
    if (modifie(o) && mode() !== 'manuel' && !o.supprime) {
      if (!(await enregistrer(o))) return false; // mode automatique : on enregistre sans poser la question
    }
    if (modifie(o)) {
      const choix = await choisir({
        titre: E.fermeture.titre,
        message: E.fermeture.message(o.nom),
        defaut: 0,
        boutons: [
          { texte: E.fermeture.enregistrer, valeur: 'enregistrer', classe: 'principal' },
          { texte: E.fermeture.abandonner, valeur: 'abandonner', classe: 'danger' },
          { texte: E.fermeture.annuler, valeur: 'annuler' },
        ],
      });
      if (choix === null || choix === 'annuler') return false;
      if (choix === 'enregistrer' && !(await enregistrer(o))) return false;
    }
    retirer(o);
    return true;
  }

  function retirer(o) {
    const aLeFocus = o.textarea && document.activeElement === o.textarea;
    const i = onglets.indexOf(o);
    onglets.splice(i, 1);
    const iVue = vues.indexOf(o);
    clearTimeout(o.minuterieAnalyse);
    clearTimeout(o.minuterieAuto);
    o.observateur?.disconnect();
    o.element.remove();
    o.zone?.remove();
    o.panneau?.remove();
    if (iVue >= 0) {
      // Le volet qui montrait l'onglet prend le voisin qui n'est pas déjà affiché ailleurs ; sinon la division se referme.
      const autre = divise ? vues[1 - iVue] : null;
      const voisin = [onglets[Math.min(i, onglets.length - 1)], ...onglets].find((x) => x && x !== autre);
      if (divise && !voisin && autre) { divise = false; vues = [autre, null]; volet = 0; }
      else vues[iVue] = voisin ?? null;
      if (!divise) vues = [vues[0] ?? null, null];
      if (onglets.length === 0) { divise = false; vues = [null, null]; volet = 0; }
      if (actif === o || iVue === volet) { volet = divise ? iVue : 0; actif = vues[volet]; }
      majVues();
      if (actif) activer(actif, { focus: aLeFocus }); else { vide.hidden = onglets.length > 0; majStatut(); majBandeau(); options.auDiagnostics?.(); }
    } else majVues();
    prevenir();
    options.auDiagnostics?.();
  }

  // --- Enregistrement -------------------------------------------------------------------------
  async function enregistrer(o) {
    if (!o.textarea) return true;
    if (!modifie(o) && !o.supprime) { if (o === actif) dire(E.pasModifie); return true; }
    const texte = o.textarea.value;
    try {
      await disque.ecrire(o.chemin, encoder(texte, { finDeLigne: o.finDeLigne, bom: o.bom }));
    } catch (e) {
      dire(E.erreurEnregistrement(texteErreur(e)), true);
      return false;
    }
    o.base = texte;
    o.supprime = false;
    delete o.conflit; // on a choisi d'écrire notre version
    o.mixteVu = true; // les fins de ligne sont uniformisées : l'avertissement n'a plus lieu d'être
    dessinerOnglet(o);
    if (o === actif) { majBandeau(); dire(E.enregistre(o.nom)); }
    prevenir();
    return true;
  }

  // --- Quand le disque change sous les onglets ------------------------------------------------
  /** Un fichier ou un dossier a été renommé : les onglets suivent. */
  function renommer(ancien, nouveau) {
    for (const o of onglets) {
      if (o.chemin === ancien || o.chemin.startsWith(`${ancien}/`)) {
        o.chemin = nouveau + o.chemin.slice(ancien.length);
        o.nom = nomDe(o.chemin);
        o.element.dataset.chemin = o.chemin;
        const langue = o.langueManuelle !== undefined ? o.langue : detecterLangue(o.nom);
        if (langue !== o.langue && o.textarea) { o.langue = langue; o.mettreAJour(); analyserOnglet(o); } else o.langue = langue;
        dessinerOnglet(o);
      }
    }
  }
  /** Un fichier ou un dossier a été supprimé : les onglets concernés restent (le texte n'est pas perdu) mais sont marqués. */
  function supprime(chemin) {
    for (const o of onglets) {
      if (o.chemin === chemin || o.chemin.startsWith(`${chemin}/`)) { o.supprime = true; dessinerOnglet(o); }
    }
    majBandeau();
  }

  /** Remplace la racine du projet (le projet a été renommé). */
  function renommerRacine(ancien, nouveau) { renommer(ancien, nouveau); }

  return {
    element: conteneur,
    ouvrir,
    renommer,
    renommerRacine,
    supprime,
    /** Les chemins des onglets modifiés sur le disque pendant qu'ils avaient des modifications non enregistrées. */
    conflits: () => onglets.filter((o) => o.conflit).map((o) => o.chemin),
    /** Les onglets avec des modifications non enregistrées. */
    modifies: () => onglets.filter(modifie).map((o) => o.chemin),
    ouverts: () => onglets.map((o) => o.chemin),
    actif: () => actif?.chemin ?? null,
    enregistrerTout: async () => { for (const o of [...onglets]) if (modifie(o)) await enregistrer(o); },
    enregistrerActif: () => (actif ? enregistrer(actif) : Promise.resolve(true)),
    fermer: (chemin) => { const o = onglets.find((x) => x.chemin === chemin); return o ? fermerOnglet(o) : Promise.resolve(true); },
    afficher: (oui) => { conteneur.hidden = !oui; if (oui) for (const v of vues) if (v?.textarea) v.afficher(); },
    /** Affiche deux fichiers côte à côte (oui) ou un seul (non). */
    diviser: (oui) => basculerDivision(oui),
    /** Les chemins affichés dans chaque volet et le volet qui a le focus. */
    division: () => ({ divise, volets: vues.map((v) => v?.chemin ?? null), focus: volet }),
    detruire: () => {
      clearTimeout(minuterie);
      for (const o of onglets) { clearTimeout(o.minuterieAnalyse); clearTimeout(o.minuterieAuto); o.observateur?.disconnect(); }
      recherche.detruire();
      document.removeEventListener('selectionchange', surSelection);
      window.removeEventListener('blur', enregistrerEnPartant);
      window.removeEventListener('pagehide', enregistrerEnPartant);
      document.removeEventListener('visibilitychange', surVisibilite);
      conteneur.remove();
    },
    /** Ce que la fenêtre Diagnostics doit montrer pour l'onglet actif. */
    etatDiagnostics() {
      if (!actif) return { mode: 'aucun' };
      if (!actif.textarea) return { mode: 'non-texte', nom: actif.nom };
      if (!actif.langue || !LANGUES_ANALYSEES.has(actif.langue) || actif.textarea.value.length > LIMITE_COLORATION) return { mode: 'non-analyse', nom: actif.nom };
      const o = actif;
      const ligne = (n) => { const d = o.debuts[n - 1] ?? 0; const f = o.debuts[n] === undefined ? o.textarea.value.length : o.debuts[n] - 1; return o.textarea.value.slice(d, f); };
      return { mode: o.diags.length > 0 ? 'problemes' : 'ok', nom: o.nom, chemin: o.chemin, diags: o.diags, ligne };
    },
    /**
     * Le disque a changé (par exemple depuis le terminal) : un fichier ouvert qui n'existe plus est marqué supprimé ; un fichier
     * non modifié dans l'éditeur est relu s'il a changé sur le disque. Un fichier modifié dans l'éditeur n'est jamais touché.
     */
    verifierDisque() {
      for (const o of onglets) {
        if (disque.type(o.chemin) !== 'fichier') { if (!o.supprime) { o.supprime = true; dessinerOnglet(o); } continue; }
        if (o.supprime) { o.supprime = false; dessinerOnglet(o); } // le fichier existe de nouveau
        if (!o.textarea) continue;
        const lu = decoder(disque.lire(o.chemin));
        if (lu.binaire) continue;
        if (modifie(o)) {
          // Modifié dans l'éditeur ET sur le disque (autrement que par notre propre enregistrement) : on ne touche à rien, on demande.
          if (lu.texte !== o.base && lu.texte !== o.textarea.value) o.conflit = lu; else delete o.conflit;
          continue;
        }
        if (lu.texte === o.base) continue;
        const ta = o.textarea;
        const d = Math.min(ta.selectionStart, lu.texte.length); const f = Math.min(ta.selectionEnd, lu.texte.length);
        Object.assign(o, { base: lu.texte, finDeLigne: lu.finDeLigne, bom: lu.bom, mixte: lu.mixte });
        ta.value = lu.texte;
        ta.setSelectionRange(d, f);
        o.mettreAJour();
        planifierAnalyse(o);
      }
      majBandeau();
    },
    /** Les réglages d'affichage des problèmes ont changé : on redessine marques et soulignements. */
    rafraichirDiagnostics: () => { for (const o of onglets) if (o.textarea) analyserOnglet(o); },
    /** Le mode d'enregistrement a changé : en automatique, les modifications en attente sont enregistrées sous peu. */
    appliquerEnregistrement: () => { for (const o of onglets) { if (modifie(o) && mode() === 'auto') programmerAuto(o); else clearTimeout(o.minuterieAuto); } majBoutonEnregistrement(); },
    /** La langue d'un onglet (pour les tests et l'état). */
    langue: (chemin) => { const o = onglets.find((x) => x.chemin === chemin); return o ? { id: o.langue, manuelle: o.langueManuelle !== undefined } : null; },
    /** Va à une position du fichier (depuis un problème de la fenêtre Diagnostics) : sélectionne la plage et la montre. */
    aller: (chemin, d, f, opt) => aller(chemin, d, f, opt),
    /** Lance une action d'édition sur le fichier actif : commenter, dupliquer, monter, descendre, supprimerLigne, crochet, allerLigne. */
    executer,
    /** Le plan du fichier actif : [{ ligne, titre }] (vide s'il n'y a pas de fichier texte actif). */
    plan: () => (actif?.textarea ? plan(actif.textarea.value, actif.langue) : []),
    /** Place le curseur au début d'une ligne (à partir de 1) du fichier actif et la montre. */
    allerLigne(ligne) {
      const o = actif;
      if (!o?.textarea) return;
      const pos = positionDeLigne(o.textarea.value, ligne);
      if (pos !== null) aller(o.chemin, pos, pos);
    },
    /** Passe au fichier suivant (sens = 1) ou précédent (sens = -1) de la barre d'onglets. */
    changerOnglet(sens) {
      if (onglets.length < 2 || !actif) return;
      const i = onglets.indexOf(actif);
      const o = onglets[(i + sens + onglets.length) % onglets.length];
      activer(o, { focus: true });
    },
    /** Ferme le fichier actif (avec la question habituelle s'il est modifié). */
    fermerActif: () => (actif ? fermerOnglet(actif) : Promise.resolve(true)),
    /** Le fichier actif est-il un fichier texte ? */
    aFichierTexte: () => actif?.textarea !== undefined && actif !== null,
    /** Ouvre le panneau de recherche (avec un texte à chercher si on en donne un). */
    rechercher: (texte = '') => recherche.ouvrir(texte),
    rechercheOuverte: () => recherche.estOuvert(),
  };

  function aller(chemin, d, f, { focus = true } = {}) {
    const o = onglets.find((x) => x.chemin === chemin);
    if (!o?.textarea) return;
    activer(o);
    const ta = o.textarea;
    if (focus) ta.focus();
    ta.setSelectionRange(d, Math.max(d, f));
    const { ligne, colonne } = positionCurseur(ta.value, d);
    ta.scrollTop = Math.max(0, (ligne - 1) * HAUTEUR_LIGNE - ta.clientHeight / 2);
    const mesure = document.createElement('span');
    mesure.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:13px/20px var(--mono)';
    mesure.textContent = 'M'.repeat(50);
    ta.parentElement.append(mesure);
    const largeur = mesure.getBoundingClientRect().width / 50;
    mesure.remove();
    const x = (colonne - 1) * largeur;
    ta.scrollLeft = x < ta.clientWidth - 80 ? 0 : Math.max(0, x - ta.clientWidth / 2);
    o.afficher();
  }
}
