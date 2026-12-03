// Fonctions pures du terminal : lecture des séquences de couleur ANSI (SGR) dans la sortie des commandes, détection des liens
// et des occurrences d'une recherche. Aucune page web ici : testé avec `node --test`. La sortie reste du TEXTE : l'interface
// la dessine par `textContent`, jamais comme du HTML.

/** Le style de départ : rien de particulier. `fg` / `bg` : un numéro de couleur (0 à 15), un texte « rgb(r, g, b) » ou null. */
export const STYLE_VIDE = Object.freeze({ fg: null, bg: null, gras: false, faible: false, souligne: false, inverse: false });

// Une séquence d'échappement : CSI (« ESC [ … lettre »), OSC (« ESC ] … BEL »), ou « ESC » + un signe.
const SEQUENCE = /\u001b\[([0-9;:?]*)[ -/]*([@-~])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()][A-Za-z0-9]|\u001b[^[\]()]/g;

/** La couleur d'un numéro de la palette à 256 couleurs : 0 à 15 gardés tels quels, le reste en « rgb(…) ». */
export function couleur256(n) {
  if (n < 16) return n;
  if (n >= 232) { const v = 8 + (n - 232) * 10; return `rgb(${v}, ${v}, ${v})`; }
  const i = n - 16; const niveau = (x) => (x === 0 ? 0 : 55 + x * 40);
  return `rgb(${niveau(Math.floor(i / 36))}, ${niveau(Math.floor(i / 6) % 6)}, ${niveau(i % 6)})`;
}

/** Applique les paramètres d'une séquence « ESC [ … m » à un style (retourne un nouveau style). */
export function appliquerSgr(style, parametres) {
  const s = { ...style };
  const p = parametres === '' ? [0] : parametres.replace(/:/g, ';').split(';').map((x) => (x === '' ? 0 : Number(x)));
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (!Number.isFinite(c)) continue;
    if (c === 0) Object.assign(s, STYLE_VIDE);
    else if (c === 1) s.gras = true;
    else if (c === 2) s.faible = true;
    else if (c === 22) { s.gras = false; s.faible = false; }
    else if (c === 4) s.souligne = true;
    else if (c === 24) s.souligne = false;
    else if (c === 7) s.inverse = true;
    else if (c === 27) s.inverse = false;
    else if (c >= 30 && c <= 37) s.fg = c - 30;
    else if (c >= 90 && c <= 97) s.fg = c - 90 + 8;
    else if (c === 39) s.fg = null;
    else if (c >= 40 && c <= 47) s.bg = c - 40;
    else if (c >= 100 && c <= 107) s.bg = c - 100 + 8;
    else if (c === 49) s.bg = null;
    else if (c === 38 || c === 48) {
      let v = null;
      if (p[i + 1] === 5 && Number.isFinite(p[i + 2])) { v = couleur256(Math.max(0, Math.min(255, p[i + 2]))); i += 2; }
      else if (p[i + 1] === 2 && [p[i + 2], p[i + 3], p[i + 4]].every(Number.isFinite)) { v = `rgb(${[p[i + 2], p[i + 3], p[i + 4]].map((x) => Math.max(0, Math.min(255, x))).join(', ')})`; i += 4; }
      if (v !== null) { if (c === 38) s.fg = v; else s.bg = v; }
    }
  }
  return s;
}

/**
 * Découpe un texte en morceaux de même style. Les séquences de couleur changent le style ; les autres séquences
 * d'échappement sont retirées (curseur, effacement… : il n'y a pas d'écran à piloter). `\r\n` devient `\n`, les `\r` seuls
 * et les autres signes de contrôle (sauf retour à la ligne et tabulation) sont retirés.
 * @returns {{ morceaux: Array<{ texte: string, style: object }>, style: object }}  le style à reprendre pour la suite
 */
export function analyserAnsi(texte, styleDepart = STYLE_VIDE) {
  const morceaux = [];
  let style = styleDepart;
  let i = 0;
  const nettoyer = (t) => t.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  const ajouter = (t) => { const n = nettoyer(t); if (n !== '') morceaux.push({ texte: n, style }); };
  if (!texte.includes('\u001b')) { ajouter(texte); return { morceaux, style }; }
  SEQUENCE.lastIndex = 0;
  let m;
  while ((m = SEQUENCE.exec(texte)) !== null) {
    ajouter(texte.slice(i, m.index));
    if (m[2] === 'm') style = appliquerSgr(style, m[1]);
    i = m.index + m[0].length;
  }
  ajouter(texte.slice(i));
  return { morceaux, style };
}

/**
 * Les classes CSS (et la couleur en ligne pour les couleurs hors palette) d'un style.
 * @returns {{ classes: string[], couleur: string|null, fond: string|null }}
 */
export function presentation(style) {
  const classes = [];
  let { fg, bg } = style;
  if (style.inverse) {
    [fg, bg] = [bg, fg];
    if (fg === null) classes.push('ansi-inverse-texte');
    if (bg === null) classes.push('ansi-inverse-fond');
  }
  let couleur = null; let fond = null;
  if (typeof fg === 'number') classes.push(`ansi-fg-${fg}`); else if (typeof fg === 'string') couleur = fg;
  if (typeof bg === 'number') classes.push(`ansi-bg-${bg}`); else if (typeof bg === 'string') fond = bg;
  if (style.gras) classes.push('ansi-gras');
  if (style.faible) classes.push('ansi-faible');
  if (style.souligne) classes.push('ansi-souligne');
  return { classes, couleur, fond };
}

/** Les adresses http(s) d'un texte : [{ debut, fin, url }] (sans ponctuation finale ni parenthèse ou guillemet fermant). */
export function trouverLiens(texte) {
  const liens = [];
  const re = /https?:\/\/[^\s"'<>`)\]}]+/g;
  let m;
  while ((m = re.exec(texte)) !== null) {
    let fin = m.index + m[0].length;
    while (fin > m.index && '.,;:!?'.includes(texte[fin - 1])) fin--;
    if (fin - m.index > 8 /* plus long que le préfixe seul */) liens.push({ debut: m.index, fin, url: texte.slice(m.index, fin) });
  }
  return liens;
}

export const MAX_OCCURRENCES = 2000;

/** Les positions de début des occurrences de `requete` dans `texte`, sans tenir compte de la casse (2 000 au plus). */
export function trouverOccurrences(texte, requete) {
  if (requete === '') return [];
  let t = texte.toLowerCase(); let q = requete.toLowerCase();
  if (t.length !== texte.length) { t = texte; q = requete; } // certaines lettres changent de longueur en minuscules : recherche exacte
  const positions = [];
  for (let i = t.indexOf(q); i >= 0 && positions.length < MAX_OCCURRENCES; i = t.indexOf(q, i + q.length)) positions.push(i);
  return positions;
}
