# BayDeck IDE (version web)

BayDeck dans le navigateur : la version lite de BayDeck, anciennement DevStation (accueil avec les projets, fenêtres déplaçables et
redimensionnables, aimantation, bordures, trois thèmes, dispositions prêtes à l'emploi, français et anglais), écrite
en HTML, CSS et JavaScript, **sans dépendance** et **sans serveur**. Tout reste dans ton navigateur.

> **État : prête pour une mise en ligne** (voir `reprise.md` pour le détail). Le disque virtuel (enregistré dans le navigateur, import et
> export en `.zip`), l'explorateur, l'éditeur (onglets, deux fichiers côte à côte, recherche et remplacement, suggestions de code,
> enregistrement manuel ou automatique), la coloration et les diagnostics (59 langages), l'**aperçu en direct** (cadre isolé), le
> **terminal** (un shell bash simulé écrit en JavaScript, plus d'une centaine de commandes sur les fichiers du projet, dont `node fichier.js`,
> `zip` / `tar` / `gzip`) et **Git** (bibliothèque `isomorphic-git`, dans le terminal et dans la fenêtre Git, avec des dépôts d'exercice sans
> réseau) fonctionnent. Le réseau de Git passe seulement par un relais que tu définis (`git config --global baydeck.relay <adresse>`).

## Navigateurs

- **Vérifiés** : Chromium / Chrome / Edge (série complète de tests, deux modes) et **Firefox 162** (`node tests/firefox.mjs`).
- **Non vérifié** : Safari / WebKit (pas de machine pour l'essayer). Il faut un navigateur récent : `CompressionStream` (zip, tar, gzip), IndexedDB, les Workers.
- **Tes fichiers restent dans ton navigateur** (IndexedDB). Il peut les effacer s'il manque de place ou si tu effaces les données du site : BayDeck
  demande le stockage persistant au premier clic et, tant qu'il n'est pas accordé, l'accueil te rappelle d'**exporter tes projets en .zip**.
- **Confidentialité** : aucune donnée ne quitte ton navigateur, aucun compteur, aucune police ni bibliothèque chargée depuis Internet. Seules exceptions,
  que tu déclenches toi-même : le relais Git que tu règles (il voit tes dépôts et ton jeton d'accès), et ce que **tes propres pages** font dans l'aperçu
  (elles peuvent contacter Internet, comme dans n'importe quel navigateur, mais n'ont aucun accès à BayDeck).
- **Code source** : https://github.com/maxcor1/BayDeck-Web (GPL-3.0).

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
EN_TETES=1 node tests/navigateur.mjs        # idem, le serveur envoyant les en-têtes de sécurité de deploiement/
node tests/firefox.mjs [modules|construite] # fonctions essentielles dans Firefox (protocole Marionette)
```

## Mettre en ligne

Voir `deploiement/LISEZMOI.md` : `node deploiement/preparer.mjs` prépare le dossier à publier (la page unique, les en-têtes de sécurité).

## Licence

GPL-3.0 (voir `LICENSE`). Le code d'une application web est envoyé au navigateur de chaque
utilisateur : il est donc visible ; cette licence dit ce qu'on peut en faire.
