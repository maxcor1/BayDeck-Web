// dd, install, sync, chown, chgrp : les commandes « système » de coreutils qui touchent aux fichiers.
// Options, messages (en anglais, comme GNU) et codes de sortie : coreutils 9.12, comparés au vrai outil (tests/shell-divers-dd-cas.json).
// Le disque simulé n'a qu'un utilisateur : chown et chgrp vérifient les noms mais ne changent rien (voir leur commentaire).
// (--help et --version : voir js/textes-gnu-aide.js, géré par l'interpréteur.)

import { lireOptions } from './shell-outils-gnu.js';
import { outilsLecture, citerToujours, citer } from './shell-commandes-gnu.js';
import { parent } from './disque.js';
import { analyserMode, appliquerMode } from './shell-chmod.js';

const encodeur = new TextEncoder(); const decodeur = new TextDecoder();

/** « 2K », « 1M », « 3x4 », « 5kB »… (suffixes de dd) → un nombre, ou null. */
export function nombreDd(texte) {
  const MULT = { c: 1, w: 2, b: 512, kB: 1000, K: 1024, KiB: 1024, k: 1024, MB: 1e6, M: 1048576, MiB: 1048576, GB: 1e9, G: 1073741824, GiB: 1073741824, TB: 1e12, T: 1099511627776, TiB: 1099511627776, PB: 1e15, P: 1125899906842624, PiB: 1125899906842624 };
  let total = 1;
  for (const facteur of texte.split('x')) {
    const m = /^(\d+)([A-Za-z]*)$/.exec(facteur);
    if (!m) return null;
    if (m[2] !== '' && !Object.hasOwn(MULT, m[2])) return null;
    total *= Number(m[1]) * (m[2] === '' ? 1 : MULT[m[2]]);
  }
  return Number.isSafeInteger(total) ? total : null;
}

/** La taille à la façon de dd : un chiffre après la virgule sous 10, sinon entière ; arrondie au plus proche. */
function humain(n, base, unites) {
  let v = n; let k = 0;
  while (v >= base && k < unites.length - 1) { v /= base; k++; }
  const t = v < 10 ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v));
  return `${t} ${unites[k]}`;
}
const SI = ['B', 'kB', 'MB', 'GB', 'TB', 'PB', 'EB'];
const IEC = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
/** « %g » du langage C : 6 chiffres significatifs, sans zéros inutiles. */
function formeG(x) {
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  if (e < -4 || e >= 6) return x.toExponential(5).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2');
  return String(Number(x.toPrecision(6)));
}

const CONV = new Set(['ascii', 'ebcdic', 'ibm', 'block', 'unblock', 'lcase', 'ucase', 'sparse', 'swab', 'sync', 'excl', 'nocreat', 'notrunc', 'noerror', 'fdatasync', 'fsync']);
const FLAGS = new Set(['append', 'direct', 'directory', 'dsync', 'sync', 'fullblock', 'nonblock', 'noatime', 'nocache', 'noctty', 'nofollow', 'count_bytes', 'skip_bytes', 'seek_bytes', 'binary', 'text']);

