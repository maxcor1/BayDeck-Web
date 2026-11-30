// Tous les textes de l'interface, en français pour l'instant. Regroupés ici pour être traduits
// ensuite (la version native propose 15 langues).
export const T = {
  fenetres: {
    explorateur: 'Explorateur', editeur: 'Éditeur', diagnostics: 'Diagnostics',
    terminal: 'Terminal', apercu: 'Aperçu',
  },
  bientot: {
    explorateur: "L'explorateur et le disque virtuel arrivent à l'étape 2.",
    editeur: "L'éditeur arrive à l'étape 3.",
    diagnostics: 'Les diagnostics arrivent à l\'étape 4.',
    terminal: 'Le terminal simulé arrive à l\'étape 6.',
    apercu: "L'aperçu arrive à l'étape 5.",
  },
  fermerFenetre: (nom) => `Fermer la fenêtre ${nom}`,
  deplacerFenetre: (nom) => `Fenêtre ${nom} : glisse la barre de titre pour la déplacer (ou les flèches du clavier)`,
  aimantOn: 'Aimantation des fenêtres : activée (cliquer pour la désactiver)',
  aimantOff: 'Aimantation des fenêtres : désactivée (cliquer pour l\'activer)',
  reglages: 'Réglages',
  fermerReglages: 'Fermer les réglages',
  sections: { disposition: 'Disposition', themes: 'Thèmes', aide: 'Aide' },
  disposition: {
    titre: 'Disposition',
    intro: 'Clique sur une disposition pour l’appliquer.',
    pretes: 'DISPOSITIONS',
    pretesALemploi: 'Prête à l’emploi',
    bordures: 'Bordures',
    borduresAide: 'Affiche ou retire la bordure de toutes les fenêtres.',
    actuelle: 'Actuelle',
  },
  themes: {
    titre: 'Thèmes',
    intro: 'Un thème change toutes les couleurs. Clique sur un thème pour l’appliquer.',
    actuel: 'Actuel',
  },
  aide: {
    titre: 'Aide',
    paragraphes: [
      "DevStation web fonctionne entièrement dans ton navigateur : rien n'est envoyé nulle part.",
      'Glisse la barre de titre d’une fenêtre pour la déplacer, ses bords pour la redimensionner. Au clavier : flèches pour déplacer, Ctrl + flèches pour redimensionner (Maj pour aller plus vite).',
      'Le bouton aimant colle les fenêtres entre elles et aux bords quand tu les déplaces.',
      'Les boutons de la barre du haut ouvrent ou ferment chaque fenêtre.',
      'Tes réglages sont gardés dans ce navigateur, sur cet ordinateur.',
    ],
  },
};
