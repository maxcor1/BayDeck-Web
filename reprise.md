# DevStation web — reprise

Version web de DevStation : même espace de travail que la version **lite**, en HTML, CSS et JavaScript.
Dépôt séparé de `Projects/DevStation` (code natif, fermé) ; celui-ci est sous **GPL-3.0**.

## Décisions validées (30 novembre 2026, par le propriétaire)
- Périmètre : « refaire la même chose que le lite » et « reproduire les outils disponibles en HTML, CSS, JS ».
- Terminal : une **reproduction simulée** (comme le fait Capsule OS, `os.lacapsule.org`, simulateur sous GPL-3 dont on ne reprend pas le code) : un shell écrit en JS sur un disque virtuel, sans exécuter de vrais programmes. *(Interprétation de l'assistant, à confirmer.)*
- Fichiers : **dans le navigateur** (disque virtuel enregistré dans IndexedDB, export/import `.zip`).
- Licence : **GPL-3.0**.
- Éditeur : **écrit par nous**, sans bibliothèque d'éditeur (choix du propriétaire face à CodeMirror / Monaco).
- Hébergement statique sans serveur ; JavaScript sans framework (propositions de l'assistant, non contredites).

## Plan par étapes
1. **Socle** : fenêtres déplaçables / redimensionnables, aimantation, bordures, 3 thèmes, 5 dispositions, réglages. FAIT (voir ci-dessous).
2. Disque virtuel (IndexedDB) + explorateur + export/import `.zip`.
3. Éditeur (prototype jetable d'abord) : texte, curseur, sélection, annuler/rétablir, numéros de ligne.
4. Coloration (HTML, CSS, JS, JSON, Markdown) et diagnostics de syntaxe.
5. Aperçu : cadre isolé qui montre HTML/CSS/JS du disque virtuel.
6. Terminal simulé : shell JS (commandes de base) sur le disque virtuel.
7. Git : bibliothèque (`isomorphic-git`, dépendance à valider) ou version réduite écrite par nous.

Ne rien lancer d'une étape suivante sans validation. Aucune dépendance sans accord.

## État de l'étape 1 (30 novembre 2026)
**Fait** : `index.html`, `css/style.css`, `js/` : `themes.js` (Menthe, Minuit, Clair : couleurs reprises de la version native), `layouts.js` (5 dispositions, positions en fractions), `snap.js` (aimantation et redimensionnement, fonctions pures), `store.js` (réglages dans `localStorage`, jamais confiance aux données lues), `fenetres.js` (gestion des fenêtres, souris, clavier), `reglages.js` (dialogue : Disposition / Thèmes / Aide), `icones.js` (SVG dessinés, aucun glyphe décoratif), `textes.js` (tous les textes, français seulement pour l'instant), `main.js`.
Interface : angles droits, « web » en exposant dans la couleur d'accent, bouton aimant et boutons de fenêtres dans la barre du haut, réglage « Bordures » (toutes les fenêtres), Ctrl+virgule ouvre les réglages, flèches du clavier déplacent la fenêtre (Ctrl : redimensionner, Maj : grand pas).

**Vérifié** (VM du propriétaire, Chromium sans interface) :
- `node --test tests/` : 14 tests de logique réussis (thèmes : contraste WCAG >= 4,5 sur chaque fond ; dispositions : cinq fenêtres, dans [0, 1], sans chevauchement ; aimantation ; limites ; réglages abîmés ou stockage refusé).
- `node tests/navigateur.mjs` : 17 vérifications réussies dans un vrai Chromium avec de vrais événements souris et clavier : déplacement au pixel près, jamais hors de l'espace, collage au bord voisin, redimensionnement (taille minimale), clavier, fermeture et réouverture, thème (couleur de fond calculée) et enregistrement, dispositions, bordures, Échap, Ctrl+virgule, rechargement, données abîmées, petit écran (390 px sans défilement horizontal), aucune erreur dans la console.
- Captures (`CAPTURES=dossier node tests/navigateur.mjs`) relues : accueil, réglages, thèmes, petit écran.

**Constaté par le propriétaire (30 novembre 2026)** : en double-cliquant sur `index.html` (`file://`), la page n'affichait qu'une barre « DevStation » : les modules JS ne se chargent pas depuis `file://`. **Corrigé** : la page affiche maintenant une explication dans ce cas, et `servir.sh` sert le dossier et ouvre le navigateur. Vérifié à l'écran par la capture d'une ouverture `file://`.

**Non vérifié / limites** : Firefox et Safari (seul Chromium testé) ; écran tactile (les événements « pointer » le gèrent en principe, non essayé) ; lecteurs d'écran (rôles ARIA posés, non essayés) ; aucune traduction (français seulement, textes regroupés dans `textes.js`) ; sur petit écran les fenêtres restent des rectangles proportionnels (pas de mode mobile dédié) ; les fenêtres sont des cadres vides (étapes suivantes).

## Commandes
- Servir : `./servir.sh` (ou `python3 -m http.server 8000`) puis `http://localhost:8000` (les modules JS ne se chargent pas depuis `file://`).
- Tests : `node --test tests/` ; `node tests/navigateur.mjs` (variable `CHROMIUM` pour choisir le programme ; `CAPTURES=dossier` pour des captures).
