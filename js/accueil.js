// La page d'accueil : la liste des projets (comme celle de la version lite), avec recherche,
// création, import d'un dossier / d'un fichier / d'un .zip, et un menu par projet.
// Un projet est un dossier de premier niveau du disque virtuel (voir projets.js).

import { problemeDeNom, joindre } from './disque.js';
import { creerZip, lireZip } from './zip.js';
import { demanderNom, confirmer } from './dialogues.js';
import { ouvrirMenu } from './menu.js';
import { telecharger } from './explorateur.js';
import { ICONES } from './icones.js';
import { creerExemple, EXEMPLES } from './exemple.js';
import { T, texteErreur } from './textes.js';
import { stockage, surChangementStockage } from './stockage.js';
import { listerProjets, filtrerProjets, texteOuverture, teintes, initiale, nomLibre, entreesDepuisFichiers } from './projets.js';

const A = T.accueil;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

function bouton(classe, texte, icone) {
  const b = el('button', `bouton ${classe}`);
  b.type = 'button';
  if (icone) b.innerHTML = `<span class="bouton-icone-texte">${icone}</span>`;
  b.append(document.createTextNode(texte));
  return b;
}

/**
 * @param {HTMLElement} racine
 * @param {object} api { disque, meta(), ouvrirProjet(nom), apresRenommage(ancien, nouveau), apresSuppression(nom), maintenant() }
 */
