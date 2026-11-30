// Les suggestions de code pendant la saisie, SANS intelligence artificielle : de simples listes (mots-clés,
// balises, propriétés…) et les mots déjà présents dans le fichier. Fonctions pures, testées avec `node --test`.
//
// `proposer(texte, position, langue, jetons)` retourne null (rien à proposer) ou
//   { de, a, liste: [{ texte, genre }] } : `texte` remplace texte[de, a) (le début du mot déjà tapé).

export const MAX_SUGGESTIONS = 8;
export const MIN_LETTRES = 2;

const mots = (s) => s.split(/\s+/).filter(Boolean);

// ----------------------------------------------------------------------------------------- JavaScript
const JS_MOTS_CLES = mots(`async await break case catch class const continue debugger default delete do else export extends
  finally for from function if import in instanceof let new of return static super switch this throw try typeof var void
  while with yield true false null undefined`);
const JS_GLOBAUX = mots(`console document window Math JSON Object Array String Number Boolean Date RegExp Map Set WeakMap WeakSet
  Promise Symbol BigInt Error TypeError RangeError Intl URL URLSearchParams FormData Blob File FileReader fetch setTimeout
  setInterval clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame localStorage sessionStorage navigator
  location history alert confirm prompt parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent structuredClone
  queueMicrotask globalThis addEventListener removeEventListener indexedDB crypto performance`);
const MEMBRES = {
  console: mots('log error warn info debug table dir time timeEnd assert count group groupEnd trace clear'),
  Math: mots('abs ceil floor round trunc max min pow sqrt cbrt random sign sin cos tan atan atan2 log log2 log10 exp hypot PI E'),
  JSON: mots('parse stringify'),
  Object: mots('keys values entries assign freeze isFrozen create defineProperty getPrototypeOf fromEntries hasOwn is'),
  Array: mots('isArray from of'),
  Number: mots('isInteger isFinite isNaN isSafeInteger parseFloat parseInt MAX_SAFE_INTEGER MIN_SAFE_INTEGER EPSILON'),
  Promise: mots('all allSettled any race resolve reject'),
  Date: mots('now parse UTC'),
  String: mots('fromCharCode fromCodePoint raw'),
  document: mots(`getElementById getElementsByClassName getElementsByTagName querySelector querySelectorAll createElement
    createTextNode createDocumentFragment addEventListener removeEventListener body head title documentElement activeElement
    readyState cookie referrer`),
  window: mots('addEventListener removeEventListener setTimeout setInterval innerWidth innerHeight location history localStorage open close alert'),
  localStorage: mots('getItem setItem removeItem clear key length'),
  sessionStorage: mots('getItem setItem removeItem clear key length'),
  location: mots('href hash search pathname origin host reload assign replace'),
};
const JS_MEMBRES_COMMUNS = mots(`map filter forEach reduce find findIndex some every includes indexOf lastIndexOf push pop shift unshift
  slice splice concat join sort reverse flat flatMap fill keys values entries length split trim trimStart trimEnd replace replaceAll
  match startsWith endsWith padStart padEnd toLowerCase toUpperCase toString charAt charCodeAt substring at repeat then catch
  finally add delete has get set clear size append remove classList style textContent innerHTML dataset getAttribute setAttribute
  addEventListener querySelector querySelectorAll appendChild children parentElement value focus click`);

// ------------------------------------------------------------------------------------------------- CSS
const CSS_PROPRIETES = mots(`align-content align-items align-self animation animation-delay animation-direction animation-duration
  animation-fill-mode animation-iteration-count animation-name animation-timing-function aspect-ratio backdrop-filter
  background background-attachment background-clip background-color background-image background-position background-repeat
  background-size border border-bottom border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style
  border-bottom-width border-collapse border-color border-left border-radius border-right border-spacing border-style border-top
  border-top-left-radius border-top-right-radius border-width bottom box-shadow box-sizing caret-color clip-path color column-gap
  columns content cursor display filter flex flex-basis flex-direction flex-flow flex-grow flex-shrink flex-wrap float font
  font-family font-size font-style font-variant font-weight gap grid grid-area grid-auto-flow grid-column grid-row
  grid-template-areas grid-template-columns grid-template-rows height inset isolation justify-content justify-items justify-self
  left letter-spacing line-height list-style list-style-type margin margin-bottom margin-left margin-right margin-top max-height
  max-width min-height min-width mix-blend-mode object-fit object-position opacity order outline outline-offset overflow overflow-x
  overflow-y overflow-wrap padding padding-bottom padding-left padding-right padding-top place-content place-items pointer-events
  position resize right row-gap scroll-behavior scroll-snap-type tab-size table-layout text-align text-decoration
  text-decoration-color text-indent text-overflow text-shadow text-transform top touch-action transform transform-origin transition
  transition-delay transition-duration transition-property transition-timing-function user-select vertical-align visibility
  white-space width will-change word-break word-spacing z-index`);
