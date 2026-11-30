// Test de comportement dans un vrai Chromium (sans interface), avec de VRAIS événements souris et
// clavier envoyés par le protocole de débogage. Aucune dépendance : serveur http de Node + WebSocket de Node.
// Usage : node tests/navigateur.mjs   (variable CHROMIUM pour choisir le programme)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
  res.writeHead(200, { 'content-type': TYPES[path.extname(chemin)] ?? 'application/octet-stream' });
  fs.createReadStream(chemin).pipe(res);
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
// PAGE=construite : teste le fichier unique `devstation-web.html` ouvert comme par un double-clic (file://).
const url = process.env.PAGE === 'construite'
  ? `file://${path.join(racine, 'devstation-web.html')}`
  : `http://127.0.0.1:${serveur.address().port}/`;

const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-test-'));
const chrome = spawn(process.env.CHROMIUM ?? 'chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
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
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('évaluation : ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
};
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function ouvrir(largeur = 1270, hauteur = 760) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: largeur, height: hauteur, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url });
  // Attend que la page ET le disque virtuel soient prêts.
  for (let i = 0; i < 100 && !(await evaluer('typeof window.devstationWeb !== "undefined"').catch(() => false)); i++) await pause(50);
  await evaluer('window.devstationWeb.pret');
  await evaluer('document.fonts.ready.then(() => true)');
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
  const c = await centre(selecteur);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
  await pause(60);
}
const reglages = () => evaluer('JSON.parse(localStorage.getItem("devstation-web:reglages:v1") ?? "null")');

// Si CAPTURES=dossier : enregistre des captures d'écran des étapes importantes.
async function capture(nom) {
  if (!process.env.CAPTURES) return;
  fs.mkdirSync(process.env.CAPTURES, { recursive: true });
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(process.env.CAPTURES, `${nom}.png`), Buffer.from(r.data, 'base64'));
}

