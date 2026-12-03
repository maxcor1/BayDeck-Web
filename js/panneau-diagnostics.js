// La fenêtre « Diagnostics » : la liste des problèmes du fichier ouvert dans l'éditeur, avec ce qui ne va
// pas, où, la ligne concernée et un conseil. Cliquer sur un problème y amène l'éditeur (c'est tout : aucune
// correction automatique, l'utilisateur corrige lui-même).

import { ICONES } from './icones.js';
import { T } from './textes.js';
import { MAX_DIAGNOSTICS } from './diagnostics.js';

const D = T.diagnostics;

function el(balise, classe, texte) {
  const e = document.createElement(balise);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** @param {object} api { aller(chemin, d, f), avertissementsAffiches(), basculerAvertissements() } */
export function creerPanneauDiagnostics(racine, api) {
  racine.replaceChildren();
  racine.classList.add('sans-marge');
  const panneau = el('div', 'diagnostics');
  racine.append(panneau);
  /** Le problème demandé depuis la marge de l'éditeur : mis en valeur, et montré une seule fois. */
  let enValeur = null;
  let dernierEtat = null;

  function message(icone, texte, classe = '') {
    const m = el('div', `diagnostics-message ${classe}`.trim());
    const i = el('span', 'diagnostics-icone');
    i.innerHTML = icone;
    m.append(i, el('span', '', texte));
    return m;
  }

  /** @param etat  ce que retourne `editeur.etatDiagnostics()` (ou null : aucun éditeur) */
  function afficher(etat) {
    dernierEtat = etat;
    if (enValeur && etat?.chemin !== enValeur.chemin) enValeur = null;
    panneau.replaceChildren();
    panneau.dataset.mode = etat?.mode ?? 'aucun';
    if (!etat || etat.mode === 'aucun') { panneau.append(el('p', 'diagnostics-vide', D.ouvreUnFichier)); return; }
    if (etat.mode === 'desactivee') { panneau.append(el('p', 'diagnostics-vide', D.listeDesactivee)); return; }
    if (etat.mode === 'non-texte') { panneau.append(el('p', 'diagnostics-vide', D.nonTexte)); return; }
    if (etat.mode === 'non-analyse') { panneau.append(el('p', 'diagnostics-vide', D.nonAnalyse)); return; }
    const erreurs = etat.diags.filter((p) => p.severite === 'erreur');
    const avertissements = etat.diags.filter((p) => p.severite !== 'erreur');
    if (etat.mode === 'ok') {
      panneau.append(message(ICONES.coche, D.aucunProbleme, 'ok'));
      return;
    }
    const entete = el('div', 'diagnostics-entete');
    entete.append(el('strong', '', etat.nom), el('span', '', D.resume(erreurs.length, avertissements.length)));
    panneau.append(entete);

    /** Une ligne de la liste : un bouton pour une erreur (un clic amène à la ligne), un simple bloc pour un avertissement. */
    function ligne(p, cliquable) {
      const li = el('li', '');
      const b = el(cliquable ? 'button' : 'div', `diagnostic ${p.severite}`);
      if (cliquable) { b.type = 'button'; b.title = D.aller(p.ligne, p.colonne); b.addEventListener('click', () => api.aller(etat.chemin, p.d, p.f)); }
      b.dataset.code = p.code;
      if (enValeur && enValeur.ligne === p.ligne) {
        b.classList.add('en-valeur');
        if (enValeur.defiler) { enValeur.defiler = false; queueMicrotask(() => b.scrollIntoView({ block: 'center' })); }
      }
      const icone = el('span', 'diagnostics-icone');
      icone.innerHTML = ICONES.diagnostics;
      icone.setAttribute('role', 'img');
      icone.setAttribute('aria-label', p.severite === 'erreur' ? D.erreur : D.avertissement);
      const corps = el('span', 'diagnostic-corps');
      const texte = etat.ligne(p.ligne).trim();
      corps.append(
        el('span', 'diagnostic-message', (D.messages[p.code] ?? (() => p.code))(p.params)),
        el('span', 'diagnostic-position', `${D.position(p.ligne, p.colonne)}  ·  ${D.origine}`),
      );
      if (texte !== '') corps.append(el('code', 'diagnostic-ligne', texte.length > 110 ? `${texte.slice(0, 110)}…` : texte));
      const conseil = D.conseils[p.code]?.(p.params);
      if (conseil) corps.append(el('span', 'diagnostic-conseil', D.conseil(conseil)));
      b.append(icone, corps);
      li.append(b);
      return li;
    }

    const sectionE = el('section', 'diagnostics-section');
    sectionE.dataset.categorie = 'erreurs';
    if (erreurs.length > 0) {
      sectionE.append(el('h3', 'diagnostics-titre', D.sectionErreurs(erreurs.length)));
      const liste = el('ul', 'diagnostics-liste');
      liste.setAttribute('aria-label', D.liste);
      for (const p of erreurs) liste.append(ligne(p, true));
      sectionE.append(liste);
    } else sectionE.append(message(ICONES.coche, D.aucuneErreur, 'ok'));
    panneau.append(sectionE);

    // Les avertissements forment une catégorie à part, que l'on peut masquer sans masquer les erreurs.
    if (avertissements.length > 0) {
      const affiches = api.avertissementsAffiches();
      const sectionA = el('section', 'diagnostics-section');
      sectionA.dataset.categorie = 'avertissements';
      const titre = el('button', 'diagnostics-titre basculer');
      titre.type = 'button';
      titre.setAttribute('aria-expanded', String(affiches));
      titre.title = affiches ? D.masquerAvertissements : D.afficherAvertissements;
      titre.append(el('span', 'fleche', ''), document.createTextNode(D.sectionAvertissements(avertissements.length)));
      titre.firstChild.innerHTML = ICONES.fleche;
      titre.addEventListener('click', () => api.basculerAvertissements());
      sectionA.append(titre);
      if (affiches) {
        const liste = el('ul', 'diagnostics-liste');
        for (const p of avertissements) liste.append(ligne(p, false));
        sectionA.append(liste);
      }
      panneau.append(sectionA);
    }
    if (etat.diags.length >= MAX_DIAGNOSTICS) panneau.append(el('p', 'diagnostics-limite', D.tropDeProblemes(MAX_DIAGNOSTICS)));
  }

  /** Met en valeur le problème d'une ligne (clic sur sa marque dans l'éditeur) et le fait défiler dans la liste. */
  function mettreEnValeur(chemin, ligne) {
    enValeur = { chemin, ligne, defiler: true };
    afficher(dernierEtat);
  }

  afficher(null);
  return { afficher, mettreEnValeur };
}
