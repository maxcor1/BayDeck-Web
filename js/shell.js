// Le shell simulé : les commandes courantes qui agissent sur le disque virtuel, et le lien avec l'interpréteur (shell-interprete.js)
// qui lit les scripts (variables, tubes, redirections, if/for/while, fonctions…). AUCUN programme n'est lancé : tout est écrit ici en
// JavaScript. Fonctions sans page web, testées avec `node --test`. Les messages viennent d'un objet de textes (voir textes-terminal-*.js).

import { normaliser, parent, nomDe, joindre, ErreurDisque, LIMITES } from './disque.js';
import { decoderBrut } from './texte.js';
import { creerCommandesTexte } from './shell-commandes-texte.js';
import { analyserOptionsCat, catTexte, lireDate, formaterDate } from './shell-texte.js';
import { analyserOptionsTouch, lireStampTouch } from './shell-touch.js';
import { analyserOptionsCmp, comparerCmp } from './shell-cmp.js';
import { creerCommandesGnu } from './shell-commandes-gnu.js';
import { creerCommandesDd } from './shell-commandes-dd.js';
import { creerCommandesEtat } from './shell-commandes-etat.js';
import { creerNumfmt } from './shell-numfmt.js';
import { creerCommandesGnuTexte } from './shell-commandes-gnu-texte.js';
import { comparateurNoms } from './shell-aides.js';
import { lireOptions, lireTabulations, developperTabs, reduireTabs, ligneFactor, crcPosix, sommeSum, encoderBase32, decoderBase32, joindreFichiers, analyserOptionsJoin } from './shell-outils-gnu.js';
import { analyserOptionsWc, compterTexte, formaterWc } from './shell-wc.js';
import { analyserOptionsOd, formaterOd, chainesOd } from './shell-od.js';
import { analyserOptionsMktemp, construireNomTemporaire, caracteresAuHasard } from './shell-mktemp.js';
import { creerCommandesFichiers } from './shell-commandes-fichiers.js';
import { creerCommandesLiens, citerNom } from './shell-commandes-liens.js';
import { analyserMode, appliquerMode, droitsTexte } from './shell-chmod.js';
import { creerCommandesArchives } from './shell-commandes-archives.js';
import { creerCommandeNode } from './shell-commande-node.js';
import { creerFind } from './shell-find.js';
import { creerAwk } from './shell-awk.js';
import { motifEtendu, aGroupeEtendu } from './shell-motif.js';
import { creerInterprete, LIMITE_SORTIE as LIMITE } from './shell-interprete.js';
import { estIncomplet, decoderAnsiC } from './shell-analyse.js';
import { CHEMIN_DEPART } from './shell-recherche.js';
import { motifLineaire } from './motif-lineaire.js';
import { developper as developperHistorique, ErreurHistorique, creerCommandesHistorique } from './shell-historique.js';

export const LIMITE_SORTIE = LIMITE;


// ------------------------------------------------------------------------------------- chemins et jokers
/** Chemin absolu du disque pour `arg` (relatif à `cwd`) ; gère « . » et « .. » (on ne sort pas de la racine). */
export function resoudreChemin(cwd, arg) {
  const morceaux = arg.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
  for (const m of arg.split('/')) {
    if (m === '' || m === '.') continue;
    if (m === '..') morceaux.pop(); else morceaux.push(m);
  }
  return `/${morceaux.join('/')}`;
}

/**
 * Un motif de joker (« * », « ? », « [abc] ») en expression régulière. `masque[k]` (facultatif) dit si le caractère k peut être un joker :
 * un « * » entre guillemets (masque faux) reste une simple étoile.
 */
export function jokerVersRegex(motif, nocase = false, masque = null) {
  const cs = [...motif];
  const el = [];
  let valide = true;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]; const joker = masque === null || masque[i] === true;
    if (c === '*' && joker) el.push({ etoile: true });
    else if (c === '?' && joker) el.push({ q: true });
    else if (c === '[' && joker) {
      const f = cs.indexOf(']', i + 2);
      if (f > 0) {
        let classe = cs.slice(i + 1, f).join(''); if (classe[0] === '!') classe = `^${classe.slice(1)}`;
        try { el.push({ cl: new RegExp(`[${classe.replace(/\\/g, '\\\\')}]`, nocase ? 'i' : '') }); } catch { valide = false; }
        i = f;
      } else el.push({ c: '[' });
    } else el.push({ c });
  }
  // classe invalide (« [z-a] ») : le motif est pris à la lettre
  return motifLineaire(valide ? el : cs.map((c) => ({ c })), { nocase, horsBarre: true });
}

// ---------------------------------------------------------------------------------------------------- shell
/**
 * @param disque    le disque virtuel
 * @param textes    les textes du terminal (textes-terminal-*.js)
 * @param options   { racine : dossier de départ, texteErreurDisque(e), maintenant(), ouvrir(chemin) : ouvre un fichier dans l'éditeur,
 *                    utilisateur, machine, couleurs : ajouter des couleurs ANSI quand la sortie va à l'écran,
 *                    lireLigne(invite) : promesse du texte tapé pour `read` quand rien n'est redirigé (null : pas de lecture possible),
 *                    executerNode(ent, options) : lance `node` dans un cadre isolé (voir node-isole.js) ; null : la commande `node` n'existe pas }
 */