export function creerCommandesDd(o) {
  const { T, chemin, existe, type, lireOctets, disque, maintenant } = o;
  const { err, essayer, texteDisque } = outilsLecture(o);
  const comptes = () => new Set(['root', o.env.get('USER') ?? 'dev', 'nobody']);

  // ===================================================================================================== dd
  async function dd(ctx) {
    const echec = (m, aide) => { err(ctx, 'dd', m); if (aide) essayer(ctx, 'dd'); ctx.code = 1; };
    const reglages = { if: null, of: null, ibs: 512, obs: 512, bs: null, cbs: 0, count: null, skip: 0, seek: 0, conv: new Set(), status: 'defaut', iflag: new Set(), oflag: new Set() };
    for (const a of ctx.args) {
      const i = a.indexOf('=');
      const nom = i < 0 ? a : a.slice(0, i); const v = i < 0 ? '' : a.slice(i + 1);
      if (i < 0 || !['if', 'of', 'ibs', 'obs', 'bs', 'cbs', 'count', 'skip', 'seek', 'iseek', 'oseek', 'conv', 'status', 'iflag', 'oflag'].includes(nom)) { echec(`unrecognized operand ${citerToujours(a)}`, true); return; }
      if (nom === 'if' || nom === 'of') { reglages[nom] = v; continue; }
      if (nom === 'conv') {
        for (const c of v.split(',')) { if (!CONV.has(c)) { echec(`invalid conversion: ‘${c}’`, true); return; } reglages.conv.add(c); }
        continue;
      }
      if (nom === 'iflag' || nom === 'oflag') {
        for (const c of v.split(',')) { if (!FLAGS.has(c)) { echec(`invalid ${nom === 'iflag' ? 'input' : 'output'} flag: ‘${c}’`, true); return; } reglages[nom].add(c); }
        continue;
      }
      if (nom === 'status') {
        if (!['none', 'noxfer', 'progress'].includes(v)) { echec(`invalid status level: ‘${v}’`, true); return; }
        reglages.status = v; continue;
      }
      const m = /^(.*?)(B?)$/.exec(v); // « 4B » (count, skip, seek) : des octets plutôt que des blocs
      let n = nombreDd(v);
      let octets = false;
      if (n === null && ['count', 'skip', 'seek', 'iseek', 'oseek'].includes(nom) && m[2] === 'B') { n = nombreDd(m[1]); octets = n !== null; }
      if (n === null || (['bs', 'ibs', 'obs', 'cbs'].includes(nom) && n === 0 && nom !== 'cbs')) { echec(`invalid number: '${v}'`); return; }
      const cle = nom === 'iseek' ? 'skip' : nom === 'oseek' ? 'seek' : nom;
      reglages[cle] = octets ? { octets: n } : n;
    }
    const exclusifs = [[['ascii', 'ebcdic', 'ibm'], 'cannot combine any two of {ascii,ebcdic,ibm}'], [['lcase', 'ucase'], 'cannot combine lcase and ucase'], [['block', 'unblock'], 'cannot combine block and unblock'], [['excl', 'nocreat'], 'cannot combine excl and nocreat']];
    for (const [liste, m] of exclusifs) if (liste.filter((c) => reglages.conv.has(c)).length > 1) { echec(m, false); return; }
    if (reglages.bs !== null) { reglages.ibs = reglages.bs; reglages.obs = reglages.bs; }
    const { ibs, obs, conv } = reglages;
    const nombre = (x, unite) => (x !== null && typeof x === 'object' ? x.octets : x * unite);
    const octetsPasses = nombre(reglages.skip, ibs);
    const octetsDecales = nombre(reglages.seek, obs);
    const compteEnOctets = reglages.iflag.has('count_bytes') || (reglages.count !== null && typeof reglages.count === 'object');

    // l'entrée
    let entree;
    let erreurLecture = null;
    if (reglages.if === null || reglages.if === '') entree = encodeur.encode(ctx.stdin ?? '');
    else {
      const c = chemin(reglages.if);
      if (!existe(c)) { echec(`failed to open ${citerToujours(reglages.if)}: No such file or directory`); return; }
      if (type(c) === 'dossier') { entree = new Uint8Array(); erreurLecture = `error reading ${citerToujours(reglages.if)}: Is a directory`; } else {
        try {
          if (c === '/dev/zero' || c === '/dev/urandom' || c === '/dev/random') {
            const besoin = reglages.count === null ? 262144 : Math.min(compteEnOctets ? nombre(reglages.count, 1) : nombre(reglages.count, ibs), 1 << 26) + octetsPasses;
            entree = new Uint8Array(besoin);
            if (c !== '/dev/zero') for (let k = 0; k < besoin; k += 65536) { globalThis.crypto.getRandomValues(entree.subarray(k, Math.min(k + 65536, besoin))); }
            if (c !== '/dev/zero') for (let k = 0; k < besoin; k++) entree[k] &= 0x7f;
          } else entree = lireOctets(c);
        } catch (e) { echec(`failed to open ${citerToujours(reglages.if)}: ${texteDisque(e)}`); return; }
      }
    }
    // la sortie : on ne la touche qu'une fois l'entrée ouverte, comme dd
    let base = new Uint8Array(); let cible = null; let existait = false;
    if (reglages.of !== null && reglages.of !== '') {
      cible = chemin(reglages.of);
      existait = existe(cible);
      if (existait && type(cible) === 'dossier') { echec(`failed to open ${citerToujours(reglages.of)}: Is a directory`); return; }
      if (existait && conv.has('excl')) { echec(`failed to open ${citerToujours(reglages.of)}: File exists`); return; }
      if (!existait && conv.has('nocreat')) { echec(`failed to open ${citerToujours(reglages.of)}: No such file or directory`); return; }
      if (!existait && parent(cible) !== '/' && !existe(parent(cible))) { echec(`failed to open ${citerToujours(reglages.of)}: No such file or directory`); return; }
      if (existait && cible !== '/dev/null') {
        const actuel = lireOctets(cible);
        base = conv.has('notrunc') ? actuel : octetsDecales > 0 ? actuel.slice(0, octetsDecales) : new Uint8Array(); // sans notrunc, le fichier est coupé à la position de seek
      }
    }

    // la copie
    const debut = globalThis.performance.now();
    const morceaux = []; let entreePleins = 0; let entreePartiels = 0;
    let lu = Math.min(octetsPasses, entree.length);
    let pos = lu;
    const limiteOctets = reglages.count === null ? Infinity : compteEnOctets ? nombre(reglages.count, 1) : null;
    const limiteBlocs = reglages.count === null || limiteOctets !== null ? Infinity : reglages.count;
    let restant = limiteOctets ?? Infinity; let blocs = 0;
    while (pos < entree.length && blocs < limiteBlocs && restant > 0 && erreurLecture === null) {
      const taille = Math.min(ibs, entree.length - pos, restant);
      let bloc = entree.slice(pos, pos + taille); pos += taille; blocs++; restant -= taille;
      if (taille === ibs) entreePleins++; else entreePartiels++;
      if (taille < ibs && conv.has('sync')) { const plein = new Uint8Array(ibs); if (conv.has('block') || conv.has('unblock')) plein.fill(0x20); plein.set(bloc); bloc = plein; }
      if (conv.has('swab')) { const s = bloc.slice(); for (let k = 0; k + 1 < s.length; k += 2) { s[k] = bloc[k + 1]; s[k + 1] = bloc[k]; } bloc = s; }
      if (conv.has('ucase') || conv.has('lcase')) bloc = bloc.map((x) => (conv.has('ucase') ? (x >= 97 && x <= 122 ? x - 32 : x) : (x >= 65 && x <= 90 ? x + 32 : x)));
      morceaux.push(bloc);
    }
    if (reglages.count !== null && typeof reglages.count !== 'object' && !compteEnOctets && reglages.count === 0) { /* rien n'est lu */ }
    let donnees = concat(morceaux);
    const cbs = reglages.cbs;
    if (conv.has('block') && cbs > 0) {
      const texte = decodeur.decode(donnees); const sortie = [];
      for (const ligne of texte.split('\n')) { if (ligne === '' && texte.endsWith('\n') && ligne === texte.split('\n').at(-1)) continue; sortie.push(ligne.slice(0, cbs).padEnd(cbs, ' ')); }
      donnees = encodeur.encode(sortie.join(''));
    } else if (conv.has('unblock') && cbs > 0) {
      const sortie = [];
      for (let k = 0; k < donnees.length; k += cbs) sortie.push(decodeur.decode(donnees.slice(k, k + cbs)).replace(/ +$/, ''));
      donnees = encodeur.encode(sortie.map((x) => `${x}\n`).join(''));
    }
    // la sortie par blocs de obs : les blocs complets, puis le reste
    let sortiePleins; let sortiePartiels;
    if (reglages.bs !== null && !conv.has('block') && !conv.has('unblock')) { sortiePleins = entreePleins; sortiePartiels = entreePartiels; } else { sortiePleins = Math.floor(donnees.length / obs); sortiePartiels = donnees.length % obs === 0 ? 0 : 1; }

    if (cible !== null) {
      if (cible !== '/dev/null') {
        const debutEcriture = reglages.oflag.has('append') ? base.length : octetsDecales; // avec append, tout s'écrit à la fin
        const ecrits = new Uint8Array(Math.max(base.length, debutEcriture + donnees.length));
        ecrits.set(base); ecrits.set(donnees, debutEcriture);
        try { await disque.ecrire(cible, ecrits, { creerParents: false }); } catch (e) { echec(`failed to open ${citerToujours(reglages.of)}: ${texteDisque(e)}`); return; }
      }
    } else ctx.out(decodeur.decode(donnees));

    if (erreurLecture !== null) { err(ctx, 'dd', erreurLecture); ctx.code = 1; }
    if (reglages.status !== 'none') {
      ctx.err(`${entreePleins}+${entreePartiels} records in\n${sortiePleins}+${sortiePartiels} records out`);
      if (reglages.status !== 'noxfer') {
        const secondes = Math.max((globalThis.performance.now() - debut) / 1000, 1e-6);
        const n = donnees.length;
        const gros = n >= 1000 ? ` (${humain(n, 1000, SI)}${n >= 1024 ? `, ${humain(n, 1024, IEC)}` : ''})` : '';
        const debit = n / secondes;
        let v = debit / 1000; let k = 1; // le débit s'écrit au moins en kB/s
        while (v >= 1000 && k < SI.length - 1) { v /= 1000; k++; }
        ctx.err(`${n} ${n === 1 ? 'byte' : 'bytes'}${gros} copied, ${formeG(secondes)} s, ${v.toFixed(1)} ${SI[k]}/s`);
      }
    }
    void maintenant;
  }
  const concat = (parties) => { const t = new Uint8Array(parties.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of parties) { t.set(x, p); p += x.length; } return t; };

  // ===================================================================================================== sync
  function sync(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { d: 'donnees', f: 'fs' }, longues: { 'data': 'donnees', 'file-system': 'fs' } });
    if (lu.erreur) { err(ctx, 'sync', lu.erreur); essayer(ctx, 'sync'); ctx.code = 1; return; }
    if (lu.o.donnees && lu.o.fs) { err(ctx, 'sync', 'cannot specify both --data and --file-system'); ctx.code = 1; return; }
    if ((lu.o.donnees || lu.o.fs) && lu.reste.length === 0) { err(ctx, 'sync', `--${lu.o.donnees ? 'data' : 'file-system'} needs at least one argument`); ctx.code = 1; return; }
    if (lu.reste.length > 0 && !lu.o.donnees && !lu.o.fs) { /* sans -d ni -f : comme --data */ }
    for (const nom of lu.reste) {
      const c = chemin(nom);
      if (!existe(c)) { err(ctx, 'sync', `error opening ${citerToujours(nom)}: No such file or directory`); ctx.code = 1; }
    }
  }

  // ===================================================================================================== chown / chgrp
  const citerSpec = (s) => `‘${s}’`;
  /** Un seul compte existe sur le disque simulé : on vérifie les noms (et les numéros) comme GNU, mais aucun fichier ne change de propriétaire. */
  function proprietaire(cmd, ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { R: 'recursif', c: 'changes', f: 'silence', h: 'sansSuivre', v: 'bavard', H: 'H', L: 'L', P: 'P' },
      longues: { recursive: 'recursif', changes: 'changes', silent: 'silence', quiet: 'silence', 'no-dereference': 'sansSuivre', verbose: 'bavard', dereference: 'suivre', 'preserve-root': 'racine', 'no-preserve-root': 'sansRacine', reference: 'ref:', from: 'de:' },
    });
    if (lu.erreur) { err(ctx, cmd, lu.erreur); essayer(ctx, cmd); ctx.code = 1; return null; }
    const g = lu.o; let reste = lu.reste;
    let spec = null;
    if (g.ref === undefined) {
      if (reste.length === 0) { err(ctx, cmd, 'missing operand'); essayer(ctx, cmd); ctx.code = 1; return null; }
      spec = reste[0]; reste = reste.slice(1);
    }
    if (reste.length === 0) { err(ctx, cmd, `missing operand after ${citerSpec(spec ?? g.ref)}`); essayer(ctx, cmd); ctx.code = 1; return null; }
    if (g.ref !== undefined && !existe(chemin(g.ref))) { err(ctx, cmd, `failed to get attributes of ${citerToujours(g.ref)}: No such file or directory`); ctx.code = 1; return null; }
    const noms = comptes(); const moi = o.env.get('USER') ?? 'dev';
    const numero = (x) => /^\d+$/.test(x);
    let u = ''; let gr = ''; let deuxPoints = false; let seulementU = false;
    if (g.ref !== undefined) { u = moi; gr = moi; deuxPoints = true; } else if (spec !== '') {
      if (cmd === 'chgrp') gr = spec;
      else if (!spec.includes(':') && noms.has(spec)) { u = spec; seulementU = true; }
      else {
        const sep = spec.includes(':') ? ':' : spec.includes('.') ? '.' : null;
        if (sep === null) { u = spec; seulementU = true; } else {
          const k = spec.indexOf(sep); u = spec.slice(0, k); gr = spec.slice(k + 1); deuxPoints = true;
          if (sep === '.') ctx.err(T.erreurs.autre(cmd, `warning: '.' should be ':': ${citerSpec(spec)}`));
          if (gr === '' && u === '') deuxPoints = false;
          if (gr === '' && u !== '') gr = moi; // « user: » : le groupe de connexion de user
        }
      }
      if (u !== '' && !numero(u) && !noms.has(u)) { err(ctx, cmd, `invalid user: ${citerSpec(spec)}`); ctx.code = 1; return null; }
      if (gr !== '' && !numero(gr) && !noms.has(gr)) { err(ctx, cmd, `invalid group: ${citerSpec(spec)}`); ctx.code = 1; return null; }
    }
    if (reste.some((r) => r === '/') && g.racine) { err(ctx, cmd, `it is dangerous to operate recursively on ‘/’`); err(ctx, cmd, 'use --no-preserve-root to override this failsafe'); ctx.code = 1; return null; }
    const estMoi = (x) => x === '' || x === moi || x === '1000';
    const permis = estMoi(u) && estMoi(gr);
    const retenu = cmd === 'chgrp' ? (gr === '' ? '' : ` as ${gr === '1000' ? moi : gr}`)
      : u === '' && gr === '' ? '' : ` as ${[u === '' || u === '1000' ? moi : u, deuxPoints ? (gr === '1000' ? moi : gr) || moi : null].filter((x) => x !== null).join(':')}`;
    void seulementU;
    for (const nom of reste) {
      if (!existe(chemin(nom))) { if (!g.silence) err(ctx, cmd, `cannot access ${citerToujours(nom)}: No such file or directory`); ctx.code = 1; continue; }
      if (!permis) { if (!g.silence) err(ctx, cmd, `changing ${cmd === 'chown' ? 'ownership' : 'group'} of ${citerToujours(nom)}: Operation not permitted`); ctx.code = 1; continue; }
      if (g.bavard) ctx.out(`${cmd === 'chown' ? 'ownership' : 'group'} of ${citerToujours(nom)} retained${retenu}\n`);
    }
    return g;
  }
  function chown(ctx) { proprietaire('chown', ctx); }
  function chgrp(ctx) { proprietaire('chgrp', ctx); }

  // ===================================================================================================== install
  const TYPES_SAUVEGARDE = [['none', 'none'], ['off', 'none'], ['simple', 'simple'], ['never', 'simple'], ['existing', 'existing'], ['nil', 'existing'], ['numbered', 'numbered'], ['t', 'numbered']];
  const nomDe = (c) => c.slice(c.lastIndexOf('/') + 1);
  const joindre = (d, n) => (d.endsWith('/') ? `${d}${n}` : `${d}/${n}`);
  async function install(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { b: 'b', C: 'comparer', c: 'c', d: 'd', D: 'D', g: 'g:', m: 'm:', o: 'o:', p: 'p', s: 's', S: 'S:', t: 't:', T: 'T', v: 'v', Z: 'Z', P: 'P' },
      longues: { backup: 'backup?', compare: 'comparer', directory: 'd', group: 'g:', mode: 'm:', owner: 'o:', 'preserve-timestamps': 'p', strip: 's', suffix: 'S:', 'target-directory': 't:', 'no-target-directory': 'T', verbose: 'v', debug: 'debug', 'strip-program': 'prog:', 'preserve-context': 'P', context: 'Z?' },
    });
    const echec = (m, aide = false) => { err(ctx, 'install', m); if (aide) essayer(ctx, 'install'); ctx.code = 1; };
    if (lu.erreur) { echec(lu.erreur, true); return; }
    const g = lu.o; const args = lu.reste; const moi = o.env.get('USER') ?? 'dev';
    const q = (s) => `'${s}'`;
    // la sauvegarde
    let genreSauvegarde = null;
    if (g.backup !== undefined || g.b) {
      const demande = typeof g.backup === 'string' ? g.backup : (o.env.get('VERSION_CONTROL') ?? 'existing');
      const trouves = TYPES_SAUVEGARDE.filter(([n]) => n === demande);
      const candidats = trouves.length > 0 ? trouves : TYPES_SAUVEGARDE.filter(([n]) => n.startsWith(demande) && demande !== '');
      if (new Set(candidats.map((x) => x[1])).size !== 1) {
        ctx.err(`${T.erreurs.autre('install', `${candidats.length > 1 ? 'ambiguous' : 'invalid'} argument ‘${demande}’ for ‘backup type’`)}\nValid arguments are:\n  - ‘none’, ‘off’\n  - ‘simple’, ‘never’\n  - ‘existing’, ‘nil’\n  - ‘numbered’, ‘t’\nTry 'install --help' for more information.`);
        ctx.code = 1; return;
      }
      genreSauvegarde = candidats[0][1];
    }
    const suffixe = g.S ?? o.env.get('SIMPLE_BACKUP_SUFFIX') ?? '~';
    let mode = null;
    if (g.m !== undefined) {
      const cl = analyserMode(g.m);
      if (cl === null) { echec(`invalid mode ‘${g.m}’`); return; }
      mode = appliquerMode(cl, 0, false, 0);
    }
    const noms = comptes();
    for (const [cle, genre] of [['o', 'user'], ['g', 'group']]) {
      if (g[cle] !== undefined && !noms.has(g[cle]) && !/^\d+$/.test(g[cle])) { echec(`invalid ${genre} ${q(g[cle])}`); return; }
    }
    const autreProprietaire = (g.o !== undefined && g.o !== moi && g.o !== '1000') || (g.g !== undefined && g.g !== moi && g.g !== '1000');
    if (g.T && g.t !== undefined) { echec('cannot combine --target-directory (-t) and --no-target-directory (-T)'); return; }
    if (g.d && g.t !== undefined) { echec('target directory not allowed when installing a directory'); return; }

    const creerDossiers = async (arg, ctxMode, dernierMode) => { // crée « arg » et les dossiers qui manquent avant lui ; faux si une erreur a été écrite
      const parties = arg.split('/'); let acc = '';
      const absolu = arg.startsWith('/');
      for (let k = 0; k < parties.length; k++) {
        if (parties[k] === '' ) { if (k === 0) acc = '/'; continue; }
        acc = acc === '' ? parties[k] : acc === '/' ? `/${parties[k]}` : `${acc}/${parties[k]}`;
        const c = chemin(acc);
        const dernier = parties.slice(k + 1).every((x) => x === '');
        if (existe(c)) {
          if (type(c) !== 'dossier') { if (dernier) err(ctx, 'install', `cannot create directory ‘${arg}’: File exists`); else err(ctx, 'install', `cannot create directory ‘${acc}’: Not a directory`); ctx.code = 1; return false; }
          continue;
        }
        try { await disque.creerDossier(c, { mode: dernier ? (dernierMode ?? 0o755) : 0o755 }); } catch (e) { err(ctx, 'install', `cannot create directory ${citerDossier(acc)}: ${texteDisque(e)}`); ctx.code = 1; return false; }
        if (g.v) ctx.out(`install: creating directory ${q(acc)}\n`);
      }
      void absolu; void ctxMode;
      return true;
    };
    const citerDossier = (s) => `‘${s}’`;

    if (g.d) {
      if (args.length === 0) { echec('missing file operand', true); return; }
      for (const arg of args) {
        if (arg === '') { err(ctx, 'install', 'cannot create directory ‘’: No such file or directory'); ctx.code = 1; continue; }
        const existait = existe(chemin(arg)) && type(chemin(arg)) === 'dossier';
        const ok = await creerDossiers(arg, null, mode ?? 0o755);
        if (ok && existait && mode !== null) { try { await disque.definirMode(chemin(arg), mode); } catch { /* sans effet */ } }
      }
      return;
    }

    // les sources et la destination
    let sources = args; let cibleDossier = null; let destination = null;
    if (g.t !== undefined) {
      if (args.length === 0) { echec('missing file operand', true); return; }
      const c = chemin(g.t);
      if (g.D && !existe(c)) { if (!(await creerDossiers(g.t, null, 0o755))) return; }
      if (!existe(c)) { echec(`failed to access ${q(g.t)}: No such file or directory`); return; }
      if (type(c) !== 'dossier') { echec(`failed to access ${q(g.t)}: Not a directory`); return; }
      cibleDossier = g.t;
    } else {
      if (args.length === 0) { echec('missing file operand', true); return; }
      if (args.length === 1) { echec(`missing destination file operand after ${q(args[0])}`, true); return; }
      const dernier = args.at(-1);
      if (g.T && args.length > 2) { echec(`extra operand ${q(args[2])}`, true); return; }
      sources = args.slice(0, -1);
      const c = chemin(dernier);
      if (!g.T && dernier !== '' && existe(c) && type(c) === 'dossier') cibleDossier = dernier;
      else if (!g.T && args.length > 2) { echec(existe(c) ? `target ${q(dernier)} is not a directory` : `target ${q(dernier)}: No such file or directory`, false); return; }
      else destination = dernier;
    }

    for (const src of sources) {
      const cs = chemin(src);
      if (!existe(cs)) { err(ctx, 'install', `cannot stat ${q(src)}: No such file or directory`); ctx.code = 1; continue; }
      if (type(cs) === 'dossier') { err(ctx, 'install', `omitting directory ${q(src)}`); ctx.code = 1; continue; }
      const dest = cibleDossier !== null ? joindre(cibleDossier, nomDe(src)) : destination;
      const cd = chemin(dest);
      if (cd === cs) { err(ctx, 'install', `${q(src)} and ${q(dest)} are the same file`); ctx.code = 1; continue; }
      if (cibleDossier === null && dest === '') { err(ctx, 'install', `cannot overwrite directory '' with non-directory ${q(src)}`); ctx.code = 1; continue; }
      if (existe(cd) && type(cd) === 'dossier') { err(ctx, 'install', `cannot overwrite directory ${q(dest)} with non-directory ${q(src)}`); ctx.code = 1; continue; }
      if (g.D && cibleDossier === null) {
        const dossierParent = dest.includes('/') ? dest.slice(0, dest.lastIndexOf('/')) : '';
        if (dossierParent !== '' && !existe(chemin(dossierParent))) { if (!(await creerDossiers(dossierParent, null, 0o755))) continue; }
      }
      const parentDest = parent(cd);
      if (parentDest !== '/' && !existe(parentDest)) { err(ctx, 'install', `cannot create regular file ${q(dest)}: No such file or directory`); ctx.code = 1; continue; }
      const contenu = lireOctets(cs);
      const modeFinal = mode ?? 0o755;
      if (g.comparer && existe(cd) && type(cd) === 'fichier') {
        const actuel = lireOctets(cd);
        if (actuel.length === contenu.length && actuel.every((x, k) => x === contenu[k]) && disque.mode(cd) === modeFinal && !autreProprietaire && !g.s) continue;
      }
      let sauvegarde = null;
      if (existe(cd) && genreSauvegarde !== null && genreSauvegarde !== 'none') {
        const dossierDest = parent(cd); const base = nomDe(cd);
        const numerotes = disque.lister(dossierDest).map((e) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.~(\\d+)~$`).exec(e.nom)).filter(Boolean).map((m) => Number(m[1]));
        const genre = genreSauvegarde === 'existing' ? (numerotes.length > 0 ? 'numbered' : 'simple') : genreSauvegarde;
        const nom = genre === 'numbered' ? `${nomDe(dest)}.~${Math.max(0, ...numerotes) + 1}~` : `${nomDe(dest)}${suffixe}`;
        sauvegarde = dest.includes('/') ? `${dest.slice(0, dest.lastIndexOf('/') + 1)}${nom}` : nom;
        try { if (existe(chemin(sauvegarde))) await disque.supprimer(chemin(sauvegarde)); await disque.renommer(cd, chemin(sauvegarde)); } catch (e) { err(ctx, 'install', `cannot backup ${q(dest)}: ${texteDisque(e)}`); ctx.code = 1; continue; }
      } else if (existe(cd)) {
        try { await disque.supprimer(cd); } catch (e) { err(ctx, 'install', `cannot remove ${q(dest)}: ${texteDisque(e)}`); ctx.code = 1; continue; }
        if (g.v) ctx.out(`removed ${q(dest)}\n`);
      }
      try { await disque.ecrire(cd, contenu, { creerParents: false, mode: modeFinal }); } catch (e) { err(ctx, 'install', `cannot create regular file ${q(dest)}: ${texteDisque(e)}`); ctx.code = 1; continue; }
      if (disque.mode(cd) !== modeFinal) { try { await disque.definirMode(cd, modeFinal); } catch { /* sans effet */ } }
      if (g.p) { try { await disque.definirDate(cd, disque.info(cs).modifie); } catch { /* sans effet */ } }
      if (g.v) ctx.out(`${q(src)} -> ${q(dest)}${sauvegarde === null ? '' : ` (backup: ${q(sauvegarde)})`}\n`);
      if (g.s) {
        err(ctx, 'strip', `${dest}: file format not recognized`);
        err(ctx, 'install', 'strip process terminated abnormally');
        try { await disque.supprimer(cd); } catch { /* sans effet */ }
        ctx.code = 1; continue;
      }
      if (autreProprietaire) { err(ctx, 'install', `cannot change ownership of ${q(dest)}: Operation not permitted`); ctx.code = 1; }
    }
  }

  void citer;
  return { dd, sync, chown, chgrp, install };
}