const CSS_GLOBAUX = mots('inherit initial unset revert none auto');
const CSS_VALEURS = {
  display: mots('block inline inline-block flex inline-flex grid inline-grid contents table none'),
  position: mots('static relative absolute fixed sticky'),
  'flex-direction': mots('row row-reverse column column-reverse'),
  'flex-wrap': mots('nowrap wrap wrap-reverse'),
  'justify-content': mots('flex-start flex-end center space-between space-around space-evenly start end stretch'),
  'align-items': mots('flex-start flex-end center baseline stretch start end'),
  'align-self': mots('flex-start flex-end center baseline stretch start end'),
  'text-align': mots('left right center justify start end'),
  overflow: mots('visible hidden scroll auto clip'),
  'overflow-x': mots('visible hidden scroll auto clip'),
  'overflow-y': mots('visible hidden scroll auto clip'),
  cursor: mots('pointer default text move grab grabbing not-allowed wait help crosshair zoom-in zoom-out'),
  'font-weight': mots('normal bold bolder lighter'),
  'font-style': mots('normal italic oblique'),
  'text-decoration': mots('none underline overline line-through'),
  'text-transform': mots('none uppercase lowercase capitalize'),
  'border-style': mots('none solid dashed dotted double groove ridge'),
  border: mots('none solid dashed dotted'),
  'box-sizing': mots('border-box content-box'),
  visibility: mots('visible hidden collapse'),
  'white-space': mots('normal nowrap pre pre-wrap pre-line break-spaces'),
  'object-fit': mots('fill contain cover none scale-down'),
  'pointer-events': mots('auto none'),
  'user-select': mots('auto none text all'),
  float: mots('left right none'),
  'list-style-type': mots('none disc circle square decimal'),
  'background-repeat': mots('repeat no-repeat repeat-x repeat-y'),
  'background-size': mots('cover contain auto'),
  'vertical-align': mots('baseline top middle bottom text-top text-bottom'),
  'word-break': mots('normal break-all keep-all break-word'),
  'overflow-wrap': mots('normal break-word anywhere'),
  'scroll-behavior': mots('auto smooth'),
  resize: mots('none both horizontal vertical'),
};
const CSS_VALEURS_COMMUNES = mots('transparent currentColor inherit initial unset 0 100% auto none');
const CSS_PSEUDO = mots(`hover focus focus-visible focus-within active visited disabled checked first-child last-child nth-child
  nth-of-type not is where has root empty before after first-line first-letter placeholder selection`);
const CSS_AT = mots('media import keyframes font-face supports layer container charset');

// ------------------------------------------------------------------------------------------------ HTML
const HTML_BALISES = mots(`a abbr address article aside audio b blockquote body br button canvas caption cite code col colgroup
  data datalist dd details dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html i
  iframe img input label legend li link main mark meta nav noscript ol optgroup option output p picture pre progress script
  section select slot small source span strong style sub summary sup svg table tbody td template textarea tfoot th thead time
  title tr track u ul video wbr`);
const HTML_ATTRIBUTS = mots(`accesskey action alt aria-label aria-hidden aria-describedby aria-labelledby async autocomplete
  autofocus charset checked class cols colspan content contenteditable controls data-id defer dir disabled download draggable for
  form height hidden href hreflang id integrity lang list loading max maxlength media method min minlength multiple name novalidate
  onchange onclick oninput onload onsubmit open pattern placeholder poster readonly rel required reversed role rows rowspan
  sandbox selected size src srcset step style tabindex target title type value width wrap`);

// -------------------------------------------------------------------------------------------- Outils
const estMot = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c > 127;

/** Le type de jeton qui contient la position (le caractère juste avant le curseur), ou null. */
function jetonAvant(jetons, position) {
  const p = position - 1;
  let a = 0; let b = jetons.length;
  while (a < b) { const m = (a + b) >> 1; if (jetons[m].f > p) b = m; else a = m + 1; }
  const j = jetons[a];
  return j && j.d <= p ? j : null;
}

/** Les mots du texte (3 lettres ou plus), sauf celui qui se trouve à [exclureD, exclureF). */
function motsDuTexte(texte, exclureD, exclureF, avecTiret) {
  const re = avecTiret ? /-{0,2}[A-Za-z_][\w-]{2,}/g : /[A-Za-z_$][\w$]{2,}/g;
  const trouves = new Set();
  for (let m = re.exec(texte); m !== null && trouves.size < 5000; m = re.exec(texte)) {
    if (m.index === exclureD && m.index + m[0].length === exclureF) continue;
    if (m.index <= exclureD && m.index + m[0].length >= exclureF && exclureF > exclureD) {
      // le mot en cours de frappe : on ne se propose pas soi-même
      if (m[0].length === exclureF - exclureD) continue;
    }
    trouves.add(m[0]);
  }
  return trouves;
}

