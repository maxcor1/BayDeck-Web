// L'explorateur de fichiers : un arbre (rôle ARIA « tree ») sur le disque virtuel, avec création,
// renommage, suppression (avec confirmation), import et export en .zip. Au clavier : flèches,
// Origine/Fin, Entrée, F2 (renommer), Suppr.

import { LIMITES, joindre, nomDe, parent, problemeDeNom } from './disque.js';
import { creerZip, lireZip } from './zip.js';
import { demanderNom, confirmer } from './dialogues.js';
import { ICONES } from './icones.js';
import { T, texteErreur } from './textes.js';

const X = T.explorateur;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** Télécharge des octets sous un nom de fichier (lien temporaire). */
export function telecharger(octets, nom, type = 'application/zip') {
  const url = URL.createObjectURL(new Blob([octets], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * @param {HTMLElement} racine  l'élément où s'installe l'explorateur
 * @param {Disque} disque
 * @param {object} options { auOuvrir(chemin), racine : le dossier affiché comme racine (un projet ; « / » par défaut) }
 */
export function creerExplorateur(racine, disque, options = {}) {
  const base = options.racine ?? '/';
  const ouverts = new Set(); // dossiers dépliés
  let selection = null;
  let minuterieMessage = null;

  racine.replaceChildren();
  racine.classList.add('explorateur');

  // --- Barre d'outils -------------------------------------------------------------------------
  const barre = el('div', 'explorateur-outils');
  barre.setAttribute('role', 'toolbar');
  barre.setAttribute('aria-label', T.fenetres.explorateur);
  const boutons = {};
  // Deux groupes qui ne se coupent jamais : si la barre est étroite, le groupe « .zip » passe à la ligne
  // d'un bloc, l'import et l'export restent côte à côte.
  const groupeFichiers = el('div', 'groupe');
  const groupeZip = el('div', 'groupe');
  barre.append(groupeFichiers, groupeZip);
  function outil(id, icone, texte, action, groupe = groupeFichiers) {
    const b = el('button', 'bouton-icone');
    b.type = 'button';
    b.innerHTML = icone;
    b.title = texte;
    b.setAttribute('aria-label', texte);
    b.dataset.action = id;
    b.addEventListener('click', action);
    boutons[id] = b;
    groupe.append(b);
  }
  outil('nouveau-fichier', ICONES.nouveauFichier, X.nouveauFichier, () => nouveau('fichier'));
  outil('nouveau-dossier', ICONES.nouveauDossier, X.nouveauDossier, () => nouveau('dossier'));
  outil('renommer', ICONES.renommer, X.renommer, () => renommerSelection());
  outil('supprimer', ICONES.supprimer, X.supprimer, () => supprimerSelection());
  outil('importer', ICONES.importer, X.importer, () => champFichier.click(), groupeZip);
  outil('exporter', ICONES.exporter, X.exporter, () => exporter(), groupeZip);

  const champFichier = el('input');
  champFichier.type = 'file';
  champFichier.accept = '.zip,application/zip';
  champFichier.hidden = true;
  champFichier.setAttribute('aria-label', X.importer);
  champFichier.addEventListener('change', async () => {
    const fichier = champFichier.files?.[0];
    champFichier.value = '';
    if (fichier) await importer(fichier);
  });

  const message = el('p', 'explorateur-message');
  message.setAttribute('role', 'status');
  message.hidden = true;
  const avertissement = el('p', 'explorateur-message erreur', X.pasEnregistre);
  avertissement.setAttribute('role', 'alert');
  avertissement.hidden = true;

  const arbre = el('div', 'explorateur-arbre');
  arbre.setAttribute('role', 'tree');
  arbre.setAttribute('aria-label', X.arbre);
  const vide = el('div', 'explorateur-vide');
  vide.append(el('p', '', X.vide), el('p', 'aide', X.videAide));

  racine.append(barre, avertissement, message, arbre, vide, champFichier);

  // --- Messages -------------------------------------------------------------------------------
  function dire(texte, erreur = false) {
    clearTimeout(minuterieMessage);
    message.textContent = texte;
    message.classList.toggle('erreur', erreur);
    message.hidden = false;
    minuterieMessage = setTimeout(() => { message.hidden = true; }, erreur ? 9000 : 5000);
  }

  function direErreur(e) {
    const texte = texteErreur(e);
    dire(e?.code === 'zip' || e?.details?.motif?.endsWith?.('archive') ? X.erreurImport(texte) : X.erreurAction(texte), true);
  }

  // --- Affichage ------------------------------------------------------------------------------
  /** Les éléments visibles, dans l'ordre d'affichage (pour la navigation au clavier). */
  function visibles(dossier = base, niveau = 1, sortie = []) {
    if (!disque.existe(dossier) || disque.type(dossier) !== 'dossier') return sortie; // le projet a été supprimé ou remplacé : rien à montrer
    for (const n of disque.lister(dossier).filter((x) => x.nom !== '.git')) { // le dossier de Git est caché (des milliers de petits fichiers)
      sortie.push({ ...n, niveau });
      if (n.type === 'dossier' && ouverts.has(n.chemin)) visibles(n.chemin, niveau + 1, sortie);
    }
    return sortie;
  }

  function dessiner() {
    if (selection && !disque.existe(selection)) selection = null;
    const liste = visibles();
    // Si l'arbre avait le focus, on le rend à la même ligne après le redessin.
    const cheminFocus = racine.contains(document.activeElement)
      ? document.activeElement.closest('[role="treeitem"]')?.dataset.chemin
      : undefined;
    arbre.replaceChildren();
    vide.hidden = liste.length > 0;
    arbre.hidden = liste.length === 0;
    avertissement.hidden = disque.persistant;
    const cible = selection && liste.some((n) => n.chemin === selection) ? selection : liste[0]?.chemin;
    for (const n of liste) {
      const ligne = el('div', 'noeud');
      ligne.setAttribute('role', 'treeitem');
      ligne.dataset.chemin = n.chemin;
      ligne.dataset.type = n.type;
      ligne.setAttribute('aria-level', String(n.niveau));
      ligne.setAttribute('aria-selected', String(n.chemin === selection));
      ligne.tabIndex = n.chemin === cible ? 0 : -1;
      ligne.style.paddingLeft = `${6 + (n.niveau - 1) * 16}px`;
      if (n.type === 'dossier') ligne.setAttribute('aria-expanded', String(ouverts.has(n.chemin)));
      const fleche = el('span', 'noeud-fleche');
      if (n.type === 'dossier') fleche.innerHTML = ICONES.fleche;
      const icone = el('span', `noeud-icone ${n.type}`);
      icone.innerHTML = n.type === 'dossier' ? (ouverts.has(n.chemin) ? ICONES.dossierOuvert : ICONES.dossier) : ICONES.fichier;
      ligne.append(fleche, icone, el('span', 'noeud-nom', n.nom));
      ligne.title = n.type === 'fichier' ? `${n.chemin} (${formaterTaille(n.taille)})` : n.chemin;
      ligne.classList.toggle('selectionne', n.chemin === selection);
      arbre.append(ligne);
    }
    if (cheminFocus) trouver(cheminFocus)?.focus();
    majOutils();
  }

  const trouver = (chemin) => [...arbre.querySelectorAll('[role="treeitem"]')].find((l) => l.dataset.chemin === chemin);

  function majOutils() {
    const aSelection = selection !== null;
    boutons.renommer.disabled = !aSelection;
    boutons.supprimer.disabled = !aSelection;
    boutons.exporter.disabled = disque.tout(base).length <= (base === '/' ? 0 : 1);
  }

  /**
   * Change la sélection SANS redessiner l'arbre : les éléments restent les mêmes, ce qui garde le
   * double-clic et le défilement intacts. (Un redessin complet n'a lieu que si la structure change.)
   */
  function choisir(chemin, { focus = true } = {}) {
    const ligne = chemin ? trouver(chemin) : null;
    if (chemin && !ligne) { selection = chemin; dessiner(); if (focus) trouver(chemin)?.focus(); return; }
    selection = chemin;
    for (const l of arbre.querySelectorAll('[role="treeitem"]')) {
      const choisie = l.dataset.chemin === chemin;
      l.classList.toggle('selectionne', choisie);
      l.setAttribute('aria-selected', String(choisie));
      l.tabIndex = choisie ? 0 : -1;
    }
    majOutils();
    if (focus && ligne) ligne.focus();
  }

  function basculer(chemin) {
    if (ouverts.has(chemin)) ouverts.delete(chemin);
    else ouverts.add(chemin);
    dessiner();
  }

  function ouvrirFichier(chemin) {
    options.auOuvrir?.(chemin);
  }

  // --- Actions --------------------------------------------------------------------------------
  /** Le dossier où créer : le dossier sélectionné, le parent du fichier sélectionné, ou la racine. */
  function dossierCible() {
    if (!selection) return base;
    return disque.type(selection) === 'dossier' ? selection : parent(selection);
  }

  function validerNom(dossier, ancienChemin = null) {
    return (nom) => {
      const probleme = problemeDeNom(nom);
      if (probleme) return T.problemesDeNom[probleme] ?? T.problemesDeNom.vide;
      const chemin = joindre(dossier, nom);
      if (chemin !== ancienChemin && disque.existe(chemin)) return X.existeDeja(nom);
      return null;
    };
  }

  async function nouveau(genre) {
    const dossier = dossierCible();
    const nom = await demanderNom({
      titre: genre === 'fichier' ? X.titreNouveauFichier : X.titreNouveauDossier,
      etiquette: genre === 'fichier' ? X.nomFichier : X.nomDossier,
      bouton: X.creer,
      valider: validerNom(dossier),
    });
    if (nom === null) return;
    const chemin = joindre(dossier, nom);
    try {
      if (genre === 'fichier') await disque.ecrire(chemin, '');
      else await disque.creerDossier(chemin);
    } catch (e) { direErreur(e); return; }
    for (let p = dossier; p !== '/'; p = parent(p)) ouverts.add(p);
    choisir(chemin);
  }

  async function renommerSelection() {
    if (!selection) return;
    const ancien = selection;
    const dossier = parent(ancien);
    const nom = await demanderNom({
      titre: X.titreRenommer, etiquette: X.nomNouveau, valeur: nomDe(ancien),
      bouton: X.renommerBouton, valider: validerNom(dossier, ancien),
    });
    if (nom === null || joindre(dossier, nom) === ancien) return;
    const nouveauChemin = joindre(dossier, nom);
    try {
      await disque.renommer(ancien, nouveauChemin);
    } catch (e) { direErreur(e); return; }
    options.auRenommer?.(ancien, nouveauChemin);
    // Les dossiers dépliés sous l'ancien chemin le restent sous le nouveau.
    for (const o of [...ouverts]) {
      if (o === ancien || o.startsWith(`${ancien}/`)) { ouverts.delete(o); ouverts.add(nouveauChemin + o.slice(ancien.length)); }
    }
    choisir(nouveauChemin);
  }

  async function supprimerSelection() {
    if (!selection) return;
    const chemin = selection;
    const nom = nomDe(chemin);
    let texte;
    if (disque.type(chemin) === 'dossier') {
      const n = disque.tout(chemin).length - 1;
      texte = n === 0 ? X.supprimerDossierVide(nom) : X.supprimerDossier(nom, n);
    } else texte = X.supprimerFichier(nom);
    if (!(await confirmer({ titre: X.titreSupprimer, message: texte, bouton: X.supprimerBouton, danger: true }))) return;
    try {
      await disque.supprimer(chemin);
    } catch (e) { direErreur(e); return; }
    options.auSupprime?.(chemin);
    for (const o of [...ouverts]) if (o === chemin || o.startsWith(`${chemin}/`)) ouverts.delete(o);
    selection = null;
    dessiner();
    arbre.querySelector('[tabindex="0"]')?.focus();
  }

  async function importer(fichier) {
    if (fichier.size > LIMITES.octetsTotal) { dire(X.archiveTropGrosse, true); return; }
    try {
      const octets = new Uint8Array(await fichier.arrayBuffer());
      const entrees = await lireZip(octets);
      const nom = fichier.name.replace(/\.zip$/i, '');
      const dossier = await disque.importer(entrees, nom, base);
      ouverts.add(dossier);
      selection = dossier;
      dessiner();
      dire(X.importes(entrees.length, dossier));
    } catch (e) { direErreur(e); }
  }

  async function exporter() {
    const depuis = selection && disque.type(selection) === 'dossier' ? selection : base;
    const noeuds = disque.tout(depuis).filter((n) => n.chemin !== depuis);
    if (noeuds.length === 0) { dire(X.rienAExporter, true); return; }
    const prefixe = depuis === '/' ? '' : depuis;
    const entrees = noeuds.map((n) => ({ ...n, chemin: n.chemin.slice(prefixe.length) }));
    const nom = `${depuis === '/' ? 'devstation-web' : nomDe(depuis)}.zip`;
    try {
      telecharger(await creerZip(entrees), nom);
      dire(X.exporte(entrees.length, nom));
    } catch (e) { direErreur(e); }
  }

  // --- Souris et clavier ----------------------------------------------------------------------
  arbre.addEventListener('click', (e) => {
    const ligne = e.target.closest('[role="treeitem"]');
    // Un clic dans le vide de l'arbre désélectionne (les actions visent alors la racine).
    if (!ligne) { choisir(null, { focus: false }); return; }
    const chemin = ligne.dataset.chemin;
    choisir(chemin);
    if (ligne.dataset.type === 'dossier' && e.target.closest('.noeud-fleche')) basculer(chemin);
  });
  arbre.addEventListener('dblclick', (e) => {
    const ligne = e.target.closest('[role="treeitem"]');
    if (!ligne) return;
    if (ligne.dataset.type === 'dossier') basculer(ligne.dataset.chemin);
    else ouvrirFichier(ligne.dataset.chemin);
  });
  arbre.addEventListener('keydown', (e) => {
    const ligne = e.target.closest('[role="treeitem"]');
    if (!ligne) return;
    const liste = visibles();
    const i = liste.findIndex((n) => n.chemin === ligne.dataset.chemin);
    const courant = liste[i];
    const aller = (n) => { if (n) { choisir(n.chemin); e.preventDefault(); } };
    switch (e.key) {
      case 'ArrowDown': aller(liste[i + 1]); break;
      case 'ArrowUp': aller(liste[i - 1]); break;
      case 'Home': aller(liste[0]); break;
      case 'End': aller(liste.at(-1)); break;
      case 'ArrowRight':
        if (courant.type === 'dossier') {
          if (!ouverts.has(courant.chemin)) { ouverts.add(courant.chemin); dessiner(); } else aller(liste[i + 1]);
          e.preventDefault();
        }
        break;
      case 'ArrowLeft':
        if (courant.type === 'dossier' && ouverts.has(courant.chemin)) { ouverts.delete(courant.chemin); dessiner(); }
        else aller(liste.find((n) => n.chemin === parent(courant.chemin)));
        e.preventDefault();
        break;
      case 'Enter':
      case ' ':
        if (courant.type === 'dossier') basculer(courant.chemin); else ouvrirFichier(courant.chemin);
        e.preventDefault();
        break;
      case 'F2': renommerSelection(); e.preventDefault(); break;
      case 'Delete': supprimerSelection(); e.preventDefault(); break;
      default:
    }
  });

  const arreter = disque.surChangement(dessiner);
  dessiner();

  return {
    /** Détache l'explorateur du disque (quand on quitte le projet). */
    detruire: () => { arreter(); clearTimeout(minuterieMessage); racine.replaceChildren(); racine.classList.remove('explorateur'); },
    selection: () => selection,
    choisir: (chemin) => choisir(chemin),
    deplier: (chemin) => { for (let p = chemin; p !== '/'; p = parent(p)) ouverts.add(p); dessiner(); },
  };
}

function formaterTaille(octets) {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
