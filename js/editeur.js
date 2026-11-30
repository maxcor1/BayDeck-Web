// L'éditeur de texte : des onglets, un champ de saisie par fichier, des numéros de ligne, la ligne
// courante, l'indentation, les fins de ligne, l'enregistrement.
//
// Choix de conception : la saisie, le curseur, la sélection, le copier-coller, la méthode de saisie
// (clavier virtuel, langues asiatiques), annuler / rétablir et l'accessibilité viennent du <textarea> natif
// du navigateur ; tout le reste est écrit ici. Un champ par fichier ouvert : chacun garde SON historique
// d'annulation. Il y a un éditeur par projet (voir main.js) : les modifications non enregistrées
// restent quand on passe par l'accueil.

import { ICONES } from './icones.js';
import { choisir } from './dialogues.js';
import { texteErreur, T } from './textes.js';
import { nomDe } from './disque.js';
import {
  decoder, encoder, positionCurseur, nombreDeLignes, detecterIndentation, indenter, desindenter, entree,
} from './texte.js';

const E = T.editeur;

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
 * @param {object} options { auChangement() : appelé quand l'état « modifié » change }
 */
export function creerEditeur(racine, disque, options = {}) {
  const onglets = []; // { chemin, nom, ... } dans l'ordre d'affichage
  let actif = null;
  let tabLibre = false; // Échap a été pressé : le prochain Tab déplace le focus au lieu d'indenter
  let minuterie = null;

  // La sélection change aussi autrement qu'au clavier et à la souris (méthode de saisie, poignées tactiles) :
  // on suit le document entier plutôt que quelques événements.
  const surSelection = () => actif?.surSelection?.();
  document.addEventListener('selectionchange', surSelection);

  const conteneur = el('div', 'editeur');
  const barre = el('div', 'editeur-onglets');
  barre.setAttribute('role', 'tablist');
  barre.setAttribute('aria-label', E.onglets);
  const bandeau = el('p', 'editeur-bandeau');
  bandeau.hidden = true;
  const corps = el('div', 'editeur-corps');
  const vide = el('div', 'editeur-vide');
  vide.append(el('p', 'titre', E.vide), el('p', 'aide', E.videAide));
  const statut = el('div', 'editeur-statut');
  const statutGauche = el('span', 'statut-gauche');
  const statutDroite = el('span', 'statut-droite');
  const message = el('span', 'statut-message');
  message.setAttribute('role', 'status');
  statut.append(statutGauche, message, statutDroite);
  corps.append(vide);
  conteneur.append(barre, bandeau, corps, statut);
  racine.append(conteneur);

  // --- Aides ----------------------------------------------------------------------------------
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

  // --- Zone de saisie d'un fichier ------------------------------------------------------------
  function creerZone(o, texte) {
    const zone = el('div', 'editeur-zone');
    const gouttiere = el('div', 'gouttiere');
    gouttiere.setAttribute('aria-hidden', 'true');
    const gouttiereTexte = el('div', 'gouttiere-texte');
    gouttiere.append(gouttiereTexte);
    const saisie = el('div', 'editeur-saisie');
    const ligneCourante = el('div', 'ligne-courante');
    ligneCourante.setAttribute('aria-hidden', 'true');
    const ta = el('textarea', 'editeur-champ');
    ta.value = texte;
    ta.setSelectionRange(0, 0); // affecter `value` place le curseur à la FIN : on repart du début du fichier
    ta.spellcheck = false;
    ta.setAttribute('wrap', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.setAttribute('aria-multiline', 'true');
    saisie.append(ligneCourante, ta);
    zone.append(gouttiere, saisie);
    Object.assign(o, { zone, gouttiere, gouttiereTexte, ligneCourante, textarea: ta, lignes: 0 });

    const majGouttiere = () => {
      const n = nombreDeLignes(ta.value);
      if (n === o.lignes) return;
      o.lignes = n;
      let sortie = '1';
      for (let i = 2; i <= n; i++) sortie += `\n${i}`;
      gouttiereTexte.textContent = sortie;
      zone.style.setProperty('--chiffres', String(Math.max(3, String(n).length)));
    };
    const majDefilement = () => {
      gouttiere.scrollTop = ta.scrollTop;
      // La barre de défilement horizontale réduit la hauteur visible : la gouttière doit pouvoir descendre autant.
      gouttiereTexte.style.paddingBottom = `${ta.offsetHeight - ta.clientHeight + 8}px`;
      majLigneCourante();
    };
    const majLigneCourante = () => {
      const vide = ta.selectionStart !== ta.selectionEnd;
      ligneCourante.hidden = vide;
      if (vide) return;
      const { ligne } = positionCurseur(ta.value, ta.selectionStart);
      ligneCourante.style.transform = `translateY(${(ligne - 1) * 20 - ta.scrollTop}px)`;
    };
    o.mettreAJour = () => {
      majGouttiere();
      majLigneCourante();
      if (o === actif) majStatut();
      dessinerOnglet(o);
    };
    ta.addEventListener('input', () => { o.mettreAJour(); prevenir(); });
    ta.addEventListener('scroll', majDefilement);
    for (const evenement of ['keyup', 'mouseup', 'focus', 'select']) ta.addEventListener(evenement, () => { majLigneCourante(); if (o === actif) majStatut(); });
    o.surSelection = () => { if (document.activeElement === ta) { majLigneCourante(); if (o === actif) majStatut(); } };
    ta.addEventListener('keydown', (e) => touche(e, o));
    ta.addEventListener('blur', () => { tabLibre = false; });
    majGouttiere();
    majDefilement();
    return zone;
  }

  function touche(e, o) {
    const ta = o.textarea;
    if (e.isComposing) return; // saisie par méthode de saisie en cours : on n'y touche pas
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); enregistrer(o); return; }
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
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      remplacer(ta, entree(ta.value, ta.selectionStart, ta.selectionEnd, o.indent));
    }
  }

  // --- Barre d'état ---------------------------------------------------------------------------
  function majStatut() {
    if (!actif || !actif.textarea) { statutGauche.textContent = ''; statutDroite.textContent = ''; return; }
    const ta = actif.textarea;
    const { ligne, colonne } = positionCurseur(ta.value, ta.selectionEnd);
    const n = Math.abs(ta.selectionEnd - ta.selectionStart);
    statutGauche.textContent = E.ligneColonne(ligne, colonne) + (n > 0 ? `  ·  ${E.selection(n)}` : '');
    const indent = actif.indent === '\t' ? E.indentationTab : E.indentationEspaces(actif.indent.length);
    statutDroite.textContent = [E.lignes(actif.lignes), indent, E.encodage, actif.finDeLigne === 'crlf' ? 'CRLF' : 'LF'].join('  ·  ');
  }

  function majBandeau() {
    let texte = '';
    if (actif?.supprime) texte = E.bandeauSupprime;
    else if (actif?.mixte && !actif.mixteVu) texte = E.bandeauMixte;
    bandeau.textContent = texte;
    bandeau.hidden = texte === '';
  }

  // --- Ouverture, activation, fermeture -------------------------------------------------------
  function activer(o, { focus = false } = {}) {
    actif = o;
    for (const autre of onglets) {
      autre.zone?.toggleAttribute('hidden', autre !== o);
      if (autre.panneau) autre.panneau.hidden = autre !== o;
      dessinerOnglet(autre);
    }
    vide.hidden = onglets.length > 0;
    o?.element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (o?.textarea) { o.mettreAJour(); if (focus) o.textarea.focus(); }
    majStatut();
    majBandeau();
  }

  /** Ouvre un fichier du disque dans un onglet (ou active celui qui est déjà ouvert). */
  function ouvrir(chemin) {
    let o = onglets.find((x) => x.chemin === chemin);
    if (!o) {
      let octets;
      try { octets = disque.lire(chemin); } catch (e) { dire(E.illisible(texteErreur(e)), true); return; }
      o = { chemin, nom: nomDe(chemin), base: '', supprime: false, indent: '  ', finDeLigne: 'lf', bom: false, mixte: false, mixteVu: false };
      creerOnglet(o);
      onglets.push(o);
      const lu = decoder(octets);
      if (lu.binaire) {
        const panneau = el('div', 'editeur-nontexte');
        panneau.append(el('p', 'titre', E.nonTexte.titre));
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
    o.element.remove();
    o.zone?.remove();
    o.panneau?.remove();
    if (actif === o) {
      actif = null;
      const voisin = onglets[Math.min(i, onglets.length - 1)];
      if (voisin) activer(voisin, { focus: aLeFocus }); else { vide.hidden = false; majStatut(); majBandeau(); }
    }
    prevenir();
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
    /** Les onglets avec des modifications non enregistrées. */
    modifies: () => onglets.filter(modifie).map((o) => o.chemin),
    ouverts: () => onglets.map((o) => o.chemin),
    actif: () => actif?.chemin ?? null,
    enregistrerTout: async () => { for (const o of [...onglets]) if (modifie(o)) await enregistrer(o); },
    enregistrerActif: () => (actif ? enregistrer(actif) : Promise.resolve(true)),
    fermer: (chemin) => { const o = onglets.find((x) => x.chemin === chemin); return o ? fermerOnglet(o) : Promise.resolve(true); },
    afficher: (oui) => { conteneur.hidden = !oui; if (oui && actif?.textarea) { actif.mettreAJour(); } },
    detruire: () => { clearTimeout(minuterie); document.removeEventListener('selectionchange', surSelection); conteneur.remove(); },
  };
}