export function creerShell(optionsShell) {
  const { disque: disqueReel, textes, racine = '/', texteErreurDisque = (e) => e.message, maintenant = () => new Date(), ouvrir = null, utilisateur = 'dev', machine = 'baydeck', git = null, couleurs = true, lireLigne = null, executerNode = null, delaiNodeMs, surSortieFond = null } = optionsShell;
  // Fichiers « fantômes » : « <(cmd) » et « >(cmd) » donnent un chemin /dev/fd/N que les commandes lisent ou écrivent comme un fichier.
  // Ils vivent en mémoire (jamais sur le disque ni dans l'arbre des projets) et sont libérés à la fin de la commande qui les utilise.
  const fantomes = new Map(); // chemin → { octets }
  let prochainFd = 63;
  const MAX_FANTOMES = 50;
  const encodeur = new TextEncoder();
  let umaskShell = 0o022; // les droits retirés aux fichiers créés (commande « umask »)
  /** Le propriétaire a-t-il ce droit (4 lire, 2 écrire, 1 traverser/exécuter) ? Sans réglage, un fichier est rw- et un dossier rwx : rien n'est refusé. */
  const droit = (c, bit) => {
    if (fantomes.has(c)) return true;
    try { return ((disqueReel.mode(c) >> 6) & bit) !== 0; } catch { return true; }
  };
  const refuser = (c) => { throw new ErreurDisque('refuse', `permission refusée : ${c}`, { chemin: c }); };
  /** Tous les dossiers qui mènent à `c` doivent pouvoir être traversés (droit x), comme sous Linux. */
  const traversee = (c) => {
    if (fantomes.has(c)) return;
    let reel; try { reel = disqueReel.cheminReel(parent(c)); } catch { return; }
    const morceaux = reel.split('/').filter(Boolean);
    for (let k = 1; k <= morceaux.length; k++) {
      const p = `/${morceaux.slice(0, k).join('/')}`;
      if (disqueReel.type(p) === 'fichier') throw new ErreurDisque('fichier', `« ${p} » est un fichier, pas un dossier`, { chemin: p }); // « f/x » avec f fichier : Not a directory
      if (!droit(p, 1)) refuser(c);
    }
  };
  const dossierOuvert = (c) => { traversee(c); const p = parent(c); if (p !== '/' && disqueReel.type(p) === 'fichier') throw new ErreurDisque('fichier', `« ${p} » est un fichier, pas un dossier`, { chemin: p }); if (p !== '/' && !(droit(p, 2) && droit(p, 1))) refuser(c); }; // créer, supprimer ou renommer : écrire dans le dossier
  // Les fichiers spéciaux de /dev : ils n'existent pas sur le disque virtuel, mais les commandes les lisent et y écrivent comme sous Linux.
  const PERIPHERIQUES = { '/dev/null': { majeur: 1, mineur: 3, octets: 0 }, '/dev/zero': { majeur: 1, mineur: 5, octets: 262144 }, '/dev/random': { majeur: 1, mineur: 8, octets: 4096 }, '/dev/urandom': { majeur: 1, mineur: 9, octets: 262144 }, '/dev/tty': { majeur: 5, mineur: 0, octets: 0 } };
  const estPeriph = (c) => { try { return Boolean(disque.info(c).peripherique); } catch { return false; } };
  const periph = (c) => (Object.hasOwn(PERIPHERIQUES, c) && !disqueReel.existe(c) ? PERIPHERIQUES[c] : null);
  const dossierDev = (c) => c === '/dev' && !disqueReel.existe('/dev');
  const octetsPeriph = (c) => {
    const p = PERIPHERIQUES[c]; const r = new Uint8Array(p.octets);
    if (c === '/dev/urandom' || c === '/dev/random') for (let i = 0; i < r.length; i += 65536) crypto.getRandomValues(r.subarray(i, Math.min(i + 65536, r.length)));
    for (let i = 0; i < r.length; i++) r[i] &= 0x7f; // les flux du terminal sont du texte : des octets ASCII seulement
    return r;
  };
  const infoPeriph = (c) => ({ chemin: c, nom: c.slice(5), type: 'fichier', taille: 0, modifie: new Date(maintenant()).getTime(), mode: 0o666, liens: 1, peripherique: { majeur: PERIPHERIQUES[c].majeur, mineur: PERIPHERIQUES[c].mineur }, lien: false, cible: null });
  const disque = new Proxy(disqueReel, {
    get(cible, cle) {
      const v = Reflect.get(cible, cle);
      if (typeof v !== 'function') return v;
      if (cle === 'existe') return (c) => periph(c) !== null || dossierDev(c) || (fantomes.size > 0 && fantomes.has(c)) || v.call(cible, c);
      if (cle === 'type') return (c) => (periph(c) ? 'fichier' : dossierDev(c) ? 'dossier' : fantomes.size > 0 && fantomes.has(c) ? 'fichier' : v.call(cible, c));
      if (cle === 'info' || cle === 'infoLien') return (c) => (periph(c) ? infoPeriph(c) : dossierDev(c) ? { chemin: '/dev', nom: 'dev', type: 'dossier', taille: 0, modifie: new Date(maintenant()).getTime(), mode: 0o755, liens: 2, lien: false, cible: null } : v.call(cible, c));
      if (cle === 'mode') return (c) => (periph(c) ? 0o666 : dossierDev(c) ? 0o755 : v.call(cible, c));
      if (cle === 'inode') return (c) => (periph(c) || dossierDev(c) ? 100 + Object.keys(PERIPHERIQUES).indexOf(c) : v.call(cible, c));
      if (cle === 'cheminReel') return (c, o) => (periph(c) || dossierDev(c) ? c : v.call(cible, c, o));
      // Les droits (chmod) ne comptent que pour le terminal : l'explorateur et l'éditeur, eux, n'en tiennent pas compte.
      if (cle === 'lire') return (c) => { if (periph(c)) return octetsPeriph(c); if (dossierDev(c)) throw new ErreurDisque('dossier', c, { chemin: c }); if (fantomes.has(c)) return fantomes.get(c).octets; traversee(c); return droit(c, 4) ? v.call(cible, c) : refuser(c); };
      if (cle === 'lister') return (c) => { if (dossierDev(c)) return Object.keys(PERIPHERIQUES).map(infoPeriph); traversee(c); return droit(c, 4) ? v.call(cible, c) : refuser(c); };
      if (cle === 'ecrire') {
        return async (c, contenu, opts) => {
          if (periph(c)) return undefined; // /dev/null et les autres avalent ce qu'on leur écrit
          const f = fantomes.get(c);
          if (f) { f.octets = typeof contenu === 'string' ? encodeur.encode(contenu) : contenu; return undefined; }
          if (cible.existe(c)) { traversee(c); if (!droit(c, 2)) refuser(c); } else dossierOuvert(c);
          return v.call(cible, c, contenu, opts?.mode === undefined && umaskShell !== 0o022 && !cible.existe(c) ? { ...opts, mode: 0o666 & ~umaskShell } : opts);
        };
      }
      if (cle === 'creerDossier') return async (c, opts) => { dossierOuvert(c); return v.call(cible, c, opts?.mode === undefined && umaskShell !== 0o022 ? { ...opts, mode: 0o777 & ~umaskShell } : opts); };
      if (cle === 'supprimer' || cle === 'creerLien' || cle === 'creerLienDur') return async (...a) => { dossierOuvert(cle === 'creerLien' ? a[1] : cle === 'creerLienDur' ? a[1] : a[0]); return v.apply(cible, a); };
      if (cle === 'renommer') return async (a, n) => { dossierOuvert(a); dossierOuvert(n); return v.call(cible, a, n); };
      return v.bind(cible);
    },
  });
  const partage = optionsShell.partageTaches ?? { vivants: 0, pid: 5000 }; // les tâches de fond de tout le terminal (ce shell et ses copies) : plafond et numéros de processus
  const profondeur = optionsShell.profondeurTaches ?? 0;
  // Un chemin dont un dossier parent est en réalité un fichier (« f/x » avec f fichier) : GNU dit « Not a directory », pas « No such file or directory »
  const T = { ...textes, erreurs: { ...textes.erreurs, gnu: textes.erreurs.gnu, introuvable: (c, p, ctx, extra) => (typeof p === 'string' && p !== '' && ancetreFichier(p) ? textes.erreurs.pasDossier(c, p, ctx, extra) : textes.erreurs.introuvable(c, p, ctx, extra)) } };
  const ancetreFichier = (p) => { for (let q = parent(chemin(p)); q !== '/' && q !== '.' && q !== ''; q = parent(q)) { if (type(q) === 'fichier') return true; } return false; };
  const env = new Map([['HOME', racine], ['PWD', racine], ['USER', utilisateur], ['HOSTNAME', machine], ['SHELL', '/bin/devsh'], ['PATH', CHEMIN_DEPART], ['?', '0'], ['OPTIND', '1']]);
  const comparerNomsShell = comparateurNoms(env); // l'ordre des noms (jokers, complétion) suit LC_ALL / LC_COLLATE / LANG
  for (const [k, v] of Object.entries(optionsShell.variablesDepart ?? {})) env.set(k, v);
  let cwd = racine;
  let precedent = racine;
  const historique = [];
  const heuresHistorique = []; // l'heure (en secondes) où chaque ligne a été tapée : HISTTIMEFORMAT
  const exportes = new Set(['HOME', 'PWD', 'USER', 'HOSTNAME', 'SHELL', 'PATH']);
  for (const [k, v] of [['HISTCONTROL', 'ignoreboth'], ['HISTSIZE', '1000'], ['HISTFILESIZE', '2000']]) if (!env.has(k)) env.set(k, v);
  let echoHistorique = null;
  /** Ajoute une ligne à l'historique selon HISTCONTROL (ignorespace, ignoredups, ignoreboth, erasedups) et HISTSIZE. */
  function ajouterHistorique(texte) {
    const ctl = (env.get('HISTCONTROL') ?? '').split(':');
    if ((ctl.includes('ignorespace') || ctl.includes('ignoreboth')) && /^\s/.test(texte)) return;
    if ((ctl.includes('ignoredups') || ctl.includes('ignoreboth')) && historique.at(-1) === texte) return;
    if (ctl.includes('erasedups')) for (let k = historique.length - 1; k >= 0; k--) if (historique[k] === texte) { historique.splice(k, 1); heuresHistorique.splice(k, 1); }
    historique.push(texte); heuresHistorique.push(Math.floor(Date.now() / 1000));
    const max = Number(env.get('HISTSIZE'));
    if (Number.isInteger(max) && max >= 0 && historique.length > max) { historique.splice(0, historique.length - max); heuresHistorique.splice(0, heuresHistorique.length - max); }
  }
  const cmdHistorique = creerCommandesHistorique({
    T, lignes: historique, heures: heuresHistorique, env,
    lireFichier: (nom) => { const c = resoudreChemin(cwd, nom); return disque.existe(c) && disque.type(c) === 'fichier' ? new TextDecoder().decode(disque.lire(c)) : null; },
    ecrireFichier: async (nom, texte, ajout) => {
      const c = resoudreChemin(cwd, nom);
      const avant = ajout && disque.existe(c) && disque.type(c) === 'fichier' ? new TextDecoder().decode(disque.lire(c)) : '';
      await disque.ecrire(c, avant + texte);
    },
    formaterHeure: (s, format) => formaterDate(new Date(s * 1000), format),
    executer: (texte, io) => interprete.executerLigne(texte, io),
  });

  const chemin = (arg) => resoudreChemin(cwd, arg);
  const existe = (c) => c === '/' || disque.existe(c);
  const type = (c) => (c === '/' ? 'dossier' : disque.type(c));
  const lireOctets = (c) => disque.lire(c);
  /** Comme `lstat` : le lien symbolique lui-même (null si le nom n'existe pas). */
  const infoLien = (c) => { if (c === '/') return null; try { return disque.infoLien(c); } catch { return null; } };
  const existeLien = (c) => c === '/' || infoLien(c) !== null;
  const typeLien = (c) => { const i = infoLien(c); return i === null ? (c === '/' ? 'dossier' : null) : i.lien ? 'lien' : i.type; };

  /** Affichage d'un chemin comme il a été tapé : relatif au dossier courant si possible. */
  const montrer = (arg) => arg;

  // ------------------------------------------------------------------------------------------ outils d'E/S
  function lireTexteFichier(nomCmd, arg, sortie) {
    const c = chemin(arg);
    if (!existe(c)) { sortie.err(T.erreurs.introuvable(nomCmd, montrer(arg))); return null; }
    if (type(c) === 'dossier') { sortie.err(T.erreurs.estDossier(nomCmd, montrer(arg))); return null; }
    if (estPeriph(c)) return new TextDecoder().decode(lireOctets(c)); // /dev/zero : des caractères NUL, pas un fichier binaire à refuser
    const lu = decoderBrut(lireOctets(c), 50 * 1024 * 1024);
    if (lu.binaire) { sortie.err(lu.raison === 'trop-gros' ? T.erreurs.autre(nomCmd, `${montrer(arg)} : trop gros`) : T.erreurs.binaire(nomCmd, montrer(arg))); return null; }
    return lu.texte;
  }

  /** Les entrées d'une commande de texte : les fichiers donnés, ou l'entrée standard. */
  function entrees(nomCmd, fichiers, ctx) {
    if (fichiers.length === 0) return ctx.stdin === null ? [] : [{ nom: '-', texte: ctx.stdin }];
    const sortie = [];
    for (const f of fichiers) {
      if (f === '-') { sortie.push({ nom: '-', texte: ctx.stdin ?? '' }); continue; } // « - » : l'entrée standard, comme dans les vrais outils
      const texte = lireTexteFichier(nomCmd, f, ctx);
      if (texte === null) { ctx.code = ['sort', 'sed', 'grep', 'diff'].includes(nomCmd) ? 2 : 1; continue; }
      sortie.push({ nom: f, texte });
    }
    return sortie;
  }

  /** Sépare les options (« -n », « -rf ») des arguments ; `avecValeur` : options qui prennent une valeur (« -n 5 »). */
  function options(nomCmd, args, autorisees, avecValeur = [], ctx) {
    const opts = new Set(); const valeurs = {}; const reste = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { reste.push(...args.slice(k + 1)); break; }
      // « -5 » est un nombre (un argument) sauf si la commande accepte ces chiffres comme options (« ls -1 »)
      if (a.length > 1 && a[0] === '-' && a !== '-' && (!/^-\d+$/.test(a) || [...a.slice(1)].every((ch) => autorisees.includes(ch)))) {
        for (let m = 1; m < a.length; m++) {
          const o = a[m];
          if (avecValeur.includes(o)) {
            const v = a.slice(m + 1) || args[++k];
            if (v === undefined) { ctx.err(T.erreurs.gnu.divers('argumentOption', nomCmd, o)); ctx.code = codeOption(nomCmd); return null; }
            valeurs[o] = v; break;
          }
          if (!autorisees.includes(o)) { ctx.err(T.erreurs.option(nomCmd, `-${o}`)); ctx.code = codeOption(nomCmd); return null; }
          opts.add(o);
        }
      } else reste.push(a);
    }
    return { opts, valeurs, reste };
  }

  /** Le code de sortie d'une option inconnue : 1 pour la plupart des outils GNU, 2 pour ls, sort, grep, diff… */
  const codeOption = (nomCmd) => (['ls', 'sort', 'grep', 'diff', 'printenv', 'fgrep', 'egrep', 'cmp'].includes(nomCmd) ? 2 : 1);

  /** Les erreurs d'options de style GNU : « cmd: message » puis, si besoin, la ligne « Try … ». */
  function erreurGnu(ctx, nomCmd, e) {
    ctx.err(T.erreurs.autre(nomCmd, e.erreur));
    if (e.aide) ctx.err(`Try '${nomCmd} --help' for more information.`);
    ctx.code = nomCmd === 'join' ? 1 : (ctx.code || 1);
  }
  /** Le contenu d'un fichier (octets) pour une commande de style GNU ; `-` : l'entrée standard ; `null` après avoir écrit l'erreur GNU. */
  function octetsGnu(ctx, nomCmd, nom, lecture = false) { // `lecture` : « read error » pour un dossier (join, base32), sinon « nom: Is a directory »
    if (nom === '-') return new TextEncoder().encode(ctx.stdin ?? '');
    if (nom === '/dev/null') return new Uint8Array();
    const c = chemin(nom);
    if (!existe(c)) { ctx.err(T.erreurs.autre(nomCmd, `${nom}: No such file or directory`)); return null; }
    if (type(c) === 'dossier') { ctx.err(T.erreurs.autre(nomCmd, lecture ? 'read error: Is a directory' : `${nom}: Is a directory`)); return null; }
    return lireOctets(c);
  }
  /** `expand` et `unexpand`. */
  function tabulations(ctx, nomCmd) {
    const unex = nomCmd === 'unexpand';
    const lu = lireOptions(ctx.args, unex
      ? { courtes: { a: 'tout', t: 'tabs:' }, longues: { all: 'tout', 'first-only': 'premier', tabs: 'tabs:' }, nombres: true }
      : { courtes: { i: 'initial', t: 'tabs:' }, longues: { initial: 'initial', tabs: 'tabs:' }, nombres: true });
    if (lu.erreur) { erreurGnu(ctx, nomCmd, lu); ctx.code = 1; return; }
    const brut = lu.o.tabs ?? lu.o.nombre;
    const tab = brut === undefined ? { liste: [], mode: 'multiple', pas: 8 } : lireTabulations(brut);
    if (tab.erreur) { ctx.err(T.erreurs.autre(nomCmd, tab.erreur)); ctx.code = 1; return; }
    const tout = unex && (lu.o.tout === true || (lu.o.tabs !== undefined && lu.o.premier !== true));
    for (const nom of lu.reste.length ? lu.reste : ['-']) {
      const octets = octetsGnu(ctx, nomCmd, nom);
      if (octets === null) { ctx.code = 1; continue; }
      const texte = new TextDecoder().decode(octets);
      if (texte === '') continue;
      ctx.out(unex ? reduireTabs(texte, tab, tout) : developperTabs(texte, tab, lu.o.initial === true));
    }
  }
  /** `cksum` (CRC de POSIX) et `sum` (BSD, ou System V avec -s). */
  function sommesPosix(ctx, nomCmd) {
    const lu = lireOptions(ctx.args, nomCmd === 'sum' ? { courtes: { r: 'bsd', s: 'sysv' }, longues: { 'sysv': 'sysv' } } : { courtes: {}, longues: {} });
    if (lu.erreur) { erreurGnu(ctx, nomCmd, lu); ctx.code = 1; return; }
    const fichiers = lu.reste.length ? lu.reste : ['-'];
    for (const nom of fichiers) {
      const octets = octetsGnu(ctx, nomCmd, nom);
      if (octets === null) { ctx.code = 1; continue; }
      const nomAffiche = lu.reste.length === 0 ? '' : ` ${nom}`;
      if (nomCmd === 'cksum') ctx.out(`${crcPosix(octets)} ${octets.length}${lu.reste.length === 0 ? '' : ` ${nom}`}\n`);
      else {
        const r = sommeSum(octets, lu.o.sysv === true);
        ctx.out(lu.o.sysv === true ? `${r.somme} ${r.blocs}${nomAffiche}\n` : `${String(r.somme).padStart(5, '0')} ${String(r.blocs).padStart(5)}${nomAffiche}\n`);
      }
    }
  }

  const erreurDisque = (nomCmd, ctx, e, arg, extra = {}) => {
    if (e instanceof ErreurDisque) {
      const sens = ['rm', 'rmdir', 'find'].includes(nomCmd) ? undefined : 'creer'; // écrire ou créer, ou au contraire supprimer : le texte de GNU n'est pas le même
      if (e.code === 'introuvable') ctx.err(T.erreurs.introuvable(nomCmd, arg, sens, extra));
      else if (e.code === 'existe') ctx.err(T.erreurs.existe(nomCmd, arg, sens, extra));
      else if (e.code === 'dossier') ctx.err(T.erreurs.estDossier(nomCmd, arg));
      else if (e.code === 'fichier') ctx.err(T.erreurs.pasDossier(nomCmd, arg, sens, extra));
      else if (e.code === 'refuse') ctx.err(T.erreurs.refuse(nomCmd, arg, sens, extra));
      else if (e.code === 'boucle') ctx.err(T.erreurs.boucle(nomCmd, arg));
      else ctx.err(T.erreurs.autre(nomCmd, texteErreurDisque(e)));
    } else ctx.err(T.erreurs.autre(nomCmd, String(e?.message ?? e)));
    ctx.code = 1;
  };

  /** Comme le style « shell-escape » de GNU : entre apostrophes seulement si le nom contient autre chose que lettres, chiffres et _@%+=:,./- . */
  const citerSiBesoin = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : citerNom(s));
  /** Les « %x » de `stat -c` : n nom, N nom (avec « -> cible » pour un lien), s taille, F genre, a droits en octal, A droits en texte, h liens, U/G nom, u/g numéro, Y/y/X/x/Z/z dates… */
  function formaterStat(format, arg, i) {
    const user = env.get('USER') ?? 'dev'; const secondes = Math.floor((i.modifie || 0) / 1000);
    const date = (ms) => formaterDate(new Date(ms || 0), '%F %T.%N %z'); // l'heure locale, comme stat
    const taille = i.type === 'dossier' ? 4096 : i.taille;
    const inode = (() => { try { return String(disque.inode(i.chemin ?? '/')); } catch { return '0'; } })();
    const genre = i.lien ? 'symbolic link' : i.peripherique ? 'character special file' : i.type === 'dossier' ? 'directory' : i.taille === 0 ? 'regular empty file' : 'regular file';
    const lettre = i.lien ? 'l' : i.peripherique ? 'c' : i.type === 'dossier' ? 'd' : '-';
    const mode = i.mode ?? (i.type === 'dossier' ? 0o755 : 0o644);
    const code = (c) => ({
      n: arg, N: i.lien ? `${citerSiBesoin(arg)} -> ${citerSiBesoin(i.cible)}` : citerSiBesoin(arg), s: String(taille), F: genre, a: (mode & 0o7777).toString(8), A: `${lettre}${droitsTexte(mode)}`, h: String(i.liens ?? 1),
      U: user, G: user, u: '1000', g: '1000', Y: String(secondes), y: date(i.modifie), X: String(secondes), x: date(i.modifie), Z: String(secondes), z: date(i.modifie), W: String(secondes), w: date(i.modifie),
      b: String(i.type === 'dossier' ? 8 : Math.ceil(i.taille / 4096) * 8), B: '512', o: '4096', d: '0', D: '0', i: inode, f: (mode | (i.type === 'dossier' ? 0o40000 : i.lien ? 0o120000 : 0o100000)).toString(16), t: '0', T: '0', m: '/', C: '?', '%': '%',
    })[c];
    return format.replace(/%(.)/g, (m, c) => code(c) ?? m);
  }

  /** `stat` sans -c : le texte de GNU (fichier, taille, blocs, droits, propriétaire, quatre dates). */
  function statDefaut(arg, i) {
    const f = (c) => formaterStat(`%${c}`, arg, i);
    const mode = (i.mode ?? (i.type === 'dossier' ? 0o755 : 0o644)) & 0o7777;
    return `  File: ${f('N')}\n  Size: ${f('s').padEnd(10)}\tBlocks: ${f('b').padEnd(10)} IO Block: ${f('o').padEnd(6)} ${f('F')}\nDevice: 0,0\tInode: ${f('i').padEnd(10)}  Links: ${f('h')}\nAccess: (${mode.toString(8).padStart(4, '0')}/${f('A')})  Uid: (${f('u').padStart(5)}/${f('U').padStart(8)})   Gid: (${f('g').padStart(5)}/${f('G').padStart(8)})\nAccess: ${f('x')}\nModify: ${f('y')}\nChange: ${f('z')}\n Birth: ${f('w')}\n`;
  }

  let pile = []; // pushd / popd / dirs : les dossiers sous le dossier courant
  /** Change de dossier (cd, pushd, popd) : les mêmes contrôles ; retourne `false` après avoir écrit l'erreur. */
  function allerA(nomCmd, cible, ctx, physique) {
    const c = chemin(cible);
    if (!existe(c)) { ctx.err(T.erreurs.introuvable(nomCmd, cible)); ctx.code = 1; return false; }
    if (type(c) !== 'dossier') { ctx.err(T.erreurs.pasDossier(nomCmd, cible)); ctx.code = 1; return false; }
    if (!droit(c, 1)) { ctx.err(T.erreurs.refuse(nomCmd, cible)); ctx.code = 1; return false; }
    precedent = cwd; cwd = physique ? disque.cheminReel(c) : c; env.set('PWD', cwd); env.set('OLDPWD', precedent);
    return true;
  }
  /** « +N » : le Nième depuis le haut (0 = le dossier courant), « -N » : depuis le bas ; `null` hors de la pile. */
  const indiceDePile = (texte, taille) => { const n = Number(texte.slice(1)); const k = texte[0] === '+' ? n : taille - 1 - n; return k >= 0 && k < taille ? k : null; };
  /** Le dossier avec « ~ » pour le dossier personnel (sauf avec -l). */
  function abregerDossier(d, long) {
    const home = env.get('HOME');
    if (long || !home || home === '/') return d;
    return d === home ? '~' : d.startsWith(`${home}/`) ? `~${d.slice(home.length)}` : d;
  }
  function ecrirePile(ctx, { long = false, colonne = false, numero = false }) {
    const liste = [cwd, ...pile].map((d) => abregerDossier(d, long));
    if (numero) ctx.out(liste.map((d, k) => `${String(k).padStart(2)}  ${d}\n`).join(''));
    else if (colonne) ctx.out(liste.map((d) => `${d}\n`).join(''));
    else ctx.out(`${liste.join(' ')}\n`);
  }

  const nombreOk = (v) => /^\d+$/.test(v) ? Number(v) : null;

  /** Tous les fichiers sous un dossier (récursif), triés. */
  const sousFichiers = (dossier) => disque.tout(dossier).filter((x) => x.chemin !== dossier).sort((a, b) => (a.chemin < b.chemin ? -1 : 1));

  // ------------------------------------------------------------------------------------------- commandes
  const commandes = {
    help(ctx) {
      ctx.out(`${T.aide.titre}\n`);
      const noms = Object.keys(T.aide.commandes);
      const larg = Math.max(...noms.map((x) => x.length));
      for (const nom of noms) {
        const d = T.aide.commandes[nom];
        const texte = d.startsWith(nom) ? d : `${nom.padEnd(larg)}  ${d}`;
        ctx.out(`  ${texte}\n`);
      }
      ctx.out(`\n${T.aide.pied}\n`);
    },
    pwd(ctx) {
      const physique = ctx.args.filter((a) => /^-[LP]+$/.test(a)).join('').lastIndexOf('P') > ctx.args.filter((a) => /^-[LP]+$/.test(a)).join('').lastIndexOf('L');
      ctx.out(`${physique ? disque.cheminReel(cwd) : cwd}\n`);
    },
    cd(ctx) {
      const args = [...ctx.args]; let physique = false;
      while (args.length > 0 && /^-[LP]+$/.test(args[0])) physique = args.shift().endsWith('P'); // le dernier de -L / -P l'emporte
      if (args[0] === '--') args.shift();
      let cible = args[0];
      if (cible === undefined) cible = env.get('HOME') ?? '/';
      else if (cible === '-') cible = precedent;
      if (allerA('cd', cible, ctx, physique) && args[0] === '-') ctx.out(`${cwd}\n`); // « cd - » écrit le dossier où l'on arrive
    },
    /** `dirs [-clpv] [+N | -N]` : la pile des dossiers (le dossier courant d'abord). */
    dirs(ctx) {
      let long = false; let colonne = false; let numero = false; let indice = null;
      for (const a of ctx.args) {
        if (/^[+-]\d+$/.test(a)) { indice = a; continue; }
        if (!/^-[clpv]+$/.test(a)) { ctx.err(T.erreurs.autre('dirs', `${a}: invalid option`)); ctx.code = 2; return; }
        for (const c of a.slice(1)) { if (c === 'c') pile = []; else if (c === 'l') long = true; else if (c === 'p') colonne = true; else numero = true; }
      }
      if (ctx.args.includes('-c') && indice === null && !ctx.args.some((a) => /^-[lpv]+$/.test(a))) return;
      const liste = [cwd, ...pile];
      if (indice !== null) {
        const k = indiceDePile(indice, liste.length);
        if (k === null) { ctx.err(T.erreurs.autre('dirs', `${indice.slice(1)}: directory stack index out of range`)); ctx.code = 1; return; }
        ctx.out(`${abregerDossier(liste[k], long)}\n`); return;
      }
      ecrirePile(ctx, { long, colonne, numero });
    },
    pushd(ctx) {
      let args = [...ctx.args]; let sansCd = false;
      while (args[0] === '-n') { sansCd = true; args.shift(); }
      if (args[0] === '--') args.shift();
      if (args.length > 1) { ctx.err(T.erreurs.autre('pushd', 'too many arguments')); ctx.code = 1; return; }
      if (args[0] !== undefined && /^-[^\d]/.test(args[0])) { ctx.err(T.erreurs.autre('pushd', `${args[0]}: invalid number`)); ctx.err(T.erreurs.autre('pushd', 'usage: pushd [-n] [+N | -N | dir]')); ctx.code = 2; return; }
      if (args.length === 0 && sansCd) return; // « pushd -n » seul : rien à faire
      if (args.length === 0 || /^[+-]\d+$/.test(args[0])) {
        const liste = [cwd, ...pile];
        if (liste.length === 1) { ctx.err(T.erreurs.autre('pushd', args.length === 0 ? 'no other directory' : 'directory stack empty')); ctx.code = 1; return; }
        const k = args.length === 0 ? 1 : indiceDePile(args[0], liste.length);
        if (k === null) { ctx.err(T.erreurs.autre('pushd', `${args[0].slice(1)}: directory stack index out of range`)); ctx.code = 1; return; }
        const tourne = [...liste.slice(k), ...liste.slice(0, k)];
        if (!sansCd && !allerA('pushd', tourne[0], ctx, false)) return;
        pile = sansCd ? liste.slice(1) : tourne.slice(1);
      } else if (sansCd) pile.unshift(chemin(args[0]));
      else { const ancien = cwd; if (!allerA('pushd', args[0], ctx, false)) return; pile.unshift(ancien); }
      ecrirePile(ctx, {});
    },
    popd(ctx) {
      let args = [...ctx.args]; let sansCd = false;
      while (args[0] === '-n') { sansCd = true; args.shift(); }
      if (args[0] === '--') args.shift();
      if (args[0] !== undefined && !/^[+-]\d+$/.test(args[0])) { ctx.err(T.erreurs.autre('popd', `${args[0]}: invalid argument`)); ctx.err(T.erreurs.autre('popd', 'usage: popd [-n] [+N | -N]')); ctx.code = 2; return; }
      if (pile.length === 0) { ctx.err(T.erreurs.autre('popd', 'directory stack empty')); ctx.code = 1; return; }
      const liste = [cwd, ...pile];
      const k = args[0] === undefined ? 0 : indiceDePile(args[0], liste.length);
      if (k === null) { ctx.err(T.erreurs.autre('popd', `${args[0].slice(1)}: directory stack index out of range`)); ctx.code = 1; return; }
      if (k === 0 && !sansCd) { if (!allerA('popd', pile[0], ctx, false)) return; pile.shift(); } else pile.splice(Math.max(k - 1, 0), 1);
      ecrirePile(ctx, {});
    },
    times(ctx) { ctx.out('0m0.000s 0m0.000s\n0m0.000s 0m0.000s\n'); },
    cat(ctx) {
      const o = analyserOptionsCat(ctx.args);
      if (o.erreur) { ctx.err(T.erreurs.option('cat', o.erreur)); ctx.code = 1; return; } // GNU cat : code 1
      // Les fichiers sont lus bout à bout : numéros, lignes vides réduites et ligne commencée continuent d'un fichier au suivant, comme GNU cat.
      const texte = entrees('cat', o.fichiers, ctx).map((e) => e.texte).join('');
      ctx.out(o.n || o.b || o.E || o.T || o.v || o.s ? catTexte(texte, o) : texte);
    },
    async mkdir(ctx) {
      const o = options('mkdir', ctx.args, ['p', 'v'], ['m'], ctx);
      if (!o) return;
      if (o.reste.length === 0) { ctx.err(T.erreurs.manque('mkdir', 'dossier')); ctx.code = 1; return; }
      let modeDemande;
      if (o.valeurs.m !== undefined) {
        const cl = analyserMode(o.valeurs.m);
        if (cl === null) { ctx.err(T.erreurs.autre('mkdir', `invalid mode ‘${o.valeurs.m}’`)); ctx.code = 1; return; }
        modeDemande = appliquerMode(cl, 0o777 & ~umaskShell, true, umaskShell);
      }
      for (const arg of o.reste) {
        const c = chemin(arg);
        try {
          if (c === '/') throw new ErreurDisque('existe', 'racine');
          if (existe(c)) { if (o.opts.has('p') && type(c) === 'dossier') continue; throw new ErreurDisque('existe', c, { chemin: c }); }
          if (!o.opts.has('p') && !existe(parent(c))) throw new ErreurDisque('introuvable', parent(c));
          if (type(parent(c)) === 'fichier') throw new ErreurDisque('fichier', parent(c), { chemin: parent(c) });
          if (o.opts.has('p') && o.opts.has('v')) { // -pv : chaque dossier créé en chemin est annoncé
            const morceaux = arg.split('/').filter((x) => x !== ''); let cumul = arg.startsWith('/') ? '' : null;
            for (const m of morceaux) {
              cumul = cumul === null ? m : `${cumul}/${m}`;
              if (!existe(chemin(cumul))) { await disque.creerDossier(chemin(cumul), cumul === arg.replace(/\/+$/, '') && modeDemande !== undefined ? { mode: modeDemande } : undefined); ctx.out(`mkdir: created directory ${citerNom(cumul)}\n`); }
            }
            continue;
          }
          await disque.creerDossier(c, modeDemande === undefined ? undefined : { mode: modeDemande });
          if (o.opts.has('v')) ctx.out(`mkdir: created directory ${citerNom(arg)}\n`);
        } catch (e) { erreurDisque('mkdir', ctx, e, arg); }
      }
    },
    async touch(ctx) {
      const o = analyserOptionsTouch(ctx.args);
      const aide = () => ctx.err(T.erreurs.autre('touch', "Try 'touch --help' for more information."));
      if (o.erreur) { ctx.err(o.option ? T.erreurs.option('touch', o.option) : T.erreurs.autre('touch', o.erreur)); if (!o.option) aide(); ctx.code = 1; return; }
      if (o.fichiers.length === 0) { ctx.err(T.erreurs.manque('touch', 'fichier')); ctx.code = 1; return; }
      if ([o.date, o.stamp, o.ref].filter((x) => x !== null).length > 1 && !(o.ref !== null && o.date !== null && o.stamp === null)) { ctx.err(T.erreurs.autre('touch', 'cannot specify times from more than one source')); aide(); ctx.code = 1; return; }
      const maint = new Date(maintenant());
      let ms = null; // null : « maintenant »
      if (o.stamp !== null) { const d = lireStampTouch(o.stamp, maint); if (d === null) { ctx.err(T.erreurs.autre('touch', `invalid date format ‘${o.stamp}’`)); ctx.code = 1; return; } ms = d.getTime(); }
      else if (o.ref !== null) {
        const cr = chemin(o.ref);
        if (!existe(cr)) { ctx.err(T.erreurs.autre('touch', `failed to get attributes of ${citerNom(o.ref)}: No such file or directory`)); ctx.code = 1; return; }
        ms = disque.info(cr).modifie;
      }
      if (o.date !== null) { const d = lireDate(o.date, new Date(ms ?? maint)); if (d === null) { ctx.err(T.erreurs.autre('touch', `invalid date format ‘${o.date}’`)); ctx.code = 1; return; } ms = d.getTime(); }
      for (const arg of o.fichiers) {
        const c = chemin(arg);
        try {
          const lien = infoLien(c);
          if (!existe(c) && !(lien?.lien && !o.suivre)) {
            if (!o.creer) continue;
            await disque.ecrire(c, new Uint8Array(), { creerParents: false });
            if (ms !== null && !(o.acces && !o.modif)) await disque.definirDate(c, ms);
            continue;
          }
          if (o.acces && !o.modif) continue; // pas de date d'accès dans ce disque
          if (ms !== null) await disque.definirDate(c, ms, o.suivre);
          else if (type(c) === 'dossier') await disque.definirDate(c, Math.max(maint.getTime(), (disque.info(c).modifie ?? 0)), o.suivre);
          else await disque.ecrire(c, lireOctets(c));
        } catch (e) { erreurDisque('touch', ctx, e, arg); }
      }
    },
    async rm(ctx) {
      const o = options('rm', ctx.args, ['r', 'R', 'f', 'v'], [], ctx);
      if (!o) return;
      if (o.reste.length === 0 && !o.opts.has('f')) { ctx.err(T.erreurs.manque('rm', 'chemin')); ctx.code = 1; return; }
      for (const arg of o.reste) {
        const c = chemin(arg);
        if (c === '/') { ctx.err(T.erreurs.racine('rm')); ctx.code = 1; continue; }
        if (!existeLien(c)) { if (!o.opts.has('f')) { ctx.err(T.erreurs.introuvable('rm', arg)); ctx.code = 1; } continue; }
        if (typeLien(c) === 'dossier' && !o.opts.has('r') && !o.opts.has('R')) { ctx.err(T.erreurs.estDossier('rm', arg)); ctx.code = 1; continue; }
        try {
          await disque.supprimer(c);
          if (cwd === c || cwd.startsWith(`${c}/`)) { cwd = parent(c); env.set('PWD', cwd); }
          if (o.opts.has('v')) ctx.out(`${arg}\n`);
        } catch (e) { erreurDisque('rm', ctx, e, arg); }
      }
    },
    async rmdir(ctx) {
      const o = options('rmdir', ctx.args, ['p', 'v'], [], ctx);
      if (!o) return;
      if (o.reste.length === 0) { ctx.err(T.erreurs.manque('rmdir', 'dossier')); ctx.code = 1; return; }
      for (const arg of o.reste) {
        const c = chemin(arg);
        if (c === '/') { ctx.err(T.erreurs.racine('rmdir')); ctx.code = 1; continue; }
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('rmdir', arg)); ctx.code = 1; continue; }
        if (type(c) !== 'dossier' || (infoLien(c)?.lien === true && !arg.endsWith('/'))) { ctx.err(T.erreurs.pasDossier('rmdir', arg)); ctx.code = 1; continue; }
        if (disque.lister(c).length > 0) { ctx.err(T.erreurs.nonVide('rmdir', arg)); ctx.code = 1; continue; }
        try {
          if (o.opts.has('v')) ctx.out(`rmdir: removing directory, ${citerNom(arg)}\n`);
          await disque.supprimer(c);
          if (o.opts.has('p')) { // -p : les dossiers parents aussi, tant qu'ils sont vides
            let reste = arg.replace(/\/+$/, '');
            while (reste.includes('/')) {
              reste = reste.slice(0, reste.lastIndexOf('/')).replace(/\/+$/, '');
              if (reste === '') break;
              const cp = chemin(reste);
              if (disque.lister(cp).length > 0) { ctx.err(T.erreurs.nonVide('rmdir', reste)); ctx.code = 1; break; }
              if (o.opts.has('v')) ctx.out(`rmdir: removing directory, ${citerNom(reste)}\n`);
              await disque.supprimer(cp);
            }
          }
        } catch (e) { erreurDisque('rmdir', ctx, e, arg); }
      }
    },
    async cp(ctx) { await copier('cp', ctx, false); },
    async mv(ctx) { await copier('mv', ctx, true); },
    wc(ctx) {
      const o = analyserOptionsWc(ctx.args);
      if (o.erreur) { // GNU wc : code 1
        if (o.texte) { ctx.err(T.erreurs.autre('wc', o.erreur)); ctx.err("Try 'wc --help' for more information."); } else ctx.err(T.erreurs.option('wc', o.erreur));
        ctx.code = 1; return;
      }
      let operandes = o.fichiers.length === 0 ? ['-'] : o.fichiers;
      if (o.files0 !== null) { // « --files0-from=F » : les noms sont lus dans F (séparés par des NUL), « - » : l'entrée standard
        if (o.fichiers.length > 0) {
          ctx.err(T.erreurs.autre('wc', `extra operand ${citerNom(o.fichiers[0])}`)); ctx.err('file operands cannot be combined with --files0-from'); ctx.err("Try 'wc --help' for more information."); ctx.code = 1; return;
        }
        let brut;
        if (o.files0 === '-') brut = ctx.stdin ?? '';
        else {
          const c = chemin(o.files0);
          if (!existe(c)) { ctx.err(T.erreurs.autre('wc', `cannot open ${citerNom(o.files0)} for reading: No such file or directory`)); ctx.code = 1; return; }
          if (type(c) === 'dossier') { ctx.err(T.erreurs.autre('wc', `${o.files0}: read error: Is a directory`)); ctx.code = 1; return; }
          brut = new TextDecoder().decode(lireOctets(c));
        }
        const morceaux = brut.split('\0'); if (morceaux.at(-1) === '') morceaux.pop();
        operandes = [];
        morceaux.forEach((nom, k) => {
          if (nom === '') { ctx.err(T.erreurs.autre('wc', `${o.files0 === '-' ? '-' : o.files0}:${k + 1}: invalid zero-length file name`)); ctx.code = 1; return; }
          operandes.push(nom);
        });
        if (o.files0 === '-' && operandes.includes('-')) { ctx.err(T.erreurs.autre('wc', "when reading file names from standard input, no file name of '-' allowed")); ctx.code = 1; return; }
        if (operandes.length === 0) return;
      }
      const lignes = []; const tailles = []; const decodeur = new TextDecoder('utf-8', { ignoreBOM: true }); // ignoreBOM : un U+FEFF du début est un caractère à compter
      for (const arg of operandes) {
        if (arg === '-') {
          if (ctx.stdin === null && o.fichiers.length === 0 && o.files0 === null) return; // pas d'entrée standard : rien à compter
          const texte = ctx.stdin ?? '';
          tailles.push(ctx.entree?.taille ?? null); // fichier redirigé : sa taille ; tube ou here-document : null
          lignes.push({ nom: o.fichiers.length === 0 && o.files0 === null ? '' : '-', compte: compterTexte(texte) });
          continue;
        }
        if (arg === '/dev/null') { tailles.push(null); lignes.push({ nom: arg, compte: compterTexte('') }); continue; } // un périphérique : zéro partout, largeur 7
        const c = chemin(arg);
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('wc', montrer(arg))); ctx.code = 1; tailles.push(undefined); continue; }
        if (type(c) === 'dossier') { // GNU wc : le message, puis une ligne de zéros
          ctx.err(T.erreurs.estDossier('wc', montrer(arg))); ctx.code = 1; tailles.push(null);
          lignes.push({ nom: arg, compte: { l: 0, w: 0, m: 0, c: 0, L: 0 } });
          continue;
        }
        const octets = lireOctets(c);
        tailles.push(octets.length);
        lignes.push({ nom: arg, compte: compterTexte(decodeur.decode(octets), octets.length) });
      }
      ctx.out(formaterWc({ colonnes: o.colonnes, total: o.total, lignes, tailles, nbOperandes: operandes.length }));
    },
    async mktemp(ctx) {
      const o = analyserOptionsMktemp(ctx.args);
      if (o.erreur) { ctx.err(o.option ? T.erreurs.option('mktemp', o.option) : T.erreurs.autre('mktemp', o.erreur)); ctx.code = 1; return; } // GNU mktemp : code 1
      const r = construireNomTemporaire(o, env.get('TMPDIR') || '/tmp', caracteresAuHasard);
      if (r.erreur) { ctx.err(T.erreurs.autre('mktemp', r.erreur)); ctx.code = 1; return; }
      let { chemin: nom } = r; const genre = o.dossier ? 'directory' : 'file';
      if (!o.sec) {
        let c = chemin(nom);
        if (parent(c) === '/tmp' && !existe('/tmp')) await disque.creerDossier('/tmp'); // un vrai système a toujours /tmp
        if (!existe(parent(c)) || type(parent(c)) !== 'dossier') {
          if (!o.silence) ctx.err(T.erreurs.autre('mktemp', `failed to create ${genre} via template ‘${r.modele}’: No such file or directory`));
          ctx.code = 1; return;
        }
        for (let essai = 0; existe(c) && essai < 100; essai++) { nom = construireNomTemporaire(o, env.get('TMPDIR') || '/tmp', caracteresAuHasard).chemin; c = chemin(nom); }
        try { if (o.dossier) await disque.creerDossier(c); else await disque.ecrire(c, new Uint8Array(), { creerParents: false }); } catch (e) { if (!o.silence) erreurDisque('mktemp', ctx, e, nom); ctx.code = 1; return; }
      }
      ctx.out(`${nom}\n`);
    },
    cmp(ctx) {
      const o = analyserOptionsCmp(ctx.args);
      if (o.erreur) { ctx.err(T.erreurs.autre('cmp', o.erreur)); if (o.aide) ctx.err(T.erreurs.autre('cmp', "Try 'cmp --help' for more information.")); ctx.code = 2; return; }
      const lire = (nom) => {
        if (nom === '-') return new TextEncoder().encode(ctx.stdin ?? '');
        if (nom === '/dev/null') return new Uint8Array();
        const c = chemin(nom);
        if (!existe(c)) { ctx.err(T.erreurs.autre('cmp', `${nom}: No such file or directory`)); return null; }
        if (type(c) === 'dossier') { ctx.err(T.erreurs.autre('cmp', `${nom}: Is a directory`)); return null; }
        return lireOctets(c);
      };
      const d1 = lire(o.f1); const d2 = d1 === null ? null : lire(o.f2);
      if (d1 === null || d2 === null) { ctx.code = 2; return; }
      const r = comparerCmp(d1, d2, o, o.f1, o.f2);
      if (r.sortie) ctx.out(r.sortie);
      if (r.erreur) ctx.err(T.erreurs.autre('cmp', r.erreur));
      ctx.code = r.code;
    },
    expand(ctx) { return tabulations(ctx, 'expand'); },
    unexpand(ctx) { return tabulations(ctx, 'unexpand'); },
    join(ctx) {
      const o = analyserOptionsJoin(ctx.args);
      if (o.erreur) { erreurGnu(ctx, 'join', o); return; }
      const t1 = octetsGnu(ctx, 'join', o.f1, true); const t2 = t1 === null ? null : octetsGnu(ctx, 'join', o.f2, true);
      if (t1 === null || t2 === null) { ctx.code = 1; return; }
      const r = joindreFichiers(new TextDecoder().decode(t1), new TextDecoder().decode(t2), o.o, [o.f1, o.f2]);
      for (const [genre, texte] of r.flux) { if (genre === 'out') ctx.out(texte); else ctx.err(T.erreurs.autre('join', texte)); }
      ctx.code = r.code;
    },
    factor(ctx) {
      const lu = lireOptions(ctx.args, { courtes: { h: 'exposants' }, longues: { exponents: 'exposants' } });
      if (lu.erreur) { erreurGnu(ctx, 'factor', lu); ctx.code = 1; return; }
      const nombres = lu.reste.length > 0 ? lu.reste : (ctx.stdin ?? '').split(/\s+/).filter((x) => x !== '');
      for (const n of nombres) {
        if (!/^\+?\d+$/.test(n)) { ctx.err(T.erreurs.autre('factor', `‘${n}’ is not a valid positive integer`)); ctx.code = 1; continue; }
        ctx.out(`${ligneFactor(BigInt(n.replace(/^\+/, '')), lu.o.exposants === true)}\n`);
      }
    },
    cksum(ctx) { return sommesPosix(ctx, 'cksum'); },
    sum(ctx) { return sommesPosix(ctx, 'sum'); },
    base32(ctx) {
      const lu = lireOptions(ctx.args, { courtes: { d: 'd', i: 'i', w: 'w:' }, longues: { decode: 'd', 'ignore-garbage': 'i', wrap: 'w:' } });
      if (lu.erreur) { erreurGnu(ctx, 'base32', lu); ctx.code = 1; return; }
      const w = lu.o.w === undefined ? 76 : /^\d+$/.test(lu.o.w) ? Number(lu.o.w) : null;
      if (w === null) { ctx.err(T.erreurs.autre('base32', `invalid wrap size: ‘${lu.o.w}’`)); ctx.code = 1; return; }
      if (lu.reste.length > 1) { ctx.err(T.erreurs.autre('base32', `extra operand ‘${lu.reste[1]}’`)); ctx.err("Try 'base32 --help' for more information."); ctx.code = 1; return; }
      const octets = lu.reste.length === 0 || lu.reste[0] === '-' ? new TextEncoder().encode(ctx.stdin ?? '') : octetsGnu(ctx, 'base32', lu.reste[0], true);
      if (octets === null) { ctx.code = 1; return; }
      if (lu.o.d) {
        const r = decoderBase32(new TextDecoder().decode(octets), lu.o.i === true);
        ctx.out(new TextDecoder().decode(r.octets));
        if (!r.complet) { ctx.err(T.erreurs.autre('base32', 'invalid input')); ctx.code = 1; }
        return;
      }
      const b = encoderBase32(octets);
      if (b !== '') ctx.out(w === 0 ? b : `${b.match(new RegExp(`.{1,${w}}`, 'g')).join('\n')}\n`);
    },
    od(ctx) {
      const o = analyserOptionsOd(ctx.args);
      if (o.erreur) { // GNU od : code 1
        ctx.err(o.option ? T.erreurs.option('od', o.option) : T.erreurs.autre('od', o.erreur));
        for (const l of o.suite ?? []) ctx.err(T.erreurs.autre('od', l));
        if (o.aide) ctx.err("Try 'od --help' for more information.");
        ctx.code = 1; return;
      }
      const operandes = o.fichiers.length === 0 ? ['-'] : o.fichiers; const morceaux = []; let ouverts = 0;
      for (const arg of operandes) {
        if (arg === '-') {
          if (ctx.stdin === null && o.fichiers.length === 0) return; // pas d'entrée standard : rien à afficher
          morceaux.push(new TextEncoder().encode(ctx.stdin ?? '')); ouverts++; continue;
        }
        if (arg === '/dev/null') { ouverts++; continue; }
        const c = chemin(arg);
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('od', montrer(arg))); ctx.code = 1; continue; }
        if (type(c) === 'dossier') { ctx.err(T.erreurs.estDossier('od', montrer(arg))); ctx.code = 1; continue; }
        morceaux.push(lireOctets(c)); ouverts++; // les octets exacts du fichier, même binaire
      }
      if (ouverts === 0) return; // aucune entrée lisible : seulement les messages d'erreur, pas même l'adresse de fin
      const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
      morceaux.reduce((pos, m) => { tout.set(m, pos); return pos + m.length; }, 0);
      if (o.saut > tout.length) { ctx.err(T.erreurs.autre('od', 'cannot skip past end of combined input')); ctx.code = 1; return; }
      const utiles = tout.subarray(o.saut, o.longueur === null ? undefined : o.saut + o.longueur);
      if (o.chaines !== null) { ctx.out(chainesOd(utiles, o, o.saut, o.longueur !== null && utiles.length === o.longueur)); return; }
      const r = formaterOd(utiles, o, o.saut);
      if (r.avertissement) ctx.err(T.erreurs.autre('od', r.avertissement));
      ctx.out(r.sortie);
    },
    stat(ctx) {
      const args = [...ctx.args]; let format = null; let suivre = false; let terse = false; let sansLigne = false; let systemeFichiers = false; const fichiers = []; let fin = false;
      for (let k = 0; k < args.length; k++) {
        const a = args[k];
        if (fin || a === '-' || a[0] !== '-') { fichiers.push(a); continue; }
        if (a === '--') { fin = true; continue; }
        if (a === '-f' || a === '--file-system') systemeFichiers = true;
        else if (a === '-L' || a === '--dereference') suivre = true;
        else if (a === '-t' || a === '--terse') terse = true;
        else if (a === '-c' || a === '--format') format = args[++k] ?? '';
        else if (a.startsWith('--format=')) format = a.slice(9);
        else if (a === '--printf') { format = decoderAnsiC(args[++k] ?? ''); sansLigne = true; }
        else if (a.startsWith('--printf=')) { format = decoderAnsiC(a.slice(9)); sansLigne = true; }
        else if (a.startsWith('-c') && a.length > 2) format = a.slice(2);
        else { ctx.err(T.erreurs.option('stat', a)); ctx.code = 1; return; }
      }
      if (fichiers.length === 0) { ctx.err(T.erreurs.manque('stat', 'chemin')); ctx.code = 1; return; }
      if (systemeFichiers) { // -f : l'état du « système de fichiers » : le disque virtuel (blocs de 4 Kio, taille et nombre de fichiers limités)
        const blocs = Math.floor(LIMITES.octetsTotal / 4096); const utilises = Math.ceil((disque.octets ?? 0) / 4096); const libres = Math.max(0, blocs - utilises);
        const inodes = LIMITES.nombre; const inodesLibres = Math.max(0, inodes - (disque.noeuds?.size ?? 0));
        for (const arg of fichiers) {
          if (!existe(chemin(arg))) { ctx.err(T.erreurs.autre('stat', `cannot read file system information for ${citerNom(arg)}: No such file or directory`)); ctx.code = 1; continue; }
          const v = { a: libres, b: blocs, c: inodes, d: inodesLibres, f: libres, i: '6465767374617469', l: 255, n: arg, s: 4096, S: 4096, t: 'ef53', T: 'ext2/ext3' };
          if (terse && format === null) format = '%n %i %l %t %s %S %b %f %a %c %d';
          if (format !== null) { ctx.out(`${format.replace(/%(.)/g, (m, c) => (c === '%' ? '%' : Object.hasOwn(v, c) ? String(v[c]) : m))}${sansLigne ? '' : '\n'}`); continue; }
          ctx.out(`  File: ${arg}\n    ID: ${v.i} Namelen: ${String(v.l).padEnd(8)}Type: ${v.T}\nBlock size: ${String(v.s).padEnd(11)}Fundamental block size: ${v.S}\nBlocks: Total: ${String(v.b).padEnd(10)} Free: ${String(v.f).padEnd(10)} Available: ${v.a}\nInodes: Total: ${String(v.c).padEnd(10)} Free: ${v.d}\n`);
        }
        return;
      }
      for (const arg of fichiers) {
        const c = chemin(arg);
        const l = suivre ? null : infoLien(c);
        if (!existe(c) && l === null) { ctx.err(T.erreurs.introuvable('stat', arg)); ctx.code = 1; continue; }
        const i = l ?? disque.info(c);
        if (terse && format === null) format = '%n %s %b %f %u %g %D %i %h %t %T %X %Y %Z %W %o';
        if (format !== null) { ctx.out(`${formaterStat(format, arg, i)}${sansLigne ? '' : '\n'}`); continue; }
        ctx.out(statDefaut(arg, { ...i, chemin: c }));
      }
    },
    du(ctx) {
      for (const arg of ctx.args.length > 0 ? ctx.args : ['.']) {
        const c = chemin(arg);
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('du', arg)); ctx.code = 1; continue; }
        const total = type(c) === 'dossier' ? sousFichiers(c).reduce((s, e) => s + (e.contenu?.length ?? 0), 0) : disque.info(c).taille;
        ctx.out(`${total}\t${arg}\n`);
      }
    },
    whoami(ctx) { if (ctx.args.length > 0 && !ctx.args[0].startsWith('-')) { ctx.err(T.erreurs.gnu.divers('operandeSupp', 'whoami', ctx.args[0])); ctx.code = 1; return; } ctx.out(`${env.get('USER')}\n`); },
    hostname(ctx) { ctx.out(`${env.get('HOSTNAME')}\n`); },
    history(ctx) { cmdHistorique.history(ctx); },
    fc(ctx) { return cmdHistorique.fc(ctx); },
    clear(ctx) { ctx.effacer = true; },
    /** `git` : voir git-commande.js (la commande est fournie par l'interface, car elle charge la bibliothèque à la demande). */
    async git(ctx) {
      if (!git) { ctx.err(T.erreurs.inconnue('git')); ctx.code = 127; return; }
      ctx.code = await git(ctx.args, { cwd, out: (s) => ctx.out(s), err: (s) => { ctx.flux.erreur += s; } });
    },
    open(ctx) {
      if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('open', 'fichier')); ctx.code = 1; return; }
      const c = chemin(ctx.args[0]);
      if (!existe(c)) { ctx.err(T.erreurs.introuvable('open', ctx.args[0])); ctx.code = 1; return; }
      if (type(c) === 'dossier') { ctx.err(T.erreurs.estDossier('open', ctx.args[0])); ctx.code = 1; return; }
      if (ouvrir) ouvrir(c);
    },
  };

  /** Les outils que les commandes de texte (shell-commandes-texte.js, shell-commandes-fichiers.js) reçoivent. */
  const outils = {
    T, options, entrees, lireTexteFichier, chemin, existe, type, lireOctets, disque, maintenant, env, erreurDisque, sousFichiers, jokerVersRegex, nombreOk,
    commandes: () => commandes,
    lancer: (argv, io) => interprete.lancerArgv(argv, io), cwd: () => cwd,
    lancerLigne: (texte, io) => interprete.executerLigne(texte, io),
  };
  Object.assign(commandes, creerCommandesTexte(outils), creerCommandesFichiers(outils), creerCommandesArchives(outils), creerFind(outils), creerAwk(outils), creerCommandesLiens({ ...outils, masque: () => umaskShell }), creerCommandesGnu(outils), creerCommandesGnuTexte(outils), creerCommandesDd(outils), creerCommandesEtat(outils), creerNumfmt(outils));
  if (executerNode) Object.assign(commandes, creerCommandeNode({ ...outils, exportes, racine, cwd: () => cwd, texteErreurDisque, executerNode, delaiMs: delaiNodeMs }));

  async function copier(nomCmd, ctx, deplacer) {
    const o = options(nomCmd, ctx.args, ['r', 'R', 'f', 'L', 'P', 'd', 'a', 'p', 's', 'l', 'v', 'n'], [], ctx);
    if (!o) return;
    if (o.reste.length < 2) { ctx.err(T.erreurs.manque(nomCmd, o.reste.length === 0 ? 'source' : 'destination', o.reste[0])); ctx.code = 1; return; }
    const sources = o.reste.slice(0, -1);
    const dest = o.reste.at(-1);
    const cd = chemin(dest);
    const destEstDossier = type(cd) === 'dossier';
    if (sources.length > 1 && !destEstDossier) { ctx.err(T.erreurs.pasDossier(nomCmd, dest, 'cible')); ctx.code = 1; return; }
    const recursif = o.opts.has('r') || o.opts.has('R') || o.opts.has('a');
    const suivre = o.opts.has('L') || (!recursif && !o.opts.has('P') && !o.opts.has('d')); // comme GNU cp : les liens ne sont suivis que sans -R, ou avec -L
    const decode = new TextDecoder();
    /** Les droits d'un fichier créé par `cp` : ceux de la source sans le umask (ceux de la source tels quels avec -p) ; rien à noter pour les droits par défaut. */
    const droitsCopie = (mode) => { const m = o.opts.has('p') || o.opts.has('a') ? mode : mode & ~umaskShell; return m === 0o644 ? undefined : m; };
    const dire = (a, b) => { if (o.opts.has('v')) ctx.out(`${deplacer ? 'renamed ' : ''}${citerNom(a)} -> ${citerNom(b)}\n`); };
    for (const src of sources) {
      const cs = chemin(src);
      if (cs === '/') { ctx.err(T.erreurs.racine(nomCmd)); ctx.code = 1; continue; }
      if (!existeLien(cs)) { ctx.err(T.erreurs.introuvable(nomCmd, src)); ctx.code = 1; continue; }
      const cible = destEstDossier ? joindre(cd, nomDe(cs)) : cd;
      try {
        if (cs === cible) { ctx.err(T.erreurs.gnu.divers('memeFichier', nomCmd, src, destEstDossier ? `${dest.replace(/\/$/, '')}/${nomDe(cs)}` : dest)); ctx.code = 1; continue; }
        if (!existe(parent(cible)) && !existeLien(parent(cible))) throw new ErreurDisque('introuvable', parent(cible), { chemin: parent(cible) });
        if (o.opts.has('n') && existeLien(cible)) continue;
        const genre = typeLien(cs); const genreCible = typeLien(cible);
        if (existeLien(cible) && !((genreCible === 'fichier' || genreCible === 'lien') && (genre === 'fichier' || genre === 'lien'))) throw new ErreurDisque('existe', cible, { chemin: cible }); // on ne remplace qu'un fichier (ou un lien) par un fichier (ou un lien)
        if (deplacer) {
          if (existeLien(cible)) {
            if (genreCible === 'dossier') throw new ErreurDisque('existe', cible, { chemin: cible });
            // Remplacer sans jamais perdre l'ancien fichier : on le met de côté, on déplace, puis seulement on le supprime
            // (avant : « supprimer puis renommer » ; si le renommage échouait, le fichier remplacé était perdu — audit, point O)
            let reserve = `${cible}.~remplace~`; for (let k = 2; existeLien(reserve); k++) reserve = `${cible}.~remplace${k}~`;
            await disque.groupe(async () => {
              await disque.renommer(cible, reserve);
              try { await disque.renommer(cs, cible); } catch (e) { await disque.renommer(reserve, cible); throw e; }
              await disque.supprimer(reserve);
            });
          } else await disque.renommer(cs, cible);
          if (cwd === cs || cwd.startsWith(`${cs}/`)) { cwd = cible + cwd.slice(cs.length); env.set('PWD', cwd); }
          dire(src, dest);
        } else if (o.opts.has('s')) {
          if (existeLien(cible)) await disque.supprimer(cible);
          await disque.creerLien(src, cible); dire(src, dest);
        } else if (o.opts.has('l')) {
          if (existeLien(cible)) await disque.supprimer(cible);
          await disque.creerLienDur(cs, cible); dire(src, dest);
        } else if (genre === 'lien' && !suivre) {
          if (existeLien(cible)) await disque.supprimer(cible);
          await disque.creerLien(disque.infoLien(cs).cible, cible); dire(src, dest);
        } else if (type(cs) === 'dossier') {
          if (!recursif) { ctx.err(T.erreurs.estDossier(nomCmd, src)); ctx.code = 1; continue; }
          const reel = disque.cheminReel(cs);
          if (cible.startsWith(`${reel}/`) || cible === reel) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
          // Tout ou rien : la place est vérifiée AVANT de copier (sinon un disque plein laissait une copie à moitié faite)
          const contenu = [...sousFichiers(reel)];
          disque.verifierPlace(contenu.reduce((n, e) => n + (e.contenu?.length ?? 0), 0), contenu.length + 1);
          await disque.creerDossier(cible, droitsCopie(disque.mode(reel)) === undefined ? undefined : { mode: droitsCopie(disque.mode(reel)) }).catch((e) => { if (e.code !== 'existe') throw e; });
          dire(src, dest);
          for (const e of contenu) {
            const rel = e.chemin.slice(reel.length);
            if (e.type === 'dossier') await disque.creerDossier(cible + rel, e.mode === undefined ? undefined : { mode: e.mode }).catch((x) => { if (x.code !== 'existe') throw x; });
            else if (e.lien && !o.opts.has('L')) await disque.creerLien(decode.decode(e.contenu), cible + rel);
            else await disque.ecrire(cible + rel, e.contenu, e.mode === undefined ? undefined : { mode: e.mode });
          }
        } else {
          const modeSource = disque.mode(cs);
          await disque.ecrire(cible, lireOctets(cs), { mode: droitsCopie(modeSource), creerParents: false });
          if (o.opts.has('p') || o.opts.has('a')) await disque.definirMode(disque.cheminReel(cible), modeSource);
          dire(src, dest);
        }
      } catch (e) { erreurDisque(nomCmd, ctx, e, destEstDossier ? `${dest.replace(/\/$/, '')}/${nomDe(cs)}` : dest, { source: src }); }
    }
  }

  // ------------------------------------------------------------------------------------------ jokers
  /** Tous les dossiers (et, si `avecFichiers`, les fichiers) sous `base`, à n'importe quelle profondeur ; sans les noms cachés sauf dotglob. */
  function sousArbre(base, o, avecFichiers) {
    const res = []; const file = [base];
    while (file.length > 0 && res.length < 5000) {
      const b = file.shift();
      const dossier = b === null ? cwd : (b === '' ? '/' : resoudreChemin(cwd, b));
      if (type(dossier) !== 'dossier') continue;
      for (const e of disque.lister(dossier)) {
        if (e.nom.startsWith('.') && !o.dotglob) continue;
        const nom = b === null ? e.nom : `${b}/${e.nom}`.replace(/^\/\//, '/');
        if (e.type === 'dossier') { res.push({ nom, dossier: true }); file.push(nom); } else if (avecFichiers) res.push({ nom, dossier: false });
      }
    }
    return res;
  }

  /**
   * Développe un mot qui contient des jokers : `masque[k]` dit si le caractère k peut jouer le rôle de joker (ni guillemets, ni « \ »).
   * `o` : { ext (extglob), dotglob, globstar, nocase }. Rend la liste triée des chemins trouvés, vide s'il n'y en a aucun.
   */
  function glob(texte, masque, o = {}) {
    const chars = [...texte];
    const morceaux = [];
    let courant = ''; let aJoker = false; let mq = [];
    chars.forEach((ch, idx) => {
      if (ch === '/') { morceaux.push({ t: courant, joker: aJoker, mq }); courant = ''; aJoker = false; mq = []; return; }
      courant += ch; mq.push(masque[idx] === true); if (masque[idx]) aJoker = true;
    });
    morceaux.push({ t: courant, joker: aJoker, mq });
    let bases = [texte.startsWith('/') ? '' : null];
    for (let k = 0; k < morceaux.length; k++) {
      const m = morceaux[k];
      if (k === 0 && texte.startsWith('/') && m.t === '') continue;
      const dernier = k === morceaux.length - 1;
      if (o.globstar && m.joker && m.t === '**' && m.mq.every(Boolean)) { // « ** » seul dans son nom : zéro dossier ou davantage, à tous les niveaux
        const suivants = [];
        for (const base of bases) {
          if (dernier) { if (base !== null) suivants.push(`${base}/`.replace(/^\/\//, '/')); for (const x of sousArbre(base, o, true)) suivants.push(x.nom); } else { suivants.push(base); for (const x of sousArbre(base, o, false)) suivants.push(x.nom); }
        }
        bases = suivants.slice(0, 5000);
        if (bases.length === 0) break;
        continue;
      }
      const suivants = [];
      for (const base of bases) {
        const dossier = base === null ? cwd : (base === '' ? '/' : resoudreChemin(cwd, base));
        if (!m.joker) { if (base === null && m.t === '') continue; suivants.push(base === null ? m.t : `${base}/${m.t}`.replace(/^\/\//, '/')); continue; }
        if (type(dossier) !== 'dossier') continue;
        const re = o.ext && aGroupeEtendu(m.t)
          ? motifEtendu([...m.t].map((c, q) => (m.mq[q] || !/[\\*?[\]()|@+!]/.test(c) ? c : `\\${c}`)).join(''), { segment: true, echap: true, nocase: o.nocase })
          : jokerVersRegex(m.t, o.nocase, m.mq);
        for (const e of disque.lister(dossier)) {
          if (e.nom.startsWith('.') && !m.t.startsWith('.') && !o.dotglob) continue;
          if (re.test(e.nom)) suivants.push(base === null ? e.nom : `${base}/${e.nom}`.replace(/^\/\//, '/'));
        }
      }
      bases = suivants.slice(0, 5000); // plafond : « echo */*/*/* » sur un grand disque ne doit pas geler la page
      if (bases.length === 0) break;
    }
    const trouves = bases.filter((b) => b !== null && existe(chemin(b)));
    return [...new Set(trouves)].sort((a, b) => comparerNomsShell(a, b));
  }

  // ----------------------------------------------------------------------------------------- interpréteur
  const interprete = creerInterprete({
    T, env, exportes, commandes, disque, chemin, existe, type, lireOctets, glob, texteErreurDisque, couleurs, maintenant,
    dossier: () => [cwd, precedent],
    droit: (c, bit) => droit(c, bit), infoLien, umask: { lire: () => umaskShell, ecrire: (v) => { umaskShell = v; } },
    fixerDossier: ([c, p]) => { cwd = c; precedent = p; env.set('PWD', c); },
    lireLigne: lireLigne ? (invite) => lireLigne(invite) : null,
    partage, profondeur, surSortieFond,
    /** Crée un fichier fantôme (entrée d'un « <(cmd) » : ses octets ; sortie d'un « >(cmd) » : vide) ; rend son chemin, ou null s'il y en a trop. */
    creerFantome: (octets) => {
      if (fantomes.size >= MAX_FANTOMES) return null;
      while (fantomes.has(`/dev/fd/${prochainFd}`)) prochainFd = prochainFd <= 3 ? 63 : prochainFd - 1;
      const chemin = `/dev/fd/${prochainFd}`;
      prochainFd = prochainFd <= 3 ? 63 : prochainFd - 1;
      fantomes.set(chemin, { octets });
      return chemin;
    },
    /** Le contenu écrit dans un fichier fantôme, puis sa libération. */
    fermerFantome: (chemin) => { const f = fantomes.get(chemin); fantomes.delete(chemin); return f?.octets ?? new Uint8Array(); },
    /** « cmd & » : une copie du shell (variables, fonctions, dossier courant copiés ; disque partagé ; pas de lecture au clavier) qui exécute la commande en parallèle. */
    fork: (etat, sortieFond) => {
      const enfant = creerShell({ ...optionsShell, lireLigne: null, surSortieFond: sortieFond, partageTaches: partage, profondeurTaches: profondeur + 1 });
      enfant.interne.restaurer(etat);
      return { lancer: (ast, sur, entree) => enfant.interne.lancer(ast, sur, entree), interrompre: () => enfant.interrompre(), fermer: () => enfant.fermer() };
    },
  });
  Object.assign(commandes, interprete.builtins);

  return {
    /** Pour fork() : restaurer l'état copié du père, exécuter un arbre (entrée vide). */
    interne: { restaurer: (p) => interprete.restaurerEnfant(p), lancer: (ast, sur, entree) => interprete.executerArbre(ast, { surSegment: sur, entree: entree ?? { texte: '', pos: 0 }, enfant: true }) },
    /** Le terminal se ferme : arrête aussi les tâches de fond. */
    fermer: () => interprete.fermer(),
    /** Le dossier courant. */
    cwd: () => cwd,
    /** L'invite : le dossier courant, abrégé par « ~ » dans le projet. */
    invite() {
      const home = env.get('HOME') ?? '/';
      if (cwd === home) return '~';
      if (home !== '/' && cwd.startsWith(`${home}/`)) return `~${cwd.slice(home.length)}`;
      return cwd;
    },
    env: () => new Map(env),
    historique: () => [...historique],
    /** Vrai si le texte est inachevé (guillemet ouvert, « if » sans « fi », « | » final…) : le terminal doit demander la suite. */
    estIncomplet: (texte) => estIncomplet(texte),
    /** Arrête la commande en cours (Ctrl+C) ; elle s'achève avec le code 130. */
    interrompre: () => interprete.interrompre(),
    /**
     * Exécute une ligne (ou un script de plusieurs lignes). `surSegment(segment)` est appelé à mesure que la sortie arrive.
     * Retourne { segments: [{ flux, texte }], sortie, erreur, code, effacer, quitter }.
     */
    async executer(ligne, { surSegment = null, interactif = false, colonnes = 0 } = {}) {
      // Comme un vrai shell interactif : COLUMNS suit la largeur du terminal (utile à « select »)
      if (interactif && colonnes > 0) env.set('COLUMNS', String(Math.floor(colonnes)));
      const texte = ligne.trim();
      if (texte === '') { // une ligne vide ne change pas `$?`, mais bash signale quand même les tâches de fond terminées
        const segments = interactif ? interprete.avisTaches().map((l) => ({ flux: 'erreur', texte: `${l}\n` })) : [];
        for (const sg of segments) surSegment?.(sg);
        return { segments, sortie: '', erreur: segments.map((x) => x.texte).join(''), code: 0, effacer: false, quitter: false };
      }
      let aExecuter = ligne; let texteHist = texte;
      if (interactif && interprete.histexpandActif()) { // l'expansion « !! » « !$ » « ^a^b^ » des shells interactifs
        let d;
        try { d = developperHistorique(texte, historique); } catch (e) {
          if (!(e instanceof ErreurHistorique)) throw e;
          const sg = { flux: 'erreur', texte: `${e.message}\n` }; surSegment?.(sg);
          return { segments: [sg], sortie: '', erreur: sg.texte, code: 1, effacer: false, quitter: false };
        }
        if (d.change) {
          texteHist = d.texte; aExecuter = d.texte;
          const sg = { flux: 'erreur', texte: `${d.texte}\n` }; surSegment?.(sg); echoHistorique = [sg];
          if (d.affichageSeul) { historique.push(d.texte); heuresHistorique.push(Math.floor(Date.now() / 1000)); return { segments: [sg], sortie: '', erreur: sg.texte, code: 0, effacer: false, quitter: false }; }
        }
      }
      ajouterHistorique(texteHist);
      const r = await interprete.executer(aExecuter, { surSegment, interactif });
      if (echoHistorique) { r.segments.unshift(...echoHistorique); echoHistorique = null; }
      return {
        segments: r.segments,
        sortie: r.segments.filter((x) => x.flux === 'sortie').map((x) => x.texte).join(''),
        erreur: r.segments.filter((x) => x.flux === 'erreur').map((x) => x.texte).join(''),
        code: r.code, effacer: r.effacer, quitter: r.quitter,
      };
    },
    /** Complétion d'une ligne à la position `pos` : { debut, fin, candidats }. */
    completer(ligne, pos = ligne.length) {
      const avant = ligne.slice(0, pos);
      const m = /(?:^|[\s|;&<>])([^\s|;&<>]*)$/.exec(avant);
      const mot = m ? m[1] : '';
      const debut = pos - mot.length;
      let candidats = []; let candidatsRegle;
      const dernierSep = mot.lastIndexOf('/');
      const dossierMot = dernierSep >= 0 ? mot.slice(0, dernierSep + 1) : '';
      const debutNom = mot.slice(dernierSep + 1);
      const estCommande = /^\s*([^|;&]*[|;&]\s*)*$/.test(avant.slice(0, debut)) && !mot.includes('/');
      if (estCommande) candidats = [...new Set([...Object.keys(commandes), ...interprete.noms()])].filter((c) => c.startsWith(mot));
      else if ((candidatsRegle = interprete.completionPour(/(?:^|[|;&(]\s*)([^\s|;&()]+)(?:\s+[^|;&()]*)?$/.exec(avant.slice(0, debut))?.[1] ?? '', mot)) !== null) candidats = candidatsRegle; // « complete -W … commande »
      else {
        const dossier = resoudreChemin(cwd, dossierMot === '' ? '.' : dossierMot.startsWith('~') ? (env.get('HOME') ?? '/') + dossierMot.slice(1) : dossierMot);
        if (type(dossier) === 'dossier') {
          candidats = disque.lister(dossier)
            .filter((e) => e.nom.startsWith(debutNom) && (debutNom.startsWith('.') || !e.nom.startsWith('.')))
            .map((e) => `${dossierMot}${e.nom}${e.type === 'dossier' ? '/' : ''}`);
        }
      }
      return { debut, fin: pos, candidats: candidats.sort((a, b) => comparerNomsShell(a, b)) };
    },
  };
}
