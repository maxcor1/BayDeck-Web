// La fenêtre « Aperçu » : montre la page HTML d'un projet dans un cadre ISOLÉ (sandbox sans « allow-same-origin » : le code
// du projet ne peut ni lire le disque de l'IDE ni ses réglages), la met à jour quand un fichier du projet est
// enregistré, relaie sa console et ses erreurs, et suit ses liens vers d'autres pages du projet.

import { ICONES } from './icones.js';
import { T } from './textes.js';
import { construirePage, pagesDuProjet, resoudre, estPageHtml } from './apercu.js';

const A = T.apercu;
const MAX_MESSAGES = 500;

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
  const selecteur = el('select', 'apercu-page');
  selecteur.setAttribute('aria-label', A.page);
  const boutonRecharger = el('button', 'bouton-icone apercu-recharger');
  boutonRecharger.type = 'button';
  boutonRecharger.innerHTML = ICONES.recharger;
  boutonRecharger.title = A.recharger;
  boutonRecharger.setAttribute('aria-label', A.recharger);
  const boutonConsole = el('button', 'apercu-bascule-console');
  boutonConsole.type = 'button';
  boutonConsole.setAttribute('aria-expanded', 'false');
  const compteur = el('span', 'apercu-compteur');
  boutonConsole.append(el('span', 'apercu-console-icone'), document.createTextNode(A.console), compteur);
  boutonConsole.firstChild.innerHTML = ICONES.terminal;
  barre.append(selecteur, boutonRecharger, boutonConsole);

  // --- Cadre, message vide, console -------------------------------------------------------------
  const corps = el('div', 'apercu-corps');
  const cadre = el('iframe', 'apercu-cadre');
  cadre.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
  cadre.setAttribute('referrerpolicy', 'no-referrer');
  cadre.hidden = true;
  const vide = el('p', 'apercu-vide');
  corps.append(cadre, vide);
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
  let sale = false;
  let minuterie = null;
  let erreurs = 0;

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
    console_.scrollTop = console_.scrollHeight;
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
  boutonRecharger.addEventListener('click', () => reconstruire());
  selecteur.addEventListener('change', () => { if (racine) { pageParProjet.set(racine, selecteur.value); reconstruire(); } });

  // --- Construction -----------------------------------------------------------------------------
  const visible = () => racineEl.clientWidth > 0 && racineEl.clientHeight > 0;

  function montrerVide(texte) {
    effacer();
    cadre.hidden = true;
    cadre.removeAttribute('srcdoc');
    vide.textContent = texte;
    vide.hidden = false;
    selecteur.replaceChildren();
    selecteur.disabled = true;
    boutonRecharger.disabled = true;
  }

  function reconstruire() {
    clearTimeout(minuterie);
    sale = false;
    if (racine === null || disque.type(racine) !== 'dossier') { montrerVide(A.aucunProjet); return; }
    const pages = pagesDuProjet(disque, racine);
    if (pages.length === 0) { montrerVide(A.aucunePage); return; }
    let page = pageParProjet.get(racine);
    if (!page || !pages.includes(page)) page = pages[0];
    pageParProjet.set(racine, page);
    selecteur.replaceChildren(...pages.map((p) => { const o = el('option', '', relatif(p)); o.value = p; return o; }));
    selecteur.value = page;
    selecteur.disabled = false;
    boutonRecharger.disabled = false;
    effacer();
    try {
      const r = construirePage({ disque, racine, page });
      for (const m of r.manquants) ajouterMessage('warn', A.manquant(relatif(m.chemin), relatif(m.depuis)));
      if (r.trop) ajouterMessage('warn', A.tropGros);
      cadre.title = A.cadre(relatif(page));
      cadre.srcdoc = r.html;
      cadre.hidden = false;
      vide.hidden = true;
    } catch (e) {
      montrerVide(A.erreurConstruction(String(e?.message ?? e)));
    }
  }

  /** Un fichier du disque a changé : on reconstruit sous peu (si la fenêtre est visible ; sinon quand elle le sera). */
  function planifier() {
    if (racine === null) return;
    sale = true;
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { if (visible()) reconstruire(); }, 250);
  }
  const retirerEcoute = disque.surChangement(planifier);
  const observateur = new ResizeObserver(() => { if (sale && visible()) reconstruire(); });
  observateur.observe(racineEl);

  // --- Messages du cadre ------------------------------------------------------------------------
  function surMessage(e) {
    if (e.source !== cadre.contentWindow || cadre.contentWindow === null) return; // seulement le cadre de cet aperçu
    const m = e.data;
    if (typeof m !== 'object' || m === null || m.devstation !== 'apercu' || typeof m.type !== 'string') return;
    if (m.type === 'console' && typeof m.texte === 'string') {
      ajouterMessage(['log', 'info', 'warn', 'error', 'debug'].includes(m.niveau) ? m.niveau : 'log', m.texte.slice(0, 4000));
    } else if (m.type === 'erreur' && typeof m.message === 'string') {
      ajouterMessage('error', A.erreur(m.message.slice(0, 1000)));
      basculerConsole(true);
    } else if (m.type === 'naviguer' && typeof m.href === 'string') {
      const courante = pageParProjet.get(racine);
      let chemin = null;
      try { chemin = courante ? resoudre(racine, courante, m.href) : null; if (chemin !== null && disque.type(chemin) !== 'fichier') chemin = null; } catch { chemin = null; } // chemin invalide (nul, trop profond…)
      if (chemin === null) ajouterMessage('warn', A.lienIntrouvable(m.href.slice(0, 200)));
      else if (!estPageHtml(chemin)) ajouterMessage('info', A.lienAutre(relatif(chemin)));
      else { pageParProjet.set(racine, chemin); reconstruire(); }
    }
  }
  window.addEventListener('message', surMessage);

  montrerVide(A.aucunProjet);
  majCompteur();

  return {
    element: conteneur,
    /** Le projet ouvert (ou null). */
    definirRacine(nouvelle) {
      racine = nouvelle;
      if (visible() || nouvelle === null) reconstruire(); else sale = true;
    },
    /** Remplace le dossier racine quand le projet est renommé. */
    renommer(ancien, nouveau) {
      if (pageParProjet.has(ancien)) {
        const page = pageParProjet.get(ancien);
        pageParProjet.delete(ancien);
        pageParProjet.set(nouveau, nouveau + page.slice(ancien.length));
      }
      if (racine === ancien) racine = nouveau;
    },
    reconstruire,
    /** Pour les tests. */
    etat: () => ({ racine, page: racine ? pageParProjet.get(racine) ?? null : null, messages: liste.querySelectorAll('.apercu-message').length, erreurs }),
    detruire() {
      clearTimeout(minuterie);
      retirerEcoute();
      observateur.disconnect();
      window.removeEventListener('message', surMessage);
      conteneur.remove();
    },
  };
}
