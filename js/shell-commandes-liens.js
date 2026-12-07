// Les commandes des droits et des liens : chmod, ln, readlink, realpath (comme GNU coreutils 9.12). Les décisions de lecture des arguments sont
// dans cette fonction ; les droits eux-mêmes (calcul d'un mode) sont dans shell-chmod.js ; le disque (droits, liens) dans disque.js.
// Messages : ceux de GNU (en anglais) passés par T.erreurs.autre, qui ajoute « commande : » devant.

import { analyserMode, appliquerMode, droitsTexte, modeOctal } from './shell-chmod.js';
import { nomDe, parent, ErreurDisque } from './disque.js';

/** Un nom entre apostrophes comme `quoteaf` de GNU : 'nom', une apostrophe dedans devient '\''. */
export const citerNom = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
/** Un nom entre guillemets typographiques (le `quote` de GNU en UTF-8) : ‘nom’. */
const citerTypo = (s) => `‘${s}’`;
const TRY = (cmd) => `Try '${cmd} --help' for more information.`;

/** Les options longues d'une commande avec leurs abréviations : retourne la clé ou null (inconnue ou ambiguë). */
function longue(table, nom) {
  if (nom in table) return nom;
  const c = Object.keys(table).filter((k) => k.startsWith(nom));
  return nom !== '' && c.length === 1 ? c[0] : null;
}

/** Le texte du lien de `lien` vers `cible` (chemins absolus) : « ../a/b ». */
function cheminRelatif(cible, lien) {
  const a = cible.split('/').filter(Boolean); const b = parent(lien).split('/').filter(Boolean);
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  const r = [...b.slice(k).map(() => '..'), ...a.slice(k)].join('/');
  return r === '' ? '.' : r;
}

