// La fenêtre « Git » : la même que celle de la version native (en-tête avec la branche, trois onglets : Changements,
// Historique, Dépôt ; les différences ligne par ligne à droite). Pour apprendre les bases : on coche ce qui entre dans le
// commit, on décrit le changement, on valide, on peut revenir en arrière ou annuler un commit (par un nouveau commit :
// rien n'est jamais effacé). Aucune opération n'est automatique : chaque action vient d'un clic.

import { T } from './textes.js';

const G = T.git;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}
function bouton(classe, texte, onClick, titre) {
  const b = el('button', `bouton ${classe}`, texte);
  b.type = 'button';
  if (titre) b.title = titre;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

const FORMAT_DATE = new Intl.DateTimeFormat(T.langue.code, { dateStyle: 'short', timeStyle: 'short' });
const LETTRES = { nonSuivi: 'U', ajoute: 'A', modifie: 'M', supprime: 'D' };

/**
 * @param racine  la zone de contenu de la fenêtre
 * @param api { git (les opérations Git), dir() : '/projet' ou null, messageErreur(e) }
 */
export function creerPanneauGit(racine, api) {
  racine.replaceChildren();
  racine.classList.add('sans-marge');
  const panneau = el('div', 'git');
  racine.append(panneau);

  // --- État de l'écran ------------------------------------------------------------------------------
  let onglet = 'changements';
  let fichiers = [];
  let selection = null; // chemin du fichier dont on voit les différences
  const decoches = new Set(); // fichiers que l'utilisateur ne veut PAS dans le prochain commit
  let message = null; // { texte, erreur }
  let commits = [];
  let commitOuvert = null; // oid du commit dont les actions sont affichées
  let confirmation = null; // { genre: 'retablir' | 'revenir' | 'annuler' | 'supprimer', cible }
  let identiteConnue = true;
  let branches = { courante: null, liste: [] };
  let ajouterIgnore = true;
  let depot = false;
  let ecart = { distant: null };
  let distants = [];
  let exercices = [];
  let fusion = null; // { theirs, message, conflits } pendant une fusion
  let miseDeCote = [];
  let blameOuvert = false;
  let brancheFusion = '';

  const dire = (texte, erreur = false) => { message = texte ? { texte, erreur } : null; };
  const echec = (e) => dire(api.messageErreur(e), true);

  // --- Rafraîchissement ---------------------------------------------------------------------------------
  let enCours = false;
  let encore = false;
  /** Relit l'état du dépôt du projet ouvert. Les appels qui se chevauchent sont regroupés. */
  async function rafraichir() {
    if (enCours) { encore = true; return; }
    enCours = true;
    try {
      do { encore = false; await lire(); dessiner(); } while (encore);
    } finally { enCours = false; }
  }

  let dernierDir = null;
  async function lire() {
    const dir = api.dir();
    if (dir !== dernierDir) { // autre projet : on repart d'un écran neuf
      dernierDir = dir; message = null; selection = null; blameOuvert = false; confirmation = null; commitOuvert = null; decoches.clear(); brouillon = '';
    }
    depot = dir !== null && api.git.racine(dir) === dir;
    if (!depot) return;
    try {
      const etat = await api.git.statut(dir);
      fichiers = etat.fichiers;
      branches = await api.git.branches(dir);
      branches.courante = etat.branche;
    } catch (e) { echec(e); fichiers = []; }
    try { commits = await api.git.journal(dir, { n: 50 }); } catch { commits = []; }
    const nom = await api.git.lireConfig(dir, 'user.name'); const email = await api.git.lireConfig(dir, 'user.email');
    const gn = await api.git.lireConfig(dir, 'user.name', { global: true }); const ge = await api.git.lireConfig(dir, 'user.email', { global: true });
    identiteConnue = Boolean((nom && email) || (gn && ge));
    try { ecart = await api.git.ecart(dir); distants = await api.git.distants(dir); } catch { ecart = { distant: null }; distants = []; }
    exercices = api.git.exercices();
    try { fusion = await api.git.etatFusion(dir); } catch { fusion = null; }
    miseDeCote = api.git.misesDeCote(dir);
    if (selection !== null && !fichiers.some((f) => f.chemin === selection)) { selection = null; blameOuvert = false; }
    for (const c of [...decoches]) if (!fichiers.some((f) => f.chemin === c)) decoches.delete(c);
  }

  async function agir(travail, succes) {
    const dir = api.dir();
    if (dir === null) return;
    try { const r = await travail(dir); dire(typeof succes === 'function' ? succes(r) : succes); } catch (e) { echec(e); }
    confirmation = null;
    await rafraichir();
  }

  // --- Dessin ----------------------------------------------------------------------------------------
  // Ce que l'utilisateur est en train de taper survit aux redessins (le disque ou un clic peuvent en provoquer à tout moment).
  const saisies = {};
  panneau.addEventListener('input', (e) => {
    if (e.target.matches('.git-nom-branche, .git-nom, .git-email, .git-nom-distant, .git-url-distant')) saisies[e.target.className] = e.target.value;
  });

  function dessiner() {
    const dir = api.dir();
    const actif = panneau.contains(document.activeElement) ? document.activeElement : null;
    const focus = actif?.className ? { classe: actif.className, debut: actif.selectionStart ?? null } : null;
    // La position de défilement des zones qui défilent est gardée : sinon un clic en bas de page ramènerait tout en haut.
    const defilement = new Map([...panneau.querySelectorAll('.git-onglet-contenu, .git-fichiers, .git-historique, .git-diff')].map((z) => [z.className, z.scrollTop]));
    panneau.replaceChildren();
    if (dir === null) { panneau.append(el('p', 'git-vide', G.aucunProjet)); return; }
    if (!depot) { panneau.append(carteInit()); return; }
    panneau.append(entete(), bandeau(), corps());
    for (const champ of panneau.querySelectorAll('.git-nom-branche, .git-nom, .git-email, .git-nom-distant, .git-url-distant')) {
      if (saisies[champ.className] !== undefined) champ.value = saisies[champ.className];
    }
    for (const zone of panneau.querySelectorAll('.git-onglet-contenu, .git-fichiers, .git-historique, .git-diff')) {
      if (defilement.has(zone.className)) zone.scrollTop = defilement.get(zone.className);
    }
    // Une confirmation qui vient d'apparaître doit rester visible.
    panneau.querySelector('.git-confirmer-suppression, .git-confirmer-stash, .git-confirmer, .git-confirmation, .git-fusion .git-confirmer')?.scrollIntoView?.({ block: 'nearest' });
    if (focus) {
      const nouveau = [...panneau.querySelectorAll('input, textarea, button, select')].find((x) => x.className === focus.classe);
      if (nouveau) {
        nouveau.focus();
        if (focus.debut !== null) { try { nouveau.setSelectionRange(focus.debut, focus.debut); } catch { /* champ sans sélection */ } }
      }
    }
  }

  function bandeau() {
    if (!message) return el('div');
    const b = el('div', `git-bandeau${message.erreur ? ' erreur' : ''}`);
    b.setAttribute('role', message.erreur ? 'alert' : 'status');
    b.append(el('span', '', message.texte), bouton('git-masquer', G.masquer, () => { message = null; dessiner(); }));
    return b;
  }

  function carteInit() {
    const carte = el('div', 'git-init');
    carte.append(el('h3', 'git-titre-grand', G.pasDepot), el('p', 'git-aide', G.aideDepot));
    const label = el('label', 'git-case');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = ajouterIgnore;
    c.addEventListener('change', () => { ajouterIgnore = c.checked; });
    label.append(c, el('span', '', G.ajouterGitignore));
    carte.append(label, el('p', 'git-aide', G.aideGitignore));
    if (message) carte.append(bandeau());
    carte.append(bouton('principal git-initialiser', G.creerDepot, () => agir(async (dir) => {
      await api.git.init(dir);
      return ajouterIgnore ? api.git.ajouterGitignore(dir) : false;
    }, (ignoreAjoute) => G.depotCree + (ignoreAjoute ? G.gitignoreAjoute : ''))));
    return carte;
  }

  function entete() {
    const e = el('div', 'git-entete');
    const liste = el('select', 'git-branches');
    liste.setAttribute('aria-label', G.brancheEtiquette);
    // Avant le premier commit la branche existe déjà (HEAD) sans figurer dans la liste des branches.
    const noms = branches.courante !== null && !branches.liste.includes(branches.courante) ? [branches.courante, ...branches.liste] : branches.liste;
    for (const nom of noms) {
      const o = el('option', '', nom);
      o.value = nom;
      o.selected = nom === branches.courante;
      liste.append(o);
    }
    if (branches.courante === null) { const o = el('option', '', G.sansBranche); o.selected = true; liste.append(o); }
    liste.disabled = noms.length < 2;
    liste.addEventListener('change', () => agir((dir) => api.git.basculer(dir, liste.value), G.brancheChangee(liste.value)));
    const statut = el('span', 'git-distant', ecart.distant === null ? G.pasDestination : G.etatDistant(ecart.distant, ecart.aEnvoyer, ecart.aRecuperer));
    if (ecart.distant !== null) statut.title = ecart.url;
    const aDistant = ecart.distant !== null;
    const recuperer = bouton('secondaire git-recuperer', G.recuperer, () => agir((dir) => api.git.tirer(dir, { remote: ecart.distant }), G.recupere), G.aideRecuperer);
    const envoyer = bouton('principal git-envoyer', G.envoyer, () => agir((dir) => api.git.pousser(dir, { remote: ecart.distant }), (r) => (r?.rien ? G.dejaAJour : G.envoye)), G.aideEnvoyer);
    recuperer.disabled = !aDistant; envoyer.disabled = !aDistant;
    const actualiser = bouton('secondaire git-actualiser', G.actualiser, () => { dire(''); rafraichir(); });
    e.append(liste, statut, recuperer, envoyer, actualiser);
    return e;
  }

  function corps() {
    const c = el('div', 'git-corps');
    const gauche = el('div', `git-gauche${onglet === 'changements' ? '' : ' large'}`);
    const onglets = el('div', 'git-onglets');
    onglets.setAttribute('role', 'tablist');
    for (const [id, texte] of [['changements', G.changements(fichiers.length)], ['historique', G.historique], ['depot', G.depot]]) {
      const b = el('button', 'git-onglet', texte);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.dataset.onglet = id;
      b.setAttribute('aria-selected', String(onglet === id));
      b.addEventListener('click', () => { onglet = id; confirmation = null; dessiner(); });
      onglets.append(b);
    }
    gauche.append(onglets);
    gauche.append(onglet === 'changements' ? changements() : onglet === 'historique' ? historique() : depotOnglet());
    c.append(gauche);
    if (onglet === 'changements') c.append(colonneDiff());
    return c;
  }

  // --- Onglet Changements ----------------------------------------------------------------------------
  function changements() {
    const s = el('div', 'git-onglet-contenu');
    if (fusion) s.append(blocFusion());
    if (fichiers.length === 0) s.append(el('p', 'git-vide git-propre', G.aucunChangement));
    else {
      const outils = el('div', 'git-outils');
      outils.append(
        bouton('petit', G.toutCocher, () => { decoches.clear(); dessiner(); }),
        bouton('petit', G.toutDecocher, () => { for (const f of fichiers) decoches.add(f.chemin); dessiner(); }),
      );
      const liste = el('ul', 'git-fichiers');
      for (const f of fichiers) liste.append(ligneFichier(f));
      s.append(outils, liste);
    }
    if (!identiteConnue) s.append(formulaireIdentite(true));
    const coches = fichiers.filter((f) => !decoches.has(f.chemin));
    const saisie = el('textarea', 'git-message-saisie');
    saisie.rows = 3;
    saisie.placeholder = G.indicationMessage;
    saisie.setAttribute('aria-label', G.indicationMessage);
    saisie.value = brouillon;
    const valider = bouton('principal git-valider', fusion ? G.commiterFusion : G.commiter(coches.length), null, G.aideCommit);
    if (fusion && brouillon === '') saisie.placeholder = fusion.message || G.indicationMessage;
    const majValider = () => { valider.disabled = fusion ? fusion.conflits.length > 0 : coches.length === 0 || saisie.value.trim() === ''; };
    saisie.addEventListener('input', () => { brouillon = saisie.value; majValider(); });
    majValider();
    valider.addEventListener('click', () => agir(async (dir) => {
      if (fusion) { const r = await api.git.commit(dir, saisie.value); brouillon = ''; return r; }
      await api.git.desindexer(dir, []);
      await api.git.ajouter(dir, coches.map((f) => f.chemin));
      const r = await api.git.commit(dir, saisie.value);
      brouillon = '';
      return r;
    }, (r) => G.commitFait(r.oid.slice(0, 7))));
    const bas = el('div', 'git-bas');
    bas.append(saisie, valider);
    const nouvelle = el('div', 'git-nouvelle-branche');
    const nom = el('input', 'git-nom-branche');
    nom.type = 'text';
    nom.placeholder = G.nouvelleBranche;
    nom.setAttribute('aria-label', G.nouvelleBranche);
    const creer = bouton('secondaire git-creer-branche', G.creerBranche, () => {
      const n = nom.value.trim();
      if (n === '') return;
      agir(async (dir) => { await api.git.creerBranche(dir, n, { basculer: true }); delete saisies['git-nom-branche']; }, G.brancheCreee(n));
    });
    nouvelle.append(nom, creer);
    bas.append(nouvelle);
    // Fusionner une autre branche dans la branche actuelle
    const autres = branches.liste.filter((n) => n !== branches.courante);
    const fusionner = el('div', 'git-fusionner-ligne');
    const choix = el('select', 'git-branche-fusion');
    choix.setAttribute('aria-label', G.brancheAFusionner);
    for (const n of autres) { const o = el('option', '', n); o.value = n; o.selected = n === brancheFusion; choix.append(o); }
    if (!autres.includes(brancheFusion)) brancheFusion = autres[0] ?? '';
    choix.value = brancheFusion;
    choix.addEventListener('change', () => { brancheFusion = choix.value; });
    const bFusionner = bouton('secondaire git-fusionner', G.fusionnerDans, () => agir((dir) => api.git.fusionner(dir, choix.value), (r) => (r.dejaFusionnee ? G.dejaFusionnee(choix.value) : r.avanceRapide ? G.fusionAvance(choix.value) : G.fusionFaite(choix.value))), G.aideFusionner);
    bFusionner.disabled = autres.length === 0 || fusion !== null;
    choix.disabled = autres.length === 0;
    fusionner.append(choix, bFusionner);
    bas.append(fusionner);
    s.append(bas);
    return s;
  }
  let brouillon = '';

  function ligneFichier(f) {
    const li = el('li', `git-fichier git-${f.genre}${selection === f.chemin ? ' choisi' : ''}`);
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !decoches.has(f.chemin);
    c.setAttribute('aria-label', G.inclure(f.chemin));
    c.addEventListener('change', () => { if (c.checked) decoches.delete(f.chemin); else decoches.add(f.chemin); dessiner(); });
    const enConflit = Boolean(fusion?.conflits.includes(f.chemin));
    if (enConflit) li.classList.add('git-conflit');
    const lettre = el('span', 'git-lettre', enConflit ? 'C' : LETTRES[f.genre]);
    lettre.title = enConflit ? G.genreConflit : G.genres[f.genre];
    const nom = el('button', 'git-chemin', f.chemin);
    nom.type = 'button';
    nom.title = f.chemin;
    nom.addEventListener('click', () => { selection = f.chemin; blameOuvert = false; confirmation = null; dessiner(); });
    li.append(c, lettre, nom);
    return li;
  }

  function blocFusion() {
    const b = el('div', 'git-fusion');
    b.append(el('p', 'git-fusion-texte', fusion.conflits.length > 0 ? G.fusionConflits(fusion.conflits.length) : G.fusionResolue));
    if (confirmation?.genre === 'annulerFusion') {
      b.append(el('span', 'git-aide', G.confirmerAnnulerFusion), bouton('principal git-confirmer', G.confirmer, () => agir((dir) => api.git.annulerFusion(dir), G.fusionAnnulee)), bouton('secondaire', G.annuler, () => { confirmation = null; dessiner(); }));
    } else b.append(bouton('secondaire git-annuler-fusion', G.annulerFusion, () => { confirmation = { genre: 'annulerFusion', cible: null }; dessiner(); }));
    return b;
  }

  // --- Colonne des différences -------------------------------------------------------------------------
  function colonneDiff() {
    const col = el('div', 'git-diff-colonne');
    const f = fichiers.find((x) => x.chemin === selection);
    if (!f) { col.append(el('p', 'git-vide', G.cliqueFichier)); return col; }
    col.append(el('h3', 'git-diff-titre', f.chemin));
    const zone = el('div', 'git-diff');
    if (fusion?.conflits.includes(f.chemin)) { col.append(outilsConflit(f), zone); chargerContenu(f, zone); return col; }
    if (f.genre === 'modifie') {
      col.append(bouton('secondaire git-blame-bouton', blameOuvert ? G.revenirModifs : G.quiAEcrit, () => { blameOuvert = !blameOuvert; dessiner(); }, G.aideBlame));
    }
    col.append(zone);
    if (blameOuvert && f.genre === 'modifie') { chargerBlame(f, zone); return col; }
    if (f.genre === 'nonSuivi') { zone.append(el('p', 'git-vide', G.nonSuivi)); return col; }
    const peutRetablir = f.arbre === 'M' || f.arbre === 'D';
    if (peutRetablir) {
      if (confirmation?.genre === 'retablir' && confirmation.cible === f.chemin) {
        const c = el('div', 'git-confirmation');
        c.append(el('span', '', G.confirmerRetablir), bouton('principal', G.retablir, () => agir((dir) => api.git.restaurer(dir, [f.chemin]), G.fichierRetabli(f.chemin))), bouton('secondaire', G.annuler, () => { confirmation = null; dessiner(); }));
        col.insertBefore(c, zone);
      } else {
        col.insertBefore(bouton('secondaire git-retablir', G.retablirFichier, () => { confirmation = { genre: 'retablir', cible: f.chemin }; dessiner(); }, G.aideRetablir), zone);
      }
    }
    chargerDiff(f, zone);
    return col;
  }

  function outilsConflit(f) {
    const o = el('div', 'git-conflit-outils');
    o.append(el('p', 'git-aide', G.conflitAide),
      bouton('secondaire git-garder-moi', G.garderMaVersion, () => agir((dir) => api.git.resoudreConflit(dir, f.chemin, 'moi'), G.conflitResolu(f.chemin))),
      bouton('secondaire git-prendre-autre', G.prendreAutre, () => agir((dir) => api.git.resoudreConflit(dir, f.chemin, 'autre'), G.conflitResolu(f.chemin))),
      bouton('secondaire git-corrige', G.corrigeAMain, () => agir((dir) => api.git.verifierCorrige(dir, f.chemin), G.conflitResolu(f.chemin))));
    return o;
  }

  /** Le texte d'un fichier en conflit, avec les marques colorées. */
  function chargerContenu(f, zone) {
    const dir = api.dir();
    const pre = el('pre', 'git-lignes');
    try {
      for (const ligne of new TextDecoder().decode(api.lireFichier(`${dir}/${f.chemin}`)).split('\n')) {
        const marque = /^(<{7}|={7}$|>{7})/.test(ligne);
        pre.append(el('span', `git-ligne${marque ? ' bloc' : ''}`, `${ligne}\n`));
      }
    } catch (e) { pre.append(el('span', 'git-ligne', api.messageErreur(e))); }
    zone.append(pre);
  }

  async function chargerBlame(f, zone) {
    const dir = api.dir();
    try {
      const lignes = await api.git.blame(dir, f.chemin);
      if (selection !== f.chemin || !blameOuvert) return;
      const bloc = el('div', 'git-blame');
      let precedent = Symbol('aucun');
      for (const l of lignes) {
        const ligne = el('div', 'git-blame-ligne');
        const nouveau = l.oid !== precedent;
        precedent = l.oid;
        const info = el('span', 'git-blame-info');
        if (nouveau) {
          info.textContent = l.oid === null ? G.pasCommite : `${l.court} ${l.auteur}`;
          if (l.oid !== null) info.title = `${l.titre} · ${FORMAT_DATE.format(l.date)}`;
        }
        ligne.append(info, el('span', 'git-blame-num', String(l.ligne)), el('code', 'git-blame-texte', l.texte));
        if (nouveau) ligne.classList.add('debut');
        bloc.append(ligne);
      }
      zone.append(bloc);
    } catch (e) { zone.append(el('p', 'git-vide erreur', api.messageErreur(e))); }
  }

  async function chargerDiff(f, zone) {
    const dir = api.dir();
    try {
      let d = await api.git.diff(dir, { chemins: [f.chemin] });
      if (d.fichiers.length === 0) d = await api.git.diff(dir, { indexe: true, chemins: [f.chemin] });
      if (selection !== f.chemin) return;
      const un = d.fichiers[0];
      if (!un) { zone.append(el('p', 'git-vide', G.aucuneDifference)); return; }
      if (un.binaire) { zone.append(el('p', 'git-vide', G.binaire)); return; }
      zone.append(el('p', 'git-compte', G.compte(un.ajouts, un.suppressions)));
      const pre = el('pre', 'git-lignes');
      let debut = false;
      for (const ligne of un.texte.split('\n')) {
        if (ligne.startsWith('@@')) debut = true;
        if (!debut || ligne === '') continue;
        pre.append(el('span', `git-ligne ${ligne.startsWith('@@') ? 'bloc' : ligne[0] === '+' ? 'ajout' : ligne[0] === '-' ? 'suppression' : ''}`.trim(), `${ligne}\n`));
      }
      zone.append(pre);
    } catch (e) { zone.append(el('p', 'git-vide erreur', api.messageErreur(e))); }
  }

  // --- Onglet Historique -------------------------------------------------------------------------------
  function historique() {
    const s = el('div', 'git-onglet-contenu');
    if (commits.length === 0) { s.append(el('p', 'git-vide', G.aucunCommit)); return s; }
    const liste = el('ol', 'git-historique');
    commits.forEach((c, i) => {
      const li = el('li', `git-commit-ligne${commitOuvert === c.oid ? ' ouvert' : ''}`);
      const ligne = el('button', 'git-commit-bouton');
      ligne.type = 'button';
      ligne.setAttribute('aria-expanded', String(commitOuvert === c.oid));
      ligne.append(el('code', 'git-commit-id', c.court), el('span', 'git-commit-titre', c.titre));
      if (i === 0) ligne.append(el('span', 'git-actuel', G.etatActuel));
      ligne.append(el('span', 'git-commit-info', `${c.auteur} · ${FORMAT_DATE.format(c.date)}`));
      ligne.addEventListener('click', () => { commitOuvert = commitOuvert === c.oid ? null : c.oid; confirmation = null; dessiner(); });
      li.append(ligne);
      if (commitOuvert === c.oid) li.append(actionsCommit(c, i === 0));
      liste.append(li);
    });
    s.append(liste);
    return s;
  }

  function actionsCommit(c, actuel) {
    const a = el('div', 'git-commit-actions');
    if (confirmation && confirmation.cible === c.oid) {
      const texte = confirmation.genre === 'revenir' ? G.confirmerRevenir(c.court) : G.confirmerAnnuler(c.court);
      a.append(el('p', 'git-aide', texte));
      const faire = confirmation.genre === 'revenir'
        ? () => agir((dir) => api.git.revenirAEtat(dir, c.oid), G.revenirFait(c.court))
        : () => agir((dir) => api.git.annulerCommit(dir, c.oid), G.annulationFaite(c.court));
      a.append(bouton('principal git-confirmer', G.confirmer, faire), bouton('secondaire', G.annuler, () => { confirmation = null; dessiner(); }));
      return a;
    }
    if (!actuel) a.append(bouton('secondaire git-revenir', G.revenir, () => { confirmation = { genre: 'revenir', cible: c.oid }; dessiner(); }, G.aideRevenir));
    a.append(bouton('secondaire git-annuler-commit', G.annulerCommit, () => { confirmation = { genre: 'annuler', cible: c.oid }; dessiner(); }, G.aideAnnulerCommit));
    return a;
  }

  // --- Onglet Dépôt ----------------------------------------------------------------------------------------
  function depotOnglet() {
    const s = el('div', 'git-onglet-contenu');
    s.append(formulaireIdentite(false), sectionMisesDeCote(), sectionDistant(), sectionSuppression());
    return s;
  }

  function formulaireIdentite(premiere) {
    const f = el('form', 'git-identite');
    f.append(el('h3', 'git-titre', premiere ? G.quiEsTu : G.identiteTitre), el('p', 'git-aide', G.aideIdentite));
    const nom = el('input', 'git-nom');
    nom.type = 'text'; nom.placeholder = G.indicationNom; nom.setAttribute('aria-label', G.indicationNom);
    const email = el('input', 'git-email');
    email.type = 'email'; email.placeholder = G.indicationEmail; email.setAttribute('aria-label', G.indicationEmail);
    const local = el('label', 'git-case');
    const caseLocale = el('input');
    caseLocale.type = 'checkbox';
    local.append(caseLocale, el('span', '', G.seulementProjet));
    const bEnregistrer = el('button', 'bouton principal git-enregistrer-identite', G.enregistrerIdentite);
    bEnregistrer.type = 'submit';
    f.append(nom, email, local, bEnregistrer);
    // Valeurs actuelles
    (async () => {
      const dir = api.dir();
      if (dir === null) return;
      const [n, e, gn, ge] = await Promise.all([
        api.git.lireConfig(dir, 'user.name'), api.git.lireConfig(dir, 'user.email'),
        api.git.lireConfig(dir, 'user.name', { global: true }), api.git.lireConfig(dir, 'user.email', { global: true }),
      ]);
      if (!nom.value) nom.value = n || gn || '';
      if (!email.value) email.value = e || ge || '';
      if (!premiere) f.insertBefore(el('p', 'git-aide git-valeurs', `${G.nom} : ${n || gn || G.nonRegle} · ${G.email} : ${e || ge || G.nonRegle}`), nom);
    })();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (nom.value.trim() === '' || !/^\S+@\S+$/.test(email.value.trim())) { dire(G.identiteInvalide, true); dessiner(); return; }
      agir(async (dir) => {
        const global = !caseLocale.checked;
        await api.git.ecrireConfig(dir, 'user.name', nom.value.trim(), { global });
        await api.git.ecrireConfig(dir, 'user.email', email.value.trim(), { global });
        delete saisies['git-nom']; delete saisies['git-email'];
      }, G.identiteEnregistree);
    });
    return f;
  }

  function sectionMisesDeCote() {
    const s = el('section', 'git-stash');
    s.append(el('h3', 'git-titre', G.misesDeCote), el('p', 'git-aide', G.aideStash));
    const ligne = el('form', 'git-formulaire-ligne');
    const nom = el('input', 'git-nom-stash'); nom.type = 'text'; nom.placeholder = G.nomFacultatif; nom.setAttribute('aria-label', G.nomFacultatif);
    const aller = el('button', 'bouton secondaire git-mettre-de-cote', G.mettreDeCote);
    aller.type = 'submit';
    aller.disabled = fichiers.length === 0 || fusion !== null;
    ligne.append(nom, aller);
    ligne.addEventListener('submit', (ev) => { ev.preventDefault(); agir((dir) => api.git.mettreDeCote(dir, nom.value), (n) => G.misDeCote(n)); });
    s.append(ligne);
    if (miseDeCote.length === 0) s.append(el('p', 'git-aide', G.aucuneMiseDeCote));
    for (const e of miseDeCote) {
      const l = el('div', 'git-stash-ligne');
      const texte = el('span', 'git-stash-texte', `${e.message} · ${G.fichiersN(e.fichiers.length)} · ${FORMAT_DATE.format(e.date)}`);
      texte.title = e.fichiers.join(', ');
      l.append(texte);
      if (confirmation?.genre === 'supprimerStash' && confirmation.cible === e.index) {
        l.append(bouton('principal git-confirmer-stash', G.ouiSupprimer, () => agir((dir) => api.git.supprimerMiseDeCote(dir, e.index), G.miseDeCoteSupprimee)), bouton('secondaire', G.non, () => { confirmation = null; dessiner(); }));
      } else {
        l.append(bouton('secondaire git-reprendre', G.reprendre, () => agir((dir) => api.git.reprendreMiseDeCote(dir, e.index), (n) => G.repris(n))),
          bouton('secondaire git-supprimer-stash', G.supprimer, () => { confirmation = { genre: 'supprimerStash', cible: e.index }; dessiner(); }));
      }
      s.append(l);
    }
    return s;
  }

  function sectionDistant() {
    const s = el('section', 'git-distants');
    s.append(el('h3', 'git-titre', G.destinationDistante), el('p', 'git-aide', G.aideDistant));
    if (distants.length === 0) s.append(el('p', 'git-aide', G.aucuneDestination));
    for (const d of distants) {
      const ligne = el('div', 'git-distant-ligne');
      ligne.append(el('strong', '', d.remote), el('span', 'git-distant-url', d.url),
        bouton('petit git-retirer-distant', G.retirer, () => agir((dir) => api.git.supprimerDistant(dir, d.remote), G.destinationRetiree(d.remote))));
      s.append(ligne);
    }
    // Créer un faux dépôt distant d'exercice, relié tout de suite à ce projet
    const dossier = api.dir()?.slice(1) ?? '';
    const creation = el('form', 'git-formulaire-ligne');
    const nomExo = el('input', 'git-nom-exercice');
    nomExo.type = 'text'; nomExo.value = saisies['git-nom-exercice'] ?? dossier; nomExo.setAttribute('aria-label', G.nomExercice);
    nomExo.addEventListener('input', () => { saisies['git-nom-exercice'] = nomExo.value; });
    const creer = el('button', 'bouton principal git-creer-exercice', G.creerExercice);
    creer.type = 'submit';
    creation.append(nomExo, creer);
    creation.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const n = nomExo.value.trim();
      agir(async (dir) => {
        const url = await api.git.creerExercice(n);
        await api.git.ajouterDistant(dir, distants.some((d) => d.remote === 'origin') ? n : 'origin', url);
        delete saisies['git-nom-exercice'];
        return url;
      }, (url) => G.exerciceCree(url));
    });
    s.append(el('p', 'git-aide', G.aideExercice), creation);
    if (exercices.length > 0) s.append(el('p', 'git-aide git-exercices', G.exercicesExistants(exercices.map((n) => `exercice://${n}`).join(', '))));
    // Ajouter une destination à la main (dépôt d'exercice existant ou vraie adresse, via le relais)
    const ajout = el('form', 'git-formulaire-ligne');
    const nomD = el('input', 'git-nom-distant'); nomD.type = 'text'; nomD.placeholder = G.nomDestination; nomD.setAttribute('aria-label', G.nomDestination);
    const urlD = el('input', 'git-url-distant'); urlD.type = 'text'; urlD.placeholder = G.adresseDestination; urlD.setAttribute('aria-label', G.adresseDestination);
    const ajouter = el('button', 'bouton secondaire git-ajouter-distant', G.ajouterDestination);
    ajouter.type = 'submit';
    ajout.append(nomD, urlD, ajouter);
    ajout.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (urlD.value.trim() === '') { dire(G.adresseVide, true); dessiner(); return; }
      agir((dir) => api.git.ajouterDistant(dir, nomD.value.trim() || 'origin', urlD.value.trim()), G.destinationAjoutee);
    });
    s.append(ajout);
    return s;
  }

  function sectionSuppression() {
    const s = el('section', 'git-suppression');
    s.append(el('h3', 'git-titre', G.supprimerDepot), el('p', 'git-aide', G.aideSupprimer));
    if (confirmation?.genre === 'supprimer') {
      s.append(el('p', 'git-aide erreur', G.confirmerSupprimer), bouton('principal git-confirmer-suppression', G.supprimerDefinitivement, () => agir((dir) => api.git.supprimerDepot(dir), G.depotSupprime)), bouton('secondaire', G.annuler, () => { confirmation = null; dessiner(); }));
    } else s.append(bouton('secondaire git-supprimer-depot', G.supprimerDepot, () => { confirmation = { genre: 'supprimer', cible: null }; dessiner(); }));
    return s;
  }

  dessiner();
  return { rafraichir };
}
