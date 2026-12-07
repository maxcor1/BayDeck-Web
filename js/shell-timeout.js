// `timeout` comme GNU coreutils 9.12 : lecture des arguments et de la durée. L'exécution est dans js/shell-interprete.js (elle a besoin de l'interpréteur).
// Non faits : --help, --version ; `-k` est lu et vérifié mais sans effet (la commande est arrêtée tout de suite, aucun signal ne peut être ignoré).

const LONGUES = { 'kill-after': 'k', 'foreground': 'foreground', 'preserve-status': 'preserve', 'signal': 's', 'verbose': 'v' };
const UNITES = { s: 1, m: 60, h: 3600, d: 86400 };

/** « 0.5 », « 2m », « 1.5h », « 1e1 », « inf » : la durée en secondes, ou `null` si ce n'en est pas une. */
export function dureeEnSecondes(texte) {
  const m = /^(inf(?:inity)?|[+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([smhd]?)$/i.exec(texte);
  if (!m) return null;
  const base = /^inf/i.test(m[1]) ? Infinity : Number(m[1]);
  return base * (m[2] ? UNITES[m[2].toLowerCase()] : 1);
}

/**
 * Lit les arguments de `timeout`. `numeroSignal(texte)` : le numéro d'un signal (« TERM », « SIGKILL », « 9 ») ou `null`.
 * Retourne `{ erreur, option?, aide }` (`erreur` vide : rien à dire sauf la ligne d'aide ; `aide` : ajouter la ligne « Try … --help ») ou
 * `{ duree, signal, kill, preserve, foreground, verbose, commande }`. Les options s'arrêtent au premier mot qui n'en est pas une.
 */
export function analyserOptionsTimeout(args, numeroSignal) {
  const o = { duree: 0, signal: 15, kill: null, preserve: false, foreground: false, verbose: false, commande: [] };
  const a = [...args]; let fin = false;
  const regler = (cle, v) => {
    if (cle === 's') { const n = numeroSignal(v); if (n === null) return `‘${v}’: invalid signal`; o.signal = n; return null; }
    const d = dureeEnSecondes(v);
    if (d === null) return `invalid time interval ‘${v}’`;
    o.kill = d; return null;
  };
  while (a.length > 0 && !fin && a[0][0] === '-' && a[0] !== '-') {
    const x = a.shift();
    if (x === '--') { fin = true; break; }
    if (x.startsWith('--')) {
      const [nom, ...reste] = x.slice(2).split('=');
      const candidats = nom in LONGUES ? [nom] : Object.keys(LONGUES).filter((n) => n.startsWith(nom));
      if (nom === '' || candidats.length !== 1) return { erreur: `unrecognized option '${x}'`, option: x, aide: true };
      const cle = LONGUES[candidats[0]];
      if (cle === 'k' || cle === 's') {
        const v = reste.length ? reste.join('=') : a.shift();
        if (v === undefined) return { erreur: `option '--${candidats[0]}' requires an argument`, option: x, aide: true };
        const e = regler(cle, v); if (e) return { erreur: e, aide: true };
      } else {
        if (reste.length) return { erreur: `option '--${candidats[0]}' doesn't allow an argument`, option: x, aide: true };
        if (cle === 'foreground') o.foreground = true; else if (cle === 'preserve') o.preserve = true; else o.verbose = true;
      }
      continue;
    }
    for (let k = 1; k < x.length; k++) {
      const c = x[k];
      if (c === 'v') o.verbose = true;
      else if (c === 'k' || c === 's') {
        const v = x.slice(k + 1) || a.shift();
        if (v === undefined) return { erreur: `option requires an argument -- '${c}'`, option: `-${c}`, aide: true };
        const e = regler(c, v); if (e) return { erreur: e, aide: true };
        break;
      } else return { erreur: `invalid option -- '${c}'`, option: `-${c}`, aide: true };
    }
  }
  if (a.length === 0) return { erreur: '', aide: true }; // « timeout » seul : seulement la ligne d'aide, comme GNU
  const brut = a.shift(); const d = dureeEnSecondes(brut);
  if (d === null) return { erreur: `invalid time interval ‘${brut}’`, aide: true };
  o.duree = d;
  if (a.length === 0) return { erreur: '', aide: true };
  o.commande = a;
  return o;
}
