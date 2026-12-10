// La commande `find` du shell simulé : une vraie expression (tests, !, -a, -o, virgule, parenthèses) et des actions
// (-print, -print0, -printf, -delete, -exec … ; et -exec … +, -prune, -quit), comme GNU find. Les dossiers sont parcourus dans l'ordre
// alphabétique (le vrai `find` suit l'ordre du disque, qui n'est pas défini : on ne peut pas faire plus ressemblant).
// Les commandes lancées par -exec passent par le shell lui-même (`o.lancer`) : fonctions, alias et commandes simulées fonctionnent.

import { decoderAnsiC } from './shell-analyse.js';
import { motifLineaire } from './motif-lineaire.js';
import { analyserMode, appliquerMode, droitsTexte } from './shell-chmod.js';
import { formaterDate } from './shell-texte.js';

const TAILLE_DOSSIER = 4096;
const MAX_LOT_OCTETS = 100_000; // « -exec … + » : taille maximale d'une commande (le vrai find découpe aussi)

class ErreurFind extends Error {}


/** Un motif de `find` (« * », « ? », « [a-z] », « \ ») : « * » traverse aussi les « / » (comme fnmatch sans FNM_PATHNAME). */
export function motifFindVersRegex(motif, insensible = false) {
  const el = [];
  let valide = true;
  for (let i = 0; i < motif.length; i++) {
    const c = motif[i];
    if (c === '*') el.push({ etoile: true });
    else if (c === '?') el.push({ q: true });
    else if (c === '\\' && i + 1 < motif.length) { el.push({ c: motif[i + 1] }); i++; }
    else if (c === '[') {
      const f = motif.indexOf(']', i + 2);
      if (f > 0) {
        let classe = motif.slice(i + 1, f);
        if (classe[0] === '!' || classe[0] === '^') classe = `^${classe.slice(1)}`;
        try { el.push({ cl: new RegExp(`[${classe.replace(/\\/g, '\\\\').replace(/\[/g, '\\[')}]`, insensible ? 'si' : 's') }); } catch { valide = false; }
        i = f;
      } else el.push({ c: '[' });
    } else el.push({ c });
  }
  return motifLineaire(valide ? el : [...motif].map((c) => ({ c })), { nocase: insensible });
}

