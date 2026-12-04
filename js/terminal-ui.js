// La fenêtre « Terminal » : un terminal SIMULÉ (aucun programme n'est lancé) qui agit sur les fichiers du projet ouvert.
// Chaque projet a ses terminaux (en onglets), qui démarrent dans le dossier du projet. Voir shell.js pour les commandes.

import { ICONES } from './icones.js';
import { T, texteErreur } from './textes.js';
import { creerShell } from './shell.js';
import { lancerNodeIsole } from './node-isole.js';
import { analyserAnsi, presentation, trouverLiens, trouverOccurrences, STYLE_VIDE } from './ansi.js';

const X = T.terminal;
const MAX_SEGMENTS = 3000;
const TAILLE_DEFAUT = 13; // px
const TAILLE_MIN = 8;
const TAILLE_MAX = 28;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** Le plus long début commun à toutes les chaînes. */
function prefixeCommun(liste) {
  if (liste.length === 0) return '';
  let p = liste[0];
  for (const s of liste) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

/**
 * @param {HTMLElement} racineEl  la zone de contenu de la fenêtre
 * @param {object} api { disque, ouvrir(chemin) : ouvre un fichier dans l'éditeur du projet courant }
 */
export function creerTerminal(racineEl, { disque, ouvrir, git = null }) {
  racineEl.replaceChildren();
  racineEl.classList.add('sans-marge');
  const conteneur = el('div', 'terminal');
  racineEl.append(conteneur);
  const barre = el('div', 'terminal-barre');
  const onglets = el('div', 'terminal-onglets');
  onglets.setAttribute('role', 'tablist');
  onglets.setAttribute('aria-label', X.titre);
  const boutonNouveau = el('button', 'bouton-icone terminal-nouveau');
  boutonNouveau.type = 'button';
  boutonNouveau.innerHTML = ICONES.plus;
  boutonNouveau.title = X.nouveau;
  boutonNouveau.setAttribute('aria-label', X.nouveau);
  const boutonRecherche = el('button', 'bouton-icone terminal-loupe');
  boutonRecherche.type = 'button';
  boutonRecherche.innerHTML = ICONES.chercher;
  boutonRecherche.title = X.boutonRecherche;
  boutonRecherche.setAttribute('aria-label', X.boutonRecherche);
  barre.append(onglets, boutonRecherche, boutonNouveau);
  const corps = el('div', 'terminal-corps');
  const vide = el('p', 'terminal-vide', X.aucunProjet);
  conteneur.append(barre, corps, vide);

  const projets = new Map(); // racine → { sessions: [], actif: session|null, compteur }
  let racine = null;
  let tabLibre = false;

  const courant = () => (racine ? projets.get(racine) ?? null : null);

  // --- Sessions -------------------------------------------------------------------------------
  /** Ajoute un texte avec des liens cliquables (adresses http et https seulement ; le texte reste du texte). */
  function ajouterAvecLiens(parent, texte) {
    let i = 0;
    for (const l of trouverLiens(texte)) {
      if (l.debut > i) parent.append(texte.slice(i, l.debut));
      const a = el('a', 'terminal-lien', l.url);
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      parent.append(a);
      i = l.fin;
    }
    if (i < texte.length) parent.append(texte.slice(i));
  }

  /** Écrit la sortie d'une commande : les séquences de couleur ANSI deviennent des styles, les adresses des liens. */
  function ecrire(s, texte, classe = '') {
    if (texte === '') return;
    const { morceaux, style } = analyserAnsi(texte, s.style);
    s.style = style;
    for (const m of morceaux) {
      const p = presentation(m.style);
      const span = el('span', ['terminal-texte', classe, ...p.classes].filter(Boolean).join(' '));
      if (p.couleur) span.style.color = p.couleur;
      if (p.fond) span.style.backgroundColor = p.fond;
      ajouterAvecLiens(span, m.texte);
      s.sortie.append(span);
    }
    while (s.sortie.childElementCount > MAX_SEGMENTS) s.sortie.firstElementChild.remove();
    s.sortie.scrollTop = s.sortie.scrollHeight;
  }

  function ligneDeCommande(s, texte) {
    const ligne = el('div', 'terminal-commande');
    ligne.append(el('span', 'terminal-invite', `${s.invite.textContent} `), document.createTextNode(texte));
    s.sortie.append(ligne);
    s.sortie.scrollTop = s.sortie.scrollHeight;
  }

  function majInvite(s) {
    s.invite.textContent = `${s.shell.invite()} $`;
    s.champ.setAttribute('aria-label', `${X.entree} : ${s.invite.textContent}`);
  }

  function creerSession(dossier) {
    const projet = projets.get(dossier);
    projet.compteur++;
    const nom = X.nomOnglet(projet.compteur);
    const element = el('div', 'terminal-session');
    element.setAttribute('role', 'tabpanel');
    const sortie = el('div', 'terminal-sortie');
    sortie.setAttribute('role', 'log');
    sortie.setAttribute('aria-label', X.sortie);
    const saisie = el('div', 'terminal-saisie');
    const invite = el('span', 'terminal-invite');
    invite.setAttribute('aria-hidden', 'true');
    const champ = el('input', 'terminal-champ');
    champ.type = 'text';
    champ.spellcheck = false;
    champ.autocomplete = 'off';
    champ.setAttribute('autocapitalize', 'off');
    champ.setAttribute('autocorrect', 'off');
    saisie.append(invite, champ);
    const rech = creerBarreRecherche();
    element.append(sortie, saisie, rech.barre);
    // `read` sans redirection : le terminal attend une ligne tapée (promesse résolue par lancer(), ou par null avec Ctrl+C)
    const lireLigne = () => new Promise((ok) => {
      s.lecture = { ok };
      s.invite.textContent = '';
      s.champ.readOnly = false;
      s.champ.focus();
    });
    const shell = creerShell({
      disque, textes: X, racine: dossier, texteErreurDisque: texteErreur, ouvrir, machine: 'devstation', git, lireLigne, executerNode: lancerNodeIsole,
      // « commande & » : ce qu'une tâche de fond écrit quand aucune commande ne tourne arrive ici, dans la même zone de sortie
      surSortieFond: (seg) => ecrire(s, seg.texte, seg.flux === 'erreur' ? 'terminal-erreur' : ''),
    });
    const s = { nom, element, sortie, invite, champ, shell, pos: -1, brouillon: '', occupe: false, attente: null, lecture: null, bouton: null, dossier, style: STYLE_VIDE, rech, ranges: [], courant: -1 };
    rech.brancher(s);
    element.hidden = true;
    corps.append(element);
    projet.sessions.push(s);
    ecrire(s, `${X.bienvenue}\n`, 'terminal-info');
    majInvite(s);

    sortie.addEventListener('mouseup', () => { if (window.getSelection().toString() === '') champ.focus(); });
    champ.addEventListener('blur', () => { tabLibre = false; });
    champ.addEventListener('keydown', (e) => surTouche(e, s));
    return s;
  }

  /** Nombre de colonnes du terminal : largeur utile de la zone de sortie divisée par la largeur d'un caractère. */
  function colonnesDe(s) {
    const sonde = el('span', 'terminal-texte');
    sonde.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    sonde.textContent = '0'.repeat(50);
    s.sortie.append(sonde);
    const largeurCar = sonde.getBoundingClientRect().width / 50;
    sonde.remove();
    const st = getComputedStyle(s.sortie);
    const utile = s.sortie.clientWidth - Number.parseFloat(st.paddingLeft) - Number.parseFloat(st.paddingRight);
    return largeurCar > 0 && utile > 0 ? Math.max(20, Math.floor(utile / largeurCar)) : 0;
  }

  async function lancer(s) {
    const ligne = s.champ.value;
    s.champ.value = '';
    s.pos = -1;
    s.brouillon = '';
    // Une commande attend une ligne (`read`) : on la lui remet, sans rien exécuter
    if (s.lecture) {
      const { ok } = s.lecture;
      s.lecture = null;
      s.champ.readOnly = true;
      ecrire(s, `${ligne}\n`);
      ok(ligne);
      return;
    }
    // Commande inachevée (guillemet ouvert, « if » sans « fi », « | » final…) : on demande la suite, comme « > » dans un vrai shell
    const texte = s.attente === null ? ligne : `${s.attente}\n${ligne}`;
    ligneDeCommande(s, ligne);
    if (ligne.trim() !== '' || s.attente !== null) {
      if (s.shell.estIncomplet(texte)) { s.attente = texte; s.invite.textContent = '>'; return; }
    }
    s.attente = null;
    s.style = STYLE_VIDE; // chaque commande repart d'un texte sans couleur
    s.occupe = true;
    s.champ.readOnly = true;
    // La sortie arrive à mesure (une boucle longue s'affiche au fil de l'eau) ; on la regroupe pour ne pas redessiner à chaque ligne
    let tampon = []; let minuterie = null;
    const vider = () => {
      minuterie = null;
      if (tampon.length === 0) return;
      for (const seg of tampon) ecrire(s, seg.texte, seg.flux === 'erreur' ? 'terminal-erreur' : '');
      tampon = [];
    };
    const surSegment = (seg) => {
      if (seg.flux === 'effacer') { tampon = []; s.sortie.replaceChildren(); s.style = STYLE_VIDE; return; }
      tampon.push(seg);
      if (minuterie === null) minuterie = setTimeout(vider, 30);
    };
    let resultat;
    try { resultat = await s.shell.executer(texte, { surSegment, interactif: true, colonnes: colonnesDe(s) }); } catch (e) { tampon.push({ flux: 'erreur', texte: `${String(e?.message ?? e)}\n` }); resultat = { quitter: false }; }
    if (minuterie !== null) clearTimeout(minuterie);
    vider();
    s.lecture = null;
    s.occupe = false;
    s.champ.readOnly = false;
    majInvite(s);
    if (!s.rech.barre.hidden) chercher(s, true);
    if (resultat.quitter) { fermer(s); return; }
    if (courant()?.actif === s) s.champ.focus();
  }

  function completer(s) {
    const { debut, fin, candidats } = s.shell.completer(s.champ.value, s.champ.selectionStart ?? s.champ.value.length);
    if (candidats.length === 0) return;
    const tape = s.champ.value.slice(debut, fin);
    const commun = prefixeCommun(candidats);
    let nouveau = commun;
    if (candidats.length === 1 && !commun.endsWith('/')) nouveau += ' ';
    if (nouveau.length > tape.length) {
      const valeur = s.champ.value.slice(0, debut) + nouveau + s.champ.value.slice(fin);
      s.champ.value = valeur;
      const p = debut + nouveau.length;
      s.champ.setSelectionRange(p, p);
    } else if (candidats.length > 1) {
      ligneDeCommande(s, s.champ.value);
      ecrire(s, `${candidats.join('  ')}\n`);
    }
  }

  function surTouche(e, s) {
    // Recherche et zoom marchent aussi pendant qu'une commande tourne.
    if (!e.isComposing && (e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'f') { e.preventDefault(); ouvrirRecherche(s); return; }
      if (k === '+' || k === '=') { e.preventDefault(); zoomer(1); return; }
      if (k === '-' || k === '_') { e.preventDefault(); zoomer(-1); return; }
      if (k === '0' && !e.shiftKey) { e.preventDefault(); zoomer(0); return; }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (s.occupe) {
      // Pendant qu'une commande tourne : Ctrl+C l'arrête ; si elle attend une ligne (`read`), on peut la taper ; le reste est bloqué
      if (!e.isComposing && mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && s.champ.selectionStart === s.champ.selectionEnd) {
        e.preventDefault();
        s.shell.interrompre();
        if (s.lecture) { const { ok } = s.lecture; s.lecture = null; s.champ.readOnly = true; s.champ.value = ''; ok(null); }
        return;
      }
      if (s.lecture && !e.isComposing) {
        if (e.key === 'Enter') { e.preventDefault(); lancer(s); }
        return;
      }
      if (e.key !== 'Tab') e.preventDefault();
      return;
    }
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); lancer(s); return; }
    if (e.key === 'Escape') { tabLibre = true; return; }
    if (e.key === 'Tab' && !mod && !e.altKey && !e.shiftKey) {
      if (tabLibre) return;
      e.preventDefault();
      completer(s);
      return;
    }
    tabLibre = false;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const h = s.shell.historique();
      if (h.length === 0) return;
      e.preventDefault();
      if (s.pos === -1) { if (e.key === 'ArrowDown') return; s.brouillon = s.champ.value; s.pos = h.length; }
      s.pos += e.key === 'ArrowUp' ? -1 : 1;
      if (s.pos < 0) s.pos = 0;
      if (s.pos >= h.length) { s.pos = -1; s.champ.value = s.brouillon; } else s.champ.value = h[s.pos];
      const p = s.champ.value.length;
      s.champ.setSelectionRange(p, p);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'c' && s.champ.selectionStart === s.champ.selectionEnd) {
        e.preventDefault();
        ligneDeCommande(s, `${s.champ.value}${X.interrompu}`);
        s.champ.value = ''; s.pos = -1;
        if (s.attente !== null) { s.attente = null; majInvite(s); }
      } else if (k === 'l') { e.preventDefault(); s.sortie.replaceChildren(); s.style = STYLE_VIDE; } else if (k === 'u') { e.preventDefault(); s.champ.value = ''; }
    }
  }

  // --- Zoom du texte (comme le natif : agrandir, réduire, taille d'origine ; pas enregistré) ---------
  let taille = TAILLE_DEFAUT;
  function zoomer(delta) {
    taille = delta === 0 ? TAILLE_DEFAUT : Math.max(TAILLE_MIN, Math.min(TAILLE_MAX, taille + delta));
    conteneur.style.setProperty('--terminal-taille', `${taille}px`);
  }
  // Ctrl + molette : zoom du terminal (et non de la page) tant que le pointeur est sur lui.
  corps.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomer(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  // --- Recherche dans la sortie ------------------------------------------------------------------
  const surlignage = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function';

  function creerBarreRecherche() {
    const barre = el('div', 'terminal-recherche');
    barre.hidden = true;
    barre.setAttribute('role', 'search');
    const champ = el('input', 'terminal-recherche-champ');
    champ.type = 'text';
    champ.spellcheck = false;
    champ.autocomplete = 'off';
    champ.placeholder = X.rechercher;
    champ.setAttribute('aria-label', X.rechercher);
    const compte = el('span', 'terminal-recherche-compte');
    compte.setAttribute('role', 'status');
    const bouton = (classe, icone, nom) => {
      const b = el('button', `bouton-icone ${classe}`);
      b.type = 'button'; b.innerHTML = icone; b.title = nom; b.setAttribute('aria-label', nom);
      return b;
    };
    const precedent = bouton('terminal-recherche-precedent', ICONES.haut, X.occurrencePrecedente);
    const suivant = bouton('terminal-recherche-suivant', ICONES.bas, X.occurrenceSuivante);
    const fermerBouton = bouton('terminal-recherche-fermer', ICONES.fermer, X.fermerRecherche);
    barre.append(champ, compte, precedent, suivant, fermerBouton);
    return {
      barre, champ, compte,
      brancher(s) {
        champ.addEventListener('input', () => chercher(s));
        champ.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); aller(s, e.shiftKey ? 1 : -1); } // Entrée : vers le haut, comme dans le natif
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermerRecherche(s); }
        });
        precedent.addEventListener('click', () => aller(s, -1));
        suivant.addEventListener('click', () => aller(s, 1));
        fermerBouton.addEventListener('click', () => fermerRecherche(s));
      },
    };
  }

  /** Les occurrences de la recherche : une plage de texte par occurrence (retrouvées dans les nœuds texte de la sortie). */
  function plagesDe(s, requete) {
    const noeuds = []; let total = '';
    const marcheur = document.createTreeWalker(s.sortie, NodeFilter.SHOW_TEXT);
    while (marcheur.nextNode()) { noeuds.push({ noeud: marcheur.currentNode, debut: total.length }); total += marcheur.currentNode.data; }
    const positions = trouverOccurrences(total, requete);
    const plages = [];
    let k = 0;
    const lieu = (pos) => { while (k + 1 < noeuds.length && noeuds[k + 1].debut <= pos) k++; return [noeuds[k].noeud, pos - noeuds[k].debut]; };
    for (const p of positions) {
      k = 0; // les positions montent, mais une plage finit après son début : on repart du début pour rester simple et sûr
      const [n1, o1] = lieu(p);
      const [n2, o2] = lieu(p + requete.length - 1);
      const r = document.createRange();
      r.setStart(n1, o1); r.setEnd(n2, o2 + 1);
      plages.push(r);
    }
    return plages;
  }

  function effacerSurlignage() {
    if (surlignage) { CSS.highlights.delete('terminal-trouve'); CSS.highlights.delete('terminal-courant'); }
  }

  function montrerCourant(s) {
    const r = s.rech;
    if (surlignage) {
      CSS.highlights.set('terminal-trouve', new Highlight(...s.ranges));
      if (s.courant >= 0) CSS.highlights.set('terminal-courant', new Highlight(s.ranges[s.courant]));
      else CSS.highlights.delete('terminal-courant');
    } else if (s.courant >= 0) {
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(s.ranges[s.courant]);
    }
    if (s.courant >= 0) s.ranges[s.courant].startContainer.parentElement?.scrollIntoView({ block: 'center' });
    r.compte.textContent = r.champ.value === '' ? '' : s.ranges.length === 0 ? X.aucunResultat : X.resultat(s.courant + 1, s.ranges.length);
  }

  /** Relance la recherche (après une frappe ou une nouvelle sortie) ; `garder` : reste sur la même occurrence si possible. */
  function chercher(s, garder = false) {
    const ancien = s.courant;
    s.ranges = s.rech.champ.value === '' ? [] : plagesDe(s, s.rech.champ.value);
    s.courant = s.ranges.length === 0 ? -1 : garder && ancien >= 0 ? Math.min(ancien, s.ranges.length - 1) : s.ranges.length - 1; // on part de la plus basse
    montrerCourant(s);
  }

  function aller(s, sens) {
    if (s.ranges.length === 0) return;
    s.courant = (s.courant + sens + s.ranges.length) % s.ranges.length;
    montrerCourant(s);
  }

  function ouvrirRecherche(s) {
    s.rech.barre.hidden = false;
    s.rech.champ.focus();
    s.rech.champ.select();
    chercher(s);
  }

  function fermerRecherche(s) {
    s.rech.barre.hidden = true;
    s.ranges = []; s.courant = -1;
    effacerSurlignage();
    s.rech.compte.textContent = '';
    if (courant()?.actif === s) s.champ.focus();
  }

  boutonRecherche.addEventListener('click', () => { const s = courant()?.actif; if (s) ouvrirRecherche(s); });

  // --- Onglets --------------------------------------------------------------------------------
  function dessinerOnglets() {
    onglets.replaceChildren();
    const p = courant();
    if (!p) return;
    for (const s of p.sessions) {
      const actif = p.actif === s;
      const bouton = el('div', 'terminal-onglet');
      bouton.setAttribute('role', 'tab');
      bouton.setAttribute('aria-selected', String(actif));
      bouton.tabIndex = actif ? 0 : -1;
      const titre = el('button', 'terminal-onglet-titre', s.nom);
      titre.type = 'button';
      titre.tabIndex = -1;
      titre.addEventListener('click', () => activer(s, true));
      const fermerBtn = el('button', 'bouton-icone terminal-onglet-fermer');
      fermerBtn.type = 'button';
      fermerBtn.tabIndex = -1;
      fermerBtn.innerHTML = ICONES.fermer;
      fermerBtn.title = X.fermer(s.nom);
      fermerBtn.setAttribute('aria-label', X.fermer(s.nom));
      fermerBtn.addEventListener('click', (e) => { e.stopPropagation(); fermer(s); });
      bouton.append(titre, fermerBtn);
      bouton.addEventListener('keydown', (e) => {
        const i = p.sessions.indexOf(s);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const suivant = p.sessions[(i + (e.key === 'ArrowRight' ? 1 : -1) + p.sessions.length) % p.sessions.length];
          activer(suivant); onglets.children[p.sessions.indexOf(suivant)]?.focus(); e.preventDefault();
        } else if (e.key === 'Enter' || e.key === ' ') { activer(s, true); e.preventDefault(); } else if (e.key === 'Delete') { fermer(s); e.preventDefault(); }
      });
      s.bouton = bouton;
      onglets.append(bouton);
    }
  }

  function activer(s, focus = false) {
    const p = courant();
    if (!p) return;
    p.actif = s;
    for (const x of p.sessions) x.element.hidden = x !== s;
    dessinerOnglets();
    effacerSurlignage();
    if (s && !s.rech.barre.hidden) montrerCourant(s);
    if (s) { if (s.rech.barre.hidden) s.sortie.scrollTop = s.sortie.scrollHeight; if (focus) s.champ.focus(); }
  }

  function fermer(s) {
    const p = projets.get(s.dossier);
    if (!p) return;
    const i = p.sessions.indexOf(s);
    if (i < 0) return;
    p.sessions.splice(i, 1);
    s.shell.fermer(); // les tâches de fond s'arrêtent avec leur terminal
    s.element.remove();
    if (p.actif === s) p.actif = p.sessions[Math.min(i, p.sessions.length - 1)] ?? null;
    if (racine === s.dossier) {
      if (p.actif === null && p.sessions.length === 0) { const n = creerSession(s.dossier); p.actif = n; }
      activer(p.actif, true);
    }
  }

  boutonNouveau.addEventListener('click', () => { const p = courant(); if (!p) return; const s = creerSession(racine); activer(s, true); });
  conteneur.addEventListener('mousedown', () => { /* le focus est géré par les champs */ });

  function montrer() {
    const p = courant();
    vide.hidden = racine !== null;
    boutonNouveau.disabled = racine === null;
    boutonRecherche.disabled = racine === null;
    corps.hidden = racine === null;
    for (const autre of projets.values()) for (const s of autre.sessions) s.element.hidden = true;
    if (p) activer(p.actif ?? p.sessions[0]); else onglets.replaceChildren();
  }

  return {
    element: conteneur,
    /** Le projet ouvert (ou null) : ses terminaux s'affichent ; le premier est créé au besoin. */
    definirRacine(nouvelle) {
      racine = nouvelle;
      if (nouvelle !== null && !projets.has(nouvelle)) {
        projets.set(nouvelle, { sessions: [], actif: null, compteur: 0 });
        const s = creerSession(nouvelle);
        projets.get(nouvelle).actif = s;
      }
      montrer();
    },
    /** Un projet est renommé ou supprimé : ses terminaux (qui pointent vers l'ancien dossier) sont fermés. */
    oublier(dossier) {
      const p = projets.get(dossier);
      if (!p) return;
      for (const s of p.sessions) { s.shell.fermer(); s.element.remove(); }
      projets.delete(dossier);
      if (racine === dossier) { racine = null; montrer(); }
    },
    focus() { courant()?.actif?.champ.focus(); },
    /** Pour les tests. */
    etat() {
      const p = courant();
      return { racine, sessions: p ? p.sessions.map((s) => ({ nom: s.nom, cwd: s.shell.cwd(), invite: s.invite.textContent })) : [], actif: p?.actif ? p.sessions.indexOf(p.actif) : -1 };
    },
    detruire() { conteneur.remove(); },
  };
}
