// La fenêtre « Aperçu » : montre la page HTML d'un projet dans un cadre ISOLÉ (sandbox sans « allow-same-origin » : le code
// du projet ne peut ni lire le disque de l'IDE ni ses réglages), la met à jour quand un fichier du projet est
// enregistré, relaie sa console et ses erreurs, et suit ses liens vers d'autres pages du projet.

import { ICONES } from './icones.js';
import { T } from './textes.js';
import { construirePage, extraireCss, avecDefilement, pagesDuProjet, resoudre, estPageHtml, APPAREILS, orienter, echelle } from './apercu.js';
import { ouvrirMenu } from './menu.js';
import { creerLimiteDeDebit } from './limite-debit.js';

const A = T.apercu;
const MAX_MESSAGES = 500;
/** Messages ignorés (débit dépassé) au-delà desquels la page qui les envoie est arrêtée. */
const SEUIL_ARRET = 3000;

/** Les droits du cadre : jamais `allow-same-origin` (le code du projet ne doit ni lire le disque de l'IDE, ni ses réglages, ni `parent`). */
const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';

const echapperHtml = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Attente entre un changement du disque et la mise à jour de l'aperçu : juste de quoi regrouper les changements d'un même geste. */
const DELAI_RECONSTRUCTION = 60;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/**
 * @param {HTMLElement} racineEl  la zone de contenu de la fenêtre
 * @param {object} api { disque }
 */