const citer = (s) => `'${s}'`;
const comparer = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `o` : les outils du shell (voir shell.js) + `lancer(argv, io)` : exécute une commande et rend son code ; `cwd()`. */
export function creerFind(o) {
  const { T, disque, chemin, existe, type, maintenant, erreurDisque, lancer, cwd, env, langue } = o;

  async function find(ctx) {
    const args = [...ctx.args];
    const echec = (m) => { ctx.err(m); ctx.code = 1; }; // m est un message déjà complet (« find : … »)
    const fe = (m) => new ErreurFind(T.erreurs.autre('find', m));
    let suivre = 'P'; // P : les liens ne sont pas suivis ; H : seulement ceux de la ligne de commande ; L : tous
    while (args.length > 0 && (args[0] === '-H' || args[0] === '-L' || args[0] === '-P')) suivre = args.shift()[1];
    const departs = [];
    while (args.length > 0 && !args[0].startsWith('-') && !['(', ')', '!', ','].includes(args[0])) departs.push(args.shift());

    // ------------------------------------------------------------------------------ analyse de l'expression
    let profMax = Infinity; let profMin = 0; let profondeurD = false; let aAction = false;
    const lots = []; // les « -exec … + » : { cmd, chemins }
    let k = 0;
    const suivant = () => args[k];
    const argument = (nom) => { if (k >= args.length) throw fe(T.find.manque(nom)); return args[k++]; };
    const entier = (nom) => { const v = argument(nom); if (!/^\d+$/.test(v)) throw new ErreurFind(T.erreurs.nombre('find', v)); return Number(v); };
    const comparaison = (nom, valeur) => { // « n », « +n », « -n » : égal, plus grand, plus petit
      const m = /^([+-]?)(\d+)$/.exec(valeur);
      if (!m) throw new ErreurFind(T.erreurs.nombre('find', valeur));
      const n = Number(m[2]);
      return m[1] === '+' ? (x) => x > n : m[1] === '-' ? (x) => x < n : (x) => x === n;
    };
    const temps = (nom, unite) => {
      const cmp = comparaison(nom, argument(nom));
      return (f) => cmp(unite === 'jour' ? Math.floor((maintenant().getTime() - f.modifie) / 86_400_000) : Math.ceil((maintenant().getTime() - f.modifie) / 60_000));
    };
    const test = (fn) => ({ k: 'test', fn });
    const action = (fn) => { aAction = true; return { k: 'test', fn }; };

    function primaire() {
      const a = args[k++];
      switch (a) {
        case '(': {
          const e = virgule();
          if (args[k] !== ')') throw fe(T.find.parenthese);
          k++; return e;
        }
        case '-true': return test(() => true);
        case '-false': return test(() => false);
        case '-name': case '-iname': { const re = motifFindVersRegex(argument(a), a === '-iname'); return test((f) => re.test(f.nom)); }
        case '-path': case '-wholename': case '-ipath': case '-iwholename': { const re = motifFindVersRegex(argument(a), a[1] === 'i'); return test((f) => re.test(f.disp)); }
        case '-type': {
          const v = argument(a);
          if (!/^[a-z](,[a-z])*$/.test(v) || [...v.replace(/,/g, '')].some((c) => !'fdlbcpsD'.includes(c))) throw fe(T.find.typeInvalide(v));
          const voulus = new Set(v.split(','));
          return test((f) => voulus.has(f.t === 'dossier' ? 'd' : f.t === 'lien' ? 'l' : 'f'));
        }
        case '-perm': {
          const v = argument(a);
          const prefixe = v[0] === '-' || v[0] === '/' ? v[0] : '';
          const texte = prefixe ? v.slice(1) : v;
          const ch = analyserMode(texte);
          if (ch === null) throw fe(`invalid mode ${citer(v)}`);
          const m = appliquerMode(ch, 0, false, 0);
          return test((f) => { const x = f.mode & 0o7777; return prefixe === '-' ? (x & m) === m : prefixe === '/' ? (m === 0 || (x & m) !== 0) : x === m; });
        }
        case '-xtype': {
          const v = argument(a); const voulus = new Set(v.split(','));
          return test((f) => { const cassé = f.t === 'lien' && !existe(f.abs); const x = f.t === 'lien' ? (cassé ? 'l' : type(f.abs) === 'dossier' ? 'd' : 'f') : f.t === 'dossier' ? 'd' : 'f'; return voulus.has(x); });
        }
        case '-executable': case '-readable': case '-writable': {
          const bit = a === '-readable' ? 0o400 : a === '-writable' ? 0o200 : 0o100;
          return test((f) => (f.mode & bit) !== 0);
        }
        case '-lname': case '-ilname': {
          const re = motifFindVersRegex(argument(a), a === '-ilname');
          return test((f) => f.cible !== null && re.test(f.cible));
        }
        case '-empty': return test((f) => (f.t === 'dossier' ? disque.lister(f.abs).length === 0 : disque.info(f.abs).taille === 0));
        case '-size': {
          const v = argument(a);
          const m = /^([+-]?)(\d+)([bcwkMG]?)$/.exec(v);
          if (!m) throw fe(T.find.tailleInvalide(v));
          const unite = { b: 512, c: 1, w: 2, k: 1024, M: 1_048_576, G: 1_073_741_824 }[m[3] || 'b'];
          const n = Number(m[2]);
          const cmp = m[1] === '+' ? (x) => x > n : m[1] === '-' ? (x) => x < n : (x) => x === n;
          return test((f) => cmp(Math.ceil((f.t === 'dossier' ? TAILLE_DOSSIER : disque.info(f.abs).taille) / unite)));
        }
        case '-newer': {
          const ref = argument(a);
          if (!existe(chemin(ref))) throw new ErreurFind(T.erreurs.introuvable('find', ref));
          const t = disque.info(chemin(ref)).modifie;
          return test((f) => f.modifie > t);
        }
        case '-mtime': case '-atime': case '-ctime': { const fn = temps(a, 'jour'); return test(fn); }
        case '-mmin': case '-amin': case '-cmin': { const fn = temps(a, 'minute'); return test(fn); }
        case '-maxdepth': profMax = entier(a); return test(() => true);
        case '-mindepth': profMin = entier(a); return test(() => true);
        case '-depth': profondeurD = true; return test(() => true);
        case '-xdev': case '-mount': case '-noleaf': case '-ignore_readdir_race': case '-noignore_readdir_race': return test(() => true);
        case '-prune': return test((f) => { f.elaguer = true; return true; });
        case '-quit': return action(() => { throw ARRET; }); // une action : pas d'affichage implicite (comme GNU find)
        case '-print': return action((f) => { ctx.out(`${f.disp}\n`); return true; });
        case '-ls': return action((f) => { ctx.out(`${ligneLs(f)}\n`); return true; });
        case '-print0': return action((f) => { ctx.out(`${f.disp}\0`); return true; });
        case '-printf': { const fmt = decoderAnsiC(argument(a)); return action((f) => { ctx.out(formater(fmt, f)); return true; }); }
        case '-delete': profondeurD = true; return action((f) => supprimerNoeud(f));
        case '-exec': {
          const cmd = [];
          let mode = null;
          while (k < args.length) {
            const x = args[k++];
            if (x === ';') { mode = ';'; break; }
            if (x === '+' && cmd.at(-1) === '{}') { mode = '+'; break; }
            cmd.push(x);
          }
          if (mode === null || cmd.length === 0 || (mode === '+' && cmd.length < 2)) throw fe(T.find.execSansFin(a));
          if (mode === ';') return action(async (f) => (await executer(cmd.map((x) => x.split('{}').join(f.disp)))) === 0);
          const lot = { cmd: cmd.slice(0, -1), chemins: [] };
          lots.push(lot);
          return action((f) => { lot.chemins.push(f.disp); return true; });
        }
        default:
          if (a.startsWith('-')) throw fe(T.find.predicatInconnu(a));
          throw fe(T.find.apresExpression(a));
      }
    }
    function non() {
      if (k < args.length && (args[k] === '!' || args[k] === '-not')) { k++; const e = non(); return { k: 'non', a: e }; }
      if (k >= args.length) throw fe(T.find.manque(args.at(-1) ?? 'find'));
      return primaire();
    }
    function et() {
      let e = non();
      while (k < args.length && !['-o', '-or', ',', ')'].includes(args[k])) {
        if (args[k] === '-a' || args[k] === '-and') k++;
        e = { k: 'et', a: e, b: non() };
      }
      return e;
    }
    function ou() {
      let e = et();
      while (k < args.length && (args[k] === '-o' || args[k] === '-or')) { k++; e = { k: 'ou', a: e, b: et() }; }
      return e;
    }
    function virgule() {
      let e = ou();
      while (k < args.length && args[k] === ',') { k++; e = { k: 'virg', a: e, b: ou() }; }
      return e;
    }

    let expr = null;
    try {
      if (args.length > 0) {
        expr = virgule();
        if (k < args.length) throw fe(args[k] === ')' ? T.find.parentheseFermante : T.find.apresExpression(args[k]));
      }
    } catch (e) {
      if (!(e instanceof ErreurFind)) throw e;
      echec(e.message); return;
    }
    const impression = { k: 'test', fn: (f) => { ctx.out(`${f.disp}\n`); return true; } };
    if (expr === null) expr = impression; else if (!aAction) expr = { k: 'et', a: expr, b: impression };

    // ------------------------------------------------------------------------------ évaluation
    const ARRET = Symbol('quit');
    let arret = false;
    const ioEnfant = { entree: null, tty: false, out: (s) => ctx.out(s), err: (s) => { ctx.flux.erreur += s; } };
    async function executer(argv) {
      const c = await lancer(argv, ioEnfant);
      if (c === 255) { ctx.code = 124; arret = true; throw ARRET; }
      return c;
    }
    function supprimerNoeud(f) {
      if (f.disp === '.') return true;
      const dir = cwd();
      if (f.abs === '/' || dir === f.abs || dir.startsWith(`${f.abs}/`)) { ctx.err(T.erreurs.autre('find', T.find.supprimerCourant(f.disp))); ctx.code = 1; return false; }
      if (f.t === 'dossier' && disque.lister(f.abs).length > 0) { ctx.err(T.erreurs.nonVide('find', f.disp)); ctx.code = 1; return false; }
      return disque.supprimer(f.abs).then(() => true, (e) => { erreurDisque('find', ctx, e, f.disp); return false; });
    }
    /** `-ls` : « inode blocs droits liens utilisateur groupe taille date nom », comme `ls -dils`. */
    function ligneLs(f) {
      const info = disque.infoLien(f.abs);
      const blocs = f.t === 'dossier' ? 4 : Math.ceil(info.taille / 4096) * 4;
      const user = env?.get('USER') ?? 'dev';
      const d = new Date(info.modifie || 0); const maint = maintenant();
      const recent = maint - d >= -3600_000 && maint - d < 182.5 * 86400_000;
      const date = formaterDate(d, recent ? (langue === 'fr' ? '%e %b %H:%M' : '%b %e %H:%M') : (langue === 'fr' ? '%e %b  %Y' : '%b %e  %Y'), { langue });
      const nom = f.t === 'lien' ? `${f.disp} -> ${f.cible}` : f.disp;
      return `${String(disque.inode(f.abs)).padStart(9)} ${String(blocs).padStart(6)} ${f.t === 'dossier' ? 'd' : f.t === 'lien' ? 'l' : '-'}${droitsTexte(f.mode)} ${String(info.liens ?? 1).padStart(3)} ${user.padEnd(8)} ${user.padEnd(8)} ${String(f.t === 'dossier' ? TAILLE_DOSSIER : info.taille).padStart(8)} ${date} ${nom}`;
    }
    function formater(fmt, f) {
      let s = '';
      for (let i = 0; i < fmt.length; i++) {
        if (fmt[i] !== '%') { s += fmt[i]; continue; }
        const c = fmt[++i];
        if (c === '%') s += '%';
        else if (c === 'p') s += f.disp;
        else if (c === 'f') s += f.nom;
        else if (c === 'h') { const j = f.disp.lastIndexOf('/'); s += j < 0 ? '.' : j === 0 ? '/' : f.disp.slice(0, j); }
        else if (c === 'P') s += f.rel;
        else if (c === 's') s += String(f.t === 'dossier' ? TAILLE_DOSSIER : disque.info(f.abs).taille);
        else if (c === 'y') s += f.t === 'dossier' ? 'd' : f.t === 'lien' ? 'l' : 'f';
        else if (c === 'm') s += (f.mode & 0o7777).toString(8);
        else if (c === 'M') s += `${f.t === 'dossier' ? 'd' : f.t === 'lien' ? 'l' : '-'}${droitsTexte(f.mode)}`;
        else if (c === 'l') s += f.cible ?? '';
        else if (c === 'd') s += String(f.prof);
        else if (c === 'i') s += String(disque.inode(f.abs));
        else if (c === 'n') s += String(disque.infoLien(f.abs).liens ?? 1);
        else if (c === 'u' || c === 'g') s += env?.get('USER') ?? 'dev';
        else if (c === 'U' || c === 'G') s += '1000';
        else if (c === 'k') s += String(f.t === 'dossier' ? 4 : Math.ceil(disque.infoLien(f.abs).taille / 4096) * 4);
        else if (c === 'b') s += String(f.t === 'dossier' ? 8 : Math.ceil(disque.infoLien(f.abs).taille / 4096) * 8);
        else s += `%${c ?? ''}`;
      }
      return s;
    }
    async function evaluer(n, f) {
      switch (n.k) {
        case 'test': return (await n.fn(f)) === true;
        case 'non': return !(await evaluer(n.a, f));
        case 'et': return (await evaluer(n.a, f)) && (await evaluer(n.b, f));
        case 'ou': return (await evaluer(n.a, f)) || (await evaluer(n.b, f));
        default: await evaluer(n.a, f); return evaluer(n.b, f); // virgule
      }
    }
    const infoLien = (c) => { try { return c === '/' ? null : disque.infoLien(c); } catch { return null; } };
    async function visiter(abs, disp, nom, prof, rel, ancetres = [], suivreCe = suivre === 'L' || (suivre === 'H' && prof === 0) || (prof === 0 && /\/$/.test(disp) && disp.length > 1)) {
      if (arret) return;
      const li = infoLien(abs);
      let t; let cible = null; let i; let reel = abs;
      if (li?.lien) {
        cible = li.cible;
        if (suivreCe && existe(abs)) { i = disque.info(abs); t = i.type; try { reel = disque.cheminReel(abs); } catch { reel = abs; } } else { t = 'lien'; i = li; }
      } else { t = type(abs); i = disque.info(abs); }
      const f = { abs, disp, nom, rel, t, prof, modifie: i.modifie, mode: i.mode ?? (t === 'dossier' ? 0o755 : 0o644), cible, elaguer: false };
      if (t === 'dossier' && ancetres.includes(reel)) { ctx.err(`find: File system loop detected; the following directory is part of the cycle: ‘${disp}’`); ctx.code = 1; return; }
      const dedans = prof >= profMin;
      if (!profondeurD && dedans) await evaluer(expr, f);
      if (t === 'dossier' && prof < profMax && !f.elaguer && !arret) {
        const base = disp.replace(/\/$/, '');
        for (const e of disque.lister(abs).sort((a, b) => comparer(a.nom, b.nom))) {
          await visiter(e.chemin, `${base}/${e.nom}`, e.nom, prof + 1, rel === '' ? e.nom : `${rel}/${e.nom}`, [...ancetres, reel], suivre === 'L');
          if (arret) return;
        }
      }
      if (profondeurD && dedans && !arret) await evaluer(expr, f);
    }

    try {
      for (const arg of departs.length > 0 ? departs : ['.']) {
        const c = chemin(arg);
        if (!existe(c) && infoLien(c) === null) { ctx.err(T.erreurs.introuvable('find', arg)); ctx.code = 1; continue; }
        const nom = arg.replace(/\/+$/, '').split('/').pop() || '/';
        try { await visiter(c, arg, nom, 0, ''); } catch (e) { if (e !== ARRET) throw e; arret = true; }
        if (arret) break;
      }
    } finally {
      // « -exec … + » : les chemins réunis sont donnés par paquets à une seule commande
      for (const lot of lots) {
        let reste = lot.chemins;
        while (reste.length > 0) {
          let n = 0; let taille = lot.cmd.join(' ').length;
          while (n < reste.length && (n === 0 || taille + reste[n].length + 1 <= MAX_LOT_OCTETS)) { taille += reste[n].length + 1; n++; }
          try {
            const c = await lancer([...lot.cmd, ...reste.slice(0, n)], ioEnfant);
            if (c === 255) { ctx.code = 124; break; }
            if (c !== 0 && ctx.code === 0) ctx.code = 1;
          } catch (e) { if (e !== ARRET) throw e; break; }
          reste = reste.slice(n);
        }
      }
    }
  }

  return { find };
}
