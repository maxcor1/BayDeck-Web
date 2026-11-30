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
2. Disque virtuel (IndexedDB) + explorateur + export/import `.zip`. FAIT (voir ci-dessous).
3. Éditeur (prototype jetable d'abord) : texte, curseur, sélection, annuler/rétablir, numéros de ligne.
4. Coloration (HTML, CSS, JS, JSON, Markdown) et diagnostics de syntaxe.
5. Aperçu : cadre isolé qui montre HTML/CSS/JS du disque virtuel.
6. Terminal simulé : shell JS (commandes de base) sur le disque virtuel.
7. Git : bibliothèque (`isomorphic-git`, dépendance à valider) ou version réduite écrite par nous.

Ne rien lancer d'une étape suivante sans validation. Aucune dépendance sans accord.

## Ouverture facile : fichier unique (30 novembre 2026, « fais en sorte que je puisse l'ouvrir facilement »)
**Fait** : `construire.mjs` (sans dépendance) fabrique **`devstation-web.html`** : la page, le style et tout le JavaScript dans UN fichier, qui **s'ouvre d'un double-clic** (les modules séparés sont bloqués par les navigateurs depuis `file://`) ; `ouvrir.sh` l'ouvre dans le navigateur par défaut. Méthode : chaque module devient une fonction qui retourne ses exports, `import` devient un appel ; le constructeur **refuse** les formes qu'il ne gère pas (import dynamique, `export default`…) au lieu de produire un fichier faux. **Règle** : après chaque modification du code, lancer `node construire.mjs` et recommiter `devstation-web.html` ; **un test échoue si le fichier est en retard** sur les sources.
**Vérifié** : `node --test tests/` : **44 tests** (3 nouveaux : fichier à jour, autonome — une seule balise `<script>`, aucun `<!--` ni `</script>` non protégé dans le code, aucune adresse web —, JavaScript valide) ; `PAGE=construite node tests/navigateur.mjs` : **les 30 vérifications du navigateur réussissent sur le fichier unique ouvert en `file://`**, y compris l'enregistrement IndexedDB et le rechargement ; ouvert sur l'écran du propriétaire dans un vrai Chromium (explorateur chargé, réglages). **Limites** : le fichier pèse 97 Ko ; sous `file://` les données sont partagées par tous les fichiers locaux du même navigateur (comportement du navigateur) ; Firefox et Safari non essayés (Safari restreint parfois IndexedDB sous `file://`).

## État de l'étape 2 (30 novembre 2026)
**Fait** : `js/disque.js` (disque virtuel : fichiers = octets, dossiers, noms et chemins validés, limites : 32 niveaux, 255 caractères, 5 000 éléments, 20 Mo par fichier, 50 Mo au total ; jamais d'écrasement silencieux ; `importer` atomique), `js/persistance.js` (IndexedDB : une transaction par changement, tout ou rien ; sans IndexedDB ou en cas de refus le disque continue en mémoire et le dit), `js/zip.js` (lecture et écriture de `.zip` sans dépendance : stocké et deflate, noms UTF-8, CRC-32 vérifié ; refuse `..`, chemins absolus et lecteurs Windows, archives chiffrées, Zip64, tailles mensongères / bombes de décompression, doublons), `js/dialogues.js` (saisie d'un nom et confirmation sur `<dialog>`, sans `window.prompt`), `js/explorateur.js` (arbre ARIA : flèches, Origine/Fin, Entrée, F2, Suppr ; nouveau fichier/dossier, renommer, supprimer avec confirmation « Annuler » par défaut, importer et exporter en `.zip`, clic dans le vide = désélectionner), `js/exemple.js` (projet « mon-site » créé une seule fois au premier lancement).
**Règles retenues** : un import crée toujours un **dossier neuf** (« nom », « nom (2) »…) et n'écrase rien ; l'export vise le dossier sélectionné, sinon tout le disque ; tout ce qui vient d'un `.zip` est traité comme hostile.

**Vérifié** (Chromium sans interface + écran du propriétaire) :
- `node --test tests/` : **41 tests** (disque : normalisation, noms, tri naturel, copies, renommage, limites, import atomique, enregistrement, relecture de données abîmées, quota refusé ; zip : CRC, aller-retour, binaire, **archive créée par nous validée par le vrai `zipfile` de Python**, **archive créée par Python relue par nous**, chemins dangereux, archives tronquées/abîmées, bombe de décompression, limites, chiffrement, doublons).
- `node tests/navigateur.mjs` : **30 vérifications** dans un vrai Chromium (nouveautés : exemple au premier lancement, dépliage et tri, clavier, double-clic, nouveau fichier par dialogue, noms invalides/déjà pris, F2 avec sélection hors extension, confirmation de suppression, import d'un vrai `.zip` (et de l'archive fausse), export (nom et contenu du `.zip` capturé), persistance après rechargement (IndexedDB), IndexedDB refusé).
- Vu sur l'écran du propriétaire dans un vrai Chromium : arbre, dialogue de saisie, confirmation de suppression.

**Défauts trouvés par ces tests et corrigés** : (1) `false?.dataset.chemin` faisait planter l'explorateur à l'affichage ; (2) des `await` au niveau du module retardaient le raccourci clavier tant que IndexedDB n'avait pas répondu : le disque se charge maintenant en parallèle (« Chargement du disque… ») ; (3) `getAll()` d'IndexedDB attendait un événement déjà passé : le chargement ne se terminait jamais ; (4) l'arbre était redessiné à chaque clic, ce qui cassait le double-clic : la sélection change maintenant sans redessin.

**Non fait / limites** : glisser-déposer d'un `.zip` ou de fichiers sur l'explorateur ; glisser-déposer pour déplacer dans l'arbre ; copier/coller ; dossiers dépliés non mémorisés après rechargement ; import de fichiers isolés (seulement `.zip`) ; taille et date des fichiers peu visibles (info-bulle de la taille seulement) ; un seul « projet » (la racine du disque) ; Firefox et Safari non essayés ; quota réel d'IndexedDB non mesuré (les 50 Mo sont une limite choisie). **Étape 3 (éditeur) non commencée.**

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
