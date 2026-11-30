# Audit de sécurité : aperçu et terminal (à relancer)

Interrompu le 30 novembre 2026 pour économiser les jetons ; **aucun résultat n'a été reçu**. Pour le relancer : demander à Claude
« relance l'audit de sécurité décrit dans `audits/audit-securite-apercu-terminal.md` avec un sous-agent (lecture seule) », ou lui donner
le texte ci-dessous comme consigne d'un sous-agent. Le premier audit (diagnostics) a été traité (voir `tests/diagnostics-regressions.test.js`).

## Consigne (lecture seule : ne modifier aucun fichier du dépôt ; scripts d'essai dans /tmp uniquement)

Audit de SÉCURITÉ et de ROBUSTESSE de deux modules (HTML/CSS/JS sans dépendances, modules ES). Tout le contenu des projets de
l'utilisateur est du code NON FIABLE pour l'IDE (un projet importé d'un .zip peut être hostile). Ne lance ni navigateur ni
`node tests/navigateur.mjs` ; `node --test tests/apercu.test.js tests/shell.test.js` est permis.

A) APERÇU : `js/apercu.js` (page autonome fabriquée à partir du disque virtuel : insère CSS/JS/images, injecte un script d'exécution
qui relaie console/erreurs, intercepte les liens, simule fetch) et `js/apercu-ui.js` (iframe `sandbox="allow-scripts allow-forms
allow-modals allow-popups"` SANS allow-same-origin, `srcdoc`, écouteur `message`). Questions : (1) sortie du bac à sable, accès au
localStorage/IndexedDB de l'IDE, à `parent`/`top` ? (2) messages `postMessage` validés (source, forme, tailles) ? injection HTML
(textContent partout ?) ou déni de service (flot de messages, énormes textes) ? (3) `construirePage` : injection par noms de
fichiers ou contenu (`</script>`, `<!--`, guillemets d'attributs, U+2028/2029, `</style>`, données JSON embarquées) ; chemins
`..` ou absolus ; `@import` circulaire, très gros fichiers, bombes ; (4) liens `javascript:`, `data:`, `blob:`, `target`/`rel`.

B) TERMINAL SIMULÉ : `js/shell.js` (analyse de ligne + commandes sur le disque virtuel `js/disque.js`) et `js/terminal-ui.js`.
Questions : (1) sortie du disque, noms invalides, écrasement/destruction involontaires (`rm -rf /`, mv/cp vers soi-même,
redirection sur un dossier, `..`) ; (2) entrées pathologiques : lignes de 1 Mo, 100 000 jokers, `*/*/*/*…` sur un grand disque
(explosion combinatoire), motifs grep catastrophiques, `find`/`ls -R`/`tree` sur 5 000 fichiers, sorties énormes ; (3) sortie
toujours insérée par textContent ? (4) noms de commandes `constructor`, `__proto__`, `toString` (table des commandes, `Object.hasOwn`) ;
(5) commandes qui modifient le disque : notifications et atomicité.

Méthode : lire le code, puis scripts Node qui importent les modules (voir `tests/shell.test.js` pour monter un shell, `tests/apercu.test.js`
pour construire une page) et mesurer les temps. `rm` seulement dans /tmp, chemins complets, jamais de `*`.
Rapport : français, ~60 lignes, faits vérifiés uniquement, classés par gravité (isolation > déni de service > perte de données >
robustesse), avec scénario minimal, cause, correctif en une phrase, et ce qui n'a PAS pu être vérifié.
