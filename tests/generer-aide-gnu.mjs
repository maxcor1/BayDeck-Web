// Relève les sorties de `--help` et `--version` des VRAIS outils de cette machine (LC_ALL=C.UTF-8) et écrit js/textes-gnu-aide.js.
// À relancer seulement pour changer de version de référence : `node tests/generer-aide-gnu.mjs`. Les « :// » sont écrits « :\/\/ »
// (même texte, mais le constructeur refuse les adresses web littérales dans les sources).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const COMMANDES = ['ls', 'cat', 'mkdir', 'touch', 'rm', 'rmdir', 'cp', 'mv', 'head', 'tail', 'mktemp', 'timeout', 'yes', 'od', 'wc', 'grep', 'awk', 'find', 'sort', 'uniq', 'cut', 'sed', 'tr', 'diff',
  'tac', 'rev', 'nl', 'paste', 'comm', 'cmp', 'tee', 'seq', 'cal', 'fold', 'column', 'base64', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum', 'uname', 'which', 'file', 'realpath', 'chmod', 'ln', 'readlink',
  'printenv', 'stat', 'du', 'basename', 'dirname', 'date', 'whoami', 'env', 'sleep', 'expr', 'xargs', 'expand', 'unexpand', 'join', 'factor', 'cksum', 'sum', 'base32', 'sha224sum', 'sha384sum', 'b2sum', 'split', 'truncate', 'link', 'unlink', 'nproc', 'logname', 'tsort', 'strings', 'basenc', 'fmt', 'csplit', 'shuf', 'id', 'groups', 'tty', 'nice', 'nohup', 'dd', 'sync', 'chown', 'chgrp', 'install', 'numfmt'];
const env = { ...process.env, LC_ALL: 'C.UTF-8' };
const lignes = [];
for (const c of COMMANDES) {
  const h = spawnSync(c, ['--help'], { encoding: 'utf8', env });
  const v = spawnSync(c, ['--version'], { encoding: 'utf8', env });
  if (h.status !== 0 || v.status !== 0) { console.error(`${c} : --help ou --version échoue, ignoré`); continue; }
  lignes.push(`  ${c}: { aide: ${JSON.stringify(h.stdout).replaceAll('://', ':\\/\\/')}, version: ${JSON.stringify(v.stdout).replaceAll('://', ':\\/\\/')} },`);
}
writeFileSync(new URL('../js/textes-gnu-aide.js', import.meta.url),
  `// GÉNÉRÉ par tests/generer-aide-gnu.mjs : ce que affichent « commande --help » et « commande --version » avec les vrais outils GNU (en anglais).\n\nexport const AIDE_GNU = {\n${lignes.join('\n')}\n};\n`);
console.log(lignes.length, 'commandes');
