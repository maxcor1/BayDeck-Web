// Test de bon fonctionnement dans Firefox (headless), piloté par le protocole Marionette de Firefox, sans dépendance.
// Usage : node tests/firefox.mjs modules|construite   (variable FIREFOX pour choisir le programme ; EN_TETES=1 : le serveur envoie les en-têtes de deploiement/)
import net from 'node:net'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EN_TETES } from '../deploiement/en-tetes.mjs';
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] ?? 'modules';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const serveur = http.createServer((req, res) => {
  const c = path.join(R, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!c.startsWith(R) || !fs.existsSync(c) || fs.statSync(c).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(c)] ?? 'application/octet-stream', ...(process.env.EN_TETES ? EN_TETES : {}) }); fs.createReadStream(c).pipe(res);
});
await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
const url = mode === 'construite' ? `file://${R}/baydeck-web.html` : `http://127.0.0.1:${serveur.address().port}/`;
const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'baydeck-ff-'));
fs.writeFileSync(path.join(profil, 'user.js'), 'user_pref("marionette.port", 2871);\nuser_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\nuser_pref("security.fileuri.strict_origin_policy", false);\n');
const ff = spawn(process.env.FIREFOX ?? 'firefox', ['--headless', '--marionette', '--no-remote', '--profile', profil, 'about:blank'], { stdio: 'ignore' });
let socket;
for (let i = 0; i < 80 && !socket; i++) { await new Promise((ok) => setTimeout(ok, 250)); socket = await new Promise((ok) => { const s = net.connect(2871, '127.0.0.1'); s.once('connect', () => ok(s)); s.once('error', () => ok(null)); }); }
if (!socket) { console.log('Firefox : pas de connexion Marionette'); ff.kill(); process.exit(1); }
let tampon = Buffer.alloc(0); const attente = new Map(); let n = 0;
socket.on('data', (d) => {
  tampon = Buffer.concat([tampon, d]);
  for (;;) {
    const i = tampon.indexOf(':'); if (i < 0) return;
    const len = Number(tampon.slice(0, i).toString()); if (tampon.length < i + 1 + len) return;
    const msg = JSON.parse(tampon.slice(i + 1, i + 1 + len).toString()); tampon = tampon.slice(i + 1 + len);
    if (Array.isArray(msg) && msg[0] === 1 && attente.has(msg[1])) { attente.get(msg[1])(msg); attente.delete(msg[1]); }
  }
});
const cmd = (nom, params = {}) => new Promise((ok, ko) => { const id = ++n; attente.set(id, (m) => (m[2] ? ko(new Error(`${nom} : ${JSON.stringify(m[2]).slice(0, 300)}`)) : ok(m[3]))); const j = JSON.stringify([0, id, nom, params]); socket.write(`${Buffer.byteLength(j)}:${j}`); });
await new Promise((ok) => setTimeout(ok, 500)); // salutation
await cmd('WebDriver:NewSession', { capabilities: {} });
// Exécute du code dans la page (contexte de la page, pas du bac à sable de Marionette) et rend le résultat JSON.
const executer = (code, delai = 20000) => cmd('WebDriver:ExecuteAsyncScript', { script: `
  const fin = arguments[arguments.length - 1]; const cle = 'r' + Math.random().toString(36).slice(2);
  const s = document.createElement('script');
  s.textContent = ${JSON.stringify('(async () => { try { const r = await (async () => {')} + ${JSON.stringify(code)} + ${JSON.stringify('})(); document.documentElement.dataset.')} + cle + ' = JSON.stringify({ ok: r === undefined ? null : r }); } catch (e) { document.documentElement.dataset.' + cle + ' = JSON.stringify({ erreur: String(e && e.stack || e) }); } })();';
  document.documentElement.append(s);
  const t0 = Date.now(); const boucle = () => { const v = document.documentElement.dataset[cle]; if (v) fin(JSON.parse(v)); else if (Date.now() - t0 > ${delai}) fin({ erreur: 'délai' }); else setTimeout(boucle, 50); }; boucle();`, args: [], newSandbox: true }).then((r) => { const v = r.value ?? r; if (v.erreur) throw new Error(v.erreur); return v.ok; });
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
let reussis = 0; let echecs = 0;
const essai = async (nom, f) => { try { const r = await f(); reussis++; console.log(`  ok   ${nom}${r ? ' : ' + r : ''}`); } catch (e) { echecs++; console.log(`  ÉCHEC ${nom}\n        ${String(e.message).slice(0, 400)}`); } };
const attendre = async (code, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await executer(code); if (v) return v; if (Date.now() - t0 > ms) throw new Error('condition jamais vraie : ' + code.slice(0, 120)); await pause(300); } };
const terminal = async (ligne, attendu, ms = 15000) => {
  await executer(`const c = document.querySelector('.terminal-session:not([hidden]) .terminal-champ'); c.focus(); c.value = ${JSON.stringify(ligne)}; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));`);
  return attendre(`return (document.querySelector('.terminal-session:not([hidden]) .terminal-sortie').innerText.includes(${JSON.stringify(attendu)})) && document.querySelector('.terminal-session:not([hidden]) .terminal-sortie').innerText`, ms);
};
try {
  await cmd('WebDriver:Navigate', { url }); await pause(1500);
  console.log(`Firefox ${mode} : ${url.slice(0, 60)}`);
  await essai('la page démarre (window.baydeckWeb.pret)', async () => { await attendre('return !!window.baydeckWeb && (await window.baydeckWeb.pret)'); return await executer('return navigator.userAgent.match(/Firefox\\/[\\d.]+/)[0]'); });
  await essai('API nécessaires : IndexedDB, CompressionStream (deflate, deflate-raw, gzip), Worker, crypto.subtle, localStorage', async () => {
    const r = await executer(`const o = {}; o.idb = typeof indexedDB; for (const f of ['deflate', 'deflate-raw', 'gzip']) { try { new CompressionStream(f); new DecompressionStream(f); o[f] = true; } catch { o[f] = false; } } o.worker = typeof Worker; o.subtle = !!crypto.subtle; o.ls = (() => { try { localStorage.setItem('t', '1'); return true; } catch { return false; } })(); return o;`);
    assert(r.idb === 'object' && r['deflate'] && r['deflate-raw'] && r.gzip && r.worker === 'function' && r.ls, JSON.stringify(r)); return JSON.stringify(r);
  });
  await essai('le disque : droits, lien symbolique et fichiers survivent à un rechargement', async () => {
    await executer(`const d = window.baydeckWeb.disque; await d.creerDossier('/ff'); await d.ecrire('/ff/run.sh', '#!/bin/sh\\necho ok\\n', { mode: 0o755 }); await d.ecrire('/ff/a.js', 'console.log(6 * 7);\\n'); await d.ecrire('/ff/index.html', '<!doctype html><title>t</title><h1 id="x">salut</h1><script>console.log("hello-ff")<\\/script>'); await d.creerLien('a.js', '/ff/lien'); return true;`);
    await pause(500); await cmd('WebDriver:Refresh'); await pause(1500);
    await attendre('return !!window.baydeckWeb && (await window.baydeckWeb.pret)');
    const r = await executer(`const d = window.baydeckWeb.disque; return { mode: d.mode('/ff/run.sh'), lien: d.cible('/ff/lien'), existe: d.existe('/ff/a.js') };`);
    assert(r.mode === 0o755 && r.lien === 'a.js' && r.existe, JSON.stringify(r)); return JSON.stringify(r);
  });
  await essai('rappel d’exporter en .zip affiché sur l’accueil (stockage non persistant)', async () => {
    const r = await executer(`return { persiste: await navigator.storage.persisted(), cache: document.querySelector('.accueil-conseil-sauvegarde').hidden, projets: document.querySelectorAll('.projet').length };`);
    assert(r.projets >= 1 && r.cache === (r.persiste === true), JSON.stringify(r)); return JSON.stringify(r);
  });
  await essai('ouvrir le projet : le terminal répond (ls -l, droits conservés)', async () => {
    await executer(`location.hash = '#projet/ff'; return true;`); await pause(1500);
    const s = await terminal('ls -l', 'run.sh'); assert(/-rwxr-xr-x[^\n]*run\.sh/.test(s), s.slice(-300));
  });
  await essai('node a.js : le Worker du cadre isolé exécute le JavaScript', async () => { const s = await terminal('node a.js', '42', 20000); assert(/\n42\n/.test(s), s.slice(-300)); });
  await essai('zip -r puis unzip -l (compression du navigateur)', async () => { await terminal('zip -rq s.zip a.js run.sh', '$'); const s = await terminal('unzip -l s.zip', 'run.sh'); assert(/a\.js/.test(s), s.slice(-300)); });
  await essai('git : init, add, commit, log (isomorphic-git)', async () => {
    await terminal('git config --global user.name Test', '$'); await terminal('git config --global user.email t@example.org', '$');
    await terminal('git init', 'Initialized'); await terminal('git add .', '$'); await terminal('git commit -m premier', 'premier');
    const s = await terminal('git log --oneline', 'premier'); assert(/[0-9a-f]{7} premier/.test(s), s.slice(-200));
  });
  await essai('aperçu : la page du projet s’affiche dans un cadre isolé et sa console remonte', async () => {
    await attendre(`const c = document.querySelector('.apercu-cadre'); return !!c && c.sandbox.contains('allow-scripts') && !c.sandbox.contains('allow-same-origin')`, 20000);
    await attendre(`return (document.querySelector('.apercu-console') ?? document.body).innerText.includes('hello-ff')`, 20000);
    const r = await executer(`const c = document.querySelector('.apercu-cadre'); let acces = 'refusé'; try { void c.contentWindow.document.body; acces = 'POSSIBLE'; } catch { acces = 'refusé'; } return acces;`);
    assert(r === 'refusé', 'accès au contenu du cadre : ' + r);
  });
  await essai('nettoyage', async () => { await executer(`location.hash = ''; await window.baydeckWeb.disque.supprimer('/ff'); return true;`); });
} finally {
  console.log(`\nFirefox ${mode} : ${reussis} vérifications réussies, ${echecs} en échec`);
  try { await cmd('Marionette:Quit', { flags: ['eForceQuit'] }); } catch { /* fermé */ }
  socket.destroy(); ff.kill(); serveur.close(); await pause(500); fs.rmSync(profil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(echecs ? 1 : 0);
}
function assert(c, m) { if (!c) throw new Error(m); }
