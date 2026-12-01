// La fenêtre « Git » : un panneau simple pour le dépôt du projet ouvert. On y voit la branche, les fichiers changés
// (cases à cocher pour choisir ce qui entre dans le prochain commit), on écrit un message et on valide,
// puis l'historique des derniers commits. Rien n'est envoyé nulle part : pas de push ici (le réseau reste réservé au terminal).

import { T } from './textes.js';

const G = T.git;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

const FORMAT_DATE = new Intl.DateTimeFormat(T.langue.code, { dateStyle: 'short', timeStyle: 'short' });

/**
 * @param racine  la zone de contenu de la fenêtre
 * @param api { git (les opérations Git), dir() : '/projet' ou null, messageErreur(e) }
 */
export function creerPanneauGit(racine, api) {
  racine.replaceChildren();
  racine.classList.add('sans-marge');
  const panneau = el('div', 'git');
  racine.append(panneau);

  const entete = el('div', 'git-entete');
  const branche = el('strong', 'git-branche');
  const actualiser = el('button', 'bouton secondaire git-actualiser', G.actualiser);
  actualiser.type = 'button';
  entete.append(branche, actualiser);

  const vide = el('p', 'git-vide');
  const initialiser = el('button', 'bouton principal git-initialiser', G.initialiser);
  initialiser.type = 'button';

  const sectionChangements = el('section', 'git-section');
  const titreChangements = el('h3', 'git-titre');
  const outils = el('div', 'git-outils');
  const toutAjouter = el('button', 'bouton secondaire', G.toutAjouter);
  const toutRetirer = el('button', 'bouton secondaire', G.toutRetirer);
  toutAjouter.type = 'button'; toutRetirer.type = 'button';
  outils.append(toutAjouter, toutRetirer);
  const listeChangements = el('ul', 'git-fichiers');
  sectionChangements.append(titreChangements, outils, listeChangements);

  const formulaire = el('form', 'git-commit');
  const etiquette = el('label', 'git-etiquette', G.messageEtiquette);
  const saisie = el('textarea', 'git-message-saisie');
  saisie.rows = 3;
  saisie.placeholder = G.messageIndication;
  saisie.id = 'git-message-saisie';
  etiquette.htmlFor = saisie.id;
  const valider = el('button', 'bouton principal git-valider', G.valider);
  valider.type = 'submit';
  formulaire.append(etiquette, saisie, valider);

  const retour = el('p', 'git-retour');
  retour.setAttribute('role', 'status');

  const sectionHistorique = el('section', 'git-section');
  const titreHistorique = el('h3', 'git-titre', G.historique);
  const listeHistorique = el('ol', 'git-historique');
  sectionHistorique.append(titreHistorique, listeHistorique);

  panneau.append(entete, vide, initialiser, sectionChangements, formulaire, retour, sectionHistorique);

  function dire(texte, erreur = false) {
    retour.textContent = texte;
    retour.classList.toggle('erreur', erreur);
  }

  function montrerDepot(oui) {
    entete.hidden = !oui;
    sectionChangements.hidden = !oui;
    formulaire.hidden = !oui;
    sectionHistorique.hidden = !oui;
  }

  function sansDepot(texte, avecBouton) {
    montrerDepot(false);
    vide.textContent = texte;
    vide.hidden = false;
    initialiser.hidden = !avecBouton;
  }

  function ligneFichier(f, dir) {
    const li = el('li', `git-fichier git-${f.genre}`);
    const label = el('label', 'git-fichier-label');
    const case_ = el('input');
    case_.type = 'checkbox';
    case_.checked = f.index !== ' ' && f.index !== '?';
    case_.setAttribute('aria-label', G.inclure(f.chemin));
    case_.addEventListener('change', async () => {
      case_.disabled = true;
      try {
        if (case_.checked) await api.git.ajouter(dir, [f.chemin]); else await api.git.desindexer(dir, [f.chemin]);
        dire('');
      } catch (e) { dire(api.messageErreur(e), true); }
      await rafraichir();
    });
    const lettre = el('span', 'git-lettre', f.genre === 'nonSuivi' ? '?' : f.genre === 'ajoute' ? 'A' : f.genre === 'supprime' ? 'D' : 'M');
    lettre.title = G.genres[f.genre];
    const nom = el('span', 'git-chemin', f.chemin);
    nom.title = f.chemin;
    label.append(case_, lettre, nom);
    li.append(label);
    return li;
  }

  let enCours = false;
  let encore = false;

  /** Relit l'état du dépôt du projet ouvert. Les appels qui se chevauchent sont regroupés. */
  async function rafraichir() {
    if (enCours) { encore = true; return; }
    enCours = true;
    try {
      do {
        encore = false;
        await dessiner();
      } while (encore);
    } finally { enCours = false; }
  }

  async function dessiner() {
    const dir = api.dir();
    if (dir === null) { sansDepot(G.aucunProjet, false); return; }
    if (api.git.racine(dir) !== dir) { sansDepot(G.pasDepot, true); return; }
    let etat;
    try { etat = await api.git.statut(dir); } catch (e) { sansDepot(api.messageErreur(e), false); return; }
    vide.hidden = true;
    initialiser.hidden = true;
    montrerDepot(true);
    branche.textContent = etat.branche ? G.branche(etat.branche) : G.sansBranche;
    titreChangements.textContent = G.changements(etat.fichiers.length);
    outils.hidden = etat.fichiers.length === 0;
    listeChangements.replaceChildren(...etat.fichiers.map((f) => ligneFichier(f, dir)));
    if (etat.fichiers.length === 0) listeChangements.append(el('li', 'git-rien', G.propre));
    valider.disabled = !etat.fichiers.some((f) => f.index !== ' ' && f.index !== '?');
    let commits = [];
    try { commits = await api.git.journal(dir, { n: 20 }); } catch { commits = []; }
    listeHistorique.replaceChildren(...(commits.length === 0 ? [el('li', 'git-rien', G.aucunCommit)] : commits.map((c) => {
      const li = el('li', 'git-commit-ligne');
      const t = el('span', 'git-commit-titre', c.titre);
      t.title = c.message;
      li.append(el('code', 'git-commit-id', c.court), t, el('span', 'git-commit-info', `${c.auteur} · ${FORMAT_DATE.format(c.date)}`));
      return li;
    })));
  }

  actualiser.addEventListener('click', () => { dire(''); rafraichir(); });
  initialiser.addEventListener('click', async () => {
    const dir = api.dir();
    if (dir === null) return;
    try { await api.git.init(dir); dire(G.initFait); } catch (e) { dire(api.messageErreur(e), true); }
    await rafraichir();
  });
  toutAjouter.addEventListener('click', async () => {
    const dir = api.dir();
    if (dir === null) return;
    try { await api.git.ajouter(dir, ['.']); dire(''); } catch (e) { dire(api.messageErreur(e), true); }
    await rafraichir();
  });
  toutRetirer.addEventListener('click', async () => {
    const dir = api.dir();
    if (dir === null) return;
    try { await api.git.desindexer(dir, []); dire(''); } catch (e) { dire(api.messageErreur(e), true); }
    await rafraichir();
  });
  formulaire.addEventListener('submit', async (e) => {
    e.preventDefault();
    const dir = api.dir();
    if (dir === null) return;
    valider.disabled = true;
    try {
      const r = await api.git.commit(dir, saisie.value);
      saisie.value = '';
      dire(G.commitFait(r.oid.slice(0, 7)));
    } catch (erreur) { dire(api.messageErreur(erreur), true); }
    await rafraichir();
  });

  sansDepot(G.aucunProjet, false);

  return { rafraichir };
}
