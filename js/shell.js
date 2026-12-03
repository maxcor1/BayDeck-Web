// Le shell simulé : analyse d'une ligne de commande (guillemets, variables, jokers, tubes, redirections) et commandes
// courantes qui agissent sur le disque virtuel. AUCUN programme n'est lancé : tout est écrit ici en JavaScript. Fonctions
// sans page web, testées avec `node --test`. Les messages viennent d'un objet de textes (voir textes-terminal-*.js).

import { normaliser, parent, nomDe, joindre, ErreurDisque } from './disque.js';
import { decoder } from './texte.js';
import { creerCommandesTexte } from './shell-commandes-texte.js';
import { creerCommandesFichiers } from './shell-commandes-fichiers.js';

export const LIMITE_SORTIE = 1_000_000;
const MAX_PROFONDEUR_RECURSION = 40;

// --------------------------------------------------------------------------------------- analyse d'une ligne
/**
 * Découpe une ligne en listes de pipelines. Un mot est une suite de parties { t, q } (q : 'aucun' | 'double' | 'simple' | 'echappe') :
 * ce qui est entre apostrophes ou échappé ne subit ni variable, ni joker, ni tilde.
 * @returns { listes: [{ lien: null|';'|'&&'|'||', pipeline: [{ mots, redirs }] }] } ou { erreur: { type, ... } }
 */
export function analyserLigne(ligne) {
  const listes = [];
  let pipeline = [];
  let commande = { mots: [], redirs: [] };
  let mot = null;
  let lien = null;
  let i = 0;
  const n = ligne.length;
  const finMot = () => { if (mot !== null) { commande.mots.push(mot); mot = null; } };
  const ajouter = (t, q) => { if (mot === null) mot = []; const dernier = mot.at(-1); if (dernier && dernier.q === q) dernier.t += t; else mot.push({ t, q }); };
  const finCommande = (operateur) => {
    finMot();
    const vide = commande.mots.length === 0 && commande.redirs.length === 0;
    if (vide) return 'vide';
    pipeline.push(commande);
    commande = { mots: [], redirs: [] };
    return 'ok';
  };
  const finPipeline = () => { if (pipeline.length > 0) { listes.push({ lien, pipeline }); pipeline = []; } };

  while (i < n) {
    const c = ligne[i];
    if (c === ' ' || c === '\t' || c === '\r') { finMot(); i++; continue; }
    if (c === '\n') { finMot(); i++; if (commande.mots.length > 0 || commande.redirs.length > 0) { finCommande(';'); finPipeline(); lien = ';'; } continue; }
    if (c === '#' && mot === null) break; // commentaire jusqu'à la fin de la ligne
    if (c === "'") {
      const f = ligne.indexOf("'", i + 1);
      if (f < 0) return { erreur: { type: 'guillemet' } };
      if (mot === null) mot = [];
      mot.push({ t: ligne.slice(i + 1, f), q: 'simple' });
      i = f + 1; continue;
    }
    if (c === '"') {
      let j = i + 1; let texte = '';
      let ferme = false;
      while (j < n) {
        const x = ligne[j];
        if (x === '\\' && j + 1 < n && '"\\$`'.includes(ligne[j + 1])) { texte += ligne[j] === '\\' && ligne[j + 1] === '$' ? '\u0000$' : ligne[j + 1]; j += 2; continue; }
        if (x === '"') { ferme = true; break; }
        texte += x; j++;
      }
      if (!ferme) return { erreur: { type: 'guillemet' } };
      if (mot === null) mot = [];
      mot.push({ t: texte, q: 'double' });
      i = j + 1; continue;
    }
    if (c === '\\') {
      if (i + 1 < n) { if (mot === null) mot = []; mot.push({ t: ligne[i + 1], q: 'echappe' }); i += 2; } else i++;
      continue;
    }
    // Redirections : >, >>, <, 2>, 2>>, 2>&1
    const num = /^(\d?)(>>|>&|>|<)/.exec(ligne.slice(i, i + 4));
    if (num && (num[1] === '' || mot === null || mot.length === 0) && !(num[1] !== '' && mot !== null)) {
      const fd = num[1] === '' ? (num[2] === '<' ? 0 : 1) : Number(num[1]);
      finMot();
      i += num[0].length;
      if (num[2] === '>&') {
        const m = /^\s*(\d)/.exec(ligne.slice(i));
        if (!m) return { erreur: { type: 'syntaxe', pres: '>&' } };
        commande.redirs.push({ fd, op: 'dup', cible: Number(m[1]) });
        i += m[0].length;
        continue;
      }
      while (i < n && (ligne[i] === ' ' || ligne[i] === '\t')) i++;
      // Le nom du fichier : le mot qui suit
      const sous = analyserMot(ligne, i);
      if (sous.erreur) return sous;
      if (sous.mot === null) return { erreur: { type: 'syntaxe', pres: num[2] } };
      commande.redirs.push({ fd, op: num[2], cible: sous.mot });
      i = sous.fin; continue;
    }
    if (c === '|' || c === '&' || c === ';') {
      const deux = ligne.slice(i, i + 2);
      const operateur = deux === '||' ? '||' : deux === '&&' ? '&&' : c === '|' ? '|' : c === ';' ? ';' : null;
      if (operateur === null) { ajouter(c, 'aucun'); i++; continue; } // « & » seul : texte ordinaire (pas de tâches de fond)
      finMot();
      const r = finCommande(operateur);
      if (r === 'vide') return { erreur: { type: 'syntaxe', pres: operateur } };
      i += operateur.length;
      if (operateur === '|') { if (r !== 'ok') return { erreur: { type: 'syntaxe', pres: '|' } }; continue; }
      if (r === 'ok') finPipeline();
      lien = operateur;
      continue;
    }
    ajouter(c, 'aucun');
    i++;
  }
  finMot();
  const r = finCommande('fin');
  if (r === 'ok') finPipeline();
  else if (pipeline.length > 0) return { erreur: { type: 'syntaxe', pres: '|' } };
  if (lien !== null && lien !== ';' && listes.length > 0 && r !== 'ok') return { erreur: { type: 'syntaxe', pres: lien } };
  return { listes };
}

