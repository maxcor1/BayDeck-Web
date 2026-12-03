// Le lancement ISOLÉ de `node fichier.js` : le script tourne dans un Worker, lui-même créé dans un cadre (iframe) « sandbox » SANS
// `allow-same-origin` : le code du projet n'a donc aucun accès à la page de l'IDE, à son disque ni à ses réglages ; et une règle de
// sécurité du cadre (CSP `connect-src 'none'`) interdit TOUT accès au réseau (fetch, XMLHttpRequest, WebSocket). Arrêter le script =
// retirer le cadre de la page. Le runtime lui-même est dans node-rt.js (testé sans navigateur) ; ici il n'y a que le transport.

import { installerBase } from './node-rt-base.js';
import { executerScriptNode } from './node-rt.js';

/** Droits du cadre : surtout PAS `allow-same-origin`, `allow-top-navigation` ni `allow-popups`. */
export const SANDBOX_NODE = 'allow-scripts';

/** Règle de sécurité du cadre (et donc du Worker qu'il crée) : rien n'est chargé, aucune connexion n'est permise. */
export const CSP_NODE = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'";

/** Le programme du Worker : le socle, le runtime, et la boucle de messages. Les fonctions sont copiées telles quelles. */
export function texteWorker() {
  return `"use strict";
${installerBase.toString()}
${executerScriptNode.toString()}
self.onmessage = async (ev) => {
  const ent = ev.data;
  const R = {};
  installerBase(R);
  const minuterie = self.setTimeout.bind(self); // l'original : le script, lui, reçoit des minuteries de remplacement
  let segs = []; let taille = 0; let dernier = Date.now(); let reveil = false;
  const vider = () => { if (segs.length > 0) { self.postMessage({ t: 's', segs }); segs = []; taille = 0; } dernier = Date.now(); };
  const pousser = (flux, texte) => {
    if (segs.length > 0 && segs[segs.length - 1][0] === flux) segs[segs.length - 1][1] += texte; else segs.push([flux, texte]);
    taille += texte.length;
    if (taille > 16384 || Date.now() - dernier > 30) vider();
    else if (!reveil) { reveil = true; minuterie(() => { reveil = false; vider(); }, 15); } // un script qui attend ne doit pas garder sa sortie
  };
  const hote = {
    global: self,
    sortie: (t) => pousser('o', t),
    erreur: (t) => pousser('e', t),
    surRejet: (f) => { self.addEventListener('unhandledrejection', (e) => { e.preventDefault(); f(e.reason); }); },
  };
  const r = await executerScriptNode(R, ent, hote);
  vider();
  self.postMessage({ t: 'fin', code: r.code, ecritures: r.ecritures });
};
`;
}

const PAGE_DU_CADRE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP_NODE}"><script>
let w = null;
window.addEventListener('message', (e) => {
  if (e.source !== parent) return;
  const m = e.data;
  if (m.t !== 'run' || w) return;
  try {
    w = new Worker(URL.createObjectURL(new Blob([m.worker], { type: 'text/javascript' })));
    w.onmessage = (x) => parent.postMessage(x.data, '*');
    w.onerror = (x) => { x.preventDefault(); parent.postMessage({ t: 'plantage', message: String(x.message || 'worker') }, '*'); };
    w.postMessage(m.ent);
  } catch (err) { parent.postMessage({ t: 'plantage', message: String(err && err.message || err) }, '*'); }
});
parent.postMessage({ t: 'pret' }, '*');
</script>`;

/**
 * Lance un script dans le cadre isolé. Retourne `{ promesse, arreter }` : la promesse donne `{ code, ecritures }`, ou `{ erreur }` si le
 * cadre n'a pas pu démarrer ; `arreter()` détruit tout de suite le cadre (et donc le Worker, même dans une boucle infinie).
 * @param ent     voir node-rt.js
 * @param options { surSortie(texte), surErreur(texte), delaiMs }
 */
export function lancerNodeIsole(ent, { surSortie, surErreur, delaiMs = 30000 }) {
  const cadre = document.createElement('iframe');
  cadre.setAttribute('sandbox', SANDBOX_NODE);
  cadre.setAttribute('aria-hidden', 'true');
  cadre.tabIndex = -1;
  cadre.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-10px;top:-10px;visibility:hidden';
  cadre.srcdoc = PAGE_DU_CADRE;
  let fini = false; let minuteur = null; let ok;
  const promesse = new Promise((r) => { ok = r; });
  const terminer = (resultat) => {
    if (fini) return;
    fini = true;
    clearTimeout(minuteur);
    window.removeEventListener('message', surMessage);
    cadre.remove();
    ok(resultat);
  };
  const surMessage = (e) => {
    if (e.source !== cadre.contentWindow) return;
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'pret') cadre.contentWindow.postMessage({ t: 'run', worker: texteWorker(), ent }, '*');
    else if (m.t === 's' && Array.isArray(m.segs)) { for (const [flux, texte] of m.segs) { if (typeof texte !== 'string') continue; if (flux === 'e') surErreur(texte); else surSortie(texte); } }
    else if (m.t === 'fin') terminer({ code: Number(m.code) || 0, ecritures: Array.isArray(m.ecritures) ? m.ecritures : [] });
    else if (m.t === 'plantage') terminer({ erreur: String(m.message ?? '') });
  };
  window.addEventListener('message', surMessage);
  minuteur = setTimeout(() => terminer({ delai: true }), delaiMs);
  document.body.append(cadre);
  return { promesse, arreter: () => terminer({ arrete: true }) };
}
