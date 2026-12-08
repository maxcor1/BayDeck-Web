// Les commandes qui parlent du « système » simulé : id, groups, tty, nice, nohup, ulimit.
// Le terminal simule un seul utilisateur (la variable USER, uid 1000) et deux comptes système (root, nobody). Options, messages (en anglais, comme GNU)
// et codes de sortie : coreutils 9.12 et bash 5.3, comparés aux vrais outils.

import { lireOptions } from './shell-outils-gnu.js';
import { outilsLecture } from './shell-commandes-gnu.js';

/** quote() de GNU dans une locale UTF-8 : toujours entre ‘ ’. */
const citerToujours = (s) => `‘${s}’`;
import { AIDE_GNU } from './textes-gnu-aide.js';

const encodeur = new TextEncoder();

/** Les limites de `ulimit` : [option, libellé, unité, valeur souple, valeur dure], dans l'ordre de `ulimit -a`. 'U' = illimité. */
const U = Infinity;
const LIMITES = [
  ['R', 'real-time non-blocking time', 'microseconds', U, U], ['c', 'core file size', 'blocks', U, U], ['d', 'data seg size', 'kbytes', U, U], ['e', 'scheduling priority', null, 0, 0],
  ['f', 'file size', 'blocks', U, U], ['i', 'pending signals', null, 31451, 31451], ['l', 'max locked memory', 'kbytes', 8192, 8192], ['m', 'max memory size', 'kbytes', U, U],
  ['n', 'open files', null, 524288, 524288], ['p', 'pipe size', '512 bytes', 8, 8], ['q', 'POSIX message queues', 'bytes', 819200, 819200], ['r', 'real-time priority', null, 0, 0],
  ['s', 'stack size', 'kbytes', 8192, U], ['t', 'cpu time', 'seconds', U, U], ['u', 'max user processes', null, 31451, 31451], ['v', 'virtual memory', 'kbytes', U, U],
  ['x', 'file locks', null, U, U],
];

/**
 * `o` : { T, h (chemin, existe, type, droit, lireOctets…), env (variables), lancer(argv, io) → code, existeProgramme(nom) → bool }.
 * Les commandes qui en lancent une autre (nice, nohup) reçoivent `lancer` de l'interpréteur.
 */
