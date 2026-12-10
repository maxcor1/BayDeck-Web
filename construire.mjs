// Fabrique `devstation-web.html` : la page, le style et tout le JavaScript dans UN SEUL fichier, qui
// s'ouvre d'un double-clic (les modules séparés sont bloqués par les navigateurs depuis file://).
//
// Méthode : chaque module devient une fonction qui retourne ses exports ; `import` devient un appel.
// Aucune dépendance, aucun réseau. Usage :
//   node construire.mjs              écrit devstation-web.html
//   node construire.mjs --verifier   échoue si le fichier écrit n'est plus à jour (utilisé par les tests)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.dirname(fileURLToPath(import.meta.url));
const lire = (p) => fs.readFileSync(path.join(racine, p), 'utf8');

/** Résout « ./x.js » demandé depuis `depuis` (ex. « js/main.js ») en « js/x.js ». */
const resoudre = (depuis, cible) => path.posix.normalize(path.posix.join(path.posix.dirname(depuis), cible));

function convertirModule(id) {
  let code = lire(id);
  // import { a, b as c } from './x.js';   (éventuellement sur plusieurs lignes)
  code = code.replace(/^import\s+\{([\s\S]*?)\}\s+from\s+'([^']+)';?[ \t]*$/gm, (_, noms, cible) => {
    const liste = noms.split(',').map((n) => n.trim()).filter(Boolean)
      .map((n) => n.replace(/^(\S+)\s+as\s+(\S+)$/, '$1: $2'));
    return `const { ${liste.join(', ')} } = __m('${resoudre(id, cible)}');`;
  });
  if (/^import\s/m.test(code)) throw new Error(`${id} : forme d'import non gérée par le constructeur`);
  const exports = [];
  code = code.replace(/^export\s+((?:async\s+)?function\*?|class|const|let)\s+([A-Za-z_$][\w$]*)/gm, (_, genre, nom) => {
    exports.push(nom);
    return `${genre} ${nom}`;
  });
  if (/^export\s/m.test(code)) throw new Error(`${id} : forme d'export non gérée par le constructeur`);
  if (/\bimport\s*\(|import\.meta/.test(code)) throw new Error(`${id} : import dynamique ou import.meta non gérés`);
  return `__defs['${id}'] = () => {\n${code.trimEnd()}\nreturn { ${exports.join(', ')} };\n};`;
}

/** Les modules dans l'ordre : on part de main.js et on suit les « import ». */
function modulesDe(entree) {
  const vus = new Set();
  const ordre = [];
  const visiter = (id) => {
    if (vus.has(id)) return;
    vus.add(id);
    for (const m of lire(id).matchAll(/from\s+'(\.[^']+)'/g)) visiter(resoudre(id, m[1]));
    ordre.push(id);
  };
  visiter(entree);
  return ordre;
}

export function construire() {
  const modules = modulesDe('js/main.js');
  const js = [
    "const __defs = {};",
    "const __cache = {};",
    "function __m(id) { if (!(id in __cache)) __cache[id] = __defs[id](); return __cache[id]; }",
    ...modules.map(convertirModule),
    "__m('js/main.js');",
  ].join('\n')
    // Dans une balise <script>, « </script » la ferme et « <!-- » change la lecture de la page par le navigateur :
    // on les protège (la valeur d'une chaîne ou d'une expression régulière est la même avec l'antislash).
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
  const css = lire('css/style.css');
  if (/<\/style/i.test(css)) throw new Error('le CSS contient </style');
  const icone = `data:image/png;base64,${fs.readFileSync(path.join(racine, 'icones/devstation.png')).toString('base64')}`;
  let html = lire('index.html');
  const remplacer = (motif, par) => {
    if (!motif.test(html)) throw new Error(`motif introuvable dans index.html : ${motif}`);
    html = html.replace(motif, () => par);
  };
  remplacer(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icone}" type="image/png">`);
  remplacer(/<link rel="stylesheet" href="css\/style\.css">/, `<style>\n${css}</style>`);
  // L'avertissement « il faut servir la page » n'a plus lieu d'être : ce fichier marche depuis file://.
  remplacer(/\s*<script>\s*\/\/ Ouverte en double-cliquant[\s\S]*?<\/script>/, '');
  // La bibliothèque Git (copiée dans vendor/) est embarquée comme TEXTE, exécuté seulement à la première utilisation de Git.
  const embarquer = (id, fichier) => {
    const code = lire(fichier).replace(/<\/script/gi, '<\\/script');
    return `<script type="text/plain" id="${id}">\n${code}\n</script>\n`;
  };
  const vendor = embarquer('vendor-buffer', 'vendor/buffer.js') + embarquer('vendor-git', 'vendor/isomorphic-git.min.js') + embarquer('vendor-git-http', 'vendor/isomorphic-git-http-web.js');
  remplacer(/<script type="module" src="js\/main\.js"><\/script>/, `${vendor}<script type="module">\n${js}\n</script>`);
  // (Le commentaire vient APRÈS le doctype : avant, certains navigateurs passeraient en mode de compatibilité.)
  return html.replace(/^<!doctype html>\n/i, '<!doctype html>\n<!-- Fichier généré par construire.mjs : ne pas modifier à la main. -->\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sortie = path.join(racine, 'devstation-web.html');
  const neuf = construire();
  if (process.argv.includes('--verifier')) {
    const actuel = fs.existsSync(sortie) ? fs.readFileSync(sortie, 'utf8') : '';
    if (actuel !== neuf) {
      console.error('devstation-web.html n’est plus à jour : lance « node construire.mjs ».');
      process.exit(1);
    }
    console.log('devstation-web.html est à jour.');
  } else {
    fs.writeFileSync(sortie, neuf);
    console.log(`devstation-web.html écrit (${(Buffer.byteLength(neuf) / 1024).toFixed(0)} Ko).`);
  }
}
