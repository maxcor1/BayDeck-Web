// Le shell simulé : les commandes courantes qui agissent sur le disque virtuel, et le lien avec l'interpréteur (shell-interprete.js)
// qui lit les scripts (variables, tubes, redirections, if/for/while, fonctions…). AUCUN programme n'est lancé : tout est écrit ici en
// JavaScript. Fonctions sans page web, testées avec `node --test`. Les messages viennent d'un objet de textes (voir textes-terminal-*.js).

import { normaliser, parent, nomDe, joindre, ErreurDisque } from './disque.js';
import { decoderBrut } from './texte.js';
import { creerCommandesTexte } from './shell-commandes-texte.js';
import { analyserOptionsCat, catTexte } from './shell-texte.js';
import { analyserOptionsWc, compterTexte, formaterWc } from './shell-wc.js';
import { analyserOptionsOd, formaterOd } from './shell-od.js';
import { analyserOptionsMktemp, construireNomTemporaire, caracteresAuHasard } from './shell-mktemp.js';
import { creerCommandesFichiers } from './shell-commandes-fichiers.js';
import { creerCommandesArchives } from './shell-commandes-archives.js';
import { creerCommandeNode } from './shell-commande-node.js';
import { creerFind } from './shell-find.js';
import { creerAwk } from './shell-awk.js';
import { motifEtendu, aGroupeEtendu } from './shell-motif.js';
import { creerInterprete, LIMITE_SORTIE as LIMITE } from './shell-interprete.js';
import { estIncomplet } from './shell-analyse.js';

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
  let r = '^';
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]; const joker = masque === null || masque[i] === true;
    if (c === '*' && joker) r += '[^/]*';
    else if (c === '?' && joker) r += '[^/]';
    else if (c === '[' && joker) {
      const f = cs.indexOf(']', i + 2);
      if (f > 0) { let classe = cs.slice(i + 1, f).join(''); if (classe[0] === '!') classe = `^${classe.slice(1)}`; r += `[${classe.replace(/\\/g, '\\\\')}]`; i = f; } else r += '\\[';
    } else r += c.replace(/[.+*?[\]^${}()|\\/]/g, '\\$&');
  }
  try { return new RegExp(`${r}$`, nocase ? 'i' : ''); } catch { return new RegExp(`^${motif.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, nocase ? 'i' : ''); } // classe invalide (« [z-a] ») : le motif est pris tel quel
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
  const { disque: disqueReel, textes, racine = '/', texteErreurDisque = (e) => e.message, maintenant = () => new Date(), ouvrir = null, utilisateur = 'dev', machine = 'devstation', git = null, couleurs = true, lireLigne = null, executerNode = null, delaiNodeMs, surSortieFond = null } = optionsShell;
  // Fichiers « fantômes » : « <(cmd) » et « >(cmd) » donnent un chemin /dev/fd/N que les commandes lisent ou écrivent comme un fichier.
  // Ils vivent en mémoire (jamais sur le disque ni dans l'arbre des projets) et sont libérés à la fin de la commande qui les utilise.
  const fantomes = new Map(); // chemin → { octets }
  let prochainFd = 63;
  const MAX_FANTOMES = 50;
  const encodeur = new TextEncoder();
  const disque = new Proxy(disqueReel, {
    get(cible, cle) {
      const v = Reflect.get(cible, cle);
      if (typeof v !== 'function') return v;
      if (fantomes.size === 0) return v.bind(cible);
      if (cle === 'existe') return (c) => fantomes.has(c) || v.call(cible, c);
      if (cle === 'type') return (c) => (fantomes.has(c) ? 'fichier' : v.call(cible, c));
      if (cle === 'lire') return (c) => (fantomes.has(c) ? fantomes.get(c).octets : v.call(cible, c));
      if (cle === 'ecrire') return async (c, contenu) => { const f = fantomes.get(c); if (f) { f.octets = typeof contenu === 'string' ? encodeur.encode(contenu) : contenu; return undefined; } return v.call(cible, c, contenu); };
      return v.bind(cible);
    },
  });
  const partage = optionsShell.partageTaches ?? { vivants: 0, pid: 5000 }; // les tâches de fond de tout le terminal (ce shell et ses copies) : plafond et numéros de processus
  const profondeur = optionsShell.profondeurTaches ?? 0;
  const T = textes;
  const env = new Map([['HOME', racine], ['PWD', racine], ['USER', utilisateur], ['HOSTNAME', machine], ['SHELL', '/bin/devsh'], ['?', '0'], ['OPTIND', '1']]);
  let cwd = racine;
  let precedent = racine;
  const historique = [];
  const exportes = new Set(['HOME', 'PWD', 'USER', 'HOSTNAME', 'SHELL']);

  const chemin = (arg) => resoudreChemin(cwd, arg);
  const existe = (c) => c === '/' || disque.existe(c);
  const type = (c) => (c === '/' ? 'dossier' : disque.type(c));
  const lireOctets = (c) => disque.lire(c);

  /** Affichage d'un chemin comme il a été tapé : relatif au dossier courant si possible. */
  const montrer = (arg) => arg;

  // ------------------------------------------------------------------------------------------ outils d'E/S
  function lireTexteFichier(nomCmd, arg, sortie) {
    const c = chemin(arg);
    if (!existe(c)) { sortie.err(T.erreurs.introuvable(nomCmd, montrer(arg))); return null; }
    if (type(c) === 'dossier') { sortie.err(T.erreurs.estDossier(nomCmd, montrer(arg))); return null; }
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
      if (texte === null) { ctx.code = 1; continue; }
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
            if (v === undefined) { ctx.err(T.erreurs.manque(nomCmd, `valeur de -${o}`)); ctx.code = 2; return null; }
            valeurs[o] = v; break;
          }
          if (!autorisees.includes(o)) { ctx.err(T.erreurs.option(nomCmd, `-${o}`)); ctx.code = 2; return null; }
          opts.add(o);
        }
      } else reste.push(a);
    }
    return { opts, valeurs, reste };
  }

  const erreurDisque = (nomCmd, ctx, e, arg) => {
    if (e instanceof ErreurDisque) {
      if (e.code === 'introuvable') ctx.err(T.erreurs.introuvable(nomCmd, arg));
      else if (e.code === 'existe') ctx.err(T.erreurs.existe(nomCmd, arg));
      else if (e.code === 'dossier') ctx.err(T.erreurs.estDossier(nomCmd, arg));
      else if (e.code === 'fichier') ctx.err(T.erreurs.pasDossier(nomCmd, arg));
      else ctx.err(T.erreurs.autre(nomCmd, texteErreurDisque(e)));
    } else ctx.err(T.erreurs.autre(nomCmd, String(e?.message ?? e)));
    ctx.code = 1;
  };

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
    pwd(ctx) { ctx.out(`${cwd}\n`); },
    cd(ctx) {
      let cible = ctx.args[0];
      if (cible === undefined) cible = env.get('HOME') ?? '/';
      else if (cible === '-') cible = precedent;
      const c = chemin(cible);
      if (!existe(c)) { ctx.err(T.erreurs.introuvable('cd', cible)); ctx.code = 1; return; }
      if (type(c) !== 'dossier') { ctx.err(T.erreurs.pasDossier('cd', cible)); ctx.code = 1; return; }
      precedent = cwd; cwd = c; env.set('PWD', c);
    },
    cat(ctx) {
      const o = analyserOptionsCat(ctx.args);
      if (o.erreur) { ctx.err(T.erreurs.option('cat', o.erreur)); ctx.code = 1; return; } // GNU cat : code 1
      // Les fichiers sont lus bout à bout : numéros, lignes vides réduites et ligne commencée continuent d'un fichier au suivant, comme GNU cat.
      const texte = entrees('cat', o.fichiers, ctx).map((e) => e.texte).join('');
      ctx.out(o.n || o.b || o.E || o.T || o.v || o.s ? catTexte(texte, o) : texte);
    },
    async mkdir(ctx) {
      const o = options('mkdir', ctx.args, ['p'], [], ctx);
      if (!o) return;
      if (o.reste.length === 0) { ctx.err(T.erreurs.manque('mkdir', 'dossier')); ctx.code = 1; return; }
      for (const arg of o.reste) {
        const c = chemin(arg);
        try {
          if (c === '/') throw new ErreurDisque('existe', 'racine');
          if (existe(c)) { if (o.opts.has('p') && type(c) === 'dossier') continue; throw new ErreurDisque('existe', c, { chemin: c }); }
          if (!o.opts.has('p') && !existe(parent(c))) throw new ErreurDisque('introuvable', parent(c));
          await disque.creerDossier(c);
        } catch (e) { erreurDisque('mkdir', ctx, e, arg); }
      }
    },
    async touch(ctx) {
      if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('touch', 'fichier')); ctx.code = 1; return; }
      for (const arg of ctx.args) {
        const c = chemin(arg);
        try {
          if (type(c) === 'dossier') continue;
          await disque.ecrire(c, existe(c) ? lireOctets(c) : new Uint8Array());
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
        if (!existe(c)) { if (!o.opts.has('f')) { ctx.err(T.erreurs.introuvable('rm', arg)); ctx.code = 1; } continue; }
        if (type(c) === 'dossier' && !o.opts.has('r') && !o.opts.has('R')) { ctx.err(T.erreurs.estDossier('rm', arg)); ctx.code = 1; continue; }
        try {
          await disque.supprimer(c);
          if (cwd === c || cwd.startsWith(`${c}/`)) { cwd = parent(c); env.set('PWD', cwd); }
          if (o.opts.has('v')) ctx.out(`${arg}\n`);
        } catch (e) { erreurDisque('rm', ctx, e, arg); }
      }
    },
    async rmdir(ctx) {
      if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('rmdir', 'dossier')); ctx.code = 1; return; }
      for (const arg of ctx.args) {
        const c = chemin(arg);
        if (c === '/') { ctx.err(T.erreurs.racine('rmdir')); ctx.code = 1; continue; }
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('rmdir', arg)); ctx.code = 1; continue; }
        if (type(c) !== 'dossier') { ctx.err(T.erreurs.pasDossier('rmdir', arg)); ctx.code = 1; continue; }
        if (disque.lister(c).length > 0) { ctx.err(T.erreurs.nonVide('rmdir', arg)); ctx.code = 1; continue; }
        try { await disque.supprimer(c); } catch (e) { erreurDisque('rmdir', ctx, e, arg); }
      }
    },
    async cp(ctx) { await copier('cp', ctx, false); },
    async mv(ctx) { await copier('mv', ctx, true); },
    wc(ctx) {
      const o = analyserOptionsWc(ctx.args);
      if (o.erreur) { ctx.err(T.erreurs.option('wc', o.erreur)); ctx.code = 1; return; } // GNU wc : code 1
      const operandes = o.fichiers.length === 0 ? ['-'] : o.fichiers;
      const lignes = []; const tailles = []; const decodeur = new TextDecoder('utf-8', { ignoreBOM: true }); // ignoreBOM : un U+FEFF du début est un caractère à compter
      for (const arg of operandes) {
        if (arg === '-') {
          if (ctx.stdin === null && o.fichiers.length === 0) return; // pas d'entrée standard : rien à compter
          const texte = ctx.stdin ?? '';
          tailles.push(ctx.entree?.taille ?? null); // fichier redirigé : sa taille ; tube ou here-document : null
          lignes.push({ nom: o.fichiers.length === 0 ? '' : '-', compte: compterTexte(texte) });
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
        try { if (o.dossier) await disque.creerDossier(c); else await disque.ecrire(c, new Uint8Array()); } catch (e) { if (!o.silence) erreurDisque('mktemp', ctx, e, nom); ctx.code = 1; return; }
      }
      ctx.out(`${nom}\n`);
    },
    od(ctx) {
      const o = analyserOptionsOd(ctx.args);
      if (o.erreur) { ctx.err(o.option ? T.erreurs.option('od', o.option) : T.erreurs.autre('od', o.erreur)); ctx.code = 1; return; } // GNU od : code 1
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
      const r = formaterOd(utiles, o, o.saut);
      if (r.avertissement) ctx.err(T.erreurs.autre('od', r.avertissement));
      ctx.out(r.sortie);
    },
    stat(ctx) {
      if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('stat', 'chemin')); ctx.code = 1; return; }
      for (const arg of ctx.args) {
        const c = chemin(arg);
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('stat', arg)); ctx.code = 1; continue; }
        const i = disque.info(c);
        ctx.out(`${arg}  ${i.type === 'dossier' ? T.ls.dossier : T.ls.fichier}  ${i.taille} o  ${new Date(i.modifie || 0).toISOString().slice(0, 19).replace('T', ' ')}\n`);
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
    whoami(ctx) { ctx.out(`${env.get('USER')}\n`); },
    hostname(ctx) { ctx.out(`${env.get('HOSTNAME')}\n`); },
    history(ctx) { if (historique.length === 0) ctx.out(`${T.historiqueVide}\n`); historique.forEach((l, k) => ctx.out(`${String(k + 1).padStart(5)}  ${l}\n`)); },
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
  Object.assign(commandes, creerCommandesTexte(outils), creerCommandesFichiers(outils), creerCommandesArchives(outils), creerFind(outils), creerAwk(outils));
  if (executerNode) Object.assign(commandes, creerCommandeNode({ ...outils, exportes, cwd: () => cwd, texteErreurDisque, executerNode, delaiMs: delaiNodeMs }));

  async function copier(nomCmd, ctx, deplacer) {
    const o = options(nomCmd, ctx.args, ['r', 'R', 'f'], [], ctx);
    if (!o) return;
    if (o.reste.length < 2) { ctx.err(T.erreurs.manque(nomCmd, o.reste.length === 0 ? 'source' : 'destination')); ctx.code = 1; return; }
    const sources = o.reste.slice(0, -1);
    const dest = o.reste.at(-1);
    const cd = chemin(dest);
    const destEstDossier = type(cd) === 'dossier';
    if (sources.length > 1 && !destEstDossier) { ctx.err(T.erreurs.pasDossier(nomCmd, dest)); ctx.code = 1; return; }
    for (const src of sources) {
      const cs = chemin(src);
      if (cs === '/') { ctx.err(T.erreurs.racine(nomCmd)); ctx.code = 1; continue; }
      if (!existe(cs)) { ctx.err(T.erreurs.introuvable(nomCmd, src)); ctx.code = 1; continue; }
      const cible = destEstDossier ? joindre(cd, nomDe(cs)) : cd;
      try {
        if (cs === cible) continue;
        if (existe(cible) && !(type(cible) === 'fichier' && type(cs) === 'fichier' && !deplacer)) {
          if (!(type(cible) === 'fichier' && type(cs) === 'fichier')) throw new ErreurDisque('existe', cible, { chemin: cible });
        }
        if (deplacer) {
          if (existe(cible)) { if (type(cible) === 'dossier') throw new ErreurDisque('existe', cible, { chemin: cible }); await disque.supprimer(cible); }
          await disque.renommer(cs, cible);
          if (cwd === cs || cwd.startsWith(`${cs}/`)) { cwd = cible + cwd.slice(cs.length); env.set('PWD', cwd); }
        } else if (type(cs) === 'dossier') {
          if (!o.opts.has('r') && !o.opts.has('R')) { ctx.err(T.erreurs.estDossier(nomCmd, src)); ctx.code = 1; continue; }
          if (cible.startsWith(`${cs}/`)) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
          await disque.creerDossier(cible).catch((e) => { if (e.code !== 'existe') throw e; });
          for (const e of sousFichiers(cs)) {
            const rel = e.chemin.slice(cs.length);
            if (e.type === 'dossier') await disque.creerDossier(cible + rel).catch((x) => { if (x.code !== 'existe') throw x; });
            else await disque.ecrire(cible + rel, e.contenu);
          }
        } else await disque.ecrire(cible, lireOctets(cs));
      } catch (e) { erreurDisque(nomCmd, ctx, e, src); }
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
    return [...new Set(trouves)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }

  // ----------------------------------------------------------------------------------------- interpréteur
  const interprete = creerInterprete({
    T, env, exportes, commandes, disque, chemin, existe, type, lireOctets, glob, texteErreurDisque, couleurs, maintenant,
    dossier: () => [cwd, precedent],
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
      return { lancer: (ast, sur) => enfant.interne.lancer(ast, sur), interrompre: () => enfant.interrompre(), fermer: () => enfant.fermer() };
    },
  });
  Object.assign(commandes, interprete.builtins);

  return {
    /** Pour fork() : restaurer l'état copié du père, exécuter un arbre (entrée vide). */
    interne: { restaurer: (p) => interprete.restaurerEnfant(p), lancer: (ast, sur) => interprete.executerArbre(ast, { surSegment: sur, entree: { texte: '', pos: 0 }, enfant: true }) },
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
      if (historique.at(-1) !== texte) historique.push(texte);
      const r = await interprete.executer(ligne, { surSegment, interactif });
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
      let candidats = [];
      const dernierSep = mot.lastIndexOf('/');
      const dossierMot = dernierSep >= 0 ? mot.slice(0, dernierSep + 1) : '';
      const debutNom = mot.slice(dernierSep + 1);
      const estCommande = /^\s*([^|;&]*[|;&]\s*)*$/.test(avant.slice(0, debut)) && !mot.includes('/');
      if (estCommande) candidats = [...new Set([...Object.keys(commandes), ...interprete.noms()])].filter((c) => c.startsWith(mot));
      else {
        const dossier = resoudreChemin(cwd, dossierMot === '' ? '.' : dossierMot.startsWith('~') ? (env.get('HOME') ?? '/') + dossierMot.slice(1) : dossierMot);
        if (type(dossier) === 'dossier') {
          candidats = disque.lister(dossier)
            .filter((e) => e.nom.startsWith(debutNom) && (debutNom.startsWith('.') || !e.nom.startsWith('.')))
            .map((e) => `${dossierMot}${e.nom}${e.type === 'dossier' ? '/' : ''}`);
        }
      }
      return { debut, fin: pos, candidats: candidats.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) };
    },
  };
}
