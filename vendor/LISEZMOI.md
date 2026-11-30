# Bibliothèques tierces

DevStation IDE n'a **qu'une dépendance** (Git) et le petit polyfill de `Buffer` qu'elle exige. Tout est copié dans ce dossier, sans téléchargement au lancement :

| Fichier | Origine | Version | Licence |
|---|---|---|---|
| `isomorphic-git.min.js` | paquet npm `isomorphic-git`, fichier `index.umd.min.js` | 1.44.8 (publiée le 28 octobre 2026) | MIT (`isomorphic-git.LICENSE.md`) |
| `isomorphic-git-http-web.js` | même paquet, fichier `http/web/index.umd.js` | 1.44.8 | MIT |
| `buffer.js` | **assemblé** par `assembler-buffer.mjs` à partir des paquets npm `buffer` 6.0.3 (MIT), `base64-js` 1.5.1 (MIT), `ieee754` 1.2.1 (BSD-3-Clause), copiés tels quels dans `sources-buffer/` (avec leurs licences) | voir ci-contre | MIT / BSD-3-Clause |

Empreintes SHA-256 (pour vérifier qu'ils n'ont pas été modifiés) :

```
7ed5cdf180e6d09b85f14be25b6f6b874358e5466cf5ef36431cba84d5e0dcb2  isomorphic-git.min.js
90fab305e89896e25de8a7f51fbb3abe036a4974e2256107afd51774f998061e  isomorphic-git-http-web.js
2efc10d00b6233d8b525b72cfef9d1ef13dea22526aca31cb0ba1a4cc4d0a484  buffer.js
```

Les paquets ont été vérifiés avant leur ajout : empreintes SHA-1 des fichiers `.tgz` identiques à celles du registre npm
(`isomorphic-git` : `6442ac79ca6ac4e2604819a1d507d13559f58728` ; `buffer` : `2ace578459cc8fbe2a70aaa8f52ee63b6a74c6c6` ;
`base64-js` : `1b1b440160a5bf7ad40b650f095963481903930a` ; `ieee754` : `8eb7a10a63fff25d15a57b001586d177d1b0d352`), licences permissives
compatibles avec la GPL-3, `isomorphic-git` publié depuis plus d'un mois. Pourquoi `buffer` : isomorphic-git lit et écrit ses fichiers
(index, objets) avec l'objet `Buffer` de Node, absent des navigateurs ; c'est le polyfill que sa documentation recommande.

**Usage** : Git (dépôts locaux dans le disque virtuel). Le client réseau n'est utilisé que si l'utilisateur lance lui-même
un clonage, un `fetch`, un `pull` ou un `push`, et **uniquement via le serveur relais qu'il a configuré** (voir `js/git.js`).
