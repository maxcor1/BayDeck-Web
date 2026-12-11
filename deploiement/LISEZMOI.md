# Mettre BayDeck en ligne

BayDeck est **un seul fichier** (`baydeck-web.html`) : pas de serveur à écrire, pas de base de données. Mettre en ligne = publier ce fichier.

```sh
node deploiement/preparer.mjs        # crée deploiement/site/ : index.html (la page), _headers (en-têtes), robots.txt
```

## 1. HTTPS obligatoire

Sans HTTPS, les navigateurs désactivent plusieurs fonctions dont BayDeck dépend (stockage persistant, presse-papiers, certaines API). Tous les
hébergeurs ci-dessous le fournissent gratuitement.

## 2. En-têtes de sécurité

Le fichier `_headers` (Netlify, Cloudflare Pages) ou `nginx.conf` (exemple) envoie :

| En-tête | Pourquoi |
|---|---|
| `Content-Security-Policy: frame-ancestors 'none'` + `X-Frame-Options: DENY` | personne ne peut mettre BayDeck dans un cadre sur son site (détournement de clics) |
| `X-Content-Type-Options: nosniff` | le navigateur ne devine pas le type des fichiers |
| `Referrer-Policy: no-referrer` | l'adresse de l'IDE n'est pas envoyée aux sites que l'aperçu contacte |
| `Cross-Origin-Opener-Policy: same-origin` | une fenêtre ouverte depuis l'aperçu n'a aucun lien avec l'IDE |

**Pourquoi pas de règle `Content-Security-Policy` complète ?** Les cadres d'aperçu héritent de la règle de la page : une règle stricte bloquerait les scripts,
styles et images **de tes projets**. Voir `audits/resultat-securite-2026-12-10.md`. Les en-têtes ci-dessus ont été vérifiés : série complète de tests dans Chromium et
essai dans Firefox, avec `EN_TETES=1`.

**GitHub Pages ne permet pas d'envoyer d'en-têtes** : la page marche, mais sans cette protection. Préférer Cloudflare Pages, Netlify ou ton propre serveur.
`Strict-Transport-Security` (forcer HTTPS) est à ajouter chez l'hébergeur une fois sûr de rester en HTTPS (voir `en-tetes.mjs`).

## 3. Après chaque mise à jour

`node deploiement/preparer.mjs`, puis publier `deploiement/site/`. Les données des utilisateurs (IndexedDB) ne sont pas touchées : les anciens enregistrements
se relisent (test `tests/persistance.test.js`). Un utilisateur qui a déjà la page ouverte garde l'ancienne version jusqu'à ce qu'il la recharge.

## 4. Ce qu'il faut savoir avant d'ouvrir au public

- **Le code des projets des utilisateurs s'exécute chez eux** (`node fichier.js`, aperçu) dans des cadres isolés : testé (audit du 10 décembre 2026), mais ce sont leurs pages.
- **Git sur le réseau** : sans relais (« proxy CORS »), un navigateur ne peut pas cloner depuis GitHub. Il n'y en a aucun par défaut. Si tu en fournis un, **il voit les dépôts et les
  jetons d'accès** : il faut l'annoncer clairement. Les dépôts d'exercice marchent sans relais.
- **Confidentialité** : rien n'est envoyé, aucun compteur. Voir `README.md`.
- **Navigateurs** : Chromium et Firefox vérifiés ; Safari non.
- **Nom** : vérifier que « BayDeck » est libre (domaine, marque) avant de publier.
