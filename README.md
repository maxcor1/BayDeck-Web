# BayDeck IDE (version web)

BayDeck dans le navigateur : la version lite de BayDeck, anciennement DevStation (accueil avec les projets, fenêtres déplaçables et
redimensionnables, aimantation, bordures, trois thèmes, dispositions prêtes à l'emploi, français et anglais), écrite
en HTML, CSS et JavaScript, **sans dépendance** et **sans serveur**. Tout reste dans ton navigateur.

> **État : étape 7 sur 7 (Git en cours de finition)** (voir `reprise.md`). Le disque virtuel (enregistré dans le navigateur, import et
> export en `.zip`), l'explorateur, l'éditeur de texte (onglets, deux fichiers côte à côte, recherche et remplacement, suggestions de code,
> enregistrement manuel ou automatique), la coloration syntaxique et les diagnostics (59 langages, tous ceux de la version native : HTML, CSS, JavaScript, TypeScript, Python, Rust, Go, C, Java, PHP, SQL, YAML, Haskell, Elixir, PowerShell, LaTeX, Terraform, Diff, `.gitignore`…) fonctionnent ; l'**aperçu en direct** (cadre isolé) et le
> **terminal simulé** (36 commandes sur les fichiers du projet) fonctionnent ; **Git** (bibliothèque `isomorphic-git`) s'utilise dans le terminal (`git status`, `add`, `commit`, `log`, `diff`, `branch`, `merge`, `clone`, `push`…) et dans la fenêtre **Git** (comme celle du natif : changements, différences, commit, historique, branches, mises de côté, conflits) avec des **dépôts d'exercice** (faux dépôts distants gardés dans le navigateur : envoyer, récupérer, cloner sans réseau). Le réseau passe seulement par un relais que tu définis (`git config --global baydeck.relay <adresse>`).

**Raccourcis de l'éditeur** : Ctrl + / (commenter), Alt + Haut/Bas (déplacer la ligne), Maj + Alt + Bas (dupliquer), Ctrl + Maj + K (supprimer la ligne), Ctrl + G (aller à la ligne), Ctrl + F (rechercher), Ctrl + S (enregistrer), Ctrl + P (ouvrir un fichier par son nom), Ctrl + Maj + L (plan du fichier), Ctrl + Maj + P ou la loupe de la barre (palette de commandes), Ctrl + Maj + B (parenthèse correspondante), Alt + W (fermer le fichier), Alt + Page suivante / précédente (changer de fichier) ; fermeture automatique des parenthèses, crochets, accolades et guillemets, de la balise HTML fermante ; Entrée ouvre un bloc (Python, HTML, Ruby, Lua…) et continue une liste Markdown ; recherche par expression régulière.

## Ouvrir

**Double-clique sur `baydeck-web.html`** : un seul fichier, il contient tout (page, style et code) et ne
demande ni serveur ni connexion. Ou en ligne de commande : `./ouvrir.sh`. Tes fichiers et réglages sont
gardés dans ton navigateur.

Pour travailler sur le code, `index.html` charge les modules séparés ; les navigateurs bloquent cela depuis un
fichier ouvert directement, il faut donc le servir :

```sh
./servir.sh                      # sert le dossier et ouvre le navigateur
# ou : python3 -m http.server 8000   puis http://localhost:8000
```

Après chaque modification du code : `node construire.mjs` régénère `baydeck-web.html` (un test vérifie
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
