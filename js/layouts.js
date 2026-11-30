// Les cinq fenêtres de DevStation et les dispositions prêtes à l'emploi (les mêmes que la version
// lite). Une disposition donne, pour chaque fenêtre, sa position et sa taille en FRACTIONS de
// l'espace de travail [x, y, largeur, hauteur] : elle suit donc la taille de la page.

export const FENETRES = ['explorateur', 'editeur', 'diagnostics', 'terminal', 'apercu'];

const MASQUEE = [0, 0, 0, 0];

/** Chaque fenêtre : [rectangle, visible]. */
export const DISPOSITIONS = [
  {
    id: 'defaut', nom: 'Par défaut',
    description: "L'agencement de départ : explorateur, éditeur, diagnostics, aperçu et terminal.",
    fenetres: {
      explorateur: [[0, 0, 0.16, 0.78], true],
      editeur: [[0.16, 0, 0.53, 0.78], true],
      diagnostics: [[0.69, 0, 0.31, 0.49], true],
      apercu: [[0.69, 0.49, 0.31, 0.51], true],
      terminal: [[0, 0.78, 0.69, 0.22], true],
    },
  },
  {
    id: 'concentration', nom: 'Concentration',
    description: "Un grand éditeur avec l'explorateur et le terminal ; aperçu et diagnostics masqués.",
    fenetres: {
      explorateur: [[0, 0, 0.17, 0.76], true],
      editeur: [[0.17, 0, 0.83, 0.76], true],
      terminal: [[0, 0.76, 1, 0.24], true],
      diagnostics: [[0.69, 0, 0.31, 0.49], false],
      apercu: [[0.69, 0.49, 0.31, 0.51], false],
    },
  },
  {
    id: 'web', nom: 'Web',
    description: "L'éditeur et un grand aperçu côte à côte, terminal et diagnostics en bas.",
    fenetres: {
      explorateur: [[0, 0, 0.16, 0.74], true],
      editeur: [[0.16, 0, 0.39, 0.74], true],
      apercu: [[0.55, 0, 0.45, 0.74], true],
      terminal: [[0, 0.74, 0.55, 0.26], true],
      diagnostics: [[0.55, 0.74, 0.45, 0.26], true],
    },
  },
  {
    id: 'terminal', nom: 'Terminal étendu',
    description: 'Un terminal sur toute la largeur en bas, pour les commandes et les journaux.',
    fenetres: {
      explorateur: [[0, 0, 0.17, 0.52], true],
      editeur: [[0.17, 0, 0.53, 0.52], true],
      diagnostics: [[0.7, 0, 0.3, 0.52], true],
      terminal: [[0, 0.52, 1, 0.48], true],
      apercu: [[0.69, 0.49, 0.31, 0.51], false],
    },
  },
  {
    id: 'editeur-apercu', nom: 'Éditeur et aperçu',
    description: 'Deux grandes fenêtres : le code à gauche, le résultat en direct à droite.',
    fenetres: {
      editeur: [[0, 0, 0.5, 1], true],
      apercu: [[0.5, 0, 0.5, 1], true],
      explorateur: [[0, 0, 0.16, 0.78], false],
      terminal: [[0, 0.78, 0.69, 0.22], false],
      diagnostics: [[0.69, 0, 0.31, 0.49], false],
    },
  },
];

export const DISPOSITION_PAR_DEFAUT = 'defaut';

export function trouverDisposition(id) {
  return DISPOSITIONS.find((d) => d.id === id) ?? DISPOSITIONS[0];
}

/** État des fenêtres d'une disposition : { fenetre: { rect: [x, y, w, h], visible } }. */
export function etatDeDisposition(id) {
  const disposition = trouverDisposition(id);
  const etat = {};
  for (const nom of FENETRES) {
    const [rect, visible] = disposition.fenetres[nom] ?? [MASQUEE, false];
    etat[nom] = { rect: [...rect], visible };
  }
  return etat;
}
