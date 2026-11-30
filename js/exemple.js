// Le petit projet créé au premier lancement, pour qu'il y ait quelque chose à explorer.
export const PROJET_EXEMPLE = {
  '/mon-site/index.html': `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Mon site</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Bonjour !</h1>
  <p>Ma première page, dans DevStation web.</p>
  <script src="script.js"></script>
</body>
</html>
`,
  '/mon-site/style.css': `body {
  font-family: system-ui, sans-serif;
  margin: 2rem;
}
`,
  '/mon-site/script.js': `console.log('Bonjour depuis DevStation web');
`,
  '/mon-site/README.md': `# Mon site

Un petit projet d'exemple. Modifie-le, ou supprime-le et crée le tien.
`,
};

/** Crée le projet d'exemple une seule fois (le drapeau évite de le recréer après une suppression volontaire). */
export async function creerExempleSiPremiereFois(disque, stockage = globalThis.localStorage) {
  const CLE = 'devstation-web:exemple-cree';
  let deja = false;
  try { deja = stockage?.getItem(CLE) === '1'; } catch { /* stockage refusé */ }
  // Sans enregistrement possible, le disque repart vide à chaque visite : on remet l'exemple.
  if ((deja && disque.persistant) || disque.nombre() > 0) return false;
  for (const [chemin, texte] of Object.entries(PROJET_EXEMPLE)) await disque.ecrire(chemin, texte);
  try { stockage?.setItem(CLE, '1'); } catch { /* sans importance */ }
  return true;
}