/** Lit un mot (pour le nom d'une redirection) à partir de i ; retourne { mot, fin } ou { erreur }. */
function analyserMot(ligne, depart) {
  let i = depart; let mot = null;
  const n = ligne.length;
  const ajouter = (t, q) => { if (mot === null) mot = []; const d = mot.at(-1); if (d && d.q === q) d.t += t; else mot.push({ t, q }); };
  while (i < n && !' \t\r\n|&;<>'.includes(ligne[i])) {
    const c = ligne[i];
    if (c === "'") { const f = ligne.indexOf("'", i + 1); if (f < 0) return { erreur: { type: 'guillemet' } }; if (mot === null) mot = []; mot.push({ t: ligne.slice(i + 1, f), q: 'simple' }); i = f + 1; continue; }
    if (c === '"') { const f = ligne.indexOf('"', i + 1); if (f < 0) return { erreur: { type: 'guillemet' } }; if (mot === null) mot = []; mot.push({ t: ligne.slice(i + 1, f), q: 'double' }); i = f + 1; continue; }
    if (c === '\\' && i + 1 < n) { ajouter(ligne[i + 1], 'echappe'); i += 2; continue; }
    ajouter(c, 'aucun'); i++;
  }
  return { mot, fin: i };
}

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

/** Un motif de joker (« * », « ? », « [abc] ») en expression régulière. */
export function jokerVersRegex(motif) {
  let r = '^';
  for (let i = 0; i < motif.length; i++) {
    const c = motif[i];
    if (c === '*') r += '[^/]*';
    else if (c === '?') r += '[^/]';
    else if (c === '[') {
      const f = motif.indexOf(']', i + 2);
      if (f > 0) { let classe = motif.slice(i + 1, f); if (classe[0] === '!') classe = `^${classe.slice(1)}`; r += `[${classe.replace(/\\/g, '\\\\')}]`; i = f; } else r += '\\[';
    } else r += c.replace(/[.+^${}()|\\/]/g, '\\$&');
  }
  try { return new RegExp(`${r}$`); } catch { return new RegExp(`^${motif.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`); } // classe invalide (« [z-a] ») : le motif est pris tel quel
}

