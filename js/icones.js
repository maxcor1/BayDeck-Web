import { LOGO_PNG } from './logo-donnees.js';

// Icônes dessinées en SVG (aucun caractère décoratif : ils s'affichent mal selon les polices).
const svg = (corps, taille = 16) =>
  `<svg viewBox="0 0 16 16" width="${taille}" height="${taille}" fill="none" stroke="currentColor" ` +
  `stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${corps}</svg>`;

export const ICONES = {
  explorateur: svg('<path d="M1.75 4.25a1 1 0 0 1 1-1h3l1.5 1.75h5a1 1 0 0 1 1 1v5.75a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1Z"/>'),
  editeur: svg('<path d="m5.5 4.5-3.25 3.5 3.25 3.5M10.5 4.5l3.25 3.5-3.25 3.5M9 3.5 7 12.5"/>'),
  diagnostics: svg('<path d="M8 2 14.25 13h-12.5Z"/><path d="M8 6.25v3.25M8 11.5v.01"/>'),
  terminal: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="m4.5 6 2 1.75-2 1.75M8 10h3.25"/>'),
  git: svg('<circle cx="4.5" cy="3.75" r="1.5"/><circle cx="4.5" cy="12.25" r="1.5"/><circle cx="11.5" cy="6.5" r="1.5"/><path d="M4.5 5.25v5.5M11.5 8c0 2.25-2.25 3.25-5.5 3.9"/>'),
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
  cote: svg('<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1"/><path d="M8 2.75v10.5"/>'),
  externe: svg('<path d="M9.5 2.5h4v4M13.5 2.5l-6 6M6.5 3.5h-3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3"/>'),
  recharger: svg('<path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71"/><path d="M13.25 2.75v3h-3"/>'),
  chercher: svg('<circle cx="6.75" cy="6.75" r="4.25"/><path d="m10 10 4 4"/>'),
  haut: svg('<path d="m4 10 4-4 4 4"/>', 14),
  bas: svg('<path d="m4 6 4 4 4-4"/>', 14),
  point: svg('<circle cx="8" cy="8" r="3.2" fill="currentColor" stroke="none"/>', 12),
  coche: svg('<path d="m3.5 8.5 3 3 6-7"/>', 14),
  plus: svg('<path d="M8 3v10M3 8h10"/>', 14),
  globe: svg('<circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c-2 2-2.75 4-2.75 6.25S6 12.25 8 14.25c2-2 2.75-4 2.75-6.25S10 3.75 8 1.75Z"/>', 18),
  plus3: svg('<circle cx="3.5" cy="8" r="1" fill="currentColor"/><circle cx="8" cy="8" r="1" fill="currentColor"/><circle cx="12.5" cy="8" r="1" fill="currentColor"/>', 18),
  // Le logo : une image (voir icones/logo.png), teintée par le thème (variables --logo-* posées par appliquerTheme).
  logo: `<img class="logo-marque" src="${LOGO_PNG}" width="192" height="143" alt="" aria-hidden="true" draggable="false">`,
  // un aimant en fer à cheval : le U (atténué) et ses deux pôles (les bouts, pleins) séparés du corps par un petit vide
  aimant: svg('<path d="M4.25 6.25v2.25a3.75 3.75 0 0 0 7.5 0V6.25" stroke-width="3.2" stroke-linecap="butt" opacity=".5"/><path d="M4.25 1.5v3.25M11.75 1.5v3.25" stroke-width="3.2" stroke-linecap="butt"/>', 20),
};

// Icônes de fichier par type : le même feuillet, avec un petit signe dessiné dedans (la couleur est donnée par la classe CSS « t-genre »).
const FEUILLET = '<path d="M3.75 1.75h5l3.5 3.5v9h-8.5Z"/><path d="M8.75 1.75v3.5h3.5"/>';
const MARQUES = {
  html: '<path d="m6.4 8.6-1.4 1.65 1.4 1.65M9.6 8.6l1.4 1.65-1.4 1.65"/>',
  css: '<path d="M6.6 8.3v4M9.4 8.3v4M5.6 9.4h4.8M5.6 11.2h4.8"/>',
  js: '<path d="M9.6 8v3.3a1.1 1.1 0 0 1-2.2 0"/>',
  json: '<path d="M7 8.2c-.9 0-1 .5-1 1v.6c0 .4-.3.7-.8.7.5 0 .8.3.8.7v.6c0 .5.1 1 1 1M9 8.2c.9 0 1 .5 1 1v.6c0 .4.3.7.8.7-.5 0-.8.3-.8.7v.6c0 .5-.1 1-1 1"/>',
  md: '<path d="M5.3 12V8.4l1.5 1.8 1.5-1.8V12M10.7 8.4v3.4m-1.1-1.1 1.1 1.1 1.1-1.1"/>',
  image: '<path d="m5 12.3 2-2.4 1.5 1.7 1-1 1.6 1.7"/><circle cx="6.2" cy="8.7" r=".5"/>',
  texte: '<path d="M5.6 9h4.8M5.6 11h3.4"/>',
  python: '<path d="M6 8.5h3a1 1 0 0 1 1 1v.5H6.5a1 1 0 0 0-1 1v.5a1 1 0 0 0 1 1H10"/>',
  shell: '<path d="m5.8 8.8 1.8 1.5-1.8 1.5M8.6 12h2.2"/>',
};
const EXTENSIONS = {
  html: 'html', htm: 'html', css: 'css', scss: 'css', sass: 'css', less: 'css',
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js',
  json: 'json', jsonc: 'json', md: 'md', markdown: 'md',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image', webp: 'image', ico: 'image', bmp: 'image',
  txt: 'texte', log: 'texte', csv: 'texte', py: 'python', sh: 'shell', bash: 'shell',
};

/** L'icône d'un fichier d'après son nom : { svg, genre } (genre : html, css, js, json, md, image, texte, python, shell ou « autre »). */
export function iconeFichier(nom) {
  const point = nom.lastIndexOf('.');
  const genre = point > 0 ? (EXTENSIONS[nom.slice(point + 1).toLowerCase()] ?? 'autre') : 'autre';
  return { svg: svg(FEUILLET + (MARQUES[genre] ?? '')), genre };
}
