// Les six fenêtres de DevStation et les dispositions prêtes à l'emploi (les mêmes que la version
// lite ; leurs noms sont dans les textes). Une disposition donne, pour chaque fenêtre, sa position et sa taille en FRACTIONS de
// l'espace de travail [x, y, largeur, hauteur] : elle suit donc la taille de la page.

export const FENETRES = ['explorateur', 'editeur', 'diagnostics', 'terminal', 'apercu', 'git'];

const MASQUEE = [0, 0, 0, 0];
// La fenêtre Git est fermée dans toutes les dispositions ; elle s'ouvre au centre, grande, par-dessus le reste.
const GIT = [[0.2, 0.1, 0.6, 0.8], false];

/** Chaque fenêtre : [rectangle, visible]. */
export const DISPOSITIONS = [
  {
    id: 'defaut',
    fenetres: {
      explorateur: [[0, 0, 0.16, 0.78], true],
      editeur: [[0.16, 0, 0.53, 0.78], true],
      diagnostics: [[0.69, 0, 0.31, 0.49], true],
      apercu: [[0.69, 0.49, 0.31, 0.51], true],
      terminal: [[0, 0.78, 0.69, 0.22], true],
      git: GIT,
    },
  },
  {
    id: 'concentration',
    fenetres: {
      explorateur: [[0, 0, 0.17, 0.76], true],
      editeur: [[0.17, 0, 0.83, 0.76], true],
      terminal: [[0, 0.76, 1, 0.24], true],
      diagnostics: [[0.69, 0, 0.31, 0.49], false],
      apercu: [[0.69, 0.49, 0.31, 0.51], false],
      git: GIT,
    },
  },
  {
    id: 'web',
    fenetres: {
      explorateur: [[0, 0, 0.16, 0.74], true],
      editeur: [[0.16, 0, 0.39, 0.74], true],
      apercu: [[0.55, 0, 0.45, 0.74], true],
      terminal: [[0, 0.74, 0.55, 0.26], true],
      diagnostics: [[0.55, 0.74, 0.45, 0.26], true],
      git: GIT,
    },
  },
  {
    id: 'terminal',
    fenetres: {
      explorateur: [[0, 0, 0.17, 0.52], true],
      editeur: [[0.17, 0, 0.53, 0.52], true],
      diagnostics: [[0.7, 0, 0.3, 0.52], true],
      terminal: [[0, 0.52, 1, 0.48], true],
      apercu: [[0.69, 0.49, 0.31, 0.51], false],
      git: GIT,
    },
  },
  {
    id: 'editeur-apercu',
    fenetres: {
      editeur: [[0, 0, 0.5, 1], true],
      apercu: [[0.5, 0, 0.5, 1], true],
      explorateur: [[0, 0, 0.16, 0.78], false],
      terminal: [[0, 0.78, 0.69, 0.22], false],
      diagnostics: [[0.69, 0, 0.31, 0.49], false],
      git: GIT,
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