export function creerApercu(racineEl, { disque }) {
  racineEl.replaceChildren();
  racineEl.classList.add('sans-marge');
  const conteneur = el('div', 'apercu');
  racineEl.append(conteneur);

  // --- Barre d'outils -------------------------------------------------------------------------
  const barre = el('div', 'apercu-barre');
  /** Un bouton rond de la barre (icône seule : le nom est dans `title` et `aria-label`). */
  const boutonBarre = (classe, icone, nom) => {
    const b = el('button', `bouton-icone ${classe}`);
    b.type = 'button';
    b.innerHTML = icone;
    b.title = nom;
    b.setAttribute('aria-label', nom);
    return b;
  };
  const boutonPrecedent = boutonBarre('apercu-precedent', ICONES.fleche, A.precedente);
  const boutonSuivant = boutonBarre('apercu-suivant', ICONES.fleche, A.suivante);
  const boutonRecharger = boutonBarre('apercu-recharger', ICONES.recharger, A.recharger);
  // L'adresse : le chemin de la page dans le projet. On peut y taper un autre chemin ; la liste propose les pages du projet.
  const champ = el('input', 'apercu-page');
  champ.type = 'text';
  champ.spellcheck = false;
  champ.autocomplete = 'off';
  champ.setAttribute('aria-label', A.page);
  champ.title = A.adresse;
  champ.setAttribute('list', 'apercu-pages');
  const listePages = el('datalist');
  listePages.id = 'apercu-pages';
  const boutonExterne = boutonBarre('apercu-externe', ICONES.externe, A.ouvrirOnglet);
  const boutonReglages = boutonBarre('apercu-reglages', ICONES.fleche, A.reglages);
  boutonReglages.setAttribute('aria-haspopup', 'menu');
  boutonReglages.setAttribute('aria-expanded', 'false');
  const boutonConsole = el('button', 'apercu-bascule-console');
  boutonConsole.type = 'button';
  boutonConsole.setAttribute('aria-expanded', 'false');
  const compteur = el('span', 'apercu-compteur');
  boutonConsole.append(el('span', 'apercu-console-icone'), document.createTextNode(A.console), compteur);
  boutonConsole.firstChild.innerHTML = ICONES.terminal;
  barre.append(boutonPrecedent, boutonSuivant, boutonRecharger, champ, listePages, boutonExterne, boutonReglages, boutonConsole);

  // --- Cadre, message vide, console -------------------------------------------------------------
  const corps = el('div', 'apercu-corps');
  const cadre = el('iframe', 'apercu-cadre');
  cadre.setAttribute('sandbox', SANDBOX);
  cadre.setAttribute('referrerpolicy', 'no-referrer');
  cadre.hidden = true;
  const ecran = el('div', 'apercu-ecran'); // à la taille de l'appareil choisi (ou de tout le panneau)
  ecran.append(cadre);
  const vide = el('p', 'apercu-vide');
  corps.append(ecran, vide);
  const console_ = el('div', 'apercu-console');
  console_.hidden = true;
  const enteteConsole = el('div', 'apercu-console-entete');
  const boutonEffacer = el('button', 'bouton secondaire', A.effacer);
  boutonEffacer.type = 'button';
  enteteConsole.append(boutonEffacer);
  const liste = el('ul', 'apercu-messages');
  liste.setAttribute('aria-label', A.console);
  liste.setAttribute('role', 'log');
  const aucunMessage = el('p', 'apercu-aucun', A.consoleVide);
  console_.append(enteteConsole, aucunMessage, liste);
  conteneur.append(barre, corps, console_);

  // --- État -------------------------------------------------------------------------------------
  let racine = null;
  const pageParProjet = new Map();
  const historiqueParProjet = new Map(); // projet → { liste: pages vues, i: position }
  const dernierSuiviParProjet = new Map(); // projet → dernier fichier HTML de l'éditeur dont l'aperçu a pris la suite
  let appareil = null; // index dans APPAREILS (null : taille du panneau)
  let pivote = false;
  let rechargerAuto = true; // recharger à l'enregistrement
  let ext = null; // l'aperçu ouvert dans un autre onglet : { fenetre, cadre, charge }
  let sale = false;
  let minuterie = null;
  let erreurs = 0;
  // Mise à jour sans rechargement : si seul le CSS des feuilles de style a changé, on envoie les nouveaux styles à la page.
  let dernierSquelette = null; // la page construite, sans le CSS des feuilles liées
  let dernierManquants = ''; // les fichiers manquants (un changement demande un rechargement : on le dit dans la console)
  let derniereCle = ''; // projet et page montrés
  let cadreCharge = false; // la page du cadre est chargée (elle peut recevoir des styles)
  let defilement = null; // la position de défilement de la page, rendue après un rechargement
  const cacheDonnees = new Map(); // les images déjà codées en `data:`

  const relatif = (chemin) => (racine && chemin.startsWith(`${racine}/`) ? chemin.slice(racine.length + 1) : chemin);

  function ajouterMessage(niveau, texte) {
    const li = el('li', `apercu-message niveau-${niveau}`);
    const marque = el('span', 'apercu-niveau');
    marque.append(el('span', 'sr-seul', A.niveaux[niveau] ?? niveau));
    li.append(marque, el('span', 'apercu-texte', texte));
    liste.append(li);
    while (liste.children.length > MAX_MESSAGES) liste.firstChild.remove();
    if (niveau === 'error') erreurs++;
    majCompteur();
    defilerConsole();
  }
  // Le défilement force un calcul de mise en page : une fois par image, pas une fois par message.
  let defilementPlanifie = false;
  function defilerConsole() {
    if (defilementPlanifie) return;
    defilementPlanifie = true;
    requestAnimationFrame(() => { defilementPlanifie = false; console_.scrollTop = console_.scrollHeight; });
  }
  function majCompteur() {
    const n = liste.children.length;
    compteur.textContent = n === 0 ? '' : String(n);
    compteur.classList.toggle('erreur', erreurs > 0);
    compteur.title = erreurs > 0 ? A.erreurs(erreurs) : '';
    aucunMessage.hidden = n > 0;
  }
  function effacer() {
    liste.replaceChildren();
    erreurs = 0;
    majCompteur();
  }
  function basculerConsole(montrer = console_.hidden) {
    console_.hidden = !montrer;
    boutonConsole.setAttribute('aria-expanded', String(montrer));
  }
  boutonConsole.addEventListener('click', () => basculerConsole());
  boutonEffacer.addEventListener('click', effacer);
  boutonRecharger.addEventListener('click', () => reconstruire({ force: true }));

  // --- Historique des pages (boutons précédent / suivant) ----------------------------------------
  const MAX_HISTORIQUE = 50;
  function historique() {
    let h = historiqueParProjet.get(racine);
    if (!h) { h = { liste: [], i: -1 }; historiqueParProjet.set(racine, h); }
    return h;
  }
  /** La page affichée devient la position courante de l'historique (sans effet si elle l'est déjà : précédent, suivant, rechargement). */
  function noter(page) {
    const h = historique();
    if (h.liste[h.i] === page) return;
    h.liste.splice(h.i + 1);
    h.liste.push(page);
    if (h.liste.length > MAX_HISTORIQUE) h.liste.shift();
    h.i = h.liste.length - 1;
  }
  function majBarre() {
    const h = racine === null ? null : historique();
    boutonPrecedent.disabled = !h || h.i <= 0;
    boutonSuivant.disabled = !h || h.i >= h.liste.length - 1;
  }
  function allerHistorique(delta) {
    if (racine === null) return;
    const h = historique();
    const i = h.i + delta;
    if (i < 0 || i >= h.liste.length) return;
    h.i = i;
    pageParProjet.set(racine, h.liste[i]);
    reconstruire({ force: true });
  }
  boutonPrecedent.addEventListener('click', () => allerHistorique(-1));
  boutonSuivant.addEventListener('click', () => allerHistorique(1));

  // --- Adresse ---------------------------------------------------------------------------------
  let adresseAffichee = '';
  function majAdresse(page) {
    adresseAffichee = page ? relatif(page) : '';
    if (document.activeElement !== champ) champ.value = adresseAffichee; // pas pendant que l'on tape
  }
  /** Ouvre un chemin du disque comme page : message dans la console si ce n'est pas une page HTML du projet. */
  function ouvrirChemin(chemin, brut) {
    if (chemin === null) { ajouterMessage('warn', A.lienIntrouvable(brut.slice(0, 200))); return false; }
    if (!estPageHtml(chemin)) { ajouterMessage('info', A.lienAutre(relatif(chemin))); return false; }
    pageParProjet.set(racine, chemin);
    reconstruire({ force: true });
    return true;
  }
  champ.addEventListener('change', () => {
    if (racine === null) return;
    const texte = champ.value.trim();
    let chemin = null;
    try { chemin = texte === '' ? null : resoudre(racine, `${racine}/_`, texte); if (chemin !== null && disque.type(chemin) !== 'fichier') chemin = null; } catch { chemin = null; }
    if (!ouvrirChemin(chemin, texte)) { champ.value = adresseAffichee; basculerConsole(true); }
  });
  champ.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && racine !== null && champ.value === adresseAffichee) reconstruire({ force: true }); // même adresse : recharger
    else if (e.key === 'Escape') champ.value = adresseAffichee;
  });

  // --- Taille d'écran émulée ---------------------------------------------------------------------
  /** Place le cadre à la taille de l'appareil choisi, réduit pour entrer dans le panneau (sans appareil : tout le panneau). */
  function appliquerAppareil() {
    const p = appareil === null ? null : orienter(APPAREILS[appareil], pivote);
    corps.classList.toggle('avec-appareil', p !== null);
    if (p === null) { ecran.style.cssText = ''; cadre.style.cssText = ''; return; }
    const k = echelle(p.largeur, p.hauteur, corps.clientWidth - 24, corps.clientHeight - 24);
    ecran.style.width = `${Math.round(p.largeur * k)}px`;
    ecran.style.height = `${Math.round(p.hauteur * k)}px`;
    cadre.style.width = `${p.largeur}px`;
    cadre.style.height = `${p.hauteur}px`;
    cadre.style.transform = `scale(${k})`;
    cadre.style.transformOrigin = '0 0';
  }
  function choisirAppareil(index) {
    appareil = index;
    if (index === null) pivote = false;
    appliquerAppareil();
  }
  boutonReglages.addEventListener('click', () => {
    ouvrirMenu(boutonReglages, [
      { texte: A.tailleAdaptee, coche: appareil === null, action: () => choisirAppareil(null) },
      ...APPAREILS.map((a, i) => ({ texte: `${A.appareils[a.id]} (${a.largeur}×${a.hauteur})`, coche: appareil === i, action: () => choisirAppareil(i) })),
      ...(appareil === null ? [] : [{ texte: A.pivoter, action: () => { pivote = !pivote; appliquerAppareil(); } }]),
      { texte: A.rechargerAEnregistrement, coche: rechargerAuto, casea: true, action: () => { rechargerAuto = !rechargerAuto; if (rechargerAuto && racine !== null) reconstruire(); } },
    ]);
  });

  // --- Construction -----------------------------------------------------------------------------
  const visible = () => racineEl.clientWidth > 0 && racineEl.clientHeight > 0;

  function montrerVide(texte) {
    effacer();
    cadre.hidden = true;
    cadreCharge = false; derniereCle = '';
    cadre.removeAttribute('srcdoc');
    vide.textContent = texte;
    vide.hidden = false;
    listePages.replaceChildren();
    champ.disabled = true;
    boutonRecharger.disabled = true;
    boutonExterne.disabled = true;
    const e = extOuverte();
    if (e) { e.charge = false; e.cadre.srcdoc = `<!doctype html><meta charset="utf-8"><p style="font:14px sans-serif;color:#555;padding:20px">${echapperHtml(texte)}</p>`; }
    majAdresse(null);
    majBarre();
  }

  /** @param {{ force?: boolean }} [options]  `force` : toujours recharger la page (bouton « recharger », autre page…) */
  function reconstruire({ force = false } = {}) {
    clearTimeout(minuterie);
    sale = false;
    if (racine === null || disque.type(racine) !== 'dossier') { montrerVide(A.aucunProjet); return; }
    const pages = pagesDuProjet(disque, racine);
    if (pages.length === 0) { montrerVide(A.aucunePage); return; }
    let page = pageParProjet.get(racine);
    if (!page || !pages.includes(page)) page = pages[0];
    pageParProjet.set(racine, page);
    noter(page);
    listePages.replaceChildren(...pages.map((p) => { const o = el('option'); o.value = relatif(p); return o; }));
    champ.disabled = false;
    boutonRecharger.disabled = false;
    boutonExterne.disabled = false;
    majAdresse(page);
    majBarre();
    // Une page arrêtée pour avoir inondé l'IDE a perdu son cadre : on en remet un neuf.
    if (!cadre.isConnected) ecran.append(cadre);
    const eRebranche = extOuverte();
    if (eRebranche && !eRebranche.cadre.isConnected) eRebranche.fenetre.document.body.append(eRebranche.cadre);
    try {
      const r = construirePage({ disque, racine, page, cache: cacheDonnees });
      const cle = `${racine}|${page}`;
      if (cle !== derniereCle) defilement = null; // une autre page : on repart du haut
      const { squelette, css } = extraireCss(r.html);
      const manquants = `${r.manquants.map((m) => `${m.chemin}<${m.depuis}`).sort().join('|')}#${r.trop}`;
      // Seul le CSS a changé : les styles sont mis à jour dans la page, sans la recharger (ni la faire clignoter, ni perdre son état).
      if (!force && cadreCharge && !cadre.hidden && cle === derniereCle && squelette === dernierSquelette && manquants === dernierManquants && css.length > 0) {
        cadre.contentWindow?.postMessage({ baydeck: 'css', css }, '*');
        const e = extOuverte();
        if (e) { if (e.charge) e.cadre.contentWindow?.postMessage({ baydeck: 'css', css }, '*'); else { e.cadre.srcdoc = avecDefilement(r.html, null); } }
        return;
      }
      effacer();
      for (const m of r.manquants) ajouterMessage('warn', A.manquant(relatif(m.chemin), relatif(m.depuis)));
      if (r.trop) ajouterMessage('warn', A.tropGros);
      cadre.title = A.cadre(relatif(page));
      cadreCharge = false;
      dernierSquelette = squelette; dernierManquants = manquants; derniereCle = cle;
      cadre.srcdoc = avecDefilement(r.html, defilement);
      const e = extOuverte();
      if (e) { e.charge = false; e.cadre.srcdoc = avecDefilement(r.html, null); e.fenetre.document.title = A.titreOnglet(relatif(page)); }
      cadre.hidden = false;
      vide.hidden = true;
    } catch (e) {
      montrerVide(A.erreurConstruction(String(e?.message ?? e)));
    }
  }

  /** Un fichier du disque a changé : on reconstruit sous peu (si la fenêtre est visible ; sinon quand elle le sera). */
  function planifier() {
    if (racine === null || !rechargerAuto) return;
    sale = true;
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { if (visible()) reconstruire(); }, DELAI_RECONSTRUCTION);
  }
  const retirerEcoute = disque.surChangement(planifier);
  const observateur = new ResizeObserver(() => { if (sale && visible()) reconstruire(); if (appareil !== null) appliquerAppareil(); });
  observateur.observe(racineEl);
  observateur.observe(corps); // la console réduit le corps

  // --- Messages du cadre ------------------------------------------------------------------------
  // Une page du projet peut envoyer des messages en boucle : au-delà d'un débit raisonnable, ils sont ignorés (et comptés).
  const limiteur = creerLimiteDeDebit();
  let bilanPlanifie = false;
  function signalerIgnores() {
    if (bilanPlanifie) return;
    bilanPlanifie = true;
    setTimeout(() => {
      bilanPlanifie = false;
      const n = limiteur.ignores();
      if (n === 0) return;
      limiteur.remettreAZero();
      ajouterMessage('warn', A.messagesIgnores(n));
    }, 1000);
  }
  function arreterPage(cadreFautif) {
    cadreFautif.remove(); // détruit la page et ses scripts ; l'actualisation ou « Recharger » remettra un cadre neuf
    if (cadreFautif === cadre) { cadreCharge = false; derniereCle = ''; }
    limiteur.remettreAZero();
    ajouterMessage('error', A.pageArretee);
    basculerConsole(true);
  }
  function surMessage(e) {
    const interne = cadre.contentWindow !== null && e.source === cadre.contentWindow;
    const externe = !interne && extOuverte() !== null && e.source === ext.cadre.contentWindow;
    if (!interne && !externe) return; // seulement les cadres de cet aperçu
    const m = e.data;
    if (typeof m !== 'object' || m === null || m.baydeck !== 'apercu' || typeof m.type !== 'string') return;
    if (!limiteur.admettre()) {
      signalerIgnores();
      // Une page qui continue d'inonder l'IDE est arrêtée : son cadre est retiré (ce qui coupe le flot à la source).
      if (limiteur.ignores() >= SEUIL_ARRET) arreterPage(interne ? cadre : ext.cadre);
      return;
    }
    // Le cadre de l'autre onglet n'est qu'un miroir : seuls son chargement, ses liens et ses feuilles de style comptent
    // (sa console, ses erreurs et son défilement doublonneraient ceux du panneau).
    if (externe) { if (m.type === 'charge') ext.charge = true; if (m.type !== 'naviguer' && m.type !== 'recharger') return; }
    if (m.type === 'console' && typeof m.texte === 'string') {
      ajouterMessage(['log', 'info', 'warn', 'error', 'debug'].includes(m.niveau) ? m.niveau : 'log', m.texte.slice(0, 4000));
    } else if (m.type === 'erreur' && typeof m.message === 'string') {
      ajouterMessage('error', A.erreur(m.message.slice(0, 1000)));
      basculerConsole(true);
    } else if (m.type === 'charge') {
      cadreCharge = true;
    } else if (m.type === 'defilement' && Number.isFinite(m.x) && Number.isFinite(m.y)) {
      defilement = { x: m.x, y: m.y };
    } else if (m.type === 'recharger') {
      reconstruire({ force: true }); // la page n'a plus les mêmes feuilles de style qu'à sa construction
    } else if (m.type === 'naviguer' && typeof m.href === 'string') {
      const courante = pageParProjet.get(racine);
      let chemin = null;
      try { chemin = courante ? resoudre(racine, courante, m.href) : null; if (chemin !== null && disque.type(chemin) !== 'fichier') chemin = null; } catch { chemin = null; } // chemin invalide (nul, trop profond…)
      ouvrirChemin(chemin, m.href);
    }
  }
  window.addEventListener('message', surMessage);

  // --- Aperçu dans un autre onglet ----------------------------------------------------------------
  // L'onglet ne contient qu'une coquille vide de l'IDE avec le MÊME cadre isolé que le panneau : la page du projet n'est jamais
  // ouverte elle-même dans un onglet (elle hériterait des droits de l'IDE : disque, réglages). L'onglet suit les rechargements
  // tant que l'onglet de l'IDE reste ouvert ; sinon il garde la dernière page affichée, figée.
  function extOuverte() {
    if (ext !== null && ext.fenetre.closed) ext = null;
    return ext;
  }
  function ouvrirDansUnOnglet() {
    if (racine === null || pageParProjet.get(racine) === undefined) return;
    const deja = extOuverte();
    if (deja) { deja.fenetre.focus(); reconstruire({ force: true }); return; }
    const f = window.open('', '_blank');
    if (!f) { ajouterMessage('warn', A.ongletBloque); basculerConsole(true); return; }
    f.document.open();
    f.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<title></title><style>html, body { margin: 0; height: 100%; background: #fff; } iframe { display: block; width: 100%; height: 100%; border: 0; background: #fff; }</style></head><body></body></html>');
    f.document.close();
    const c = f.document.createElement('iframe');
    c.setAttribute('sandbox', SANDBOX);
    c.setAttribute('referrerpolicy', 'no-referrer');
    f.document.body.append(c);
    f.addEventListener('message', surMessage);
    ext = { fenetre: f, cadre: c, charge: false };
    reconstruire({ force: true });
  }
  boutonExterne.addEventListener('click', ouvrirDansUnOnglet);

  montrerVide(A.aucunProjet);
  majCompteur();

  return {
    element: conteneur,
    /** Le projet ouvert (ou null). */
    definirRacine(nouvelle) {
      racine = nouvelle;
      derniereCle = ''; defilement = null; cadreCharge = false;
      dernierSuiviParProjet.delete(nouvelle);
      if (visible() || nouvelle === null) reconstruire(); else sale = true;
    },
    /** Remplace le dossier racine quand le projet est renommé. */
    renommer(ancien, nouveau) {
      if (pageParProjet.has(ancien)) {
        const page = pageParProjet.get(ancien);
        pageParProjet.delete(ancien);
        pageParProjet.set(nouveau, nouveau + page.slice(ancien.length));
      }
      const h = historiqueParProjet.get(ancien);
      if (h) { historiqueParProjet.delete(ancien); historiqueParProjet.set(nouveau, { ...h, liste: h.liste.map((c) => nouveau + c.slice(ancien.length)) }); }
      dernierSuiviParProjet.delete(ancien);
      if (racine === ancien) racine = nouveau;
    },
    /**
     * Le fichier actif de l'éditeur a changé : si c'est une page HTML du projet, l'aperçu l'affiche (comme dans l'appli native).
     * Une fois par fichier : choisir ensuite une autre page (adresse, lien, précédent) n'est pas défait tant que le fichier actif ne change pas.
     */
    suivre(chemin) {
      if (racine === null || typeof chemin !== 'string' || !chemin.startsWith(`${racine}/`) || !estPageHtml(chemin)) return;
      if (dernierSuiviParProjet.get(racine) === chemin) return;
      dernierSuiviParProjet.set(racine, chemin);
      if (disque.type(chemin) !== 'fichier' || pageParProjet.get(racine) === chemin) return;
      pageParProjet.set(racine, chemin);
      if (visible()) reconstruire({ force: true }); else sale = true;
    },
    /** Recharge la page de l'aperçu (même si rien n'a changé). */
    reconstruire: () => reconstruire({ force: true }),
    /** L'onglet de l'aperçu (la fenêtre et son cadre), ou null : pour les tests. */
    externe: () => (extOuverte() ? { fenetre: ext.fenetre, cadre: ext.cadre, charge: ext.charge } : null),
    /** Pour les tests. */
    etat: () => ({ racine, page: racine ? pageParProjet.get(racine) ?? null : null, messages: liste.querySelectorAll('.apercu-message').length, erreurs, appareil, pivote, rechargerAuto, externe: extOuverte() !== null, historique: racine ? { ...historique(), liste: [...historique().liste] } : null }),
    detruire() {
      clearTimeout(minuterie);
      retirerEcoute();
      observateur.disconnect();
      window.removeEventListener('message', surMessage);
      if (extOuverte()) ext.fenetre.removeEventListener('message', surMessage);
      conteneur.remove();
    },
  };
}
