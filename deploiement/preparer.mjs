// Prépare le dossier à publier : `node deploiement/preparer.mjs [dossier]` (par défaut `deploiement/site/`, ignoré par Git).
// Contenu : la page unique (`index.html`, qui contient tout : style, code, polices, logo), les en-têtes (`_headers`) et `robots.txt`.
// Reconstruit d'abord la page (`node construire.mjs`) pour qu'elle ne soit jamais en retard sur les sources.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sortie = path.resolve(process.argv[2] ?? path.join(racine, 'deploiement', 'site'));
execFileSync(process.execPath, [path.join(racine, 'construire.mjs')], { cwd: racine, stdio: 'ignore' });
fs.mkdirSync(sortie, { recursive: true });
fs.copyFileSync(path.join(racine, 'baydeck-web.html'), path.join(sortie, 'index.html'));
fs.copyFileSync(path.join(racine, 'deploiement', '_headers'), path.join(sortie, '_headers'));
fs.writeFileSync(path.join(sortie, 'robots.txt'), 'User-agent: *\nAllow: /\n');
console.log(`Prêt : ${sortie} (${fs.readdirSync(sortie).join(', ')}) — ${Math.round(fs.statSync(path.join(sortie, 'index.html')).size / 1024)} Ko`);
