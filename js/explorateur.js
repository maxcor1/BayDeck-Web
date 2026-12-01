// L'explorateur de fichiers : un arbre (rôle ARIA « tree ») sur le disque virtuel, avec création,
// renommage, suppression (avec confirmation), import et export en .zip. Au clavier : flèches,
// Origine/Fin, Entrée, F2 (renommer), Suppr.

import { LIMITES, joindre, nomDe, parent, problemeDeNom } from './disque.js';
import { creerZip, lireZip } from './zip.js';
import { demanderNom, confirmer } from './dialogues.js';
import { ICONES, iconeFichier } from './icones.js';
import { ouvrirMenu } from './menu.js';
import { T, texteErreur } from './textes.js';

const X = T.explorateur;
/** Le « presse-papiers » de l'explorateur : commun à tous les projets (copier ici, coller dans un autre projet). */
let presse = null; // { chemin, mode: 'copier' | 'couper' }
const TYPE_INTERNE = 'application/x-devstation-chemin';
const DOSSIERS_IGNORES = new Set(['.git', 'node_modules']);
const MAX_DEPOT = 5000;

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
  const relatif = (chemin) => (base === '/' ? chemin.slice(1) : chemin.slice(base.length + 1));
  const ouverts = new Set((options.deplies?.() ?? []).map((r) => joindre(base, r))); // dossiers dépliés (retrouvés d'une visite à l'autre)
  let signatureOuverts = [...ouverts].sort().join('|');
  let caches = options.cachesAffiches?.() ?? true;
  let selection = null;
  let minuterieMessage = null;
  let glisse = null; // chemin du fichier ou dossier qu'on est en train de glisser dans l'arbre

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

  const enTete = el('button', 'explorateur-projet', nomDe(base));
  enTete.type = 'button';
  enTete.title = X.nouveauFichierRacine;
  enTete.hidden = base === '/';
  enTete.addEventListener('click', () => choisir(null, { focus: false }));

  racine.append(barre, enTete, avertissement, message, arbre, vide, champFichier);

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
    for (const n of disque.lister(dossier).filter((x) => x.nom !== '.git' && (caches || !x.nom.startsWith('.')))) { // le dossier de Git est toujours caché (des milliers de petits fichiers)
      sortie.push({ ...n, niveau });
      if (n.type === 'dossier' && ouverts.has(n.chemin)) visibles(n.chemin, niveau + 1, sortie);
    }
    return sortie;
  }

  function dessiner() {
    if (selection && !disque.existe(selection)) selection = null;
    for (const o of [...ouverts]) if (!disque.existe(o)) ouverts.delete(o); // un dossier supprimé n'est plus déplié
    const signature = [...ouverts].sort().join('|');
    if (signature !== signatureOuverts) { signatureOuverts = signature; options.auChangementDeplies?.([...ouverts].map(relatif).filter((r) => r !== '')); }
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
      ligne.draggable = true;
      ligne.style.paddingLeft = `${6 + (n.niveau - 1) * 16}px`;
      if (n.type === 'dossier') ligne.setAttribute('aria-expanded', String(ouverts.has(n.chemin)));
      const fleche = el('span', 'noeud-fleche');
      if (n.type === 'dossier') fleche.innerHTML = ICONES.fleche;
      const icone = el('span', `noeud-icone ${n.type}`);
      if (n.type === 'dossier') icone.innerHTML = ouverts.has(n.chemin) ? ICONES.dossierOuvert : ICONES.dossier;
      else { const f = iconeFichier(n.nom); icone.innerHTML = f.svg; icone.classList.add(`t-${f.genre}`); }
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

  async function importer(fichier, dansDossier = base) {
    if (fichier.size > LIMITES.octetsTotal) { dire(X.archiveTropGrosse, true); return; }
    try {
      const octets = new Uint8Array(await fichier.arrayBuffer());
      const entrees = await lireZip(octets);
      const nom = fichier.name.replace(/\.zip$/i, '');
      const dossier = await disque.importer(entrees, nom, dansDossier);
      ouverts.add(dossier);
      selection = dossier;
      dessiner();
      dire(X.importes(entrees.length, dossier));
    } catch (e) { direErreur(e); }
  }

  // --- Copier, couper, coller, dupliquer, déplacer ----------------------------------------------------
  /** Un nom libre dans `dossier` : « x.txt », sinon « x (copie).txt », « x (copie 2).txt »… */
  function nomLibreDans(dossier, nom) {
    if (!disque.existe(joindre(dossier, nom))) return nom;
    const point = nom.lastIndexOf('.');
    const [debut, fin] = point > 0 ? [nom.slice(0, point), nom.slice(point)] : [nom, ''];
    for (let i = 1; ; i++) {
      const candidat = `${debut} (${X.suffixeCopie}${i > 1 ? ` ${i}` : ''})${fin}`;
      if (!disque.existe(joindre(dossier, candidat))) return candidat;
    }
  }

  function montrer(chemin, texte) {
    for (let p = parent(chemin); p !== '/'; p = parent(p)) ouverts.add(p);
    choisir(chemin);
    if (texte) dire(texte);
  }

  function copierSelection(mode) {
    if (!selection) return;
    presse = { chemin: selection, mode };
    dire(mode === 'copier' ? X.copie(nomDe(selection)) : X.coupe(nomDe(selection)));
  }

  async function collerIci() {
    if (!presse || !disque.existe(presse.chemin)) { presse = null; dire(X.rienAColler, true); return; }
    const { chemin, mode } = presse;
    const dossier = dossierCible();
    try {
      if (mode === 'copier') {
        const nom = nomLibreDans(dossier, nomDe(chemin));
        await disque.copier(chemin, joindre(dossier, nom));
        montrer(joindre(dossier, nom), X.colle(nom));
      } else {
        if (parent(chemin) === dossier) { dire(X.dejaLa(nomDe(chemin))); return; }
        await deplacer(chemin, dossier);
        presse = null;
      }
    } catch (e) { direErreur(e); }
  }

  async function dupliquerSelection() {
    if (!selection) return;
    const dossier = parent(selection);
    const nom = nomLibreDans(dossier, nomDe(selection));
    try {
      await disque.copier(selection, joindre(dossier, nom));
      montrer(joindre(dossier, nom), X.colle(nom));
    } catch (e) { direErreur(e); }
  }

  /** Déplace un fichier ou un dossier dans `dossier` (c'est un renommage avec un autre dossier parent). */
  async function deplacer(chemin, dossier) {
    const nom = nomDe(chemin);
    const nouveauChemin = joindre(dossier, nom);
    if (parent(chemin) === dossier) return;
    await disque.renommer(chemin, nouveauChemin); // refuse d'écraser et de mettre un dossier dans lui-même
    options.auRenommer?.(chemin, nouveauChemin);
    for (const o of [...ouverts]) {
      if (o === chemin || o.startsWith(`${chemin}/`)) { ouverts.delete(o); ouverts.add(nouveauChemin + o.slice(chemin.length)); }
    }
    montrer(nouveauChemin, X.deplace(nom, nomDe(dossier)));
  }

  function basculerCaches() {
    caches = !caches;
    options.auChangementCaches?.(caches);
    if (!caches && selection && nomDe(selection).startsWith('.')) selection = null;
    dessiner();
  }

  /** Lit un élément déposé (fichier ou dossier, récursivement) : [{ relatif: 'dossier/sous/f.txt', fichier }]. */
  async function lireDepose(entree, fichierDirect, prefixe, sortie) {
    if (sortie.length >= MAX_DEPOT) return;
    if (!entree) { if (fichierDirect) sortie.push({ relatif: prefixe + fichierDirect.name, fichier: fichierDirect }); return; }
    if (entree.isFile) {
      const fichier = await new Promise((ok, ko) => entree.file(ok, ko));
      sortie.push({ relatif: prefixe + entree.name, fichier });
    } else if (entree.isDirectory) {
      const lecteur = entree.createReader();
      let lot;
      do {
        lot = await new Promise((ok, ko) => lecteur.readEntries(ok, ko));
        for (const x of lot) await lireDepose(x, null, `${prefixe}${entree.name}/`, sortie);
      } while (lot.length > 0 && sortie.length < MAX_DEPOT);
    }
  }

  /** Des fichiers ou dossiers venus de l'ordinateur (glissés sur l'arbre) : copiés dans `dossier`, sans rien écraser. */
  async function deposerExterne(transfert, dossier) {
    // Les éléments ne sont lisibles que PENDANT l'événement : on les prend tout de suite.
    const items = [...(transfert.items ?? [])].filter((i) => i.kind === 'file');
    const entrees = items.map((i) => i.webkitGetAsEntry?.() ?? null);
    const directs = items.length > 0 ? items.map((i) => i.getAsFile()) : [...(transfert.files ?? [])];
    try {
      const trouves = [];
      for (let i = 0; i < directs.length; i++) await lireDepose(entrees[i] ?? null, directs[i], '', trouves);
      if (trouves.length === 1 && /\.zip$/i.test(trouves[0].relatif) && !trouves[0].relatif.includes('/')) { await importer(trouves[0].fichier, dossier); return; }
      const retenus = trouves.filter((t) => !t.relatif.split('/').some((m) => DOSSIERS_IGNORES.has(m)));
      const ignores = trouves.length - retenus.length;
      if (retenus.length === 0) { dire(X.depotVide, true); return; }
      const noms = new Map();
      for (const t of retenus) { const haut = t.relatif.split('/')[0]; if (!noms.has(haut)) noms.set(haut, nomLibreDans(dossier, haut)); }
      await disque.groupe(async () => {
        for (const t of retenus) {
          const morceaux = t.relatif.split('/');
          morceaux[0] = noms.get(morceaux[0]);
          await disque.ecrire(joindre(dossier, morceaux.join('/')), new Uint8Array(await t.fichier.arrayBuffer()));
        }
      });
      const premier = joindre(dossier, [...noms.values()][0]);
      montrer(premier, X.depose(retenus.length, nomDe(dossier)) + (ignores > 0 ? ` ${X.ignoresDepot(ignores)}` : ''));
    } catch (e) { direErreur(e); }
  }

  // --- Menu contextuel -------------------------------------------------------------------------------
  function menuContextuel(position, ligne) {
    const chemin = ligne?.dataset.chemin ?? null;
    choisir(chemin, { focus: false });
    const elements = [];
    if (chemin && ligne.dataset.type === 'fichier') elements.push({ texte: X.ouvrir, action: () => ouvrirFichier(chemin) });
    elements.push(
      { texte: chemin ? X.nouveauFichierIci : X.nouveauFichierRacine, action: () => nouveau('fichier') },
      { texte: chemin ? X.nouveauDossierIci : X.nouveauDossierRacine, action: () => nouveau('dossier') },
    );
    if (chemin) {
      elements.push(
        { texte: X.renommer, action: () => renommerSelection() },
        { texte: X.copier, action: () => copierSelection('copier') },
        { texte: X.couper, action: () => copierSelection('couper') },
        { texte: X.dupliquer, action: () => dupliquerSelection() },
      );
    }
    if (presse) elements.push({ texte: X.collerIci, action: () => collerIci() });
    if (chemin) elements.push({ texte: X.supprimer, action: () => supprimerSelection(), danger: true });
    elements.push({ texte: X.afficherCaches, coche: caches, action: () => basculerCaches() });
    ouvrirMenu(ligne ?? arbre, elements, { ...position, marquerAncre: false });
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
  arbre.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    menuContextuel({ x: e.clientX, y: e.clientY }, e.target.closest('[role="treeitem"]'));
  });

  // Glisser-déposer : dans l'arbre (déplacer) et depuis l'ordinateur (copier dans le dossier visé).
  const cibleDepot = (e) => {
    const l = e.target.closest?.('[role="treeitem"]');
    if (!l) return { dossier: base, ligne: null };
    if (l.dataset.type === 'dossier') return { dossier: l.dataset.chemin, ligne: l };
    const p = parent(l.dataset.chemin);
    return { dossier: p, ligne: p === base ? null : trouver(p) };
  };
  const depotPossible = (dossier) => glisse === null || (glisse !== dossier && parent(glisse) !== dossier && !dossier.startsWith(`${glisse}/`));
  const effacerCible = () => { for (const l of arbre.querySelectorAll('.depot')) l.classList.remove('depot'); arbre.classList.remove('depot-racine'); };
  arbre.addEventListener('dragstart', (e) => {
    const ligne = e.target.closest('[role="treeitem"]');
    if (!ligne) return;
    glisse = ligne.dataset.chemin;
    e.dataTransfer.setData(TYPE_INTERNE, glisse);
    e.dataTransfer.setData('text/plain', nomDe(glisse));
    e.dataTransfer.effectAllowed = 'move';
  });
  arbre.addEventListener('dragend', () => { glisse = null; effacerCible(); });
  const accepte = (e) => glisse !== null || [...(e.dataTransfer?.types ?? [])].includes('Files');
  for (const cible of [arbre, vide]) {
    cible.addEventListener('dragover', (e) => {
      if (!accepte(e)) return;
      const { dossier, ligne } = cible === vide ? { dossier: base, ligne: null } : cibleDepot(e);
      effacerCible();
      if (!depotPossible(dossier)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = glisse !== null ? 'move' : 'copy';
      if (ligne) ligne.classList.add('depot'); else cible.classList.add('depot-racine');
    });
    cible.addEventListener('dragleave', (e) => { if (!cible.contains(e.relatedTarget)) effacerCible(); });
    cible.addEventListener('drop', (e) => {
      if (!accepte(e)) return;
      e.preventDefault();
      const { dossier } = cible === vide ? { dossier: base } : cibleDepot(e);
      effacerCible();
      if (glisse !== null) {
        const chemin = glisse;
        glisse = null;
        if (depotPossible(dossier)) deplacer(chemin, dossier).catch(direErreur);
      } else deposerExterne(e.dataTransfer, dossier);
    });
  }

  arbre.addEventListener('keydown', (e) => {
    const ligne = e.target.closest('[role="treeitem"]');
    if (!ligne) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && ['c', 'x', 'v'].includes(e.key.toLowerCase())) {
      const k = e.key.toLowerCase();
      if (k === 'v') collerIci(); else copierSelection(k === 'c' ? 'copier' : 'couper');
      e.preventDefault();
      return;
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const r = ligne.getBoundingClientRect();
      menuContextuel({ x: r.left + 24, y: r.bottom }, ligne);
      e.preventDefault();
      return;
    }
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
    /** Crée un fichier ou un dossier (demande son nom) dans le dossier choisi. */
    nouveau: (genre) => nouveau(genre),
    basculerCaches: () => basculerCaches(),
    choisir: (chemin) => choisir(chemin),
    deplier: (chemin) => { for (let p = chemin; p !== '/'; p = parent(p)) ouverts.add(p); dessiner(); },
  };
}

function formaterTaille(octets) {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
