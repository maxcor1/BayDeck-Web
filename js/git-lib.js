// Charge la bibliothèque Git (isomorphic-git, copiée dans vendor/) la première fois qu'on en a besoin. Dans le fichier unique
// (devstation-web.html) elle est embarquée dans la page ; sinon elle est lue dans le dossier vendor/ du site.

const FICHIERS = [
  { id: 'vendor-buffer', src: 'vendor/buffer.js', global: 'Buffer' }, // la bibliothèque Git en a besoin (absent des navigateurs)
  { id: 'vendor-git', src: 'vendor/isomorphic-git.min.js', global: 'git' },
  { id: 'vendor-git-http', src: 'vendor/isomorphic-git-http-web.js', global: 'GitHttp' },
];

let promesse = null;

function charger(f) {
  return new Promise((ok, ko) => {
    if (globalThis[f.global]) { ok(); return; }
    const s = document.createElement('script');
    const embarque = document.getElementById(f.id);
    if (embarque) {
      s.textContent = embarque.textContent; // un script en ligne s'exécute dès qu'il est ajouté
      document.head.append(s);
      if (globalThis[f.global]) ok(); else ko(new Error(`bibliothèque Git invalide (${f.id})`));
      return;
    }
    s.src = f.src;
    s.onload = () => (globalThis[f.global] ? ok() : ko(new Error(`bibliothèque Git invalide (${f.src})`)));
    s.onerror = () => ko(new Error(`bibliothèque Git introuvable (${f.src})`));
    document.head.append(s);
  });
}

/** @returns { git, http } : la bibliothèque et son client réseau (utilisé seulement pour cloner, fetch, pull, push). */
export function chargerGit() {
  if (promesse === null) {
    promesse = (async () => {
      for (const f of FICHIERS) await charger(f);
      return { git: globalThis.git, http: { request: globalThis.GitHttp.request } };
    })();
    promesse.catch(() => { promesse = null; }); // on pourra réessayer
  }
  return promesse;
}