export function creerCommandesSysteme(o) {
  const { T, h } = o;
  const { err, essayer } = outilsLecture({ T, chemin: h.chemin, existe: h.existe, type: h.type, lireOctets: h.lireOctets });
  const utilisateur = () => o.env.get('USER') ?? 'dev';
  /** Les comptes connus : nom → { uid, gid, groupe }. */
  const comptes = () => new Map([['root', { uid: 0, gid: 0 }], [utilisateur(), { uid: 1000, gid: 1000 }], ['nobody', { uid: 65534, gid: 65534 }]]);
  const trouverCompte = (arg, parNumero) => {
    const c = comptes();
    if (c.has(arg)) return [arg, c.get(arg)];
    if (parNumero && /^\d+$/.test(arg)) for (const [n, v] of c) if (v.uid === Number(arg)) return [n, v];
    return null;
  };

  // ------------------------------------------------------------------------------------------------- id
  function id(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { a: 'a', g: 'g', G: 'G', n: 'n', r: 'r', u: 'u', z: 'z', Z: 'Z' }, longues: { context: 'Z', group: 'g', groups: 'G', name: 'n', real: 'r', user: 'u', zero: 'z', help: 'aide', version: 'version' } });
    if (lu.erreur) { err(ctx, 'id', lu.erreur); essayer(ctx, 'id'); ctx.code = 1; return; }
    const op = lu.o;
    if (op.Z) { err(ctx, 'id', '--context (-Z) works only on an SELinux-enabled kernel'); ctx.code = 1; return; }
    const choix = [op.u, op.g, op.G].filter(Boolean).length;
    if (choix > 1) { err(ctx, 'id', 'cannot print "only" of more than one choice'); ctx.code = 1; return; }
    if (choix === 0 && (op.n || op.r)) { err(ctx, 'id', 'printing only names or real IDs requires -u, -g, or -G'); ctx.code = 1; return; }
    if (choix === 0 && op.z) { err(ctx, 'id', 'option --zero not permitted in default format'); ctx.code = 1; return; }
    const sep = op.z ? '\0' : '\n';
    const cibles = lu.reste.length > 0 ? lu.reste : [null];
    for (const cible of cibles) {
      let nom; let c;
      if (cible === null) { nom = utilisateur(); c = comptes().get(nom); } else {
        const t = trouverCompte(cible, true);
        if (!t) { err(ctx, 'id', `${citerToujours(cible)}: no such user`); ctx.code = 1; continue; }
        [nom, c] = t;
      }
      const groupe = nom; // le groupe principal porte le nom du compte
      if (op.u) ctx.out(`${op.n ? nom : c.uid}${sep}`);
      else if (op.g) ctx.out(`${op.n ? groupe : c.gid}${sep}`);
      else if (op.G) ctx.out(`${op.n ? groupe : c.gid}${sep}`);
      else ctx.out(`uid=${c.uid}(${nom}) gid=${c.gid}(${groupe}) groups=${c.gid}(${groupe})${sep}`);
    }
  }

  // ------------------------------------------------------------------------------------------------- groups
  function groups(ctx) {
    const lu = lireOptions(ctx.args, { longues: { help: 'aide', version: 'version' } });
    if (lu.erreur) { err(ctx, 'groups', lu.erreur); essayer(ctx, 'groups'); ctx.code = 1; return; }
    if (lu.reste.length === 0) { ctx.out(`${utilisateur()}\n`); return; }
    for (const nom of lu.reste) {
      if (!comptes().has(nom)) { err(ctx, 'groups', `${citerToujours(nom)}: no such user`); ctx.code = 1; continue; }
      ctx.out(`${nom} : ${nom}\n`);
    }
  }

  // ------------------------------------------------------------------------------------------------- tty
  function tty(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { s: 's' }, longues: { silent: 's', quiet: 's', help: 'aide', version: 'version' } });
    if (lu.erreur) { err(ctx, 'tty', lu.erreur); essayer(ctx, 'tty'); ctx.code = 2; return; }
    if (lu.reste.length > 0) { err(ctx, 'tty', `extra operand ${citerToujours(lu.reste[0])}`); essayer(ctx, 'tty'); ctx.code = 2; return; }
    const terminal = ctx.tty === true && !ctx.entree;
    if (!lu.o.s) ctx.out(terminal ? '/dev/pts/0\n' : 'not a tty\n');
    ctx.code = terminal ? 0 : 1;
  }

  // ------------------------------------------------------------------------------------------------- nice
  let gentillesse = 0; // la « niceness » courante, héritée par les commandes lancées par nice
  const bornee = (v) => Math.max(-20, Math.min(19, v));
  /** Une commande du terminal que `execvp` trouverait (pas un builtin ni une fonction) : { code } en cas d'échec, `null` si elle existe. */
  function verifierProgramme(nom) {
    if (o.existeProgramme(nom)) return null;
    if (nom.includes('/')) { const c = h.chemin(nom); if (h.existe(c) && h.type(c) !== 'dossier' && !h.droit(c, 1)) return { code: 126, raison: 'Permission denied' }; }
    return { code: 127, raison: 'No such file or directory' };
  }
  async function nice(ctx) {
    const args = [...ctx.args]; let ajust = null; let i = 0;
    const erreurEntier = (v) => { ctx.err(T.erreurs.autre('nice', `invalid adjustment ${citerToujours(v)}`)); ctx.code = 125; };
    const lire = (v) => { const m = /^[ \t\n\v\f\r]*([+-]?\d+)$/.exec(v); return m ? Number(m[1]) : null; };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (/^-[0-9]+$/.test(a) || /^--[0-9]+$/.test(a)) { ajust = Number(a.replace(/^-+/, '')) * (a.startsWith('--') ? 1 : 1); continue; }
      if (a === '-n' || a === '--adjustment') {
        if (args[i + 1] === undefined) { ctx.err(T.erreurs.autre('nice', `option requires an argument -- 'n'`)); essayer(ctx, 'nice'); ctx.code = 125; return; }
        const v = lire(args[++i]); if (v === null) { erreurEntier(args[i]); return; } ajust = v; continue;
      }
      if (/^-n./.test(a)) { const v = lire(a.slice(2)); if (v === null) { erreurEntier(a.slice(2)); return; } ajust = v; continue; }
      if (/^--adjustment=/.test(a)) { const v = lire(a.slice(13)); if (v === null) { erreurEntier(a.slice(13)); return; } ajust = v; continue; }
      if (/^--adj/.test(a) && !a.includes('=')) { // abréviation de --adjustment
        if (args[i + 1] === undefined) { ctx.err(T.erreurs.autre('nice', `option '${a}' requires an argument`)); essayer(ctx, 'nice'); ctx.code = 125; return; }
        const v = lire(args[++i]); if (v === null) { erreurEntier(args[i]); return; } ajust = v; continue;
      }
      if (a === '--help') { ctx.out(AIDE_GNU.nice?.aide ?? ''); return; }
      if (a === '--version') { ctx.out(AIDE_GNU.nice?.version ?? ''); return; }
      if (a.startsWith('-') && a !== '-') {
        ctx.err(T.erreurs.autre('nice', a.startsWith('--') ? `unrecognized option '${a}'` : `invalid option -- '${a[1]}'`)); essayer(ctx, 'nice'); ctx.code = 125; return;
      }
      break;
    }
    const commande = args.slice(i);
    if (commande.length === 0) {
      if (ajust !== null) { ctx.err(T.erreurs.autre('nice', 'a command must be given with an adjustment')); essayer(ctx, 'nice'); ctx.code = 125; return; }
      ctx.out(`${gentillesse}\n`); return;
    }
    const avant = gentillesse;
    const voulu = bornee(avant + (ajust ?? 10));
    if (voulu < avant) ctx.err(T.erreurs.autre('nice', 'cannot set niceness: Permission denied')); // seul root peut baisser la valeur
    else gentillesse = voulu;
    const echec = verifierProgramme(commande[0]);
    if (echec) { ctx.err(T.erreurs.autre('nice', `${citerToujours(commande[0])}: ${echec.raison}`)); ctx.code = echec.code; gentillesse = avant; return; }
    try { ctx.code = await o.lancer(commande, ctx.io); } finally { gentillesse = avant; }
  }

  // ------------------------------------------------------------------------------------------------- nohup
  async function nohup(ctx) {
    const args = [...ctx.args];
    if (args[0] === '--help') { ctx.out(AIDE_GNU.nohup?.aide ?? ''); return; }
    if (args[0] === '--version') { ctx.out(AIDE_GNU.nohup?.version ?? ''); return; }
    if (args[0] === '--') args.shift();
    else if (args[0]?.startsWith('-') && args[0] !== '-') {
      ctx.err(T.erreurs.autre('nohup', args[0].startsWith('--') ? `unrecognized option '${args[0]}'` : `invalid option -- '${args[0][1]}'`)); essayer(ctx, 'nohup'); ctx.code = 125; return;
    }
    if (args.length === 0) { ctx.err(T.erreurs.autre('nohup', 'missing operand')); essayer(ctx, 'nohup'); ctx.code = 125; return; }
    const ecran = ctx.tty === true;
    const entreeTerminal = ecran && !ctx.entree;
    const echec = verifierProgramme(args[0]);
    // les messages de nohup, avant de lancer la commande
    if (ecran || entreeTerminal) {
      const m = entreeTerminal && ecran ? "ignoring input and appending output to 'nohup.out'" : ecran ? "appending output to 'nohup.out'" : 'ignoring input';
      ctx.err(T.erreurs.autre('nohup', m));
    }
    if (echec) { ctx.err(T.erreurs.autre('nohup', `failed to run command '${args[0]}': ${echec.raison}`)); ctx.code = echec.code === 126 ? 126 : 127; return; }
    if (!ecran) { ctx.code = await o.lancer(args, ctx.io); return; }
    // sortie à l'écran : tout va dans nohup.out (en fin de fichier)
    let texte = '';
    const io = { ...ctx.io, tty: false, out: (s) => { texte += s; }, err: (s) => { texte += s; } };
    try { ctx.code = await o.lancer(args, io); } finally {
      const fichier = h.chemin('nohup.out');
      const ancien = h.existe(fichier) ? new TextDecoder().decode(h.lireOctets(fichier)) : '';
      try { await o.ecrire(fichier, encodeur.encode(ancien + texte), h.existe(fichier) ? undefined : 0o600); } catch { /* disque plein ou refusé : la sortie est perdue, comme sur un disque refusé */ }
    }
  }

  // ------------------------------------------------------------------------------------------------- ulimit
  /** Les limites courantes : option → { s, d } (souple et dure). */
  const etat = new Map(LIMITES.map(([k, , , s, d]) => [k, { s, d }]));
  const libelle = new Map(LIMITES.map(([k, nom, unite]) => [k, { nom, unite }]));
  const texteLimite = (v) => (v === U ? 'unlimited' : String(v));
  const USAGE_ULIMIT = 'ulimit: usage: ulimit [-SHabcdefiklmnpqrstuvxPRT] [limit]';
  function ulimit(ctx) {
    const args = ctx.args; let dure = false; let souple = false; let tout = false; const choisies = []; let valeur = null; let i = 0;
    const invalide = (l) => { ctx.err(T.erreurs.autre('ulimit', `-${l}: invalid option`)); ctx.err(USAGE_ULIMIT); ctx.code = 2; };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (!/^-./.test(a)) break;
      for (let k = 1; k < a.length; k++) {
        const l = a[k];
        if (l === 'S') souple = true; else if (l === 'H') dure = true; else if (l === 'a') tout = true; else if (libelle.has(l)) {
          choisies.push(l);
          if (k + 1 < a.length) { valeur = a.slice(k + 1); break; } // « -n100 » : la fin du mot est la valeur (et « -fH » : valeur « H », invalide)
        } else { invalide(l); return; }
      }
      if (valeur !== null) { i++; break; }
    }
    if (valeur === null && i < args.length) valeur = args[i];
    if (tout) {
      for (const [k] of LIMITES) ctx.out(`${ligne(k, libelle.get(k).nom, libelle.get(k).unite)} ${texteLimite(dure ? etat.get(k).d : etat.get(k).s)}\n`);
      return;
    }
    const liste = choisies.length > 0 ? choisies : ['f'];
    if (valeur === null) {
      for (const k of liste) {
        const v = dure && !souple ? etat.get(k).d : etat.get(k).s;
        if (liste.length > 1) ctx.out(`${ligne(k, libelle.get(k).nom, libelle.get(k).unite)} ${texteLimite(v)}\n`); else ctx.out(`${texteLimite(v)}\n`);
      }
      return;
    }
    for (const k of liste) {
      const e = etat.get(k); let v;
      if (valeur === 'unlimited') v = U; else if (valeur === 'hard') v = e.d; else if (valeur === 'soft') v = e.s;
      else if (/^[0-9]+$/.test(valeur)) v = Number(valeur);
      else { ctx.err(T.erreurs.autre('ulimit', `${valeur}: invalid number`)); ctx.code = 1; return; }
      const nouvelleDure = souple && !dure ? e.d : v;
      const nouvelleSouple = dure && !souple ? e.s : v;
      const refus = (raison) => { ctx.err(T.erreurs.autre('ulimit', `${libelle.get(k).nom}: cannot modify limit: ${raison}`)); ctx.code = 1; };
      if (nouvelleDure > e.d) { refus('Operation not permitted'); return; }
      if (nouvelleSouple > nouvelleDure) { refus('Invalid argument'); return; }
      e.s = nouvelleSouple; e.d = nouvelleDure;
    }
  }
  /** « core file size              (blocks, -c) » : le libellé et l'unité, alignés sur 40 colonnes comme dans bash (au moins deux espaces). */
  function ligne(k, nom, unite) {
    const fin = unite === null ? `(-${k})` : `(${unite}, -${k})`;
    return `${nom}${' '.repeat(Math.max(2, 40 - nom.length - fin.length))}${fin}`;
  }

  return { id, groups, tty, nice, nohup, ulimit };
}
