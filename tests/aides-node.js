// Aide des tests : exécute un script « node » du terminal dans un vrai Worker (worker_threads), avec EXACTEMENT le texte de Worker que le
// navigateur reçoit (texteWorker). Seul l'enrobage change : worker_threads au lieu d'un Worker web dans un cadre isolé.
import { Worker } from 'node:worker_threads';
import { texteWorker } from '../js/node-isole.js';

const PRELUDE = `const { parentPort } = require('node:worker_threads'); const __p = process;
globalThis.self = globalThis; globalThis.postMessage = (m) => parentPort.postMessage(m);
self.addEventListener = (n, f) => { if (n === 'unhandledrejection') __p.on('unhandledRejection', (reason) => f({ preventDefault() {}, reason })); };
parentPort.on('message', (d) => self.onmessage({ data: d }));\n`;

export function executerNodeTest(ent, { surSortie, surErreur, delaiMs = 30000 }) {
  const w = new Worker(PRELUDE + texteWorker(), { eval: true });
  let fini = false; let minuteur; let ok;
  const promesse = new Promise((r) => { ok = r; });
  const terminer = (r) => { if (fini) return; fini = true; clearTimeout(minuteur); w.terminate(); ok(r); };
  w.on('message', (m) => {
    if (m.t === 's') for (const [flux, texte] of m.segs) (flux === 'e' ? surErreur : surSortie)(texte);
    else if (m.t === 'fin') terminer({ code: m.code, ecritures: m.ecritures });
  });
  w.on('error', (e) => terminer({ erreur: String(e?.message ?? e) }));
  minuteur = setTimeout(() => terminer({ delai: true }), delaiMs);
  w.postMessage(ent);
  return { promesse, arreter: () => terminer({ arrete: true }) };
}