/** Filtre et classe : d'abord les mots qui commencent par `prefixe` avec la même casse, puis sans tenir compte de la casse. */
function filtrer(candidats, prefixe) {
  const bas = prefixe.toLowerCase();
  const exact = []; const approx = [];
  const vus = new Set();
  for (const { texte, genre } of candidats) {
    if (vus.has(texte) || texte === prefixe) continue;
    if (texte.startsWith(prefixe)) { vus.add(texte); exact.push({ texte, genre }); }
    else if (texte.toLowerCase().startsWith(bas)) { vus.add(texte); approx.push({ texte, genre }); }
  }
  return [...exact, ...approx];
}
const liste = (tableau, genre) => tableau.map((texte) => ({ texte, genre }));

// ------------------------------------------------------------------------------------------ Contextes
function propositionsJs(texte, de, a, jetons) {
  const prefixe = texte.slice(de, a);
  const avant = de > 0 ? texte.charCodeAt(de - 1) : 0;
  let candidats;
  if (avant === 46 /* . */ && (de < 2 || texte.charCodeAt(de - 2) !== 46)) {
    // après un point : les membres de l'objet connu, sinon les noms courants
    let fin = de - 1; let debut = fin;
    while (debut > 0 && estMot(texte.charCodeAt(debut - 1))) debut--;
    const objet = texte.slice(debut, fin);
    candidats = liste(Object.hasOwn(MEMBRES, objet) ? MEMBRES[objet] : JS_MEMBRES_COMMUNS, 'membre');
    if (!Object.hasOwn(MEMBRES, objet)) candidats.push(...[...motsDuTexte(texte, de, a, false)].map((t) => ({ texte: t, genre: 'mot' })));
  } else {
    candidats = [
      ...liste(JS_MOTS_CLES, 'motcle'), ...liste(JS_GLOBAUX, 'global'),
      ...[...motsDuTexte(texte, de, a, false)].map((t) => ({ texte: t, genre: 'mot' })),
    ];
  }
  return filtrer(candidats, prefixe);
}

/** Dans un bloc CSS ? et à quelle position (propriété, valeur) — d'après les signes qui précèdent. */
function contexteCss(texte, de) {
  let profondeur = 0;
  let dernier = '';
  let valeurDe = -1;
  for (let i = de - 1; i >= 0; i--) {
    const c = texte[i];
    if (c === '}') profondeur++;
    else if (c === '{') { if (profondeur === 0) { if (dernier === '') dernier = '{'; return { dansBloc: true, dernier, valeurDe }; } profondeur--; }
    else if (profondeur === 0 && dernier === '' && (c === ';' || c === ':')) { dernier = c; if (c === ':') valeurDe = i; }
  }
  return { dansBloc: false, dernier, valeurDe };
}

function propositionsCss(texte, de, a) {
  const prefixe = texte.slice(de, a);
  const c = contexteCss(texte, de);
  const lesMots = [...motsDuTexte(texte, de, a, true)].map((t) => ({ texte: t, genre: 'mot' }));
  let candidats;
  const avant = de > 0 ? texte[de - 1] : '';
  if (avant === '@') candidats = liste(CSS_AT, 'regle');
  else if (!c.dansBloc) {
    candidats = avant === ':' ? liste(CSS_PSEUDO, 'pseudo') : [...liste(HTML_BALISES, 'balise'), ...lesMots];
  } else if (c.dernier === ':') {
    // valeur : celles de la propriété si on la connaît
    let fin = c.valeurDe; while (fin > 0 && /\s/.test(texte[fin - 1])) fin--;
    let debut = fin; while (debut > 0 && /[\w-]/.test(texte[debut - 1])) debut--;
    const propriete = texte.slice(debut, fin).toLowerCase();
    const propres = Object.hasOwn(CSS_VALEURS, propriete) ? CSS_VALEURS[propriete] : CSS_VALEURS_COMMUNES;
    candidats = [...liste(propres, 'valeur'), ...liste(CSS_GLOBAUX, 'valeur'), ...lesMots.filter((m) => m.texte.startsWith('--'))];
  } else {
    candidats = [...liste(CSS_PROPRIETES, 'propriete'), ...lesMots.filter((m) => m.texte.startsWith('--'))];
  }
  return filtrer(candidats, prefixe);
}

