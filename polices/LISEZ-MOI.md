# Police du nom (Marque Titre)

`MarqueTitre-latin.woff2` est la police **Audiowide** (Brian J. Bonislawsky, Astigmatic), licence **SIL Open Font License 1.1** (`OFL-Audiowide.txt`), réduite aux caractères latins (U+0020-007E, U+00A0-00FF, guillemets et tirets typographiques, points de suspension) : 13 Ko.

Comme c'est une **version modifiée** et que la licence réserve le nom « Audiowide », la police interne est **renommée « Marque Titre »** (copyright et licence conservés dans le fichier). Elle sert uniquement au nom dans les en-têtes (voir `js/marque.js`).

Elle est embarquée en base64 dans `js/police-donnees.js` (fichier généré : `node tests/generer-police.mjs`) pour que le fichier unique reste autonome.

Refaire le fichier depuis la police d'origine (Pillow n'est pas nécessaire ; il faut `fonttools` et `brotli`, dans un environnement virtuel) :
`python3 tests/fabriquer-police.py <Audiowide-Regular.ttf> polices/MarqueTitre-latin.woff2`
