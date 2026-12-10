// Commandes d'archives du shell simulé : gzip, gunzip, zcat, tar, zip, unzip. Les formats viennent de archives.js (gzip, tar) et de zip.js
// (zip) ; ici : les options, les messages et le lien avec le disque virtuel. Les tubes ne transportent que du texte : une sortie ou une
// entrée binaire (`gzip -c`, `tar -cf -`, `tar -xf -`) est refusée avec un message qui dit de passer par un fichier.
// Pas pris en charge : bzip2, xz, zstd, chiffrement du zip, liens et fichiers spéciaux dans un tar.

import { gzip, gunzip, infoGzip, estGzip, creerTar, lireTar, ErreurArchive } from './archives.js';
import { creerZip, lireZip } from './zip.js';
import { globVersRegex } from './shell-interprete.js';
import { decoderBrut } from './texte.js';
import { LIMITES } from './disque.js';

const pad2 = (n) => String(n).padStart(2, '0');
const dateCourte = (ms) => { const d = new Date(ms || 0); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`; };
const droits = (mode, dossier) => {
  const m = mode & 0o777;
  return (dossier ? 'd' : '-') + [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001].map((b, k) => (m & b ? 'rwx'[k % 3] : '-')).join('');
};
const sansBarreFinale = (n) => n.replace(/\/+$/, '');

export function creerCommandesArchives(o) {
  const { T, chemin, existe, type, lireOctets, disque, erreurDisque, sousFichiers } = o;
  const A = T.archives;

  // ---------------------------------------------------------------------------------------------- outils communs
  const erreur = (ctx, cmd, msg) => ctx.err(T.erreurs.autre(cmd, msg));
  const decrire = (ctx, cmd, e, arg) => {
    if (e instanceof ErreurArchive) { erreur(ctx, cmd, `${arg} : ${A.erreurs[e.code]?.(e.detail) ?? e.code}`.replace(/^ : /, '')); ctx.code = Math.max(ctx.code, cmd === 'tar' ? 2 : 1); } else erreurDisque(cmd, ctx, e, arg);
  };
  /** Les octets d'un fichier donné en argument, ou null (message écrit). */
  function octetsDe(cmd, arg, ctx) {
    const c = chemin(arg);
    if (!existe(c)) { ctx.err(T.erreurs.introuvable(cmd, arg)); ctx.code = Math.max(ctx.code, cmd === 'tar' ? 2 : 1); return null; }
    if (type(c) === 'dossier') { ctx.err(T.erreurs.estDossier(cmd, arg)); ctx.code = Math.max(ctx.code, cmd === 'tar' ? 2 : 1); return null; }
    return lireOctets(c);
  }
  /** Un texte pour la sortie standard à partir d'octets ; null (message écrit) si c'est du binaire. */
  function texteOuRefus(cmd, octets, nom, ctx) {
    const lu = decoderBrut(octets, LIMITES.octetsTotal);
    if (lu.binaire) { erreur(ctx, cmd, `${nom} : ${A.binaireSortie}`); ctx.code = Math.max(ctx.code, cmd === 'tar' ? 2 : 1); return null; }
    return lu.texte;
  }
  const regexExclusion = (motifs) => motifs.map((m) => globVersRegex(m));
  /** Un nom est exclu si le motif correspond au nom entier, à une fin de nom (après un « / ») ou à un début de nom. */
  function exclu(nom, regs) {
    if (regs.length === 0) return false;
    const n = sansBarreFinale(nom);
    const morceaux = n.split('/');
    const candidats = [n];
    for (let i = 1; i < morceaux.length; i++) candidats.push(morceaux.slice(i).join('/'));
    for (let i = 1; i < morceaux.length; i++) candidats.push(morceaux.slice(0, i).join('/'));
    return regs.some((re) => candidats.some((c) => re.test(c)));
  }
  /** Les entrées à archiver pour `arg` : le fichier ou le dossier avec tout son contenu (`recursif`). */
  function rassembler(arg, nom, recursif, regs, rejet) {
    const c = chemin(arg);
    const sortie = [];
    const info = disque.info(c);
    if (exclu(nom, regs)) return sortie;
    if (info.type === 'dossier') {
      sortie.push({ chemin: sansBarreFinale(nom), type: 'dossier', contenu: null, modifie: info.modifie, source: c });
      if (recursif) {
        for (const e of sousFichiers(c)) {
          const n = `${sansBarreFinale(nom)}/${e.chemin.slice(c.length + 1)}`;
          if (exclu(n, regs)) continue;
          if (rejet?.(e.chemin)) continue;
          sortie.push({ chemin: n, type: e.type, contenu: e.type === 'fichier' ? e.contenu : null, modifie: e.modifie, source: e.chemin });
        }
      }
    } else sortie.push({ chemin: nom, type: 'fichier', contenu: lireOctets(c), modifie: info.modifie, source: c });
    return sortie;
  }

  // ------------------------------------------------------------------------------------------------------- gzip
  const SUFFIXES = [['.tgz', '.tar'], ['.taz', '.tar'], ['.gz', ''], ['.z', ''], ['.Z', ''], ['-gz', ''], ['-z', ''], ['_z', '']];
  const pourcent = (avant, apres) => (avant === 0 ? '0.0' : ((1 - apres / avant) * 100).toFixed(1));

  async function gzipCommun(ctx, nomCmd, { decompresser = false, versSortie = false } = {}) {
    let force = false; let garder = false; let verbeux = false; let lister = false; let tester = false; let recursif = false; let silence = false;
    const fichiers = [];
    let finOptions = false;
    for (const a of ctx.args) {
      if (finOptions || a === '-' || !a.startsWith('-')) { fichiers.push(a); continue; }
      if (a === '--') { finOptions = true; continue; }
      if (a.startsWith('--')) {
        const longues = { '--decompress': () => { decompresser = true; }, '--uncompress': () => { decompresser = true; }, '--stdout': () => { versSortie = true; }, '--to-stdout': () => { versSortie = true; }, '--keep': () => { garder = true; }, '--force': () => { force = true; }, '--verbose': () => { verbeux = true; }, '--list': () => { lister = true; }, '--test': () => { tester = true; }, '--recursive': () => { recursif = true; }, '--quiet': () => { silence = true; }, '--fast': () => {}, '--best': () => {}, '--no-name': () => {}, '--name': () => {} };
        if (!longues[a]) { ctx.err(T.erreurs.option(nomCmd, a)); ctx.code = 1; return; }
        longues[a](); continue;
      }
      for (const f of a.slice(1)) {
        if (f === 'd') decompresser = true; else if (f === 'c') versSortie = true; else if (f === 'k') garder = true; else if (f === 'f') force = true;
        else if (f === 'v') verbeux = true; else if (f === 'l') lister = true; else if (f === 't') tester = true; else if (f === 'r') recursif = true; else if (f === 'q') silence = true;
        else if (/[1-9nN]/.test(f)) { /* niveau et noms : sans effet ici */ } else { ctx.err(T.erreurs.option(nomCmd, `-${f}`)); ctx.code = 1; return; }
      }
    }
    if (fichiers.length === 0) { erreur(ctx, nomCmd, A.entreeBinaire); ctx.code = 1; return; }
    if (versSortie && !decompresser && !lister && !tester) { erreur(ctx, nomCmd, A.sortieBinaire); ctx.code = 1; return; }
    const alerte = (m) => { if (!silence) erreur(ctx, nomCmd, m); };
    const total = { c: 0, u: 0 };
    let nombre = 0;

    const liste = [];
    for (const f of fichiers) {
      const c = chemin(f);
      if (!existe(c)) { ctx.err(T.erreurs.introuvable(nomCmd, f)); ctx.code = Math.max(ctx.code, 1); continue; }
      if (type(c) === 'dossier') {
        if (!recursif) { alerte(A.gzip.estDossier(f)); ctx.code = Math.max(ctx.code, 2); continue; }
        for (const e of sousFichiers(c)) if (e.type === 'fichier') liste.push({ arg: `${sansBarreFinale(f)}/${e.chemin.slice(c.length + 1)}`, c: e.chemin });
        continue;
      }
      liste.push({ arg: f, c });
    }

    for (const { arg, c } of liste) {
      const octets = lireOctets(c);
      try {
        if (lister) {
          if (!estGzip(octets)) { erreur(ctx, nomCmd, A.gzip.pasGzip(arg)); ctx.code = 1; continue; }
          const i = infoGzip(octets);
          if (nombre === 0) ctx.out(`${'compressed'.padStart(19)} ${'uncompressed'.padStart(19)} ${'ratio'.padStart(6)} uncompressed_name\n`);
          const nom = SUFFIXES.reduce((n, [s, r]) => (n.endsWith(s) && n !== s ? n.slice(0, -s.length) + r : n), arg);
          ctx.out(`${String(i.compresse).padStart(19)} ${String(i.taille).padStart(19)} ${`${pourcent(i.taille, i.compresse)}%`.padStart(6)} ${nom}\n`);
          total.c += i.compresse; total.u += i.taille; nombre++;
          continue;
        }
        if (tester) { await gunzip(octets); if (verbeux) ctx.err(`${arg}:\t OK`); continue; }
        if (decompresser) {
          const suf = SUFFIXES.find(([s]) => arg.endsWith(s) && arg !== s);
          if (!suf && !versSortie) { alerte(A.gzip.suffixeInconnu(arg)); ctx.code = Math.max(ctx.code, 2); continue; }
          if (!estGzip(octets)) { erreur(ctx, nomCmd, A.gzip.pasGzip(arg)); ctx.code = Math.max(ctx.code, 1); continue; }
          const { contenu } = await gunzip(octets);
          if (versSortie) { const t = texteOuRefus(nomCmd, contenu, arg, ctx); if (t !== null) ctx.out(t); continue; }
          const cible = c.slice(0, -suf[0].length) + suf[1];
          if (existe(cible) && !force) { erreur(ctx, nomCmd, A.gzip.existeDeja(arg.slice(0, -suf[0].length) + suf[1])); ctx.code = Math.max(ctx.code, 2); continue; }
          await disque.ecrire(cible, contenu);
          if (!garder) await disque.supprimer(c);
          if (verbeux) ctx.err(`${arg}:\t ${pourcent(contenu.length, octets.length)}% -- ${garder ? 'created' : 'replaced with'} ${arg.slice(0, -suf[0].length) + suf[1]}`);
        } else {
          if (/\.(gz|tgz)$/.test(arg) && !force) { alerte(A.gzip.suffixeDeja(arg)); ctx.code = Math.max(ctx.code, 2); continue; }
          const cible = `${c}.gz`;
          if (existe(cible) && !force) { erreur(ctx, nomCmd, A.gzip.existeDeja(`${arg}.gz`)); ctx.code = Math.max(ctx.code, 2); continue; }
          const g = await gzip(octets, { nom: arg, modifie: disque.info(c).modifie });
          await disque.ecrire(cible, g);
          if (!garder) await disque.supprimer(c);
          if (verbeux) ctx.err(`${arg}:\t ${pourcent(octets.length, g.length)}% -- ${garder ? 'created' : 'replaced with'} ${arg}.gz`);
        }
      } catch (e) { decrire(ctx, nomCmd, e, arg); }
    }
    if (lister && nombre > 1) ctx.out(`${String(total.c).padStart(19)} ${String(total.u).padStart(19)} ${`${pourcent(total.u, total.c)}%`.padStart(6)} (totals)\n`);
  }

  // -------------------------------------------------------------------------------------------------------- tar
  const MODES = { c: 'creer', x: 'extraire', t: 'lister' };
  const NON_PRIS = { r: 'r', u: 'u', A: 'A', d: 'd' };

  /** Lit les options de tar (style ancien « xzf archive » ou « -xzf archive », options longues). Retourne null (message écrit) si elles sont fausses. */
  function analyserTar(ctx) {
    const op = { mode: null, fichier: null, verbeux: false, z: false, auto: false, dir: null, exclus: [], strip: 0, stdout: false, garder: false, membres: [] };
    const args = [...ctx.args];
    const echec = (m) => { ctx.err(m); ctx.code = 2; return null; };
    const lettre = (f, avecValeur) => {
      if (f === 'z') op.z = true; else if (f === 'a') op.auto = true; else if (f === 'v') op.verbeux = true; else if (f === 'O') op.stdout = true; else if (f === 'k') op.garder = true;
      else if (MODES[f]) { if (op.mode && op.mode !== MODES[f]) return echec(erreurTar(ctx, A.tar.plusieursModes)); op.mode = MODES[f]; } else if (NON_PRIS[f]) return echec(erreurTar(ctx, A.tar.modeNonPris(f)));
      else if (f === 'j' || f === 'J') return echec(erreurTar(ctx, A.tar.formatNonPris(f === 'j' ? 'bzip2' : 'xz')));
      else if ('pPhmoSsw'.includes(f)) { /* sans effet ici */ } else if (f === 'f' || f === 'C') return avecValeur(f);
      else return echec(T.erreurs.option('tar', `-${f}`));
      return true;
    };
    const prendre = (f, v) => { if (f === 'f') op.fichier = v; else op.dir = v; };
    // Style ancien : le premier mot, sans « - », est un paquet de lettres ; « f » et « C » prennent les arguments suivants dans l'ordre
    if (args.length > 0 && !args[0].startsWith('-') && /^[A-Za-z]+$/.test(args[0])) {
      const lettres = args.shift();
      for (const f of lettres) {
        const r = lettre(f, (g) => { const v = args.shift(); if (v === undefined) return echec(T.erreurs.manque('tar', `valeur de -${g}`)); prendre(g, v); return true; });
        if (r === null) return null;
      }
    }
    let fin = false;
    while (args.length > 0) {
      const a = args.shift();
      if (fin || a === '-' || !a.startsWith('-')) { op.membres.push(a); continue; }
      if (a === '--') { fin = true; continue; }
      if (a.startsWith('--')) {
        const [nom, ...v] = a.split('=');
        const valeur = () => (v.length > 0 ? v.join('=') : args.shift());
        const sim = { '--create': 'c', '--extract': 'x', '--get': 'x', '--list': 't', '--verbose': 'v', '--gzip': 'z', '--gunzip': 'z', '--ungzip': 'z', '--to-stdout': 'O', '--keep-old-files': 'k', '--auto-compress': 'a' };
        if (sim[nom]) { if (lettre(sim[nom], () => true) === null) return null; continue; }
        if (nom === '--file') { op.fichier = valeur(); if (op.fichier === undefined) return echec(T.erreurs.manque('tar', 'valeur de --file')); continue; }
        if (nom === '--directory') { op.dir = valeur(); if (op.dir === undefined) return echec(T.erreurs.manque('tar', 'valeur de --directory')); continue; }
        if (nom === '--exclude') { const m = valeur(); if (m === undefined) return echec(T.erreurs.manque('tar', 'valeur de --exclude')); op.exclus.push(m); continue; }
        if (nom === '--strip-components') { const m = Number(valeur()); if (!Number.isInteger(m) || m < 0) return echec(T.erreurs.nombre('tar', '--strip-components')); op.strip = m; continue; }
        if (['--bzip2', '--xz', '--zstd', '--lzma'].includes(nom)) return echec(erreurTar(ctx, A.tar.formatNonPris(nom.slice(2))));
        if (['--preserve-permissions', '--same-owner', '--no-same-owner', '--numeric-owner', '--overwrite', '--wildcards', '--no-recursion', '--totals'].includes(nom)) continue;
        return echec(T.erreurs.option('tar', nom));
      }
      for (let k = 1; k < a.length; k++) {
        const f = a[k];
        const reste = a.slice(k + 1);
        let consomme = false;
        const r = lettre(f, (g) => {
          const v = reste !== '' ? reste : args.shift();
          if (v === undefined) return echec(T.erreurs.manque('tar', `valeur de -${g}`));
          prendre(g, v); consomme = true; return true;
        });
        if (r === null) return null;
        if (consomme) break;
      }
    }
    if (!op.mode) return echec(erreurTar(ctx, A.tar.modeManquant));
    return op;
  }
  const erreurTar = (ctx, m) => T.erreurs.autre('tar', m);

  const aSlashInitial = (n) => n.startsWith('/');

  async function tar(ctx) {
    const op = analyserTar(ctx);
    if (!op) return;
    const base = (arg) => (op.dir !== null && !arg.startsWith('/') ? chemin(`${op.dir}/${arg}`) : chemin(arg));
    let echecs = false;
    const fin = () => { if (echecs) { ctx.err(erreurTar(ctx, A.tar.echecFinal)); ctx.code = 2; } };
    const regs = regexExclusion(op.exclus);
    if (op.dir !== null) {
      const d = chemin(op.dir);
      if (!existe(d) || type(d) !== 'dossier') { ctx.err(T.erreurs.introuvable('tar', op.dir)); ctx.code = 2; return; }
    }

    // ---- créer
    if (op.mode === 'creer') {
      if (op.fichier === null || op.fichier === '-') { erreur(ctx, 'tar', A.sortieBinaire); ctx.code = 2; return; }
      if (op.membres.length === 0) { erreur(ctx, 'tar', A.tar.archiveVide); ctx.code = 2; return; }
      const archive = chemin(op.fichier); // le nom de l'archive se lit depuis le dossier courant, pas depuis -C (comme GNU tar)
      const lot = [];
      let avertiSlash = false;
      for (const arg of op.membres) {
        let nom = arg;
        if (aSlashInitial(nom)) { nom = nom.replace(/^\/+/, ''); if (!avertiSlash) { ctx.err(erreurTar(ctx, A.tar.retraitSlash)); avertiSlash = true; } }
        if (nom === '') { ctx.err(T.erreurs.racine('tar')); echecs = true; continue; }
        const c = base(arg);
        if (!existe(c)) { ctx.err(erreurTar(ctx, A.tar.statImpossible(arg))); echecs = true; continue; }
        lot.push(...rassembler(arg.startsWith('/') || op.dir === null ? arg : `${op.dir}/${arg}`, nom, true, regs));
      }
      const entrees = lot.filter((e) => e.source !== archive);
      for (const e of lot) if (e.source === archive) ctx.err(erreurTar(ctx, A.tar.estLArchive(op.fichier)));
      let octets = creerTar(entrees, { utilisateur: o.env.get('USER') ?? 'dev' });
      const compresse = op.z || (op.auto && /\.(gz|tgz)$/.test(op.fichier));
      try {
        if (compresse) octets = await gzip(octets);
        await disque.ecrire(archive, octets, { creerParents: false }); // comme tar : « nope/a.tar : No such file or directory », pas de dossier créé en douce
        if (op.verbeux) for (const e of entrees) ctx.out(`${e.chemin}${e.type === 'dossier' ? '/' : ''}\n`);
      } catch (e) { decrire(ctx, 'tar', e, op.fichier); }
      fin();
      return;
    }

    // ---- lister / extraire : lire l'archive
    if (op.fichier === null || op.fichier === '-') { erreur(ctx, 'tar', A.entreeBinaire); ctx.code = 2; return; }
    let octets = octetsDe('tar', op.fichier, ctx);
    if (octets === null) { ctx.code = 2; return; }
    let entrees;
    try {
      if (estGzip(octets)) octets = (await gunzip(octets, { max: LIMITES.octetsTotal })).contenu;
      else if (op.z) { erreur(ctx, 'tar', A.gzip.pasGzip(op.fichier)); ctx.code = 2; return; }
      entrees = lireTar(octets);
    } catch (e) {
      if (e instanceof ErreurArchive && e.code === 'tar-pas') erreur(ctx, 'tar', A.tar.pasTar); else decrire(ctx, 'tar', e, op.fichier);
      ctx.code = 2; return;
    }
    // membres demandés : un nom, un dossier (avec tout son contenu) ou un motif
    const voulu = (nom) => op.membres.length === 0 || op.membres.some((m) => {
      const mm = sansBarreFinale(m.replace(/^\.\//, ''));
      const nn = sansBarreFinale(nom.replace(/^\.\//, ''));
      return nn === mm || nn.startsWith(`${mm}/`) || (/[*?[]/.test(mm) && globVersRegex(mm).test(nn));
    });
    const dejaVus = new Set(); let avertiSlash = false;
    for (const e of entrees) {
      if (!voulu(e.chemin) || exclu(e.chemin, regs)) continue;
      if (op.mode === 'lister') {
        if (op.verbeux) {
          const ug = `${e.utilisateur || '0'}/${e.groupe || '0'}`;
          const taille = String(e.type === 'fichier' ? e.contenu.length : 0);
          ctx.out(`${droits(e.mode, e.type === 'dossier')} ${ug}${taille.padStart(Math.max(taille.length + 1, 19 - ug.length))} ${dateCourte(e.modifie)} ${e.chemin}${e.type === 'dossier' && !e.chemin.endsWith('/') ? '/' : ''}\n`);
        } else ctx.out(`${e.chemin}${e.type === 'dossier' && !e.chemin.endsWith('/') ? '/' : ''}\n`);
        continue;
      }
      // extraire : on nettoie le nom (jamais de « / » initial ni de « .. »), puis on retire les composants demandés
      let nom = e.chemin;
      if (aSlashInitial(nom)) { nom = nom.replace(/^\/+/, ''); if (!avertiSlash) { ctx.err(erreurTar(ctx, A.tar.retraitSlash)); avertiSlash = true; } }
      let morceaux = nom.split('/').filter((m) => m !== '' && m !== '.');
      if (morceaux.includes('..')) { ctx.err(erreurTar(ctx, A.tar.nomDangereux(e.chemin))); echecs = true; continue; }
      morceaux = morceaux.slice(op.strip);
      if (morceaux.length === 0) continue;
      if (e.type === 'lien' || e.type === 'autre') { ctx.err(erreurTar(ctx, A.tar.lienIgnore(e.chemin))); echecs = true; continue; }
      const nomFinal = morceaux.join('/');
      if (op.stdout) {
        if (e.type === 'fichier') { const t = texteOuRefus('tar', e.contenu, e.chemin, ctx); if (t !== null) ctx.out(t); }
        continue;
      }
      const cible = base(nomFinal);
      if (dejaVus.has(cible) && e.type === 'dossier') continue;
      dejaVus.add(cible);
      try {
        if (e.type === 'dossier') {
          if (existe(cible) && type(cible) !== 'dossier') throw Object.assign(new Error('x'), { archive: A.tar.existeDeja(nomFinal) });
          if (!existe(cible)) await disque.creerDossier(cible);
        } else {
          if (existe(cible) && type(cible) === 'dossier') throw Object.assign(new Error('x'), { archive: A.tar.estUnDossier(nomFinal) });
          if (existe(cible) && op.garder) throw Object.assign(new Error('x'), { archive: A.tar.existeDeja(nomFinal) });
          await disque.ecrire(cible, e.contenu);
        }
        if (op.verbeux) ctx.out(`${e.chemin}\n`);
      } catch (x) {
        if (x.archive) ctx.err(erreurTar(ctx, x.archive)); else decrire(ctx, 'tar', x, nomFinal);
        echecs = true;
      }
    }
    fin();
  }

  // -------------------------------------------------------------------------------------------------------- zip
  async function zip(ctx) {
    let recursif = false; let silence = false; let aplatir = false; let supprimer = false; let compression = true;
    const exclus = []; const args = []; let enExclusion = false; let finOptions = false;
    for (const a of ctx.args) {
      if (finOptions) { args.push(a); continue; }
      if (a === '--') { finOptions = true; continue; }
      if (a.startsWith('-') && a.length > 1) {
        enExclusion = false;
        if (a === '-x' || a === '-i') { enExclusion = a === '-x'; continue; }
        for (const f of a.slice(1)) {
          if (f === 'r') recursif = true; else if (f === 'q') silence = true; else if (f === 'j') aplatir = true; else if (f === 'd') supprimer = true;
          else if (f === '0') compression = false; else if (/[1-9]/.test(f)) compression = true; else if (f === 'e' || f === 'P') { erreur(ctx, 'zip', A.zip.chiffrement); ctx.code = 16; return; }
          else if ('XyD'.includes(f)) { /* attributs : sans effet ici */ } else { ctx.err(T.erreurs.option('zip', `-${f}`)); ctx.code = 16; return; }
        }
        continue;
      }
      if (enExclusion) exclus.push(a); else args.push(a);
    }
    if (args.length === 0) { ctx.err(T.erreurs.manque('zip', 'archive')); ctx.code = 16; return; }
    let nomArchive = args[0];
    if (!/\.[^/.]+$/.test(nomArchive.replace(/^.*\//, ''))) nomArchive += '.zip';
    const archive = chemin(nomArchive);
    const demandes = args.slice(1);
    const regs = regexExclusion(exclus);
    let existants = [];
    try {
      if (existe(archive)) {
        if (type(archive) === 'dossier') { ctx.err(T.erreurs.estDossier('zip', nomArchive)); ctx.code = 16; return; }
        const octets = lireOctets(archive);
        if (octets.length > 0) existants = (await lireZip(octets)).map((e) => ({ ...e, chemin: e.chemin.replace(/^\/+/, '') }));
      }
    } catch (e) {
      if (e?.code === 'zip' && e.details?.motif === 'pas-zip') { erreur(ctx, 'zip', A.zip.pasZip(nomArchive)); ctx.code = 3; return; }
      decrire(ctx, 'zip', e, nomArchive); ctx.code = 3; return;
    }
    const dire = (m) => { if (!silence) ctx.out(`${m}\n`); };

    // -d : retirer des entrées
    if (supprimer) {
      if (demandes.length === 0) { ctx.err(T.erreurs.manque('zip', 'nom')); ctx.code = 16; return; }
      const restantes = []; const retirees = new Set();
      for (const e of existants) {
        const n = e.chemin;
        const vise = demandes.some((d) => globVersRegex(sansBarreFinale(d)).test(sansBarreFinale(n)));
        if (vise) { retirees.add(n); dire(`deleting: ${n}${e.type === 'dossier' ? '/' : ''}`); } else restantes.push(e);
      }
      for (const d of demandes) if (!existants.some((e) => globVersRegex(sansBarreFinale(d)).test(sansBarreFinale(e.chemin)))) ctx.err(T.erreurs.autre('zip', A.zip.nonTrouve(d)));
      if (retirees.size === 0) { erreur(ctx, 'zip', A.zip.rienAFaire(nomArchive)); ctx.code = 12; return; }
      try { await disque.ecrire(archive, await creerZip(restantes, { compression }), { creerParents: false }); } catch (e) { decrire(ctx, 'zip', e, nomArchive); ctx.code = 15; }
      return;
    }

    // ajouter ou remplacer
    if (demandes.length === 0) { erreur(ctx, 'zip', A.zip.rienAFaire(nomArchive)); ctx.code = 12; return; }
    const ajouts = [];
    for (const arg of demandes) {
      const c = chemin(arg);
      if (!existe(c)) { ctx.err(T.erreurs.autre('zip', A.zip.nonTrouve(arg))); continue; }
      const nom = arg.replace(/^\/+/, '').replace(/^(\.\/)+/, '');
      if (nom === '' || nom === '.') {
        // « zip -r a.zip . » : le contenu du dossier courant, sans le dossier lui-même
        for (const e of rassembler(arg, '.', recursif, regs, (p) => p === archive)) { if (e.chemin === '.') continue; ajouts.push({ ...e, chemin: e.chemin.replace(/^\.\//, '') }); }
        continue;
      }
      for (const e of rassembler(arg, nom, recursif, regs, (p) => p === archive)) if (e.source !== archive) ajouts.push(e);
    }
    const finals = aplatir ? ajouts.filter((e) => e.type === 'fichier').map((e) => ({ ...e, chemin: e.chemin.replace(/^.*\//, '') })) : ajouts;
    if (finals.length === 0) { erreur(ctx, 'zip', A.zip.rienAFaire(nomArchive)); ctx.code = 12; return; }
    const parNom = new Map(existants.map((e) => [e.chemin, e]));
    const infos = [];
    const maj = new Set();
    for (const e of finals) {
      const nom = sansBarreFinale(e.chemin);
      if (parNom.has(nom)) maj.add(nom);
      parNom.set(nom, { chemin: nom, type: e.type, contenu: e.contenu, modifie: e.modifie });
    }
    try {
      const octets = await creerZip([...parNom.values()], { compression, infos });
      for (const e of finals) {
        const nom = sansBarreFinale(e.chemin);
        const i = infos.find((x) => sansBarreFinale(x.chemin.replace(/^\/+/, '')) === nom);
        const pct = i && i.taille > 0 && i.methode === 8 ? Math.round(((i.taille - i.compressee) / i.taille) * 100) : 0;
        dire(`  ${maj.has(nom) ? 'updating' : 'adding'}: ${nom}${e.type === 'dossier' ? '/' : ''} (${i?.methode === 8 ? 'deflated' : 'stored'} ${pct}%)`);
      }
      await disque.ecrire(archive, octets, { creerParents: false });
    } catch (e) { decrire(ctx, 'zip', e, nomArchive); ctx.code = 15; }
  }

  // ------------------------------------------------------------------------------------------------------ unzip
  async function unzip(ctx) {
    let lister = false; let versSortie = false; let ecraser = false; let jamais = false; let silence = false; let tester = false; let aplatir = false; let dest = null;
    const exclus = []; const args = []; let enExclusion = false;
    const liste = [...ctx.args];
    while (liste.length > 0) {
      const a = liste.shift();
      if (a.startsWith('-') && a.length > 1) {
        enExclusion = false;
        if (a === '-x') { enExclusion = true; continue; }
        if (a === '-d') { dest = liste.shift(); if (dest === undefined) { ctx.err(T.erreurs.manque('unzip', 'dossier')); ctx.code = 10; return; } continue; }
        if (a.startsWith('-d') && a.length > 2) { dest = a.slice(2); continue; }
        for (const f of a.slice(1)) {
          if (f === 'l' || f === 'v') lister = true; else if (f === 'p') versSortie = true; else if (f === 'o') ecraser = true; else if (f === 'n') jamais = true; else if (f === 'q') silence = true;
          else if (f === 't') tester = true; else if (f === 'j') aplatir = true; else if ('ULaCsXKV'.includes(f)) { /* sans effet ici */ } else { ctx.err(T.erreurs.option('unzip', `-${f}`)); ctx.code = 10; return; }
        }
        continue;
      }
      if (enExclusion) exclus.push(a); else args.push(a);
    }
    if (args.length === 0) { ctx.err(T.erreurs.manque('unzip', 'archive')); ctx.code = 10; return; }
    let nomArchive = args[0];
    if (!existe(chemin(nomArchive)) && existe(chemin(`${nomArchive}.zip`))) nomArchive += '.zip';
    const c = chemin(nomArchive);
    if (!existe(c)) { erreur(ctx, 'unzip', A.zip.introuvable(nomArchive)); ctx.code = 9; return; }
    if (type(c) === 'dossier') { ctx.err(T.erreurs.estDossier('unzip', nomArchive)); ctx.code = 9; return; }
    let entrees;
    try { entrees = await lireZip(lireOctets(c)); } catch (e) {
      if (e?.code === 'zip' && e.details?.motif === 'pas-zip') erreur(ctx, 'unzip', A.zip.pasZip(nomArchive)); else decrire(ctx, 'unzip', e, nomArchive);
      ctx.code = 9; return;
    }
    const motifs = args.slice(1);
    const regsM = motifs.map((m) => globVersRegex(sansBarreFinale(m)));
    const regsX = regexExclusion(exclus);
    const voulu = (n) => {
      const nn = sansBarreFinale(n);
      return (motifs.length === 0 || regsM.some((re) => re.test(nn) || re.test(`${nn}/`))) && !regsX.some((re) => re.test(nn) || re.test(`${nn}/`));
    };
    const choisies = entrees.map((e) => ({ ...e, nom: e.chemin.replace(/^\/+/, '') })).filter((e) => voulu(e.nom));
    if (choisies.length === 0 && (motifs.length > 0 || entrees.length > 0)) {
      if (motifs.length > 0) { ctx.err(T.erreurs.autre('unzip', A.zip.aucunMotif(motifs.join(' ')))); ctx.code = 11; return; }
    }
    if (!silence && !versSortie) ctx.out(`Archive:  ${nomArchive}\n`);
    if (lister) {
      ctx.out('  Length      Date    Time    Name\n---------  ---------- -----   ----\n');
      let somme = 0;
      for (const e of choisies) {
        const taille = e.type === 'fichier' ? e.contenu.length : 0;
        somme += taille;
        ctx.out(`${String(taille).padStart(9)}  ${dateCourte(e.modifie)}   ${e.nom}${e.type === 'dossier' ? '/' : ''}\n`);
      }
      ctx.out(`---------                     -------\n${String(somme).padStart(9)}                     ${choisies.length} file${choisies.length === 1 ? '' : 's'}\n`);
      return;
    }
    if (tester) {
      for (const e of choisies) if (!silence && e.type === 'fichier') ctx.out(`    testing: ${e.nom}   OK\n`);
      ctx.out(`${A.zip.testOk(nomArchive)}\n`);
      return;
    }
    if (versSortie) {
      for (const e of choisies) if (e.type === 'fichier') { const t = texteOuRefus('unzip', e.contenu, e.nom, ctx); if (t !== null) ctx.out(t); }
      return;
    }
    const racine = dest !== null ? chemin(dest) : chemin('.');
    let avertissement = false;
    for (const e of choisies) {
      if (aplatir && e.type === 'dossier') continue;
      const nom = aplatir ? e.nom.replace(/^.*\//, '') : sansBarreFinale(e.nom);
      const cible = `${racine === '/' ? '' : racine}/${nom}`;
      try {
        if (e.type === 'dossier') {
          if (existe(cible) && type(cible) !== 'dossier') { erreur(ctx, 'unzip', A.zip.existeDeja(nom)); avertissement = true; continue; }
          if (!existe(cible)) { await disque.creerDossier(cible); if (!silence) ctx.out(`   creating: ${sansBarreFinale(e.nom)}/\n`); }
          continue;
        }
        if (existe(cible)) {
          if (type(cible) === 'dossier') { erreur(ctx, 'unzip', A.zip.existeDeja(nom)); avertissement = true; continue; }
          if (jamais) continue;
          if (!ecraser) { erreur(ctx, 'unzip', A.zip.existeDeja(nom)); avertissement = true; continue; }
        }
        await disque.ecrire(cible, e.contenu);
        if (!silence) ctx.out(`${e.methode === 8 ? '  inflating' : ' extracting'}: ${e.nom}\n`);
      } catch (x) { decrire(ctx, 'unzip', x, nom); avertissement = true; }
    }
    if (avertissement) ctx.code = Math.max(ctx.code, 1);
  }

  return {
    gzip: (ctx) => gzipCommun(ctx, 'gzip'),
    gunzip: (ctx) => gzipCommun(ctx, 'gunzip', { decompresser: true }),
    zcat: (ctx) => gzipCommun(ctx, 'zcat', { decompresser: true, versSortie: true }),
    tar, zip, unzip,
  };
}
