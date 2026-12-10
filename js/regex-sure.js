// Repère les expressions régulières qui peuvent figer l'onglet : le moteur de JavaScript revient en arrière sans limite, et un calcul de
// ce genre ne s'interrompt pas (pas de Ctrl+C possible). Les vrais `grep`, `sed`, `awk` n'ont pas ce défaut ; ici on REFUSE le motif plutôt
// que de bloquer la page (audit du 10 décembre 2026 : `grep -E "(a+)+$"` sur une ligne de 100 caractères ne répondait plus en 25 s).
//
// Ce que l'on repère (sur le texte de l'expression JavaScript) :
//   1. une répétition illimitée (`*`, `+`, `{n,}`) appliquée à un groupe qui en contient déjà une : `(a+)+`, `(\w+\s*)*`, `(a*)*b`, `(.*a){9,}` ;
//   2. une répétition illimitée appliquée à un groupe aux branches qui peuvent commencer pareil : `(a|a)*`, `(a|ab)+`, `(\d+|\w)*`.
// Limite connue : une suite de plusieurs `.*` (temps polynomial) n'est pas repérée ; elle ne devient lente que sur de très longues lignes.

const SANS_FIN = new Set(['*', '+']);

/** Début possible d'une branche : un caractère précis, ou « * » quand il peut s'agir de presque n'importe quoi (`.`, classe, `\w`, groupe…). */
function debutDeBranche(source, i) {
  const c = source[i];
  if (c === undefined || c === '|' || c === ')') return ''; // branche vide
  if (c === '\\') { const d = source[i + 1]; return /[dDwWsSbB0-9kpP]/.test(d ?? '') ? '*' : `\\${d}`; }
  if (c === '.' || c === '[' || c === '(') return '*';
  return c;
}

/** Longueur du quantificateur qui commence en `i` (0 s'il n'y en a pas) et s'il est sans limite. */
function quantificateur(source, i) {
  const c = source[i];
  let longueur = 0; let illimite = false;
  if (SANS_FIN.has(c)) { longueur = 1; illimite = true; }
  else if (c === '?') longueur = 1;
  else if (c === '{') {
    const m = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(i, i + 24));
    if (m) { longueur = m[0].length; illimite = m[2] !== undefined && m[3] === ''; }
  }
  if (longueur > 0 && (source[i + longueur] === '?' || source[i + longueur] === '+')) longueur++; // paresseux
  return { longueur, illimite };
}

/**
 * @param {string} source  le texte d'une expression régulière JavaScript (`RegExp.source`)
 * @returns {boolean} vrai si elle risque un temps de calcul exponentiel
 */
export function risqueDeBlocage(source) {
  const pile = [{ illimite: false, debuts: [], debutCourant: true }];
  let i = 0;
  const haut = () => pile[pile.length - 1];
  const noterDebut = (t) => { const h = haut(); if (h.debutCourant) { h.debuts.push(t); h.debutCourant = false; } };
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') { // un caractère échappé = un atome
      noterDebut(debutDeBranche(source, i));
      i += 2;
    } else if (c === '[') { // une classe = un atome
      noterDebut('*');
      i++;
      if (source[i] === '^') i++;
      if (source[i] === ']') i++;
      while (i < source.length && source[i] !== ']') i += source[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '(') {
      noterDebut('*');
      const m = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>)/.exec(source.slice(i, i + 40));
      i += m ? m[0].length : 1;
      pile.push({ illimite: false, debuts: [], debutCourant: true });
      continue;
    } else if (c === ')') {
      if (pile.length === 1) { i++; continue; } // parenthèse fermante isolée : le moteur la refusera
      const g = pile.pop();
      i++;
      const q = quantificateur(source, i);
      i += q.longueur;
      const doublons = new Set(g.debuts).size !== g.debuts.length || (g.debuts.length > 1 && g.debuts.includes('*'));
      if (q.illimite && (g.illimite || doublons)) return true;
      haut().illimite ||= g.illimite || q.illimite;
      continue;
    } else if (c === '|') {
      haut().debutCourant = true;
      i++;
      continue;
    } else if (c === '^' || c === '$') {
      i++;
      continue;
    } else {
      noterDebut(c === '.' ? '*' : c);
      i++;
    }
    // un atome vient d'être lu : son quantificateur éventuel
    const q = quantificateur(source, i);
    i += q.longueur;
    if (q.illimite) haut().illimite = true;
  }
  return false;
}
