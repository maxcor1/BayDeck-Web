# DevStation IDE (version web)

DevStation dans le navigateur : la version lite de DevStation (accueil avec les projets, fenêtres déplaçables et
redimensionnables, aimantation, bordures, trois thèmes, dispositions prêtes à l'emploi, français et anglais), écrite
en HTML, CSS et JavaScript, **sans dépendance** et **sans serveur**. Tout reste dans ton navigateur.

> **État : étape 6 sur 7** (voir `reprise.md`). Le disque virtuel (enregistré dans le navigateur, import et
> export en `.zip`), l'explorateur, l'éditeur de texte (onglets, deux fichiers côte à côte, recherche et remplacement, suggestions de code,
> enregistrement manuel ou automatique), la coloration syntaxique et les diagnostics (31 langages : HTML, CSS, JavaScript, TypeScript, Python, Rust, Go, C, Java, PHP, SQL, YAML…) fonctionnent ; l'**aperçu en direct** (cadre isolé) et le
> **terminal simulé** (36 commandes sur les fichiers du projet) fonctionnent ; Git arrive à l'étape suivante.

## Ouvrir

**Double-clique sur `devstation-web.html`** : un seul fichier, il contient tout (page, style et code) et ne
demande ni serveur ni connexion. Ou en ligne de commande : `./ouvrir.sh`. Tes fichiers et réglages sont
gardés dans ton navigateur.

Pour travailler sur le code, `index.html` charge les modules séparés ; les navigateurs bloquent cela depuis un
fichier ouvert directement, il faut donc le servir :

```sh
./servir.sh                      # sert le dossier et ouvre le navigateur
# ou : python3 -m http.server 8000   puis http://localhost:8000
```

Après chaque modification du code : `node construire.mjs` régénère `devstation-web.html` (un test vérifie
qu'il n'est jamais en retard sur les sources).

## Tests

```sh
node --test tests/              # logique pure : thèmes, dispositions, aimantation, réglages
node tests/navigateur.mjs       # comportement dans un vrai Chromium (sans interface)
PAGE=construite node tests/navigateur.mjs   # idem sur le fichier unique, ouvert comme un double-clic
```

## Licence

GPL-3.0 (voir `LICENSE`). Le code d'une application web est envoyé au navigateur de chaque
utilisateur : il est donc visible ; cette licence dit ce qu'on peut en faire.