export function creerCommandesLiens(o) {
  const { T, chemin, existe, type, disque, masque } = o;
  const err = (ctx, cmd, m) => ctx.err(T.erreurs.autre(cmd, m));
  const lstat = (c) => { try { return disque.infoLien(c); } catch { return null; } };
  const texteDe = (e) => (e instanceof ErreurDisque ? ({ existe: 'File exists', introuvable: 'No such file or directory', fichier: 'Not a directory', dossier: 'Is a directory', refuse: 'Permission denied', boucle: 'Too many levels of symbolic links', 'lien-dossier': 'hard link not allowed for directory' }[e.code] ?? e.message) : String(e?.message ?? e));

  // ===================================================================================================== chmod
  const LONGUES_CHMOD = { recursive: 'R', changes: 'c', silent: 'f', quiet: 'f', verbose: 'v', reference: 'ref', 'preserve-root': 'pr', 'no-preserve-root': 'npr' };
  async function chmod(ctx) {
    const args = [...ctx.args]; const opt = { R: false, c: false, f: false, v: false, ref: null };
    const aide = () => { ctx.err(TRY('chmod')); ctx.code = 1; };
    while (args.length > 0 && args[0].length > 1 && args[0][0] === '-') {
      const a = args[0];
      if (a === '--') { args.shift(); break; }
      if (!a.startsWith('--') && 'rwxXstugoa,+=01234567'.includes(a[1])) break; // « chmod -w f » : « -w » est un mode
      args.shift();
      if (a.startsWith('--')) {
        const [nom, ...reste] = a.slice(2).split('=');
        const cle = longue(LONGUES_CHMOD, nom);
        if (cle === null) { err(ctx, 'chmod', nom !== '' && Object.keys(LONGUES_CHMOD).filter((k) => k.startsWith(nom)).length > 1 ? `option '${a}' is ambiguous` : `unrecognized option '${a}'`); return aide(); }
        const k = LONGUES_CHMOD[cle];
        if (k === 'ref') {
          const v = reste.length ? reste.join('=') : args.shift();
          if (v === undefined) { err(ctx, 'chmod', `option '--reference' requires an argument`); return aide(); }
          opt.ref = v;
        } else if (reste.length) { err(ctx, 'chmod', `option '--${cle}' doesn't allow an argument`); return aide(); } else if (k in opt) opt[k] = true;
        continue;
      }
      for (const ch of a.slice(1)) {
        if ('Rcfv'.includes(ch)) opt[ch] = true;
        else { err(ctx, 'chmod', `invalid option -- '${ch}'`); return aide(); }
      }
    }
    let clauses = null; let modeTexte = null;
    if (opt.ref === null) {
      if (args.length === 0) { err(ctx, 'chmod', 'missing operand'); return aide(); }
      modeTexte = args.shift();
      clauses = analyserMode(modeTexte);
      if (args.length === 0) { err(ctx, 'chmod', `missing operand after ${citerTypo(modeTexte)}`); return aide(); }
      if (clauses === null) { err(ctx, 'chmod', `invalid mode: ${citerTypo(modeTexte)}`); return aide(); }
    } else {
      if (args.length === 0) { err(ctx, 'chmod', 'missing operand'); return aide(); }
      if (!existe(chemin(opt.ref))) { err(ctx, 'chmod', `failed to get attributes of ${citerNom(opt.ref)}: No such file or directory`); ctx.code = 1; return; }
    }
    const modeRef = opt.ref === null ? null : disque.mode(chemin(opt.ref));
    const ligne = (m) => `${modeOctal(m)} (${droitsTexte(m)})`;
    const traiter = async (nom, c) => {
      try {
        const reel = disque.cheminReel(c);
        const ancien = disque.mode(reel); const dossier = type(reel) === 'dossier';
        const nouveau = modeRef ?? appliquerMode(clauses, ancien, dossier, masque());
        if (nouveau !== ancien) await disque.definirMode(reel, nouveau);
        if (opt.v || (opt.c && nouveau !== ancien)) ctx.out(nouveau === ancien ? `mode of ${citerNom(nom)} retained as ${ligne(ancien)}\n` : `mode of ${citerNom(nom)} changed from ${ligne(ancien)} to ${ligne(nouveau)}\n`);
        if (opt.R && dossier) {
          for (const e of disque.lister(reel).sort((a, b) => (a.nom < b.nom ? -1 : 1))) {
            if (e.lien) continue; // dans un dossier, les liens symboliques ne sont ni suivis ni changés
            await traiter(nom.endsWith('/') ? `${nom}${e.nom}` : `${nom}/${e.nom}`, e.chemin);
          }
        }
      } catch (e) { if (!opt.f) err(ctx, 'chmod', `changing permissions of ${citerNom(nom)}: ${texteDe(e)}`); ctx.code = 1; }
    };
    for (const arg of args) {
      const c = chemin(arg);
      const i = lstat(c);
      if (i === null) { if (!opt.f) err(ctx, 'chmod', `cannot access ${citerNom(arg)}: No such file or directory`); ctx.code = 1; continue; }
      if (i.lien && !existe(c)) { if (!opt.f) err(ctx, 'chmod', `cannot operate on dangling symlink ${citerNom(arg)}`); ctx.code = 1; continue; }
      await traiter(arg, c);
    }
  }

  // ===================================================================================================== ln
  const LONGUES_LN = { symbolic: 's', force: 'f', 'no-dereference': 'n', verbose: 'v', 'no-target-directory': 'T', relative: 'r', 'target-directory': 't', interactive: 'i', logical: 'L', physical: 'P', directory: 'd' };
  async function ln(ctx) {
    const args = [...ctx.args]; const opt = { s: false, f: false, n: false, v: false, T: false, r: false, t: null, i: false, d: false };
    const operandes = []; let fin = false;
    const aide = () => { ctx.err(TRY('ln')); ctx.code = 1; };
    while (args.length > 0) {
      const a = args.shift();
      if (fin || a === '-' || a[0] !== '-') { operandes.push(a); continue; }
      if (a === '--') { fin = true; continue; }
      if (a.startsWith('--')) {
        const [nom, ...reste] = a.slice(2).split('=');
        const cle = longue(LONGUES_LN, nom);
        if (cle === null) { err(ctx, 'ln', `unrecognized option '${a}'`); return aide(); }
        const k = LONGUES_LN[cle];
        if (k === 't') {
          const v = reste.length ? reste.join('=') : args.shift();
          if (v === undefined) { err(ctx, 'ln', `option '--target-directory' requires an argument`); return aide(); }
          opt.t = v;
        } else if (reste.length) { err(ctx, 'ln', `option '--${cle}' doesn't allow an argument`); return aide(); } else if (k in opt) opt[k] = true;
        continue;
      }
      for (let q = 1; q < a.length; q++) {
        const ch = a[q];
        if ('sfnvTrdiFLP'.includes(ch)) { if (ch in opt) opt[ch] = true; else if (ch === 'F') opt.d = true; } else if (ch === 't') {
          const v = a.slice(q + 1) || args.shift();
          if (v === undefined) { err(ctx, 'ln', "option requires an argument -- 't'"); return aide(); }
          opt.t = v; break;
        } else { err(ctx, 'ln', `invalid option -- '${ch}'`); return aide(); }
      }
    }
    let sources; let dossierDest = null; let nomLien = null;
    if (opt.t !== null && opt.T) { err(ctx, 'ln', 'cannot combine --target-directory (-t) and --no-target-directory (-T)'); return aide(); }
    const estDossierDest = (x) => { const c = chemin(x); const i = lstat(c); if (i === null) return false; if (i.lien && opt.n) return false; return type(c) === 'dossier'; };
    if (opt.t !== null) {
      if (operandes.length === 0) { err(ctx, 'ln', 'missing file operand'); return aide(); }
      if (lstat(chemin(opt.t)) === null) { err(ctx, 'ln', `failed to access ${citerNom(opt.t)}: No such file or directory`); ctx.code = 1; return; }
      if (!estDossierDest(opt.t)) { err(ctx, 'ln', `target ${citerNom(opt.t)} is not a directory`); ctx.code = 1; return; }
      sources = operandes; dossierDest = opt.t;
    } else if (operandes.length === 0) { err(ctx, 'ln', 'missing file operand'); return aide(); } else if (operandes.length === 1) {
      if (opt.T) { err(ctx, 'ln', `missing destination file operand after ${citerNom(operandes[0])}`); return aide(); }
      sources = operandes; dossierDest = '.';
    } else if (opt.T) {
      if (operandes.length > 2) { err(ctx, 'ln', `extra operand ${citerNom(operandes[2])}`); return aide(); }
      sources = [operandes[0]]; nomLien = operandes[1];
    } else if (estDossierDest(operandes.at(-1))) { sources = operandes.slice(0, -1); dossierDest = operandes.at(-1); } else if (operandes.length === 2) { sources = [operandes[0]]; nomLien = operandes[1]; } else { err(ctx, 'ln', lstat(chemin(operandes.at(-1))) === null ? `target ${citerNom(operandes.at(-1))}: No such file or directory` : `target ${citerNom(operandes.at(-1))} is not a directory`); ctx.code = 1; return; }

    for (const source of sources) {
      const nom = nomLien ?? `${dossierDest === '.' ? '.' : (dossierDest.replace(/\/+$/, '') || '')}/${nomDe(source.replace(/\/+$/, '') || '/')}`.replace(/^\/\//, '/');
      const c = chemin(nom); const cs = chemin(source);
      const genre = opt.s ? 'symbolic' : 'hard';
      const echec = (m) => { err(ctx, 'ln', `failed to create ${genre} link ${citerNom(nom)}${opt.s || m === 'File exists' ? '' : ` => ${citerNom(source)}`}: ${m}`); ctx.code = 1; }; // GNU : « => source » sauf pour « File exists »
      try {
        if (!opt.s) {
          const i = lstat(cs);
          if (i === null) { err(ctx, 'ln', `failed to access ${citerNom(source)}: No such file or directory`); ctx.code = 1; continue; }
          if (i.type === 'dossier') { err(ctx, 'ln', `${source}: hard link not allowed for directory`); ctx.code = 1; continue; }
          if (!existe(parent(c)) && parent(c) !== '/') { echec('No such file or directory'); continue; }
          if (type(parent(c)) !== 'dossier') { echec('Not a directory'); continue; }
          const l = lstat(c);
          if (opt.f && l !== null && !l.lien && disque.cheminReel(cs) === disque.cheminReel(c)) { err(ctx, 'ln', `${citerNom(nom)} and ${citerNom(source)} are the same file`); ctx.code = 1; continue; }
        }
        if (opt.s) {
          if (!existe(parent(c)) && parent(c) !== '/') { echec('No such file or directory'); continue; }
          if (type(parent(c)) !== 'dossier') { echec('Not a directory'); continue; }
        }
        const existant = lstat(c);
        if (existant !== null) {
          if (!opt.f) { echec('File exists'); continue; }
          if (existant.type === 'dossier' && !existant.lien) { echec('File exists'); continue; }
          await disque.supprimer(c);
        }
        if (opt.s) await disque.creerLien(opt.r ? cheminRelatif(cs, c) : source, c);
        else await disque.creerLienDur(cs, c);
        if (opt.v) ctx.out(`${citerNom(nom)} ${opt.s ? '->' : '=>'} ${citerNom(opt.s && opt.r ? cheminRelatif(cs, c) : source)}\n`);
      } catch (e) { echec(texteDe(e)); }
    }
  }

  // ===================================================================================================== readlink
  const LONGUES_READLINK = { canonicalize: 'f', 'canonicalize-existing': 'e', 'canonicalize-missing': 'm', 'no-newline': 'n', quiet: 'q', silent: 's', verbose: 'v', zero: 'z' };
  function readlink(ctx) {
    const args = [...ctx.args]; const opt = { f: false, e: false, m: false, n: false, v: false, z: false }; const fichiers = []; let fin = false;
    const aide = () => { ctx.err(TRY('readlink')); ctx.code = 1; };
    for (const a of args) {
      if (fin || a === '-' || a[0] !== '-') { fichiers.push(a); continue; }
      if (a === '--') { fin = true; continue; }
      if (a.startsWith('--')) {
        const cle = longue(LONGUES_READLINK, a.slice(2));
        if (cle === null) { err(ctx, 'readlink', `unrecognized option '${a}'`); return aide(); }
        const k = LONGUES_READLINK[cle]; if (k in opt) opt[k] = true; else if (k === 'q' || k === 's') opt.v = false;
        continue;
      }
      for (const ch of a.slice(1)) {
        if ('femnvz'.includes(ch)) opt[ch] = true; else if (ch === 'q' || ch === 's') opt.v = false;
        else { err(ctx, 'readlink', `invalid option -- '${ch}'`); return aide(); }
      }
    }
    if (fichiers.length === 0) { err(ctx, 'readlink', 'missing operand'); return aide(); }
    if (fichiers.length > 1 && opt.n) opt.n = false; // « -n » est ignoré avec plusieurs noms
    const fin_ = opt.z ? '\0' : '\n';
    for (const f of fichiers) {
      const c = chemin(f);
      let texte = null;
      if (opt.f || opt.e || opt.m) {
        try {
          const r = disque.cheminReel(c);
          const manque = !(r === '/' || existe(r));
          if ((opt.e && manque) || (opt.f && !opt.e && manque && !existe(parent(r)))) texte = null; else if (!opt.m && !opt.e && type(parent(r)) !== 'dossier' && r !== '/') texte = null; else texte = r;
        } catch { texte = null; }
        if (texte === null && opt.v) err(ctx, 'readlink', `${f}: No such file or directory`);
      } else {
        const i = lstat(c);
        if (i === null) { if (opt.v) err(ctx, 'readlink', `${f}: No such file or directory`); } else if (!i.lien) { if (opt.v) err(ctx, 'readlink', `${f}: Invalid argument`); } else texte = i.cible;
      }
      if (texte === null) { ctx.code = 1; continue; }
      ctx.out(opt.n ? texte : `${texte}${fin_}`);
    }
  }

  // ===================================================================================================== realpath
  const LONGUES_REALPATH = { 'canonicalize-existing': 'e', 'canonicalize-missing': 'm', 'no-symlinks': 's', quiet: 'q', strip: 's', zero: 'z', 'relative-to': 'rel', 'relative-base': 'base', logical: 'L', physical: 'P' };
  function realpath(ctx) {
    const args = [...ctx.args]; const opt = { e: false, m: false, s: false, q: false, z: false, rel: null, base: null }; const fichiers = []; let fin = false;
    const aide = () => { ctx.err(TRY('realpath')); ctx.code = 1; };
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (fin || a === '-' || a[0] !== '-') { fichiers.push(a); continue; }
      if (a === '--') { fin = true; continue; }
      if (a.startsWith('--')) {
        const [nom, ...reste] = a.slice(2).split('=');
        const cle = longue(LONGUES_REALPATH, nom);
        if (cle === null) { err(ctx, 'realpath', `unrecognized option '${a}'`); return aide(); }
        const kk = LONGUES_REALPATH[cle];
        if (kk === 'rel' || kk === 'base') {
          const v = reste.length ? reste.join('=') : args[++k];
          if (v === undefined) { err(ctx, 'realpath', `option '--${cle}' requires an argument`); return aide(); }
          opt[kk] = v;
        } else if (kk in opt) opt[kk] = true;
        continue;
      }
      for (const ch of a.slice(1)) {
        if ('emsqzLP'.includes(ch)) { if (ch in opt) opt[ch] = true; } else { err(ctx, 'realpath', `invalid option -- '${ch}'`); return aide(); }
      }
    }
    if (fichiers.length === 0) { err(ctx, 'realpath', 'missing operand'); return aide(); }
    const fin_ = opt.z ? '\0' : '\n';
    for (const f of fichiers) {
      const c = chemin(f);
      let r;
      try { r = opt.s ? c : disque.cheminReel(c); } catch (e) { if (!opt.q) err(ctx, 'realpath', `${f}: ${texteDe(e)}`); ctx.code = 1; continue; }
      const manque = !(r === '/' || existe(r));
      if (!opt.m && ((opt.e && manque) || (!opt.e && manque && !existe(parent(r))))) { if (!opt.q) err(ctx, 'realpath', `${f}: No such file or directory`); ctx.code = 1; continue; }
      if (opt.rel !== null) r = cheminRelatif(r, `${chemin(opt.rel).replace(/\/$/, '')}/x`);
      ctx.out(`${r}${fin_}`);
    }
  }

  return { chmod, ln, readlink, realpath };
}