const touche = async (key, code, vk, modifiers = 0, text) => {
  await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers });
  await pause(80);
};
const entree = () => touche('Enter', 'Enter', 13, 0, '\r');
const echap = () => touche('Escape', 'Escape', 27);
const taper = async (texte) => { await cdp('Input.insertText', { text: texte }); await pause(40); };
const noeuds = () => evaluer('[...document.querySelectorAll(".explorateur-arbre .noeud")].map((n) => n.dataset.chemin)');
const texteDe = (sel) => evaluer(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
const dossierTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devstation-web-fichiers-'));

let reussis = 0;
async function essai(nom, f) {
  try { await f(); reussis++; console.log(`  ok   ${nom}`); }
  catch (e) { console.log(`  ÉCHEC ${nom}\n        ${e.message}`); process.exitCode = 1; }
}

try {
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  await ouvrir();
  await evaluer('localStorage.clear()');
  await ouvrir();

  await essai('les cinq fenêtres sont visibles, thème Menthe', async () => {
    for (const n of ['explorateur', 'editeur', 'diagnostics', 'terminal', 'apercu']) {
      assert.equal(await evaluer(`!document.querySelector('[data-fenetre="${n}"]').hidden`), true, n);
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
    await cliquer('#bouton-aimant'); // éteint
    assert.equal(await evaluer('document.getElementById("bouton-aimant").getAttribute("aria-pressed")'), 'false');
    const avant = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    await glisser({ x: c.x, y: c.y }, { x: c.x + 63, y: c.y + 41 });
    const apres = await rect('editeur');
    assert.deepEqual([apres.x - avant.x, apres.y - avant.y], [63, 41]);
    assert.deepEqual([apres.w, apres.h], [avant.w, avant.h]);
  });

  await essai('une fenêtre ne sort jamais de l’espace de travail', async () => {
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    await glisser({ x: c.x, y: c.y }, { x: c.x - 3000, y: c.y - 3000 });
    const r = await rect('editeur');
    assert.deepEqual([r.x, r.y], [0, 0]);
  });

  await essai('avec l’aimantation, un bord proche colle (ici : bord droit de l’explorateur)', async () => {
    await cliquer('#bouton-aimant'); // rallume
    assert.equal(await evaluer('document.getElementById("bouton-aimant").getAttribute("aria-pressed")'), 'true');
    await evaluer('window.devstationWeb.fenetres.appliquerEtat(window.devstationWeb.fenetres.etat())');
    const expl = await rect('explorateur');
    const edit = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .fenetre-entete');
    // On vise le bord droit de l'explorateur, à 5 px près.
    const cible = expl.x + expl.w + 5;
    await glisser({ x: c.x, y: c.y }, { x: c.x + (cible - edit.x), y: c.y });
    const apres = await rect('editeur');
    assert.equal(apres.x, expl.x + expl.w, `x = ${apres.x}, attendu ${expl.x + expl.w}`);
  });

  await essai('redimensionner par le coin bas-droit', async () => {
    await evaluer('window.devstationWeb.fenetres.appliquerEtat({ ...window.devstationWeb.fenetres.etat(), editeur: { rect: [0.2, 0.1, 0.4, 0.4], visible: true } })');
    await cliquer('#bouton-aimant'); // éteint pour la précision
    const avant = await rect('editeur');
    const c = await centre('[data-fenetre="editeur"] .poignee-se');
    await glisser({ x: c.x, y: c.y }, { x: c.x + 50, y: c.y + 30 });
    const apres = await rect('editeur');
    assert.deepEqual([apres.x, apres.y], [avant.x, avant.y]);
    assert.deepEqual([apres.w - avant.w, apres.h - avant.h], [50, 30]);
    await glisser(await centre('[data-fenetre="editeur"] .poignee-se'), { x: 0, y: 0 });
    const petit = await rect('editeur');
    assert.ok(petit.w >= 180 && petit.h >= 110, `taille minimale non respectée : ${JSON.stringify(petit)}`);
  });

  await essai('le clavier déplace (flèches) et redimensionne (Ctrl + flèches)', async () => {
    await evaluer('document.querySelector(\'[data-fenetre="editeur"] .fenetre-entete\').focus()');
    const avant = await rect('editeur');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await pause(50);
    assert.equal((await rect('editeur')).x - avant.x, 10);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 2 });
    await pause(50);
    assert.equal((await rect('editeur')).h - avant.h, 10);
  });

  await essai('fermer une fenêtre la masque et décoche son bouton ; le bouton la rouvre', async () => {
    await cliquer('[data-fenetre="terminal"] .fenetre-fermer');
    assert.equal(await evaluer('document.querySelector(\'[data-fenetre="terminal"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'.bouton-fenetre[data-bouton="terminal"]\').getAttribute("aria-pressed")'), 'false');
    await cliquer('.bouton-fenetre[data-bouton="terminal"]');
    assert.equal(await evaluer('document.querySelector(\'[data-fenetre="terminal"]\').hidden'), false);
  });

  await essai('réglages : ouverture, thème Minuit appliqué et enregistré', async () => {
    await cliquer('#bouton-reglages');
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), true);
    await cliquer('.reglages-onglet[data-section="themes"]');
    await capture('themes-menthe');
    await cliquer('.carte[data-theme="minuit"]');
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'minuit');
    await capture('themes-minuit');
    assert.equal(await evaluer('getComputedStyle(document.body).backgroundColor'), 'rgb(11, 16, 32)');
    await pause(300);
    assert.equal((await reglages()).theme, 'minuit');
    await cliquer('.carte[data-theme="clair"]');
    assert.equal(await evaluer('getComputedStyle(document.body).backgroundColor'), 'rgb(244, 247, 250)');
    await capture('themes-clair');
  });

  await essai('réglages : une disposition prête à l’emploi se rapplique (Concentration masque l’aperçu)', async () => {
    await cliquer('.reglages-onglet[data-section="disposition"]');
    await capture('reglages-disposition');
    await cliquer('.carte[data-disposition="concentration"]');
    assert.equal(await evaluer('document.querySelector(\'[data-fenetre="apercu"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'[data-fenetre="diagnostics"]\').hidden'), true);
    assert.equal(await evaluer('document.querySelector(\'.bouton-fenetre[data-bouton="apercu"]\').getAttribute("aria-pressed")'), 'false');
    await cliquer('.carte[data-disposition="defaut"]');
    assert.equal(await evaluer('document.querySelector(\'[data-fenetre="apercu"]\').hidden'), false);
  });

  await essai('réglages : « Bordures » retire la bordure de toutes les fenêtres', async () => {
    assert.equal(await evaluer('getComputedStyle(document.querySelector(\'[data-fenetre="editeur"]\')).borderTopColor !== "rgba(0, 0, 0, 0)"'), true);
    await cliquer('.interrupteur input');
    assert.equal(await evaluer('document.getElementById("espace").classList.contains("sans-bordures")'), true);
    assert.equal(await evaluer('getComputedStyle(document.querySelector(\'[data-fenetre="editeur"]\')).borderTopColor'), 'rgba(0, 0, 0, 0)');
    await cliquer('.interrupteur input');
    assert.equal(await evaluer('document.getElementById("espace").classList.contains("sans-bordures")'), false);
  });

  await essai('Échap ferme les réglages', async () => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await pause(100);
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), false);
  });

  await essai('Ctrl + virgule ouvre les réglages', async () => {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ',', code: 'Comma', windowsVirtualKeyCode: 188, modifiers: 2 });
    await pause(100);
    assert.equal(await evaluer('document.querySelector("dialog.reglages").open'), true);
    await evaluer('document.querySelector("dialog.reglages").close()');
  });

  await essai('explorateur : le projet d’exemple existe au premier lancement, dossier fermé', async () => {
    assert.deepEqual(await noeuds(), ['/mon-site']);
    assert.equal(await evaluer('document.querySelector(\'.noeud[data-chemin="/mon-site"]\').getAttribute("aria-expanded")'), 'false');
  });

  await essai('explorateur : déplier un dossier montre son contenu, trié', async () => {
    await cliquer('.noeud[data-chemin="/mon-site"] .noeud-fleche');
    assert.deepEqual(await noeuds(), ['/mon-site', '/mon-site/index.html', '/mon-site/README.md', '/mon-site/script.js', '/mon-site/style.css']);
    assert.equal(await evaluer('document.querySelector(\'.noeud[data-chemin="/mon-site"]\').getAttribute("aria-expanded")'), 'true');
    await capture('explorateur-arbre');
  });

  await essai('explorateur : flèches du clavier (bas, haut, droite, gauche)', async () => {
    await cliquer('.noeud[data-chemin="/mon-site"] .noeud-nom');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/index.html');
    await touche('ArrowDown', 'ArrowDown', 40);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site/README.md');
    await touche('ArrowLeft', 'ArrowLeft', 37); // un fichier : remonte au dossier
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site');
    await touche('ArrowLeft', 'ArrowLeft', 37); // le dossier se replie
    assert.deepEqual(await noeuds(), ['/mon-site']);
    await touche('ArrowRight', 'ArrowRight', 39); // se déplie
    assert.equal((await noeuds()).length, 5);
    await touche('ArrowUp', 'ArrowUp', 38);
    assert.equal(await evaluer('document.activeElement.dataset.chemin'), '/mon-site');
  });

  await essai('explorateur : ouvrir un fichier (double-clic) prévient l’éditeur', async () => {
    const c = await centre('.noeud[data-chemin="/mon-site/style.css"] .noeud-nom');
    for (const n of [1, 2]) {
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: n });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: n });
    }
    await pause(100);
    assert.match(await texteDe('.fenetre-editeur .bientot'), /\/mon-site\/style\.css/);
  });

  await essai('explorateur : nouveau fichier par la boîte de dialogue', async () => {
    await cliquer('.noeud[data-chemin="/mon-site"] .noeud-nom');
    await cliquer('[data-action="nouveau-fichier"]');
    assert.equal(await evaluer('document.querySelector("dialog.petite")?.open'), true);
    assert.equal(await evaluer('document.activeElement.id'), 'petite-champ');
    await taper('notes.txt');
    await capture('explorateur-dialogue-nom');
    await entree();
    assert.equal(await evaluer('document.querySelector("dialog.petite")'), null, 'le dialogue se ferme');
    assert.ok((await noeuds()).includes('/mon-site/notes.txt'));
    assert.equal(await evaluer('window.devstationWeb.disque.type("/mon-site/notes.txt")'), 'fichier');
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
    assert.equal((await noeuds()).filter((n) => n.includes('index')).length, 1);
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
    await capture('explorateur-confirmation');
    assert.match(await evaluer('document.activeElement.textContent'), /Annuler/);
    await echap();
    assert.ok((await noeuds()).includes('/mon-site/idees.txt'));
    await touche('Delete', 'Delete', 46);
    await cliquer('dialog.petite .bouton.danger');
    assert.ok(!(await noeuds()).includes('/mon-site/idees.txt'));
    assert.equal(await evaluer('window.devstationWeb.disque.existe("/mon-site/idees.txt")'), false);
  });

  await essai('explorateur : supprimer un dossier annonce le nombre d’éléments', async () => {
    await cliquer('.noeud[data-chemin="/mon-site"] .noeud-nom');
    await touche('Delete', 'Delete', 46);
    assert.match(await texteDe('dialog.petite p'), /4 éléments/);
    await echap();
  });

  await essai('explorateur : importer un vrai .zip (dossier neuf, rien d’écrasé)', async () => {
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
    assert.match(await texteDe('.explorateur-message[role=status]'), /3 éléments importés dans « \/projet-import »/);
    await capture('explorateur-import');
    assert.equal(await evaluer('window.devstationWeb.disque.lireTexte("/projet-import/img/a.txt")'), 'é');
    assert.equal(await evaluer('window.devstationWeb.disque.lireTexte("/mon-site/index.html").includes("Bonjour")'), true, 'le projet existant est intact');
    // Une deuxième fois : « projet-import (2) », jamais d'écrasement.
    await cdp('DOM.setFileInputFiles', { files: [chemin], nodeId });
    await pause(400);
    assert.equal(await evaluer('window.devstationWeb.disque.existe("/projet-import (2)/index.html")'), true);
  });

  await essai('explorateur : une archive dangereuse ou fausse est refusée sans rien ajouter', async () => {
    const avant = await evaluer('window.devstationWeb.disque.nombre()');
    const doc = await cdp('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.explorateur input[type=file]' });
    const faux = path.join(dossierTmp, 'faux.zip');
    fs.writeFileSync(faux, 'ceci n’est pas une archive zip, loin de là, vraiment pas du tout');
    await cdp('DOM.setFileInputFiles', { files: [faux], nodeId });
    await pause(400);
    assert.match(await texteDe('.explorateur-message[role=status]'), /Import impossible/);
    assert.equal(await evaluer('window.devstationWeb.disque.nombre()'), avant);
  });

  await essai('explorateur : exporter télécharge un .zip valide qui contient les fichiers', async () => {
    // On capture le téléchargement au lieu de l'écrire sur disque : nom du fichier et contenu exact.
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
      await evaluer('document.querySelector(\'[data-action="exporter"]\').click()');
      return { nom: await evaluer('window.__telecharge?.nom'), entrees: await lireZip(new Uint8Array(await evaluer('window.__telecharge.promesse'))) };
    };
    // 1. Un dossier est sélectionné (celui de l'import) : on n'exporte que lui, chemins relatifs.
    assert.equal(await evaluer('window.devstationWeb.disque.type(document.querySelector(\'.noeud[aria-selected="true"]\')?.dataset.chemin)'), 'dossier');
    const dossier = await exporter();
    assert.equal(dossier.nom, 'projet-import (2).zip');
    assert.deepEqual(dossier.entrees.map((e) => e.chemin).sort(), ['/img', '/img/a.txt', '/index.html']);
    // 2. Un clic dans le vide désélectionne : on exporte tout le disque.
    const zone = await evaluer('(() => { const r = document.querySelector(".explorateur-arbre").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 6 }; })()');
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: zone.x, y: zone.y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: zone.x, y: zone.y, button: 'left', clickCount: 1 });
    await pause(80);
    assert.equal(await evaluer('document.querySelector(\'.noeud[aria-selected="true"]\')'), null, 'plus rien de sélectionné');
    const tout = await exporter();
    assert.equal(tout.nom, 'devstation-web.zip');
    const relu = tout.entrees;
    const chemins = relu.map((e) => e.chemin);
    assert.ok(chemins.includes('/mon-site/index.html') && chemins.includes('/projet-import/img/a.txt'), chemins.join(', '));
    assert.match(new TextDecoder().decode(relu.find((e) => e.chemin === '/mon-site/index.html').contenu), /Bonjour/);
  });

  await essai('explorateur : sans IndexedDB, la page continue en mémoire et le dit', async () => {
    const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.defineProperty(window, "indexedDB", { value: { open() { throw new Error("refusé"); } } });' });
    await cdp('Page.reload'); await pause(900);
    assert.equal(await evaluer('window.devstationWeb.disque.persistant'), false);
    assert.equal(await evaluer('!document.querySelector(".explorateur-message.erreur[role=alert]").hidden'), true);
    assert.match(await texteDe('.explorateur-message.erreur[role=alert]'), /perdus à la fermeture/);
    assert.ok((await noeuds()).includes('/mon-site'), 'l’exemple est remis (rien n’est enregistré)');
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await cdp('Page.reload'); await pause(900);
    assert.equal(await evaluer('window.devstationWeb.disque.persistant'), true);
  });

  await essai('les réglages survivent au rechargement (thème, fenêtres, aimantation)', async () => {
    await evaluer('window.devstationWeb.fenetres.appliquerEtat({ ...window.devstationWeb.fenetres.etat(), editeur: { rect: [0.3, 0.2, 0.3, 0.3], visible: true } })');
    await pause(300);
    const avant = await reglages();
    await cdp('Page.reload');
    await pause(700);
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'clair');
    const apres = await evaluer('window.devstationWeb.reglages');
    assert.deepEqual(apres.fenetres.editeur.rect, [0.3, 0.2, 0.3, 0.3]);
    assert.equal(apres.aimantation, avant.aimantation);
    // Le disque virtuel (IndexedDB) a lui aussi survécu : l'import d'avant le rechargement est là.
    assert.equal(await evaluer('window.devstationWeb.disque.lireTexte("/projet-import/img/a.txt")'), 'é');
    assert.ok((await noeuds()).includes('/projet-import'));
  });

  await essai('des réglages enregistrés abîmés ne cassent pas la page', async () => {
    await evaluer('localStorage.setItem("devstation-web:reglages:v1", "{pas du json")');
    await cdp('Page.reload'); await pause(500);
    assert.equal(await evaluer('document.documentElement.dataset.theme'), 'menthe');
    await evaluer('localStorage.setItem("devstation-web:reglages:v1", JSON.stringify({ theme: 42, fenetres: { editeur: { rect: [9, 9, 9, 9], visible: true } } }))');
    await cdp('Page.reload'); await pause(500);
    assert.equal(await evaluer('!document.querySelector(\'[data-fenetre="editeur"]\').hidden'), true);
  });

  await essai('petit écran (390 × 700) : pas de défilement horizontal de la page', async () => {
    await evaluer('localStorage.clear()');
    await ouvrir(390, 700);
    assert.equal(await evaluer('document.scrollingElement.scrollWidth <= window.innerWidth'), true);
    await capture('petit-ecran');
  });

  await essai('aucune erreur dans la console de la page', async () => {
    assert.deepEqual(erreursPage, []);
  });
} finally {
  ws.close(); chrome.kill(); serveur.close();
  fs.rmSync(profil, { recursive: true, force: true });
  fs.rmSync(dossierTmp, { recursive: true, force: true });
}
console.log(process.exitCode ? '\nÉCHEC' : `\n${reussis} vérifications réussies`);
