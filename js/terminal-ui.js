// La fenêtre « Terminal » : un terminal SIMULÉ (aucun programme n'est lancé) qui agit sur les fichiers du projet ouvert.
// Chaque projet a ses terminaux (en onglets), qui démarrent dans le dossier du projet. Voir shell.js pour les commandes.

import { ICONES } from './icones.js';
import { T, texteErreur } from './textes.js';
import { creerShell } from './shell.js';

const X = T.terminal;
const MAX_SEGMENTS = 3000;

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
  barre.append(onglets, boutonNouveau);
  const corps = el('div', 'terminal-corps');
  const vide = el('p', 'terminal-vide', X.aucunProjet);
  conteneur.append(barre, corps, vide);

  const projets = new Map(); // racine → { sessions: [], actif: session|null, compteur }
  let racine = null;
  let tabLibre = false;

  const courant = () => (racine ? projets.get(racine) ?? null : null);

  // --- Sessions -------------------------------------------------------------------------------
  function ecrire(s, texte, classe = '') {
    if (texte === '') return;
    const span = el('span', `terminal-texte ${classe}`.trim(), texte);
    s.sortie.append(span);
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
    element.append(sortie, saisie);
    const shell = creerShell({
      disque, textes: X, racine: dossier, texteErreurDisque: texteErreur, ouvrir, machine: 'devstation', git,
    });
    const s = { nom, element, sortie, invite, champ, shell, pos: -1, brouillon: '', occupe: false, bouton: null, dossier };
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

  async function lancer(s) {
    const ligne = s.champ.value;
    s.champ.value = '';
    s.pos = -1;
    s.brouillon = '';
    ligneDeCommande(s, ligne);
    s.occupe = true;
    s.champ.readOnly = true;
    let resultat;
    try { resultat = await s.shell.executer(ligne); } catch (e) { resultat = { segments: [{ flux: 'erreur', texte: `${String(e?.message ?? e)}\n` }], effacer: false, quitter: false }; }
    if (resultat.effacer) s.sortie.replaceChildren();
    for (const seg of resultat.segments) ecrire(s, seg.texte, seg.flux === 'erreur' ? 'terminal-erreur' : '');
    s.occupe = false;
    s.champ.readOnly = false;
    majInvite(s);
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
    if (e.isComposing || s.occupe) { if (s.occupe && e.key !== 'Tab') e.preventDefault(); return; }
    const mod = e.ctrlKey || e.metaKey;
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
      } else if (k === 'l') { e.preventDefault(); s.sortie.replaceChildren(); } else if (k === 'u') { e.preventDefault(); s.champ.value = ''; }
    }
  }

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
    if (s) { s.sortie.scrollTop = s.sortie.scrollHeight; if (focus) s.champ.focus(); }
  }

  function fermer(s) {
    const p = projets.get(s.dossier);
    if (!p) return;
    const i = p.sessions.indexOf(s);
    if (i < 0) return;
    p.sessions.splice(i, 1);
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
      for (const s of p.sessions) s.element.remove();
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
