// Test de comportement dans un vrai Chromium (sans interface), avec de VRAIS événements souris et
// clavier envoyés par le protocole de débogage. Aucune dépendance : serveur http de Node + WebSocket de Node.
// Usage : node tests/navigateur.mjs   (variable CHROMIUM pour choisir le programme)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { demarrerServeurGit } from './serveur-git.mjs';
import { EN_TETES } from '../deploiement/en-tetes.mjs';
import { fileURLToPath } from 'node:url';
import { creerZip, lireZip } from '../js/zip.js';
import assert from 'node:assert/strict';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const serveur = http.createServer((req, res) => {
  const chemin = path.join(racine, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!chemin.startsWith(racine) || !fs.existsSync(chemin) || fs.statSync(chemin).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  // EN_TETES=1 : le serveur envoie les en-têtes de sécurité de deploiement/ (on vérifie qu'ils ne cassent rien)
  res.writeHead(200, { 'content-type': TYPES[path.extname(chemin)] ?? 'application/octet-stream', ...(process.env.EN_TETES ? EN_TETES : {}) });
  fs.createReadStream(chemin).pipe(res);
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
// PAGE=construite : teste le fichier unique `baydeck-web.html` ouvert comme par un double-clic (file://).
const url = process.env.PAGE === 'construite'
  ? `file://${path.join(racine, 'baydeck-web.html')}`
  : `http://127.0.0.1:${serveur.address().port}/`;

const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-test-'));
const chrome = spawn(process.env.CHROMIUM ?? 'chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  `--user-data-dir=${profil}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const port = await new Promise((ok, ko) => {
  let texte = '';
  chrome.stderr.on('data', (d) => {
    texte += d;
    const m = texte.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
    if (m) ok(Number(m[1]));
  });
  chrome.on('exit', () => ko(new Error('Chromium s’est arrêté : ' + texte)));
  setTimeout(() => ko(new Error('Chromium ne démarre pas')), 20000);
});

const cible = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((c) => c.type === 'page');
const ws = new WebSocket(cible.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener('open', ok));
let id = 0;
const attente = new Map();
const erreursPage = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && attente.has(msg.id)) { attente.get(msg.id)(msg); attente.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') erreursPage.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') erreursPage.push('console.error ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') erreursPage.push('log ' + msg.params.entry.text + ' ' + (msg.params.entry.url ?? ''));
});
const cdp = (method, params = {}) => new Promise((ok, ko) => {
  const n = ++id;
  if (process.env.DEBUG_CDP) console.error('cdp', method, JSON.stringify(params).slice(0, 120));
  attente.set(n, (msg) => (msg.error ? ko(new Error(method + ' : ' + msg.error.message)) : ok(msg.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluer = async (expression) => {
  // Une expression qui attend pour toujours (par exemple une question posée à l'écran) fait échouer la vérification au lieu de la bloquer.
  let minuterie;
  const r = await Promise.race([
    cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }),
    new Promise((ok, ko) => { minuterie = setTimeout(() => ko(new Error('évaluation : pas de réponse en 20 s : ' + expression.slice(0, 100))), 20000); }),
  ]).finally(() => clearTimeout(minuterie));
  if (r.exceptionDetails) throw new Error('évaluation : ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
};
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function attendrePret() {
  for (let i = 0; i < 100 && !(await evaluer('typeof window.baydeckWeb !== "undefined"').catch(() => false)); i++) await pause(50);
  await evaluer('window.baydeckWeb.pret');
  await evaluer('document.fonts.ready.then(() => true)');
}
async function ouvrir(largeur = 1270, hauteur = 760, route = '') {
  await cdp('Emulation.setDeviceMetricsOverride', { width: largeur, height: hauteur, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url });
  await pause(300);
  await attendrePret();
  if (route) { await evaluer(`location.hash = ${JSON.stringify(route)}`); await pause(150); }
}
async function recharger() {
  await cdp('Page.reload');
  await pause(300);
  await attendrePret();
}
const rect = (nom) => evaluer(`(() => { const r = document.querySelector('[data-fenetre="${nom}"]').getBoundingClientRect(); const e = document.getElementById('espace').getBoundingClientRect(); return { x: Math.round(r.left - e.left), y: Math.round(r.top - e.top), w: Math.round(r.width), h: Math.round(r.height), hx: Math.round(r.left), hy: Math.round(r.top) }; })()`);
const centre = (selecteur) => evaluer(`(() => { const r = document.querySelector(${JSON.stringify(selecteur)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
async function glisser(de, vers, pas = 6) {
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: de.x, y: de.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: de.x, y: de.y, button: 'left', clickCount: 1 });
  for (let i = 1; i <= pas; i++) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: de.x + ((vers.x - de.x) * i) / pas, y: de.y + ((vers.y - de.y) * i) / pas, button: 'left', buttons: 1 });
  }
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: vers.x, y: vers.y, button: 'left', clickCount: 1 });
  await pause(60);
}
async function cliquer(selecteur) {
  // Un élément hors de la zone visible (page de réglages longue, liste défilante) est amené à l'écran avant le clic.
  await evaluer(`document.querySelector(${JSON.stringify(selecteur)})?.scrollIntoView({ block: 'nearest' })`);
  const c = await centre(selecteur);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
  await pause(150); // la page a plus à faire qu'avant (aperçu, terminal) : on lui laisse le temps de réagir
}
const reglages = () => evaluer('JSON.parse(localStorage.getItem("baydeck-web:reglages:v1") ?? "null")');

// Si CAPTURES=dossier : enregistre des captures d'écran des étapes importantes.
async function capture(nom) {
  if (!process.env.CAPTURES) return;
  fs.mkdirSync(process.env.CAPTURES, { recursive: true });
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(process.env.CAPTURES, `${nom}.png`), Buffer.from(r.data, 'base64'));
}

const touche = async (key, code, vk, modifiers = 0, text, commands) => {
  await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}), ...(commands ? { commands } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
  await pause(200);
};
const entree = () => touche('Enter', 'Enter', 13, 0, '\r');
const echap = () => touche('Escape', 'Escape', 27);
const taper = async (texte) => { await cdp('Input.insertText', { text: texte }); await pause(120); };
const noeuds = () => evaluer('[...document.querySelectorAll(".explorateur-arbre .noeud")].map((n) => n.dataset.chemin)');
const texteDe = (sel) => evaluer(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const dossierTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-web-fichiers-'));

let reussis = 0;
const FILTRE = process.env.ESSAIS ? new RegExp(process.env.ESSAIS) : null; // ESSAIS='regex' : ne joue que ces vérifications (mise au point)
async function essai(nom, f) {
  if (FILTRE && !FILTRE.test(nom)) return;
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { console.log(`  ÉCHEC ${nom}\n        ${e.message}`); process.exitCode = 1; if (process.env.ARRET) throw e; } // ARRET=1 : on s'arrête à la première erreur (mise au point)
}

try {
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  // La page doit se croire visible et active (sinon Chromium retarde événements de défilement et animations).
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }); await cdp('Page.bringToFront');
  await ouvrir();
  await evaluer('localStorage.clear()');
  await recharger();

  // ------------------------------------------------------------------------------- accueil
  await essai('accueil vide (français) : titre sans badge IDE, boutons, exemple proposé', async () => {
    assert.equal(await evaluer('!document.getElementById("barre-accueil").hidden'), true);
    assert.equal(await evaluer('document.getElementById("espace").hidden'), true);
    assert.equal(await texteDe('.accueil-titre'), 'Mes projets');
    assert.equal(await evaluer('document.querySelector("#titre-accueil sup") === null'), true);
    assert.equal(await texteDe('#titre-accueil'), 'BayDeck');
    // Le nom est écrit en deux temps, dans la police du nom (embarquée), aux couleurs du thème.
    assert.equal(await texteDe('#titre-accueil .marque-debut'), 'Bay');
    assert.equal(await texteDe('#titre-accueil .marque-fin'), 'Deck');
    assert.equal(await evaluer('document.fonts.ready.then(() => document.fonts.check("32px \\"Marque Titre\\""))'), true, 'la police du nom est chargée');
    assert.match(await evaluer('getComputedStyle(document.querySelector("#titre-accueil .marque")).fontFamily'), /Marque Titre/);
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#titre-accueil .marque-fin")).filter'), 'hue-rotate(-61deg) brightness(1.25)', 'Menthe : dégradé tourné vers l’accent et éclairci');
    assert.equal(await evaluer('document.documentElement.lang'), 'fr');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".accueil-actions [data-action]")].map((b) => b.dataset.action)'), ['nouveau-projet', 'cloner', 'ouvrir-dossier', 'ouvrir-fichier', 'importer-zip']);
    assert.equal(await evaluer('document.querySelector("[data-action=cloner]").disabled'), false, 'le bouton Cloner est actif');
    assert.equal(await evaluer('document.querySelectorAll(".projet").length'), 0);
    assert.equal(await evaluer('!!document.querySelector(".exemple[data-exemple=site]")'), true);
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".exemple")].map((b) => b.dataset.exemple)'), ['site', 'javascript', 'typescript', 'python', 'c', 'cpp', 'java', 'csharp', 'go', 'rust', 'php', 'shell']);
    assert.ok((await evaluer('[...document.querySelectorAll(".exemple")].every((b) => b.querySelector("strong").textContent && b.querySelector("small").textContent)')), 'chaque exemple a un titre et une description');
    await capture('accueil-vide');
  });

  await essai('accueil : « Cloner » demande une adresse (vide refusée) ; un dépôt d’exercice inconnu est expliqué et aucun projet n’est créé', async () => {
    await cliquer('[data-action=cloner]');
    await pause(300);
    assert.equal(await evaluer('document.querySelector("dialog.petite")?.open'), true);
    assert.match(await evaluer('document.querySelector("dialog.petite").textContent'), /exercice:\/\/mon-depot/);
    await entree();
    assert.ok((await texteDe('#petite-erreur')).length > 0, 'adresse vide refusée');
    await taper('exercice://nexiste-pas');
    await entree();
    await pause(500);
    assert.equal(await evaluer('document.querySelector("dialog.petite")'), null, 'le dialogue est fermé');
    assert.match(await evaluer('[...document.querySelectorAll(".accueil-message")].map((x) => x.textContent).join(" / ")'), /introuvable|not found/i);
    assert.equal(await evaluer('document.querySelectorAll(".projet").length'), 0, 'aucun projet créé');
  });

  await essai('l’exemple crée un projet et l’ouvre dans l’espace de travail (titre : BayDeck + badge IDE)', async () => {
    await cliquer('.exemple[data-exemple="site"]');
    await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/mon-site');
    assert.equal(await evaluer('document.getElementById("barre-accueil").hidden'), true);
    assert.equal(await evaluer('!document.getElementById("espace").hidden'), true);
    assert.equal(await texteDe('#titre .titre-nom'), 'BayDeck');
    assert.equal(await texteDe('#titre .badge-ide'), 'IDE');
    assert.deepEqual(await noeuds(), ['/mon-site/index.html', '/mon-site/README.md', '/mon-site/script.js', '/mon-site/style.css']);
  });

  // ------------------------------------------------------------------------------- fenêtres
  await essai('les cinq fenêtres sont visibles (Git est fermée au départ), thème Menthe', async () => {
    assert.equal(await evaluer('window.baydeckWeb.fenetres.visible("git")'), false);
    for (const n of ['explorateur', 'editeur', 'diagnostics', 'terminal', 'apercu']) {
      assert.equal(await evaluer(`!document.querySelector('section[data-fenetre="${n}"]').hidden`), true, n);
    }
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'menthe');
  });

  await essai('les fenêtres remplissent l’espace sans déborder', async () => {
    const e = await evaluer('(() => { const r = document.getElementById("espace").getBoundingClientRect(); return { w: r.width, h: r.height }; })()');
    for (const n of ['explorateur', 'editeur', 'diagnostics', 'terminal', 'apercu']) {
      const r = await rect(n);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= e.w + 1 && r.y + r.h <= e.h + 1, `${n} déborde : ${JSON.stringify(r)}`);
    }
  });

  await essai('glisser la barre de titre déplace la fenêtre (aimantation éteinte : au pixel près)', async () => {
    await cliquer('#bouton-aimant');
    assert.equal(await evaluer('document.getElementById("bouton-aimant").getAttribute("aria-pressed")'), 'false');
    const avant = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    await glisser({ x: c.x, y: c.y }, { x: c.x + 63, y: c.y + 41 });
    const apres = await rect('editeur');
    assert.deepEqual([apres.x - avant.x, apres.y - avant.y], [63, 41]);
    assert.deepEqual([apres.w, apres.h], [avant.w, avant.h]);
  });

  await essai('sans aimant, une fenêtre peut se superposer à une autre : elle reste où on la lâche', async () => {
    const expl = await rect('explorateur');
    const edit = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    // On la lâche franchement par-dessus l'explorateur.
    await glisser({ x: c.x, y: c.y }, { x: c.x - (edit.x - expl.x) - 40, y: c.y + 20 });
    const apres = await rect('editeur');
    assert.ok(apres.x < expl.x + expl.w, 'elle recouvre bien l’explorateur');
    assert.equal(apres.x, expl.x - 40 < 0 ? 0 : expl.x - 40, 'et n’est PAS renvoyée à sa place');
  });

  await essai('une fenêtre ne sort jamais de l’espace de travail', async () => {
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    await glisser({ x: c.x, y: c.y }, { x: c.x - 3000, y: c.y - 3000 });
    const r = await rect('editeur');
    assert.deepEqual([r.x, r.y], [0, 0]);
  });

  await essai('avec l’aimantation, un bord proche colle (ici : bord droit de l’explorateur)', async () => {
    await cliquer('#bouton-aimant');
    assert.equal(await evaluer('document.getElementById("bouton-aimant").getAttribute("aria-pressed")'), 'true');
    await evaluer('window.baydeckWeb.fenetres.appliquerEtat(window.baydeckWeb.fenetres.etat())');
    const expl = await rect('explorateur');
    const edit = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    const cible = expl.x + expl.w + 5;
    await glisser({ x: c.x, y: c.y }, { x: c.x + (cible - edit.x), y: c.y });
    const apres = await rect('editeur');
    assert.equal(apres.x, expl.x + expl.w, `x = ${apres.x}, attendu ${expl.x + expl.w}`);
  });

  await essai('redimensionner par le coin bas-droit', async () => {
    await evaluer('window.baydeckWeb.fenetres.appliquerEtat({ ...window.baydeckWeb.fenetres.etat(), editeur: { rect: [0.2, 0.1, 0.4, 0.4], visible: true } })');
    await cliquer('#bouton-aimant');
    const avant = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .poignee-se');
    await glisser({ x: c.x, y: c.y }, { x: c.x + 50, y: c.y + 30 });
    const apres = await rect('editeur');
    assert.deepEqual([apres.x, apres.y], [avant.x, avant.y]);
    assert.deepEqual([apres.w - avant.w, apres.h - avant.h], [50, 30]);
    await glisser(await centre('[data-fenetre="editeur"] .poignee-se'), { x: 0, y: 0 });
    const petit = await rect('editeur');
    assert.ok(petit.w >= 180 && petit.h >= 110, `taille minimale non respectée : ${JSON.stringify(petit)}`);
    await cliquer('#bouton-aimant'); // aimant rallumé pour la suite
  });

  await essai('le clavier déplace (flèches) et redimensionne (Ctrl + flèches)', async () => {
    await evaluer('document.querySelector(\'[data-fenetre="editeur"] .fenetre-entete\').focus()');
    const avant = await rect('editeur');
    await touche('ArrowRight', 'ArrowRight', 39);
    assert.equal((await rect('editeur')).x - avant.x, 10);
    await touche('ArrowDown', 'ArrowDown', 40, 2);
    assert.equal((await rect('editeur')).h - avant.h, 10);
  });

  await essai('fermer une fenêtre la masque et décoche son bouton ; le bouton la rouvre', async () => {
    await cliquer('[data-fenetre="terminal"] .fenetre-fermer');
    assert.equal(await evaluer('document.querySelector(\'section[data-fenetre="terminal"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'.bouton-fenetre[data-bouton="terminal"]\').getAttribute("aria-pressed")'), 'false');
    await cliquer('.bouton-fenetre[data-bouton="terminal"]');
    assert.equal(await evaluer('document.querySelector(\'section[data-fenetre="terminal"]\').hidden'), false);
  });

  // ------------------------------------------------------------------------------- réglages
  await essai('réglages : ouverture, thème Minuit appliqué et enregistré', async () => {
    await cliquer('#barre .bouton-reglages');
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), true);
    await cliquer('.reglages-onglet[data-section="themes"]');
    await capture('themes-menthe');
    await cliquer('.carte[data-theme="minuit"]');
    await pause(300);
    const dessus = await evaluer(`(() => { const r = document.querySelector('.carte[data-theme="minuit"]').getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e ? e.tagName + '.' + e.className + ' | ' + (e.closest('dialog') ? 'dans dialog' : 'HORS dialog') + ' | ' + JSON.stringify([r.left, r.top, r.width, r.height]) : 'rien'; })()`);
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'minuit', `au centre de la carte : ${dessus}`);
    assert.equal(await evaluer('getComputedStyle(document.body).backgroundColor'), 'rgb(11, 16, 32)');
    await capture('themes-minuit');
    // Le logo (une image) suit l'accent du thème : teinte tournée, sans halo ni tuile.
    assert.equal(await evaluer('document.querySelector("#barre .titre-logo img.logo-marque").naturalWidth'), 192, 'le logo est chargé');
    assert.equal(await evaluer('getComputedStyle(document.documentElement).getPropertyValue("--logo-teinte").trim()'), '-3deg');
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-logo img")).filter'), 'hue-rotate(-3deg)', 'seulement la teinte : pas de halo');
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-nom .marque-fin")).filter'), 'hue-rotate(-3deg) brightness(1.25)', 'le nom suit le thème comme le logo');
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-logo")).backgroundColor'), 'rgba(0, 0, 0, 0)');
    await pause(300);
    assert.equal((await reglages()).theme, 'minuit');
    await cliquer('.carte[data-theme="clair"]');
    assert.equal(await evaluer('getComputedStyle(document.body).backgroundColor'), 'rgb(244, 247, 250)');
    await capture('themes-clair');
    // Thème clair : toujours pas de tuile derrière le logo, et sa teinte suit l'accent du thème.
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-logo")).backgroundColor'), 'rgba(0, 0, 0, 0)');
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-nom .marque-fin")).filter'), 'hue-rotate(-58deg) brightness(0.75)', 'thème clair : dégradé assombri');
    assert.equal(await evaluer('getComputedStyle(document.querySelector("#barre .titre-nom .marque-debut")).color'), 'rgb(28, 36, 48)', 'thème clair : « Dev » prend la couleur du texte');
    assert.equal(await evaluer('getComputedStyle(document.documentElement).getPropertyValue("--logo-teinte").trim()'), '-58deg');
  });

  await essai('réglages : une disposition prête à l’emploi se rapplique (Concentration masque l’aperçu)', async () => {
    await cliquer('.reglages-onglet[data-section="disposition"]');
    await capture('reglages-disposition');
    await cliquer('.carte[data-disposition="concentration"]');
    assert.equal(await evaluer('document.querySelector(\'section[data-fenetre="apercu"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'section[data-fenetre="diagnostics"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'.bouton-fenetre[data-bouton="apercu"]\').getAttribute("aria-pressed")'), 'false');
    await cliquer('.carte[data-disposition="defaut"]');
    assert.equal(await evaluer('document.querySelector(\'section[data-fenetre="apercu"]\').hidden'), false);
  });

  await essai('réglages : « Bordures » retire la bordure de toutes les fenêtres', async () => {
    assert.equal(await evaluer('getComputedStyle(document.querySelector(\'section[data-fenetre="editeur"]\')).borderTopColor !== "rgba(0, 0, 0, 0)"'), true);
    await cliquer('.interrupteur input');
    assert.equal(await evaluer('document.getElementById("espace").classList.contains("sans-bordures")'), true);
    assert.equal(await evaluer('getComputedStyle(document.querySelector(\'section[data-fenetre="editeur"]\')).borderTopColor'), 'rgba(0, 0, 0, 0)');
    await cliquer('.interrupteur input');
    assert.equal(await evaluer('document.getElementById("espace").classList.contains("sans-bordures")'), false);
  });

  await essai('Échap ferme les réglages ; Ctrl + virgule les rouvre', async () => {
    await echap();
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), false);
    await touche(',', 'Comma', 188, 2);
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), true);
    await evaluer('document.querySelector("dialog.reglages").close()');
  });

  // ------------------------------------------------------------------------------- explorateur (racine = le projet)
  await essai('explorateur : flèches du clavier, Origine et Fin', async () => {
    await cliquer('.noeud[data-chemin="/mon-site/index.html"] .noeud-nom');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/README.md');
    await touche('End', 'End', 35);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/style.css');
    await touche('Home', 'Home', 36);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/index.html');
    await touche('ArrowUp', 'ArrowUp', 38); // déjà en haut : ne bouge pas
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/index.html');
    await capture('explorateur-arbre');
  });

  await essai('explorateur : ouvrir un fichier (double-clic) l’ouvre dans un onglet de l’éditeur', async () => {
    const c = await centre('.noeud[data-chemin="/mon-site/style.css"] .noeud-nom');
    for (const n of [1, 2]) {
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: n });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: n });
    }
    await pause(150);
    assert.equal(await evaluer('document.querySelector(\'.onglet[data-chemin="/mon-site/style.css"]\').getAttribute("aria-selected")'), 'true');
    assert.equal(await evaluer('document.activeElement.classList.contains("editeur-champ")'), true, 'le focus passe dans l’éditeur');
  });

  await essai('explorateur : nouveau fichier (créé à côté du fichier sélectionné)', async () => {
    await cliquer('[data-action="nouveau-fichier"]');
    assert.equal(await evaluer('document.querySelector("dialog.petite")?.open'), true);
    assert.equal(await evaluer('document.activeElement.id'), 'petite-champ');
    await taper('notes.txt');
    await capture('explorateur-dialogue-nom');
    await entree();
    assert.equal(await evaluer('document.querySelector("dialog.petite")'), null);
    assert.ok((await noeuds()).includes('/mon-site/notes.txt'));
    assert.equal(await evaluer('document.querySelector(\'.noeud[data-chemin="/mon-site/notes.txt"]\').getAttribute("aria-selected")'), 'true');
  });

  await essai('explorateur : un nom invalide ou déjà pris est refusé avec un message, le dialogue reste ouvert', async () => {
    await cliquer('[data-action="nouveau-fichier"]');
    await taper('a/b');
    await entree();
    assert.match(await texteDe('#petite-erreur'), /« \//);
    assert.equal(await evaluer('document.querySelector("dialog.petite").open'), true);
    await evaluer('document.getElementById("petite-champ").select()');
    await taper('index.html');
    await entree();
    assert.match(await texteDe('#petite-erreur'), /existe déjà/);
    await evaluer('document.getElementById("petite-champ").select()');
    await taper('..');
    await entree();
    assert.ok((await texteDe('#petite-erreur')).length > 0);
    await echap();
    assert.equal(await evaluer('document.querySelector("dialog.petite")'), null);
  });

  await essai('explorateur : renommer avec F2 (le nom est présélectionné sans l’extension)', async () => {
    await cliquer('.noeud[data-chemin="/mon-site/notes.txt"] .noeud-nom');
    await touche('F2', 'F2', 113);
    assert.equal(await evaluer('document.getElementById("petite-champ").value'), 'notes.txt');
    assert.equal(await evaluer('(() => { const c = document.getElementById("petite-champ"); return c.value.slice(c.selectionStart, c.selectionEnd); })()'), 'notes');
    await taper('idees');
    await entree();
    const liste = await noeuds();
    assert.ok(liste.includes('/mon-site/idees.txt') && !liste.includes('/mon-site/notes.txt'));
  });

  await essai('explorateur : supprimer demande confirmation ; Annuler (focus par défaut) ne supprime rien', async () => {
    await touche('Delete', 'Delete', 46);
    assert.equal(await evaluer('document.querySelector("dialog.petite").open'), true);
    assert.match(await texteDe('dialog.petite p'), /idees\.txt/);
    assert.match(await evaluer('document.activeElement.textContent'), /Annuler/);
    await capture('explorateur-confirmation');
    await echap();
    assert.ok((await noeuds()).includes('/mon-site/idees.txt'));
    await touche('Delete', 'Delete', 46);
    await cliquer('dialog.petite .bouton.danger');
    assert.ok(!(await noeuds()).includes('/mon-site/idees.txt'));
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-site/idees.txt")'), false);
  });

  await essai('explorateur : un dossier se crée, se remplit, et sa suppression annonce le nombre d’éléments', async () => {
    await cliquer('[data-action="nouveau-dossier"]');
    await taper('docs');
    await entree();
    assert.ok((await noeuds()).includes('/mon-site/docs'));
    await cliquer('[data-action="nouveau-fichier"]'); // le dossier est sélectionné : le fichier y entre
    await taper('guide.md');
    await entree();
    assert.ok((await noeuds()).includes('/mon-site/docs/guide.md'));
    await cliquer('.noeud[data-chemin="/mon-site/docs"] .noeud-nom');
    await touche('Delete', 'Delete', 46);
    assert.match(await texteDe('dialog.petite p'), /son seul élément/);
    await echap();
  });

  await essai('explorateur : importer un vrai .zip (dossier neuf dans le projet, rien d’écrasé)', async () => {
    const zip = await creerZip([
      { chemin: '/index.html', type: 'fichier', contenu: new TextEncoder().encode('<p>importé</p>'), modifie: 0 },
      { chemin: '/img', type: 'dossier', contenu: null, modifie: 0 },
      { chemin: '/img/a.txt', type: 'fichier', contenu: new TextEncoder().encode('é'), modifie: 0 },
    ]);
    const chemin = path.join(dossierTmp, 'projet-import.zip');
    fs.writeFileSync(chemin, zip);
    const doc = await cdp('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.explorateur input[type=file]' });
    await cdp('DOM.setFileInputFiles', { files: [chemin], nodeId });
    await pause(400);
    assert.match(await texteDe('.explorateur-message[role=status]'), /3 éléments importés dans « \/mon-site\/projet-import »/);
    await capture('explorateur-import');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/mon-site/projet-import/img/a.txt")'), 'é');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/mon-site/index.html").includes("Bonjour")'), true, 'le fichier existant est intact');
    await cdp('DOM.setFileInputFiles', { files: [chemin], nodeId });
    await pause(400);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-site/projet-import (2)/index.html")'), true);
  });

  await essai('explorateur : une archive fausse est refusée en français, sans rien ajouter', async () => {
    const avant = await evaluer('window.baydeckWeb.disque.nombre()');
    const doc = await cdp('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.explorateur input[type=file]' });
    const faux = path.join(dossierTmp, 'faux.zip');
    fs.writeFileSync(faux, 'ceci n’est pas une archive zip, loin de là, vraiment pas du tout');
    await cdp('DOM.setFileInputFiles', { files: [faux], nodeId });
    await pause(400);
    assert.match(await texteDe('.explorateur-message[role=status]'), /Import impossible : ce n’est pas un fichier \.zip/);
    assert.equal(await evaluer('window.baydeckWeb.disque.nombre()'), avant);
  });

  await essai('explorateur : exporter télécharge un .zip valide (dossier sélectionné, puis tout le projet)', async () => {
    await evaluer(`(() => {
      window.__telecharge = null;
      const original = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) {
          window.__telecharge = { nom: this.download, promesse: fetch(this.href).then((r) => r.arrayBuffer()).then((b) => Array.from(new Uint8Array(b))) };
          return;
        }
        original.call(this);
      };
    })()`);
    const exporter = async () => {
      await evaluer('window.__telecharge = window.__telecharge && null; document.querySelector(\'[data-action="exporter"]\').click()');
      return { nom: await evaluer('window.__telecharge?.nom'), entrees: await lireZip(new Uint8Array(await evaluer('window.__telecharge.promesse'))) };
    };
    assert.equal(await evaluer('window.baydeckWeb.disque.type(document.querySelector(\'.noeud[aria-selected="true"]\')?.dataset.chemin)'), 'dossier');
    const dossier = await exporter();
    assert.match(dossier.nom, /^projet-import( \(2\))?\.zip$/);
    assert.deepEqual(dossier.entrees.map((e) => e.chemin).sort(), ['/img', '/img/a.txt', '/index.html']);
    const zone = await evaluer('(() => { const r = document.querySelector(".explorateur-arbre").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 6 }; })()');
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: zone.x, y: zone.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: zone.x, y: zone.y, button: 'left', clickCount: 1 });
    await pause(80);
    assert.equal(await evaluer('document.querySelector(\'.noeud[aria-selected="true"]\')'), null);
    const tout = await exporter();
    assert.equal(tout.nom, 'mon-site.zip');
    const chemins = tout.entrees.map((e) => e.chemin);
    assert.ok(chemins.includes('/index.html') && chemins.includes('/projet-import/img/a.txt') && chemins.includes('/docs/guide.md'), chemins.join(', '));
    assert.match(new TextDecoder().decode(tout.entrees.find((e) => e.chemin === '/index.html').contenu), /Bonjour/);
  });

  await essai('explorateur : importer et exporter restent côte à côte, même dans une fenêtre étroite', async () => {
    const positions = () => evaluer(`(() => {
      const b = (a) => { const r = document.querySelector('.explorateur-outils [data-action="' + a + '"]').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), droite: Math.round(r.right) }; };
      const barre = document.querySelector('.explorateur-outils').getBoundingClientRect();
      return { importer: b('importer'), exporter: b('exporter'), nf: b('nouveau-fichier'), bord: Math.round(barre.right) };
    })()`);
    const etat = (largeur, hauteur = 0.5) => `window.baydeckWeb.fenetres.appliquerEtat({ ...window.baydeckWeb.fenetres.etat(), explorateur: { rect: [0, 0, ${largeur} / 1270, ${hauteur}], visible: true } })`;
    for (const largeur of [260, 180, 130]) {
      await evaluer(etat(largeur));
      await pause(80);
      const p = await positions();
      assert.equal(p.importer.y, p.exporter.y, `${largeur} px : importer et exporter sur la même ligne`);
      assert.ok(p.exporter.x - p.importer.droite <= 3 && p.exporter.x >= p.importer.droite, `${largeur} px : côte à côte (écart ${p.exporter.x - p.importer.droite})`);
      assert.ok(p.exporter.droite <= p.bord + 1, `${largeur} px : le bouton d'export ne dépasse pas de la fenêtre`);
      if (largeur >= 180) assert.equal(p.nf.y, p.importer.y, `${largeur} px : les six boutons tiennent sur une seule ligne`);
    }
    await capture('explorateur-etroit');
    await evaluer(etat(0.16 * 1270, 0.78)); // on remet la taille d'origine de la fenêtre
  });

  // ------------------------------------------------------------------------------- explorateur : menu, presse-papiers, icônes, glisser-déposer
  const EXPL = '.explorateur-arbre';
  const ligneExpl = (chemin) => `${EXPL} .noeud[data-chemin="${chemin}"]`;
  const clicDroit = (selecteur) => evaluer(`(() => { const e = document.querySelector(${JSON.stringify(selecteur)}); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + r.height / 2 })); })()`);
  const elementsMenu = () => evaluer('[...document.querySelectorAll(".menu .menu-element")].map((b) => b.textContent)');
  const choisirMenu = async (texte) => {
    const i = (await elementsMenu()).indexOf(texte);
    assert.ok(i >= 0, `« ${texte} » est dans le menu (${(await elementsMenu()).join(' | ')})`);
    await cliquer(`.menu .menu-element:nth-child(${i + 1})`);
    await pause(250);
  };
  const messageExpl = () => evaluer('document.querySelector(".explorateur-message[role=\\"status\\"]")?.textContent ?? ""');

  await essai('explorateur : nom du projet en tête, icône par type de fichier, fichiers cachés (menu du vide, réglage gardé)', async () => {
    await evaluer(`(async () => { const d = window.baydeckWeb.disque; for (const [c, t] of Object.entries({ 'index.html': '<p>x</p>', 'style.css': 'a{}', 'app.js': 'let a;', 'data.json': '{}', 'README.md': '# x', 'logo.png': 'png', 'notes.txt': 'n', '.env': 'A=1', 'src/main.js': 'let b;' })) await d.ecrire('/exo-test/' + c, t); })()`);
    await evaluer('location.hash = "#projet/exo-test"');
    await pause(600);
    assert.equal(await texteDe('.explorateur-projet'), 'exo-test');
    assert.equal(await evaluer('getComputedStyle(document.querySelector(".explorateur-projet")).textTransform'), 'uppercase');
    for (const [nom, genre] of [['index.html', 't-html'], ['style.css', 't-css'], ['app.js', 't-js'], ['data.json', 't-json'], ['README.md', 't-md'], ['logo.png', 't-image'], ['notes.txt', 't-texte']]) {
      assert.equal(await evaluer(`document.querySelector('${ligneExpl('/exo-test/' + nom)} .noeud-icone').classList.contains('${genre}')`), true, `${nom} : ${genre}`);
    }
    assert.notEqual(await evaluer(`document.querySelector('${ligneExpl('/exo-test/index.html')} .noeud-icone').innerHTML`), await evaluer(`document.querySelector('${ligneExpl('/exo-test/style.css')} .noeud-icone').innerHTML`));
    await capture('explorateur-icones');
    assert.ok((await noeuds()).includes('/exo-test/.env'), 'par défaut les fichiers cachés sont visibles');
    await clicDroit(EXPL); // le vide de l'arbre
    assert.deepEqual(await elementsMenu(), ['Nouveau fichier à la racine', 'Nouveau dossier à la racine', 'Afficher les fichiers cachés']);
    assert.equal(await evaluer('document.querySelector(".menu .menu-element[aria-checked]").getAttribute("aria-checked")'), 'true');
    // un clic gauche ailleurs ferme le menu, même dans le vide de l'arbre où il a été ouvert (ou sur une ligne)
    // un point du vide de l'arbre (la cible du clic est l'arbre lui-même), à gauche du menu
    const coin = await evaluer(`(() => { const arbre = document.querySelector('${EXPL}'); const r = arbre.getBoundingClientRect(); for (let y = r.bottom - 4; y > r.top; y -= 4) if (document.elementFromPoint(r.left + 8, y) === arbre) return { x: r.left + 8, y }; return null; })()`);
    assert.ok(coin, 'le vide de l’arbre existe');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: coin.x, y: coin.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: coin.x, y: coin.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: coin.x, y: coin.y, button: 'left', clickCount: 1 });
    await pause(200);
    assert.equal(await evaluer('!!document.querySelector(".menu")'), false, 'clic gauche dans le vide : le menu se ferme');
    await clicDroit(EXPL); // le menu s'ouvre au milieu de l'arbre : on clique sur une ligne du haut, hors du menu
    await cliquer(ligneExpl('/exo-test/src'));
    assert.equal(await evaluer('!!document.querySelector(".menu")'), false, 'clic gauche sur une ligne : le menu se ferme');
    await clicDroit(ligneExpl('/exo-test/README.md'));
    await cliquer(ligneExpl('/exo-test/src'));
    assert.equal(await evaluer('!!document.querySelector(".menu")'), false, 'clic gauche sur une autre ligne : le menu se ferme');
    await clicDroit(EXPL);
    await choisirMenu('Afficher les fichiers cachés');
    assert.equal((await noeuds()).includes('/exo-test/.env'), false, 'les fichiers dont le nom commence par un point sont masqués');
    await pause(300);
    assert.equal((await reglages()).explorateur.caches, false, 'le choix est enregistré');
    await clicDroit(EXPL);
    await choisirMenu('Afficher les fichiers cachés');
    assert.ok((await noeuds()).includes('/exo-test/.env'));
  });

  await essai('explorateur : menu du clic droit sur un fichier ; copier, coller, dupliquer, couper (et Ctrl + C / X / V) ; un dossier ne se colle pas dans lui-même', async () => {
    await clicDroit(ligneExpl('/exo-test/notes.txt'));
    assert.deepEqual(await elementsMenu(), ['Ouvrir', 'Nouveau fichier ici', 'Nouveau dossier ici', 'Renommer', 'Copier', 'Couper', 'Dupliquer', 'Supprimer', 'Afficher les fichiers cachés']);
    assert.equal(await evaluer(`document.querySelector('${ligneExpl('/exo-test/notes.txt')}').classList.contains('selectionne')`), true, 'le clic droit sélectionne la ligne');
    await capture('explorateur-menu');
    await choisirMenu('Dupliquer');
    assert.ok((await noeuds()).includes('/exo-test/notes (copie).txt'));
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/notes (copie).txt")'), 'n');
    await clicDroit(ligneExpl('/exo-test/notes.txt'));
    await choisirMenu('Dupliquer');
    assert.ok((await noeuds()).includes('/exo-test/notes (copie 2).txt'), 'les copies se numérotent');
    // copier puis coller dans un dossier : l'original reste
    await cliquer(ligneExpl('/exo-test/style.css'));
    await clicDroit(ligneExpl('/exo-test/style.css'));
    await choisirMenu('Copier');
    assert.match(await messageExpl(), /« style\.css » copié/);
    await clicDroit(ligneExpl('/exo-test/src'));
    assert.ok((await elementsMenu()).includes('Coller ici'));
    await choisirMenu('Coller ici');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/style.css")'), 'a{}');
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/style.css")'), true);
    // Ctrl + C puis Ctrl + V sur un fichier de ce dossier : une copie à côté (le nom existe déjà)
    await cliquer(ligneExpl('/exo-test/src/style.css'));
    await touche('c', 'KeyC', 67, 2);
    await touche('v', 'KeyV', 86, 2);
    assert.ok((await noeuds()).includes('/exo-test/src/style (copie).css'));
    // couper puis coller : le fichier change de dossier
    await cliquer(ligneExpl('/exo-test/data.json'));
    await touche('x', 'KeyX', 88, 2);
    assert.match(await messageExpl(), /« data\.json » coupé/);
    await cliquer(ligneExpl('/exo-test/src'));
    await touche('v', 'KeyV', 86, 2);
    await pause(200);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/data.json")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/data.json")'), '{}');
    await touche('v', 'KeyV', 86, 2); // le presse-papiers est vide après un « couper »
    assert.equal(await messageExpl(), 'Rien à coller : copie ou coupe d’abord un fichier ou un dossier.');
    // un dossier dans lui-même est refusé
    await cliquer(ligneExpl('/exo-test/src'));
    await touche('c', 'KeyC', 67, 2);
    await touche('v', 'KeyV', 86, 2);
    assert.match(await messageExpl(), /lui-même/, 'coller un dossier dans lui-même est refusé et expliqué');
    assert.equal((await noeuds()).some((n) => n.startsWith('/exo-test/src/src')), false);
  });

  await essai('explorateur : glisser un fichier dans un dossier le déplace ; refus dans lui-même ou au même endroit', async () => {
    const glisserExpl = (source, cible) => evaluer(`(() => {
      const dt = new DataTransfer();
      const s = document.querySelector(${JSON.stringify(ligneExpl(source))});
      const c = ${cible === null ? `document.querySelector('${EXPL}')` : `document.querySelector(${JSON.stringify(ligneExpl(cible))})`};
      s.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const survol = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
      c.dispatchEvent(survol);
      const accepte = survol.defaultPrevented;
      const marque = !!document.querySelector('.explorateur-arbre .depot, .explorateur-arbre.depot-racine');
      c.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      s.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      return { accepte, marque };
    })()`);
    assert.equal(await evaluer(`document.querySelector('${ligneExpl('/exo-test/notes.txt')}').draggable`), true);
    const r = await glisserExpl('/exo-test/notes.txt', '/exo-test/src');
    assert.deepEqual(r, { accepte: true, marque: true });
    await pause(300);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/src/notes.txt")'), true);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/notes.txt")'), false);
    assert.equal(await evaluer(`!document.querySelector('${EXPL} .depot')`), true, 'la marque de dépôt disparaît');
    // un dossier ne se dépose pas dans lui-même, ni un fichier dans son dossier actuel
    assert.equal((await glisserExpl('/exo-test/src', '/exo-test/src')).accepte, false);
    assert.equal((await glisserExpl('/exo-test/src/notes.txt', '/exo-test/src')).accepte, false);
    // déposer sur le vide de l'arbre : retour à la racine du projet
    const v = await glisserExpl('/exo-test/src/notes.txt', null);
    assert.equal(v.accepte, true);
    await pause(300);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/notes.txt")'), true);
    // le dossier src est déplié et son contenu suit : un nouveau nom libre est cherché si besoin n'est pas nécessaire ici (jamais d'écrasement)
    await evaluer('window.baydeckWeb.disque.ecrire("/exo-test/src/notes.txt", "autre")');
    const e = await glisserExpl('/exo-test/src/notes.txt', null);
    await pause(300);
    assert.match(await messageExpl(), /existe déjà/);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/notes.txt")'), 'n', 'rien n’est écrasé');
    void e;
  });

  await essai('explorateur : déposer des fichiers ou un .zip de l’ordinateur (rien d’écrasé)', async () => {
    const zip = Buffer.from(await creerZip([{ chemin: '/a.txt', type: 'fichier', contenu: new TextEncoder().encode('dans le zip'), modifie: 0 }])).toString('base64');
    const deposer = (cible, script) => evaluer(`(() => {
      const dt = new DataTransfer();
      ${script}
      const c = ${cible === null ? `document.querySelector('${EXPL}')` : `document.querySelector(${JSON.stringify(ligneExpl(cible))})`};
      const survol = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
      c.dispatchEvent(survol);
      c.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return survol.defaultPrevented;
    })()`);
    assert.equal(await deposer('/exo-test/src', `dt.items.add(new File(['bonjour'], 'depose.txt'));`), true);
    await pause(400);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/depose.txt")'), 'bonjour');
    assert.match(await messageExpl(), /1 élément déposé dans « src »/);
    // même nom : une copie à côté, jamais d'écrasement
    await evaluer('window.baydeckWeb.disque.ecrire("/exo-test/src/depose.txt", "changé")');
    await deposer('/exo-test/src', `dt.items.add(new File(['bonjour'], 'depose.txt'));`);
    await pause(400);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/depose.txt")'), 'changé');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/depose (copie).txt")'), 'bonjour');
    // un fichier déposé sur une ligne de fichier va dans le dossier de ce fichier ; sur le vide : la racine du projet
    await deposer('/exo-test/logo.png', `dt.items.add(new File(['x'], 'a.bin'));`);
    await pause(300);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/exo-test/a.bin")'), true);
    // un .zip déposé est importé comme dossier (comme le bouton « Importer »), ici dans le dossier visé
    await deposer('/exo-test/src', `const o = Uint8Array.from(atob('${zip}'), (c) => c.charCodeAt(0)); dt.items.add(new File([o], 'pack.zip'));`);
    await pause(500);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/exo-test/src/pack/a.txt")'), 'dans le zip');
    // le glisser venu d'ailleurs sans fichier (du texte par exemple) n'est pas accepté
    assert.equal(await deposer(null, `dt.setData('text/plain', 'bonjour');`), false);
    await capture('explorateur-depose');
  });

  await essai('explorateur : nettoyage du projet d’essai et retour à mon-site', async () => {
    await evaluer('location.hash = "#projet/mon-site"');
    await pause(500);
    await evaluer('window.baydeckWeb.disque.supprimer("/exo-test")');
    await pause(200);
  });

  // ------------------------------------------------------------------------------- éditeur
  const CHAMP = '.editeur:not([hidden]) .editeur-zone:not([hidden]) .editeur-champ';
  const champ = (expr) => evaluer(`(() => { const t = document.querySelector('${CHAMP}'); return ${expr}; })()`);
  const onglet = (chemin) => `.editeur:not([hidden]) .onglet[data-chemin="${chemin}"]`;
  const ouvrirFichier = async (chemin) => {
    await evaluer(`window.baydeckWeb.editeurs.get('mon-site').ouvrir(${JSON.stringify(chemin)})`);
    await pause(80);
  };
  const disque = (expr) => evaluer(`window.baydeckWeb.disque.${expr}`);
  /** Fait défiler le champ et attend l'événement « scroll » (Chromium le livre à l'image suivante, pas tout de suite). */
  const defiler = (affectations) => evaluer(`new Promise((ok) => { const t = document.querySelector('${CHAMP}'); const fin = () => setTimeout(ok, 60); t.addEventListener('scroll', fin, { once: true }); setTimeout(ok, 1500); ${affectations}; })`);
  const placer = (debut, fin = debut) => evaluer(`(() => { const t = document.querySelector('${CHAMP}'); t.focus(); t.setSelectionRange(${debut}, ${fin}); })()`);

  await essai('éditeur : le contenu du fichier, les numéros de ligne et la barre d’état', async () => {
    await ouvrirFichier('/mon-site/style.css');
    const texte = await disque('lireTexte("/mon-site/style.css")');
    assert.equal(await champ('t.value'), texte);
    const lignes = texte.split('\n').length;
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .gouttiere-texte").textContent.split("\\n").length'), lignes);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-gauche'), 'Ln 1, Col 1');
    assert.match(await texteDe('.editeur:not([hidden]) .statut-droite'), new RegExp(`${lignes} lignes  ·  2 espaces  ·  LF`));
    assert.equal(await champ('t.getAttribute("aria-label")'), 'Éditeur : style.css');
    assert.equal(await champ('t.spellcheck'), false);
    await capture('editeur');
  });

  await essai('éditeur : ouvrir deux fois le même fichier ne crée qu’un onglet', async () => {
    await ouvrirFichier('/mon-site/style.css');
    assert.equal(await evaluer('document.querySelectorAll(\'.editeur:not([hidden]) .onglet\').length'), 1);
  });

  await essai('éditeur : taper marque « modifié » ; le disque ne change qu’à Ctrl + S', async () => {
    const avant = await disque('lireTexte("/mon-site/style.css")');
    await placer(0);
    await taper('/* a */ ');
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/style.css')}').classList.contains('modifie')`), true);
    assert.match(await evaluer(`document.querySelector('${onglet('/mon-site/style.css')}').textContent`), /modifié/);
    assert.equal(await disque('lireTexte("/mon-site/style.css")'), avant, 'rien n’est enregistré tout seul');
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-gauche'), 'Ln 1, Col 9');
    await touche('s', 'KeyS', 83, 2);
    await pause(150);
    assert.equal(await disque('lireTexte("/mon-site/style.css")'), `/* a */ ${avant}`);
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/style.css')}').classList.contains('modifie')`), false);
    assert.match(await texteDe('.editeur:not([hidden]) .statut-message'), /style\.css/);
  });

  await essai('éditeur : Tab indente (2 espaces), Maj + Tab désindente toute la sélection', async () => {
    await evaluer(`(() => { const t = document.querySelector('${CHAMP}'); t.focus(); t.setSelectionRange(0, t.value.length); })()`);
    const avant = await champ('t.value');
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), avant.split('\n').map((l) => (l === '' ? l : `  ${l}`)).join('\n'), 'chaque ligne non vide est indentée');
    assert.equal(await champ('t.selectionStart === 2 && t.selectionEnd > 2'), true, 'la sélection reste sur les mêmes caractères');
    await touche('Tab', 'Tab', 9, 8);
    assert.equal(await champ('t.value'), avant, 'Maj + Tab remet le texte d’origine');
    // Sans sélection : Tab insère jusqu'au prochain taquet.
    await placer(0);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value.slice(0, 2)'), '  ');
    await evaluer(`document.querySelector('${CHAMP}').dispatchEvent(new Event('x'))`);
    await champ('(document.execCommand("undo"), 0)');
  });

  await essai('éditeur : Entrée garde l’indentation et ajoute un niveau après une accolade', async () => {
    const t0 = await champ('t.value');
    const finPremiere = t0.indexOf('\n'); // « body { » (après le commentaire du test précédent)
    await placer(finPremiere);
    await entree();
    assert.equal(await champ('t.value.split("\\n")[1].length'), 2, 'la ligne suivante commence par 2 espaces (un niveau)');
    assert.equal(await champ('t.selectionStart === t.value.indexOf("\\n") + 3'), true, 'le curseur est après l’indentation');
    await champ('(document.execCommand("undo"), 0)');
    assert.equal(await champ('t.value'), t0, 'une seule étape d’annulation défait l’Entrée');
  });

  await essai('éditeur : annuler et rétablir (Ctrl + Z / Ctrl + Y) ; chaque onglet a son propre historique', async () => {
    await ouvrirFichier('/mon-site/script.js');
    const js0 = await champ('t.value');
    await placer(0);
    await taper('// js ');
    await ouvrirFichier('/mon-site/style.css');
    const css0 = await champ('t.value');
    await placer(0);
    await taper('/* css */ ');
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    assert.equal(await champ('t.value'), css0, 'annuler dans style.css défait SA saisie');
    await ouvrirFichier('/mon-site/script.js');
    assert.equal(await champ('t.value'), `// js ${js0}`, 'script.js a gardé sa saisie');
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    assert.equal(await champ('t.value'), js0, 'et son propre historique');
    await touche('y', 'KeyY', 89, 2, undefined, ['redo']);
    assert.equal(await champ('t.value'), `// js ${js0}`, 'rétablir');
  });

  await essai('éditeur : commenter, dupliquer, déplacer, supprimer une ligne, fermeture automatique, aller à la ligne', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/edition.css", "body {\\n  margin: 0;\\n}\\n")');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/edition.css")');
    await pause(400);
    const t0 = await champ('t.value');
    const lignes0 = t0.split('\n');
    const annuler = () => champ('(document.execCommand("undo"), 0)');
    await placer(0);
    await touche('/', 'Slash', 191, 2);
    assert.match(await champ('t.value.split("\\n")[0]'), /^\/\* .* \*\/$/, `Ctrl + / commente la ligne (bloc CSS) : ${JSON.stringify(await champ('t.value.slice(0, 60)'))} ${await champ('document.activeElement === t')}`);
    await touche('/', 'Slash', 191, 2);
    assert.equal(await champ('t.value'), t0, 'Ctrl + / une seconde fois décommente');
    await touche('ArrowDown', 'ArrowDown', 40, 1 | 8);
    assert.equal(await champ('t.value.split("\\n").slice(0, 2).join("|")'), `${lignes0[0]}|${lignes0[0]}`, 'Maj + Alt + Bas duplique la ligne');
    await annuler();
    await placer(0);
    await touche('ArrowDown', 'ArrowDown', 40, 1);
    assert.equal(await champ('t.value.split("\\n")[1]'), lignes0[0], 'Alt + Bas descend la ligne');
    await annuler();
    await placer(0);
    await touche('k', 'KeyK', 75, 2 | 8);
    assert.equal(await champ('t.value.split("\\n")[0]'), lignes0[1], 'Ctrl + Maj + K supprime la ligne');
    await annuler();
    const fin0 = lignes0[0].length;
    await placer(fin0);
    await touche('(', 'Digit9', 57, 0, '(');
    assert.equal(await champ(`t.value.slice(${fin0}, ${fin0 + 2})`), '()', 'taper « ( » ajoute « ) »');
    await touche('Backspace', 'Backspace', 8);
    assert.equal(await champ('t.value'), t0, 'Retour arrière entre « ( » et « ) » efface les deux');
    await touche('g', 'KeyG', 71, 2);
    await pause(300);
    assert.equal(await evaluer("!!document.querySelector('dialog.petite[open]')"), true, 'Ctrl + G ouvre la demande de ligne');
    await taper('2');
    assert.equal(await evaluer("document.querySelector('dialog.petite input').value"), '2', 'le numéro est saisi');
    await entree();
    await pause(300);
    assert.equal(await champ('t.selectionStart + ":" + (t.value.indexOf("\\n") + 1) + ":" + document.querySelectorAll("dialog[open]").length'), `${lignes0[0].length + 1}:${lignes0[0].length + 1}:0`, 'le curseur est au début de la ligne 2');
  });

  await essai('éditeur : les onglets se parcourent aux flèches ; Échap puis Tab laisse sortir l’éditeur', async () => {
    await evaluer(`document.querySelector('${onglet('/mon-site/script.js')}').focus()`);
    await touche('ArrowLeft', 'ArrowLeft', 37);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .onglet[aria-selected=true]").dataset.chemin'), '/mon-site/style.css');
    await placer(0);
    await echap();
    assert.match(await texteDe('.editeur:not([hidden]) .statut-message'), /Tab/);
    await touche('Tab', 'Tab', 9);
    assert.equal(await evaluer('document.activeElement.classList.contains("editeur-champ")'), false, 'le focus a quitté le champ');
    const avant = await champ('t.value');
    await placer(0);
    await touche('Tab', 'Tab', 9);
    assert.notEqual(await champ('t.value'), avant, 'après avoir quitté, Tab indente de nouveau');
    await champ('(document.execCommand("undo"), 0)');
  });

  await essai('éditeur : la ligne courante suit le curseur et disparaît pendant une sélection', async () => {
    await placer(0);
    const ligne3 = await champ('t.value.split("\\n").slice(0, 2).join("\\n").length + 1');
    await placer(ligne3);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .ligne-courante").style.transform'), 'translateY(40px)');
    await placer(2, 9);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .ligne-courante").hidden'), true);
    assert.match(await texteDe('.editeur:not([hidden]) .statut-gauche'), /7 sélectionnés/);
  });

  await essai('éditeur : les numéros de ligne suivent le défilement', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/long.txt", Array.from({ length: 300 }, (_, i) => "ligne " + (i + 1)).join("\\n"))');
    await ouvrirFichier('/mon-site/long.txt');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .gouttiere-texte").textContent.split("\\n").length'), 300);
    assert.equal(await champ('getComputedStyle(document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .gouttiere")).getPropertyValue("width") !== ""'), true);
    await defiler('t.scrollTop = 1000');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .gouttiere").scrollTop'), await champ('t.scrollTop'));
    assert.ok((await champ('t.scrollTop')) >= 900, 'le champ a bien défilé');
    // Taper en bas du fichier ne perd pas la gouttière : 300 lignes + 1.
    await placer(await champ('t.value.length'));
    await entree();
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .gouttiere-texte").textContent.split("\\n").length'), 301);
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
  });

  await essai('éditeur : fins de ligne CRLF et BOM conservés à l’enregistrement', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/win.txt", new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("a\\r\\nb\\r\\nc")]))');
    await ouvrirFichier('/mon-site/win.txt');
    assert.equal(await champ('t.value'), 'a\nb\nc', 'le champ ne contient que des \\n');
    assert.match(await texteDe('.editeur:not([hidden]) .statut-droite'), /CRLF/);
    await placer(1);
    await taper('X');
    await touche('s', 'KeyS', 83, 2);
    await pause(150);
    assert.deepEqual(await evaluer('Array.from(window.baydeckWeb.disque.lire("/mon-site/win.txt"))'), [0xef, 0xbb, 0xbf, 0x61, 0x58, 0x0d, 0x0a, 0x62, 0x0d, 0x0a, 0x63]);
    // Et un fichier aux fins de ligne mélangées est annoncé, puis uniformisé.
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/mixte.txt", "a\\r\\nb\\r\\nc\\nd")');
    await ouvrirFichier('/mon-site/mixte.txt');
    assert.equal(await evaluer('document.querySelector(".editeur-bandeau").hidden'), false);
    await placer(0);
    await taper('Z');
    await touche('s', 'KeyS', 83, 2);
    await pause(150);
    assert.equal(await disque('lireTexte("/mon-site/mixte.txt")'), 'Za\r\nb\r\nc\r\nd');
    assert.equal(await evaluer('document.querySelector(".editeur-bandeau").hidden'), true);
  });

  await essai('éditeur : un fichier binaire, non UTF-8 ou trop gros n’est pas ouvert (message, pas de champ)', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/image.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]))');
    await ouvrirFichier('/mon-site/image.png');
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .editeur-zone:not([hidden])").length'), 0, 'pas de champ de saisie');
    assert.match(await texteDe('.editeur:not([hidden]) .editeur-nontexte:not([hidden])'), /n’est pas du texte/);
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/latin1.txt", new Uint8Array([0x63, 0x61, 0x66, 0xe9]))');
    await ouvrirFichier('/mon-site/latin1.txt');
    assert.match(await texteDe('.editeur:not([hidden]) .editeur-nontexte:not([hidden])'), /pas en UTF-8/);
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/gros.txt", new Uint8Array(1100000).fill(97))');
    await ouvrirFichier('/mon-site/gros.txt');
    assert.match(await texteDe('.editeur:not([hidden]) .editeur-nontexte:not([hidden])'), /trop gros.*1,0 Mo/);
    assert.match(await texteDe('.editeur:not([hidden]) .statut-gauche') || '', /^$/, 'pas de position pour un fichier non texte');
    await capture('editeur-binaire');
    for (const f of ['image.png', 'latin1.txt', 'gros.txt']) await evaluer(`window.baydeckWeb.editeurs.get('mon-site').fermer("/mon-site/${f}")`);
    await pause(100);
  });

  await essai('éditeur : fermer un onglet modifié demande quoi faire (Enregistrer par défaut) ; Annuler le garde', async () => {
    await ouvrirFichier('/mon-site/script.js');
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    await placer(0);
    await taper('// perdu ? ');
    await cliquer(`${onglet('/mon-site/script.js')} .onglet-fermer`);
    assert.equal(await evaluer('document.querySelector("dialog.petite").open'), true);
    assert.deepEqual(await evaluer('[...document.querySelectorAll("dialog.petite .bouton")].map((b) => b.textContent)'), ['Enregistrer', 'Ne pas enregistrer', 'Annuler']);
    assert.match(await evaluer('document.activeElement.textContent'), /Enregistrer/);
    await capture('editeur-fermeture');
    await cliquer('dialog.petite .bouton:nth-child(3)'); // Annuler
    assert.equal(await evaluer(`!!document.querySelector('${onglet('/mon-site/script.js')}')`), true, 'l’onglet est toujours là');
    await cliquer(`${onglet('/mon-site/script.js')} .onglet-fermer`);
    await cliquer('dialog.petite .bouton:nth-child(2)'); // Ne pas enregistrer
    assert.equal(await evaluer(`!!document.querySelector('${onglet('/mon-site/script.js')}')`), false);
    assert.doesNotMatch(await disque('lireTexte("/mon-site/script.js")'), /perdu/, 'rien n’a été enregistré');
  });

  await essai('éditeur : « Enregistrer » à la fermeture enregistre puis ferme', async () => {
    await ouvrirFichier('/mon-site/script.js');
    await placer(0);
    await taper('// gardé ');
    await cliquer(`${onglet('/mon-site/script.js')} .onglet-fermer`);
    await cliquer('dialog.petite .bouton:nth-child(1)');
    await pause(200);
    assert.equal(await evaluer(`!!document.querySelector('${onglet('/mon-site/script.js')}')`), false);
    assert.match(await disque('lireTexte("/mon-site/script.js")'), /^\/\/ gardé /);
  });

  await essai('éditeur : renommer le fichier dans l’explorateur renomme son onglet ; le supprimer le marque (barré) et enregistrer le recrée', async () => {
    await ouvrirFichier('/mon-site/README.md');
    await placer(0);
    await taper('Salut ');
    await cliquer('.noeud[data-chemin="/mon-site/README.md"] .noeud-nom');
    await touche('F2', 'F2', 113);
    assert.equal(await evaluer('document.querySelector("dialog.petite")?.open'), true, 'la boîte de renommage s’ouvre');
    await taper('LISEZMOI');
    await entree();
    assert.equal(await evaluer(`!!document.querySelector('${onglet('/mon-site/LISEZMOI.md')}')`), true, `l’onglet suit le nouveau nom (onglets : ${await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouverts().join(", ")')} ; disque : ${await evaluer('window.baydeckWeb.disque.lister("/mon-site").map((n) => n.nom).join(", ")')})`);
    assert.equal(await champ('t.value.startsWith("Salut ")'), true, 'les modifications ne sont pas perdues par le renommage');
    await cliquer('.noeud[data-chemin="/mon-site/LISEZMOI.md"] .noeud-nom');
    await touche('Delete', 'Delete', 46);
    await cliquer('dialog.petite .bouton.danger');
    await pause(150);
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/LISEZMOI.md')}').classList.contains('supprime')`), true);
    assert.equal(await evaluer('document.querySelector(".editeur-bandeau").hidden'), false);
    assert.equal(await champ('t.value.startsWith("Salut ")'), true, 'le texte est toujours là');
    await placer(0);
    await touche('s', 'KeyS', 83, 2);
    await pause(200);
    assert.match(await disque('lireTexte("/mon-site/LISEZMOI.md")'), /^Salut /);
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/LISEZMOI.md')}').classList.contains('supprime')`), false);
    assert.equal(await evaluer('document.querySelector(".editeur-bandeau").hidden'), true);
  });

  await essai('fermer un projet avec des fichiers modifiés : Annuler / Tout enregistrer / Fermer sans enregistrer', async () => {
    await ouvrirFichier('/mon-site/style.css');
    await placer(0);
    await taper('/* en cours */ ');
    const evt = () => evaluer(`(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()`);
    const boutonsDialogue = () => evaluer('[...document.querySelectorAll("dialog.petite .bouton")].map((b) => b.textContent)');
    assert.equal(await evt(), true, 'fermer la page avec une modification non enregistrée demande confirmation');
    // 1. Quitter vers l'accueil : la question est posée ; Annuler garde le projet ouvert.
    await cliquer('#titre');
    await pause(250);
    assert.match(await texteDe('dialog.petite h2'), /Fermer le projet/);
    assert.match(await texteDe('dialog.petite p'), /mon-site.*1 fichier modifié non enregistré/);
    assert.deepEqual(await boutonsDialogue(), ['Tout enregistrer', 'Fermer sans enregistrer', 'Annuler']);
    assert.equal(await evaluer('document.activeElement.textContent'), 'Tout enregistrer', 'le choix le plus sûr a le focus');
    await capture('fermer-projet');
    await cliquer('dialog.petite .bouton:nth-child(3)');
    await pause(250);
    assert.equal(await evaluer('location.hash'), '#projet/mon-site', 'toujours dans le projet');
    assert.equal(await evaluer('document.getElementById("espace").hidden'), false);
    assert.equal(await champ('t.value.startsWith("/* en cours */ ")'), true);
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/style.css')}').classList.contains('modifie')`), true);
    // Ctrl + S enregistre même si le focus n'est pas dans l'éditeur (il est sur le titre, d'où l'on vient).
    assert.equal(await evaluer('document.activeElement.classList.contains("editeur-champ")'), false);
    await touche('s', 'KeyS', 83, 2);
    await pause(150);
    assert.equal(await evt(), false, 'plus rien à signaler une fois enregistré');
    // 2. Tout enregistrer : on arrive à l'accueil, le fichier est sur le disque, l'onglet est gardé.
    await placer(0);
    await taper('/* deux */ ');
    await cliquer('#titre');
    await pause(250);
    await cliquer('dialog.petite .bouton:nth-child(1)');
    await pause(300);
    assert.equal(await evaluer('location.hash'), '');
    assert.equal(await evaluer('document.getElementById("accueil").hidden'), false);
    assert.equal((await evaluer('window.baydeckWeb.disque.lireTexte("/mon-site/style.css")')).startsWith('/* deux */ '), true);
    assert.equal(await evt(), false);
    await cliquer('.projet[data-projet="mon-site"] .projet-nom');
    await pause(250);
    assert.equal(await evaluer(`document.querySelector('${onglet('/mon-site/style.css')}').classList.contains('modifie')`), false, 'l’onglet est gardé, enregistré');
    // 3. Fermer sans enregistrer : les onglets du projet sont fermés, le disque garde l'ancien texte.
    await placer(0);
    await taper('/* trois */ ');
    await cliquer('#titre');
    await pause(250);
    await cliquer('dialog.petite .bouton:nth-child(2)');
    await pause(300);
    assert.equal(await evaluer('document.getElementById("accueil").hidden'), false);
    assert.equal((await evaluer('window.baydeckWeb.disque.lireTexte("/mon-site/style.css")')).includes('trois'), false);
    assert.equal(await evt(), false);
    await cliquer('.projet[data-projet="mon-site"] .projet-nom');
    await pause(250);
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .onglet").length'), 0, 'les onglets ont été fermés');
    // Sans modification, on quitte sans question.
    await ouvrirFichier('/mon-site/style.css');
    await cliquer('#titre');
    await pause(250);
    assert.equal(await evaluer('!!document.querySelector("dialog[open]")'), false);
    assert.equal(await evaluer('document.getElementById("accueil").hidden'), false);
    await cliquer('.projet[data-projet="mon-site"] .projet-nom');
    await pause(250);
  });

  await essai('éditeur : fermer le dernier onglet rend l’état vide ; la barre d’état se vide', async () => {
    for (const f of await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouverts()')) await evaluer(`window.baydeckWeb.editeurs.get("mon-site").fermer(${JSON.stringify(f)})`);
    await pause(150);
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .onglet").length'), 0);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-vide").hidden'), false);
    assert.match(await texteDe('.editeur:not([hidden]) .editeur-vide'), /Aucun fichier ouvert/);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-gauche'), '');
    for (const sel of ['.editeur:not([hidden]) .editeur-vide', '.editeur:not([hidden]) .editeur-statut', '[data-fenetre="diagnostics"] .diagnostics-vide']) {
      assert.equal(await evaluer(`getComputedStyle(document.querySelector('${sel}')).userSelect`), 'none', `${sel} : le texte ne se sélectionne pas`);
    }
    // le titre du message n'a pas l'allure d'un bouton (il avait pris le style du titre « BayDeck » de la barre du haut)
    const t = await centre('.editeur:not([hidden]) .editeur-vide .titre-vide');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: t.x, y: t.y });
    await pause(150);
    assert.equal(await evaluer('getComputedStyle(document.querySelector(".editeur:not([hidden]) .editeur-vide .titre-vide")).cursor'), 'default');
    assert.equal(await evaluer('getComputedStyle(document.querySelector(".editeur:not([hidden]) .editeur-vide .titre-vide")).backgroundColor'), 'rgba(0, 0, 0, 0)', 'pas de fond au survol');
    // glisser la souris (bouton enfoncé) en travers du message ne sélectionne rien
    const m = await centre('.editeur:not([hidden]) .editeur-vide');
    await glisser({ x: m.x - 150, y: m.y - 30 }, { x: m.x + 150, y: m.y + 30 });
    assert.equal(await evaluer('window.getSelection().toString()'), '', 'rien n’est sélectionné');
    await capture('editeur-vide');
  });

  // ------------------------------------------------------------------------------- coloration et diagnostics
  const COUCHE = '.editeur:not([hidden]) .editeur-zone:not([hidden]) .coloration-pre';
  const ecrire = (nom, texte) => evaluer(`window.baydeckWeb.disque.ecrire("/mon-site/${nom}", ${JSON.stringify(texte)})`);
  const couleurDe = (selecteur) => evaluer(`getComputedStyle(document.querySelector(${JSON.stringify(selecteur)})).color`);
  const variable = (nom) => evaluer(`(() => { const d = document.createElement('i'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue('${nom}'); document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()`);
  /** Position à l'écran du caractère (ligne, colonne) dans la COUCHE colorée, et celle qu'il devrait avoir d'après le champ de saisie. */
  const alignement = (ligne, colonne) => evaluer(`(() => {
    const zone = document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden])');
    const ta = zone.querySelector('.editeur-champ'); const pre = zone.querySelector('.coloration-pre');
    const mesure = document.createElement('span');
    mesure.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:13px/20px ' + getComputedStyle(ta).fontFamily;
    mesure.textContent = 'M'.repeat(50); zone.append(mesure);
    const largeur = mesure.getBoundingClientRect().width / 50; mesure.remove();
    // Décalage entre le haut d'une ligne de 20 px et le haut du glyphe (dû à l'interligne) : mesuré, pas supposé.
    const etalon = document.createElement('div');
    etalon.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;white-space:pre;font:13px/20px ' + getComputedStyle(ta).fontFamily;
    etalon.textContent = 'M'; zone.append(etalon);
    const rr = document.createRange(); rr.selectNodeContents(etalon);
    const decalageY = rr.getBoundingClientRect().top - etalon.getBoundingClientRect().top; etalon.remove();
    const lignes = ta.value.split('\\n');
    const debut = (n) => lignes.slice(0, n).reduce((s, l) => s + l.length + 1, 0);
    const premiere = Number(pre.dataset.premiere);
    const cible = debut(${ligne}) + ${colonne} - debut(premiere);
    let reste = cible; let noeud = null; let decalage = 0;
    const marche = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    for (let n = marche.nextNode(); n; n = marche.nextNode()) { if (reste < n.length) { noeud = n; decalage = reste; break; } reste -= n.length; }
    if (!noeud) return { erreur: 'caractère introuvable dans la couche', premiere, cible };
    const r = document.createRange(); r.setStart(noeud, decalage); r.setEnd(noeud, decalage + 1);
    const re = r.getBoundingClientRect(); const rt = ta.getBoundingClientRect();
    return { x: re.left, y: re.top, attenduX: rt.left + 12 + ${colonne} * largeur - ta.scrollLeft, attenduY: rt.top + 8 + ${ligne} * 20 - ta.scrollTop + decalageY, premiere };
  })()`);

  await essai('coloration : le champ est transparent et la couche montre le même texte, aux couleurs du thème', async () => {
    await ecrire('couleurs.js', "const nom = 'Ada'; // commentaire\nfunction salut(x) { return `a ${x}` + 42; }\n");
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/couleurs.js")');
    await pause(150);
    assert.equal(await champ('getComputedStyle(t).color'), 'rgba(0, 0, 0, 0)', 'le texte du champ est transparent (la couche le montre)');
    assert.equal(await evaluer(`document.querySelector('${COUCHE}').textContent`), await champ('t.value'), 'la couche contient exactement le texte');
    assert.equal(await texteDe(`${COUCHE} .t-motcle`), 'const');
    assert.equal(await texteDe(`${COUCHE} .t-chaine`), "'Ada'");
    assert.equal(await texteDe(`${COUCHE} .t-commentaire`), '// commentaire');
    assert.equal(await texteDe(`${COUCHE} .t-fonction`), 'salut');
    assert.equal(await texteDe(`${COUCHE} .t-nombre`), '42');
    assert.equal(await couleurDe(`${COUCHE} .t-chaine`), await variable('--jaune'));
    assert.equal(await couleurDe(`${COUCHE} .t-motcle`), await variable('--attribut'));
    assert.equal(await champ('getComputedStyle(t).caretColor'), await variable('--accent'), 'le curseur reste visible (couleur d’accent)');
    await capture('coloration');
  });

  await essai('coloration : la couche est superposée au champ au pixel près (police, position, défilement)', async () => {
    const lignes = Array.from({ length: 300 }, (_, i) => `const variable${i} = ${i}; // ${'x'.repeat(i % 7)}${i === 150 ? ' ' + 'très long '.repeat(40) : ''}`);
    await ecrire('long.js', lignes.join('\n'));
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/long.js")');
    await pause(150);
    const memePolice = await evaluer(`(() => { const a = getComputedStyle(document.querySelector('${CHAMP}')); const b = getComputedStyle(document.querySelector('${COUCHE}')); return ['fontFamily', 'fontSize', 'lineHeight', 'tabSize', 'whiteSpace', 'letterSpacing'].every((k) => a[k] === b[k]); })()`);
    assert.equal(memePolice, true, 'même police, même interligne, même tabulation');
    const proche = (a, b, nom) => assert.ok(Math.abs(a - b) < 0.75, `${nom} : ${a} contre ${b}`);
    let m = await alignement(3, 6);
    proche(m.x, m.attenduX, 'x en haut'); proche(m.y, m.attenduY, 'y en haut');
    await defiler('t.scrollTop = 1234');
    m = await alignement(70, 4);
    proche(m.x, m.attenduX, 'x après défilement'); proche(m.y, m.attenduY, 'y après défilement');
    await defiler('t.scrollTop = 20 * 280');
    m = await alignement(290, 2);
    proche(m.x, m.attenduX, 'x en bas'); proche(m.y, m.attenduY, 'y en bas');
    await defiler('t.scrollTop = 20 * 140; t.scrollLeft = 350');
    m = await alignement(150, 60);
    proche(m.x, m.attenduX, 'x défilé à droite'); proche(m.y, m.attenduY, 'y défilé à droite');
  });

  await essai('coloration : seules les lignes visibles (et une marge) sont dessinées ; le défilement lointain redessine', async () => {
    const n = await evaluer(`document.querySelector('${COUCHE}').textContent.split('\\n').length`);
    assert.ok(n < 120, `${n} lignes dessinées sur 300 : seulement la zone visible et sa marge`);
    await defiler('t.scrollTop = 0');
    assert.match(await evaluer(`document.querySelector('${COUCHE}').textContent.slice(0, 20)`), /^const variable0 /);
    await defiler('t.scrollTop = t.scrollHeight');
    assert.match(await evaluer(`document.querySelector('${COUCHE}').textContent`), /variable299 = 299/);
  });

  await essai('coloration : taper recolore tout de suite', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/couleurs.js")');
    await pause(100);
    await placer(0);
    await taper('let zz = 1234;\n');
    assert.equal(await champ('t.value.startsWith("let zz = 1234;")'), true);
    assert.equal(await texteDe(`${COUCHE} .t-motcle`), 'let');
    assert.deepEqual(await evaluer(`[...document.querySelectorAll('${COUCHE} .t-nombre')].map((e) => e.textContent)`), ['1234', '42']);
    assert.equal(await evaluer(`document.querySelector('${COUCHE}').textContent`), await champ('t.value'));
    await champ('(document.execCommand("undo"), 0)');
  });

  await essai('coloration : pendant une saisie par méthode de saisie, le champ est visible et la couche cachée', async () => {
    await champ('(t.dispatchEvent(new CompositionEvent("compositionstart")), 0)');
    assert.notEqual(await champ('getComputedStyle(t).color'), 'rgba(0, 0, 0, 0)', 'le texte en composition est visible');
    assert.equal(await evaluer(`getComputedStyle(document.querySelector('${COUCHE}').parentElement).visibility`), 'hidden');
    await champ('(t.dispatchEvent(new CompositionEvent("compositionend")), 0)');
    assert.equal(await champ('getComputedStyle(t).color'), 'rgba(0, 0, 0, 0)');
    assert.equal(await evaluer(`getComputedStyle(document.querySelector('${COUCHE}').parentElement).visibility`), 'visible');
  });

  await essai('coloration : un texte brut passe par la couche sans couleur (pour marquer les recherches) ; un très gros fichier n’en a pas', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/long.txt")');
    await pause(100);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .coloration").hidden'), false);
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} [class^="t-"]')`), false, 'aucune couleur');
    assert.match(await texteDe(COUCHE), /^ligne 1\nligne 2/, 'le texte affiché est celui du fichier');
    await ecrire('enorme.js', 'a = 1;\n'.repeat(60000));
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/enorme.js")');
    await pause(250);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-zone:not([hidden]) .coloration").hidden'), true, 'au-delà de 300 000 caractères : pas de coloration');
    assert.notEqual(await champ('getComputedStyle(t).color'), 'rgba(0, 0, 0, 0)', 'et le texte reste lisible');
    assert.match(await texteDe('#diagnostics-test, .diagnostics'), /n’est pas analysé/);
    for (const f of ['enorme.js', 'long.js']) await evaluer(`window.baydeckWeb.editeurs.get('mon-site').fermer("/mon-site/${f}")`);
    await pause(100);
  });

  await essai('diagnostics : le JSON invalide est signalé (message, position, ligne, conseil), marqué dans la gouttière et souligné', async () => {
    await ecrire('bad.json', '{\n  "a": 1,\n}\n');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/bad.json")');
    await pause(600);
    assert.equal(await evaluer('document.querySelectorAll(".diagnostics .diagnostic").length'), 1);
    assert.equal(await evaluer('document.querySelector(".diagnostic").dataset.code'), 'json-virgule-finale');
    assert.equal(await texteDe('.diagnostic .diagnostic-message'), 'Virgule en trop avant la fermeture.');
    assert.equal(await texteDe('.diagnostic .diagnostic-position'), 'Ligne 3, colonne 1  ·  Syntaxe');
    assert.equal(await texteDe('.diagnostic .diagnostic-ligne'), '}');
    assert.match(await texteDe('.diagnostic .diagnostic-conseil'), /^Conseil : Supprime la dernière virgule/);
    assert.match(await texteDe('.diagnostics-entete'), /bad\.json.*1 erreur/);
    assert.equal(await texteDe('.editeur:not([hidden]) .gouttiere-texte .g-erreur'), '3');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .diag-erreur')`), false, 'le soulignement dans le code est désactivé par défaut');
    assert.equal(await evaluer('document.querySelector(".diagnostic").tagName'), 'BUTTON', 'une erreur est cliquable');
    assert.match(await texteDe('.diagnostic .diagnostic-position'), /Syntaxe$/, 'l’origine est indiquée');
    assert.match(await texteDe('.editeur:not([hidden]) .statut-droite'), /1 erreur/);
    await capture('diagnostics');
  });

  await essai('diagnostics : cliquer sur un problème amène l’éditeur à l’endroit (sélection de la plage)', async () => {
    await champ('(t.blur(), 0)');
    await cliquer('.diagnostic');
    assert.equal(await evaluer('document.activeElement.classList.contains("editeur-champ")'), true, 'le focus passe à l’éditeur');
    const attendu = await champ('t.value.indexOf("}")');
    assert.equal(await champ('t.selectionStart'), attendu);
    assert.equal(await champ('t.selectionEnd'), attendu + 1);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-gauche'), 'Ln 3, Col 2  ·  1 sélectionné', 'la position affichée est celle de la fin de la sélection, comme dans les éditeurs');
  });

  await essai('diagnostics : la marque d’erreur de la marge annonce le problème au survol et, au clic, ouvre la fenêtre Diagnostics sur lui', async () => {
    const MARQUE = '.editeur:not([hidden]) .gouttiere-texte .g-erreur';
    await evaluer(`document.querySelector('${MARQUE}').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-message'), 'Ligne 3 : Virgule en trop avant la fermeture. (clic : voir dans Diagnostics)');
    await evaluer(`document.querySelector('${MARQUE}').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))`);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-message'), '');
    await evaluer('window.baydeckWeb.fenetres.visible("diagnostics") && window.baydeckWeb.fenetres.basculer("diagnostics")');
    assert.equal(await evaluer('window.baydeckWeb.fenetres.visible("diagnostics")'), false);
    await cliquer(MARQUE);
    assert.equal(await evaluer('window.baydeckWeb.fenetres.visible("diagnostics")'), true, 'la fenêtre s’ouvre');
    assert.equal(await evaluer('document.querySelectorAll(".diagnostic.en-valeur").length'), 1, 'le problème de la ligne est mis en valeur');
    assert.equal(await evaluer('document.querySelector(".diagnostic.en-valeur").dataset.code'), 'json-virgule-finale');
  });

  await essai('diagnostics : corriger le fichier fait disparaître le problème ; aucun problème est annoncé', async () => {
    const virgule = await champ('t.value.indexOf(",")');
    await placer(virgule, virgule + 1);
    await touche('Backspace', 'Backspace', 8);
    await pause(600);
    assert.equal(await champ('t.value.includes(",")'), false);
    assert.equal(await evaluer('document.querySelectorAll(".diagnostics .diagnostic").length'), 0);
    assert.match(await texteDe('.diagnostics'), /Aucun problème/);
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .g-erreur").length'), 0);
    assert.doesNotMatch(await texteDe('.editeur:not([hidden]) .statut-droite'), /erreur/);
    await touche('s', 'KeyS', 83, 2); // enregistré : l'onglet ne reste pas « modifié »
    await pause(150);
  });

  await essai('diagnostics : JavaScript (signes, chaînes), HTML (balises) et CSS, avec des messages écrits en toutes lettres', async () => {
    const verifier = async (nom, texte, code, message, severite = 'erreur') => {
      await ecrire(nom, texte);
      await evaluer(`window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/${nom}")`);
      await pause(550);
      assert.equal(await evaluer('document.querySelector(".diagnostic")?.dataset.code'), code, nom);
      assert.equal(await texteDe('.diagnostic .diagnostic-message'), message, nom);
      assert.equal(await evaluer(`document.querySelector('.diagnostic').classList.contains('${severite}')`), true, `${nom} : ${severite}`);
      assert.ok((await texteDe('.diagnostic .diagnostic-conseil')).length > 20, `${nom} : un conseil`);
    };
    await verifier('a.js', 'f(1, [2)\n', 'mauvaise-fermeture', '« ) » trouvé, mais « ] » était attendu.');
    await verifier('b.js', 'const s = "pas fermée;\n', 'chaine-non-terminee', 'Chaîne jamais fermée : il manque le guillemet de fin.');
    await verifier('c.html', '<div><span>texte</div>\n', 'balise-mal-fermee', '</div> trouvé, mais <span> est encore ouverte.');
    await verifier('d.html', '<ul><li>un</li></ul></ul>\n', 'balise-fermante-orpheline', 'La balise </ul> ne ferme aucune balise ouverte.');
    await verifier('e.css', 'a { color: red;\n', 'ouvert-non-ferme', '« { » n’est jamais fermé.');
    await verifier('f.html', '<p id="x">a</p><p id="x">b</p>\n', 'id-en-double', 'L’identifiant « x » est déjà utilisé plus haut.', 'avertissement');
    assert.match(await texteDe('.diagnostics-entete'), /1 avertissement/);
    await verifier('g.md', '# t\n\n```js\nconst a = 1;\n', 'bloc-code-non-ferme', 'Bloc de code jamais fermé.');
  });

  await essai('diagnostics : le soulignement dans le code se règle (erreurs seulement) ; la marge et la liste restent affichées', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/bad.json")');
    await ecrire('bad2.json', '{"a": 1,}');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/bad2.json")');
    await pause(550);
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .diag-erreur')`), false);
    assert.equal(await evaluer('!!document.querySelector(".editeur-zone:not([hidden]) .g-erreur")'), true, 'icône dans la marge : affichée par défaut');
    await evaluer('window.baydeckWeb.reglages.diagnostics.soulignement = true; window.baydeckWeb.editeurs.get("mon-site").rafraichirDiagnostics()');
    await pause(100);
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .diag-erreur')`), true, 'soulignement activé');
    await capture('diagnostics-souligne');
    await evaluer('window.baydeckWeb.reglages.diagnostics.soulignement = false; window.baydeckWeb.editeurs.get("mon-site").rafraichirDiagnostics()');
    await pause(100);
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .diag-erreur')`), false);
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").fermer("/mon-site/bad2.json")');
    await pause(100);
  });

  await essai('diagnostics : les avertissements ont leur catégorie, ne sont pas cliquables, ne sont pas signalés dans le code et se masquent', async () => {
    await ecrire('avert.html', '<p id="x">a</p><p id="x">b</p>\n');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/avert.html")');
    await pause(550);
    assert.match(await texteDe('.diagnostics [data-categorie=erreurs]'), /Aucune erreur/);
    assert.match(await texteDe('.diagnostics [data-categorie=avertissements] .diagnostics-titre'), /Avertissements \(1\)/);
    assert.equal(await evaluer('document.querySelector(".diagnostic.avertissement").tagName'), 'DIV', 'un avertissement n’est pas cliquable');
    assert.equal(await evaluer('!!document.querySelector(".editeur-zone:not([hidden]) .g-erreur, .editeur-zone:not([hidden]) .g-avertissement")'), false, 'pas de marque dans la marge');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .diag-avertissement')`), false, 'pas de soulignement');
    assert.doesNotMatch(await texteDe('.editeur:not([hidden]) .statut-droite'), /avertissement|erreur/);
    await capture('diagnostics-avertissement');
    // Masquer la catégorie, sans toucher aux erreurs.
    await cliquer('.diagnostics [data-categorie=avertissements] .diagnostics-titre');
    assert.equal(await evaluer('document.querySelectorAll(".diagnostic.avertissement").length'), 0, 'la catégorie est repliée');
    assert.equal(await evaluer('window.baydeckWeb.reglages.diagnostics.avertissements'), false);
    assert.match(await texteDe('.diagnostics [data-categorie=avertissements] .diagnostics-titre'), /Avertissements \(1\)/, 'le compte reste visible');
    await cliquer('.diagnostics [data-categorie=avertissements] .diagnostics-titre');
    assert.equal(await evaluer('document.querySelectorAll(".diagnostic.avertissement").length'), 1);
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").fermer("/mon-site/avert.html")');
    await pause(100);
  });

  await essai('diagnostics : les signes dans une chaîne, un commentaire ou une expression régulière ne comptent pas', async () => {
    await ecrire('ok.js', "const a = '(' + \"[\" + `{`; // ) ] }\nconst r = /[(]/;\nfunction f() { return [a, r]; }\n");
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/ok.js")');
    await pause(550);
    assert.match(await texteDe('.diagnostics'), /Aucun problème/);
  });

  await essai('diagnostics : le panneau suit l’onglet actif ; texte brut, fichier non texte et éditeur vide ont leur message', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/e.css")');
    await pause(150);
    assert.equal(await evaluer('document.querySelector(".diagnostic")?.dataset.code'), 'ouvert-non-ferme');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/ok.js")');
    await pause(150);
    assert.match(await texteDe('.diagnostics'), /Aucun problème/);
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/long.txt")');
    await pause(150);
    assert.match(await texteDe('.diagnostics'), /n’est pas analysé/);
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/image2.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]))');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/image2.png")');
    await pause(150);
    assert.match(await texteDe('.diagnostics'), /n’est pas un texte modifiable/);
    for (const f of await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouverts()')) await evaluer(`window.baydeckWeb.editeurs.get("mon-site").fermer(${JSON.stringify(f)})`);
    await pause(200);
    assert.match(await texteDe('.diagnostics'), /Ouvre un fichier/);
  });

  await essai('coloration : les couleurs suivent le thème', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").ouvrir("/mon-site/couleurs.js")');
    await pause(150);
    const avant = await couleurDe(`${COUCHE} .t-motcle`);
    await cliquer('#barre .bouton-reglages');
    await cliquer('.reglages-onglet[data-section="themes"]');
    await cliquer('.carte[data-theme="minuit"]');
    await echap();
    const apres = await couleurDe(`${COUCHE} .t-motcle`);
    assert.notEqual(avant, apres, 'le mot-clé change de couleur avec le thème');
    assert.equal(apres, await variable('--attribut'));
    await capture('coloration-minuit');
    await cliquer('#barre .bouton-reglages');
    await cliquer('.carte[data-theme="clair"]');
    await echap();
    assert.equal(await couleurDe(`${COUCHE} .t-motcle`), avant, 'et revient');
    await evaluer('window.baydeckWeb.editeurs.get("mon-site").fermer("/mon-site/couleurs.js")');
    await pause(100);
  });

  // ------------------------------------------------------------------------------- éditeur : réglages et langue
  const lireTexte = (nom) => evaluer(`window.baydeckWeb.disque.lireTexte("/mon-site/${nom}")`);
  const ouvrirReglages = async (section) => { await cliquer('#barre .bouton-reglages'); await cliquer(`.reglages-onglet[data-section="${section}"]`); };
  const editeurMs = 'window.baydeckWeb.editeurs.get("mon-site")';

  await essai('langue du fichier : détectée, changeable à la main (texte brut → JavaScript → automatique)', async () => {
    await ecrire('manuel.txt', 'const a = 1;\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/manuel.txt")`);
    await pause(200);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'Texte brut (auto)');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .t-motcle')`), false, 'texte brut : pas de couleur');
    await cliquer('.editeur:not([hidden]) .statut-langue');
    const noms = await evaluer('[...document.querySelectorAll(".menu .menu-element")].map((b) => b.textContent)');
    assert.deepEqual(noms.slice(0, 2), ['Texte brut (auto)', 'Texte brut']);
    for (const l of ['HTML', 'CSS', 'JavaScript', 'JSON', 'Markdown', 'Python', 'Rust', 'TypeScript', 'YAML', 'Dockerfile']) assert.ok(noms.includes(l), l);
    await evaluer('[...document.querySelectorAll(".menu .menu-element")].find((b) => b.textContent === "JavaScript").click()');
    await pause(150);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'JavaScript');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .t-motcle')`), true, 'maintenant coloré');
    assert.deepEqual(await evaluer(`${editeurMs}.langue("/mon-site/manuel.txt")`), { id: 'js', manuelle: true });
    await capture('langue-manuelle');
    await cliquer('.editeur:not([hidden]) .statut-langue');
    await cliquer('.menu .menu-element:nth-child(1)');
    await pause(150);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'Texte brut (auto)');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .t-motcle')`), false);
    await evaluer(`${editeurMs}.fermer("/mon-site/manuel.txt")`);
    await pause(100);
  });

  await essai('réglages de l’éditeur : section « Éditeur », enregistrement manuel par défaut', async () => {
    await ouvrirReglages('editeur');
    assert.equal(await evaluer('document.querySelector("input[name=enregistrement][value=manuel]").checked'), true);
    assert.equal(await evaluer('document.querySelector("input[name=enregistrement][value=auto]").checked'), false);
    assert.equal(await evaluer('document.querySelector("[data-reglage=soulignement]").checked'), false, 'soulignement désactivé par défaut');
    assert.equal(await evaluer('document.querySelector("[data-reglage=marge]").checked'), true);
    assert.equal(await evaluer('document.querySelector("[data-reglage=liste]").checked'), true);
    await capture('reglages-editeur');
    await echap();
  });

  await essai('enregistrement manuel : rien n’est enregistré tout seul', async () => {
    await ecrire('auto.txt', 'un\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    await pause(150);
    await taper('x');
    await pause(1500);
    assert.equal(await lireTexte('auto.txt'), 'un\n');
    assert.equal(await evaluer(`${editeurMs}.modifies().length`), 1);
  });

  await essai('enregistrement automatique : une demi-seconde après la dernière frappe ; réglage gardé ; global', async () => {
    await ouvrirReglages('editeur');
    await cliquer('input[name=enregistrement][value=auto]');
    await echap();
    await pause(1500); // la modification en attente est enregistrée
    assert.equal(await lireTexte('auto.txt'), 'xun\n');
    assert.equal(await evaluer(`${editeurMs}.modifies().length`), 0);
    assert.equal((await reglages()).editeur.enregistrement, 'auto');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    await taper('y');
    await pause(200);
    assert.equal(await lireTexte('auto.txt'), 'xun\n', 'pas avant le délai');
    await taper('z');
    await pause(1500);
    assert.equal(await lireTexte('auto.txt'), 'xyzun\n');
    assert.match(await texteDe('.editeur:not([hidden]) .statut-message'), /enregistré/);
  });

  await essai('enregistrement automatique : fermer un onglet modifié enregistre sans poser de question', async () => {
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    await taper('w');
    await evaluer(`${editeurMs}.fermer("/mon-site/auto.txt")`);
    await pause(300);
    assert.equal(await evaluer('!!document.querySelector("dialog[open]")'), false, 'aucune question');
    assert.equal(await evaluer(`${editeurMs}.ouverts().includes("/mon-site/auto.txt")`), false);
    assert.equal((await lireTexte('auto.txt')).includes('w'), true);
  });

  await essai('retour au mode manuel : plus d’enregistrement tout seul', async () => {
    await ouvrirReglages('editeur');
    await cliquer('input[name=enregistrement][value=manuel]');
    await echap();
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    const avant = await lireTexte('auto.txt');
    await taper('q');
    await pause(1500);
    assert.equal(await lireTexte('auto.txt'), avant);
    await touche('s', 'KeyS', 83, 2);
    await pause(200);
    assert.equal((await lireTexte('auto.txt')).includes('q'), true, 'Ctrl+S reste disponible');
    await evaluer(`${editeurMs}.fermer("/mon-site/auto.txt")`);
    await pause(100);
  });

  await essai('enregistrement « en quittant la page » : choisi dans la barre d’état, enregistré à la perte du focus, jamais sur un conflit', async () => {
    await ecrire('auto.txt', 'base\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    await pause(250);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-enregistrement'), 'Enregistrement : manuel');
    await cliquer('.editeur:not([hidden]) .statut-enregistrement');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".menu [role=menuitemradio]")].map((e) => e.textContent.trim())'), ['manuel', 'après la frappe', 'en quittant']);
    // Le bouton est dans la barre d'état, tout en bas de l'éditeur, et le menu s'ouvre au-dessus de lui (comme dans l'appli native)
    assert.deepEqual(await evaluer(`(() => {
      const b = document.querySelector('.editeur:not([hidden]) .statut-enregistrement').getBoundingClientRect();
      const m = document.querySelector('.menu').getBoundingClientRect();
      const s = document.querySelector('.editeur:not([hidden]) .editeur-statut').getBoundingClientRect();
      const e = document.querySelector('.editeur:not([hidden])').getBoundingClientRect();
      return { menuAuDessus: m.bottom <= b.top + 1, dansLaBarre: b.top >= s.top - 1 && b.bottom <= s.bottom + 1, barreEnBas: Math.abs(s.bottom - e.bottom) < 2 };
    })()`), { menuAuDessus: true, dansLaBarre: true, barreEnBas: true });
    await cliquer('.menu [role=menuitemradio]:last-child');
    assert.equal((await reglages()).editeur.enregistrement, 'focus', 'le choix est gardé');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .statut-enregistrement").classList.contains("actif")'), true, 'en couleur d’accent quand le mode est automatique');
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-enregistrement'), 'Enregistrement : en quittant');
    await capture('enregistrement-quitter');
    // Rien ne s'enregistre tout seul tant qu'on reste dans la page
    await champ('(t.focus(), 0)');
    await taper('B');
    await pause(1500);
    assert.equal(await lireTexte('auto.txt'), 'base\n');
    assert.equal(await evaluer(`${editeurMs}.modifies().length`), 1);
    // La page perd le focus : le fichier est enregistré
    await evaluer('window.dispatchEvent(new Event("blur"))');
    await pause(300);
    assert.equal(await lireTexte('auto.txt'), 'Bbase\n');
    assert.equal(await evaluer(`${editeurMs}.modifies().length`), 0);
    // Fichier modifié ailleurs : rien n'est écrasé
    await champ('(t.focus(), 0)');
    await taper('C');
    await ecrire('auto.txt', 'version ailleurs\n');
    await pause(250);
    await evaluer('window.dispatchEvent(new Event("blur"))');
    await pause(300);
    assert.equal(await lireTexte('auto.txt'), 'version ailleurs\n', 'la version du disque n’est pas écrasée');
    assert.deepEqual(await evaluer(`${editeurMs}.conflits()`), ['/mon-site/auto.txt']);
    await cliquer('.editeur:not([hidden]) .editeur-bandeau-actions .bouton:last-child'); // Garder mes modifications
    await evaluer('window.dispatchEvent(new Event("blur"))');
    await pause(300);
    assert.equal((await lireTexte('auto.txt')).includes('C'), true, 'après avoir choisi, la version de l’éditeur est enregistrée');
    // Fermer un onglet modifié : sans question, comme en mode automatique
    await champ('(t.focus(), 0)');
    await taper('D');
    await evaluer(`${editeurMs}.fermer("/mon-site/auto.txt")`);
    await pause(300);
    assert.equal(await evaluer('!!document.querySelector("dialog[open]")'), false);
    assert.equal((await lireTexte('auto.txt')).includes('D'), true);
    // Les réglages montrent les trois modes
    await ouvrirReglages('editeur');
    assert.deepEqual(await evaluer('[...document.querySelectorAll("input[name=enregistrement]")].map((e) => e.value + ":" + e.checked)'), ['manuel:false', 'auto:false', 'focus:true']);
    await cliquer('input[name=enregistrement][value=manuel]');
    await echap();
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.txt")`);
    await pause(200);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-enregistrement'), 'Enregistrement : manuel', 'la barre d’état suit le réglage');
    await evaluer(`${editeurMs}.fermer("/mon-site/auto.txt")`);
    await pause(100);
  });

  await essai('indicateurs : icône dans la marge, soulignement et liste se règlent séparément (application)', async () => {
    await evaluer(`${editeurMs}.ouvrir("/mon-site/e.css")`);
    await pause(550);
    const marques = 'document.querySelectorAll(".editeur:not([hidden]) .editeur-zone:not([hidden]) .g-erreur").length';
    const soulignes = `document.querySelectorAll('${COUCHE} .diag-erreur').length`;
    assert.equal(await evaluer(marques) > 0, true, 'marge par défaut');
    assert.equal(await evaluer(soulignes), 0, 'pas de soulignement par défaut');
    await ouvrirReglages('editeur');
    await cliquer('[data-reglage=marge]');
    await pause(150);
    assert.equal(await evaluer(marques), 0, 'marge retirée');
    assert.match(await texteDe('.diagnostics'), /ouvert-non-ferme|Erreurs|accolade|Ligne/i, 'la liste reste');
    await cliquer('[data-reglage=soulignement]');
    await pause(150);
    assert.equal(await evaluer(soulignes) > 0, true, 'soulignement activé');
    await cliquer('[data-reglage=liste]');
    await pause(150);
    assert.match(await texteDe('.diagnostics'), /désactivée/);
    assert.equal(await evaluer('document.querySelectorAll(".diagnostic").length'), 0);
    await capture('indicateurs-coupes');
    const r = await reglages();
    assert.deepEqual(r.diagnostics, { soulignement: true, marge: false, liste: false, avertissements: true });
    // On remet les valeurs de départ.
    await cliquer('[data-reglage=marge]'); await cliquer('[data-reglage=soulignement]'); await cliquer('[data-reglage=liste]');
    await pause(150);
    assert.equal(await evaluer(marques) > 0, true);
    assert.equal(await evaluer(soulignes), 0);
    assert.equal(await evaluer('document.querySelectorAll(".diagnostic").length') > 0, true);
    await echap();
  });

  await essai('indicateurs par projet : personnaliser pour « mon-site » sans toucher à l’application, puis revenir', async () => {
    await ouvrirReglages('editeur');
    assert.match(await texteDe('.reglages-page'), /Personnaliser pour le projet « mon-site »/);
    await cliquer('[data-reglage=personnaliser]');
    await cliquer('[data-reglage=soulignement]');
    await pause(300);
    const r = await reglages();
    assert.equal(r.projets['mon-site'].diagnostics.soulignement, true, 'le projet a son réglage');
    assert.equal(r.diagnostics.soulignement, false, 'l’application non');
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .diag-erreur').length`) > 0, true);
    await cliquer('[data-reglage=personnaliser]'); // on retire la personnalisation
    await pause(300);
    assert.equal((await reglages()).projets['mon-site'].diagnostics, undefined);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .diag-erreur').length`), 0, 'retour aux réglages de l’application');
    await echap();
    await evaluer(`${editeurMs}.fermer("/mon-site/e.css")`);
    await pause(100);
  });

  // ------------------------------------------------------------------------------- éditeur : recherche et remplacement
  await essai('recherche : Ctrl+F ouvre le panneau, trouve (sans casse), marque les résultats, Entrée va au suivant', async () => {
    await evaluer(`(async () => {
      const d = window.baydeckWeb.disque;
      await d.ecrire('/rech-test/a.txt', 'Chat chat CHAT\\nle chien\\nchat');
      await d.ecrire('/rech-test/src/b.js', 'const chat = 1;\\n');
      await d.ecrire('/rech-test/.cache/c.txt', 'chat caché');
      await d.ecrire('/rech-test/build/d.txt', 'chat ignoré');
      await d.ecrire('/rech-test/.gitignore', 'build/\\n');
    })()`);
    await evaluer('location.hash = "#projet/rech-test"');
    await pause(300);
    await evaluer('window.baydeckWeb.editeurs.get("rech-test").ouvrir("/rech-test/a.txt")');
    await pause(200);
    await touche('f', 'KeyF', 70, 2);
    await pause(100);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .recherche").hidden'), false);
    assert.equal(await evaluer('document.activeElement.dataset.champ'), 'requete', 'le focus est sur le champ de recherche');
    await taper('chat');
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /4 résultats dans 1 fichier/);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .rech').length`), 4, 'les 4 résultats sont marqués dans le texte');
    await capture('recherche');
    await touche('Enter', 'Enter', 13, 0, '\r');
    assert.equal(await champ('[t.selectionStart, t.selectionEnd].join()'), '0,4', 'premier résultat à partir du curseur');
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .rech-courante').length`), 1);
    assert.equal(await evaluer('document.activeElement.dataset.champ'), 'requete', 'le focus reste dans la recherche');
    await touche('Enter', 'Enter', 13, 0, '\r');
    assert.equal(await champ('t.selectionStart'), 5, 'suivant');
    await touche('Enter', 'Enter', 13, 8, '\r'); // Maj+Entrée
    assert.equal(await champ('t.selectionStart'), 0, 'précédent');
    // La casse
    await cliquer('.editeur:not([hidden]) [data-bascule=casse]');
    await pause(300);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /2 résultats dans 1 fichier/);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .rech').length`), 2);
    await cliquer('.editeur:not([hidden]) [data-bascule=casse]');
    await pause(300);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /4 résultats/);
  });

  await essai('recherche dans le projet : fichiers cachés et .gitignore exclus par défaut, avec une option pour les inclure', async () => {
    const dans = (sel) => `.editeur:not([hidden]) ${sel}`;
    await evaluer(`(() => { const s = document.querySelector('${dans('.recherche-portee')}'); s.value = 'projet'; s.dispatchEvent(new Event('change')); })()`);
    await pause(300);
    const fichiers = () => evaluer(`[...document.querySelectorAll('${dans('.recherche-fichier')}')].map((g) => g.dataset.chemin)`);
    assert.deepEqual(await fichiers(), ['/rech-test/a.txt', '/rech-test/src/b.js']);
    assert.match(await texteDe(dans('.recherche-resume')), /5 résultats dans 2 fichiers/);
    await cliquer(dans('[data-option=cache]'));
    await pause(300);
    assert.deepEqual(await fichiers(), ['/rech-test/.cache/c.txt', '/rech-test/a.txt', '/rech-test/src/b.js']);
    await cliquer(dans('[data-option=ignores]'));
    await pause(300);
    assert.deepEqual(await fichiers(), ['/rech-test/.cache/c.txt', '/rech-test/a.txt', '/rech-test/build/d.txt', '/rech-test/src/b.js']);
    await cliquer(dans('[data-option=cache]')); await cliquer(dans('[data-option=ignores]'));
    await pause(300);
    assert.deepEqual(await fichiers(), ['/rech-test/a.txt', '/rech-test/src/b.js']);
    await capture('recherche-projet');
  });

  await essai('recherche : les modifications non enregistrées sont cherchées ; le disque ne change pas', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("rech-test").ouvrir("/rech-test/a.txt")');
    await placer(0);
    await taper('chat neuf ');
    await pause(600);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /6 résultats dans 2 fichiers/);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/rech-test/a.txt")'), 'Chat chat CHAT\nle chien\nchat');
    await champ('(document.execCommand("undo"), 0)');
    await pause(600);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /5 résultats/);
  });

  await essai('remplacement : seulement les résultats cochés, d’un seul fichier, en une étape d’annulation, sans écrire sur le disque', async () => {
    const dans = (sel) => `.editeur:not([hidden]) ${sel}`;
    // Dans le fichier affiché (a.txt), on décoche le premier résultat ; les cases n'existent que pour ce fichier.
    assert.equal(await evaluer(`document.querySelectorAll('${dans('.recherche-fichier[data-chemin="/rech-test/a.txt"] input[type=checkbox]')}').length`), 4);
    assert.equal(await evaluer(`document.querySelectorAll('${dans('.recherche-fichier[data-chemin="/rech-test/src/b.js"] input[type=checkbox]')}').length`), 0, 'pas de case pour les autres fichiers');
    assert.equal(await evaluer(`document.querySelector('${dans('[data-action=remplacer-selection]')}').textContent`), 'Remplacer la sélection (4)');
    await cliquer(dans('.recherche-fichier[data-chemin="/rech-test/a.txt"] input[type=checkbox]'));
    assert.equal(await evaluer(`document.querySelector('${dans('[data-action=remplacer-selection]')}').textContent`), 'Remplacer la sélection (3)');
    await cliquer(dans('[data-champ=remplacement]'));
    await taper('souris');
    await cliquer(dans('[data-action=remplacer-selection]'));
    await pause(400);
    assert.equal(await champ('t.value'), 'Chat souris souris\nle chien\nsouris');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/rech-test/a.txt")'), 'Chat chat CHAT\nle chien\nchat', 'rien n’est écrit sur le disque');
    assert.equal(await evaluer('window.baydeckWeb.editeurs.get("rech-test").modifies().length'), 1);
    assert.match(await texteDe(dans('.recherche-resume')), /3 occurrences remplacées/);
    // b.js n'a pas bougé
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/rech-test/src/b.js")'), 'const chat = 1;\n');
    // Une seule étape d'annulation pour les trois remplacements.
    await placer(0);
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    await pause(300);
    assert.equal(await champ('t.value'), 'Chat chat CHAT\nle chien\nchat');
    assert.equal(await evaluer('window.baydeckWeb.editeurs.get("rech-test").modifies().length'), 0);
  });

  await essai('« Tout remplacer » : affiche le nombre, demande confirmation (Annuler ne change rien)', async () => {
    const dans = (sel) => `.editeur:not([hidden]) ${sel}`;
    await cliquer(dans('[data-action=remplacer-tout]'));
    await pause(200);
    assert.match(await texteDe('dialog.petite p'), /Remplacer les 4 occurrences de « chat » par « souris » dans « a\.txt » \?/);
    await capture('remplacer-tout');
    await cliquer('dialog.petite .bouton:nth-child(1)'); // Annuler
    await pause(200);
    assert.equal(await champ('t.value'), 'Chat chat CHAT\nle chien\nchat');
    await cliquer(dans('[data-action=remplacer-tout]'));
    await pause(200);
    await cliquer('dialog.petite .bouton:nth-child(2)'); // Tout remplacer
    await pause(400);
    assert.equal(await champ('t.value'), 'souris souris souris\nle chien\nsouris');
    assert.match(await texteDe(dans('.recherche-resume')), /4 occurrences remplacées/);
    await champ('(document.execCommand("undo"), 0)');
    await pause(300);
    assert.equal(await champ('t.value'), 'Chat chat CHAT\nle chien\nchat');
  });

  await essai('un résultat d’un autre fichier l’ouvre ; le remplacement vise alors CE fichier (un seul à la fois)', async () => {
    const dans = (sel) => `.editeur:not([hidden]) ${sel}`;
    assert.equal(await evaluer(`document.querySelector('${dans('[data-action=remplacer-tout]')}').disabled`), false);
    await cliquer(dans('.recherche-fichier[data-chemin="/rech-test/src/b.js"] .recherche-lien'));
    await pause(300);
    assert.equal(await evaluer('window.baydeckWeb.editeurs.get("rech-test").actif()'), '/rech-test/src/b.js');
    assert.equal(await evaluer(`document.querySelectorAll('${dans('.recherche-fichier[data-chemin="/rech-test/src/b.js"] input[type=checkbox]')}').length`), 1);
    assert.equal(await evaluer(`document.querySelectorAll('${dans('.recherche-fichier[data-chemin="/rech-test/a.txt"] input[type=checkbox]')}').length`), 0);
    assert.equal(await champ('t.value.slice(t.selectionStart, t.selectionEnd)'), 'chat');
    await cliquer(dans('[data-champ=remplacement]'));
    await champ('(document.activeElement.select(), 0)');
    await taper('chien');
    await cliquer(dans('[data-action=remplacer-selection]'));
    await pause(300);
    assert.equal(await champ('t.value'), 'const chien = 1;\n');
    assert.equal(await evaluer(`window.baydeckWeb.editeurs.get("rech-test").modifies().join()`), '/rech-test/src/b.js');
    // Un remplacement vide supprime.
    await champ('(document.execCommand("undo"), 0)');
  });

  await essai('recherche : Échap ferme le panneau et efface les marques ; recherche vide ; fermée, elle ne coûte rien', async () => {
    const dans = (sel) => `.editeur:not([hidden]) ${sel}`;
    await cliquer(dans('[data-champ=requete]'));
    await echap();
    assert.equal(await evaluer(`document.querySelector('${dans('.recherche')}').hidden`), true);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .rech').length`), 0);
    assert.equal(await evaluer('document.activeElement.classList.contains("editeur-champ")'), true, 'le focus revient dans l’éditeur');
    // Le bouton de la barre d'onglets ouvre aussi le panneau.
    await cliquer(dans('.editeur-recherche'));
    assert.equal(await evaluer(`document.querySelector('${dans('.recherche')}').hidden`), false);
    await champ('(0)');
    await cliquer(dans('[data-champ=requete]'));
    await champ('(document.activeElement.select(), 0)');
    await touche('Backspace', 'Backspace', 8);
    await pause(400);
    assert.equal(await texteDe(dans('.recherche-resume')), '');
    assert.equal(await evaluer(`document.querySelectorAll('${dans('.recherche-resultat')}').length`), 0);
    await echap();
  });

  await essai('recherche : nettoyage (enregistre, revient au projet d’exemple, supprime le projet de test)', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("rech-test").enregistrerTout()');
    await evaluer('location.hash = "#projet/mon-site"');
    await pause(300);
    assert.equal(await evaluer('location.hash'), '#projet/mon-site');
    await evaluer('window.baydeckWeb.disque.supprimer("/rech-test")');
    await pause(100);
  });

  // ------------------------------------------------------------------------------- éditeur : suggestions de code
  await essai('suggestions : la liste apparaît sous le curseur pendant la saisie ; flèches, Entrée et Tab', async () => {
    await ecrire('sugg.js', 'const a = 1;\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/sugg.js")`);
    await pause(200);
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    const liste = () => evaluer(`[...document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestion-texte')].map((e) => e.textContent)`);
    const ouverte = () => evaluer(`!document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestions').hidden`);
    await taper('con');
    assert.equal(await ouverte(), true);
    assert.deepEqual((await liste()).slice(0, 3), ['const', 'continue', 'console']);
    assert.equal(await champ('t.getAttribute("aria-expanded")'), 'true');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .suggestion[aria-selected=true]').textContent.startsWith('const')`), true);
    // Position : juste sous la ligne du curseur (ligne 2, interligne 20 px, remplissage 8 px).
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestions').style.top`), '48px');
    await capture('suggestions');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .suggestion[aria-selected=true]').textContent.startsWith('continue')`), true);
    await entree();
    assert.equal(await champ('t.value'), 'const a = 1;\ncontinue', 'Entrée accepte (pas de nouvelle ligne)');
    assert.equal(await ouverte(), false);
    await pause(100);
    assert.equal(await ouverte(), false, 'pas de nouvelle liste pour le mot complété');
    assert.equal(await champ('t.selectionStart === t.value.length'), true);
    // Annuler : une seule étape.
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    assert.equal(await champ('t.value'), 'const a = 1;\ncon');
    // Tab accepte aussi ; Échap ferme sans changer le texte et sans libérer Tab.
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('s');
    assert.equal(await ouverte(), true);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), 'const a = 1;\nconst');
    await taper(' x;\ncon');
    assert.equal(await ouverte(), true);
    await echap();
    assert.equal(await ouverte(), false);
    assert.equal(await champ('t.value.endsWith("\\ncon")'), true);
    assert.doesNotMatch(await texteDe('.editeur:not([hidden]) .statut-message'), /Tab déplace/);
    // Mots du fichier, membres après un point.
    await taper('s');
    await taper('ole.');
    await taper('lo');
    assert.deepEqual(await liste(), ['log']);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value.endsWith("console.log")'), true);
    // Un clic sur une proposition l'accepte.
    await taper('; ret');
    assert.deepEqual(await liste(), ['return']);
    await cliquer('.editeur:not([hidden]) .suggestion');
    assert.equal(await champ('t.value.endsWith("; return")'), true);
    assert.equal(await champ('document.activeElement === t'), true, 'le focus reste dans le champ');
  });

  await essai('suggestions : jamais dans une chaîne ni un commentaire, ni en texte brut ; le curseur qui bouge ferme la liste', async () => {
    const ouverte = () => evaluer(`!document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestions').hidden`);
    await taper(" '");
    await taper('ret');
    assert.equal(await ouverte(), false, 'dans une chaîne');
    await taper("' // ret");
    assert.equal(await ouverte(), false, 'dans un commentaire');
    await taper('\ncon');
    assert.equal(await ouverte(), true);
    await touche('ArrowLeft', 'ArrowLeft', 37);
    assert.equal(await ouverte(), false, 'le curseur a bougé');
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/sugg.js"))`);
    await evaluer('window.baydeckWeb.disque.ecrire("/mon-site/brut.txt", "texte\\n")');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/brut.txt")`);
    await pause(150);
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('return const');
    assert.equal(await ouverte(), false, 'texte brut');
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/brut.txt"))`);
    await pause(150);
  });

  await essai('suggestions : HTML (balise, attribut, balise à fermer, JavaScript dans <script>) et CSS (propriété, valeur)', async () => {
    const liste = () => evaluer(`[...document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestion-texte')].map((e) => e.textContent)`);
    await ecrire('sugg.html', '');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/sugg.html")`);
    await pause(150);
    await taper('<sec');
    assert.deepEqual(await liste(), ['section']);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), '<section></section>', 'la balise est complétée avec sa fermante');
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('\n<a cla');
    assert.deepEqual(await liste(), ['class']);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value.endsWith("<a class=\\"\\"")'), true, 'l’attribut est écrit avec ses guillemets');
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('>texte</');
    assert.deepEqual(await liste(), ['a']);
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), '<section></section>\n<a class="">texte</a>', 'la balise à fermer est aussi fermée par « > »');
    await taper('\n<script>\nlet z = 1;\nret');
    assert.deepEqual(await liste(), ['return']);
    await echap();
    await taper('\n</script>\n<style>\na { dis');
    assert.deepEqual((await liste()).slice(0, 1), ['display']);
    await touche('Tab', 'Tab', 9);
    await taper('fl'); // la propriété a déjà écrit « display: ; » et le curseur est avant le point-virgule
    assert.deepEqual((await liste()).slice(0, 1), ['flex']);
    await echap();
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/sugg.html"))`);
    await evaluer('window.baydeckWeb.disque.supprimer("/mon-site/sugg.html")');
  });

  await essai('suggestions : réglage (activées par défaut, coupées par l’interrupteur, réglage gardé)', async () => {
    assert.equal((await reglages()).editeur.suggestions !== false, true);
    await ouvrirReglages('editeur');
    assert.equal(await evaluer('document.querySelector("[data-reglage=suggestions]").checked'), true);
    await cliquer('[data-reglage=suggestions]');
    await echap();
    await pause(300);
    assert.equal((await reglages()).editeur.suggestions, false);
    await ecrire('sugg2.js', '');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/sugg2.js")`);
    await pause(150);
    await taper('con');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestions').hidden`), true);
    await ouvrirReglages('editeur');
    await cliquer('[data-reglage=suggestions]');
    await echap();
    await pause(300);
    assert.equal((await reglages()).editeur.suggestions, true);
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/sugg2.js"))`);
    await pause(150);
    await evaluer('(async () => { const e = window.baydeckWeb.editeurs.get("mon-site"); await e.enregistrerTout(); for (const f of e.ouverts()) { await e.fermer(f); } })()');
  });

  // ------------------------------------------------------------------------------- éditeur : deux fichiers côte à côte
  await essai('côte à côte : un deuxième volet attend un fichier ; le prochain fichier ouvert y va', async () => {
    await ecrire('cote1.js', 'const premier = 1;\n');
    await ecrire('cote2.css', 'a { color: red; }\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote1.js")`);
    await pause(200);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-division").disabled'), false);
    await cliquer('.editeur:not([hidden]) .editeur-division');
    await pause(150);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-division").getAttribute("aria-pressed")'), 'true');
    assert.equal(await evaluer('!document.querySelector(".editeur:not([hidden]) .editeur-volet-vide").hidden'), true, 'volet vide affiché');
    assert.deepEqual(await evaluer(`${editeurMs}.division()`), { divise: true, volets: ['/mon-site/cote1.js', null], focus: 1 });
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote2.css")`);
    await pause(250);
    assert.deepEqual(await evaluer(`${editeurMs}.division()`), { divise: true, volets: ['/mon-site/cote1.js', '/mon-site/cote2.css'], focus: 1 });
    const zones = await evaluer(`[...document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden])')].map((z) => { const r = z.getBoundingClientRect(); return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top) }; })`);
    assert.equal(zones.length, 2, 'deux zones visibles');
    assert.equal(zones[0].y, zones[1].y, 'à la même hauteur');
    assert.ok(zones[0].x + zones[0].w <= zones[1].x + 1, 'l’une à côté de l’autre, sans chevauchement');
    assert.ok(Math.abs(zones[0].w - zones[1].w) <= 2, 'à largeur égale');
    assert.ok(zones[0].h > 100 && zones[0].h === zones[1].h);
    // Les deux sont colorés et alignés.
    assert.equal(await evaluer(`document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden]) .coloration-pre .t-motcle, .editeur:not([hidden]) .editeur-zone:not([hidden]) .coloration-pre .t-propriete').length > 1`), true);
    await capture('cote-a-cote');
  });

  await essai('côte à côte : le focus suit le volet cliqué (barre d’état, onglets, diagnostics) ; chacun garde son annulation', async () => {
    // Le champ qui a le focus (et non le premier visible, qui est celui du volet de gauche).
    const champActif = (expr) => evaluer(`(() => { const t = document.activeElement; return ${expr}; })()`);
    await cliquer('.editeur:not([hidden]) .editeur-zone:nth-of-type(1) .editeur-champ, .editeur:not([hidden]) .editeur-corps > .editeur-zone[style*="order: 0"] .editeur-champ');
    await pause(150);
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/cote1.js', 'point 1');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .onglet[data-chemin="/mon-site/cote1.js"]').getAttribute('aria-selected')`), 'true', 'point 2');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .onglet[data-chemin="/mon-site/cote2.css"]').classList.contains('autre-volet')`), true, 'l’onglet de l’autre volet est repéré', 'point 3');
    await champActif('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('let z = (');
    await pause(500);
    assert.match(await texteDe('.diagnostics'), /parenthèse|Erreurs|« \( »|jamais fermée/i, 'les diagnostics suivent le volet de gauche', 'point 4');
    await cliquer('.editeur:not([hidden]) .editeur-corps > .editeur-zone[style*="order: 1"] .editeur-champ');
    await pause(150);
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/cote2.css', 'point 5');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-corps > .volet-actif").style.order'), '1', 'point 6');
    await champActif('(t.setSelectionRange(0, 0), 0)');
    await taper('/* x */ ');
    assert.equal(await champActif('t.value.startsWith("/* x */ a {")'), true, 'point 7');
    assert.equal(await evaluer(`${editeurMs}.modifies().length`), 2, 'point 8');
    // L'annulation du volet de droite ne touche pas le volet de gauche.
    await touche('z', 'KeyZ', 90, 2, undefined, ['undo']);
    assert.equal(await champActif('t.value'), 'a { color: red; }\n', 'point 9');
    await cliquer('.editeur:not([hidden]) .editeur-corps > .editeur-zone[style*="order: 0"] .editeur-champ');
    assert.equal(await champActif('t.value.endsWith("let z = (")'), true, 'le volet de gauche garde sa saisie', 'point 10');
  });

  await essai('côte à côte : cliquer sur l’onglet de l’autre volet lui donne le focus ; un nouveau fichier remplace le volet actif', async () => {
    await cliquer('.editeur:not([hidden]) .onglet[data-chemin="/mon-site/cote2.css"] .onglet-titre');
    await pause(100);
    assert.equal(await evaluer(`${editeurMs}.division().focus`), 1);
    await ecrire('cote3.txt', 'troisième\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote3.txt")`);
    await pause(200);
    assert.deepEqual(await evaluer(`${editeurMs}.division().volets`), ['/mon-site/cote1.js', '/mon-site/cote3.txt'], 'le volet de droite montre le nouveau fichier');
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .editeur-zone:not([hidden])").length'), 2);
    // Un fichier ouvert dans un volet n'est jamais affiché deux fois.
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote1.js")`);
    await pause(150);
    assert.deepEqual(await evaluer(`${editeurMs}.division()`), { divise: true, volets: ['/mon-site/cote1.js', '/mon-site/cote3.txt'], focus: 0 });
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote2.css")`);
    await pause(150);
    assert.deepEqual(await evaluer(`${editeurMs}.division().volets`), ['/mon-site/cote2.css', '/mon-site/cote3.txt'], 'le volet de gauche (focus) a changé de fichier');
  });

  await essai('côte à côte : fermer le fichier d’un volet affiche un autre onglet ; sans autre onglet, la division se referme', async () => {
    await evaluer(`${editeurMs}.enregistrerTout()`);
    await evaluer(`${editeurMs}.fermer("/mon-site/cote3.txt")`);
    await pause(200);
    assert.deepEqual(await evaluer(`${editeurMs}.division().volets`), ['/mon-site/cote2.css', '/mon-site/cote1.js'], 'le volet reprend l’onglet qui n’était pas affiché');
    await evaluer(`${editeurMs}.fermer("/mon-site/cote1.js")`);
    await pause(200);
    assert.deepEqual(await evaluer(`${editeurMs}.division()`), { divise: false, volets: ['/mon-site/cote2.css', null], focus: 0 });
    assert.equal(await evaluer('document.querySelectorAll(".editeur:not([hidden]) .editeur-zone:not([hidden])").length'), 1);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-division").getAttribute("aria-pressed")'), 'false');
  });

  await essai('côte à côte : le bouton revient à un seul fichier (celui qui a le focus) ; plus de division sans onglet', async () => {
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cote1.js")`);
    await cliquer('.editeur:not([hidden]) .editeur-division');
    await pause(150);
    assert.deepEqual(await evaluer(`${editeurMs}.division().volets`), ['/mon-site/cote1.js', '/mon-site/cote2.css']);
    await cliquer('.editeur:not([hidden]) .editeur-corps > .editeur-zone[style*="order: 1"] .editeur-champ');
    await cliquer('.editeur:not([hidden]) .editeur-division');
    await pause(150);
    assert.deepEqual(await evaluer(`${editeurMs}.division()`), { divise: false, volets: ['/mon-site/cote2.css', null], focus: 0 }, 'on garde le fichier du volet qui avait le focus');
    for (const f of await evaluer(`${editeurMs}.ouverts()`)) await evaluer(`${editeurMs}.fermer(${JSON.stringify(f)})`);
    await pause(150);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-division").disabled'), true);
    for (const f of ['cote1.js', 'cote2.css', 'cote3.txt']) await evaluer(`window.baydeckWeb.disque.supprimer("/mon-site/${f}")`);
  });

  // ------------------------------------------------------------------------------- éditeur : extraits et balises complètes
  await essai('suggestions : une balise se complète avec sa fermante ; un extrait garde l’indentation, le curseur va à sa place ; Entrée ne le déclenche pas', async () => {
    await ecrire('snip.html', '');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/snip.html")`);
    await pause(150);
    await taper('<spa');
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), '<span></span>');
    assert.equal(await champ('t.selectionStart'), 6, 'le curseur est entre les deux balises');
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/snip.html"))`);
    await ecrire('snip.js', 'function f() {\n  ');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/snip.js")`);
    await pause(150);
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('forof');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestion-genre').textContent`), 'extrait');
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), 'function f() {\n  for (const  of ) {\n    \n  }');
    assert.equal(await champ('t.selectionStart'), 'function f() {\n  for (const '.length, 'le curseur est à la place de $0');
    await capture('extrait');
    // Entrée n'accepte pas un extrait : elle ajoute une ligne.
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('\nfor');
    await entree();
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestions').hidden`), true);
    assert.equal(await champ('t.value.endsWith("\\nfor\\n")'), true, 'une nouvelle ligne, pas d’extrait');
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/snip.js"))`);
    await pause(150);
    for (const f of ['snip.html', 'snip.js']) await evaluer(`window.baydeckWeb.disque.supprimer("/mon-site/${f}")`);
  });

  await essai('nouveaux langages : Python se colore, est analysé et reçoit des suggestions', async () => {
    await ecrire('essai.py', 'def f(x)\n    return x\nimport os\nprint "a"\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/essai.py")`);
    await pause(600);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'Python (auto)');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .t-motcle')`), true, 'mots-clés colorés');
    const codesPy = await evaluer('[...document.querySelectorAll(".diagnostic")].map((e) => e.dataset.code)');
    assert.ok(codesPy.includes('py-deux-points-manquants'), JSON.stringify(codesPy));
    assert.ok(await evaluer('document.querySelectorAll(".diagnostics [data-categorie=avertissements] .diagnostic").length') >= 1, 'avertissement (import inutilisé)');
    assert.match(await texteDe('.diagnostic[data-code="py-deux-points-manquants"]'), /Il manque « : »/);
    await capture('python');
    await champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('x = le');
    assert.equal(await evaluer(`[...document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestion-texte')].map((e) => e.textContent).includes('len')`), true);
    await echap();
    await evaluer(`${editeurMs}.enregistrerTout().then(() => ${editeurMs}.fermer("/mon-site/essai.py"))`);
    await pause(150);
    await evaluer('window.baydeckWeb.disque.supprimer("/mon-site/essai.py")');
  });

  const nettoyerEssai2 = async (noms) => {
    await evaluer(`${editeurMs}.enregistrerTout().then(() => Promise.all(${JSON.stringify(noms)}.map((n) => ${editeurMs}.fermer("/mon-site/" + n))))`);
    await pause(100);
    for (const n of noms) await evaluer(`window.baydeckWeb.disque.supprimer("/mon-site/${n}")`);
  };
  await essai('langages de la version native : Haskell, LaTeX, diff et .gitignore sont reconnus, colorés, analysés', async () => {
    await ecrire('essai.hs', '-- salut\nmodule Main where\nmain :: IO ()\nmain = putStrLn "Bonjour"\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/essai.hs")`);
    await pause(500);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'Haskell (auto)');
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .t-commentaire').length`), 1, 'commentaire coloré');
    assert.equal(await evaluer(`!!document.querySelector('${COUCHE} .t-motcle')`), true, 'mots-clés colorés');
    await ecrire('essai.tex', '\\begin{document}\nBonjour\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/essai.tex")`);
    await pause(600);
    assert.equal(await texteDe('.editeur:not([hidden]) .statut-langue'), 'LaTeX (auto)');
    const codes = await evaluer('[...document.querySelectorAll(".diagnostic")].map((e) => e.dataset.code)');
    assert.deepEqual(codes, ['tex-environnement-non-ferme', 'tex-classe-manquante']);
    assert.match(await texteDe('.diagnostic[data-code="tex-environnement-non-ferme"]'), /jamais fermé/);
    await ecrire('essai.diff', '@@ -1 +1 @@\n-ancien\n+nouveau\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/essai.diff")`);
    await pause(400);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .t-diffajout').length`), 1);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .t-diffretrait').length`), 1);
    assert.equal(await evaluer('getComputedStyle(document.querySelector(".t-diffajout")).color !== getComputedStyle(document.querySelector(".t-diffretrait")).color'), true, 'ajout et retrait de couleurs différentes');
    await capture('diff');
    await ecrire('.gitignore', '# dépendances\nnode_modules/\n*.log\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/.gitignore")`);
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .statut-langue'), /^Ignore/);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .t-commentaire').length`), 1);
    // Le menu du langage les propose tous (59), triés par nom
    await cliquer('.editeur:not([hidden]) .statut-langue');
    const noms = await evaluer('[...document.querySelectorAll(".menu [role=menuitemradio], .menu [role=menuitem]")].map((e) => e.textContent.trim())');
    assert.ok(noms.length >= 60, `${noms.length} entrées`);
    assert.ok(noms.some((n) => /Haskell/.test(n)) && noms.some((n) => /PowerShell/.test(n)) && noms.some((n) => /Terraform/.test(n)));
    await echap();
    await nettoyerEssai2(['essai.hs', 'essai.tex', 'essai.diff', '.gitignore']);
  });

  await essai('autocomplétion des formats : LaTeX (commande avec accolades, environnement avec sa fin) et YAML (clé avec « : »)', async () => {
    const propositions = () => evaluer(`[...document.querySelectorAll('.editeur:not([hidden]) .editeur-zone:not([hidden]) .suggestion-texte')].map((e) => e.textContent)`);
    await ecrire('auto.tex', '');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.tex")`);
    await pause(300);
    await champ('(t.focus(), 0)');
    await taper('\\sec');
    await pause(200);
    assert.ok((await propositions()).includes('section'), JSON.stringify(await propositions()));
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), '\\section{}', 'la commande est complétée avec ses accolades');
    assert.equal(await champ('t.selectionStart'), '\\section{'.length, 'le curseur est entre les accolades');
    await touche('End', 'End', 35);
    await taper('\n\\begin{ite');
    await pause(200);
    assert.ok((await propositions()).includes('itemize'));
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), '\\section{}\n\\begin{itemize}\n  \n\\end{itemize}', 'l’environnement est fermé aussitôt');
    await capture('autocompletion-latex');
    await ecrire('auto.yml', 'services:\n  web:\n    ');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/auto.yml")`);
    await pause(300);
    await champ('(t.focus(), t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('ima');
    await pause(200);
    assert.ok((await propositions()).includes('image'), JSON.stringify(await propositions()));
    await touche('Tab', 'Tab', 9);
    assert.equal(await champ('t.value'), 'services:\n  web:\n    image: ');
    await taper('\nrestart: al');
    await pause(150);
    assert.deepEqual((await propositions()).slice(0, 1), ['always']);
    await echap();
    await nettoyerEssai2(['auto.tex', 'auto.yml']);
  });

  await essai('erreurs de syntaxe JavaScript : lues par le moteur du navigateur, signalées en français, un clic va à la ligne', async () => {
    await ecrire('syn.js', 'let a = 1;\nlet b = ;\nlet c = 3;\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/syn.js")`);
    await pause(700);
    const codes = await evaluer('[...document.querySelectorAll(".diagnostic")].map((e) => e.dataset.code)');
    assert.deepEqual(codes, ['js-syntaxe']);
    assert.match(await texteDe('.diagnostic[data-code="js-syntaxe"]'), /Le navigateur ne comprend pas ce code : signe inattendu « ; »/);
    assert.match(await texteDe('.diagnostic[data-code="js-syntaxe"]'), /Ln 2|ligne 2|2/);
    await cliquer('.diagnostic[data-code="js-syntaxe"]');
    await pause(200);
    assert.equal(await champ('t.value.slice(0, t.selectionStart).split("\\n").length'), 2, 'le curseur est sur la ligne fautive');
    // Corrigé : le signalement disparaît
    await champ('(t.focus(), t.setSelectionRange(t.value.indexOf(";", 12), t.value.indexOf(";", 12)), 0)');
    await taper('2');
    await pause(700);
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".diagnostic")].map((e) => e.dataset.code)'), []);
    await nettoyerEssai2(['syn.js']);
  });

  // ------------------------------------------------------------------------------- éditeur : comme la version lite
  const finDeTexte = () => champ('(t.setSelectionRange(t.value.length, t.value.length), 0)');
  const nettoyerEssai = async (...noms) => {
    await evaluer(`${editeurMs}.enregistrerTout().then(() => Promise.all(${JSON.stringify(noms)}.map((n) => ${editeurMs}.fermer("/mon-site/" + n))))`);
    await pause(100);
    for (const n of noms) await evaluer(`window.baydeckWeb.disque.supprimer("/mon-site/${n}")`);
  };

  await essai('éditeur : Entrée ouvre un bloc (Python, HTML), continue une liste Markdown ; « > » écrit la balise fermante', async () => {
    await ecrire('blocs.py', 'if x:');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/blocs.py")`);
    await pause(300);
    await finDeTexte();
    await entree();
    assert.equal(await champ('t.value'), 'if x:\n  ', 'Python : un cran après « : »');
    await ecrire('blocs.html', '<ul');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/blocs.html")`);
    await pause(300);
    await finDeTexte();
    await touche('>', 'Period', 190, 8, '>');
    assert.equal(await champ('t.value'), '<ul></ul>', 'la balise fermante est écrite');
    assert.equal(await champ('t.selectionStart'), 4, 'le curseur reste entre les deux balises');
    await entree();
    assert.equal(await champ('t.value'), '<ul>\n  \n</ul>', 'le contenu passe sur sa ligne');
    await ecrire('blocs.md', '- un');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/blocs.md")`);
    await pause(300);
    await finDeTexte();
    await entree();
    assert.equal(await champ('t.value'), '- un\n- ', 'la liste continue');
    await entree();
    assert.equal(await champ('t.value'), '- un\n', 'un élément vide termine la liste');
    await nettoyerEssai('blocs.py', 'blocs.html', 'blocs.md');
  });

  await essai('éditeur : la paire de signes est surlignée ; Ctrl+Maj+B saute à la correspondante', async () => {
    await ecrire('paire.js', 'f(a, [b])\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/paire.js")`);
    await pause(300);
    await champ('(t.setSelectionRange(2, 2), t.dispatchEvent(new Event("select")), 0)');
    await pause(150);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .crochet').length`), 2, 'les deux signes sont surlignés');
    assert.equal(await evaluer(`[...document.querySelectorAll('${COUCHE} .crochet')].map((e) => e.textContent).join('')`), '()');
    await touche('B', 'KeyB', 66, 10);
    assert.equal(await champ('t.selectionStart'), 9, 'après la parenthèse fermante');
    await champ('(t.setSelectionRange(0, 0), t.dispatchEvent(new Event("select")), 0)');
    await pause(150);
    assert.equal(await evaluer(`document.querySelectorAll('${COUCHE} .crochet').length`), 0, 'plus de surlignage loin des signes');
    await champ('(t.setSelectionRange(2, 2), 0)');
    await touche('B', 'KeyB', 66, 10);
    await touche('B', 'KeyB', 66, 10);
    assert.equal(await champ('t.selectionStart'), 1, 'et retour avant la parenthèse ouvrante');
    await champ('(t.setSelectionRange(3, 3), 0)');
    await touche('B', 'KeyB', 66, 10);
    assert.match(await texteDe('.editeur:not([hidden]) .statut-message'), /Aucune parenthèse/);
    await nettoyerEssai('paire.js');
  });

  const palette = () => evaluer(`(() => { const d = document.querySelector('dialog.palette[open]'); return d ? { champ: d.querySelector('.palette-champ').getAttribute('aria-label'), elements: [...d.querySelectorAll('.palette-libelle')].map((e) => e.textContent), choisi: d.querySelector('[aria-selected=true] .palette-libelle')?.textContent ?? null } : null; })()`);

  await essai('plan du fichier : Ctrl+Maj+L liste les définitions, la saisie filtre, Entrée va à la ligne', async () => {
    await ecrire('plan.js', 'function alpha() {}\n\nconst beta = (x) => x;\nclass Gamma {}\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/plan.js")`);
    await pause(300);
    await touche('L', 'KeyL', 76, 10);
    const p = await palette();
    assert.ok(p, 'la palette est ouverte');
    assert.deepEqual(p.elements, ['function alpha', 'function beta', 'class Gamma']);
    assert.equal(await evaluer('document.activeElement.className'), 'palette-champ', 'le focus est dans le champ');
    await capture('plan');
    await taper('gam');
    assert.deepEqual((await palette()).elements, ['class Gamma']);
    await entree();
    assert.equal(await evaluer('!!document.querySelector("dialog.palette")'), false, 'la palette est fermée');
    assert.equal(await champ('t.selectionStart'), 'function alpha() {}\n\nconst beta = (x) => x;\n'.length, 'le curseur est au début de la ligne 4');
    await touche('L', 'KeyL', 76, 10);
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal((await palette()).choisi, 'function beta', 'la flèche descend');
    await echap();
    assert.equal(await evaluer('!!document.querySelector("dialog.palette")'), false, 'Échap ferme');
    await nettoyerEssai('plan.js');
  });

  await essai('ouverture rapide : Ctrl+P liste les fichiers du projet (sans .git), filtre, Entrée ouvre', async () => {
    await ecrire('rapide-un.txt', 'un');
    await ecrire('rapide-deux.txt', 'deux');
    await touche('p', 'KeyP', 80, 2);
    const p = await palette();
    assert.ok(p?.elements.includes('rapide-un.txt') && p.elements.includes('rapide-deux.txt'), JSON.stringify(p));
    assert.ok(!p.elements.some((e) => e.startsWith('.git/')), 'rien de .git');
    await taper('rapide-de');
    assert.deepEqual((await palette()).elements, ['rapide-deux.txt']);
    await entree();
    await pause(200);
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/rapide-deux.txt');
    assert.equal(await evaluer('document.activeElement.className'), 'editeur-champ', 'le focus revient dans l’éditeur');
    await touche('p', 'KeyP', 80, 2);
    await taper('zzzzzz');
    assert.equal((await palette()).elements.length, 0);
    assert.match(await texteDe('dialog.palette .palette-etat'), /Aucun résultat/);
    await echap();
    await nettoyerEssai('rapide-un.txt', 'rapide-deux.txt');
  });

  await essai('palette de commandes : Ctrl+Maj+P, bouton de la barre, commandes de l’éditeur, thèmes ; l’accent ne compte pas', async () => {
    const themeAvant = (await reglages()).theme;
    await touche('P', 'KeyP', 80, 10);
    let p = await palette();
    assert.ok(p?.elements.includes('Aller à la ligne…') && p.elements.includes('Thème : Minuit') && p.elements.includes('Disposition : Web'), JSON.stringify(p?.elements.slice(0, 5)));
    await taper('theme minuit');
    assert.equal((await palette()).elements[0], 'Thème : Minuit');
    await entree();
    await pause(150);
    assert.equal((await reglages()).theme, 'minuit', 'le thème est appliqué et gardé');
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'minuit');
    // Retour au thème d'avant par le bouton de la barre
    await cliquer('#barre .bouton-palette');
    assert.ok(await palette(), 'le bouton ouvre la palette');
    await taper(`theme ${themeAvant}`);
    await entree();
    await pause(150);
    assert.equal((await reglages()).theme, themeAvant, 'le thème d’avant est rétabli');
    // Une commande de l'éditeur : « Aller à la ligne… » ouvre sa question
    await ecrire('cmd.txt', 'a\nb\nc\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/cmd.txt")`);
    await pause(200);
    await touche('P', 'KeyP', 80, 10);
    await taper('aller ligne');
    await entree();
    await pause(200);
    assert.equal(await evaluer('!!document.querySelector("dialog.petite[open]")'), true, 'la question « Aller à la ligne » est posée');
    await echap();
    await pause(150);
    await nettoyerEssai('cmd.txt');
  });

  await essai('onglets au clavier : Alt+Page suivante / précédente changent de fichier, Alt+W ferme', async () => {
    await ecrire('t1.txt', 'un');
    await ecrire('t2.txt', 'deux');
    await ecrire('t3.txt', 'trois');
    for (const n of ['t1.txt', 't2.txt', 't3.txt']) { await evaluer(`${editeurMs}.ouvrir("/mon-site/${n}")`); await pause(150); }
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/t3.txt');
    await touche('PageDown', 'PageDown', 34, 1);
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/t1.txt', 'après le dernier, le premier');
    await touche('PageUp', 'PageUp', 33, 1);
    assert.equal(await evaluer(`${editeurMs}.actif()`), '/mon-site/t3.txt', 'avant le premier, le dernier');
    await touche('w', 'KeyW', 87, 1);
    await pause(150);
    assert.deepEqual(await evaluer(`${editeurMs}.ouverts().filter((c) => /t[123]\\.txt$/.test(c))`), ['/mon-site/t1.txt', '/mon-site/t2.txt']);
    // Un fichier modifié : Alt+W pose la question, Annuler le garde
    await champ('(t.focus(), 0)');
    await taper('x');
    await touche('w', 'KeyW', 87, 1);
    await pause(200);
    assert.equal(await evaluer('!!document.querySelector("dialog[open]")'), true, 'la question « Fermer le fichier » est posée');
    await cliquer('dialog[open] .secondaire:last-child');
    await pause(150);
    assert.equal(await evaluer(`${editeurMs}.ouverts().includes("/mon-site/t2.txt")`), true, 'annulé : toujours ouvert');
    await nettoyerEssai('t1.txt', 't2.txt', 't3.txt');
  });

  await essai('recherche : « .* » cherche une expression régulière ; un motif invalide ou coûteux est expliqué ; $1 dans le remplacement', async () => {
    await ecrire('regex.txt', 'nom: Ada\nnom: Alan\nage 12\n');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/regex.txt")`);
    await pause(250);
    await touche('f', 'KeyF', 70, 2);
    await cliquer('.editeur:not([hidden]) [data-bascule=regex]');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) [data-bascule=regex]").getAttribute("aria-pressed")'), 'true');
    await evaluer('document.querySelector(".editeur:not([hidden]) [data-champ=requete]").focus()');
    await taper('[0-9]+');
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /1 résultat dans 1 fichier/);
    await evaluer('(() => { const c = document.querySelector(".editeur:not([hidden]) [data-champ=requete]"); c.value = ""; c.dispatchEvent(new Event("input")); })()');
    await taper('(');
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /Expression régulière invalide/);
    await evaluer('(() => { const c = document.querySelector(".editeur:not([hidden]) [data-champ=requete]"); c.value = "(a+)+"; c.dispatchEvent(new Event("input")); })()');
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /pourrait bloquer/);
    await evaluer('(() => { const c = document.querySelector(".editeur:not([hidden]) [data-champ=requete]"); c.value = "nom: (\\\\w+)"; c.dispatchEvent(new Event("input")); })()');
    await pause(400);
    assert.match(await texteDe('.editeur:not([hidden]) .recherche-resume'), /2 résultats/);
    await evaluer('(() => { const c = document.querySelector(".editeur:not([hidden]) [data-champ=remplacement]"); c.focus(); })()');
    await taper('$1 !');
    await cliquer('.editeur:not([hidden]) [data-action=remplacer-selection]');
    await pause(300);
    assert.equal(await champ('t.value'), 'Ada !\nAlan !\nage 12\n', '« $1 » reprend le groupe capturé');
    await champ('(t.focus(), 0)');
    await echap();
    await evaluer(`${editeurMs}.rechercher && 0`);
    await nettoyerEssai('regex.txt');
  });

  await essai('fichier modifié ailleurs : un bandeau propose Recharger ou Garder mes modifications ; rien n’est écrasé', async () => {
    await ecrire('ailleurs.txt', 'origine');
    await evaluer(`${editeurMs}.ouvrir("/mon-site/ailleurs.txt")`);
    await pause(250);
    await champ('(t.focus(), t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper(' + mien');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-bandeau").hidden'), true, 'pas de bandeau tant que le disque n’a pas changé');
    await ecrire('ailleurs.txt', 'version du terminal');
    await pause(250);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-bandeau").hidden'), false);
    assert.match(await texteDe('.editeur:not([hidden]) .editeur-bandeau-texte'), /modifié ailleurs/);
    assert.equal(await champ('t.value'), 'origine + mien', 'le texte de l’éditeur n’a pas bougé');
    assert.deepEqual(await evaluer(`${editeurMs}.conflits()`), ['/mon-site/ailleurs.txt']);
    await capture('modifie-ailleurs');
    // Garder : la version du disque devient la référence ; le fichier reste « modifié »
    await cliquer('.editeur:not([hidden]) .editeur-bandeau-actions .bouton:last-child');
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-bandeau").hidden'), true);
    assert.equal(await champ('t.value'), 'origine + mien');
    assert.equal(await evaluer(`${editeurMs}.modifies().includes("/mon-site/ailleurs.txt")`), true, 'toujours non enregistré');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/mon-site/ailleurs.txt")'), 'version du terminal', 'le disque n’a pas été touché');
    // Recharger : la version du disque remplace la nôtre, et Ctrl+Z rend la nôtre
    await ecrire('ailleurs.txt', 'seconde version');
    await pause(250);
    assert.equal(await evaluer('document.querySelector(".editeur:not([hidden]) .editeur-bandeau").hidden'), false);
    await cliquer('.editeur:not([hidden]) .editeur-bandeau-actions .bouton:first-child');
    assert.equal(await champ('t.value'), 'seconde version');
    assert.equal(await evaluer(`${editeurMs}.modifies().includes("/mon-site/ailleurs.txt")`), false, 'rien à enregistrer');
    await champ('(t.focus(), 0)');
    await touche('z', 'KeyZ', 90, 2);
    assert.equal(await champ('t.value'), 'origine + mien', 'Ctrl+Z rend notre version');
    await nettoyerEssai('ailleurs.txt');
  });

  // ------------------------------------------------------------------------------- aperçu en direct
  const messagesApercu = () => evaluer('[...document.querySelectorAll(".apercu-message .apercu-texte")].map((e) => e.textContent)');
  const attendreMessage = async (regex, essais = 40) => {
    for (let i = 0; i < essais; i++) {
      if ((await messagesApercu()).some((m) => regex.test(m))) return true;
      await pause(100);
    }
    throw new Error(`message ${regex} jamais reçu ; reçus : ${JSON.stringify(await messagesApercu())}`);
  };
  const apercuMs = 'window.baydeckWeb.apercu()';

  await essai('aperçu : la page du projet s’affiche dans un cadre isolé ; console, erreur et isolation', async () => {
    await evaluer(`(async () => {
      const d = window.baydeckWeb.disque;
      await d.ecrire('/apercu-test/index.html', '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>t</title><link rel="stylesheet" href="style.css"></head><body><h1 id="t">Bonjour</h1><a href="page2.html" id="l">p2</a><script src="app.js"></script></body></html>');
      await d.ecrire('/apercu-test/style.css', 'h1 { color: rgb(1, 2, 3); }');
      await d.ecrire('/apercu-test/app.js', 'console.log("version", 1 + 1); try { localStorage.getItem("x"); console.log("ls-possible"); } catch (e) { console.log("ls-" + e.name); } try { top.document.title; console.log("top-possible"); } catch (e) { console.log("top-isole"); } setTimeout(() => { throw new Error("boum"); }, 20);');
    })()`);
    await evaluer('location.hash = "#projet/apercu-test"');
    await pause(500);
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").hidden'), false, 'le cadre est visible');
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").getAttribute("sandbox")'), 'allow-scripts allow-forms allow-modals allow-popups', 'jamais allow-same-origin');
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").srcdoc.includes("rgb(1, 2, 3)")'), true, 'la feuille de style est insérée');
    assert.equal(await attendreMessage(/^version 2$/), true, 'console.log de la page relayé');
    assert.equal(await attendreMessage(/^ls-SecurityError$/), true, 'localStorage de l’IDE inaccessible');
    assert.equal(await attendreMessage(/^top-isole$/), true, 'la fenêtre parente est inaccessible');
    assert.equal(await attendreMessage(/Erreur : .*boum/), true, 'l’erreur de la page est signalée');
    assert.equal(await evaluer('!document.querySelector(".apercu-console").hidden'), true, 'la console s’ouvre sur une erreur');
    assert.equal(await evaluer('document.querySelector(".apercu-compteur").classList.contains("erreur")'), true);
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'index.html', 'l’adresse montre le chemin de la page dans le projet');
    await capture('apercu');
  });

  await essai('aperçu : mis à jour à l’enregistrement seulement (mode manuel), pas avant', async () => {
    const E = 'window.baydeckWeb.editeurs.get("apercu-test")';
    await evaluer(`${E}.ouvrir("/apercu-test/app.js")`);
    await pause(200);
    await champ('(t.setSelectionRange(0, t.value.length), 0)');
    await taper('console.log("version", 2);');
    await pause(700);
    assert.equal(await attendreMessage(/^version 2$/, 3), true, 'rien n’a changé : le fichier n’est pas enregistré');
    assert.equal(await evaluer(`${E}.modifies().length`), 1);
    await touche('s', 'KeyS', 83, 2);
    await pause(800);
    const messages = await messagesApercu();
    assert.deepEqual(messages, ['version 2'], 'la console est vidée puis reçoit le nouveau message');
    assert.equal(await evaluer('document.querySelector(".apercu-compteur").textContent'), '1');
    await taper(' console.log("suite");');
    await touche('s', 'KeyS', 83, 2);
    await pause(800);
    assert.deepEqual(await messagesApercu(), ['version 2', 'suite']);
  });

  await essai('aperçu : un lien vers une autre page du projet la charge ; la liste des pages suit', async () => {
    const d = 'window.baydeckWeb.disque';
    await evaluer(`(async () => {
      await ${d}.ecrire('/apercu-test/page2.html', '<!doctype html><html lang="fr"><head><title>p2</title></head><body><p>Deuxième</p><script>console.log("page2 chargée");</script></body></html>');
      await ${d}.ecrire('/apercu-test/app.js', 'setTimeout(() => document.getElementById("l").click(), 100);');
    })()`);
    await pause(900);
    assert.equal(await attendreMessage(/^page2 chargée$/, 30), true, 'le clic sur le lien a chargé page2.html');
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'page2.html');
    assert.deepEqual(await evaluer('[...document.querySelectorAll("#apercu-pages option")].map((o) => o.value)'), ['index.html', 'page2.html'], 'la liste propose les pages du projet');
    await evaluer(`${d}.ecrire('/apercu-test/app.js', '// plus de clic automatique')`);
    await pause(700);
    await evaluer(`document.querySelector(".apercu-page").value = "index.html"; document.querySelector(".apercu-page").dispatchEvent(new Event("change"))`);
    await pause(500);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-test/index.html');
  });

  await essai('aperçu : fichier manquant signalé, lien introuvable signalé, formulaire jamais envoyé', async () => {
    const d = 'window.baydeckWeb.disque';
    await evaluer(`${d}.ecrire('/apercu-test/index.html', '<!doctype html><html lang="fr"><head><title>t</title><script src="absent.js"></script></head><body><a href="nulle.html" id="l">x</a><form id="f"><button>ok</button></form><script>document.getElementById("l").click(); document.getElementById("f").requestSubmit(); fetch("data.json").then((r) => r.json()).then((j) => console.log("json", j.a)); fetch("nul.json").then((r) => console.log("statut", r.status));</script></body></html>')`);
    await evaluer(`${d}.ecrire('/apercu-test/data.json', '{"a": 7}')`);
    await pause(900);
    assert.equal(await attendreMessage(/Fichier introuvable : absent\.js \(demandé par index\.html\)/, 20), true);
    assert.equal(await attendreMessage(/Page introuvable dans le projet : nulle\.html/, 20), true);
    assert.equal(await attendreMessage(/Formulaire non envoyé/, 20), true);
    assert.equal(await attendreMessage(/^json 7$/, 20), true, 'fetch lit un fichier du projet');
    assert.equal(await attendreMessage(/^statut 404$/, 20), true, 'fetch d’un fichier absent : 404');
  });

  await essai('aperçu : sans page HTML, un message l’explique ; sans projet aussi ; le bouton recharger', async () => {
    await evaluer('window.baydeckWeb.disque.supprimer("/apercu-test/index.html")');
    await evaluer('window.baydeckWeb.disque.supprimer("/apercu-test/page2.html")');
    await pause(700);
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").hidden'), true);
    assert.match(await texteDe('.apercu-vide'), /n’a pas de page HTML/);
    assert.equal(await evaluer('document.querySelector(".apercu-recharger").disabled'), true);
    await evaluer('window.baydeckWeb.disque.ecrire("/apercu-test/index.html", "<p>retour</p><script>console.log(\\"revenu\\")</script>")');
    await pause(700);
    assert.equal(await attendreMessage(/^revenu$/, 20), true, 'la page recréée revient dans l’aperçu');
    await cliquer('.apercu-recharger');
    await pause(500);
    assert.equal(await attendreMessage(/^revenu$/, 20), true);
    await evaluer('location.hash = ""');
    await pause(300);
    assert.match(await texteDe('.apercu-vide'), /Ouvre un projet/);
  });

  await essai('aperçu rapide : le CSS se met à jour sans recharger la page, un changement de HTML recharge en gardant le défilement', async () => {
    const page1 = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body style="margin:0"><div style="height:3000px">haut</div><p>bas</p>'
      + '<script>console.log("boot"); new MutationObserver(function () { console.log("couleur " + getComputedStyle(document.body).color); }).observe(document.head, { childList: true, subtree: true, characterData: true });</script>'
      + '<script>setTimeout(function () { scrollTo(0, 400); }, 50);</script></body></html>';
    await evaluer(`(async () => {
      const d = window.baydeckWeb.disque;
      await d.ecrire('/apercu-rapide/index.html', ${JSON.stringify(page1)});
      await d.ecrire('/apercu-rapide/style.css', 'body { color: rgb(1, 2, 3); }');
    })()`);
    await evaluer('location.hash = "#projet/apercu-rapide"');
    await pause(600);
    assert.equal(await attendreMessage(/^boot$/), true);
    await pause(500); // la page défile à 400 et l'aperçu le retient
    const compter = async (re) => (await messagesApercu()).filter((m) => re.test(m)).length;
    assert.equal(await compter(/^boot$/), 1);
    // Un changement de couleur : mis à jour dans la page, SANS recharger (« boot » n'est pas relu), et vite
    const t0 = Date.now();
    await evaluer('window.baydeckWeb.disque.ecrire("/apercu-rapide/style.css", "body { color: rgb(4, 5, 6); }")');
    await attendreMessage(/^couleur rgb\(4, 5, 6\)$/, 40);
    const delai = Date.now() - t0;
    assert.ok(delai < 600, `mise à jour en ${delai} ms`);
    assert.equal(await compter(/^boot$/), 1, 'la page n’a pas été rechargée');
    // Un changement du HTML : la page est rechargée, à la même position de défilement
    const page2 = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"></head><body style="margin:0"><div style="height:3000px">haut</div><p>bas</p>'
      + '<script>console.log("boot2"); window.addEventListener("load", function () { console.log("defil " + Math.round(scrollY)); });</script></body></html>';
    await evaluer(`window.baydeckWeb.disque.ecrire("/apercu-rapide/index.html", ${JSON.stringify(page2)})`);
    assert.equal(await attendreMessage(/^boot2$/, 40), true, 'le HTML a changé : la page est rechargée');
    assert.equal(await attendreMessage(/^defil 400$/, 40), true, 'la position de défilement est rétablie');
    // « Recharger » recharge toujours
    await cliquer('.apercu-recharger');
    await pause(400);
    assert.equal(await compter(/^boot2$/), 1, 'la console est vidée puis reçoit le message de la page rechargée');
    await evaluer('location.hash = ""');
    await pause(300);
    await evaluer('window.baydeckWeb.disque.supprimer("/apercu-rapide")');
  });
  const adresseApercu = (valeur) => evaluer(`(() => { const c = document.querySelector(".apercu-page"); c.value = ${JSON.stringify(valeur)}; c.dispatchEvent(new Event("change")); })()`);

  await essai('aperçu : précédent / suivant et adresse (chemin dans le projet) ; une adresse inconnue est signalée sans rien changer', async () => {
    await evaluer(`(async () => {
      const d = window.baydeckWeb.disque;
      await d.ecrire('/apercu-menu/index.html', '<!doctype html><html><body><p>i</p><script>console.log("page index");</script></body></html>');
      await d.ecrire('/apercu-menu/a.html', '<!doctype html><html><body><p>a</p><script>console.log("page a");</script></body></html>');
      await d.ecrire('/apercu-menu/b.html', '<!doctype html><html><body><p>b</p><script>console.log("page b");</script></body></html>');
      await d.ecrire('/apercu-menu/style.css', 'p { color: red; }');
    })()`);
    await evaluer('location.hash = "#projet/apercu-menu"');
    await pause(700);
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'index.html');
    assert.equal(await evaluer('document.querySelector(".apercu-precedent").disabled'), true, 'rien avant la première page');
    assert.equal(await evaluer('document.querySelector(".apercu-suivant").disabled'), true);
    await adresseApercu('a.html');
    await pause(500);
    assert.equal(await attendreMessage(/^page a$/, 30), true);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html');
    assert.equal(await evaluer('document.querySelector(".apercu-precedent").disabled'), false);
    await cliquer('.apercu-precedent');
    await pause(500);
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'index.html', 'précédent revient à la page d’avant');
    assert.equal(await evaluer('document.querySelector(".apercu-suivant").disabled'), false);
    await cliquer('.apercu-suivant');
    await pause(500);
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'a.html');
    await adresseApercu('/b.html'); // un chemin commençant par « / » part de la racine du projet
    await pause(500);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/b.html');
    await cliquer('.apercu-precedent');
    await pause(400);
    await adresseApercu('index.html'); // une nouvelle page après un retour en arrière coupe la suite de l'historique
    await pause(400);
    assert.equal(await evaluer('document.querySelector(".apercu-suivant").disabled'), true);
    assert.deepEqual(await evaluer(`${apercuMs}.etat().historique.liste`), ['/apercu-menu/index.html', '/apercu-menu/a.html', '/apercu-menu/index.html']);
    // Une adresse inconnue ou qui n'est pas une page : message dans la console, adresse remise, page inchangée
    await adresseApercu('nulle.html');
    await pause(200);
    assert.equal(await evaluer('document.querySelector(".apercu-page").value'), 'index.html');
    assert.equal(await attendreMessage(/Page introuvable dans le projet : nulle\.html/, 20), true);
    await adresseApercu('style.css');
    assert.equal(await attendreMessage(/n’est pas une page HTML : style\.css/, 20), true);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/index.html');
  });

  await essai('aperçu : suit le fichier HTML actif de l’éditeur, une fois par fichier', async () => {
    const E = 'window.baydeckWeb.editeurs.get("apercu-menu")';
    await evaluer(`${E}.ouvrir("/apercu-menu/b.html")`);
    await pause(600);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/b.html', 'ouvrir b.html dans l’éditeur l’affiche dans l’aperçu');
    await adresseApercu('a.html');
    await pause(400);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html');
    await evaluer(`${E}.ouvrir("/apercu-menu/style.css")`); // un fichier qui n'est pas une page : l'aperçu ne bouge pas
    await pause(400);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html');
    await evaluer(`${E}.ouvrir("/apercu-menu/b.html")`); // b.html a déjà été suivi : pas de nouveau saut
    await pause(400);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html', 'une page choisie à la main n’est pas défaite pour le même fichier');
    await evaluer(`${E}.ouvrir("/apercu-menu/index.html")`);
    await pause(400);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/index.html');
  });

  await essai('aperçu : tailles d’appareil, pivoter, retour à la taille du panneau', async () => {
    const choix = () => evaluer('[...document.querySelectorAll(".menu-element")].map((b) => b.textContent)');
    const clic = (texte) => evaluer(`[...document.querySelectorAll('.menu-element')].find((b) => b.textContent.includes(${JSON.stringify(texte)})).click()`);
    const style = (prop) => evaluer(`document.querySelector('.apercu-cadre').style.${prop}`);
    await cliquer('.apercu-reglages');
    assert.deepEqual(await choix(), ['Taille adaptée au panneau', 'Mobile (375×667)', 'Mobile large (430×932)', 'Tablette (768×1024)', 'Ordinateur (1280×800)', 'Recharger à l’enregistrement'], 'pas de « Pivoter » sans appareil');
    await clic('Mobile (375×667)');
    assert.equal(await evaluer('document.querySelector(".apercu-corps").classList.contains("avec-appareil")'), true);
    assert.equal(await style('width'), '375px');
    assert.equal(await style('height'), '667px');
    const k = Number((await style('transform')).match(/scale\(([\d.]+)\)/)[1]);
    assert.ok(k > 0 && k <= 1, `réduit pour entrer dans le panneau (échelle ${k})`);
    assert.equal(await evaluer('document.querySelector(".apercu-ecran").style.width'), `${Math.round(375 * k)}px`);
    await capture('apercu-mobile');
    await cliquer('.apercu-reglages');
    assert.equal((await choix()).includes('Pivoter (portrait / paysage)'), true);
    await clic('Pivoter');
    assert.equal(await style('width'), '667px');
    assert.equal(await style('height'), '375px');
    assert.equal(await evaluer(`${apercuMs}.etat().pivote`), true);
    await cliquer('.apercu-reglages');
    await clic('Taille adaptée');
    assert.equal(await evaluer('document.querySelector(".apercu-corps").classList.contains("avec-appareil")'), false);
    assert.equal(await style('width'), '');
    assert.equal(await evaluer(`${apercuMs}.etat().appareil`), null);
    assert.equal(await evaluer(`${apercuMs}.etat().pivote`), false, 'revenir à la taille du panneau remet le portrait');
  });

  await essai('aperçu : ouvrir dans un nouvel onglet (coquille + même cadre isolé), suit les modifications et les liens, sa console est ignorée, fermé il est oublié', async () => {
    const d = 'window.baydeckWeb.disque';
    const X = `${apercuMs}.externe()`;
    await evaluer(`${d}.ecrire('/apercu-menu/index.html', '<!doctype html><html><body><p>miroir-1</p><script>console.log("depuis index");</script></body></html>')`);
    await pause(700);
    assert.equal(await evaluer(`${apercuMs}.etat().externe`), false, 'rien d’ouvert au départ');
    await cliquer('.apercu-externe');
    await pause(1000);
    assert.equal(await evaluer(`${apercuMs}.etat().externe`), true, 'l’onglet est ouvert');
    assert.equal(await evaluer(`${X}.cadre.getAttribute('sandbox')`), 'allow-scripts allow-forms allow-modals allow-popups', 'les mêmes droits que le panneau');
    assert.equal(await evaluer(`${X}.cadre.getAttribute('sandbox').includes('same-origin')`), false, 'jamais allow-same-origin');
    assert.equal(await evaluer(`${X}.cadre.contentDocument === null`), true, 'le code de la page n’est pas lisible depuis l’IDE (origine isolée)');
    assert.equal(await evaluer(`${X}.cadre.srcdoc.includes('miroir-1')`), true, 'la page du projet est dans le cadre');
    assert.equal(await evaluer(`${X}.fenetre.document.title`), 'Aperçu : index.html');
    assert.equal(await evaluer(`${X}.charge`), true, 'la page de l’onglet a envoyé son chargement');
    // Le miroir suit les modifications du projet
    await evaluer(`${d}.ecrire('/apercu-menu/index.html', '<!doctype html><html><body><p>miroir-2</p></body></html>')`);
    await pause(900);
    assert.equal(await evaluer(`${X}.cadre.srcdoc.includes('miroir-2')`), true, 'la page de l’onglet est rechargée à l’enregistrement');
    // Un lien suivi dans l'onglet change la page de l'aperçu ; la console de l'onglet n'est pas recopiée dans le panneau
    const depuisOnglet = (donnees) => evaluer(`${X}.fenetre.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(donnees)}, source: ${X}.cadre.contentWindow }))`);
    await depuisOnglet({ baydeck: 'apercu', type: 'console', niveau: 'log', texte: 'bruit-du-miroir' });
    await depuisOnglet({ baydeck: 'apercu', type: 'naviguer', href: 'a.html' });
    await pause(700);
    assert.equal((await messagesApercu()).some((m) => m === 'bruit-du-miroir'), false, 'la console du miroir est ignorée');
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html', 'un lien suivi dans l’onglet change la page');
    assert.equal(await evaluer(`${X}.cadre.srcdoc.includes('page a')`), true, 'et l’onglet l’affiche');
    // Un message qui ne vient pas du cadre de l'onglet est refusé
    await evaluer(`${X}.fenetre.dispatchEvent(new MessageEvent('message', { data: { baydeck: 'apercu', type: 'naviguer', href: 'b.html' } }))`);
    await pause(300);
    assert.equal(await evaluer(`${apercuMs}.etat().page`), '/apercu-menu/a.html', 'seul le cadre de l’onglet est écouté');
    // Fermé, l'onglet est oublié (et le bouton peut en rouvrir un)
    await evaluer(`${X}.fenetre.close()`);
    await pause(500);
    assert.equal(await evaluer(`${apercuMs}.etat().externe`), false);
    await adresseApercu('index.html');
    await pause(300);
  });

  await essai('aperçu : avec l’enregistrement automatique, il se met à jour tout seul après la frappe (sans Ctrl + S), aussi dans l’autre onglet', async () => {
    const E = 'window.baydeckWeb.editeurs.get("apercu-menu")';
    await evaluer(`${E}.ouvrir("/apercu-menu/index.html")`);
    await pause(700);
    await evaluer('window.baydeckWeb.reglages.editeur.enregistrement = "auto"; ' + `${E}.appliquerEnregistrement()`);
    await cliquer('.apercu-externe');
    await pause(900);
    assert.equal(await evaluer(`${apercuMs}.etat().externe`), true);
    await champ('(t.focus(), t.setSelectionRange(t.value.length, t.value.length), 0)');
    await taper('<p>auto-ok</p>');
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").srcdoc.includes("auto-ok")'), false, 'pas encore : la demi-seconde d’attente n’est pas écoulée');
    await pause(1500);
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").srcdoc.includes("auto-ok")'), true, 'le panneau est à jour sans Ctrl + S');
    assert.equal(await evaluer(`${apercuMs}.externe().cadre.srcdoc.includes("auto-ok")`), true, 'l’onglet aussi');
    assert.deepEqual(await evaluer(`${E}.modifies()`), [], 'le fichier a été enregistré tout seul');
    await evaluer(`${apercuMs}.externe().fenetre.close()`);
    await evaluer('window.baydeckWeb.reglages.editeur.enregistrement = "manuel"; ' + `${E}.appliquerEnregistrement()`);
    await pause(300);
  });

  await essai('aperçu : « Recharger à l’enregistrement » décoché : seul le bouton recharge ; recoché : automatique', async () => {
    const clic = (texte) => evaluer(`[...document.querySelectorAll('.menu-element')].find((b) => b.textContent.includes(${JSON.stringify(texte)})).click()`);
    const d = 'window.baydeckWeb.disque';
    await cliquer('.apercu-reglages');
    await clic('Recharger à l’enregistrement');
    assert.equal(await evaluer(`${apercuMs}.etat().rechargerAuto`), false);
    await evaluer(`${d}.ecrire('/apercu-menu/index.html', '<!doctype html><html><body><script>console.log("v2");</script></body></html>')`);
    await pause(900);
    assert.equal((await messagesApercu()).some((m) => m === 'v2'), false, 'l’enregistrement ne recharge plus la page');
    await cliquer('.apercu-recharger');
    assert.equal(await attendreMessage(/^v2$/, 30), true, 'le bouton recharge');
    await cliquer('.apercu-reglages');
    await clic('Recharger à l’enregistrement');
    assert.equal(await evaluer(`${apercuMs}.etat().rechargerAuto`), true);
    await evaluer(`${d}.ecrire('/apercu-menu/index.html', '<!doctype html><html><body><script>console.log("v3");</script></body></html>')`);
    assert.equal(await attendreMessage(/^v3$/, 40), true, 'de nouveau automatique');
    await evaluer('location.hash = ""');
    await pause(300);
    await evaluer(`${d}.supprimer("/apercu-menu")`);
  });

  await essai('aperçu : une page qui envoie des messages en boucle ne fige pas l’IDE (messages ignorés, puis page arrêtée)', async () => {
    // Audit du 10 décembre 2026 : sans limite de débit, 1 s de messages gelait l’onglet 46 s (console) ou plus de 2 min (erreurs).
    const page = '<!doctype html><body><script>const t0 = Date.now(); let n = 0; while (Date.now() - t0 < 800) { parent.postMessage({ baydeck: "apercu", type: n % 2 ? "erreur" : "console", message: "e" + n, texte: "x" + n, niveau: "log" }, "*"); n++; }<\/script>';
    await evaluer(`window.baydeckWeb.disque.ecrire('/apercu-flot/index.html', ${JSON.stringify(page)})`);
    await evaluer('location.hash = "#projet/apercu-flot"');
    await pause(2500);
    const debut = Date.now();
    assert.equal(await evaluer('1 + 1'), 2);
    // Avant correction : 46 s (console) ou plus de 2 min (erreurs). Il reste le coût de réception des messages par le navigateur (de 1 à 5 s ici).
    assert.ok(Date.now() - debut < 12000, `l’IDE a mis ${Date.now() - debut} ms à répondre`);
    assert.equal(await attendreMessage(/elle a été arrêtée/, 40), true, 'la page qui insiste est arrêtée');
    assert.equal(await evaluer('document.querySelector(".apercu-cadre") === null'), true, 'son cadre est retiré (ce qui coupe le flot à la source)');
    assert.ok((await messagesApercu()).length <= 501, 'la console reste bornée');
    // « Recharger » remet un cadre neuf (avec la même page : elle sera arrêtée de nouveau, ce qui ne change rien ici)
    await evaluer('window.baydeckWeb.disque.ecrire("/apercu-flot/index.html", "<!doctype html><body><p id=ok>calme</p>")');
    await cliquer('.apercu-recharger');
    await pause(600);
    assert.equal(await evaluer('document.querySelector(".apercu-cadre") !== null'), true, 'un cadre neuf est remis');
    assert.equal(await evaluer('document.querySelector(".apercu-cadre").srcdoc.includes("calme")'), true, 'avec la page à jour');
    await evaluer('location.hash = ""');
    await pause(300);
    await evaluer('window.baydeckWeb.disque.supprimer("/apercu-flot")');
  });

  await essai('aperçu : nettoyage (supprime le projet de test)', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("apercu-test")?.enregistrerTout()');
    await evaluer('window.baydeckWeb.disque.supprimer("/apercu-test")');
    await pause(100);
  });

  // ------------------------------------------------------------------------------- terminal simulé
  const SESSION = '.terminal-session:not([hidden])';
  const sortieTerm = () => evaluer(`document.querySelector('${SESSION} .terminal-sortie').innerText`);
  const termCmd = async (ligne) => {
    // Le terminal peut se redessiner juste après un changement de projet : on clique jusqu'à ce que le champ ait vraiment le focus.
    for (let i = 0; i < 8; i++) {
      await cliquer(`${SESSION} .terminal-champ`);
      if (await evaluer(`document.activeElement === document.querySelector('${SESSION} .terminal-champ')`)) break;
      await pause(250);
    }
    await taper(ligne);
    await entree();
    await pause(700);
  };
  const termMs = 'window.baydeckWeb.terminal()';

  await essai('terminal : démarre dans le dossier du projet ; ls, pwd, echo, redirection, cat', async () => {
    await evaluer(`(async () => { const d = window.baydeckWeb.disque; await d.ecrire('/term-test/lisez.md', '# Bonjour\\n'); await d.ecrire('/term-test/src/a.js', 'let a = 1;\\n'); })()`);
    await evaluer('location.hash = "#projet/term-test"');
    await pause(500);
    assert.equal(await evaluer(`${termMs}.etat().racine`), '/term-test');
    assert.equal(await texteDe(`${SESSION} .terminal-saisie .terminal-invite`), '~ $');
    assert.doesNotMatch(await sortieTerm(), /simulé|simulated/i, 'aucune explication « terminal simulé » à l’ouverture');
    await termCmd('ls');
    assert.match(await sortieTerm(), /~ \$ ls\nlisez\.md {2}src\n/);
    await termCmd('pwd');
    assert.match(await sortieTerm(), /\n\/term-test\n/);
    await termCmd('echo "salut le monde" > a.txt');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/term-test/a.txt")'), 'salut le monde\n');
    assert.ok((await noeuds()).includes('/term-test/a.txt'), 'l’explorateur voit le nouveau fichier');
    await termCmd('cat a.txt');
    assert.match(await sortieTerm(), /\nsalut le monde\n/);
    await termCmd('grep -rn "let" .');
    assert.match(await sortieTerm(), /src\/a\.js:1:let a = 1;/);
    await capture('terminal');
  });

  await essai('terminal : erreurs en rouge, historique aux flèches, complétion avec Tab, Ctrl+C, Ctrl+L', async () => {
    await termCmd('commandeinconnue');
    assert.match(await sortieTerm(), /commandeinconnue : commande introuvable/);
    assert.equal(await evaluer(`!!document.querySelector('${SESSION} .terminal-erreur')`), true, 'texte d’erreur en classe « erreur »');
    await cliquer(`${SESSION} .terminal-champ`);
    await touche('ArrowUp', 'ArrowUp', 38);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'commandeinconnue');
    await touche('ArrowUp', 'ArrowUp', 38);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'grep -rn "let" .');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'commandeinconnue');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), '', 'retour à la ligne en cours');
    await taper('cat a.t');
    await touche('Tab', 'Tab', 9);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'cat a.txt ');
    await taper('xyz');
    await touche('c', 'KeyC', 67, 2);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), '', 'Ctrl+C annule la ligne');
    assert.match(await sortieTerm(), /cat a\.txt xyz\^C/);
    await taper('ls');
    await touche('Tab', 'Tab', 9);
    await taper('s');
    await touche('Tab', 'Tab', 9);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'ls src/', 'un seul candidat : complété, dossier suivi d’un /');
    await touche('c', 'KeyC', 67, 2);
    await touche('l', 'KeyL', 76, 2);
    assert.equal(await sortieTerm(), '', 'Ctrl+L efface l’écran');
    await taper('mkd'); // « mk » ne suffit plus : mktemp existe aussi
    await touche('Tab', 'Tab', 9);
    assert.equal(await evaluer(`document.querySelector('${SESSION} .terminal-champ').value`), 'mkdir ');
    await touche('c', 'KeyC', 67, 2);
    await touche('l', 'KeyL', 76, 2);
  });

  await essai('terminal : plusieurs terminaux en onglets, chacun garde son dossier ; exit ferme', async () => {
    await termCmd('cd src');
    assert.equal(await texteDe(`${SESSION} .terminal-saisie .terminal-invite`), '~/src $');
    await cliquer('.terminal-nouveau');
    await pause(200);
    assert.deepEqual(await evaluer(`${termMs}.etat().sessions.map((s) => s.nom)`), ['Terminal 1', 'Terminal 2']);
    assert.equal(await evaluer(`${termMs}.etat().actif`), 1);
    assert.equal(await texteDe(`${SESSION} .terminal-saisie .terminal-invite`), '~ $', 'le nouveau terminal démarre dans le projet');
    await cliquer('.terminal-onglet:nth-child(1) .terminal-onglet-titre');
    await pause(150);
    assert.equal(await texteDe(`${SESSION} .terminal-saisie .terminal-invite`), '~/src $', 'le premier a gardé son dossier');
    await termCmd('exit');
    assert.deepEqual(await evaluer(`${termMs}.etat().sessions.map((s) => s.nom)`), ['Terminal 2']);
    await termCmd('exit');
    assert.equal(await evaluer(`${termMs}.etat().sessions.length`), 1, 'fermer le dernier terminal en rouvre un neuf');
  });

  await essai('terminal : open ouvre l’éditeur ; l’éditeur suit les changements faits depuis le terminal', async () => {
    const E = 'window.baydeckWeb.editeurs.get("term-test")';
    await termCmd('open src/a.js');
    assert.deepEqual(await evaluer(`${E}.ouverts()`), ['/term-test/src/a.js']);
    // Fichier non modifié dans l'éditeur : il est relu quand le terminal le change.
    await termCmd('echo "let b = 2;" > src/a.js');
    await pause(300);
    assert.equal(await champ('t.value'), 'let b = 2;\n');
    assert.equal(await evaluer(`${E}.modifies().length`), 0);
    // Fichier modifié dans l'éditeur : jamais écrasé.
    await champ('(t.focus(), t.setSelectionRange(0, 0), 0)');
    await taper('// ');
    await termCmd('echo "let c = 3;" > src/a.js');
    await pause(300);
    assert.equal(await champ('t.value'), '// let b = 2;\n', 'le texte de l’éditeur est intact');
    assert.equal(await evaluer(`${E}.modifies().length`), 1);
    // Supprimé depuis le terminal : l'onglet est marqué (barré), le texte reste.
    await termCmd('rm src/a.js');
    await pause(300);
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .onglet[data-chemin="/term-test/src/a.js"]').classList.contains('supprime')`), true);
    assert.equal(await champ('t.value'), '// let b = 2;\n');
    await touche('s', 'KeyS', 83, 2);
    await pause(300);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/term-test/src/a.js")'), true, 'enregistrer recrée le fichier');
    assert.equal(await evaluer(`document.querySelector('.editeur:not([hidden]) .onglet[data-chemin="/term-test/src/a.js"]').classList.contains('supprime')`), false);
  });

  await essai('terminal : les terminaux sont par projet, et gardent leur contenu quand on revient', async () => {
    await evaluer('location.hash = ""');
    await pause(300);
    await evaluer('location.hash = "#projet/term-test"');
    await pause(400);
    assert.match(await sortieTerm(), /rm src\/a\.js/, 'le terminal a gardé son historique à l’écran');
    await evaluer('window.baydeckWeb.disque.creerDossier("/autre-projet")');
    await evaluer('location.hash = "#projet/autre-projet"');
    await pause(900);
    assert.equal(await evaluer(`${termMs}.etat().racine`), '/autre-projet');
    assert.equal(await evaluer(`${termMs}.etat().sessions.length`), 1);
    assert.doesNotMatch(await sortieTerm(), /rm src/, 'un autre projet a son propre terminal');
    await termCmd('help');
    assert.match(await sortieTerm(), /Commandes disponibles[\s\S]*grep/);
    await evaluer('location.hash = ""');
    await pause(300);
    assert.match(await texteDe('.terminal-vide'), /Ouvre un projet/);
    assert.equal(await evaluer('document.querySelector(".terminal-nouveau").disabled'), true);
  });

  await essai('terminal : couleurs ANSI (jamais du HTML), liens http(s) cliquables, rien d’autre n’est lié', async () => {
    const E = '\u001b';
    await evaluer(`window.baydeckWeb.disque.ecrire('/term-test/couleurs.txt', ${JSON.stringify(`${E}[31mrouge${E}[0m normal ${E}[1;32mvert gras${E}[0m ${E}[38;5;196mvif${E}[0m ${E}[2J\nvoir https://exemple.org/page, et javascript:alert(1) <img src=x onerror=alert(2)>\n`)})`);
    await evaluer('location.hash = "#projet/term-test"');
    await pause(400);
    await termCmd('cat couleurs.txt');
    assert.equal(await texteDe(`${SESSION} .terminal-texte.ansi-fg-1`), 'rouge');
    assert.equal(await texteDe(`${SESSION} .terminal-texte.ansi-fg-2.ansi-gras`), 'vert gras');
    assert.equal(await evaluer(`[...document.querySelectorAll('${SESSION} .terminal-texte')].find((e) => e.textContent.includes('vif')).style.color`), 'rgb(255, 0, 0)', 'couleur 256 en ligne');
    assert.doesNotMatch(await sortieTerm(), /\[31m|\[0m|\[2J|\u001b/, 'les séquences ne sont pas affichées');
    assert.equal(await evaluer(`document.querySelectorAll('${SESSION} .terminal-sortie img').length`), 0, 'le texte reste du texte');
    assert.match(await sortieTerm(), /<img src=x onerror=alert\(2\)>/);
    assert.equal(await evaluer(`document.querySelectorAll('${SESSION} a.terminal-lien').length`), 1, 'un seul lien : jamais javascript:');
    assert.equal(await evaluer(`document.querySelector('${SESSION} a.terminal-lien').getAttribute('href')`), 'https://exemple.org/page');
    assert.equal(await texteDe(`${SESSION} a.terminal-lien`), 'https://exemple.org/page', 'sans la virgule finale');
    assert.equal(await evaluer(`document.querySelector('${SESSION} a.terminal-lien').target`), '_blank');
    assert.match(await evaluer(`document.querySelector('${SESSION} a.terminal-lien').rel`), /noopener/);
    await capture('terminal-couleurs');
  });

  await essai('terminal : les commandes colorent leur sortie à l’écran (ls, grep), jamais dans un tube ; sed, sort, diff, seq…', async () => {
    await termCmd('ls');
    assert.ok(await evaluer(`document.querySelectorAll('${SESSION} .terminal-texte.ansi-fg-4.ansi-gras').length`) >= 1, 'ls : les dossiers en bleu gras');
    await termCmd('echo "un deux un" > g.txt');
    await termCmd('grep un g.txt');
    assert.equal(await evaluer(`document.querySelectorAll('${SESSION} .terminal-texte.ansi-fg-1.ansi-gras').length`), 2, 'grep : les deux occurrences en rouge gras');
    await termCmd('echo "un deux un" | grep un');
    assert.match(await sortieTerm(), /\$ echo "un deux un" \| grep un\nun deux un\n/, 'dans un tube : texte simple');
    await termCmd('printf "b 2\\na 10\\nc 1\\n" | sort -k2 -n | sed "s/ /=/" | tee t.txt');
    assert.match(await sortieTerm(), /c=1\na=2\nb=10\n|c=1\nb=2\na=10\n/, 'sort -k2 -n puis sed');
    await termCmd('seq 3 | paste -s -d+ | tr + " "');
    assert.match(await sortieTerm(), /1 2 3\n/);
    await termCmd('date +%Y | wc -c');
    assert.match(await sortieTerm(), /\$ date \+%Y \| wc -c\n5\n/);
    await capture('terminal-commandes');
  });

  await essai('terminal : scripts sur plusieurs lignes (invite « > »), for, fonctions, read interactif, Ctrl + C sur une boucle infinie', async () => {
    const INVITE = `${SESSION} .terminal-saisie .terminal-invite`;
    const CHAMP = `${SESSION} .terminal-champ`;
    await termCmd('for i in 1 2 3; do');
    assert.equal(await texteDe(INVITE), '>', 'commande inachevée : l’invite devient « > »');
    await termCmd('  echo "n=$i"');
    assert.equal(await texteDe(INVITE), '>');
    await termCmd('done');
    assert.equal(await texteDe(INVITE), '~ $', 'commande complète : l’invite revient');
    assert.match(await sortieTerm(), /~ \$ for i in 1 2 3; do\n> {1,3}echo "n=\$i"\n> done\nn=1\nn=2\nn=3\n/);
    await termCmd('double() { echo $(( $1 * 2 )); }; double 21');
    assert.match(await sortieTerm(), /\n42\n/);
    // Ctrl + C annule une commande à moitié tapée
    await termCmd('if true; then');
    assert.equal(await texteDe(INVITE), '>');
    await cliquer(CHAMP);
    await touche('c', 'KeyC', 67, 2);
    assert.equal(await texteDe(INVITE), '~ $', 'Ctrl + C abandonne la saisie en cours');
    // read : le terminal attend une ligne, puis la remet à la commande
    await termCmd('read -p "Ton nom ? " nom; echo "Salut $nom"');
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), false, 'le champ est libre pour répondre');
    await taper('Zoé');
    await entree();
    await pause(500);
    assert.match(await sortieTerm(), /Ton nom \? Zoé\nSalut Zoé\n/);
    // Boucle infinie : Ctrl + C l'arrête, le terminal reste utilisable
    await termCmd('while true; do echo -n "."; done');
    await pause(400);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), true, 'la commande tourne : le champ est bloqué');
    assert.ok((await sortieTerm()).includes('....'), 'la sortie arrive pendant que ça tourne');
    await touche('c', 'KeyC', 67, 2);
    await pause(500);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), false, 'Ctrl + C a arrêté la boucle');
    assert.match(await sortieTerm(), /\^C\n/);
    await termCmd('echo encore là');
    assert.match(await sortieTerm(), /\nencore là\n/);
    // « sleep » long : Ctrl + C l'arrête aussi (audit du 10 décembre 2026, point J)
    await termCmd('sleep 600');
    await pause(300);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), true, 'sleep tourne : le champ est bloqué');
    await touche('c', 'KeyC', 67, 2);
    await pause(500);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), false, 'Ctrl + C a arrêté sleep');
    await termCmd('echo apres sleep');
    assert.match(await sortieTerm(), /\napres sleep\n/);
    // Un script écrit sur le disque, lancé comme un programme
    await termCmd(`printf '#!/bin/sh\\nfor f in "$@"; do echo "fichier: $f"; done\\n' > lister.sh`);
    await termCmd('sh lister.sh a b');
    assert.match(await sortieTerm(), /fichier: a\nfichier: b\n/);
    await capture('terminal-scripts');
  });

  await essai('terminal : archives (tar -czf / -tzf / -xzf, zip -r, unzip -l, gzip), avec la compression du navigateur', async () => {
    await termCmd('mkdir -p arch/dossier && cd arch');
    await termCmd(`printf 'ligne de test\\n%.0s' 1 2 3 4 5 6 7 8 9 10 > gros.txt`);
    await termCmd('echo petit > dossier/p.txt');
    await termCmd('tar -czvf sauve.tgz gros.txt dossier');
    assert.match(await sortieTerm(), /\$ tar -czvf sauve\.tgz gros\.txt dossier\ngros\.txt\ndossier\/\ndossier\/p\.txt\n/);
    await termCmd('tar -tzf sauve.tgz');
    assert.match(await sortieTerm(), /\$ tar -tzf sauve\.tgz\ngros\.txt\ndossier\/\ndossier\/p\.txt\n/);
    await termCmd('mkdir ext && tar -xzf sauve.tgz -C ext && cat ext/dossier/p.txt');
    assert.match(await sortieTerm(), /\npetit\n/);
    await termCmd('zip -r sauve.zip gros.txt dossier');
    assert.match(await sortieTerm(), /  adding: gros\.txt \(deflated \d+%\)\n  adding: dossier\/ \(stored 0%\)\n/);
    await termCmd('unzip -l sauve.zip');
    assert.match(await sortieTerm(), /Archive:  sauve\.zip\n  Length      Date    Time    Name\n-+  -+ -+   -+\n +\d+  \d{4}-\d\d-\d\d \d\d:\d\d   gros\.txt\n/);
    await termCmd('gzip -k gros.txt && zcat gros.txt.gz | wc -l && gzip -l gros.txt.gz');
    assert.match(await sortieTerm(), /\n10\n +compressed +uncompressed +ratio uncompressed_name\n/);
    await termCmd('gzip -c gros.txt');
    assert.match(await sortieTerm(), /binaire ne peut pas passer par un tube/);
    await capture('terminal-archives');
  });

  await essai('terminal : tableaux (indexés, associatifs, ${!a[@]}, mapfile, read -a, declare -p)', async () => {
    await termCmd('fruits=(pomme "poire verte" prune); fruits+=(kiwi); echo "${#fruits[@]} ${fruits[1]} ${fruits[-1]}"');
    assert.match(await sortieTerm(), /\n4 poire verte kiwi\n/);
    await termCmd('declare -A age=([zoé]=7 [max]=12); age[lou]=3; for k in "${!age[@]}"; do echo "$k=${age[$k]}"; done | sort');
    assert.match(await sortieTerm(), /\nlou=3\nmax=12\nzoé=7\n/);
    await termCmd('printf "a\\nb\\nc\\n" | { mapfile -t L; echo "${#L[@]}:${L[2]}"; }');
    assert.match(await sortieTerm(), /\n3:c\n/);
    await termCmd('declare -p fruits');
    assert.match(await sortieTerm(), /\ndeclare -a fruits=\(\[0\]="pomme" \[1\]="poire verte" \[2\]="prune" \[3\]="kiwi"\)\n/);
  });

  await essai('terminal : tâches de fond (&, jobs, sortie quand rien ne tourne, Done, wait, kill, select)', async () => {
    await termCmd('(sleep 0.15; echo depuis-le-fond) &');
    assert.match(await sortieTerm(), /\[1\] \d+/, 'le numéro de tâche et le pid sont annoncés');
    await pause(600); // le terminal est au repos : la sortie de la tâche arrive d'elle-même
    assert.match(await sortieTerm(), /depuis-le-fond/);
    await termCmd(' ');
    const apresVide = await sortieTerm();
    assert.match(apresVide, /\[1\]\+ +(Done|Fini) +\( sleep 0\.15; echo depuis-le-fond \)/, `bash signale les tâches finies avant l'invite suivante. Sortie : ${JSON.stringify(apresVide.slice(-300))}`);
    await termCmd('sleep 3 & jobs; kill %1; wait; echo "jobs=$(jobs | wc -l)"');
    const t = await sortieTerm();
    assert.match(t, /\[\d\][+-]? +(Running|En cours d’exécution) +sleep 3 &/);
    assert.match(t, /jobs=0/);
    await termCmd('printf "2\\n" | { select x in a b; do echo "choisi=$x"; break; done; } 2>&1');
    assert.match(await sortieTerm(), /1\) a\n2\) b\n#\? choisi=b/);
    await termCmd('cat <(echo depuis-proc) | tr a-z A-Z; declare -n rr=zz; zz=cible; echo "nameref=$rr"; printf -v \'tt[1]\' %s elem; echo "${tt[1]}"');
    assert.match(await sortieTerm(), /DEPUIS-PROC\nnameref=cible\nelem/, '<( ), declare -n et printf -v \'t[1]\' dans le vrai terminal');
    await termCmd('printf "a 1\\nb 2\\n" | awk \'{ s += $2; n[$1] = $2 } END { printf "somme=%d n=%d\\n", s, length(n) }\'');
    assert.match(await sortieTerm(), /somme=3 n=2/, 'awk dans le vrai terminal');
    await termCmd('shopt -s extglob');
    await termCmd('case abc in @(abc|x)) echo ext-ok;; esac; [[ ab == +(a|b) ]] && echo plus-ok; shopt -q extglob && echo q-ok');
    assert.match(await sortieTerm(), /ext-ok[\s\S]*plus-ok[\s\S]*q-ok/, 'shopt -s extglob dans le vrai terminal : la ligne suivante accepte @( )');
    await termCmd('false | true | false; echo "pipe=${PIPESTATUS[@]}"; f() { echo "fn=$FUNCNAME"; }; f; trap "echo piege-ok" USR1; kill -USR1 $$; trap "echo err-ok" ERR; false; trap - ERR');
    assert.match(await sortieTerm(), /pipe=1 0 1[\s\S]*fn=f[\s\S]*piege-ok[\s\S]*err-ok/, 'PIPESTATUS, FUNCNAME et trap dans le vrai terminal');
    await termCmd('x="it\'s"; echo "q=${x@Q} u=${x@U}"; foo=1; fox=2; echo "n=${!fo*}"; y=abc; echo "r=${y/b/[&]}"; case a in a) echo uno;& b) echo deux;; esac; printf "%q|%(%Y)T\\n" "a b" 0');
    assert.match(await sortieTerm(), /q='it'\\''s' u=IT'S\nn=foo fox\nr=a\[b\]c\nuno\ndeux\na\\ b\|1970\n/, '${x@Q}, ${!pre*}, ${v/p/&}, ;&, printf %q et %(…)T dans le vrai terminal');
    await termCmd('echo "cols=$COLUMNS"; type if');
    const info = await sortieTerm();
    assert.match(info, /cols=([2-9]\d|\d{3})\n/, 'COLUMNS suit la largeur du terminal');
    assert.match(info, /if (is a shell keyword|est un mot-clé du shell)/);
    await termCmd('printf "<%s>" ${v:-\'a  b\' c}; echo');
    assert.match(await sortieTerm(), /<a {2}b><c>/);
  });

  await essai('terminal : $\'…\', find -exec et getopts', async () => {
    await termCmd("printf '<%s>' $'a\\tb' $'c\\x41'; echo");
    assert.match(await sortieTerm(), /\n<a\tb><cA>\n/);
    await termCmd("mkdir -p fx/s; echo 1 > fx/a.txt; echo 2 > fx/s/b.txt; find fx -name '*.txt' -exec cat {} \\;");
    assert.match(await sortieTerm(), /\n1\n2\n/);
    await termCmd('find fx -type f -exec echo {} + | tr " " "\\n" | sort');
    assert.match(await sortieTerm(), /\nfx\/a\.txt\nfx\/s\/b\.txt\n/);
    await termCmd('set -- -a -b val rest; while getopts "ab:" o; do echo "$o=$OPTARG"; done');
    assert.match(await sortieTerm(), /\na=\nb=val\n/);
  });

  await essai('terminal : node fichier.js (Worker dans un cadre isolé : écrit le projet, réseau et IDE inaccessibles, boucle infinie arrêtée par Ctrl + C)', async () => {
    const CHAMP = `${SESSION} .terminal-champ`;
    const script = [
      "console.log('bonjour', { a: [1, 2] });",
      "require('fs').writeFileSync('res.txt', 'écrit par node\\n');",
      '(async () => {',
      "  try { await fetch('data:text/plain,ouvert'); console.log('FETCH OUVERT'); } catch (e) { console.log('fetch bloqué'); }",
      "  try { const x = new XMLHttpRequest(); x.open('GET', 'data:text/plain,ouvert', false); x.send(); console.log('XHR OUVERT'); } catch (e) { console.log('xhr bloqué'); }",
      "  await new Promise((fin) => { let regle = false; let ouvert = false; self.addEventListener('securitypolicyviolation', (e) => { regle = e.violatedDirective; }); const rendre = () => { console.log(ouvert ? 'WS OUVERT' : regle === 'connect-src' ? 'ws bloqué' : 'WS NON BLOQUÉ PAR LA RÈGLE ' + regle); fin(); }; try { const w = new WebSocket('ws://127.0.0.1:9'); w.onopen = () => { ouvert = true; rendre(); }; w.onerror = rendre; w.onclose = rendre; setTimeout(rendre, 3000); } catch (e) { regle = 'connect-src'; rendre(); } });",
      "  try { const bases = await indexedDB.databases(); console.log('IDB OUVERT', bases.length); } catch (e) { console.log('idb bloqué'); }",
      "  console.log(typeof window, typeof document, typeof localStorage, typeof parent);",
      '})();',
    ].join('\n');
    await evaluer(`window.baydeckWeb.disque.ecrire('/term-test/nodetest/a.js', ${JSON.stringify(script)})`);
    await termCmd('cd ~/nodetest');
    await termCmd('node a.js');
    for (let i = 0; i < 40 && !/undefined undefined undefined/.test(await sortieTerm()); i++) await pause(250);
    const sortie = await sortieTerm();
    assert.match(sortie, /cadre isolé/, 'l’avertissement est affiché la première fois');
    assert.match(sortie, /bonjour \{ a: \[ 1, 2 \] \}\n/, 'console.log sort comme dans Node');
    for (const attendu of ['fetch bloqué', 'xhr bloqué', 'ws bloqué', 'idb bloqué']) assert.ok(sortie.includes(attendu), `${attendu} (réseau et données de l’IDE inaccessibles)\n${sortie.slice(-600)}`);
    assert.ok(!/OUVERT/.test(sortie), 'rien ne doit être ouvert');
    assert.match(sortie, /undefined undefined undefined undefined\n/, 'ni window, ni document, ni localStorage, ni parent');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/term-test/nodetest/res.txt")'), 'écrit par node\n', 'le fichier écrit par le script est sur le disque du projet');
    assert.equal(await evaluer('document.querySelectorAll("iframe[sandbox=\\"allow-scripts\\"]").length'), 0, 'le cadre est retiré une fois le script fini');
    await termCmd('node a.js | head -1');
    for (let i = 0; i < 20 && !/\nbonjour \{ a: \[ 1, 2 \] \}\n/.test((await sortieTerm()).split('node a.js | head -1')[1] ?? ''); i++) await pause(250);
    assert.ok(!(await sortieTerm()).split('node a.js | head -1')[1].includes('cadre isolé'), 'l’avertissement ne revient pas');
    // -p, -e, -v
    await termCmd('node -p "6 * 7"');
    for (let i = 0; i < 20 && !/\n42\n/.test(await sortieTerm()); i++) await pause(250);
    assert.match(await sortieTerm(), /\n42\n/);
    // Boucle infinie : la page reste vivante, Ctrl + C arrête le script
    await termCmd('node -e "while (true) {}"');
    await pause(600);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), true, 'le script tourne : le champ est bloqué');
    assert.equal(await evaluer('1 + 1'), 2, 'la page répond pendant que le script boucle (le script est dans un Worker)');
    await touche('c', 'KeyC', 67, 2);
    await pause(700);
    assert.equal(await evaluer(`document.querySelector('${CHAMP}').readOnly`), false, 'Ctrl + C a arrêté le script');
    assert.match(await sortieTerm(), /\^C\n/);
    assert.equal(await evaluer('document.querySelectorAll("iframe[sandbox=\\"allow-scripts\\"]").length'), 0, 'le cadre est retiré');
    await termCmd('echo encore là');
    assert.match(await sortieTerm(), /\nencore là\n/);
    await capture('terminal-node');
  });

  await essai('terminal : recherche dans la sortie (Ctrl + Maj + F), précédent / suivant, aucun résultat, Échap', async () => {
    const BARRE = `${SESSION} .terminal-recherche`;
    await termCmd('echo alpha beta alpha');
    await termCmd('echo gamma ALPHA');
    await cliquer(`${SESSION} .terminal-champ`);
    await touche('f', 'KeyF', 70, 10); // Ctrl + Maj + F
    await pause(150);
    assert.equal(await evaluer(`!document.querySelector('${BARRE}').hidden`), true, 'la barre s’ouvre');
    assert.equal(await evaluer(`document.activeElement === document.querySelector('${BARRE} input')`), true, 'le champ de recherche a le focus');
    await taper('alpha');
    await pause(200);
    const total = await evaluer(`(document.querySelector('${SESSION} .terminal-sortie').textContent.toLowerCase().match(/alpha/g) ?? []).length`);
    assert.ok(total >= 6, `au moins six occurrences (${total})`);
    assert.equal(await texteDe(`${BARRE} .terminal-recherche-compte`), `${total} / ${total}`, 'on part de la dernière occurrence');
    assert.equal(await evaluer(`CSS.highlights?.get('terminal-trouve')?.size ?? ${total}`), total, 'toutes les occurrences sont surlignées');
    await touche('Enter', 'Enter', 13);
    await pause(100);
    assert.equal(await texteDe(`${BARRE} .terminal-recherche-compte`), `${total - 1} / ${total}`, 'Entrée : l’occurrence précédente (vers le haut)');
    await touche('Enter', 'Enter', 13, 8);
    await pause(100);
    assert.equal(await texteDe(`${BARRE} .terminal-recherche-compte`), `${total} / ${total}`, 'Maj + Entrée : la suivante');
    await evaluer(`(() => { const c = document.querySelector('${BARRE} input'); c.value = 'zzzzqq'; c.dispatchEvent(new Event('input')); })()`);
    assert.equal(await texteDe(`${BARRE} .terminal-recherche-compte`), 'Aucun résultat');
    await touche('Escape', 'Escape', 27);
    await pause(100);
    assert.equal(await evaluer(`document.querySelector('${BARRE}').hidden`), true, 'Échap ferme la barre');
    assert.equal(await evaluer(`document.activeElement === document.querySelector('${SESSION} .terminal-champ')`), true, 'le focus revient à la ligne de commande');
    assert.equal(await evaluer("CSS.highlights?.get('terminal-trouve')?.size ?? 0"), 0, 'plus de surlignage');
    await cliquer(`.terminal-loupe`); // le bouton de la barre ouvre aussi la recherche
    assert.equal(await evaluer(`!document.querySelector('${BARRE}').hidden`), true);
    await touche('Escape', 'Escape', 27);
  });

  await essai('terminal : zoom du texte (Ctrl + « + » / « - » / « 0 », Ctrl + molette), borné', async () => {
    const taille = () => evaluer(`getComputedStyle(document.querySelector('${SESSION} .terminal-sortie')).fontSize`);
    await cliquer(`${SESSION} .terminal-champ`);
    assert.equal(await taille(), '13px');
    await touche('=', 'Equal', 187, 2);
    assert.equal(await taille(), '14px');
    await touche('=', 'Equal', 187, 2);
    await touche('-', 'Minus', 189, 2);
    assert.equal(await taille(), '14px');
    await touche('0', 'Digit0', 48, 2);
    assert.equal(await taille(), '13px', 'Ctrl + 0 : taille d’origine');
    await evaluer(`document.querySelector('.terminal-corps').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }))`);
    assert.equal(await taille(), '14px', 'Ctrl + molette');
    for (let i = 0; i < 30; i++) await evaluer(`document.querySelector('.terminal-corps').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }))`);
    assert.equal(await taille(), '28px', 'borné à 28');
    for (let i = 0; i < 40; i++) await evaluer(`document.querySelector('.terminal-corps').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true }))`);
    assert.equal(await taille(), '8px', 'borné à 8');
    await touche('0', 'Digit0', 48, 2);
    assert.equal(await taille(), '13px');
  });

  await essai('terminal : une expression régulière qui pourrait bloquer la page est refusée (audit du 10 décembre 2026)', async () => {
    await termCmd('printf "%0100d!\\n" 0 | tr 0 a > piege.txt');
    await termCmd('grep -E "(a+)+$" piege.txt');
    assert.match(await sortieTerm(), /grep : motif refusé \(il pourrait bloquer la page/);
    assert.equal(await evaluer('1 + 1'), 2, 'la page répond');
    await termCmd('grep -c "a*" piege.txt');
    assert.match(await sortieTerm(), /\n1\n/, 'un motif sain fonctionne toujours');
  });

  await essai('terminal : nettoyage (supprime les projets de test)', async () => {
    await evaluer('window.baydeckWeb.editeurs.get("term-test")?.enregistrerTout()');
    await evaluer('window.baydeckWeb.disque.supprimer("/term-test")');
    await evaluer('window.baydeckWeb.disque.supprimer("/autre-projet")');
    await pause(100);
  });

  // ------------------------------------------------------------------------------- Git : bibliothèque dans le navigateur
  await essai('git : la bibliothèque (isomorphic-git) se charge à la demande et fonctionne sur le disque virtuel (init, add, commit, log, statut)', async () => {
    // Si un test précédent a déjà chargé la bibliothèque, ce contrôle de chargement à la demande n'a plus de sens.
    if (await evaluer('typeof Buffer') === 'undefined') assert.equal(await evaluer('typeof Buffer'), 'undefined', 'avant : la page n’a pas de Buffer global (la bibliothèque n’est pas chargée)');
    const r = await evaluer(`(async () => {
      const { git, fs } = await window.baydeckWeb.gitBas();
      const d = window.baydeckWeb.disque;
      await d.creerDossier('/git-lib-test');
      await d.ecrire('/git-lib-test/a.txt', 'bonjour\\n');
      const dir = '/git-lib-test';
      await d.groupe(async () => {
        await git.init({ fs, dir, defaultBranch: 'main' });
        await git.add({ fs, dir, filepath: 'a.txt' });
        await git.commit({ fs, dir, message: 'premier', author: { name: 'Ada', email: 'ada@example.org' } });
      });
      const journal = await git.log({ fs, dir });
      const statut = await git.statusMatrix({ fs, dir });
      await d.ecrire('/git-lib-test/a.txt', 'changé\\n');
      const apres = await git.statusMatrix({ fs, dir });
      return { messages: journal.map((c) => c.commit.message.trim()), auteur: journal[0].commit.author.name, statut, apres, branche: await git.currentBranch({ fs, dir }), buffer: typeof Buffer };
    })()`);
    assert.deepEqual(r.messages, ['premier']);
    assert.equal(r.auteur, 'Ada');
    assert.deepEqual(r.statut, [['a.txt', 1, 1, 1]], 'fichier suivi et inchangé');
    assert.deepEqual(r.apres, [['a.txt', 1, 2, 1]], 'fichier modifié, pas encore ajouté');
    assert.equal(r.branche, 'main');
    assert.equal(r.buffer, 'function', 'le polyfill de Buffer est chargé avec la bibliothèque');
    assert.equal(await evaluer('window.baydeckWeb.disque.type("/git-lib-test/.git/HEAD")'), 'fichier', 'un vrai dépôt : dossier .git avec HEAD');
  });

  await essai('git : nettoyage du dépôt d’essai', async () => {
    await evaluer('window.baydeckWeb.disque.supprimer("/git-lib-test")');
  });

  // ------------------------------------------------------------------------------- git : réseau (relais local, vrai `git http-backend`)
  let relaisGit = null;
  let depotNu = null;
  const hasGit = (() => { try { execFileSync('git', ['--version']); return true; } catch { return false; } })();
  const envGit = { ...process.env, HOME: dossierTmp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
  const gitReel = (cwd, ...args) => execFileSync('git', args, { cwd, env: envGit, encoding: 'utf8' });

  await essai('git réseau : un relais local est démarré avec un dépôt « distant » (vrai git)', async () => {
    if (!hasGit) return;
    const depots = path.join(dossierTmp, 'depots-git');
    fs.mkdirSync(depots, { recursive: true });
    depotNu = path.join(depots, 'depot.git');
    gitReel(dossierTmp, 'init', '--bare', '-b', 'main', '-q', depotNu);
    gitReel(dossierTmp, 'config', '-f', path.join(depotNu, 'config'), 'http.receivepack', 'true');
    const travail = path.join(dossierTmp, 'travail-git');
    gitReel(dossierTmp, 'clone', '-q', depotNu, travail);
    gitReel(travail, 'config', 'user.name', 'Réel'); gitReel(travail, 'config', 'user.email', 'r@example.org');
    fs.writeFileSync(path.join(travail, 'lisez.md'), '# Projet distant\n');
    gitReel(travail, 'add', '.'); gitReel(travail, 'commit', '-q', '-m', 'premier'); gitReel(travail, 'push', '-q', 'origin', 'main');
    relaisGit = await demarrerServeurGit({ dossierDepots: depots, env: envGit });
  });

  await essai('git réseau : « git clone » dans le terminal, avec le relais défini, copie le dépôt dans le projet', async () => {
    if (!relaisGit) return;
    await evaluer('window.baydeckWeb.disque.ecrire("/git-net-test/a.txt", "x\\n")');
    await evaluer('location.hash = "#projet/git-net-test"');
    await pause(500);
    await termCmd(`git config --global baydeck.relay http://127.0.0.1:${relaisGit.port}/relais`);
    await termCmd(`git clone http://127.0.0.1:${relaisGit.port}/depot.git`);
    for (let i = 0; i < 400 && !/Clonage terminé|Cloning done|terminé|done/i.test(await sortieTerm()); i++) await pause(200);
    await pause(500);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-net-test/depot/lisez.md")'), '# Projet distant\n');
    assert.equal(await evaluer('window.baydeckWeb.disque.type("/git-net-test/depot/.git/HEAD")'), 'fichier');
    await termCmd('cd depot');
  });

  await essai('git réseau : dans le terminal, log et status du clone, puis commit et push reçus par le vrai dépôt', async () => {
    if (!relaisGit) return;
    await termCmd('git log --oneline');
    assert.match(await sortieTerm(), /premier/);
    await termCmd('git status');
    assert.match(await sortieTerm(), /main/);
    await termCmd('git config --global user.name Testeur');
    await termCmd('git config --global user.email testeur@example.org');
    await termCmd('echo "depuis le navigateur" > neuf.txt');
    await termCmd('git add .');
    await termCmd('git commit -m "depuis le navigateur"');
    await termCmd('git push');
    await pause(1500);
    const journal = gitReel(depotNu, 'log', '--format=%an|%s', 'main').trim().split('\n');
    assert.deepEqual(journal, ['Testeur|depuis le navigateur', 'Réel|premier']);
    assert.equal(gitReel(depotNu, 'fsck', '--strict').includes('error'), false);
    assert.ok(relaisGit.requetes.some((r) => r.methode === 'POST' && /git-receive-pack/.test(r.chemin)), 'le push est passé par le relais');
  });

  await essai('git réseau : nettoyage (relais arrêté, projet cloné supprimé, relais oublié)', async () => {
    if (relaisGit) await relaisGit.arreter();
    await evaluer('location.hash = "#projet/git-net-test"');
    await pause(500);
    await termCmd('git config --global baydeck.relay ""');
    await evaluer('window.baydeckWeb.disque.supprimer("/git-net-test")');
  });

  // ------------------------------------------------------------------------------- fenêtre Git (comme le natif, sans distant)
  const GIT = 'section[data-fenetre="git"]';
  const texteGit = (sel) => evaluer(`document.querySelector('${GIT} ${sel}')?.textContent ?? null`);
  const attendreGit = async (condition) => {
    for (let i = 0; i < 60; i++) { if (await evaluer(condition)) return; await pause(150); }
  };
  const compterGit = (sel) => evaluer(`document.querySelectorAll('${GIT} ${sel}').length`);
  const ongletGit = async (id) => { await cliquer(`${GIT} .git-onglet[data-onglet="${id}"]`); await pause(250); };

  await essai('fenêtre Git : un bouton de la barre l’ouvre ; sans dépôt, la carte propose de le créer (avec un .gitignore de départ)', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/git-panneau-test/a.txt", "un\\n")');
    await evaluer('location.hash = "#projet/git-panneau-test"');
    await pause(500);
    await cliquer('[data-bouton="git"]');
    await pause(700);
    assert.equal(await evaluer('window.baydeckWeb.fenetres.visible("git")'), true);
    assert.match(await texteGit('.git-titre-grand'), /pas encore un dépôt/);
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-init input[type=checkbox]').checked`), true);
    await capture('git-sans-depot');
    await cliquer(`${GIT} .git-initialiser`);
    await attendreGit(`!!document.querySelector('${GIT} .git-entete')`);
    assert.match(await texteGit('.git-bandeau'), /Dépôt Git créé.*\.gitignore a été ajouté/);
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-branches').value`), 'main');
    assert.deepEqual(await evaluer(`[...document.querySelectorAll('${GIT} .git-fichier .git-chemin')].map((x) => x.textContent)`), ['.gitignore', 'a.txt']);
    assert.equal(await texteGit('.git-fichier .git-lettre'), 'U');
    assert.match(await texteGit('.git-onglet[data-onglet="changements"]'), /Changements \(2\)/);
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-valider').disabled`), true, 'pas de message : pas de commit');
  });

  await essai('fenêtre Git : sans identité Git demande qui tu es ; puis un commit des fichiers cochés, et l’historique', async () => {
    await evaluer('window.baydeckWeb.reglages.git.auteur = { name: "", email: "" }'); // le test réseau a pu en régler un
    await ongletGit('depot');
    await ongletGit('changements');
    assert.equal(await compterGit('.git-identite'), 1, 'le formulaire d’identité est proposé');
    await cliquer(`${GIT} .git-nom`); await taper('Ada Lovelace');
    await cliquer(`${GIT} .git-email`); await taper('ada@example.org');
    await cliquer(`${GIT} .git-enregistrer-identite`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-identite').length === 0`);
    assert.match(await texteGit('.git-bandeau'), /Identité enregistrée/);
    // décocher .gitignore : seul a.txt entre dans le commit
    await cliquer(`${GIT} .git-fichier input[type=checkbox]`);
    await cliquer(`${GIT} .git-message-saisie`);
    await taper('premier commit');
    assert.match(await texteGit('.git-valider'), /Commiter \(1 fichier\)/);
    await cliquer(`${GIT} .git-valider`);
    await attendreGit(`!!document.querySelector('${GIT} .git-bandeau')?.textContent.includes('Commit')`);
    assert.match(await texteGit('.git-bandeau'), /Commit [0-9a-f]{7} créé/);
    assert.deepEqual(await evaluer(`[...document.querySelectorAll('${GIT} .git-fichier .git-chemin')].map((x) => x.textContent)`), ['.gitignore'], 'le fichier décoché reste en attente');
    await ongletGit('historique');
    assert.equal(await compterGit('.git-commit-ligne'), 1);
    assert.equal(await texteGit('.git-commit-titre'), 'premier commit');
    assert.match(await texteGit('.git-commit-info'), /Ada Lovelace/);
    assert.match(await texteGit('.git-actuel'), /état actuel/);
    await capture('git-historique');
  });

  await essai('fenêtre Git : les différences ligne par ligne ; rétablir un fichier (avec confirmation) ; nouvelle branche', async () => {
    await ongletGit('changements');
    await evaluer('window.baydeckWeb.disque.ecrire("/git-panneau-test/a.txt", "un\\ndeux\\n")');
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier').length === 2`);
    await cliquer(`${GIT} .git-fichier.git-modifie .git-chemin`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-ligne.ajout').length === 1`);
    assert.equal(await texteGit('.git-ligne.ajout'), '+deux\n');
    assert.match(await texteGit('.git-compte'), /1 ligne\(s\) ajoutée\(s\), 0 supprimée\(s\)/);
    await capture('git-differences');
    await cliquer(`${GIT} .git-retablir`);
    assert.match(await texteGit('.git-confirmation'), /seront perdues/);
    await cliquer(`${GIT} .git-confirmation .bouton.secondaire`);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-panneau-test/a.txt")'), 'un\ndeux\n', 'annuler ne change rien');
    await cliquer(`${GIT} .git-retablir`);
    await cliquer(`${GIT} .git-confirmation .bouton.principal`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier.git-modifie').length === 0`);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-panneau-test/a.txt")'), 'un\n');
    await cliquer(`${GIT} .git-nom-branche`); await taper('essai');
    await cliquer(`${GIT} .git-creer-branche`);
    await attendreGit(`document.querySelector('${GIT} .git-branches')?.value === 'essai'`);
    assert.match(await texteGit('.git-bandeau'), /Branche essai créée/);
    assert.equal(await evaluer(`[...document.querySelectorAll('${GIT} .git-branches option')].map((o) => o.textContent).join()`), 'essai,main');
  });

  await essai('fenêtre Git : revenir à un ancien état et annuler un commit (confirmation, nouveaux commits, rien d’effacé)', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/git-panneau-test/b.txt", "b\\n")');
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier').length === 2`);
    await cliquer(`${GIT} .git-message-saisie`); await taper('ajout de b');
    await cliquer(`${GIT} .git-valider`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier').length === 1`);
    await ongletGit('historique');
    assert.equal(await compterGit('.git-commit-ligne'), 2);
    // annuler « ajout de b » (le plus récent) : b.txt disparaît
    await cliquer(`${GIT} .git-commit-ligne:nth-child(1) .git-commit-bouton`);
    assert.equal(await compterGit('.git-revenir'), 0, 'l’état actuel n’a pas « revenir »');
    await cliquer(`${GIT} .git-annuler-commit`);
    assert.match(await texteGit('.git-commit-actions .git-aide'), /seront défaits/);
    await cliquer(`${GIT} .git-confirmer`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-commit-ligne').length === 3`);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-panneau-test/b.txt")'), false);
    assert.match(await texteGit('.git-commit-ligne:nth-child(1) .git-commit-titre'), /^Revert "ajout de b"/);
    // revenir à « premier commit » (le plus ancien, 3e ligne) : rien à refaire, donc le message l’explique
    await cliquer(`${GIT} .git-commit-ligne:nth-child(3) .git-commit-bouton`);
    await cliquer(`${GIT} .git-revenir`);
    await cliquer(`${GIT} .git-confirmer`);
    await pause(700);
    assert.match(await texteGit('.git-bandeau'), /rien à valider|nothing/i);
    await capture('git-historique-actions');
  });

  await essai('fenêtre Git : destination d’exercice (faux dépôt distant) : créer, envoyer, puis cloner depuis l’accueil', async () => {
    await evaluer(`(() => { const s = document.querySelector('${GIT} .git-branches'); s.value = 'main'; s.dispatchEvent(new Event('change')); })()`);
    await attendreGit(`document.querySelector('${GIT} .git-branches')?.value === 'main'`);
    assert.match(await texteGit('.git-distant'), /pas de destination distante/);
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-envoyer').disabled`), true);
    await ongletGit('depot');
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-nom-exercice').value`), 'git-panneau-test');
    await evaluer(`(() => { const i = document.querySelector('${GIT} .git-nom-exercice'); i.value = 'demo-web'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await cliquer(`${GIT} .git-creer-exercice`);
    await attendreGit(`!!document.querySelector('${GIT} .git-bandeau')?.textContent.includes('exercice://demo-web')`);
    assert.match(await texteGit('.git-distant'), /origin : \d+ à envoyer, 0 à récupérer/);
    await capture('git-distant');
    await cliquer(`${GIT} .git-envoyer`);
    await attendreGit(`document.querySelector('${GIT} .git-distant')?.textContent.includes('0 à envoyer')`);
    assert.match(await texteGit('.git-bandeau'), /Commits envoyés/);
    await cliquer(`${GIT} .git-envoyer`);
    await attendreGit(`document.querySelector('${GIT} .git-bandeau')?.textContent.includes('déjà à jour')`);
    // le faux dépôt n'est pas un projet ; on le clone depuis l'accueil
    await evaluer('location.hash = ""');
    await pause(500);
    assert.equal(await evaluer('document.querySelectorAll(".projet[data-projet^=\\".\\"]").length'), 0);
    await cliquer('[data-action=cloner]');
    await pause(300);
    assert.match(await evaluer('document.querySelector("dialog.petite").textContent'), /exercice:\/\/demo-web/);
    await taper('exercice://demo-web');
    await entree();
    for (let i = 0; i < 100 && (await evaluer('location.hash')) !== '#projet/demo-web'; i++) await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/demo-web');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/demo-web/a.txt")'), 'un\n');
    await attendreGit(`document.querySelector('${GIT} .git-distant')?.textContent.includes('origin : 0 à envoyer, 0 à récupérer')`);
    assert.match(await texteGit('.git-distant'), /origin : 0 à envoyer, 0 à récupérer/);
    assert.match(await texteGit('.git-onglet[data-onglet="historique"]'), /Historique/);
    await ongletGit('historique');
    assert.equal(await texteGit('.git-commit-titre'), 'premier commit', 'le clone a l’historique de la branche envoyée (main)');
    await evaluer('location.hash = "#projet/git-panneau-test"');
    await pause(500);
  });

  await essai('fenêtre Git : fusionner une autre branche dans la branche actuelle (avance rapide, puis « déjà à jour »)', async () => {
    await ongletGit('changements');
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-branches').value`), 'main');
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-branche-fusion').value`), 'essai');
    await cliquer(`${GIT} .git-fusionner`);
    await attendreGit(`!!document.querySelector('${GIT} .git-bandeau')?.textContent.includes('Fusion de essai terminée')`);
    assert.match(await texteGit('.git-bandeau'), /simplement avancé/);
    await ongletGit('historique');
    assert.equal(await compterGit('.git-commit-ligne'), 3, 'main a rattrapé les commits de essai');
    await ongletGit('changements');
    await cliquer(`${GIT} .git-fusionner`);
    await attendreGit(`!!document.querySelector('${GIT} .git-bandeau')?.textContent.includes('Rien à fusionner')`);
    await capture('git-fusionner');
  });

  await essai('fenêtre Git : onglet Dépôt (identité) et suppression du dépôt avec confirmation ; les fichiers restent', async () => {
    await ongletGit('depot');
    assert.match(await texteGit('.git-valeurs'), /Ada Lovelace/);
    // Le bouton est tout en bas d'une page qui défile : demander la confirmation ne doit pas ramener en haut.
    await evaluer(`(() => { const z = document.querySelector('${GIT} .git-onglet-contenu'); z.scrollTop = z.scrollHeight; })()`);
    const avant = await evaluer(`document.querySelector('${GIT} .git-onglet-contenu').scrollTop`);
    assert.ok(avant > 0, 'la page de l’onglet Dépôt défile');
    await cliquer(`${GIT} .git-supprimer-depot`);
    assert.match(await texteGit('.git-suppression .erreur'), /irréversible/);
    const apres = await evaluer(`document.querySelector('${GIT} .git-onglet-contenu').scrollTop`);
    assert.ok(apres > 0, `le défilement est gardé (avant ${avant}, après ${apres})`);
    assert.equal(await evaluer(`(() => { const b = document.querySelector('${GIT} .git-confirmer-suppression').getBoundingClientRect(); const z = document.querySelector('${GIT} .git-onglet-contenu').getBoundingClientRect(); return b.top >= z.top && b.bottom <= z.bottom + 1; })()`), true, 'la confirmation est visible sans défiler');
    await cliquer(`${GIT} .git-suppression .bouton.secondaire`);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-panneau-test/.git")'), true, 'annuler ne supprime rien');
    await cliquer(`${GIT} .git-supprimer-depot`);
    await cliquer(`${GIT} .git-confirmer-suppression`);
    await attendreGit(`!!document.querySelector('${GIT} .git-init')`);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-panneau-test/.git")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-panneau-test/a.txt")'), 'un\n');
  });

  // Un dépôt préparé avec la bibliothèque (sans passer par l'écran) pour tester qui a écrit quoi, les mises de côté et les conflits.
  const preparerDepot = (script) => evaluer(`(async () => {
    const { git, fs } = await window.baydeckWeb.gitBas();
    const d = window.baydeckWeb.disque;
    const dir = '/git-suite-test';
    const ada = { name: 'Ada', email: 'ada@example.org' }; const bob = { name: 'Bob', email: 'bob@example.org' };
    const commiter = async (msg, auteur, fichiers) => { for (const [c, t] of Object.entries(fichiers)) await d.ecrire(dir + '/' + c, t); await git.add({ fs, dir, filepath: '.' }); return git.commit({ fs, dir, message: msg, author: auteur }); };
    ${script}
  })()`);

  await essai('fenêtre Git : « qui a écrit chaque ligne » (par commit) et lignes pas encore commitées', async () => {
    await preparerDepot(`
      await d.creerDossier(dir);
      await git.init({ fs, dir, defaultBranch: 'main' });
      await commiter('premier', ada, { 'a.txt': 'un\\ndeux\\n' });
      await commiter('second', bob, { 'a.txt': 'un\\nDEUX\\ntrois\\n' });
      await d.ecrire(dir + '/a.txt', 'zéro\\nun\\nDEUX\\ntrois\\n');`);
    await evaluer('location.hash = "#projet/git-suite-test"');
    await pause(600);
    await ongletGit('changements');
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier').length === 1`);
    await cliquer(`${GIT} .git-fichier .git-chemin`);
    await attendreGit(`!!document.querySelector('${GIT} .git-blame-bouton')`);
    await cliquer(`${GIT} .git-blame-bouton`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-blame-ligne').length === 4`);
    assert.deepEqual(await evaluer(`[...document.querySelectorAll('${GIT} .git-blame-texte')].map((x) => x.textContent)`), ['zéro', 'un', 'DEUX', 'trois']);
    assert.deepEqual(await evaluer(`[...document.querySelectorAll('${GIT} .git-blame-info')].map((x) => x.textContent.replace(/^[0-9a-f]{7} /, '#'))`), ['(pas encore commité)', '#Ada', '#Bob', '']);
    await capture('git-blame');
    await cliquer(`${GIT} .git-blame-bouton`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-ligne.ajout').length === 3`);
  });

  await essai('fenêtre Git : mettre de côté (nouveaux fichiers compris), dossier propre, puis reprendre', async () => {
    await evaluer('window.baydeckWeb.disque.ecrire("/git-suite-test/neuf.txt", "n\\n")');
    await attendreGit(`document.querySelectorAll('${GIT} .git-fichier').length === 2`);
    await ongletGit('depot');
    await cliquer(`${GIT} .git-nom-stash`); await taper('brouillon');
    await cliquer(`${GIT} .git-mettre-de-cote`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-stash-ligne').length === 1`);
    assert.match(await texteGit('.git-bandeau'), /2 fichier\(s\) mis de côté/);
    assert.match(await texteGit('.git-stash-texte'), /brouillon · 2 fichier\(s\)/);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-suite-test/a.txt")'), 'un\nDEUX\ntrois\n');
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-suite-test/neuf.txt")'), false);
    await cliquer(`${GIT} .git-supprimer-stash`);
    await cliquer(`${GIT} .git-stash-ligne .bouton.secondaire`); // Non
    assert.equal(await compterGit('.git-stash-ligne'), 1, 'répondre non ne supprime rien');
    await cliquer(`${GIT} .git-reprendre`);
    await attendreGit(`document.querySelectorAll('${GIT} .git-stash-ligne').length === 0`);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-suite-test/a.txt")'), 'zéro\nun\nDEUX\ntrois\n');
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-suite-test/neuf.txt")'), true);
  });

  await essai('fenêtre Git : fusion en conflit : marques, choisir une version, commit de fusion à deux parents', async () => {
    await evaluer('window.baydeckWeb.disque.supprimer("/git-suite-test/neuf.txt")');
    // HEAD : « principal » ; l'autre branche (MERGE_HEAD) : « autre » ; le fichier contient les marques de conflit
    await preparerDepot(`
      const { fs: _f } = { fs };
      await d.ecrire(dir + '/a.txt', 'un\\nDEUX\\ntrois\\n');
      const c0 = await git.resolveRef({ fs, dir, ref: 'HEAD' });
      const base = (await git.log({ fs, dir, depth: 2 }))[1].oid;
      await git.checkout({ fs, dir, ref: 'main', force: true });
      const autre = await commiter('autre côté', bob, { 'a.txt': 'un\\nDEUX AUTRE\\ntrois\\n' });
      await git.writeRef({ fs, dir, ref: 'refs/heads/main', value: c0, force: true });
      await git.checkout({ fs, dir, ref: 'main', force: true });
      await d.ecrire(dir + '/.git/MERGE_HEAD', autre + '\\n');
      await d.ecrire(dir + '/.git/MERGE_MSG', "Merge origin/main into main\\n");
      await d.ecrire(dir + '/a.txt', 'un\\n<<<<<<< main\\nDEUX\\n=======\\nDEUX AUTRE\\n>>>>>>> origin/main\\ntrois\\n');`);
    await evaluer('window.baydeckWeb.fenetres.basculer("git"); window.baydeckWeb.fenetres.basculer("git")');
    await ongletGit('depot');
    await ongletGit('changements');
    await attendreGit(`!!document.querySelector('${GIT} .git-fusion')`);
    assert.match(await texteGit('.git-fusion-texte'), /1 fichier\(s\) en conflit/);
    assert.equal(await texteGit('.git-conflit .git-lettre'), 'C');
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-valider').disabled`), true, 'pas de commit tant qu’il reste un conflit');
    await cliquer(`${GIT} .git-conflit .git-chemin`);
    await attendreGit(`!!document.querySelector('${GIT} .git-garder-moi')`);
    assert.match(await texteGit('.git-lignes'), /<<<<<<< main/);
    await capture('git-conflit');
    await cliquer(`${GIT} .git-prendre-autre`);
    await attendreGit(`!document.querySelector('${GIT} .git-conflit')`);
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/git-suite-test/a.txt")'), 'un\nDEUX AUTRE\ntrois\n');
    assert.match(await texteGit('.git-fusion-texte'), /tous les conflits sont résolus/);
    assert.equal(await evaluer(`document.querySelector('${GIT} .git-valider').disabled`), false);
    await cliquer(`${GIT} .git-valider`);
    await attendreGit(`!document.querySelector('${GIT} .git-fusion')`);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/git-suite-test/.git/MERGE_HEAD")'), false);
    const parents = await evaluer(`(async () => { const { git, fs } = await window.baydeckWeb.gitBas(); const [c] = await git.log({ fs, dir: '/git-suite-test', depth: 1 }); return { n: c.commit.parent.length, msg: c.commit.message.trim() }; })()`);
    assert.deepEqual(parents, { n: 2, msg: 'Merge origin/main into main' });
  });

  await essai('fenêtre Git : nettoyage', async () => {
    await evaluer('location.hash = ""');
    await pause(500);
    await evaluer('window.baydeckWeb.fenetres.basculer("git")');
    await evaluer('window.baydeckWeb.disque.supprimer("/git-panneau-test")');
    await evaluer('window.baydeckWeb.disque.supprimer("/demo-web")');
    await evaluer('window.baydeckWeb.disque.supprimer("/git-suite-test")');
    await evaluer('window.baydeckWeb.disque.supprimer("/.depots-exercice")');
  });

  // ------------------------------------------------------------------------------- retour à l'accueil
  await essai('cliquer sur le titre BayDeck ramène à l’accueil : carte du projet avec lettre, éléments et date', async () => {
    await cliquer('#titre');
    await pause(150);
    assert.equal(await evaluer('location.hash'), '');
    assert.equal(await evaluer('!document.getElementById("barre-accueil").hidden && document.getElementById("espace").hidden'), true);
    assert.equal(await texteDe('.projet[data-projet="mon-site"] .projet-lettre'), 'M');
    assert.equal(await texteDe('.projet[data-projet="mon-site"] .projet-nom'), 'mon-site');
    assert.match(await texteDe('.projet[data-projet="mon-site"] .projet-infos'), /\d+ éléments/);
    assert.match(await texteDe('.projet[data-projet="mon-site"] .projet-infos'), /Ouvert aujourd’hui/);
    assert.equal(await texteDe('.accueil-compte'), '1 projet(s)');
    assert.equal(await evaluer('document.querySelector(".exemple")'), null, 'plus d’exemples quand il y a un projet');
    await capture('accueil-projets');
  });

  await essai('accueil : toute la carte du projet est cliquable (infos, marge), sauf le bouton « … » qui ouvre son menu sans ouvrir le projet', async () => {
    // Le rappel « exporte tes projets » : visible tant que le navigateur ne garantit pas la conservation du stockage
    const persiste = await evaluer('navigator.storage.persisted()');
    assert.equal(await evaluer('document.querySelector(".accueil-conseil-sauvegarde").hidden'), persiste === true, `rappel d'export (stockage persistant : ${persiste})`);
    assert.match(await texteDe('.accueil-conseil-sauvegarde'), /Exporter en \.zip/);
    // 1. les informations (ni le nom, ni la vignette)
    await cliquer('.projet[data-projet="mon-site"] .projet-infos');
    await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/mon-site', 'clic sur les infos');
    await cliquer('#titre');
    await pause(200);
    // 2. la marge de la carte (le bord, hors de tout bouton)
    const p = await evaluer('(() => { const r = document.querySelector(\'.projet[data-projet="mon-site"]\').getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height - 4 }; })()');
    assert.equal(await evaluer(`document.elementFromPoint(${p.x}, ${p.y}).classList.contains('projet')`), true, 'le point visé est bien la carte elle-même');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/mon-site', 'clic sur la marge de la carte');
    await cliquer('#titre');
    await pause(200);
    // 3. le bouton « … » ouvre le menu mais n'ouvre pas le projet
    await cliquer('.projet[data-projet="mon-site"] .projet-menu');
    await pause(150);
    assert.equal(await evaluer('location.hash'), '', 'le menu du projet n’ouvre pas le projet');
    assert.equal(await evaluer('!!document.querySelector(".menu")'), true, 'le menu est ouvert');
    await evaluer('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
    await pause(100);
  });

  await essai('recherche de projet : filtre, compte « 0 sur 1 », message, puis retour', async () => {
    await cliquer('.accueil-recherche');
    await taper('zzz');
    assert.equal(await evaluer('document.querySelectorAll(".projet").length'), 0);
    assert.equal(await texteDe('.accueil-compte'), '0 sur 1 projet(s)');
    assert.equal(await evaluer('!document.querySelector(".accueil-rien").hidden'), true);
    await evaluer('document.querySelector(".accueil-recherche").select()');
    await taper('MON');
    assert.equal(await evaluer('document.querySelectorAll(".projet").length'), 1);
    await evaluer('(() => { const c = document.querySelector(".accueil-recherche"); c.value = ""; c.dispatchEvent(new Event("input", { bubbles: true })); })()');
    assert.equal(await texteDe('.accueil-compte'), '1 projet(s)');
  });

  await essai('menu d’un projet : Échap le ferme et rend le focus ; Renommer change le nom et les dates suivent', async () => {
    await cliquer('.projet[data-projet="mon-site"] .projet-menu');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".menu [role=menuitem]")].map((b) => b.textContent)'), ['Renommer', 'Exporter en .zip', 'Supprimer']);
    await capture('accueil-menu-projet');
    await echap();
    assert.equal(await evaluer('document.querySelector(".menu")'), null);
    assert.equal(await evaluer('document.activeElement.classList.contains("projet-menu")'), true);
    await cliquer('.projet[data-projet="mon-site"] .projet-menu');
    await cliquer('.menu [role=menuitem]');
    assert.equal(await evaluer('document.getElementById("petite-champ").value'), 'mon-site');
    await taper('site-v2');
    await entree();
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/site-v2/index.html")'), true);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-site")'), false);
    assert.equal(await evaluer('Object.keys(window.baydeckWeb.reglages.projets).includes("site-v2") && !Object.keys(window.baydeckWeb.reglages.projets).includes("mon-site")'), true);
    assert.equal(await texteDe('.projet[data-projet="site-v2"] .projet-lettre'), 'S');
  });

  await essai('nouveau projet : noms invalides ou déjà pris refusés ; un nom valable ouvre le projet vide', async () => {
    await cliquer('[data-action="nouveau-projet"]');
    await taper('a/b');
    await entree();
    assert.match(await texteDe('#petite-erreur'), /« \//);
    await evaluer('document.getElementById("petite-champ").select()');
    await taper('site-v2');
    await entree();
    assert.match(await texteDe('#petite-erreur'), /existe déjà/);
    await evaluer('document.getElementById("petite-champ").select()');
    await taper('demo');
    await entree();
    await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/demo');
    assert.match(await texteDe('.explorateur-vide'), /Ce projet est vide/);
    assert.equal(await evaluer('document.querySelector(\'[data-action="exporter"]\').disabled'), true, 'rien à exporter dans un projet vide');
    await cliquer('#titre');
  });

  await essai('exporter un projet depuis son menu : .zip valide, nommé d’après le projet', async () => {
    await cliquer('.projet[data-projet="site-v2"] .projet-menu');
    await cliquer('.menu [role=menuitem]:nth-child(2)');
    const nom = await evaluer('window.__telecharge?.nom');
    assert.equal(nom, 'site-v2.zip');
    const entrees = await lireZip(new Uint8Array(await evaluer('window.__telecharge.promesse')));
    assert.ok(entrees.map((e) => e.chemin).includes('/index.html'));
    assert.match(await texteDe('.accueil-message[role=status]'), /Projet exporté dans « site-v2\.zip »/);
  });

  await essai('supprimer un projet : confirmation (Annuler par défaut, rien d’effacé), puis suppression', async () => {
    await cliquer('.projet[data-projet="demo"] .projet-menu');
    await cliquer('.menu [role=menuitem]:nth-child(3)');
    assert.match(await texteDe('dialog.petite p'), /« demo »/);
    assert.match(await evaluer('document.activeElement.textContent'), /Annuler/);
    await echap();
    assert.equal(await evaluer('!!document.querySelector(".projet[data-projet=demo]")'), true);
    await cliquer('.projet[data-projet="demo"] .projet-menu');
    await cliquer('.menu [role=menuitem]:nth-child(3)');
    await cliquer('dialog.petite .bouton.danger');
    assert.equal(await evaluer('!!document.querySelector(".projet[data-projet=demo]")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/demo")'), false);
    assert.equal(await evaluer('Object.keys(window.baydeckWeb.reglages.projets).includes("demo")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/site-v2")'), true, 'les autres projets sont intacts');
  });

  await essai('ouvrir un fichier de l’ordinateur : copié dans le projet « Fichiers », qui s’ouvre', async () => {
    const f = path.join(dossierTmp, 'lisez-moi.txt');
    fs.writeFileSync(f, 'salut é');
    const doc = await cdp('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[aria-label="Ouvrir un fichier"]' });
    await cdp('DOM.setFileInputFiles', { files: [f], nodeId });
    await pause(400);
    assert.equal(await evaluer('location.hash'), '#projet/Fichiers');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/Fichiers/lisez-moi.txt")'), 'salut é');
    await cliquer('#titre');
  });

  await essai('ouvrir un dossier : un vrai dossier devient un projet (sous-dossiers gardés, .git et node_modules ignorés)', async () => {
    // Le sélecteur de dossier de Chromium ne réagit pas toujours aux commandes de test : on fournit les fichiers (avec leur chemin relatif, comme le fait le navigateur) directement au champ.
    await evaluer(`(() => {
      const dt = new DataTransfer();
      for (const [chemin, texte] of [['a.txt', 'A'], ['sous/b.txt', 'B é'], ['node_modules/x.js', 'x'], ['.git/config', 'c'], ['sous/node_modules/y.js', 'y']]) {
        const f = new File([texte], chemin.split('/').at(-1));
        Object.defineProperty(f, 'webkitRelativePath', { value: 'mon-dossier/' + chemin });
        dt.items.add(f);
      }
      const champ = document.querySelector('input[aria-label="Ouvrir un dossier"]');
      champ.files = dt.files;
      champ.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    for (let i = 0; i < 50 && (await evaluer('location.hash')) !== '#projet/mon-dossier'; i++) await pause(200);
    assert.equal(await evaluer('location.hash'), '#projet/mon-dossier');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/mon-dossier/sous/b.txt")'), 'B é');
    assert.equal(await evaluer('window.baydeckWeb.disque.lireTexte("/mon-dossier/a.txt")'), 'A');
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-dossier/node_modules")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-dossier/.git")'), false);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/mon-dossier/sous/node_modules")'), false);
    await cliquer('#titre');
  });

  await essai('une adresse de projet inconnu ramène à l’accueil', async () => {
    await evaluer('location.hash = "#projet/inexistant"');
    await pause(200);
    assert.equal(await evaluer('!document.getElementById("barre-accueil").hidden'), true);
    assert.equal(await evaluer('location.hash'), '');
    await evaluer('location.hash = "#projet/%E0%A4%A"'); // adresse mal formée
    await pause(200);
    assert.equal(await evaluer('!document.getElementById("barre-accueil").hidden'), true);
  });

  // ------------------------------------------------------------------------------- langues
  await essai('langue : le globe propose Français et English (Français coché)', async () => {
    await cliquer('#barre-accueil .bouton-langue');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".menu [role=menuitemradio]")].map((b) => b.textContent + ":" + b.getAttribute("aria-checked"))'), ['Français:true', 'English:false']);
    await capture('langue-menu');
  });

  await essai('langue : choisir English recharge la page en anglais, et le choix est gardé', async () => {
    await cliquer('.menu [role=menuitemradio]:nth-child(2)');
    await pause(500);
    await attendrePret();
    assert.equal(await evaluer('document.documentElement.lang'), 'en');
    assert.equal(await texteDe('.accueil-titre'), 'My projects');
    assert.equal(await evaluer('localStorage.getItem("baydeck-web:langue")'), 'en');
    assert.match(await texteDe('.accueil-compte'), /^\d+ project\(s\)$/);
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".accueil-actions [data-action]")].map((b) => b.textContent)'), ['New project', 'Clone a Git repository', 'Open a folder', 'Open a file', 'Import a .zip']);
    assert.match(await texteDe('.projet[data-projet="site-v2"] .projet-infos'), /\d+ items\s*Opened today/);
    await capture('accueil-english');
    await recharger();
    assert.equal(await evaluer('document.documentElement.lang'), 'en', 'toujours en anglais après un rechargement');
  });

  await essai('langue : l’espace de travail, les réglages et les erreurs sont aussi en anglais', async () => {
    await cliquer('.projet[data-projet="site-v2"] .projet-nom');
    await pause(200);
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".bouton-fenetre")].map((b) => b.textContent)'), ['Explorer', 'Editor', 'Diagnostics', 'Terminal', 'Preview', 'Git']);
    assert.equal(await texteDe('[data-fenetre="apercu"] .fenetre-titre'), 'Preview');
    assert.match(await evaluer('document.getElementById("bouton-aimant").title'), /Window magnet/);
    assert.equal(await evaluer('document.getElementById("titre").title'), 'Back to the home page');
    await cliquer('#barre .bouton-reglages');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".reglages-onglet")].map((b) => b.textContent)'), ['Layout', 'Themes', 'Editor', 'Help']);
    await cliquer('.reglages-onglet[data-section="themes"]');
    assert.deepEqual(await evaluer('[...document.querySelectorAll(".carte-theme strong")].map((b) => b.textContent)'), ['Mint', 'Midnight', 'Light']);
    await capture('themes-english');
    await echap();
    // Les diagnostics sont aussi en anglais.
    await evaluer('window.baydeckWeb.disque.ecrire("/site-v2/anglais.json", "[1,]")');
    await evaluer('window.baydeckWeb.editeurs.get("site-v2").ouvrir("/site-v2/anglais.json")');
    await pause(600);
    assert.equal(await texteDe('.diagnostic .diagnostic-message'), 'Extra comma before the closing sign.');
    assert.match(await texteDe('.diagnostic .diagnostic-position'), /^Line 1, column 4  ·  Syntax$/);
    assert.match(await texteDe('.diagnostic .diagnostic-conseil'), /^Tip: Remove the last comma/);
    assert.match(await texteDe('.diagnostics-entete'), /1 error$/);
    await evaluer('window.baydeckWeb.editeurs.get("site-v2").fermer("/site-v2/anglais.json")');
    // Un nom déjà pris : message en anglais.
    await cliquer('[data-action="nouveau-fichier"]');
    await taper('index.html');
    await entree();
    assert.match(await texteDe('#petite-erreur'), /already exists here/);
    await echap();
    // Une archive fausse : message d'erreur d'archive traduit.
    const doc = await cdp('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.explorateur input[type=file]' });
    await cdp('DOM.setFileInputFiles', { files: [path.join(dossierTmp, 'faux.zip')], nodeId });
    await pause(400);
    assert.match(await texteDe('.explorateur-message[role=status]'), /Import failed: this is not a \.zip file/);
    await cliquer('#titre');
  });

  await essai('langue : revenir au français par le menu', async () => {
    await cliquer('#barre-accueil .bouton-langue');
    await cliquer('.menu [role=menuitemradio]:nth-child(1)');
    await pause(500);
    await attendrePret();
    assert.equal(await evaluer('document.documentElement.lang'), 'fr');
    assert.equal(await texteDe('.accueil-titre'), 'Mes projets');
  });

  await essai('langue : sans choix enregistré, on suit la langue du navigateur (anglais, puis français)', async () => {
    await evaluer('localStorage.removeItem("baydeck-web:langue")');
    await cdp('Emulation.setUserAgentOverride', { userAgent: await evaluer('navigator.userAgent'), acceptLanguage: 'en-US' });
    await recharger();
    assert.equal(await evaluer('document.documentElement.lang'), 'en');
    await cdp('Emulation.setUserAgentOverride', { userAgent: await evaluer('navigator.userAgent'), acceptLanguage: 'fr-FR' });
    await recharger();
    assert.equal(await evaluer('document.documentElement.lang'), 'fr');
  });

  // ------------------------------------------------------------------------------- persistance et robustesse
  await essai('les projets, réglages et dates survivent au rechargement (IndexedDB + localStorage)', async () => {
    await evaluer('location.hash = "#projet/site-v2"');
    await pause(150);
    await evaluer('window.baydeckWeb.fenetres.appliquerEtat({ ...window.baydeckWeb.fenetres.etat(), editeur: { rect: [0.3, 0.2, 0.3, 0.3], visible: true } })');
    await pause(300);
    await recharger();
    assert.equal(await evaluer('location.hash'), '#projet/site-v2', 'on retombe sur le même projet');
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'clair');
    assert.deepEqual((await evaluer('window.baydeckWeb.reglages.fenetres.editeur.rect')), [0.3, 0.2, 0.3, 0.3]);
    assert.equal(await evaluer('window.baydeckWeb.disque.existe("/site-v2/projet-import/img/a.txt")'), true);
    assert.ok((await evaluer('window.baydeckWeb.reglages.projets["site-v2"].ouvert')) > 0);
  });

  await essai('explorateur : les dossiers dépliés d’un projet sont retrouvés après un rechargement (et oubliés s’ils disparaissent)', async () => {
    await evaluer(`(async () => { const d = window.baydeckWeb.disque; await d.ecrire('/exo-memoire/src/js/a.js', 'x'); await d.ecrire('/exo-memoire/docs/b.md', 'y'); await d.ecrire('/exo-memoire/lisez.txt', 'z'); })()`);
    await evaluer('location.hash = "#projet/exo-memoire"');
    await pause(500);
    assert.equal((await noeuds()).includes('/exo-memoire/src/js/a.js'), false, 'tout est replié au départ');
    await cliquer('.explorateur-arbre .noeud[data-chemin="/exo-memoire/src"] .noeud-fleche');
    await cliquer('.explorateur-arbre .noeud[data-chemin="/exo-memoire/src/js"] .noeud-fleche');
    assert.ok((await noeuds()).includes('/exo-memoire/src/js/a.js'));
    await pause(400);
    assert.deepEqual((await reglages()).projets['exo-memoire'].deplies.sort(), ['src', 'src/js']);
    await recharger();
    assert.equal(await evaluer('location.hash'), '#projet/exo-memoire');
    assert.ok((await noeuds()).includes('/exo-memoire/src/js/a.js'), 'src et src/js sont dépliés comme avant');
    assert.equal((await noeuds()).includes('/exo-memoire/docs/b.md'), false, 'docs était replié et le reste');
    // supprimer un dossier déplié l'oublie
    await evaluer('window.baydeckWeb.disque.supprimer("/exo-memoire/src")');
    await pause(500);
    assert.deepEqual((await reglages()).projets['exo-memoire'].deplies ?? [], []);
    await evaluer('location.hash = ""');
    await pause(300);
    await evaluer('window.baydeckWeb.disque.supprimer("/exo-memoire")');
  });

  await essai('sans IndexedDB, la page continue en mémoire et le dit (accueil et explorateur)', async () => {
    const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.defineProperty(window, "indexedDB", { value: { open() { throw new Error("refusé"); } } });' });
    await evaluer('location.hash = ""');
    await recharger();
    assert.equal(await evaluer('window.baydeckWeb.disque.persistant'), false);
    assert.equal(await evaluer('!document.querySelector("#accueil .accueil-avertissement").hidden'), true);
    assert.match(await texteDe('#accueil .accueil-avertissement'), /perdus à la fermeture/);
    await cliquer('.exemple[data-exemple="site"]');
    await pause(200);
    assert.match(await texteDe('.explorateur-message.erreur[role=alert]'), /perdus à la fermeture/);
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await evaluer('location.hash = ""');
    await recharger();
    assert.equal(await evaluer('window.baydeckWeb.disque.persistant'), true);
  });

  await essai('des réglages enregistrés abîmés ne cassent pas la page', async () => {
    await evaluer('localStorage.setItem("baydeck-web:reglages:v1", "{pas du json")');
    await recharger();
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'menthe');
    await evaluer('localStorage.setItem("baydeck-web:reglages:v1", JSON.stringify({ theme: 42, projets: { "__proto__": { ouvert: 5 }, "x": "pas un objet", "ok": { ouvert: 7 } }, fenetres: { editeur: { rect: [9, 9, 9, 9], visible: true } } }))');
    await recharger();
    assert.equal(await evaluer('Object.getPrototypeOf(window.baydeckWeb.reglages.projets) === Object.prototype'), true, 'le prototype n’a pas été modifié');
    assert.equal(await evaluer('window.baydeckWeb.reglages.projets.ok.ouvert'), 7);
    assert.equal(await evaluer('"x" in window.baydeckWeb.reglages.projets'), false);
  });

  await essai('petit écran (390 × 700) : ni l’accueil ni l’espace de travail ne défilent horizontalement', async () => {
    await evaluer('localStorage.clear()');
    await ouvrir(390, 700);
    assert.equal(await evaluer('document.scrollingElement.scrollWidth <= window.innerWidth'), true, 'accueil');
    await capture('petit-ecran-accueil');
    await evaluer('location.hash = "#projet/site-v2"');
    await pause(200);
    assert.equal(await evaluer('document.scrollingElement.scrollWidth <= window.innerWidth'), true, 'espace de travail');
    await capture('petit-ecran');
  });

  if (process.env.EN_TETES) {
    await essai('en-têtes de sécurité : envoyés par le serveur, et la page ne peut pas être intégrée dans un cadre', async () => {
      const r = await evaluer(`(async () => { const rep = await fetch(location.href); return Object.fromEntries([...rep.headers.entries()]); })()`);
      for (const [nom, valeur] of Object.entries(EN_TETES)) assert.equal(r[nom.toLowerCase()], valeur, nom);
      // La page, mise dans un cadre (même par elle-même), est refusée par frame-ancestors
      const integree = await evaluer(`new Promise((ok) => { const f = document.createElement('iframe'); f.src = location.href; f.onload = () => { let doc = null; try { doc = f.contentDocument; } catch {} const vu = doc !== null && doc.querySelector('#accueil') !== null; f.remove(); ok(vu); }; f.onerror = () => { f.remove(); ok(false); }; document.body.append(f); })`);
      assert.equal(integree, false, 'la page ne doit pas se charger dans un cadre');
    });
  }

  await essai('aucune erreur dans la console de la page', async () => {
    // Le blocage voulu de la page mise dans un cadre (essai des en-têtes) est journalisé par le navigateur : ce n'est pas une erreur de la page
    assert.deepEqual(erreursPage.filter((e) => !(process.env.EN_TETES && /violates the following Content Security Policy directive: "frame-ancestors 'none'"/.test(e))), []);
  });
} finally {
  ws.close();
  // On attend l'arrêt de Chromium avant de supprimer son profil (il y écrit jusqu'au bout).
  await new Promise((fini) => { chrome.once('exit', fini); chrome.kill(); setTimeout(fini, 4000); });
  serveur.close();
  for (const dossier of [profil, dossierTmp]) fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
console.log(process.exitCode ? '\nÉCHEC' : `\n${reussis} vérifications réussies`);
