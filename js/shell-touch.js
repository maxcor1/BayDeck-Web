// `touch` comme GNU coreutils 9.12 : lecture des options (-a -m -c -h -f, -d, -t, -r et leurs noms longs) et des dates (-d : voir lireDate ; -t [[CC]YY]MMJJhhmm[.ss]).
// Pas de date d'accès dans le disque simulé : `-a` seul ne change rien, tout le reste fixe la date de modification.

const LONGUES = { 'no-create': 'c', date: 'd', reference: 'r', time: 'time', 'no-dereference': 'h' };

/** « [[CC]YY]MMJJhhmm[.ss] » → Date locale, ou `null`. Un an sur 2 chiffres : 69 à 99 → 19xx, 00 à 68 → 20xx. */
export function lireStampTouch(texte, maintenant) {
  const m = /^(\d{8}|\d{10}|\d{12})(?:\.(\d{2}))?$/.exec(texte);
  if (!m) return null;
  const c = m[1]; const sec = m[2] === undefined ? 0 : Number(m[2]);
  let an = maintenant.getFullYear(); let reste = c;
  if (c.length === 10) { const y = Number(c.slice(0, 2)); an = y >= 69 ? 1900 + y : 2000 + y; reste = c.slice(2); } else if (c.length === 12) { an = Number(c.slice(0, 4)); reste = c.slice(4); }
  const [mo, j, h, mi] = [0, 2, 4, 6].map((k) => Number(reste.slice(k, k + 2)));
  if (mo < 1 || mo > 12 || j < 1 || j > 31 || h > 23 || mi > 59 || sec > 61) return null;
  const d = new Date(an, mo - 1, j, h, mi, Math.min(sec, 59));
  return d.getMonth() === mo - 1 ? d : null;
}

/**
 * Lit les arguments de `touch`. Retourne `{ erreur, option?, aide? }` ou `{ acces, modif, creer, suivre, date (texte), stamp, ref, fichiers }`.
 * (`aide` : ajouter la ligne « Try 'touch --help' for more information. ».)
 */
export function analyserOptionsTouch(args) {
  const o = { acces: false, modif: false, creer: true, suivre: true, date: null, stamp: null, ref: null, fichiers: [] };
  let fin = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (fin || a === '-' || a[0] !== '-') { o.fichiers.push(a); continue; }
    if (a === '--') { fin = true; continue; }
    if (a.startsWith('--')) {
      const [nom, ...reste] = a.slice(2).split('=');
      const candidats = nom in LONGUES ? [nom] : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      if (nom === '' || candidats.length !== 1) return { erreur: `unrecognized option '${a}'`, option: a, aide: true };
      const cle = LONGUES[candidats[0]];
      if (cle === 'd' || cle === 'r' || cle === 'time') {
        const v = reste.length ? reste.join('=') : args[++i];
        if (v === undefined) return { erreur: `option '--${candidats[0]}' requires an argument`, option: a, aide: true };
        if (cle === 'd') o.date = v; else if (cle === 'r') o.ref = v;
        else if (['atime', 'access', 'use'].includes(v)) o.acces = true; else if (['mtime', 'modify'].includes(v)) o.modif = true;
        else return { erreur: `invalid argument ‘${v}’ for ‘--time’\nValid arguments are:\n  - ‘atime’, ‘access’, ‘use’\n  - ‘mtime’, ‘modify’`, aide: true };
        continue;
      }
      if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: a, aide: true };
      if (cle === 'c') o.creer = false; else if (cle === 'h') o.suivre = false;
      continue;
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k];
      if (c === 'a') o.acces = true; else if (c === 'm') o.modif = true; else if (c === 'c') o.creer = false; else if (c === 'h') o.suivre = false; else if (c === 'f') continue;
      else if (c === 'd' || c === 't' || c === 'r') {
        const v = a.slice(k + 1) || args[++i];
        if (v === undefined) return { erreur: `option requires an argument -- '${c}'`, option: `-${c}`, aide: true };
        if (c === 'd') o.date = v; else if (c === 't') o.stamp = v; else o.ref = v;
        break;
      } else return { erreur: `invalid option -- '${c}'`, option: `-${c}`, aide: true };
    }
  }
  return o;
}
