// Fabrique js/logo-donnees.js (le logo en base64, pour que le fichier unique reste autonome) à partir de icones/logo.png.
// À relancer si icones/logo.png change : node tests/generer-logo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const png = fs.readFileSync(path.join(racine, 'icones/logo.png'));
const sortie = `// Généré par tests/generer-logo.mjs à partir de icones/logo.png : ne pas modifier à la main.
export const LOGO_PNG = 'data:image/png;base64,${png.toString('base64')}';
`;
fs.writeFileSync(path.join(racine, 'js/logo-donnees.js'), sortie);
console.log(`js/logo-donnees.js écrit (${png.length} octets de PNG)`);