export function creerAccueil(racine, api) {
  const { disque } = api;
  let recherche = '';
  let minuterie = null;

  racine.replaceChildren();
  const contenu = el('div', 'accueil-contenu');
  racine.append(contenu);

  const titre = el('h2', 'accueil-titre', A.titre);
  const sousTitre = el('p', 'accueil-soustitre');
  const avertissement = el('p', 'accueil-message erreur accueil-avertissement', T.explorateur.pasEnregistre);
  avertissement.setAttribute('role', 'alert');
  avertissement.hidden = true;
  const conseil = el('p', 'accueil-message accueil-conseil-sauvegarde', A.sauvegardeConseil);
  conseil.hidden = true;
  const actions = el('div', 'accueil-actions');
  const message = el('p', 'accueil-message');
  message.setAttribute('role', 'status');
  message.hidden = true;
  const ligne = el('div', 'accueil-ligne');
  const compte = el('span', 'accueil-compte');
  const champRecherche = el('input', 'accueil-recherche');
  champRecherche.type = 'search';
  champRecherche.placeholder = A.rechercher;
  champRecherche.setAttribute('aria-label', A.rechercher);
  champRecherche.autocomplete = 'off';
  ligne.append(compte, champRecherche);
  const grille = el('div', 'projets-grille');
  grille.setAttribute('role', 'list');
  const exemples = el('section', 'accueil-exemples');
  const rien = el('p', 'accueil-rien', A.aucunResultat);
  rien.hidden = true;
  const pied = el('p', 'accueil-raccourcis', A.raccourcis('Ctrl+,'));
  contenu.append(titre, sousTitre, avertissement, conseil, actions, message, ligne, grille, rien, exemples, pied);

  // --- Entrées de fichiers (cachées) ------------------------------------------------------------
  const champDossier = el('input');
  champDossier.type = 'file';
  champDossier.hidden = true;
  champDossier.setAttribute('webkitdirectory', '');
  champDossier.setAttribute('aria-label', A.ouvrirDossier);
  const champFichier = el('input');
  champFichier.type = 'file';
  champFichier.multiple = true;
  champFichier.hidden = true;
  champFichier.setAttribute('aria-label', A.ouvrirFichier);
  const champZip = el('input');
  champZip.type = 'file';
  champZip.accept = '.zip,application/zip';
  champZip.hidden = true;
  champZip.setAttribute('aria-label', A.importerZip);
  racine.append(champDossier, champFichier, champZip);

  // --- Boutons d'action -------------------------------------------------------------------------
  const nouveau = bouton('principal', A.nouveauProjet, ICONES.plus);
  nouveau.dataset.action = 'nouveau-projet';
  nouveau.addEventListener('click', () => nouveauProjet());
  const cloner = bouton('secondaire', A.cloner);
  cloner.dataset.action = 'cloner';
  cloner.title = A.clonerAide;
  cloner.addEventListener('click', () => clonerDepot());
  const ouvrirDossier = bouton('secondaire', A.ouvrirDossier);
  ouvrirDossier.dataset.action = 'ouvrir-dossier';
  ouvrirDossier.title = A.ouvrirDossierAide;
  ouvrirDossier.addEventListener('click', () => champDossier.click());
  const ouvrirFichier = bouton('secondaire', A.ouvrirFichier);
  ouvrirFichier.dataset.action = 'ouvrir-fichier';
  ouvrirFichier.title = A.ouvrirFichierAide;
  ouvrirFichier.addEventListener('click', () => champFichier.click());
  const boutonZip = bouton('secondaire', A.importerZip);
  boutonZip.dataset.action = 'importer-zip';
  boutonZip.addEventListener('click', () => champZip.click());
  actions.append(nouveau, cloner, ouvrirDossier, ouvrirFichier, boutonZip);

  // --- Messages ---------------------------------------------------------------------------------
  function dire(texte, erreur = false) {
    clearTimeout(minuterie);
    message.textContent = texte;
    message.classList.toggle('erreur', erreur);
    message.hidden = false;
    minuterie = setTimeout(() => { message.hidden = true; }, erreur ? 9000 : 6000);
  }
  const direErreur = (e) => dire(texteErreur(e), true);

  // --- Validation des noms de projet ------------------------------------------------------------
  const validerNomProjet = (ancien = null) => (nom) => {
    const probleme = problemeDeNom(nom);
    if (probleme) return T.problemesDeNom[probleme] ?? T.problemesDeNom.vide;
    if (nom !== ancien && disque.existe(joindre('/', nom))) return A.existeDeja(nom);
    return null;
  };

  // --- Actions ----------------------------------------------------------------------------------
  async function nouveauProjet() {
    const nom = await demanderNom({ titre: A.nouveauTitre, etiquette: A.nouveauEtiquette, bouton: A.creer, valider: validerNomProjet() });
    if (nom === null) return;
    try { await disque.creerDossier(joindre('/', nom)); } catch (e) { direErreur(e); return; }
    api.ouvrirProjet(nom);
  }

  /** Clone un dépôt Git dans un nouveau projet (passe par le relais réglé dans le terminal : `git config --global baydeck.relay`). */
  async function clonerDepot() {
    let nomProjet = '';
    const url = await demanderNom({
      titre: A.clonerTitre, etiquette: A.clonerEtiquette((api.exercices?.() ?? []).map((n) => `exercice://${n}`).join(', ')), bouton: A.clonerBouton,
      valider: (v) => {
        const u = v.trim();
        if (u === '') return A.clonerVide;
        nomProjet = (u.replace(/[/\\]+$/, '').split(/[/\\:]/).at(-1) ?? '').replace(/\.git$/, '') || 'depot';
        return validerNomProjet()(nomProjet);
      },
    });
    if (url === null) return;
    const chemin = joindre('/', nomProjet);
    dire(A.clonageEnCours(nomProjet));
    try { await api.cloner(url.trim(), chemin); } catch (e) { dire(api.messageGit(e), true); return; }
    api.ouvrirProjet(nomProjet);
  }

  async function renommer(projet) {
    const nom = await demanderNom({
      titre: A.renommerTitre, etiquette: A.renommerEtiquette, valeur: projet.nom,
      bouton: T.explorateur.renommerBouton, valider: validerNomProjet(projet.nom),
    });
    if (nom === null || nom === projet.nom) return;
    try { await disque.renommer(projet.chemin, joindre('/', nom)); } catch (e) { direErreur(e); return; }
    api.apresRenommage(projet.nom, nom);
  }

  async function supprimer(projet) {
    const ok = await confirmer({
      titre: A.supprimerTitre, message: A.supprimerTexte(projet.nom, projet.elements),
      bouton: A.supprimerBouton, danger: true,
    });
    if (!ok) return;
    try { await disque.supprimer(projet.chemin); } catch (e) { direErreur(e); return; }
    api.apresSuppression(projet.nom);
  }

  async function exporter(projet) {
    const entrees = disque.tout(projet.chemin).filter((n) => n.chemin !== projet.chemin)
      .map((n) => ({ ...n, chemin: n.chemin.slice(projet.chemin.length) }));
    if (entrees.length === 0) { dire(T.explorateur.rienAExporter, true); return; }
    try {
      const fichier = `${projet.nom}.zip`;
      telecharger(await creerZip(entrees), fichier);
      dire(A.projetExporte(fichier));
    } catch (e) { direErreur(e); }
  }

  async function importerDossier(fichiers) {
    try {
      const { nom, entrees } = await entreesDepuisFichiers(fichiers);
      if (entrees.length === 0) { dire(A.dossierVide, true); return; }
      const dossier = await disque.importer(entrees, nom ?? 'import');
      dire(A.dossierImporte(dossier.slice(1), entrees.length));
      api.ouvrirProjet(dossier.slice(1));
    } catch (e) { direErreur(e); }
  }

  async function importerFichiers(fichiers) {
    try {
      const projet = A.nomProjetFichiers;
      if (disque.type(joindre('/', projet)) === 'fichier') throw new Error(`« ${projet} » est un fichier`);
      if (!disque.existe(joindre('/', projet))) await disque.creerDossier(joindre('/', projet));
      let dernier = null;
      for (const f of fichiers) {
        const nom = nomLibre(disque, f.name, joindre('/', projet));
        await disque.ecrire(joindre(joindre('/', projet), nom), new Uint8Array(await f.arrayBuffer()));
        dernier = nom;
      }
      if (dernier !== null) dire(A.fichierImporte(dernier));
      api.ouvrirProjet(projet);
    } catch (e) { direErreur(e); }
  }

  async function importerZip(fichier) {
    try {
      const entrees = await lireZip(new Uint8Array(await fichier.arrayBuffer()));
      const dossier = await disque.importer(entrees, fichier.name.replace(/\.zip$/i, ''));
      dire(A.dossierImporte(dossier.slice(1), entrees.length));
      api.ouvrirProjet(dossier.slice(1));
    } catch (e) { direErreur(e); }
  }

  champDossier.addEventListener('change', async () => { const f = [...champDossier.files]; champDossier.value = ''; if (f.length) await importerDossier(f); });
  champFichier.addEventListener('change', async () => { const f = [...champFichier.files]; champFichier.value = ''; if (f.length) await importerFichiers(f); });
  champZip.addEventListener('change', async () => { const f = champZip.files?.[0]; champZip.value = ''; if (f) await importerZip(f); });
  champRecherche.addEventListener('input', () => { recherche = champRecherche.value; dessiner(); });

  // --- Affichage --------------------------------------------------------------------------------
  function carte(projet) {
    const [h1, h2] = teintes(projet.nom);
    const c = el('article', 'projet');
    c.setAttribute('role', 'listitem');
    c.dataset.projet = projet.nom;
    const tete = el('header', 'projet-tete');
    const nom = el('button', 'projet-nom', projet.nom);
    nom.type = 'button';
    nom.title = projet.nom;
    nom.setAttribute('aria-label', A.ouvrirProjet(projet.nom));
    const menu = el('button', 'bouton-icone projet-menu');
    menu.type = 'button';
    menu.innerHTML = ICONES.plus3;
    menu.title = A.menuProjet(projet.nom);
    menu.setAttribute('aria-label', A.menuProjet(projet.nom));
    menu.setAttribute('aria-haspopup', 'menu');
    menu.setAttribute('aria-expanded', 'false');
    menu.addEventListener('click', () => ouvrirMenu(menu, [
      { texte: A.renommer, action: () => renommer(projet) },
      { texte: A.exporter, action: () => exporter(projet) },
      { texte: A.supprimer, action: () => supprimer(projet), danger: true },
    ]));
    tete.append(nom, menu);
    const vignette = el('button', 'projet-vignette');
    vignette.type = 'button';
    vignette.tabIndex = -1;
    vignette.setAttribute('aria-hidden', 'true');
    vignette.style.setProperty('--h1', String(h1));
    vignette.style.setProperty('--h2', String(h2));
    vignette.append(el('span', 'projet-lettre', initiale(projet.nom)));
    const infos = el('p', 'projet-infos');
    infos.append(
      el('span', '', A.elements(projet.elements)),
      el('span', '', texteOuverture(projet.ouvert, api.maintenant(), A.ouvert)),
    );
    c.append(tete, vignette, infos);
    // Toute la carte ouvre le projet (le nom, la vignette, les infos, le vide autour) ; seul le bouton « … » a son propre rôle.
    c.addEventListener('click', (ev) => { if (!ev.target.closest('.projet-menu')) api.ouvrirProjet(projet.nom); });
    return c;
  }

  function dessiner() {
    const tous = listerProjets(disque, api.meta());
    const visibles = filtrerProjets(tous, recherche);
    sousTitre.textContent = tous.length > 0 ? A.sousTitre : A.sousTitreVide;
    avertissement.hidden = disque.persistant;
    conseil.hidden = !(disque.persistant && tous.length > 0 && stockage.persistant !== true); // le rappel ne gêne pas tant qu'on n'a rien à perdre
    ligne.hidden = tous.length === 0;
    compte.textContent = visibles.length === tous.length ? A.compte(tous.length) : A.compteSur(visibles.length, tous.length);
    grille.replaceChildren(...visibles.map(carte));
    grille.hidden = visibles.length === 0;
    rien.hidden = !(tous.length > 0 && visibles.length === 0);
    // Aucun projet : on propose de commencer avec un exemple (comme la version lite).
    exemples.hidden = tous.length > 0;
    exemples.replaceChildren();
    if (tous.length === 0) {
      exemples.append(el('h3', '', A.exemplesTitre), el('p', 'aide', A.exemplesAide));
      const liste = el('div', 'accueil-exemples-liste');
      for (const id of Object.keys(EXEMPLES.fr)) {
        const e = el('button', 'exemple');
        e.type = 'button';
        e.dataset.exemple = id;
        e.append(el('strong', '', A.exemplesListe[id].titre), el('small', '', A.exemplesListe[id].aide));
        e.addEventListener('click', async () => {
          try { api.ouvrirProjet(await creerExemple(disque, id, (d, base) => nomLibre(d, base), T.langue.code)); } catch (err) { direErreur(err); }
        });
        liste.append(e);
      }
      exemples.append(liste);
    }
  }
  surChangementStockage(() => dessiner()); // le navigateur accorde (ou non) le stockage persistant après le premier geste

  const arreter = disque.surChangement(dessiner);
  dessiner();
  return { dessiner, detruire: () => { arreter(); clearTimeout(minuterie); } };
}
