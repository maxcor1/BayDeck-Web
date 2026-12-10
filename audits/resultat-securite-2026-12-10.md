# Audit de sécurité complet de la version web, 10 décembre 2026

Audit fait **sans modifier le code de l'application** (lecture du code, mesures en Node, essais dans un vrai Chromium avec des projets
volontairement piégés). Version auditée : `main` au commit `ba9b592`. Les scénarios ci-dessous se rejouent à la main ; les scripts
d'essai étaient dans le dossier temporaire de la session (non conservés dans le dépôt). **Rien n'a été corrigé** : les corrections sont à décider.

## Ce qui tient (vérifié)

- **Aucun script de l'IDE ne s'exécute à partir d'un projet** : fichiers, dossiers et projet nommés `<img src=x onerror=…>`, `"><svg onload=…>`,
  `'><script>…</script>` ; contenus piégés ; adresse `#projet/<html>` ; réglages falsifiés dans `localStorage` (dont `__proto__` et
  `constructor.prototype`) : accueil, explorateur, onglets de l'éditeur, terminal (`ls -la`, `tree`, `find`, `grep`, `cat`, `git init/status`, `stat`) :
  aucun gestionnaire `on…`, aucune image `x`, `window.__pwn` jamais défini, aucune pollution de prototype.
- **Aperçu isolé** : une page de projet piégée ne peut lire ni `parent.document`, ni `top.location`, ni `localStorage`/`indexedDB`/`cookie`
  (toutes `SecurityError`), son origine est `null` ; ses faux messages (`<img…>` en texte, `javascript:`, `../../../autre/secret.txt`,
  lien de 1 Mo, message de 50 Mo) sont affichés comme texte ou ignorés, sans exécution ni lecture hors du projet.
