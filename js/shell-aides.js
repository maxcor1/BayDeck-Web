// Outils communs aux commandes du shell simulé : couleurs ANSI, lecture des options longues (« --ignore-case »),
// options à valeur répétable, messages d'erreur des algorithmes de texte. Aucune page web ici.

import { ErreurTexte } from './shell-texte.js';

/**
 * L'ordre des noms de fichiers (ls, jokers de bash, complétion) dans une langue comme en_US/fr_FR avec glibc : on compare d'abord les lettres et chiffres sans la
 * ponctuation ni la casse (« f-1 », « f1 », « file10 », « f.txt » donne f-1 f1 file10 f.txt), puis la ponctuation, puis les minuscules avant les majuscules.
 * Pas d'ordre « numérique » : f10 vient avant f2, comme en vrai (« ls -v » pour l'ordre naturel).
 */
export const comparerLocale = (a, b) => {
  const nu = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');
  return nu(a).localeCompare(nu(b), 'en') || a.localeCompare(b, 'en') || (a < b ? -1 : a > b ? 1 : 0);
};
/** L'ordre à utiliser selon LC_ALL, LC_COLLATE puis LANG : en locale « C » ou « POSIX » (y compris C.UTF-8), l'ordre des octets (majuscules d'abord, « .h » avant « a ») ; sinon celui d'une langue. */
export const comparateurNoms = (env) => (a, b) => {
  const loc = env.get('LC_ALL') || env.get('LC_COLLATE') || env.get('LANG') || '';
  return /^(C|POSIX)([.@]|$)/i.test(loc) ? (a < b ? -1 : a > b ? 1 : 0) : comparerLocale(a, b);
};

export const lignesDe = (t) => { const l = t.split('\n'); if (l.at(-1) === '') l.pop(); return l; };

/** `outils` : ceux que `creerShell` donne aux commandes (au moins `T`). */
export function creerAides(outils) {
  const { T } = outils;
  const C = (actif, code, t) => (actif ? `\u001b[${code}m${t}\u001b[0m` : t);
  const erreurTexte = (cmd, ctx, e) => {
    if (e instanceof ErreurTexte) {
      const m = T.erreursTexte[e.code] ?? e.code;
      ctx.err(T.erreurs.autre(cmd, typeof m === 'function' ? m(e.detail) : m));
    } else ctx.err(T.erreurs.autre(cmd, String(e?.message ?? e)));
    ctx.code = 2;
  };

  /** Remplace les options longues connues (« --ignore-case ») par leur forme courte ; `=nom` : option « spéciale » rendue à part. */
  function longues(cmd, args, table, ctx) {
    const sortie = []; const speciales = {};
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { sortie.push(...args.slice(k)); break; }
      if (!a.startsWith('--')) { sortie.push(a); continue; }
      const [nom, ...v] = a.slice(2).split('=');
      const valeur = v.length > 0 ? v.join('=') : undefined;
      const t = table[nom];
      if (t === undefined) { ctx.err(T.erreurs.option(cmd, a)); ctx.code = 2; return null; }
      if (t.startsWith('=')) speciales[t.slice(1)] = valeur ?? true;
      else if (valeur !== undefined) sortie.push(`-${t}`, valeur);
      else sortie.push(`-${t}`);
    }
    return { args: sortie, speciales };
  }

  /** Retire de `args` toutes les occurrences d'une option à valeur répétable (« -e a -e b », « -ka ») ; retourne { args, valeurs }. */
  function prendre(args, lettre) {
    const reste = []; const valeurs = [];
    const re = new RegExp(`^-([a-zA-Z]*)${lettre}(.*)$`);
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { reste.push(...args.slice(k)); break; }
      const m = a.startsWith('--') ? null : re.exec(a);
      if (!m) { reste.push(a); continue; }
      const v = m[2] !== '' ? m[2] : args[++k];
      if (v === undefined) { reste.push(a); continue; }
      valeurs.push(v);
      if (m[1] !== '') reste.push(`-${m[1]}`);
    }
    return { args: reste, valeurs };
  }

  const couleurActive = (speciales, ctx) => {
    const v = speciales.color;
    if (v === 'always' || v === 'yes' || v === 'force') return true;
    if (v === 'never' || v === 'no' || v === 'none') return false;
    return ctx.couleur === true; // « auto » (et, comme sur la plupart des systèmes, par défaut)
  };

  const nomsParCategorie = (nom, estDossier) => {
    if (estDossier) return '1;34';
    const ext = /\.([^.]+)$/.exec(nom)?.[1]?.toLowerCase();
    if (!ext) return null;
    if (['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'zst'].includes(ext)) return '1;31';
    if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'ico', 'avif'].includes(ext)) return '1;35';
    if (['mp3', 'wav', 'ogg', 'flac', 'mp4', 'mkv', 'webm', 'mov'].includes(ext)) return '0;36';
    if (['sh', 'bash'].includes(ext)) return '1;32';
    return null;
  };
  const colorierNom = (actif, nom, estDossier, genre = null) => { const c = actif ? (genre === 'lien' ? '1;36' : genre === 'orphelin' ? '40;31;01' : genre === 'exec' ? '1;32' : nomsParCategorie(nom, estDossier)) : null; return c ? `\u001b[${c}m${nom}\u001b[0m` : nom; };

  const comparerNoms = comparateurNoms(outils.env);

  return { C, lignesDe, longues, prendre, couleurActive, colorierNom, comparerNoms, erreurTexte };
}
