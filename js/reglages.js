// La fenêtre des réglages : Disposition, Thèmes, Aide (comme la version lite). Un <dialog> natif :
// le navigateur gère Échap, le blocage de l'arrière-plan et le retour du focus.

import { DISPOSITIONS, FENETRES, etatDeDisposition } from './layouts.js';
import { THEMES, css } from './themes.js';
import { ICONES } from './icones.js';
import { T } from './textes.js';

const SECTIONS = ['disposition', 'themes', 'editeur', 'aide'];

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** Miniature d'une disposition : un rectangle par fenêtre visible. */
function miniature(disposition) {
  const m = el('div', 'miniature');
  m.setAttribute('aria-hidden', 'true');
  const etat = etatDeDisposition(disposition.id);
  for (const nom of FENETRES) {
    if (!etat[nom].visible) continue;
    const [x, y, w, h] = etat[nom].rect;
    const bloc = el('div', `mini mini-${nom}`, T.fenetres[nom]);
    Object.assign(bloc.style, {
      left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`,
    });
    m.append(bloc);
  }
  return m;
}

/**
 * @param {object} api { lireReglages(), choisirDisposition(id), choisirTheme(id), definirBordures(b),
 *   projetCourant() : nom du projet ouvert ou null, diagnosticsDuProjet() : les réglages d'indicateurs qui s'appliquent
 *   (et `personnalise` : le projet a les siens), choisirEnregistrement(mode), definirSuggestions(oui), definirIndicateur(cle, valeur),
 *   personnaliserProjet(oui) }
 */
export function creerReglages(api) {
  const dialogue = el('dialog', 'reglages');
  dialogue.setAttribute('aria-labelledby', 'reglages-titre');
  dialogue.innerHTML =
    `<div class="reglages-entete"><h2 id="reglages-titre">${T.reglages}</h2>` +
    `<button type="button" class="bouton-icone reglages-fermer" aria-label="${T.fermerReglages}">${ICONES.fermer}</button></div>` +
    `<div class="reglages-corps"><nav class="reglages-menu" aria-label="${T.reglages}"></nav>` +
    `<div class="reglages-page" tabindex="-1"></div></div>`;
  const menu = dialogue.querySelector('.reglages-menu');
  const page = dialogue.querySelector('.reglages-page');
  let section = 'disposition';

  for (const id of SECTIONS) {
    const b = el('button', 'reglages-onglet', T.sections[id]);
    b.type = 'button';
    b.dataset.section = id;
    b.addEventListener('click', () => { section = id; dessiner(); });
    menu.append(b);
  }

  function pageDisposition(reglages) {
    const frag = document.createDocumentFragment();
    frag.append(el('h3', '', T.disposition.titre), el('p', 'intro', T.disposition.intro));
    const interrupteur = el('label', 'interrupteur');
    const boite = el('input');
    boite.type = 'checkbox';
    boite.setAttribute('role', 'switch');
    boite.checked = reglages.bordures;
    boite.addEventListener('change', () => api.definirBordures(boite.checked));
    const texte = el('span', 'interrupteur-texte');
    texte.append(el('strong', '', T.disposition.bordures), el('small', '', T.disposition.borduresAide));
    interrupteur.append(boite, texte);
    frag.append(interrupteur, el('h4', 'etiquette', T.disposition.pretes));
    const grille = el('div', 'grille');
    for (const d of DISPOSITIONS) {
      const carte = el('button', 'carte');
      carte.type = 'button';
      carte.dataset.disposition = d.id;
      const actuelle = reglages.disposition === d.id;
      carte.classList.toggle('actuelle', actuelle);
      carte.setAttribute('aria-pressed', String(actuelle));
      const pied = el('span', 'carte-pied');
      const texte = T.disposition.liste[d.id];
      pied.append(el('strong', '', texte.nom), el('small', '', texte.description),
        el('small', 'carte-etat', actuelle ? T.disposition.actuelle : T.disposition.pretesALemploi));
      carte.append(miniature(d), pied);
      carte.addEventListener('click', () => { api.choisirDisposition(d.id); dessiner(); });
      grille.append(carte);
    }
    frag.append(grille);
    return frag;
  }

  function pageThemes(reglages) {
    const frag = document.createDocumentFragment();
    frag.append(el('h3', '', T.themes.titre), el('p', 'intro', T.themes.intro));
    const grille = el('div', 'grille');
    for (const t of THEMES) {
      const carte = el('button', 'carte carte-theme');
      carte.type = 'button';
      carte.dataset.theme = t.id;
      const actuel = reglages.theme === t.id;
      carte.classList.toggle('actuelle', actuel);
      carte.setAttribute('aria-pressed', String(actuel));
      const apercu = el('span', 'theme-apercu');
      apercu.style.background = css(t.couleurs.fond);
      apercu.setAttribute('aria-hidden', 'true');
      for (const cle of ['panneau', 'surface', 'accent', 'bleu', 'jaune', 'danger']) {
        const pastille = el('span', 'pastille');
        pastille.style.background = css(t.couleurs[cle]);
        pastille.style.borderColor = css(t.couleurs.bordure);
        apercu.append(pastille);
      }
      const pied = el('span', 'carte-pied');
      pied.append(el('strong', '', T.themes.liste[t.id].nom), el('small', '', T.themes.liste[t.id].description));
      if (actuel) pied.append(el('small', 'carte-etat', T.themes.actuel));
      carte.append(apercu, pied);
      carte.addEventListener('click', () => { api.choisirTheme(t.id); dessiner(); });
      grille.append(carte);
    }
    frag.append(grille);
    return frag;
  }

  /** Un interrupteur : titre, aide, case à cocher. */
  function interrupteur(titre, aide, coche, auChangement, id) {
    const label = el('label', 'interrupteur');
    const boite = el('input');
    boite.type = 'checkbox';
    boite.setAttribute('role', 'switch');
    boite.checked = coche;
    if (id) boite.dataset.reglage = id;
    boite.addEventListener('change', () => auChangement(boite.checked));
    const texte = el('span', 'interrupteur-texte');
    texte.append(el('strong', '', titre), el('small', '', aide));
    label.append(boite, texte);
    return label;
  }

  function pageEditeur(reglages) {
    const R = T.reglagesEditeur;
    const frag = document.createDocumentFragment();
    frag.append(el('h3', '', R.titre), el('p', 'intro', R.intro), el('h4', 'etiquette', R.enregistrement));
    const groupe = el('div', 'choix-groupe');
    groupe.setAttribute('role', 'radiogroup');
    groupe.setAttribute('aria-label', R.enregistrement);
    for (const [mode, titre, aide] of [['manuel', R.manuel, R.manuelAide], ['auto', R.auto, R.autoAide], ['focus', R.focus, R.focusAide]]) {
      const label = el('label', 'interrupteur');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'enregistrement';
      radio.value = mode;
      radio.checked = reglages.editeur.enregistrement === mode;
      radio.addEventListener('change', () => { if (radio.checked) api.choisirEnregistrement(mode); });
      const texte = el('span', 'interrupteur-texte');
      texte.append(el('strong', '', titre), el('small', '', aide));
      label.append(radio, texte);
      groupe.append(label);
    }
    frag.append(groupe, el('p', 'note', R.enregistrementPortee));
    frag.append(el('h4', 'etiquette', R.saisie));
    frag.append(interrupteur(R.suggestions, R.suggestionsAide, reglages.editeur.suggestions, (v) => api.definirSuggestions(v), 'suggestions'));
    frag.append(el('h4', 'etiquette', R.problemes));
    const projet = api.projetCourant();
    const etat = api.diagnosticsDuProjet();
    if (projet !== null) {
      frag.append(interrupteur(R.personnaliser(projet), R.personnaliserAide, etat.personnalise, (oui) => { api.personnaliserProjet(oui); dessiner(); }, 'personnaliser'));
    } else {
      frag.append(el('p', 'note', R.porteeApplication));
    }
    for (const cle of ['soulignement', 'marge', 'liste', 'avertissements']) {
      frag.append(interrupteur(R[cle], R[`${cle}Aide`], etat.valeurs[cle], (v) => api.definirIndicateur(cle, v), cle));
    }
    return frag;
  }

  function pageAide() {
    const frag = document.createDocumentFragment();
    frag.append(el('h3', '', T.aide.titre));
    for (const p of T.aide.paragraphes) frag.append(el('p', '', p));
    return frag;
  }

  function dessiner() {
    for (const b of menu.children) {
      const actif = b.dataset.section === section;
      b.classList.toggle('actif', actif);
      b.setAttribute('aria-current', actif ? 'page' : 'false');
    }
    const reglages = api.lireReglages();
    page.replaceChildren(
      section === 'disposition' ? pageDisposition(reglages)
        : section === 'themes' ? pageThemes(reglages) : section === 'editeur' ? pageEditeur(reglages) : pageAide(),
    );
  }

  dialogue.querySelector('.reglages-fermer').addEventListener('click', () => dialogue.close());
  // Un clic sur l'arrière-plan (hors du cadre) ferme.
  dialogue.addEventListener('click', (e) => { if (e.target === dialogue) dialogue.close(); });
  document.body.append(dialogue);

  return {
    ouvrir(nouvelleSection) {
      if (nouvelleSection) section = nouvelleSection;
      dessiner();
      if (!dialogue.open) dialogue.showModal();
    },
    element: dialogue,
  };
}
