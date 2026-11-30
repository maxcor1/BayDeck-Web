// Les exemples proposés sur l'accueil quand il n'y a encore aucun projet.
export const EXEMPLES = {
  site: {
    nom: 'mon-site',
    fichiers: {
      'index.html': `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Mon site</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Bonjour !</h1>
  <p>Ma première page, dans DevStation IDE.</p>
  <script src="script.js"></script>
</body>
</html>
`,
      'style.css': `body {
  font-family: system-ui, sans-serif;
  margin: 2rem;
}
`,
      'script.js': `console.log('Bonjour depuis DevStation IDE');
`,
      'README.md': `# Mon site

Un petit projet d'exemple. Modifie-le, ou crée le tien.
`,
    },
  },
};

/** Crée un projet d'exemple (dans un dossier libre) et retourne son nom. */
export async function creerExemple(disque, id, nomLibre) {
  const exemple = EXEMPLES[id];
  const nom = nomLibre(disque, exemple.nom);
  for (const [fichier, texte] of Object.entries(exemple.fichiers)) await disque.ecrire(`/${nom}/${fichier}`, texte);
  return nom;
}