// ---------------------------------------------------------------------------------------------------- shell
/**
 * @param disque    le disque virtuel
 * @param textes    les textes du terminal (textes-terminal-*.js)
 * @param options   { racine : dossier de départ, texteErreurDisque(e), maintenant(), ouvrir(chemin) : ouvre un fichier dans l'éditeur,
 *                    utilisateur, machine, couleurs : ajouter des couleurs ANSI quand la sortie va à l'écran }
 */
export function creerShell({ disque, textes, racine = '/', texteErreurDisque = (e) => e.message, maintenant = () => new Date(), ouvrir = null, utilisateur = 'dev', machine = 'devstation', git = null, couleurs = true }) {
  const T = textes;
  const env = new Map([['HOME', racine], ['PWD', racine], ['USER', utilisateur], ['HOSTNAME', machine], ['SHELL', '/bin/devsh'], ['?', '0']]);
  let cwd = racine;
  let precedent = racine;
  const historique = [];
  let sortieTotale = 0;

  const chemin = (arg) => resoudreChemin(cwd, arg);
  const existe = (c) => c === '/' || disque.existe(c);
  const type = (c) => (c === '/' ? 'dossier' : disque.type(c));
  const lireOctets = (c) => disque.lire(c);

  /** Affichage d'un chemin comme il a été tapé : relatif au dossier courant si possible. */
  const montrer = (arg) => arg;

  // ------------------------------------------------------------------------------------------ expansion
  function developper(mot) {
    // 1. variables et tilde
    let texte = '';
    const masque = []; // pour chaque caractère : peut-il être un joker ?
    mot.forEach((p, k) => {
      let t = p.t;
      if (p.q !== 'simple' && p.q !== 'echappe') {
        t = t.replace(/\$(?:\{(\w+|\?)\}|(\w+|\?))/g, (tout, a, b) => env.get(a ?? b) ?? '');
        t = t.replace(/\u0000\$/g, '$');
        if (k === 0 && p.q === 'aucun' && (t === '~' || t.startsWith('~/'))) t = (env.get('HOME') ?? '/') + t.slice(1);
      }
      const joker = p.q === 'aucun';
      for (const ch of t) { texte += ch; masque.push(joker && '*?['.includes(ch)); }
    });
    // Un mot sans guillemets qui devient vide (variable inconnue) disparaît, comme dans un vrai shell
    if (texte === '' && mot.every((p) => p.q === 'aucun')) return [];
    // 2. joker
    if (!masque.some(Boolean)) return [texte];
    const chars = [...texte];
    // On ne développe que sur le dernier niveau ou sur chaque niveau contenant un joker
    const morceaux = [];
    let courant = ''; let aJoker = false;
    chars.forEach((ch, idx) => {
      if (ch === '/') { morceaux.push({ t: courant, joker: aJoker }); courant = ''; aJoker = false; return; }
      courant += ch; if (masque[idx]) aJoker = true;
    });
    morceaux.push({ t: courant, joker: aJoker });
    let bases = [texte.startsWith('/') ? '' : null];
    for (let k = 0; k < morceaux.length; k++) {
      const m = morceaux[k];
      if (k === 0 && texte.startsWith('/') && m.t === '') continue;
      const suivants = [];
      for (const base of bases) {
        const dossier = base === null ? cwd : (base === '' ? '/' : resoudreChemin(cwd, base));
        if (!m.joker) { suivants.push(base === null ? m.t : `${base}/${m.t}`.replace(/^\/\//, '/')); continue; }
        if (type(dossier) !== 'dossier') continue;
        const re = jokerVersRegex(m.t);
        for (const e of disque.lister(dossier)) {
          if (e.nom.startsWith('.') && !m.t.startsWith('.')) continue;
          if (re.test(e.nom)) suivants.push(base === null ? e.nom : `${base}/${e.nom}`.replace(/^\/\//, '/'));
        }
      }
      bases = suivants.slice(0, 5000); // plafond : « echo */*/*/* » sur un grand disque ne doit pas geler la page
      if (bases.length === 0) break;
    }
    const trouves = bases.filter((b) => b !== null && existe(chemin(b)));
    return trouves.length > 0 ? trouves.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : [texte];
  }

  // ------------------------------------------------------------------------------------------ outils d'E/S
  function creerFlux() {
    return { texte: '', ecrire(s) { this.texte += s; } };
  }

  function lireTexteFichier(nomCmd, arg, sortie) {
    const c = chemin(arg);
    if (!existe(c)) { sortie.err(T.erreurs.introuvable(nomCmd, montrer(arg))); return null; }
    if (type(c) === 'dossier') { sortie.err(T.erreurs.estDossier(nomCmd, montrer(arg))); return null; }
    const lu = decoder(lireOctets(c), 50 * 1024 * 1024);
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
      const o = options('cat', ctx.args, ['n'], [], ctx);
      if (!o) return;
      let numero = 1;
      for (const e of entrees('cat', o.reste, ctx)) {
        const lignes = e.texte.split('\n');
        const fin = e.texte.endsWith('\n');
        if (o.opts.has('n')) {
          const utiles = fin ? lignes.slice(0, -1) : lignes;
          ctx.out(`${utiles.map((l) => `${String(numero++).padStart(6)}  ${l}`).join('\n')}${fin ? '\n' : ''}`);
        } else ctx.out(e.texte);
      }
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
      const o = options('wc', ctx.args, ['l', 'w', 'c', 'm', 'L'], [], ctx);
      if (!o) return;
      const choix = ['l', 'w', 'c'].filter((k) => o.opts.has(k) || o.opts.has('m') && k === 'c');
      const colonnes = choix.length === 0 ? ['l', 'w', 'c'] : choix;
      const ents = entrees('wc', o.reste, ctx);
      const compter = (t) => ({ l: (t.match(/\n/g) ?? []).length, w: (t.trim() === '' ? 0 : t.trim().split(/\s+/).length), c: new TextEncoder().encode(t).length });
      const lignes = ents.map((e) => ({ nom: e.nom === '-' ? '' : e.nom, ...compter(e.texte) }));
      const total = lignes.reduce((t, r) => ({ l: t.l + r.l, w: t.w + r.w, c: t.c + r.c }), { l: 0, w: 0, c: 0 });
      // Largeur des nombres comme GNU wc : 1 pour un seul nombre d'une seule source, 7 pour l'entrée standard, sinon les chiffres du plus grand total d'octets
      const largeur = colonnes.length === 1 && lignes.length === 1 ? 1 : (o.reste.length === 0 ? 7 : Math.max(1, String(total.c).length));
      const ecrire = (r, nom) => ctx.out(`${colonnes.map((k) => String(r[k]).padStart(largeur)).join(' ')}${nom ? ` ${nom}` : ''}\n`);
      lignes.forEach((r) => ecrire(r, r.nom));
      if (lignes.length > 1) ecrire(total, 'total');
    },
    find(ctx) {
      const args = [...ctx.args];
      const chemins = [];
      while (args.length > 0 && !args[0].startsWith('-')) chemins.push(args.shift());
      let nom = null; let typeVoulu = null; let profMax = Infinity;
      while (args.length > 0) {
        const a = args.shift();
        if (a === '-name' || a === '-iname') { nom = args.shift(); if (nom === undefined) { ctx.err(T.erreurs.manque('find', 'motif')); ctx.code = 1; return; } if (a === '-iname') nom = `(?i)${nom}`; }
        else if (a === '-type') typeVoulu = args.shift();
        else if (a === '-maxdepth') { const v = nombreOk(args.shift() ?? ''); if (v === null) { ctx.err(T.erreurs.nombre('find', '-maxdepth')); ctx.code = 1; return; } profMax = v; }
        else { ctx.err(T.erreurs.option('find', a)); ctx.code = 1; return; }
      }
      const insensible = nom?.startsWith('(?i)');
      const re = nom === null ? null : new RegExp(jokerVersRegex(insensible ? nom.slice(4) : nom).source, insensible ? 'i' : '');
      for (const arg of chemins.length > 0 ? chemins : ['.']) {
        const c = chemin(arg);
        if (!existe(c)) { ctx.err(T.erreurs.introuvable('find', arg)); ctx.code = 1; continue; }
        const accepter = (nomFichier, t) => (re === null || re.test(nomFichier)) && (typeVoulu === null || (typeVoulu === 'f' ? t === 'fichier' : typeVoulu === 'd' ? t === 'dossier' : true));
        if (accepter(nomDe(c) || '/', type(c))) ctx.out(`${arg}\n`);
        if (type(c) !== 'dossier') continue;
        for (const e of sousFichiers(c)) {
          const rel = e.chemin.slice(c.length + 1);
          if (rel.split('/').length > profMax) continue;
          if (accepter(nomDe(e.chemin), e.type)) ctx.out(`${arg === '.' ? '.' : arg.replace(/\/$/, '')}/${rel}\n`);
        }
      }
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
    env(ctx) { for (const [k, v] of [...env].filter(([k]) => k !== '?').sort(([a], [b]) => (a < b ? -1 : 1))) ctx.out(`${k}=${v}\n`); },
    export(ctx) {
      for (const a of ctx.args) {
        const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(a);
        if (m) env.set(m[1], m[2]);
        else if (!/^[A-Za-z_]\w*$/.test(a)) { ctx.err(T.erreurs.autre('export', `« ${a} » : nom invalide`)); ctx.code = 1; }
      }
    },
    unset(ctx) { for (const a of ctx.args) if (a !== '?') env.delete(a); },
    history(ctx) { if (historique.length === 0) ctx.out(`${T.historiqueVide}\n`); historique.forEach((l, k) => ctx.out(`${String(k + 1).padStart(5)}  ${l}\n`)); },
    clear(ctx) { ctx.effacer = true; },
    async sleep(ctx) {
      const v = Number.parseFloat(ctx.args[0] ?? '');
      if (!(v >= 0)) { ctx.err(T.erreurs.nombre('sleep', ctx.args[0] ?? '')); ctx.code = 1; return; }
      await new Promise((ok) => setTimeout(ok, Math.min(v, 5) * 1000));
    },
    true() {},
    false(ctx) { ctx.code = 1; },
    type(ctx) {
      for (const a of ctx.args) { if (Object.hasOwn(commandes, a)) ctx.out(`${a}: ${T.type}\n`); else { ctx.err(T.erreurs.inconnue(a)); ctx.code = 1; } }
    },
    exit(ctx) { ctx.quitter = true; },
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
  };
  Object.assign(commandes, creerCommandesTexte(outils), creerCommandesFichiers(outils));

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

  // ----------------------------------------------------------------------------------------------- exécution
  /** Exécute un pipeline. Retourne le code de sortie. */
  async function executerPipeline(pipeline, entreeStandard, segments, etat) {
    let stdin = entreeStandard;
    let code = 0;
    for (let k = 0; k < pipeline.length; k++) {
      const cmd = pipeline[k];
      const dernier = k === pipeline.length - 1;
      // Mots développés
      const argv = cmd.mots.flatMap((m) => developper(m));
      const nom = argv[0];
      const versLeFichier = cmd.redirs.some((r) => r.op !== 'dup' && r.op !== '<' && r.fd === 1);
      const ctx = {
        args: argv.slice(1), stdin, code: 0, effacer: false, quitter: false, tty: dernier && !versLeFichier, couleur: couleurs && dernier && !versLeFichier,
        flux: { sortie: '', erreur: '' },
        out(s) { this.flux.sortie += s; },
        err(s) { this.flux.erreur += `${s}\n`; },
      };
      // Redirections
      let versFichier = null; let erreurVersFichier = null; let erreurDansSortie = false; let ok = true;
      for (const r of cmd.redirs) {
        if (r.op === 'dup') { if (r.fd === 2 && r.cible === 1) erreurDansSortie = true; continue; }
        const cibles = developper(r.cible);
        if (cibles.length > 1) { segments.push({ flux: 'erreur', texte: `${T.erreurs.redirection('ambigu')}\n` }); ok = false; break; } // « > a* » : plusieurs fichiers
        const cible = cibles[0] ?? '';
        const c = chemin(cible);
        if (r.op === '<') {
          if (!existe(c) || type(c) === 'dossier') { segments.push({ flux: 'erreur', texte: `${(type(c) === 'dossier' ? T.erreurs.estDossier('', cible) : T.erreurs.introuvable('', cible)).replace(/^ ?: ?/, '')}\n` }); ok = false; break; }
          const lu = decoder(lireOctets(c));
          if (lu.binaire) { segments.push({ flux: 'erreur', texte: `${T.erreurs.binaire('', cible).replace(/^ ?: ?/, '')}\n` }); ok = false; break; }
          ctx.stdin = lu.texte;
        } else if (r.fd === 2) erreurVersFichier = { chemin: c, ajout: r.op === '>>', arg: cible };
        else versFichier = { chemin: c, ajout: r.op === '>>', arg: cible };
      }
      if (!ok) { code = 1; stdin = ''; continue; }
      if (nom === undefined) { stdin = ''; continue; }
      const f = Object.hasOwn(commandes, nom) ? commandes[nom] : null;
      if (f === null) { segments.push({ flux: 'erreur', texte: `${T.erreurs.inconnue(nom)}\n` }); code = 127; stdin = ''; continue; }
      try { await f(ctx); } catch (e) { ctx.err(T.erreurs.autre(nom, String(e?.message ?? e))); ctx.code = 1; }
      code = ctx.code;
      if (ctx.effacer) etat.effacer = true;
      if (ctx.quitter) etat.quitter = true;
      // Sorties
      let sortie = ctx.flux.sortie;
      let erreur = ctx.flux.erreur;
      if (erreurDansSortie) { sortie += erreur; erreur = ''; }
      const ecrireFichier = async (dest, texte) => {
        try {
          const existant = dest.ajout && type(dest.chemin) === 'fichier' ? new TextDecoder().decode(lireOctets(dest.chemin)) : '';
          if (type(dest.chemin) === 'dossier') throw new ErreurDisque('dossier', dest.chemin, { chemin: dest.chemin });
          await disque.ecrire(dest.chemin, existant + texte);
        } catch (e) {
          segments.push({ flux: 'erreur', texte: `${T.erreurs.redirection(e instanceof ErreurDisque ? texteErreurDisque(e) : String(e?.message ?? e))}\n` });
          code = 1;
        }
      };
      if (erreurVersFichier) { await ecrireFichier(erreurVersFichier, erreur); erreur = ''; }
      if (versFichier) { await ecrireFichier(versFichier, sortie); sortie = ''; }
      if (erreur) segments.push({ flux: 'erreur', texte: erreur });
      if (dernier || versFichier) { if (sortie) segments.push({ flux: 'sortie', texte: sortie }); stdin = null; } else stdin = sortie;
      if (!dernier && versFichier) stdin = '';
    }
    return code;
  }

  return {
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
    /** Exécute une ligne. Retourne { segments: [{ flux, texte }], sortie, erreur, code, effacer, quitter }. */
    async executer(ligne) {
      const segments = [];
      const etat = { effacer: false, quitter: false };
      const texte = ligne.trim();
      let code = 0;
      if (texte !== '') {
        if (historique.at(-1) !== texte) historique.push(texte);
        const a = analyserLigne(ligne);
        if (a.erreur) {
          const m = a.erreur.type === 'guillemet' ? T.erreurs.guillemet : T.erreurs.syntaxe(T.erreurs.pres(a.erreur.pres ?? '?'));
          segments.push({ flux: 'erreur', texte: `${m}\n` });
          code = 2;
        } else {
          for (const item of a.listes) {
            if (item.lien === '&&' && code !== 0) continue;
            if (item.lien === '||' && code === 0) continue;
            code = await executerPipeline(item.pipeline, null, segments, etat);
            env.set('?', String(code));
          }
        }
        env.set('?', String(code));
      }
      // Plafond de la sortie
      let total = 0; const garde = [];
      for (const s of segments) {
        if (sortieTotale + total >= LIMITE_SORTIE) break;
        const restant = LIMITE_SORTIE - sortieTotale - total;
        const t = s.texte.length > restant ? s.texte.slice(0, restant) : s.texte;
        garde.push({ flux: s.flux, texte: t }); total += t.length;
        if (t.length < s.texte.length) { garde.push({ flux: 'erreur', texte: `${T.erreurs.trop}\n` }); break; }
      }
      return {
        segments: garde,
        sortie: garde.filter((s) => s.flux === 'sortie').map((s) => s.texte).join(''),
        erreur: garde.filter((s) => s.flux === 'erreur').map((s) => s.texte).join(''),
        code, effacer: etat.effacer, quitter: etat.quitter,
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
      if (estCommande) candidats = Object.keys(commandes).filter((c) => c.startsWith(mot));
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
