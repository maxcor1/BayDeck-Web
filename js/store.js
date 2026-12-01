// Réglages enregistrés dans le navigateur (localStorage). Tout accès est protégé : le stockage peut
// être absent, plein ou refusé (navigation privée) ; l'application doit alors marcher sans lui.

import { THEME_PAR_DEFAUT, THEMES } from './themes.js';
import { DISPOSITION_PAR_DEFAUT, DISPOSITIONS, FENETRES, etatDeDisposition } from './layouts.js';

export const CLE = 'devstation-web:reglages:v1';

/** Les trois indicateurs de problèmes (soulignement, icône dans la marge, liste) et la catégorie des avertissements. */
export function diagnosticsParDefaut() {
  return { soulignement: false, marge: true, liste: true, avertissements: true };
}

const CLES_DIAGNOSTICS = ['soulignement', 'marge', 'liste', 'avertissements'];

/** Ne garde de `brut` que les booléens connus, par-dessus `base`. */
function diagnosticsAssainis(brut, base) {
  const r = { ...base };
  if (typeof brut === 'object' && brut !== null) {
    for (const c of CLES_DIAGNOSTICS) if (typeof brut[c] === 'boolean') r[c] = brut[c];
  }
  return r;
}

/** Les réglages d'indicateurs qui s'appliquent à un projet : les siens s'il en a, sinon ceux de l'application. */
export function diagnosticsDe(reglages, projet) {
  const p = projet !== null && projet !== undefined && Object.hasOwn(reglages.projets, projet) ? reglages.projets[projet] : null;
  return p?.diagnostics ?? reglages.diagnostics;
}

/** Le projet a-t-il ses propres réglages d'indicateurs ? */
export function aDiagnosticsProjet(reglages, projet) {
  return Object.hasOwn(reglages.projets, projet) && reglages.projets[projet].diagnostics !== undefined;
}

/** Donne (ou, avec `null`, retire) ses propres réglages d'indicateurs à un projet. */
export function definirDiagnosticsProjet(reglages, projet, valeurs) {
  if (!Object.hasOwn(reglages.projets, projet)) definirProjet(reglages, projet, 0);
  if (valeurs === null) delete reglages.projets[projet].diagnostics;
  else reglages.projets[projet].diagnostics = diagnosticsAssainis(valeurs, diagnosticsParDefaut());
}

export function reglagesParDefaut() {
  return {
    theme: THEME_PAR_DEFAUT,
    disposition: DISPOSITION_PAR_DEFAUT,
    aimantation: true,
    bordures: true,
    /** Dates d'ouverture des projets : { nom: { ouvert: ms } }. */
    projets: {},
    /** Signalement des problèmes (décisions du cahier des charges) : soulignement dans le code désactivé par défaut ; catégorie des avertissements affichée par défaut. */
    diagnostics: diagnosticsParDefaut(),
    /** Git : identité par défaut des commits et adresse du serveur relais pour le réseau (vide : aucun réseau). */
    git: { auteur: { name: '', email: '' }, relais: '' },
    /** Enregistrement : « manuel » (par défaut) ou « auto » (une demi-seconde après la dernière frappe). Global, sans variante par projet. */
    editeur: { enregistrement: 'manuel', suggestions: true },
    /** Explorateur : afficher les fichiers cachés (dont le nom commence par un point). */
    explorateur: { caches: true },
    fenetres: etatDeDisposition(DISPOSITION_PAR_DEFAUT),
  };
}

/**
 * Écrit la date d'ouverture d'un projet. Un projet peut s'appeler « __proto__ » (c'est un nom de dossier
 * valable) : on crée une VRAIE propriété, jamais une affectation qui changerait le prototype de l'objet.
 */
export function definirProjet(reglages, nom, ouvert) {
  const ancien = Object.hasOwn(reglages.projets, nom) ? reglages.projets[nom] : null;
  const valeur = { ouvert };
  if (ancien?.diagnostics) valeur.diagnostics = ancien.diagnostics; // la date change, pas les réglages du projet
  if (ancien?.deplies) valeur.deplies = ancien.deplies;
  Object.defineProperty(reglages.projets, nom, { value: valeur, enumerable: true, writable: true, configurable: true });
}

/** Les dossiers dépliés d'un projet (chemins RELATIFS au projet : « src », « src/js »), pour les retrouver au rechargement. */
export function definirDeplies(reglages, nom, liste) {
  if (!Object.hasOwn(reglages.projets, nom)) definirProjet(reglages, nom, 0);
  const propres = [...new Set(liste.filter((c) => typeof c === 'string' && c.length > 0 && c.length <= 1000))].slice(0, 300);
  if (propres.length === 0) delete reglages.projets[nom].deplies; else reglages.projets[nom].deplies = propres;
}

