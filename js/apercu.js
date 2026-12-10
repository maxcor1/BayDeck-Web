// L'aperçu : fabrique UNE page HTML autonome à partir d'une page du disque virtuel. Les feuilles de style, les
// scripts et les images locaux sont insérés dans la page (le cadre d'aperçu n'a pas d'adresse où les aller chercher) ;
// un petit script d'exécution relaie la console et les erreurs, intercepte les liens et simule `fetch` sur les fichiers
// du projet. Fonctions pures (sans page web), testées avec `node --test`.

import { colorer } from './coloration.js';

export const LIMITE_FICHIER = 2 * 1024 * 1024; // un fichier inséré dans la page
export const LIMITE_TOTAL = 12 * 1024 * 1024; // tout ce qui est inséré
const LIMITE_FETCH_FICHIER = 300 * 1024;
const LIMITE_FETCH_TOTAL = 1024 * 1024;

const MIMES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  ico: 'image/x-icon', bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm',
  json: 'application/json', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml', html: 'text/html', htm: 'text/html',
  css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', md: 'text/markdown', yaml: 'text/yaml', yml: 'text/yaml',
};
const EXTENSIONS_TEXTE = new Set(['json', 'txt', 'csv', 'xml', 'svg', 'html', 'htm', 'css', 'js', 'mjs', 'md', 'yaml', 'yml']);

