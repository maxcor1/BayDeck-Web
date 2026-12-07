// `mktemp` comme GNU coreutils 9.12 : options et construction du nom. La création du fichier ou du dossier est faite par la commande (js/shell.js).
// (--help et --version : voir js/textes-gnu-aide.js.)

const LONGUES = { directory: 'd', 'dry-run': 'u', quiet: 'q', suffix: 'suffix', tmpdir: 'p' };
const CARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Lit les arguments de `mktemp`. Retourne `{ erreur, option? }` (`option` : une option inconnue, à écrire avec le message du terminal)
 * ou `{ dossier, sec, silence, repertoire (tmpdir demandé : null, '' = celui par défaut, ou un chemin), t, suffixe, modele }`.
 */
export function analyserOptionsMktemp(args) {
  const o = { dossier: false, sec: false, silence: false, tmpdir: null, t: false, suffixe: null, modele: null };
  const modeles = []; let fin = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { modeles.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...reste] = a.slice(2).split('=');
      const candidats = nom in LONGUES ? [nom] : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      if (nom === '' || candidats.length !== 1) return { erreur: `unrecognized option '${a}'`, option: a };
      const cle = LONGUES[candidats[0]];
      if (cle === 'suffix') { if (!reste.length) { if (args[i + 1] === undefined) return { erreur: `option '--suffix' requires an argument`, option: a }; o.suffixe = args[++i]; } else o.suffixe = reste.join('='); continue; }
      if (cle === 'p') { o.tmpdir = reste.length ? reste.join('=') : ''; continue; } // --tmpdir sans valeur : le dossier temporaire par défaut
      if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: a };
      if (cle === 'd') o.dossier = true; else if (cle === 'u') o.sec = true; else o.silence = true;
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k];
      if (c === 'd') o.dossier = true;
      else if (c === 'u') o.sec = true;
      else if (c === 'q') o.silence = true;
      else if (c === 't') o.t = true;
      else if (c === 'p') {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { erreur: "option requires an argument -- 'p'", option: '-p' };
        o.tmpdir = v; break;
      } else return { erreur: `invalid option -- '${c}'`, option: `-${c}` };
    }
  }
  if (modeles.length > 1) return { erreur: 'too many templates' };
  o.modele = modeles[0] ?? null;
  return o;
}

/**
 * Construit le nom à partir du modèle. `defaut` : le dossier temporaire (variable TMPDIR ou /tmp). `alea(n)` : n caractères au hasard.
 * Retourne `{ chemin, modele }` (tels qu'ils seront affichés : le nom choisi et le modèle complet) ou `{ erreur }`.
 */
export function construireNomTemporaire(o, defaut, alea) {
  const modele = o.modele ?? 'tmp.XXXXXXXXXX';
  const avecDossier = o.modele === null || o.t || o.tmpdir !== null;
  if (o.t && modele.includes('/')) return { erreur: `invalid template, ‘${modele}’, contains directory separator` };
  if (o.suffixe !== null && o.suffixe.includes('/')) return { erreur: `invalid suffix ‘${o.suffixe}’, contains directory separator` };
  if (o.suffixe !== null && !modele.endsWith('X')) return { erreur: `with --suffix, template ‘${modele}’ must end in X` };
  const dernier = modele.lastIndexOf('X');
  let debut = dernier;
  while (debut > 0 && modele[debut - 1] === 'X') debut--;
  if (dernier < 0 || dernier - debut + 1 < 3) return { erreur: `too few X's in template ‘${modele}’` };
  const nom = `${modele.slice(0, debut)}${alea(dernier - debut + 1)}${modele.slice(dernier + 1)}${o.suffixe ?? ''}`;
  if (!avecDossier) return { chemin: nom, modele: modele + (o.suffixe ?? '') };
  const dossier = (o.tmpdir !== null && o.tmpdir !== '' ? o.tmpdir : defaut).replace(/\/+$/, '');
  return { chemin: `${dossier}/${nom}`, modele: `${dossier}/${modele}${o.suffixe ?? ''}` };
}

/** `n` caractères au hasard parmi les 62 lettres et chiffres. */
export function caracteresAuHasard(n) {
  const octets = new Uint8Array(n); globalThis.crypto.getRandomValues(octets);
  return [...octets].map((b) => CARS[b % CARS.length]).join('');
}
