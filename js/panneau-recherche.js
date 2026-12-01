// Le panneau de recherche et de remplacement de l'éditeur. Cherche dans le fichier affiché (par défaut)
// ou dans tout le projet, avec ou sans distinction de la casse ; les résultats se parcourent et se cochent.
// Les remplacements ne concernent qu'UN fichier à la fois : celui qui est affiché dans l'éditeur (ils passent
// par l'éditeur : on peut les annuler avec Ctrl + Z, et rien n'est écrit sur le disque avant l'enregistrement).

import { ICONES } from './icones.js';
import { T } from './textes.js';
import { confirmer } from './dialogues.js';
import { trouver, decrire, appliquer, rechercherProjet, compilerRegex, MAX_OCCURRENCES } from './recherche.js';

const R = T.recherche;
const AFFICHAGE_MAX = 400;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/**
 * @param api {
 *   disque, racine() : dossier du projet, fichiers() : Map chemin → texte actuel des onglets ouverts,
 *   actif() : chemin du fichier affiché ou null, selection() : { d, f } du fichier affiché,
 *   marquer(chemin, marques|null), aller(chemin, d, f, { focus }), remplacer(chemin, de, a, par), nomDe(chemin) }
 */
export function creerRecherche(api) {
  const racine = el('div', 'recherche');
  racine.setAttribute('role', 'search');
  racine.setAttribute('aria-label', R.titre);
  racine.hidden = true;

  const iconeBouton = (classe, icone, nom) => {
    const b = el('button', `bouton-icone ${classe}`);
    b.type = 'button'; b.innerHTML = icone; b.title = nom; b.setAttribute('aria-label', nom);
    return b;
  };
  const champRequete = el('input', 'recherche-champ');
  champRequete.type = 'text'; champRequete.dataset.champ = 'requete';
  champRequete.setAttribute('aria-label', R.champ); champRequete.placeholder = R.champ;
  champRequete.spellcheck = false; champRequete.autocomplete = 'off';
  const bCasse = el('button', 'recherche-bascule', R.casseCourt);
  bCasse.type = 'button'; bCasse.dataset.bascule = 'casse'; bCasse.title = R.casse;
  bCasse.setAttribute('aria-label', R.casse); bCasse.setAttribute('aria-pressed', 'false');
  const bRegex = el('button', 'recherche-bascule', '.*');
  bRegex.type = 'button'; bRegex.dataset.bascule = 'regex'; bRegex.title = R.regex;
  bRegex.setAttribute('aria-label', R.regex); bRegex.setAttribute('aria-pressed', 'false');
  const portee = el('select', 'recherche-portee');
  portee.dataset.champ = 'portee'; portee.setAttribute('aria-label', R.portee);
  for (const [v, t] of [['fichier', R.porteeFichier], ['projet', R.porteeProjet]]) { const o = el('option', '', t); o.value = v; portee.append(o); }
  const bPrecedent = iconeBouton('recherche-precedent', ICONES.haut, R.precedent);
  const bSuivant = iconeBouton('recherche-suivant', ICONES.bas, R.suivant);
  const bFermer = iconeBouton('recherche-fermer', ICONES.fermer, R.fermer);
  const ligne1 = el('div', 'recherche-ligne');
  ligne1.append(champRequete, bCasse, bRegex, portee, bPrecedent, bSuivant, bFermer);

  const champRemplacement = el('input', 'recherche-champ');
  champRemplacement.type = 'text'; champRemplacement.dataset.champ = 'remplacement';
  champRemplacement.setAttribute('aria-label', R.remplacerPar); champRemplacement.placeholder = R.remplacerPar;
  champRemplacement.spellcheck = false; champRemplacement.autocomplete = 'off';
  const bSelection = el('button', 'bouton secondaire'); bSelection.type = 'button'; bSelection.dataset.action = 'remplacer-selection';
  const bTout = el('button', 'bouton secondaire', R.remplacerTout); bTout.type = 'button'; bTout.dataset.action = 'remplacer-tout';
  const ligne2 = el('div', 'recherche-ligne');
  ligne2.append(champRemplacement, bSelection, bTout);

  const options = el('div', 'recherche-options');
  const case1 = el('label', 'recherche-option'); const cCache = el('input'); cCache.type = 'checkbox'; cCache.dataset.option = 'cache';
  case1.append(cCache, el('span', '', R.cache));
  const case2 = el('label', 'recherche-option'); const cIgnores = el('input'); cIgnores.type = 'checkbox'; cIgnores.dataset.option = 'ignores';
  case2.append(cIgnores, el('span', '', R.ignores));
  options.append(case1, case2);
  options.hidden = true;

  const resume = el('p', 'recherche-resume'); resume.setAttribute('role', 'status');
  const liste = el('div', 'recherche-resultats');
  racine.append(ligne1, ligne2, options, resume, liste);

  let casse = false;
  let regex = false;
  let erreurRegex = null; // message d'une expression régulière refusée
  let resultats = { fichiers: [], total: 0, tronque: false };
  let decoches = new Set(); // occurrences du fichier affiché que l'utilisateur a décochées (clé = début)
  let minuterie = null;
  let message = '';

  const cle = (o) => o.d;
  const fichierActif = () => api.actif();
  const groupeActif = () => resultats.fichiers.find((f) => f.chemin === fichierActif()) ?? null;
  const cochees = () => (groupeActif()?.occurrences ?? []).filter((o) => !decoches.has(cle(o)));

  let enAttente = false;
  function chercher() {
    enAttente = false;
    clearTimeout(minuterie);
    const requete = champRequete.value;
    const ouverts = api.fichiers();
    const actif = fichierActif();
    erreurRegex = regex && requete !== '' ? (compilerRegex(requete, casse).erreur ?? null) : null;
    if (erreurRegex !== null) {
      resultats = { fichiers: [], total: 0, tronque: false };
    } else if (portee.value === 'fichier') {
      const texte = actif ? ouverts.get(actif) : undefined;
      const occ = texte === undefined ? [] : trouver(texte, requete, { casse, regex });
      resultats = {
        fichiers: occ.length > 0 ? [{ chemin: actif, relatif: api.nomDe(actif), occurrences: decrire(texte, occ) }] : [],
        total: occ.length, tronque: occ.length >= MAX_OCCURRENCES,
      };
    } else {
      resultats = rechercherProjet({
        disque: api.disque, racine: api.racine(), requete, casse, regex, cache: cCache.checked, ignorer: !cIgnores.checked, ouverts,
      });
    }
    decoches = new Set();
    afficher();
  }

  function marquer() {
    const g = groupeActif();
    const sel = api.selection();
    const marques = g ? g.occurrences.map((o) => ({ d: o.d, f: o.f, courante: sel !== null && sel.d === o.d && sel.f === o.f })) : [];
    for (const chemin of api.fichiers().keys()) api.marquer(chemin, chemin === fichierActif() ? marques : null);
  }

  function afficher() {
    const actif = fichierActif();
    const g = groupeActif();
    options.hidden = portee.value !== 'projet';
    let t;
    if (champRequete.value === '') t = '';
    else if (erreurRegex !== null) t = erreurRegex === 'imbriquee' ? R.regexCout : R.regexInvalide(erreurRegex);
    else if (portee.value === 'fichier' && !actif) t = R.aucunFichier;
    else if (resultats.total === 0) t = R.aucunResultat;
    else t = R.resume(resultats.total, resultats.fichiers.length) + (resultats.tronque ? ` ${R.tronque(MAX_OCCURRENCES)}` : '');
    resume.textContent = message ? `${message}${t ? ` ${t}` : ''}` : t;
    // Résultats
    liste.replaceChildren();
    let affiches = 0;
    for (const f of resultats.fichiers) {
      if (affiches >= AFFICHAGE_MAX) break;
      const groupe = el('div', 'recherche-fichier');
      groupe.dataset.chemin = f.chemin;
      const entete = el('button', 'recherche-fichier-nom');
      entete.type = 'button';
      entete.append(el('strong', '', f.relatif), el('span', '', ` (${f.occurrences.length})`));
      entete.title = f.chemin;
      entete.addEventListener('click', () => api.aller(f.chemin, f.occurrences[0].d, f.occurrences[0].f, { focus: true }));
      groupe.append(entete);
      const estActif = f === g;
      for (const o of f.occurrences) {
        if (affiches >= AFFICHAGE_MAX) break;
        affiches++;
        const rang = el('div', 'recherche-resultat');
        if (estActif) {
          const c = el('input'); c.type = 'checkbox'; c.checked = !decoches.has(cle(o));
          c.setAttribute('aria-label', R.cocher(o.ligne, o.colonne));
          c.addEventListener('change', () => { if (c.checked) decoches.delete(cle(o)); else decoches.add(cle(o)); majBoutons(); });
          rang.append(c);
        }
        const b = el('button', 'recherche-lien');
        b.type = 'button';
        b.title = R.aller(o.ligne, o.colonne);
        const num = el('span', 'recherche-num', `${o.ligne}:${o.colonne}`);
        const extrait = el('span', 'recherche-extrait');
        extrait.append(document.createTextNode(o.avant), el('mark', '', o.trouve), document.createTextNode(o.apres));
        b.append(num, extrait);
        b.addEventListener('click', () => { api.aller(f.chemin, o.d, o.f, { focus: true }); setTimeout(() => { marquer(); majBoutons(); }, 0); });
        rang.append(b);
        groupe.append(rang);
      }
      liste.append(groupe);
    }
    if (resultats.total > affiches) liste.append(el('p', 'recherche-note', R.affichage(affiches)));
    majBoutons();
    marquer();
  }

  function majBoutons() {
    const g = groupeActif();
    const n = cochees().length;
    bSelection.textContent = R.remplacerSelection(n);
    bSelection.disabled = !g || n === 0;
    bTout.disabled = !g;
    bTout.title = g ? '' : (resultats.total > 0 ? R.autreFichier : '');
    bSelection.title = bTout.title;
    bPrecedent.disabled = bSuivant.disabled = !g;
  }

  /** Va à l'occurrence suivante (sens = 1) ou précédente (sens = -1) du fichier affiché, avec retour au début. */
  function naviguer(sens) {
    const g = groupeActif();
    if (!g) return;
    const sel = api.selection() ?? { d: 0, f: 0 };
    const occ = g.occurrences;
    let cible;
    if (sens > 0) cible = occ.find((o) => o.d >= sel.f && !(o.d === sel.d && o.f === sel.f)) ?? occ[0];
    else cible = [...occ].reverse().find((o) => o.f <= sel.d && o.d < sel.d) ?? occ.at(-1);
    api.aller(fichierActif(), cible.d, cible.f, { focus: false });
    marquer();
  }

  async function remplacerOccurrences(occurrences) {
    const chemin = fichierActif();
    const texte = api.fichiers().get(chemin);
    if (chemin === null || texte === undefined || occurrences.length === 0) return;
    const r = appliquer(texte, occurrences.map((o) => ({ d: o.d, f: o.f, m: o.m })), champRemplacement.value);
    api.remplacer(chemin, r.de, r.a, r.par);
    message = R.remplacees(r.n);
    chercher();
    message = '';
  }

  async function toutRemplacer() {
    const g = groupeActif();
    if (!g) return;
    const ok = await confirmer({
      titre: R.confirmation.titre,
      message: R.confirmation.message(g.occurrences.length, champRequete.value, champRemplacement.value, g.relatif),
      bouton: R.confirmation.bouton,
    });
    if (ok) await remplacerOccurrences(g.occurrences);
  }

  function planifier(delai = 150) { clearTimeout(minuterie); enAttente = true; minuterie = setTimeout(chercher, delai); }

  champRequete.addEventListener('input', () => { message = ''; planifier(); });
  champRemplacement.addEventListener('input', () => {});
  bCasse.addEventListener('click', () => { casse = !casse; bCasse.setAttribute('aria-pressed', String(casse)); chercher(); });
  bRegex.addEventListener('click', () => { regex = !regex; bRegex.setAttribute('aria-pressed', String(regex)); chercher(); });
  portee.addEventListener('change', chercher);
  cCache.addEventListener('change', chercher);
  cIgnores.addEventListener('change', chercher);
  bSuivant.addEventListener('click', () => naviguer(1));
  bPrecedent.addEventListener('click', () => naviguer(-1));
  bSelection.addEventListener('click', () => remplacerOccurrences(cochees()));
  bTout.addEventListener('click', toutRemplacer);
  bFermer.addEventListener('click', () => fermer(true));
  champRequete.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (enAttente) chercher(); naviguer(e.shiftKey ? -1 : 1); }
  });
  champRemplacement.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); remplacerOccurrences(cochees()); }
  });
  racine.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopPropagation(); fermer(true); }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); champRequete.select(); }
  });

  function ouvrir(texteInitial = '') {
    racine.hidden = false;
    if (texteInitial !== '') champRequete.value = texteInitial;
    champRequete.focus();
    champRequete.select();
    chercher();
  }
  function fermer(rendreLeFocus = false) {
    if (racine.hidden) return;
    racine.hidden = true;
    clearTimeout(minuterie);
    for (const chemin of api.fichiers().keys()) api.marquer(chemin, null);
    if (rendreLeFocus) api.focus();
  }

  return {
    element: racine,
    ouvrir,
    fermer,
    estOuvert: () => !racine.hidden,
    /** Le texte ou l'onglet actif a changé : on refait la recherche sous peu. */
    actualiser() { if (!racine.hidden) planifier(300); },
    detruire() { clearTimeout(minuterie); },
  };
}
