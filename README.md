# DevStation web

DevStation dans le navigateur : l'espace de travail de la version lite de DevStation (fenêtres
déplaçables et redimensionnables, aimantation, bordures, trois thèmes, dispositions prêtes à
l'emploi), en HTML, CSS et JavaScript, **sans dépendance** et **sans serveur**. Tout reste dans ton
navigateur.

> **État : étape 2 sur 7** (voir `reprise.md`). L'explorateur et le disque virtuel (enregistré dans le navigateur,
> import et export en `.zip`) fonctionnent ; l'éditeur, les diagnostics, l'aperçu, le terminal simulé et Git
> arrivent aux étapes suivantes.

## Essayer

Les modules JavaScript ne se chargent pas depuis `file://` : servir le dossier, par exemple

```sh
./servir.sh                      # sert le dossier et ouvre le navigateur
# ou : python3 -m http.server 8000   puis http://localhost:8000
```

## Tests

```sh
node --test tests/              # logique pure : thèmes, dispositions, aimantation, réglages
node tests/navigateur.mjs       # comportement dans un vrai Chromium (sans interface)
```

## Licence

GPL-3.0 (voir `LICENSE`). Le code d'une application web est envoyé au navigateur de chaque
utilisateur : il est donc visible ; cette licence dit ce qu'on peut en faire.