export const mimeDe = (chemin) => MIMES[chemin.slice(chemin.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
export const estPageHtml = (chemin) => /\.html?$/i.test(chemin);

/** Base 64 d'octets (par morceaux : `btoa` n'accepte pas de très longues chaînes d'un coup). */
export function versBase64(octets) {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Le chemin du disque désigné par `ref`, écrit dans le fichier `depuis` ; `null` s'il s'agit d'une adresse externe,
 * d'une ancre, d'un `data:`, ou d'un chemin qui sortirait du projet.
 */
export function resoudre(racine, depuis, ref) {
  let r = (ref ?? '').trim();
  if (r === '' || r[0] === '#' || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//')) return null;
  r = r.replace(/[?#].*$/, '');
  try { r = decodeURIComponent(r); } catch { /* adresse mal codée : gardée telle quelle */ }
  const base = r.startsWith('/') ? [] : depuis.slice(racine.length + 1).split('/').slice(0, -1);
  for (const morceau of r.split('/')) {
    if (morceau === '' || morceau === '.') continue;
    if (morceau === '..') { if (base.length === 0) return null; base.pop(); } else base.push(morceau);
  }
  return base.length === 0 ? null : `${racine}/${base.join('/')}`;
}

const echapperScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const echapperStyle = (css) => css.replace(/<\/(style)/gi, '<\\/$1');
const echapperAttribut = (v) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * Sépare une page construite en « squelette » (tout sauf le CSS des feuilles de style liées) et en textes CSS.
 * Si deux versions d'une page ont le même squelette, seul leur CSS a changé : l'aperçu peut mettre les styles à jour
 * sans recharger la page (ni perdre sa position de défilement ni l'état de ses scripts).
 */
export function extraireCss(html) {
  const css = [];
  const squelette = html
    .replace(/(<style data-ds-css[^>]*>\n)([\s\S]*?)(\n<\/style>)/g, (tout, debut, contenu, fin) => {
      css.push(contenu.replace(/<\\\/(style)/gi, '</$1')); // l'inverse de echapperStyle
      return debut + fin;
    })
    // Le script d'exécution garde le texte des fichiers du projet (pour `fetch`) : les feuilles de style n'y comptent pas non plus.
    .replace(/var D = (\{.*\});\n/, (tout, json) => {
      try {
        const d = JSON.parse(json);
        for (const k of Object.keys(d.fichiers ?? {})) if (/\.css$/i.test(k)) delete d.fichiers[k];
        return `var D = ${JSON.stringify(d)};\n`;
      } catch { return tout; }
    });
  return { squelette, css };
}

/** Le script d'exécution inséré dans la page : console, erreurs, liens, formulaires, fetch. */
function scriptDExecution(page, fichiers) {
  const donnees = JSON.stringify({ defilement: null, page, fichiers })
    .replace(/</g, '\\u003c')
    .split(String.fromCharCode(0x2028)).join('\\u2028')
    .split(String.fromCharCode(0x2029)).join('\\u2029');
  return `<script>(function () {
  var D = ${donnees};
  function envoyer(type, d) { try { parent.postMessage(Object.assign({ baydeck: 'apercu', type: type }, d), '*'); } catch (e) { /* pas de parent */ } }
  function texte(v) {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack || (v.name + ': ' + v.message);
    try { var s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 2000 ? s.slice(0, 2000) + '…' : s; } catch (e) { return String(v); }
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (n) {
    var o = console[n];
    console[n] = function () { envoyer('console', { niveau: n, texte: Array.prototype.map.call(arguments, texte).join(' ') }); return o.apply(console, arguments); };
  });
  window.addEventListener('error', function (e) {
    envoyer('erreur', { message: String(e.message), ligne: e.lineno || 0, colonne: e.colno || 0 });
  });
  window.addEventListener('unhandledrejection', function (e) { envoyer('erreur', { message: 'Promesse rejetée : ' + texte(e.reason), ligne: 0, colonne: 0 }); });
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var h = a.getAttribute('href');
    if (!h || h.charAt(0) === '#') return;
    e.preventDefault();
    if (/^https?:|^mailto:|^tel:|^\\/\\//i.test(h)) { try { window.open(h, '_blank', 'noopener'); } catch (x) { /* fenêtres bloquées */ } return; }
    envoyer('naviguer', { href: h });
  });
  document.addEventListener('submit', function (e) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    envoyer('console', { niveau: 'info', texte: 'Formulaire non envoyé : l’aperçu ne contacte aucun serveur.' });
  });
  function cle(u) {
    var s = String(u && u.url ? u.url : u);
    if (/^[a-z][a-z0-9+.-]*:|^\\/\\//i.test(s)) return null;
    s = s.replace(/[?#].*$/, '');
    var base = s.charAt(0) === '/' ? [] : D.page.split('/').slice(0, -1);
    s.split('/').forEach(function (m) { if (m === '' || m === '.') return; if (m === '..') base.pop(); else base.push(m); });
    return base.join('/');
  }
  var f0 = window.fetch;
  if (f0) {
    window.fetch = function (u, o) {
      var k = cle(u);
      if (k === null) return f0.apply(this, arguments);
      if (Object.prototype.hasOwnProperty.call(D.fichiers, k)) {
        var f = D.fichiers[k];
        return Promise.resolve(new Response(f.t, { status: 200, headers: { 'content-type': f.m } }));
      }
      return Promise.resolve(new Response('Fichier introuvable dans le projet : ' + k, { status: 404, statusText: 'Not Found' }));
    };
  }
  // Défilement : retenu par l'aperçu, rendu après un rechargement ; mise à jour des feuilles de style sans recharger la page.
  var attente = false;
  window.addEventListener('scroll', function () {
    if (attente) return;
    attente = true;
    requestAnimationFrame(function () { attente = false; envoyer('defilement', { x: window.scrollX, y: window.scrollY }); });
  }, { passive: true });
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (e.source !== parent || !m || m.baydeck !== 'css' || !Array.isArray(m.css)) return;
    var s = document.querySelectorAll('style[data-ds-css]');
    if (s.length !== m.css.length) { envoyer('recharger', {}); return; }
    for (var i = 0; i < s.length; i++) if (s[i].textContent !== m.css[i]) s[i].textContent = m.css[i];
  });
  window.addEventListener('load', function () {
    if (D.defilement && (D.defilement.x || D.defilement.y)) window.scrollTo(D.defilement.x, D.defilement.y);
    envoyer('charge', {});
  });
})();</script>`;
}

/** Remplace la valeur d'un attribut dans le texte d'une balise ouvrante (insensible à la casse). */
function remplacerAttribut(balise, nom, fonction) {
  const re = new RegExp(`(\\s${nom}\\s*=\\s*)("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  return balise.replace(re, (tout, avant, valeurBrute, a, b, c) => {
    const valeur = a ?? b ?? c ?? '';
    const nouvelle = fonction(valeur);
    return nouvelle === null || nouvelle === valeur ? tout : `${avant}"${echapperAttribut(nouvelle)}"`;
  });
}

/**
 * Construit la page d'aperçu.
 * @param disque   le disque virtuel (`type`, `lire`, `lireTexte`, `fichiers`)
 * @param racine   le dossier du projet (« /mon-site »)
 * @param page     le chemin de la page HTML à montrer
 * @param cache    une Map (gardée par l'appelant) : les adresses `data:` déjà calculées, pour ne pas recoder les images à chaque fois
 * @returns { html, manquants: [{ chemin, depuis }], inseres, trop }
 */
export function construirePage({ disque, racine, page, cache = null }) {
  const manquants = [];
  const inseres = new Set();
  let total = 0;
  let trop = false;
  const scriptsTexte = [];

  const lire = (chemin) => { try { return disque.type(chemin) === 'fichier' ? disque.lire(chemin) : null; } catch { return null; } };

  /** Une adresse locale devient une adresse `data:` (images, polices…) ; null si on ne peut pas. */
  function enDonnees(ref, depuis) {
    const chemin = resoudre(racine, depuis, ref);
    if (chemin === null) return null;
    // Une image déjà codée (même fichier, même date, même taille) est reprise du cache : pas de relecture ni de nouveau codage.
    let cle = null;
    if (cache && typeof disque.info === 'function') {
      try { const i = disque.info(chemin); if (i.type === 'fichier') cle = `${chemin}|${i.modifie}|${i.taille}`; } catch { cle = null; }
      if (cle !== null && cache.has(cle)) {
        const donnees = cache.get(cle);
        if (donnees.taille > LIMITE_FICHIER || total + donnees.taille > LIMITE_TOTAL) { trop = true; return null; }
        total += donnees.taille;
        inseres.add(chemin);
        return donnees.url;
      }
    }
    const octets = lire(chemin);
    if (octets === null) { manquants.push({ chemin, depuis }); return null; }
    if (octets.length > LIMITE_FICHIER || total + octets.length > LIMITE_TOTAL) { trop = true; return null; }
    total += octets.length;
    inseres.add(chemin);
    const url = `data:${mimeDe(chemin)};base64,${versBase64(octets)}`;
    if (cle !== null) {
      if (cache.size > 200) cache.clear(); // le cache ne grossit pas sans fin
      cache.set(cle, { url, taille: octets.length });
    }
    return url;
  }

  /** Le CSS d'une feuille : @import suivis, url(…) locales remplacées par des données. */
  function traiterCss(css, depuis, profondeur = 0) {
    let sortie = css.replace(/@import\s+(?:url\(\s*)?(["']?)([^"')\s;]{1,500})\1\s*\)?\s*([^;]{0,200});/gi, (tout, q, ref, medias) => {
      const chemin = resoudre(racine, depuis, ref);
      if (chemin === null || profondeur > 8) return tout;
      const octets = lire(chemin);
      if (octets === null) { manquants.push({ chemin, depuis }); return tout; }
      if (octets.length > LIMITE_FICHIER || total + octets.length > LIMITE_TOTAL) { trop = true; return tout; }
      total += octets.length;
      inseres.add(chemin);
      const contenu = traiterCss(new TextDecoder().decode(octets), chemin, profondeur + 1);
      return medias.trim() ? `@media ${medias.trim()} {\n${contenu}\n}` : contenu;
    });
    sortie = sortie.replace(/url\(\s*(["']?)([^"')]{1,500})\1\s*\)/gi, (tout, q, ref) => {
      const donnees = enDonnees(ref, depuis);
      return donnees === null ? tout : `url("${donnees}")`;
    });
    return sortie;
  }

  const source = new TextDecoder().decode(lire(page) ?? new Uint8Array());
  const { balises } = colorer(source, 'html');
  const edits = []; // { d, f, texte }

  for (let k = 0; k < balises.length; k++) {
    const b = balises[k];
    if (b.type !== 'ouvre') continue;
    const original = source.slice(b.d, b.f);
    const attr = (nom) => b.attrs.find((a) => a.nom === nom);
    // La balise fermante qui suit (sans copier le tableau à chaque balise : audit, point B)
    const fermante = (nom) => { for (let j = k + 1; j < balises.length; j++) if (balises[j].type === 'ferme' && balises[j].nom === nom) return balises[j]; return undefined; };

    if (b.nom === 'link') {
      const rel = (attr('rel')?.valeur ?? '').toLowerCase();
      const href = attr('href')?.valeur;
      if (rel.split(/\s+/).includes('stylesheet') && href) {
        const chemin = resoudre(racine, page, href);
        if (chemin !== null) {
          const octets = lire(chemin);
          if (octets === null) { manquants.push({ chemin, depuis: page }); continue; }
          if (octets.length > LIMITE_FICHIER || total + octets.length > LIMITE_TOTAL) { trop = true; continue; }
          total += octets.length;
          inseres.add(chemin);
          const medias = attr('media')?.valeur;
          edits.push({ d: b.d, f: b.f, texte: `<style data-ds-css${medias ? ` media="${echapperAttribut(medias)}"` : ''}>\n${echapperStyle(traiterCss(new TextDecoder().decode(octets), chemin))}\n</style>` });
        }
        continue;
      }
      if (href && /icon/.test(rel)) {
        const nouvelle = remplacerAttribut(original, 'href', (v) => enDonnees(v, page));
        if (nouvelle !== original) edits.push({ d: b.d, f: b.f, texte: nouvelle });
      }
      continue;
    }
    if (b.nom === 'script') {
      const src = attr('src')?.valeur;
      const fin = fermante('script');
      if (src && fin) {
        const chemin = resoudre(racine, page, src);
        if (chemin !== null) {
          const octets = lire(chemin);
          if (octets === null) { manquants.push({ chemin, depuis: page }); continue; }
          if (octets.length > LIMITE_FICHIER || total + octets.length > LIMITE_TOTAL) { trop = true; continue; }
          total += octets.length;
          inseres.add(chemin);
          const code = new TextDecoder().decode(octets);
          scriptsTexte.push(code);
          const ouvrante = original.replace(/\ssrc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, '');
          edits.push({ d: b.d, f: fin.f, texte: `${ouvrante}\n${echapperScript(code)}\n</script>` });
        }
      } else if (fin) scriptsTexte.push(source.slice(b.f, fin.d));
      continue;
    }
    if (b.nom === 'style') {
      const fin = fermante('style');
      if (fin) {
        const css = source.slice(b.f, fin.d);
        const nouveau = traiterCss(css, page);
        if (nouveau !== css) edits.push({ d: b.f, f: fin.d, texte: echapperStyle(nouveau) });
      }
      continue;
    }
    // Images, sons, vidéos, polices d'une balise, attribut style
    let nouvelle = original;
    if (['img', 'source', 'video', 'audio', 'track', 'embed', 'input'].includes(b.nom)) nouvelle = remplacerAttribut(nouvelle, 'src', (v) => enDonnees(v, page));
    if (b.nom === 'video') nouvelle = remplacerAttribut(nouvelle, 'poster', (v) => enDonnees(v, page));
    if (['img', 'source'].includes(b.nom)) {
      nouvelle = remplacerAttribut(nouvelle, 'srcset', (v) => v.split(',').map((x) => {
        const [ref, ...reste] = x.trim().split(/\s+/);
        const donnees = enDonnees(ref, page);
        return `${donnees ?? ref}${reste.length ? ` ${reste.join(' ')}` : ''}`;
      }).join(', '));
    }
    if (/\sstyle\s*=/i.test(nouvelle)) nouvelle = remplacerAttribut(nouvelle, 'style', (v) => traiterCss(v, page));
    if (nouvelle !== original) edits.push({ d: b.d, f: b.f, texte: nouvelle });
  }

  // Les fichiers de texte que les scripts peuvent lire avec fetch
  const fichiers = {};
  if (scriptsTexte.some((c) => /\bfetch\b|XMLHttpRequest/.test(c))) {
    let t = 0;
    for (const f of disque.fichiers(racine).sort((x, y) => (x.chemin < y.chemin ? -1 : 1))) {
      const ext = f.chemin.slice(f.chemin.lastIndexOf('.') + 1).toLowerCase();
      if (!EXTENSIONS_TEXTE.has(ext) || f.taille > LIMITE_FETCH_FICHIER || t + f.taille > LIMITE_FETCH_TOTAL) continue;
      const octets = lire(f.chemin);
      if (octets === null) continue;
      t += f.taille;
      fichiers[f.chemin.slice(racine.length + 1)] = { t: new TextDecoder().decode(octets), m: mimeDe(f.chemin) };
    }
  }

  // Application des remplacements, de la fin vers le début
  // (en une seule passe : recopier le texte entier à chaque remplacement coûtait un temps quadratique)
  const morceaux = [];
  let fin = source.length;
  for (const e of edits.sort((x, y) => y.d - x.d)) { morceaux.push(source.slice(e.f, fin), e.texte); fin = e.d; }
  morceaux.push(source.slice(0, fin));
  let html = morceaux.reverse().join('');

  // Insertion du script d'exécution : juste après <head>, ou <html>, ou le doctype (jamais avant : ce serait le mode « quirks »)
  const runtime = scriptDExecution(page.slice(racine.length + 1), fichiers);
  const head = balises.find((b) => b.type === 'ouvre' && b.nom === 'head') ?? balises.find((b) => b.type === 'ouvre' && b.nom === 'html');
  let position = 0;
  if (head) position = head.f;
  else { const m = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(source); if (m) position = m[0].length; }
  // `position` est exprimé dans le texte d'origine : on le convertit en tenant compte des remplacements qui le précèdent
  let decalage = 0;
  for (const e of edits) if (e.f <= position) decalage += e.texte.length - (e.f - e.d);
  html = html.slice(0, position + decalage) + runtime + html.slice(position + decalage);

  // Un même fichier manquant cité mille fois n'est signalé qu'une fois par page qui le cite (audit, point E)
  const vus = new Set();
  const manquantsUniques = manquants.filter((m) => { const cle = `${m.chemin}\u0000${m.depuis}`; if (vus.has(cle)) return false; vus.add(cle); return true; });
  return { html, manquants: manquantsUniques, inseres: [...inseres], trop };
}

/**
 * Dit à la page où se trouvait le défilement avant son rechargement : le script d'exécution la rétablit au chargement.
 * (Fait à part de la construction, pour que le défilement ne change pas le « squelette » de la page.)
 */
export function avecDefilement(html, defilement) {
  const propre = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const x = propre(defilement?.x); const y = propre(defilement?.y);
  if (x === 0 && y === 0) return html; // en haut de la page : rien à rétablir
  return html.replace('"defilement":null', () => `"defilement":${JSON.stringify({ x, y })}`);
}

/** Les pages HTML d'un projet (chemins relatifs à la racine) ; « index.html » en premier. */
export function pagesDuProjet(disque, racine) {
  const prefixe = `${racine}/`;
  return disque.fichiers(racine)
    .map((f) => f.chemin)
    .filter((c) => estPageHtml(c))
    .sort((a, b) => {
      const ia = a === `${prefixe}index.html` ? 0 : 1; const ib = b === `${prefixe}index.html` ? 0 : 1;
      return ia - ib || (a < b ? -1 : 1);
    });
}

/** Les tailles d'écran proposées par le menu de l'aperçu (mêmes que la version native). */
export const APPAREILS = [
  { id: 'mobile', largeur: 375, hauteur: 667 },
  { id: 'mobileLarge', largeur: 430, hauteur: 932 },
  { id: 'tablette', largeur: 768, hauteur: 1024 },
  { id: 'ordinateur', largeur: 1280, hauteur: 800 },
];

/** La taille d'un appareil, en portrait ou (pivoté) en paysage. */
export const orienter = (appareil, pivote) => (pivote ? { ...appareil, largeur: appareil.hauteur, hauteur: appareil.largeur } : appareil);

/** Le facteur de réduction qui fait entrer un écran de `largeur` × `hauteur` dans l'espace disponible (jamais d'agrandissement). */
export function echelle(largeur, hauteur, dispoLargeur, dispoHauteur) {
  if (!(dispoLargeur > 0) || !(dispoHauteur > 0)) return 1;
  return Math.min(1, dispoLargeur / largeur, dispoHauteur / hauteur);
}