/** Dans une balise ouvrante (après « <nom »), hors guillemets ? */
function dansBalise(texte, de) {
  const ouvre = texte.lastIndexOf('<', de - 1);
  if (ouvre < 0) return null;
  const ferme = texte.lastIndexOf('>', de - 1);
  if (ferme > ouvre) return null;
  const morceau = texte.slice(ouvre, de);
  if (/^<[A-Za-z][\w:.-]*\s/.test(morceau)) {
    const guillemets = (morceau.match(/"/g) ?? []).length; const apos = (morceau.match(/'/g) ?? []).length;
    if (guillemets % 2 === 1 || apos % 2 === 1) return null; // dans une valeur d'attribut
    return { type: 'attribut', ouvre };
  }
  return null;
}

/** Le nom de la balise ouverte la plus proche qui n'est pas fermée (pour « </ »). */
function balisePasFermee(texte, de) {
  const VIDES = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const re = /<(\/?)([A-Za-z][\w:.-]*)[^<>]*?(\/?)>/g;
  const pile = [];
  const morceau = texte.slice(Math.max(0, de - 100000), de);
  for (let m = re.exec(morceau); m !== null; m = re.exec(morceau)) {
    const nom = m[2].toLowerCase();
    if (m[1] === '/') { const i = pile.lastIndexOf(nom); if (i >= 0) pile.length = i; } else if (m[3] !== '/' && !VIDES.has(nom)) pile.push(nom);
  }
  return pile.at(-1) ?? null;
}

/** Quelle partie d'un fichier HTML : « html », « script » ou « style » ? */
function zoneHtml(texte, position) {
  const avant = texte.slice(Math.max(0, position - 200000), position).toLowerCase();
  const s = Math.max(avant.lastIndexOf('<script'), -1); const fs = avant.lastIndexOf('</script');
  const st = avant.lastIndexOf('<style'); const fst = avant.lastIndexOf('</style');
  if (s > fs && avant.indexOf('>', s) >= 0) return 'script';
  if (st > fst && avant.indexOf('>', st) >= 0) return 'style';
  return 'html';
}

function propositionsHtml(texte, de, a) {
  const prefixe = texte.slice(de, a);
  const avant = de > 0 ? texte[de - 1] : '';
  if (avant === '<') return filtrer(liste(HTML_BALISES, 'balise'), prefixe);
  if (avant === '/' && texte[de - 2] === '<') {
    const nom = balisePasFermee(texte, de - 2);
    return nom ? filtrer([{ texte: nom, genre: 'balise' }], prefixe) : [];
  }
  const dedans = dansBalise(texte, de);
  if (dedans) return filtrer(liste(HTML_ATTRIBUTS, 'attribut'), prefixe);
  return [];
}

// ---------------------------------------------------------------------------------------------- API
/**
 * @returns null, ou { de, a, liste } — `a` est la position du curseur.
 */
export function proposer(texte, position, langue, jetons = []) {
  if (!['js', 'css', 'html', 'json'].includes(langue)) return null;
  if (position < 0 || position > texte.length) return null;
  let de = position;
  while (de > 0 && (estMot(texte.charCodeAt(de - 1)) || (texte.charCodeAt(de - 1) === 36 && langue !== 'css') || (texte.charCodeAt(de - 1) === 45 && (langue === 'css' || langue === 'html')))) de--;
  // le tiret au début ne fait pas partie du mot, sauf « -- » (variables CSS)
  if (langue !== 'css') while (de < position && texte.charCodeAt(de) === 45) de++;
  const longueur = position - de;
  // Un mot qui continue après le curseur : on ne propose rien (on est au milieu d'un mot)
  if (position < texte.length && estMot(texte.charCodeAt(position))) return null;
  const j = jetonAvant(jetons, position);
  if (j && ['commentaire', 'chaine', 'regex', 'code', 'nombre'].includes(j.t)) return null;
  let resultat;
  if (langue === 'js') {
    if (longueur < MIN_LETTRES) return null;
    resultat = propositionsJs(texte, de, position, jetons);
  } else if (langue === 'css') {
    const apres = de > 0 ? texte[de - 1] : '';
    if (longueur < MIN_LETTRES && apres !== '@' && !(apres === ':' && longueur >= 1)) return null;
    resultat = propositionsCss(texte, de, position);
  } else if (langue === 'json') {
    if (longueur < 1) return null;
    resultat = filtrer(liste(['true', 'false', 'null'], 'motcle'), texte.slice(de, position));
  } else {
    const zone = zoneHtml(texte, position);
    if (zone === 'script') { if (longueur < MIN_LETTRES) return null; resultat = propositionsJs(texte, de, position, jetons); }
    else if (zone === 'style') { if (longueur < MIN_LETTRES) return null; resultat = propositionsCss(texte, de, position); }
    else {
      const avant = de > 0 ? texte[de - 1] : '';
      // Au moins une lettre, sauf juste après « </ » où l'on propose la balise à fermer.
      if (longueur < 1 && !(avant === '/' && texte[de - 2] === '<')) return null;
      resultat = propositionsHtml(texte, de, position);
    }
  }
  if (resultat.length === 0) return null;
  return { de, a: position, liste: resultat.slice(0, MAX_SUGGESTIONS) };
}
