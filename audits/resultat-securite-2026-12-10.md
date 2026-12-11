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

## Le reste des anciens points (« fait le reste », même jour)

Chaque point a d'abord été **mesuré** ; seuls les vrais défauts ont été corrigés.

| Point | Mesure avant | Décision |
|---|---|---|
| B (pages d'aperçu avec des milliers de balises) | 12 000 balises de ressources : 6,5 s | **Corrigé** : recherche de la balise fermante et application des remplacements en une passe (`js/apercu.js`) ; 0,4 s |
| C (coloration) | `**a ` répété sur 300 Ko : **160 s** (Markdown) ; HTML jusqu'à 0,6 s, autres langages < 0,3 s | **Corrigé** pour Markdown : un élément en ligne plus long que 600 caractères n'est plus coloré (1,1 s au pire) ; plafond de 300 000 caractères conservé |
| (nouveau) diagnostics Ruby | 9,4 s sur une ligne de `if (` répétés | **Corrigé** (on ne relit que les 40 caractères qui précèdent) ; 0,14 s. Les 50 autres analyseurs restent sous 1,4 s à 300 Ko |
| E (même fichier manquant cité 4 000 fois) | 4 000 messages dans la console | **Corrigé** : un message par fichier et par page |
| I (jokers) | `a*a*a*a*a*a*a*a*b` sur 200 noms de 240 caractères : **plus de 60 s** ; `${v//*a*a*b/x}` sur 3 000 caractères : 50 s | **Corrigé** : `js/motif-lineaire.js` (test sans expression régulière, une reprise par étoile) pour les jokers de noms, `case`, `[[ == ]]`, `find -name` ; 23 ms. La substitution `${v//…}` a en plus un budget de travail (arrêt avec message, 3,6 s au pire) |
| J (`sleep` et Ctrl+C) | non mesuré | **Vérifié** par une vérification du navigateur (`sleep 600`, Ctrl+C, le terminal répond) |
| M (dossiers parents créés en douce) | `tar -cf nope/a.tar`, `zip nope/a.zip`, `split f nope/x` créaient `nope/` | **Corrigé** : ils échouent comme les vrais outils. `mkdir -p` et `install -D` créent toujours les parents (c'est leur rôle) ; `touch`, `cp`, `mv`, `>`, `tee`, `ln`, `dd` échouaient déjà |
| N (`cp -r` à moitié fait) | disque presque plein : 12 fichiers sur 20 copiés | **Corrigé** : la place est vérifiée avant de copier (tout ou rien) |
| O (`mv` sur un fichier existant) | « supprimer puis renommer » : l'ancien fichier était perdu si le renommage échouait | **Corrigé** : l'ancien fichier est mis de côté, puis supprimé seulement après le déplacement réussi (et remis en place en cas d'échec) |
| P (3 000 notifications pour `cp -r`) | `cp -r` 3 031, `chmod -R` 3 031, `find -delete` 3 000 | **Corrigé** : les commandes qui modifient beaucoup de fichiers s'exécutent dans un groupe (1 notification, 1 enregistrement) ; pas `sleep`, `read`… qui peuvent durer |
| R (sortie totale d'une commande) | 200 × `seq 1 100000` : coupé à 1 000 000 de caractères, code 1, 98 ms | **Rien à faire** : déjà borné |
| V | non identifiable (pas dans l'ancien rapport) | **Non traité** |
| X (`java\tscript:` dans un `href`) | les `javascript:` restent dans la page d'aperçu | **Sans danger** : la page d'aperçu exécute déjà les scripts du projet, dans un cadre sans accès à l'IDE ; aucune élévation possible |
| K (le terminal agit sur tout le disque, ex. `rm -rf /*`) | — | **Choix de conception laissé au propriétaire** ; non modifié |

**Vérifié le lendemain (11 décembre 2026, dans Chromium)** :
- Mémoire et temps du Worker `node` : `new Array(1e9).fill(1)`, `'x'.repeat(2**29)`, `new ArrayBuffer(4 Go)`, une fuite sans fin (`push` de tableaux de 1e6), `while (true) {}` et 5 millions de `console.log` : **la page de l'IDE reste réactive (2 à 19 ms)** dans chaque cas, Ctrl + C arrête la commande et le terminal répond ensuite. Le Worker est dans un processus de cadre isolé, son épuisement ne touche pas l'IDE.
- Fenêtres surgissantes (`allow-popups`) : 50 appels à `window.open` sans geste de l'utilisateur n'ouvrent **aucune** fenêtre (Chromium les refuse) ; avec un geste, la fenêtre reste dans le bac à sable (pas de `allow-popups-to-escape-sandbox`).
- Quota IndexedDB : le disque virtuel est plafonné à 50 Mo (`LIMITES.octetsTotal`), très en dessous du quota du navigateur ; l'import d'un zip refuse le total décompressé trop gros et s'arrête dès qu'un fichier dépasse sa taille annoncée (bombe de décompression).

**Décision du propriétaire sur K (11 décembre 2026)** : le terminal reste tel quel (il agit sur tout le disque virtuel). Rien à changer.

**Git sur le réseau, dépôts et serveurs hostiles (11 décembre 2026)** : 23 dépôts piégés fabriqués à la main (objets Git bruts) et servis par le vrai `git http-backend`, clonés avec la vraie couche Git de l'IDE ; un second disque (`/autre/secret.txt`) sert de témoin.
- **Noms qui sortent du dossier** (`..`, `.`, `a\..\b`, `..\evil`, `C:\evil`), **`.git` / `.Git` / `.GIT` / `git~1` dans l'arbre** (écrasement de la configuration ou ajout d'un hook), **nul dans un nom** : tous **refusés par la bibliothèque** (« unsafe character sequences »). Rien n'est écrit hors de `/clone`, le témoin est intact, et **le clone refusé ne laisse rien** (le dossier est supprimé).
- **Noms avec inversion du sens d'écriture, avec retour à la ligne, de 5 000 caractères, 200 niveaux de dossiers, 60 000 fichiers** : refusés par les limites du disque virtuel, clone annulé proprement (60 000 fichiers : 21 s de travail avant le refus).
- **Liens symboliques** : le disque n'en gère pas dans un dépôt cloné, le clone est refusé (voir « limites » ci-dessous).
- **Noms comme `__proto__`, `constructor`, `toString`** : acceptés et sans effet (aucune pollution d'objet ; le disque les traite comme des noms ordinaires). Un `.gitmodules` pointant vers un autre serveur et un sous-module (160000) sont clonés sans rien déclencher (aucun sous-module n'est récupéré).
- **Serveur qui redirige** (302 vers un autre hôte) après avoir demandé un jeton : **le jeton n'est pas renvoyé** à l'autre hôte (requête reçue sans `Authorization`).
- **Réponse sans fin** (octets à l'infini) : la mémoire se stabilise (environ 150 Mo après 20 s).
Test automatique ajouté : `tests/git-hostile.test.js` (9 dépôts piégés, vérifie qu'aucun clone ne laisse de trace ni n'écrit hors du dossier).

**Les trois limites, corrigées le même jour (« corrige tout »)** :
1. **Bombe de décompression** : `js/git-paquet.js` vérifie le paquet reçu AVANT de le confier à la bibliothèque : lecture de la taille annoncée de chaque objet, décompte des octets réellement produits (décompresseur qui ne garde rien, arrêté dès que la taille annoncée est dépassée), taille du résultat de chaque delta, plafond par objet (taille maximale d'un fichier du disque + 1 Mo), plafond total (5 fois le disque) et nombre d'objets. Une réponse de plus de 128 Mo est refusée. Résultat sur le dépôt piégé de 400 Mo : **refusé en 0,8 s avec 85 Mo de mémoire (avant : 8 s et 1,7 Go)**. Vérifié aussi sur des paquets faits par le vrai `git pack-objects` (avec deltas) : acceptés. (Un garde sur `DecompressionStream` essayé d'abord ne suffisait pas : la bibliothèque décompresse le paquet par un autre chemin, en flux.)
2. **Délai et annulation** : sans aucun octet reçu pendant 60 s, la requête est interrompue (« le serveur ne répond plus depuis 60 secondes ») ; Ctrl + C dans le terminal interrompt aussitôt un `git clone / fetch / pull / push`. Le clone interrompu ne laisse rien.
3. **Messages et liens symboliques** : les refus s'expliquent (« dépôt refusé : il contient un chemin dangereux », « données bien trop grosses », etc., en français et en anglais) au lieu du texte anglais de la bibliothèque. Les liens symboliques d'un dépôt sont maintenant gérés : un lien dont la cible reste dans le projet est un vrai lien ; un lien vers un chemin absolu ou qui sort du projet devient un simple fichier contenant le texte de la cible (comme Git avec `core.symlinks=false`), si bien qu'un dépôt piégé ne peut pas faire pointer un fichier vers un autre projet. Le dépôt cloné reste « propre » pour Git.
Tests ajoutés : `tests/git-paquet.test.js` (5), `tests/git-hostile.test.js` (3 : refus, liens, délai et annulation).

**`push` vers un serveur hostile (essayé ensuite)** : serveur qui ne répond jamais (abandon après le délai, « delai »), erreur 500 (« http »), fausse réponse de succès (refusée par la bibliothèque), **réponse sans fin** : elle faisait monter la mémoire à plus de 1 Go en 20 s sans jamais s'arrêter (le délai ne joue pas tant que des octets arrivent) ; **corrigé** : toute réponse qui n'est pas un paquet est coupée à 32 Mo (`tropGros`), un paquet à 128 Mo. Dans tous les cas les commits locaux restent intacts. Test ajouté : réponse sans fin au clone (`tests/git-hostile.test.js`).