- **`node fichier.js` isolé du réseau** : depuis le script, `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `importScripts`, `new Worker(url)`,
  `import(url)` sont tous bloqués ; `EventSource` se crée mais **aucune requête n'est arrivée** à un serveur espion local (0 sur 9 essais) ;
  `indexedDB` : `SecurityError`, `localStorage` absent, origine `null`.
- Aucune ressource externe chargée par la page ; liens du terminal limités à `http(s)` avec `noopener noreferrer` ; téléchargements par `<a download>` ;
  bibliothèque Git : empreintes SHA-256 conformes à `vendor/LISEZMOI.md` ; jetons Git gardés en mémoire seulement ; aucune exécution automatique à
  l'ouverture d'un projet (aucun `.bashrc` ou équivalent lu). Import `.zip` : chemins dangereux refusés, bombes limitées (tests existants).

## Défauts constatés, par gravité

1. **Une page d'aperçu hostile gèle tout l'onglet de l'IDE** (déni de service ; confirmé, mesuré). Une page qui envoie des messages en boucle
   à `parent` pendant 1 s : l'IDE met **46 s** à répondre après coup (messages `console`) et **plus de 120 s sans jamais répondre** (messages `erreur`,
   qui rouvrent aussi la console à chaque fois). La console garde bien 500 messages au plus, mais **aucune limite de débit** n'existe dans
   `surMessage` (`js/apercu-ui.js`, ancien point D). Conséquence : perte des modifications non enregistrées si on ferme l'onglet gelé ; pas de fuite de données.
   Correctif possible : ignorer au-delà de N messages par intervalle et par cadre, et regrouper le dessin (une fois par image).
2. **`node fichier.js` voit et modifie TOUS les projets, alors que le message affiché dit le contraire** (confirmé). Un script du projet `t` a lu
   `/autre/secret.txt`, créé `/autre/ECRIT-PAR-T.txt` et supprimé `/autre/secret.txt`, alors que l'avertissement dit « il ne voit que les fichiers du
   projet ». Cause : la copie envoyée au script est tout le disque (`disque.tout()` dans `js/shell-commande-node.js`) et les écritures rendues
   sont appliquées sans limite de projet. Même nature : `rm -rf /*` dans le terminal vise tout le disque (ancien point K, non traité). Le script
   ne sort pas de l'IDE, mais un projet importé peut détruire ou lire les autres si l'utilisateur lance `node` dessus. Correctif possible :
   ne copier que le projet courant et refuser les écritures hors de lui, ou corriger le texte (décision du propriétaire).
3. **Expressions régulières à retour arrière catastrophique dans `grep`** (confirmé en Node : aucune réponse en 25 s, et dans Chromium :
   onglet sans réponse pendant plus de 70 s, Ctrl+C sans effet car le calcul est d'un seul bloc). Exemples : `grep -E "(a+)+$" f`, `grep -E "(a*)*b" f`,
   `grep "\(a*\)*b" f` sur une ligne de 100 `a` (ancien point G). Un script de shell d'un projet importé peut le déclencher. Non testé dans le navigateur
   : `sed -e :a -e "s/a/aa/;ta"` (aussi sans réponse en Node ; un vrai `sed` boucle aussi, mais ici il bloquerait l'onglet).
4. **Aucune politique de sécurité de contenu (CSP) sur la page de l'IDE** (ancien point W). Tous les essais d'injection ont échoué, donc ce n'est pas
   une faille aujourd'hui ; c'est la seule protection de repli qui manque si une insertion non échappée apparaissait un jour. Un fichier unique
   avec script en ligne demande des empreintes (`sha256-…`) dans la règle ; à étudier avant de promettre.
5. **U+202E (inversion du sens d'écriture) accepté dans les noms de fichiers** (confirmé : `touch $'a‮b'`, ancien point U) : un nom peut s'afficher
   à l'envers dans l'explorateur et le terminal (usurpation d'extension). Pas d'exécution possible dans un disque virtuel.

## Anciens points de `resultat-securite-apercu-terminal.md` revérifiés aujourd'hui

- Corrigés ou non reproduits : F (jokers : `*a*a*…*b` sur 4 000 fichiers en 140 ms), H (`cut -f 1-99999999` : 49 ms), Q (`echo "\$HOME"` affiche bien `$HOME`),
  `echo {1..100000000}`, `{a,b}` × 20, `seq 1 1e8 | wc -l`, `yes | head`, `dd … count=4000`, `head -c 2G /dev/zero`, fonction récursive, bombe-fourche `:(){ :|:& };:`,
  `awk "BEGIN{while(1);}"`, `2 ** 99999999` : tous terminent vite ou sont refusés proprement ; `while true; do :; done` et `while true; do echo x; done` : **Ctrl+C
  fonctionne**, la page reste réactive ; doublement d'une chaîne 40 fois : « Invalid string length » affiché, pas de plantage.
- Toujours vrais : G (point 3 ci-dessus), D (point 1), K (point 2), U (point 5), W (point 4).
- **Non revérifiés** : B, C, E, I (autres tailles), J, M, N, O, P, R, V, X.

## Ce qui n'a PAS été vérifié

- Chromium seulement (la règle de sécurité du Worker de `node` et le comportement du bac à sable peuvent différer dans Firefox et Safari).
- Mode fichier unique `file://` rejoué pour l'audit : non (seul le mode par serveur local l'a été).
- Git réseau (serveur relais hostile, jeton), `fetch`/`pull` : lecture du code seulement.
- Épuisement de mémoire dans le Worker de `node` (`new Array(1e9)`), fenêtres ouvertes par la page d'aperçu (`allow-popups`), quota IndexedDB,
  import `.zip` avec des archives fabriquées autrement que par les tests existants, accessibilité, plusieurs onglets de l'IDE ouverts en même temps.


## Corrections faites le même jour (« corrige tout »)

Chaque correction a ses tests (4 132 tests de logique ; 173 vérifications dans Chromium, en mode sources ET en fichier unique, 0 échec) ;
les scénarios de l'audit ont été rejoués sur le code corrigé.

1. **Aperçu inondé** : `js/limite-debit.js` (seau à jetons : 600 messages de départ, puis 300 par seconde) ; au-delà, les messages sont ignorés ; après
   3 000 messages ignorés la page est ARRÊTÉE (son cadre est retiré, « Recharger » en remet un) ; le défilement de la console est regroupé par image.
   Mesures : 46 s → de 0,3 à 1 s (messages `console`), plus de 120 s → de 1 à 3,4 s (messages `erreur`) ; une boucle infinie de messages ne gèle plus rien.
   Reste le coût de réception des messages par le navigateur lui-même (quelques secondes pour des centaines de milliers de messages).
2. **`node` confiné au projet** : le script ne reçoit que la copie de SON projet (celui où se trouve le terminal) ; ses écritures hors du projet, y compris à travers un
   lien symbolique, sont refusées (« écriture refusée : en dehors du projet », code 1) ; le message d'avertissement est maintenant exact. **Non traité** : le
   terminal lui-même (`rm -rf /*`, `cd ..`) agit toujours sur tout le disque, comme un vrai shell : décision de conception du propriétaire, point K de l'ancien audit.
3. **Expressions régulières dangereuses** : `js/regex-sure.js` refuse (avec un message clair, code 2) une répétition illimitée dans une répétition (`(a+)+`, `(\w+\s*)*`)
   et des alternatives qui commencent pareil (`(a|ab)+`), dans `grep`, `grep -P`, `sed`, `awk`, `[[ =~ ]]` et `expr`. **Faux positifs assumés** : `([a-z]+ )*` est refusé
   alors que sûr ; une suite de plusieurs `.*` (temps polynomial) n'est pas repérée. Les boucles `sed` qui font grossir le texte s'arrêtent (travail borné).
4. **CSP** : **non faite, et ne peut pas l'être proprement aujourd'hui** : les cadres d'aperçu (`srcdoc`) héritent de la règle de la page qui les contient, ce qui
   bloquerait les scripts en ligne, les styles et les images des projets ; les passer en URL `data:` limiterait la taille des pages à environ 2 Mo. À la place,
   `tests/surface-injection.test.js` fige la liste des 40 endroits où du texte devient du HTML ou du code (tous relus : icônes, textes de l'interface ou texte échappé) et
   **échoue dès qu'un endroit s'ajoute** ; il vérifie aussi qu'`index.html` n'a ni ressource externe ni gestionnaire en ligne.
5. **U+202A à U+202E et U+2066 à U+2069** refusés dans les NOUVEAUX noms (fichier, dossier, lien, renommage, copie, import) ; un nom déjà enregistré reste
   lisible, renommable et supprimable ; les marques U+200E / U+200F (hébreu, arabe) restent permises.
6. `vendor/LISEZMOI.md` : « DevStation IDE » devient « BayDeck IDE » (les empreintes SHA-256 des fichiers de la bibliothèque n'ont pas changé).

**Rejoué après correction** : noms et contenus piégés (aucune exécution), aperçu hostile (aucune lecture hors cadre, console bornée à 500 messages), script `node` hostile
(aucune requête sortante, ne voit que son projet : `readdirSync('/')` donne le seul projet ; `/autre/secret.txt` intact, rien créé dans `/autre`).
À noter : la page d'aperçu peut toujours contacter Internet (une requête `fetch` vers un serveur local est arrivée) : c'est voulu, un aperçu doit pouvoir charger des images ou des
bibliothèques externes ; elle reste sans accès à l'IDE.
