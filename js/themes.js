// Les trois thèmes figés de DevStation (comme la version lite) : Menthe, Minuit, Clair.
// Les couleurs viennent de la version native ; les nuances intermédiaires sont calculées.
// Les noms et descriptions sont dans les textes (textes-fr.js / textes-en.js), selon la langue.

/** Mélange deux couleurs [r, g, b] : `t` = 0 donne `a`, `t` = 1 donne `b`. */
export function mix(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

export const css = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

/** Complète un thème décrit par ses couleurs de base (même méthode que la version native). */
function build(id, sombre, s) {
  return {
    id, sombre,
    couleurs: {
      fond: s.fond,
      panneau: s.panneau,
      surface: s.surface,
      releve: s.releve ?? mix(s.surface, s.texte, 0.05),
      survol: s.survol ?? mix(s.surface, s.texte, 0.1),
      bordure: s.bordure,
      texte: s.texte,
      discret: s.discret,
      accent: s.accent,
      accentSombre: s.accentSombre ?? mix(s.fond, s.accent, sombre ? 0.25 : 0.18),
      bleu: s.bleu,
      jaune: s.jaune,
      danger: s.danger,
      fonction: s.fonction,
      type: s.type,
      attribut: s.attribut,
    },
  };
}

export const THEMES = [
  build('menthe', true, {
    fond: [16, 20, 27], panneau: [25, 31, 41], surface: [32, 40, 52], releve: [37, 46, 59],
    survol: [43, 55, 69], bordure: [47, 57, 71], texte: [229, 234, 241], discret: [148, 160, 177],
    accent: [107, 220, 183], accentSombre: [32, 66, 59], bleu: [133, 177, 255],
    jaune: [239, 196, 119], danger: [255, 145, 145], fonction: [232, 160, 106],
    type: [121, 214, 226], attribut: [196, 160, 255],
  }),
  build('minuit', true, {
    fond: [11, 16, 32], panneau: [17, 24, 46], surface: [24, 33, 62], bordure: [40, 53, 90],
    texte: [222, 229, 248], discret: [140, 154, 190], accent: [95, 155, 255], bleu: [150, 190, 255],
    jaune: [250, 208, 127], danger: [255, 138, 138], fonction: [255, 166, 112],
    type: [110, 220, 230], attribut: [190, 160, 255],
  }),
  build('clair', false, {
    fond: [244, 247, 250], panneau: [255, 255, 255], surface: [236, 241, 246], bordure: [206, 215, 226],
    texte: [28, 36, 48], discret: [88, 102, 122], accent: [10, 132, 98], bleu: [30, 90, 220],
    jaune: [150, 90, 0], danger: [194, 36, 36], fonction: [180, 80, 14],
    type: [0, 116, 138], attribut: [120, 60, 190],
  }),
];

export const THEME_PAR_DEFAUT = 'menthe';

export function trouverTheme(id) {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/** Luminance relative (WCAG) d'une couleur [r, g, b]. */
export function luminance([r, g, b]) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Rapport de contraste (WCAG) entre deux couleurs : 1 à 21. */
export function contraste(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Teinte (0 à 360°) d'une couleur [r, g, b]. */
export function teinte([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Teinte moyenne du logo (image violet, bleu, cyan) : sert de point de départ pour le teindre aux couleurs du thème. */
export const TEINTE_DU_LOGO = 221;

/** De combien de degrés tourner les couleurs du logo pour qu'elles suivent l'accent du thème (de -180 à 180). */
export function rotationLogo(accent) {
  return ((Math.round(teinte(accent) - TEINTE_DU_LOGO) + 540) % 360) - 180;
}

/** Le fond de la petite tuile derrière le logo sur les thèmes clairs : le néon ne se voit que sur du sombre. */
export const FOND_TUILE_LOGO = 'rgb(11, 16, 32)';

const NOMS_VARIABLES = {
  fond: '--fond', panneau: '--panneau', surface: '--surface', releve: '--releve', survol: '--survol',
  bordure: '--bordure', texte: '--texte', discret: '--discret', accent: '--accent',
  accentSombre: '--accent-sombre', bleu: '--bleu', jaune: '--jaune', danger: '--danger',
  fonction: '--fonction', type: '--type', attribut: '--attribut',
};

/** Applique un thème à un élément (variables CSS) et prévient le navigateur de son type. */
export function appliquerTheme(racine, theme) {
  for (const [cle, variable] of Object.entries(NOMS_VARIABLES)) {
    racine.style.setProperty(variable, css(theme.couleurs[cle]));
  }
  // Le logo (une image) est teinté par un filtre CSS qui suit l'accent du thème, avec un halo néon de la même couleur ;
  // sur un thème clair, il est posé sur une petite tuile sombre.
  racine.style.setProperty('--logo-teinte', `${rotationLogo(theme.couleurs.accent)}deg`);
  racine.style.setProperty('--logo-halo', css(theme.couleurs.accent));
  racine.style.setProperty('--logo-fond', theme.sombre ? 'transparent' : FOND_TUILE_LOGO);
  racine.style.setProperty('--logo-marge', theme.sombre ? '0px' : '3px 4px');
  racine.dataset.theme = theme.id;
  racine.style.colorScheme = theme.sombre ? 'dark' : 'light';
}
