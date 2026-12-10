// Fabrique js/police-donnees.js (la police du nom en base64, pour que le fichier unique reste autonome) à partir de polices/MarqueTitre-latin.woff2.
// À relancer si la police change : node tests/generer-police.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const police = fs.readFileSync(path.join(racine, 'polices/MarqueTitre-latin.woff2'));
const sortie = `// Généré par tests/generer-police.mjs à partir de polices/MarqueTitre-latin.woff2 : ne pas modifier à la main.
// Police Audiowide (SIL OFL 1.1) réduite au latin et renommée « Marque Titre » : voir polices/LISEZ-MOI.md.
export const POLICE_MARQUE_WOFF2 = 'data:font/woff2;base64,${police.toString('base64')}';
`;
fs.writeFileSync(path.join(racine, 'js/police-donnees.js'), sortie);
console.log(`js/police-donnees.js écrit (${police.length} octets de WOFF2)`);
