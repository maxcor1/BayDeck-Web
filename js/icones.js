// Icônes dessinées en SVG (aucun caractère décoratif : ils s'affichent mal selon les polices).
const svg = (corps, taille = 16) =>
  `<svg viewBox="0 0 16 16" width="${taille}" height="${taille}" fill="none" stroke="currentColor" ` +
  `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${corps}</svg>`;

export const ICONES = {
  explorateur: svg('<path d="M1.75 4.25a1 1 0 0 1 1-1h3l1.5 1.75h5a1 1 0 0 1 1 1v5.75a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1Z"/>'),
  editeur: svg('<path d="m5.5 4.5-3.25 3.5 3.25 3.5M10.5 4.5l3.25 3.5-3.25 3.5M9 3.5 7 12.5"/>'),
  diagnostics: svg('<path d="M8 2 14.25 13h-12.5Z"/><path d="M8 6.25v3.25M8 11.5v.01"/>'),
  terminal: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="m4.5 6 2 1.75-2 1.75M8 10h3.25"/>'),
  apercu: svg('<path d="M1.5 8S4 3.75 8 3.75 14.5 8 14.5 8 12 12.25 8 12.25 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/>'),
  fermer: svg('<path d="m4 4 8 8M12 4l-8 8"/>', 14),
  reglages: svg('<circle cx="8" cy="8" r="2.25"/><path d="M8 1.5v1.75M8 12.75v1.75M1.5 8h1.75M12.75 8h1.75M3.4 3.4l1.25 1.25M11.35 11.35l1.25 1.25M12.6 3.4l-1.25 1.25M4.65 11.35 3.4 12.6"/>', 18),
  fichier: svg('<path d="M3.75 1.75h5l3.5 3.5v9h-8.5Z"/><path d="M8.75 1.75v3.5h3.5"/>'),
  dossier: svg('<path d="M1.75 4.25a1 1 0 0 1 1-1h3l1.5 1.75h5a1 1 0 0 1 1 1v5.75a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1Z"/>'),
  dossierOuvert: svg('<path d="M1.75 12.75v-8.5a1 1 0 0 1 1-1h3l1.5 1.75h5a1 1 0 0 1 1 1V7"/><path d="m1.75 12.75 1.9-5a1 1 0 0 1 .93-.65h9.17a.6.6 0 0 1 .57.8l-1.7 4.9a1 1 0 0 1-.95.7Z"/>'),
  fleche: svg('<path d="m6 3.75 4.25 4.25L6 12.25"/>', 12),
  nouveauFichier: svg('<path d="M3.75 1.75h5l3.5 3.5v9h-8.5Z"/><path d="M8 8v4M6 10h4"/>'),
  nouveauDossier: svg('<path d="M1.75 4.25a1 1 0 0 1 1-1h3l1.5 1.75h5a1 1 0 0 1 1 1v5.75a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1Z"/><path d="M8 7.5v3.5M6.25 9.25h3.5"/>'),
  renommer: svg('<path d="m10.5 2.5 3 3-8 8H2.5v-3Z"/><path d="m9 4 3 3"/>'),
  supprimer: svg('<path d="M2.5 4.25h11M6.25 4.25V2.5h3.5v1.75M4 4.25l.6 9h6.8l.6-9M6.5 7v4M9.5 7v4"/>'),
  importer: svg('<path d="M8 10.5v-8M5 5.5l3-3 3 3M2.5 10v3.25h11V10"/>'),
  exporter: svg('<path d="M8 2.5v8M5 7.5l3 3 3-3M2.5 10v3.25h11V10"/>'),
  aimant: svg('<path d="M3.5 2.5v6a4.5 4.5 0 0 0 9 0v-6"/><path d="M3.5 5h2.75M9.75 5h2.75" stroke-width="2.4"/>', 18),
};