export function oublierProjet(reglages, nom) {
  delete reglages.projets[nom];
}

export function renommerProjetReglages(reglages, ancien, nouveau) {
  if (!Object.hasOwn(reglages.projets, ancien)) return;
  const diag = reglages.projets[ancien].diagnostics;
  const deplies = reglages.projets[ancien].deplies;
  definirProjet(reglages, nouveau, reglages.projets[ancien].ouvert);
  if (diag) reglages.projets[nouveau].diagnostics = diag;
  if (deplies) reglages.projets[nouveau].deplies = deplies;
  delete reglages.projets[ancien];
}

const nombreOk = (v) => typeof v === 'number' && Number.isFinite(v);

function rectOk(rect) {
  return (
    Array.isArray(rect) && rect.length === 4 && rect.every(nombreOk) &&
    rect[0] >= 0 && rect[1] >= 0 && rect[2] >= 0 && rect[3] >= 0 &&
    rect[0] + rect[2] <= 1.0001 && rect[1] + rect[3] <= 1.0001
  );
}

/** Reprend ce qui est valable dans des données lues (jamais confiance : elles viennent du disque). */
export function assainir(brut) {
  const base = reglagesParDefaut();
  if (typeof brut !== 'object' || brut === null) return base;
  if (THEMES.some((t) => t.id === brut.theme)) base.theme = brut.theme;
  if (DISPOSITIONS.some((d) => d.id === brut.disposition)) base.disposition = brut.disposition;
  if (typeof brut.aimantation === 'boolean') base.aimantation = brut.aimantation;
  if (typeof brut.bordures === 'boolean') base.bordures = brut.bordures;
  base.diagnostics = diagnosticsAssainis(brut.diagnostics, base.diagnostics);
  if (typeof brut.git === 'object' && brut.git !== null) {
    const texte = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    if (typeof brut.git.auteur === 'object' && brut.git.auteur !== null) base.git.auteur = { name: texte(brut.git.auteur.name, 200), email: texte(brut.git.auteur.email, 200) };
    if (/^https?:\/\/[^\s]{1,500}$/.test(brut.git.relais ?? '')) base.git.relais = brut.git.relais;
  }
  if (typeof brut.editeur === 'object' && brut.editeur !== null && ['manuel', 'auto', 'focus'].includes(brut.editeur.enregistrement)) {
    base.editeur.enregistrement = brut.editeur.enregistrement;
  }
  if (typeof brut.editeur === 'object' && brut.editeur !== null && typeof brut.editeur.suggestions === 'boolean') base.editeur.suggestions = brut.editeur.suggestions;
  if (typeof brut.explorateur === 'object' && brut.explorateur !== null && typeof brut.explorateur.caches === 'boolean') base.explorateur.caches = brut.explorateur.caches;
  if (typeof brut.projets === 'object' && brut.projets !== null && !Array.isArray(brut.projets)) {
    for (const [nom, p] of Object.entries(brut.projets).slice(0, 500)) {
      if (p && nombreOk(p.ouvert) && p.ouvert >= 0) {
        definirProjet(base, nom, p.ouvert);
        if (typeof p.diagnostics === 'object' && p.diagnostics !== null) definirDiagnosticsProjet(base, nom, p.diagnostics);
        if (Array.isArray(p.deplies)) definirDeplies(base, nom, p.deplies);
      }
    }
  }
  if (typeof brut.fenetres === 'object' && brut.fenetres !== null) {
    for (const nom of FENETRES) {
      const f = brut.fenetres[nom];
      if (f && rectOk(f.rect) && typeof f.visible === 'boolean') {
        base.fenetres[nom] = { rect: [...f.rect], visible: f.visible };
      }
    }
  }
  return base;
}

export function charger(stockage = globalThis.localStorage) {
  try {
    const texte = stockage?.getItem(CLE);
    return assainir(texte ? JSON.parse(texte) : null);
  } catch {
    return reglagesParDefaut();
  }
}

/** Enregistre ; retourne false si le navigateur refuse (l'appli continue sans enregistrer). */
export function enregistrer(reglages, stockage = globalThis.localStorage) {
  try {
    stockage.setItem(CLE, JSON.stringify(reglages));
    return true;
  } catch {
    return false;
  }
}
