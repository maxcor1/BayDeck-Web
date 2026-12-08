// Suite des commandes du shell simulé : listage (ls, tree), édition de flux (sed, tr), comparaison (diff) et petits utilitaires
// (tac, rev, nl, paste, comm, tee, seq, fold, column, base64, sommes de contrôle, uname, which, file, realpath, printenv, xxd).
// Mêmes conventions que shell-commandes-texte.js (`ctx.tty` : couleurs seulement quand la sortie va à l'écran).

import { analyserSed, executerSed, diffNormal, diffUnifie, operationsDiff, tr as trTexte, formaterDate, echappements } from './shell-texte.js';
import { decoder, decoderBrut } from './texte.js';
import { nomDe, parent, joindre, ErreurDisque } from './disque.js';
import { creerAides } from './shell-aides.js';
import { droitsTexte } from './shell-chmod.js';
import { citerNom } from './shell-commandes-liens.js';

const MAX_PROFONDEUR = 40;
const LIMITE_SEQ = 1_000_000;

/** MD5 (RFC 1321) d'un tableau d'octets : la bibliothèque du navigateur ne l'offre pas. */
export function md5(octets) {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const n = octets.length;
  const total = Math.ceil((n + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(octets); buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (n << 3) >>> 0, true);
  dv.setUint32(total - 4, Math.floor(n / 0x20000000), true);
  let a0 = 0x67452301; let b0 = 0xefcdab89; let c0 = 0x98badcfe; let d0 = 0x10325476;
  for (let off = 0; off < total; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => dv.getUint32(off + i * 4, true));
    let A = a0; let B = b0; let C = c0; let D = d0;
    for (let i = 0; i < 64; i++) {
      let F; let g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const hex = (x) => [0, 8, 16, 24].map((s) => ((x >>> s) & 255).toString(16).padStart(2, '0')).join('');
  return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}

const humainTaille = (n) => {
  if (n < 1024) return String(n);
  const u = ['K', 'M', 'G', 'T']; let v = n / 1024; let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (v < 10 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))) + u[i];
};

export function creerCommandesFichiers(o) {
  const { T, options, entrees, lireTexteFichier, chemin, existe, type, lireOctets, disque, maintenant, env, erreurDisque, sousFichiers, jokerVersRegex, nombreOk, commandes } = o;
  const { C, lignesDe, longues, couleurActive, colorierNom, comparerNoms, erreurTexte } = creerAides(o);
  const langue = T.codeLangue ?? 'fr';
  const encodeur = new TextEncoder();
  const octetsDe = (e) => (e.octets ?? encodeur.encode(e.texte));

  /** Les entrées en OCTETS (fichiers ou entrée standard) : { nom, octets }. */
  function entreesOctets(cmd, fichiers, ctx) {
    if (fichiers.length === 0) return ctx.stdin === null ? [] : [{ nom: '-', octets: encodeur.encode(ctx.stdin) }];
    const sortie = [];
    for (const f of fichiers) {
      if (f === '-') { sortie.push({ nom: '-', octets: encodeur.encode(ctx.stdin ?? '') }); continue; }
      const c = chemin(f);
      if (!existe(c)) { ctx.err(T.erreurs.introuvable(cmd, f)); ctx.code = 1; continue; }
      if (type(c) === 'dossier') { ctx.err(T.erreurs.estDossier(cmd, f)); ctx.code = 1; continue; }
      sortie.push({ nom: f, octets: lireOctets(c) });
    }
    return sortie;
  }

  // ===================================================================================================== ls
  function infoDe(c) { try { return disque.info(c); } catch { return { type: 'dossier', taille: 0, modifie: 0 }; } }
  const infoLienDe = (c) => { try { return c === '/' ? null : disque.infoLien(c); } catch { return null; } };

  function ls(ctx) {
    const L = longues('ls', ctx.args, { all: 'a', 'almost-all': 'A', recursive: 'R', reverse: 'r', 'human-readable': 'h', directory: 'd', classify: 'F', dereference: 'L', color: '=color', 'group-directories-first': '=dirsd' }, ctx);
    if (!L) return;
    const op = options('ls', L.args, ['a', 'A', 'l', '1', 'R', 'r', 't', 'S', 'h', 'd', 'F', 'p', 'U', 'L', 'i'], [], ctx);
    if (!op) return;
    const couleur = couleurActive(L.speciales, ctx);
    const long = op.opts.has('l');
    const parLigne = long || op.opts.has('1') || ctx.tty !== true;
    const toutVoir = op.opts.has('a') || op.opts.has('A');
    const maint = maintenant();
    const formatDate = (ms) => {
      const d = new Date(ms || 0);
      const recent = maint - d >= -3600_000 && maint - d < 182.5 * 86400_000;
      if (langue === 'fr') return formaterDate(d, recent ? '%e %b %H:%M' : '%e %b  %Y', { langue });
      return formaterDate(d, recent ? '%b %e %H:%M' : '%b %e  %Y', { langue });
    };
    const deref = op.opts.has('L');
    /** Une entrée de dossier (`lister` ou `infoLien`) → ce que `ls` affiche ; -L : un lien est remplacé par sa cible si elle existe. */
    const entreeDe = (e) => {
      if (e.lien && deref && existe(e.chemin)) { const i = disque.info(e.chemin); return { nom: e.nom, type: i.type, taille: i.type === 'dossier' ? 4096 : i.taille, modifie: i.modifie, chemin: e.chemin, mode: i.mode, liens: i.liens, lien: false, cible: null }; }
      return { nom: e.nom, type: e.type, taille: e.type === 'dossier' ? 4096 : e.taille, modifie: e.modifie, chemin: e.chemin, mode: e.mode, liens: e.liens ?? 1, lien: e.lien === true, cible: e.cible ?? null };
    };
    /** Ce que `ls -F` colle derrière un nom : / dossier, @ lien (court), * exécutable. */
    const marque = (e, cibleDeLien = false) => {
      if (!op.opts.has('F') && !op.opts.has('p')) return '';
      if (e.lien && !cibleDeLien) return op.opts.has('F') ? '@' : '';
      if (e.type === 'dossier') return '/';
      return op.opts.has('F') && (e.mode & 0o111) !== 0 && !e.lien ? '*' : '';
    };
    const genreCouleur = (e) => (e.lien ? (existe(e.chemin) ? 'lien' : 'orphelin') : e.type !== 'dossier' && (e.mode & 0o111) !== 0 ? 'exec' : null);
    const trier = (liste) => {
      const l = [...liste];
      if (op.opts.has('U')) return l;
      if (op.opts.has('S')) l.sort((a, b) => b.taille - a.taille || comparerNoms(a.nom, b.nom));
      else if (op.opts.has('t')) l.sort((a, b) => (b.modifie || 0) - (a.modifie || 0) || comparerNoms(a.nom, b.nom));
      else l.sort((a, b) => comparerNoms(a.nom, b.nom));
      if (L.speciales.dirsd) l.sort((a, b) => (a.type === b.type ? 0 : a.type === 'dossier' ? -1 : 1));
      return op.opts.has('r') ? l.reverse() : l;
    };
    /** Le nom d'un lien en format long : « l -> cible », la cible avec son indicateur (-F) comme GNU. */
    const nomAffiche = (e, long = false) => {
      const nom = colorierNom(couleur, e.nom, e.type === 'dossier', genreCouleur(e));
      if (!e.lien) return nom + marque(e);
      if (!long) return nom + marque(e);
      const base = e.chemin === undefined ? '/' : parent(e.chemin);
      const racine = e.cible.startsWith('/') ? e.cible : `${base === '/' ? '' : base}/${e.cible}`;
      let indic = ''; let ti = null;
      try { const r = disque.cheminReel(racine); if (existe(r)) ti = { ...disque.info(r), lien: false }; } catch { /* lien cassé ou en boucle */ }
      if (ti !== null) indic = marque({ type: ti.type, mode: ti.mode, lien: false }, true);
      return `${nom} -> ${colorierNom(couleur, e.cible, ti?.type === 'dossier', ti === null ? 'orphelin' : null)}${indic}`;
    };
    const afficher = (liste, avecTotal) => {
      if (liste.length === 0) return;
      // -i : le numéro d'inode devant chaque nom, aligné à droite sur le plus large
      const inodes = op.opts.has('i') ? liste.map((e) => { try { return String(disque.inode(e.chemin ?? '/')); } catch { return '0'; } }) : null;
      const wi = inodes === null ? 0 : Math.max(...inodes.map((x) => x.length));
      const devant = (k) => (inodes === null ? '' : `${inodes[k].padStart(wi)} `);
      if (!long) { ctx.out(parLigne ? liste.map((e, k) => `${devant(k)}${nomAffiche(e)}\n`).join('') : `${liste.map((e, k) => `${devant(k)}${nomAffiche(e)}`).join('  ')}\n`); return; }
      const lignes = liste.map((e) => {
        const dossier = e.type === 'dossier';
        const sousDossiers = (c) => { try { return disque.lister(c).filter((x) => x.type === 'dossier').length; } catch { return 0; } }; // un dossier illisible : on ne compte pas ce qu'il contient
        const liens = dossier ? 2 + (e.chemin && type(e.chemin) === 'dossier' ? sousDossiers(e.chemin) : 0) : (e.liens ?? 1);
        return { e, perm: `${e.lien ? 'l' : dossier ? 'd' : '-'}${droitsTexte(e.mode ?? (dossier ? 0o755 : 0o644))}`, liens: String(liens), taille: op.opts.has('h') ? humainTaille(e.taille) : String(e.taille), date: formatDate(e.modifie) };
      });
      const w = (k) => Math.max(...lignes.map((l) => l[k].length));
      const [wl, wt, wd] = [w('liens'), w('taille'), w('date')];
      const user = env.get('USER') ?? 'dev';
      if (avecTotal) {
        const blocs = liste.reduce((s, e) => s + Math.max(4, Math.ceil(e.taille / 4096) * 4), 0);
        ctx.out(`total ${op.opts.has('h') ? humainTaille(blocs * 1024) : blocs}\n`);
      }
      for (const [k, l] of lignes.entries()) ctx.out(`${devant(k)}${l.perm} ${l.liens.padStart(wl)} ${user} ${user} ${l.taille.padStart(wt)} ${l.date.padStart(wd)} ${nomAffiche(l.e, true)}\n`);
    };
    const parcourir = (arg, c, profondeur, titre) => {
      if (titre) ctx.out(`${arg}:\n`);
      try { disque.lister(c); } catch (e) {
        if (e instanceof ErreurDisque && e.code === 'refuse') { ctx.err(T.erreurs.autre('ls', `cannot open directory ${citerNom(arg)}: Permission denied`)); ctx.code = 2; return; }
        throw e;
      }
      let liste = disque.lister(c).filter((e) => toutVoir || !e.nom.startsWith('.')).map(entreeDe);
      if (op.opts.has('a')) liste = [{ nom: '.', type: 'dossier', taille: 4096, modifie: infoDe(c).modifie, chemin: c }, { nom: '..', type: 'dossier', taille: 4096, modifie: infoDe(parent(c)).modifie, chemin: parent(c) }, ...liste];
      liste = trier(liste);
      afficher(liste, true);
      if (op.opts.has('R') && profondeur < MAX_PROFONDEUR) {
        for (const e of liste.filter((x) => x.type === 'dossier' && x.nom !== '.' && x.nom !== '..')) { ctx.out('\n'); parcourir(arg === '.' ? `./${e.nom}` : `${arg.replace(/\/$/, '')}/${e.nom}`, e.chemin, profondeur + 1, true); }
      }
    };
    const cibles = op.reste.length > 0 ? op.reste : ['.'];
    const fichiers = []; const dossiers = [];
    const suivreArgs = deref || !(long || op.opts.has('F') || op.opts.has('d')); // un lien nommé sur la ligne de commande est suivi, sauf avec -l, -F ou -d
    for (const arg of cibles) {
      const c = chemin(arg);
      const li = infoLienDe(c);
      if (li === null && !existe(c)) { ctx.err(T.erreurs.introuvable('ls', arg)); ctx.code = 2; continue; }
      const barre = arg.length > 1 && arg.endsWith('/'); // « lien/ » : le dossier visé, pas le lien
      if (li?.lien && !((suivreArgs || barre) && existe(c))) { fichiers.push({ ...entreeDe({ ...li, nom: arg }), nom: arg, chemin: c }); continue; }
      if (type(c) === 'dossier' && !op.opts.has('d')) dossiers.push({ arg, c });
      else { const i = infoDe(c); fichiers.push({ nom: arg, type: i.type, taille: i.type === 'dossier' ? 4096 : i.taille, modifie: i.modifie, chemin: c, mode: i.mode, liens: i.liens ?? 1, lien: false, cible: null }); }
    }
    afficher(trier(fichiers), false);
    const titres = cibles.length > 1 || op.opts.has('R');
    if (!op.opts.has('U')) dossiers.sort((a, b) => (op.opts.has('r') ? -1 : 1) * (a.arg < b.arg ? -1 : a.arg > b.arg ? 1 : 0));
    dossiers.forEach((d, k) => { if (k > 0 || fichiers.length > 0) ctx.out('\n'); parcourir(d.arg, d.c, 0, titres); });
  }

  // ===================================================================================================== tree
  function tree(ctx) {
    const op = options('tree', ctx.args, ['a', 'd', 'C', 'F'], ['L', 'I'], ctx);
    if (!op) return;
    let profMax = Infinity;
    if (op.valeurs.L !== undefined) { const v = nombreOk(op.valeurs.L); if (v === null || v < 1) { ctx.err(T.erreurs.nombre('tree', op.valeurs.L)); ctx.code = 1; return; } profMax = v; }
    const exclus = (op.valeurs.I ?? '').split('|').filter(Boolean).map((g) => jokerVersRegex(g));
    const couleur = op.opts.has('C') || ctx.couleur === true;
    const arg = op.reste[0] ?? '.';
    const c = chemin(arg);
    if (!existe(c)) { ctx.err(T.erreurs.introuvable('tree', arg)); ctx.code = 1; return; }
    ctx.out(`${colorierNom(couleur, arg, type(c) === 'dossier')}\n`);
    let dossiers = 0; let fichiers = 0;
    const dessiner = (dossier, prefixe, profondeur) => {
      if (profondeur >= profMax || profondeur > MAX_PROFONDEUR) return;
      const liste = disque.lister(dossier)
        .filter((e) => (op.opts.has('a') || !e.nom.startsWith('.')) && !exclus.some((re) => re.test(e.nom)) && (!op.opts.has('d') || e.type === 'dossier'))
        .sort((a, b) => comparerNoms(a.nom, b.nom));
      liste.forEach((e, k) => {
        const dernier = k === liste.length - 1;
        ctx.out(`${prefixe}${dernier ? '└── ' : '├── '}${colorierNom(couleur, e.nom, e.type === 'dossier')}${op.opts.has('F') && e.type === 'dossier' ? '/' : ''}\n`);
        if (e.type === 'dossier') { dossiers++; dessiner(e.chemin, `${prefixe}${dernier ? '    ' : '│   '}`, profondeur + 1); } else fichiers++;
      });
    };
    if (type(c) === 'dossier') dessiner(c, '', 0);
    ctx.out(`\n${T.ls.resume(dossiers, fichiers)}\n`);
  }

  // ===================================================================================================== sed
  async function sed(ctx) {
    const args = ctx.args;
    let silencieux = false; let etendu = false; let enPlace = null; const scripts = []; const fichiersScript = []; const reste = [];
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { reste.push(...args.slice(k + 1)); break; }
      if (a.startsWith('--')) {
        const [n, ...v] = a.slice(2).split('='); const val = v.length > 0 ? v.join('=') : undefined;
        if (n === 'quiet' || n === 'silent') silencieux = true;
        else if (n === 'regexp-extended') etendu = true;
        else if (n === 'expression') scripts.push(val ?? args[++k] ?? '');
        else if (n === 'file') fichiersScript.push(val ?? args[++k] ?? '');
        else if (n === 'in-place') enPlace = val ?? '';
        else if (n === 'separate' || n === 'posix') { /* sans effet ici */ }
        else { ctx.err(T.erreurs.option('sed', a)); ctx.code = 1; return; }
        continue;
      }
      if (a.length > 1 && a[0] === '-') {
        for (let m = 1; m < a.length; m++) {
          const ch = a[m];
          if (ch === 'n') silencieux = true;
          else if (ch === 'E' || ch === 'r') etendu = true;
          else if (ch === 's') { /* fichiers séparés : sans effet ici */ }
          else if (ch === 'i') { enPlace = a.slice(m + 1); break; }
          else if (ch === 'e' || ch === 'f') {
            const v = a.slice(m + 1) || args[++k];
            if (v === undefined) { ctx.err(T.erreurs.manque('sed', `valeur de -${ch}`)); ctx.code = 1; return; }
            (ch === 'e' ? scripts : fichiersScript).push(v); break;
          } else { ctx.err(T.erreurs.option('sed', `-${ch}`)); ctx.code = 1; return; }
        }
        continue;
      }
      reste.push(a);
    }
    if (scripts.length === 0 && fichiersScript.length === 0) {
      if (reste.length === 0) { ctx.err(T.erreurs.manque('sed', 'script')); ctx.code = 1; return; }
      scripts.push(reste.shift());
    }
    for (const f of fichiersScript) { const t = lireTexteFichier('sed', f, ctx); if (t === null) { ctx.code = 1; return; } scripts.push(t); }
    let instructions;
    try { instructions = analyserSed(scripts.join('\n'), { etendu }); } catch (e) { erreurTexte('sed', ctx, e); return; }
    const lancer = (texte) => {
      const l = lignesDe(texte);
      return executerSed(instructions, l, { silencieux, sansNlFinal: texte !== '' && !texte.endsWith('\n') });
    };
    try {
      if (enPlace !== null) {
        if (reste.length === 0) { ctx.err(T.erreurs.manque('sed', 'fichier')); ctx.code = 1; return; }
        for (const f of reste) {
          const t = lireTexteFichier('sed', f, ctx);
          if (t === null) { ctx.code = 1; continue; }
          const r = lancer(t);
          if (enPlace !== '') await disque.ecrire(chemin(enPlace.includes('*') ? joindre(parent(chemin(f)), enPlace.replace('*', nomDe(f))) : `${chemin(f)}${enPlace}`), t);
          try { await disque.ecrire(chemin(f), r.sortie); } catch (e) { erreurDisque('sed', ctx, e, f); }
          if (r.code) ctx.code = r.code;
        }
        return;
      }
      const ents = entrees('sed', reste, ctx);
      const texte = ents.map((e, k) => (k < ents.length - 1 && !e.texte.endsWith('\n') && e.texte !== '' ? `${e.texte}\n` : e.texte)).join('');
      const r = lancer(texte);
      ctx.out(r.sortie);
      if (r.code) ctx.code = r.code;
    } catch (e) { erreurTexte('sed', ctx, e); }
  }

  function tr(ctx) {
    const op = options('tr', ctx.args, ['d', 's', 'c', 'C'], [], ctx);
    if (!op) return;
    const [s1, s2 = null] = op.reste;
    if (s1 === undefined) { ctx.err(T.erreurs.manque('tr', 'ensemble de caractères')); ctx.code = 1; return; }
    if (s2 === null && !op.opts.has('d') && !op.opts.has('s')) { ctx.err(T.erreurs.manque('tr', 'second ensemble de caractères')); ctx.code = 1; return; }
    if (ctx.stdin === null) return;
    try { ctx.out(trTexte(ctx.stdin, s1, op.opts.has('d') ? null : s2, { supprimer: op.opts.has('d'), compresser: op.opts.has('s'), complementer: op.opts.has('c') || op.opts.has('C') })); } catch (e) { erreurTexte('tr', ctx, e); }
  }

  // ===================================================================================================== diff
  function diff(ctx) {
    const L = longues('diff', ctx.args, { unified: '=unifie', 'ignore-case': 'i', 'ignore-space-change': 'b', 'ignore-all-space': 'w', brief: 'q', recursive: 'r', 'report-identical-files': 's', color: '=color', 'new-file': 'N' }, ctx);
    if (!L) return;
    const op = options('diff', L.args, ['u', 'i', 'b', 'w', 'q', 'r', 's', 'N'], ['U'], ctx);
    if (!op) return;
    if (op.reste.length !== 2) { ctx.err(T.erreurs.manque('diff', op.reste.length === 0 ? 'fichier' : 'second fichier')); ctx.code = 2; return; }
    let contexte = 3;
    const brut = op.valeurs.U ?? (typeof L.speciales.unifie === 'string' ? L.speciales.unifie : undefined);
    if (brut !== undefined) { const v = nombreOk(brut); if (v === null) { ctx.err(T.erreurs.nombre('diff', brut)); ctx.code = 2; return; } contexte = v; }
    const unifie = op.opts.has('u') || brut !== undefined || L.speciales.unifie === true;
    const couleur = L.speciales.color !== undefined && couleurActive(L.speciales, ctx);
    const opts = { insensible: op.opts.has('i'), ignorerBlancs: op.opts.has('w') ? 'tout' : op.opts.has('b') };
    const reconstitue = ctx.args.filter((a) => a.startsWith('-')).join(' ');
    let different = false;
    const horodatage = (c) => `${formaterDate(new Date(infoDe(c).modifie || 0), '%F %T.%N %z')}`;
    const colorier = (texte) => (!couleur ? texte : texte.split('\n').map((l) => (l.startsWith('---') || l.startsWith('+++') ? C(true, '1', l) : l.startsWith('@@') ? C(true, '36', l) : l.startsWith('-') ? C(true, '31', l) : l.startsWith('+') ? C(true, '32', l) : l.startsWith('<') ? C(true, '31', l) : l.startsWith('>') ? C(true, '32', l) : l)).join('\n'));

    const comparerFichiers = (nomA, cA, nomB, cB, entete) => {
      const absentA = !existe(cA); const absentB = !existe(cB);
      if (absentA || absentB) {
        if (!op.opts.has('N')) { ctx.err(T.erreurs.introuvable('diff', absentA ? nomA : nomB)); ctx.code = 2; return; }
      }
      const octA = absentA ? new Uint8Array() : lireOctets(cA); const octB = absentB ? new Uint8Array() : lireOctets(cB);
      const luA = decoderBrut(octA, 50 * 1024 * 1024); const luB = decoderBrut(octB, 50 * 1024 * 1024);
      if (luA.binaire || luB.binaire) {
        const egaux = octA.length === octB.length && octA.every((x, k) => x === octB[k]);
        if (!egaux) { different = true; ctx.out(`${T.diff.binaires(nomA, nomB)}\n`); }
        return;
      }
      const a = lignesDe(luA.texte); const b = lignesDe(luB.texte);
      try {
        if (!operationsDiff(a, b, opts).some((x) => x.t !== '=')) { if (op.opts.has('s')) ctx.out(`${T.diff.identiques(nomA, nomB)}\n`); return; }
        different = true;
        if (op.opts.has('q')) { ctx.out(`${T.diff.differents(nomA, nomB)}\n`); return; }
        if (entete) ctx.out(`${entete}\n`);
        ctx.out(colorier(unifie
          ? diffUnifie(a, b, `${nomA}\t${horodatage(cA)}`, `${nomB}\t${horodatage(cB)}`, { contexte, ...opts })
          : diffNormal(a, b, opts)));
      } catch (e) { erreurTexte('diff', ctx, e); }
    };
    const comparerDossiers = (nomA, cA, nomB, cB) => {
      const la = new Map(disque.lister(cA).map((e) => [e.nom, e])); const lb = new Map(disque.lister(cB).map((e) => [e.nom, e]));
      for (const nom of [...new Set([...la.keys(), ...lb.keys()])].sort(comparerNoms)) {
        const ea = la.get(nom); const eb = lb.get(nom);
        const pa = `${nomA.replace(/\/$/, '')}/${nom}`; const pb = `${nomB.replace(/\/$/, '')}/${nom}`;
        if (!ea || !eb) {
          if (op.opts.has('N')) { comparerFichiers(pa, ea?.chemin ?? `${cA}/${nom}`, pb, eb?.chemin ?? `${cB}/${nom}`, ['diff', reconstitue, pa, pb].filter(Boolean).join(' ')); continue; }
          different = true; ctx.out(`${T.diff.seulement(ea ? nomA : nomB, nom)}\n`); continue;
        }
        if (ea.type === 'dossier' && eb.type === 'dossier') { if (op.opts.has('r')) comparerDossiers(pa, ea.chemin, pb, eb.chemin); else ctx.out(`${T.diff.communs(pa, pb)}\n`); continue; }
        if (ea.type !== eb.type) { different = true; ctx.out(`${T.diff.typesDifferents(pa, pb)}\n`); continue; }
        comparerFichiers(pa, ea.chemin, pb, eb.chemin, ['diff', reconstitue, pa, pb].filter(Boolean).join(' '));
      }
    };
    let [nomA, nomB] = op.reste;
    let cA = chemin(nomA); let cB = chemin(nomB);
    if (!op.opts.has('N')) for (const [n, c] of [[nomA, cA], [nomB, cB]]) if (!existe(c)) { ctx.err(T.erreurs.introuvable('diff', n)); ctx.code = 2; return; }
    if (type(cA) === 'dossier' && type(cB) === 'dossier') comparerDossiers(nomA, cA, nomB, cB);
    else {
      if (type(cA) === 'dossier') { nomA = `${nomA.replace(/\/$/, '')}/${nomDe(cB)}`; cA = joindre(cA, nomDe(cB)); }
      else if (type(cB) === 'dossier') { nomB = `${nomB.replace(/\/$/, '')}/${nomDe(cA)}`; cB = joindre(cB, nomDe(cA)); }
      comparerFichiers(nomA, cA, nomB, cB, null);
    }
    if (ctx.code === 0 && different) ctx.code = 1;
  }

  // ===================================================================================================== petits utilitaires
  function tac(ctx) { for (const e of entrees('tac', ctx.args, ctx)) { const l = lignesDe(e.texte).reverse(); if (l.length > 0) ctx.out(`${l.join('\n')}\n`); } }
  function rev(ctx) { for (const e of entrees('rev', ctx.args, ctx)) for (const l of lignesDe(e.texte)) ctx.out(`${[...l].reverse().join('')}\n`); }

  function nl(ctx) {
    const op = options('nl', ctx.args, [], ['b', 'n', 'w', 's', 'v', 'i'], ctx);
    if (!op) return;
    const corps = op.valeurs.b ?? 't'; const format = op.valeurs.n ?? 'rn';
    const larg = op.valeurs.w === undefined ? 6 : nombreOk(op.valeurs.w); const pas = op.valeurs.i === undefined ? 1 : nombreOk(op.valeurs.i);
    const debut = op.valeurs.v === undefined ? 1 : Number.parseInt(op.valeurs.v, 10);
    if (!['a', 't', 'n'].includes(corps) || !['ln', 'rn', 'rz'].includes(format) || larg === null || pas === null || Number.isNaN(debut)) { ctx.err(T.erreurs.option('nl', ctx.args.join(' '))); ctx.code = 1; return; }
    const sep = op.valeurs.s === undefined ? '\t' : op.valeurs.s;
    let n = debut;
    for (const e of entrees('nl', op.reste, ctx)) {
      for (const l of lignesDe(e.texte)) {
        if (corps === 'n' || (corps === 't' && l === '')) { ctx.out(`${' '.repeat(larg + sep.length)}${l}\n`); continue; }
        const num = String(n); n += pas;
        ctx.out(`${format === 'ln' ? num.padEnd(larg) : format === 'rz' ? num.padStart(larg, '0') : num.padStart(larg)}${sep}${l}\n`);
      }
    }
  }

  function paste(ctx) {
    const op = options('paste', ctx.args, ['s'], ['d'], ctx);
    if (!op) return;
    const delims = [...echappements(op.valeurs.d ?? '\t', { arret: false }).texte];
    const ents = entrees('paste', op.reste.length > 0 ? op.reste : ['-'], ctx).map((e) => lignesDe(e.texte));
    const joindreCol = (parts) => parts.map((p, j) => (j < parts.length - 1 ? p + (delims[j % delims.length] ?? '') : p)).join('');
    if (op.opts.has('s')) { for (const l of ents) ctx.out(`${joindreCol(l)}\n`); return; }
    const n = Math.max(0, ...ents.map((l) => l.length));
    for (let i = 0; i < n; i++) ctx.out(`${joindreCol(ents.map((l) => l[i] ?? ''))}\n`);
  }

  function comm(ctx) {
    const op = options('comm', ctx.args, ['1', '2', '3'], [], ctx);
    if (!op) return;
    if (op.reste.length !== 2) { ctx.err(T.erreurs.manque('comm', op.reste.length === 0 ? 'fichier' : 'second fichier')); ctx.code = 1; return; }
    const ents = entrees('comm', op.reste, ctx);
    if (ents.length !== 2) return;
    const [a, b] = ents.map((e) => lignesDe(e.texte));
    const s1 = op.opts.has('1'); const s2 = op.opts.has('2'); const s3 = op.opts.has('3');
    const p2 = s1 ? '' : '\t'; const p3 = `${s1 ? '' : '\t'}${s2 ? '' : '\t'}`;
    let i = 0; let j = 0;
    while (i < a.length || j < b.length) {
      if (j >= b.length || (i < a.length && a[i] < b[j])) { if (!s1) ctx.out(`${a[i]}\n`); i++; }
      else if (i >= a.length || b[j] < a[i]) { if (!s2) ctx.out(`${p2}${b[j]}\n`); j++; }
      else { if (!s3) ctx.out(`${p3}${a[i]}\n`); i++; j++; }
    }
  }

  async function tee(ctx) {
    const op = options('tee', ctx.args, ['a'], [], ctx);
    if (!op) return;
    const texte = ctx.stdin ?? '';
    for (const f of op.reste) {
      const c = chemin(f);
      try {
        if (type(c) === 'dossier') throw new ErreurDisque('dossier', c, { chemin: c });
        const avant = op.opts.has('a') && type(c) === 'fichier' ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(lireOctets(c)) : '';
        await disque.ecrire(c, avant + texte);
      } catch (e) { erreurDisque('tee', ctx, e, f); }
    }
    ctx.out(texte);
  }

  function seq(ctx) {
    const nombres = []; let sep = '\n'; let egaliser = false;
    const args = [...ctx.args];
    while (args.length > 0) {
      const a = args.shift();
      if (a === '-w' || a === '--equal-width') egaliser = true;
      else if (a === '-s' || a === '--separator') { sep = echappements(args.shift() ?? '\n', { arret: false }).texte; }
      else if (a.startsWith('-s') && a.length > 2) sep = echappements(a.slice(2), { arret: false }).texte;
      else if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(a)) nombres.push(a);
      else { ctx.err(T.erreurs.option('seq', a)); ctx.code = 1; return; }
    }
    if (nombres.length === 0 || nombres.length > 3) { ctx.err(T.erreurs.manque('seq', 'nombre')); ctx.code = 1; return; }
    const [debut, pas, fin] = nombres.length === 1 ? ['1', '1', nombres[0]] : nombres.length === 2 ? [nombres[0], '1', nombres[1]] : nombres;
    const d = Number(debut); const p = Number(pas); const f = Number(fin);
    if (p === 0) { ctx.err(T.erreurs.nombre('seq', pas)); ctx.code = 1; return; }
    const dec = Math.max(...[debut, pas].map((x) => (x.split('.')[1] ?? '').length));
    const n = Math.floor((f - d) / p + 1e-9) + 1;
    if (n <= 0) return;
    if (n > LIMITE_SEQ) { ctx.err(T.erreurs.autre('seq', T.erreurs.trop)); ctx.code = 1; return; }
    let valeurs = Array.from({ length: n }, (_, i) => (d + i * p).toFixed(dec));
    if (egaliser) { const w = Math.max(...valeurs.map((v) => v.length)); valeurs = valeurs.map((v) => (v.startsWith('-') ? `-${v.slice(1).padStart(w - 1, '0')}` : v.padStart(w, '0'))); }
    ctx.out(`${valeurs.join(sep)}\n`);
  }

  function fold(ctx) {
    const op = options('fold', ctx.args, ['s'], ['w'], ctx);
    if (!op) return;
    const w = op.valeurs.w === undefined ? 80 : nombreOk(op.valeurs.w);
    if (w === null || w < 1) { ctx.err(T.erreurs.nombre('fold', op.valeurs.w)); ctx.code = 1; return; }
    for (const e of entrees('fold', op.reste, ctx)) {
      for (const ligne of lignesDe(e.texte)) {
        let reste = [...ligne];
        if (reste.length === 0) { ctx.out('\n'); continue; }
        while (reste.length > w) {
          let coupe = w;
          if (op.opts.has('s')) { const k = reste.slice(0, w).lastIndexOf(' '); if (k >= 0) coupe = k + 1; }
          ctx.out(`${reste.slice(0, coupe).join('')}\n`); reste = reste.slice(coupe);
        }
        ctx.out(`${reste.join('')}\n`);
      }
    }
  }

  function column(ctx) {
    const op = options('column', ctx.args, ['t'], ['s'], ctx);
    if (!op) return;
    for (const e of entrees('column', op.reste, ctx)) {
      const lignes = lignesDe(e.texte);
      if (!op.opts.has('t')) { ctx.out(lignes.map((l) => `${l}\n`).join('')); continue; }
      const sep = op.valeurs.s;
      const rangs = lignes.filter((l) => l.trim() !== '').map((l) => (sep === undefined ? l.trim().split(/\s+/) : l.split(new RegExp(`[${sep.replace(/[\]\\^-]/g, '\\$&')}]`))));
      const larg = []; rangs.forEach((r) => r.forEach((c, k) => { larg[k] = Math.max(larg[k] ?? 0, [...c].length); }));
      for (const r of rangs) ctx.out(`${r.map((c, k) => (k < r.length - 1 ? c + ' '.repeat(larg[k] - [...c].length) : c)).join('  ')}\n`);
    }
  }

  function base64(ctx) {
    const op = options('base64', ctx.args, ['d'], ['w'], ctx);
    if (!op) return;
    const w = op.valeurs.w === undefined ? 76 : nombreOk(op.valeurs.w);
    if (w === null) { ctx.err(T.erreurs.nombre('base64', op.valeurs.w)); ctx.code = 1; return; }
    for (const e of entreesOctets('base64', op.reste, ctx)) {
      if (op.opts.has('d')) {
        const t = new TextDecoder().decode(e.octets).replace(/\s+/g, '');
        try { const bin = atob(t); ctx.out(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))); } catch { ctx.err(T.erreurs.invalide('base64')); ctx.code = 1; }
        continue;
      }
      let bin = ''; for (let i = 0; i < e.octets.length; i += 0x8000) bin += String.fromCharCode(...e.octets.subarray(i, i + 0x8000));
      const b = btoa(bin);
      if (b === '') continue;
      ctx.out(w === 0 ? b : `${b.match(new RegExp(`.{1,${w}}`, 'g')).join('\n')}\n`); // -w0 : pas de saut de ligne final, comme GNU
    }
  }

  const sommes = {
    md5sum: async (octets) => md5(octets),
    sha1sum: (octets) => hachage('SHA-1', octets),
    sha256sum: (octets) => hachage('SHA-256', octets),
    sha512sum: (octets) => hachage('SHA-512', octets),
  };
  async function hachage(algo, octets) {
    if (!globalThis.crypto?.subtle) throw new Error('indisponible');
    return [...new Uint8Array(await globalThis.crypto.subtle.digest(algo, octets))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const somme = (nom) => async (ctx) => {
    for (const e of entreesOctets(nom, ctx.args, ctx)) {
      try { ctx.out(`${await sommes[nom](e.octets)}  ${e.nom}\n`); } catch { ctx.err(T.erreurs.indisponible(nom)); ctx.code = 1; return; }
    }
  };

  function uname(ctx) {
    const op = options('uname', ctx.args, ['a', 's', 'n', 'r', 'm', 'o'], [], ctx);
    if (!op) return;
    const infos = { s: 'DevStation', n: env.get('HOSTNAME') ?? 'devstation', r: 'web', m: 'browser', o: 'DevStation' };
    if (op.opts.has('a')) { ctx.out(`${infos.s} ${infos.n} ${infos.r} ${infos.m}\n`); return; }
    const choisis = ['s', 'n', 'r', 'm', 'o'].filter((k) => op.opts.has(k));
    ctx.out(`${(choisis.length > 0 ? choisis : ['s']).map((k) => infos[k]).join(' ')}\n`);
  }

  function which(ctx) {
    if (ctx.args.length === 0) { ctx.code = 1; return; }
    const cmds = commandes();
    for (const a of ctx.args) { if (Object.hasOwn(cmds, a)) ctx.out(`${T.which(a)}\n`); else ctx.code = 1; }
  }

  function file(ctx) {
    const op = options('file', ctx.args, ['b', 'L', 'h'], [], ctx);
    if (!op) return;
    if (op.reste.length === 0) { ctx.err(T.erreurs.manque('file', 'fichier')); ctx.code = 1; return; }
    for (const arg of op.reste) {
      const c = chemin(arg);
      const dire = (d) => ctx.out(`${op.opts.has('b') ? '' : `${arg}: `}${d}\n`);
      const li = op.opts.has('L') ? null : infoLienDe(c); // sans -L, un lien est décrit lui-même
      if (li?.lien) { dire(existe(c) || !li.cible ? `symbolic link to ${li.cible}` : `broken symbolic link to ${li.cible}`); continue; }
      if (!existe(c)) { ctx.err(T.erreurs.introuvable('file', arg)); ctx.code = 1; continue; }
      if (type(c) === 'dossier') { dire('directory'); continue; }
      const b = lireOctets(c);
      if (b.length === 0) { dire('empty'); continue; }
      const debut = (...x) => x.every((v, k) => b[k] === v);
      if (debut(0x89, 0x50, 0x4e, 0x47)) dire('PNG image data');
      else if (debut(0xff, 0xd8, 0xff)) dire('JPEG image data');
      else if (debut(0x47, 0x49, 0x46, 0x38)) dire('GIF image data');
      else if (debut(0x25, 0x50, 0x44, 0x46)) dire('PDF document');
      else if (debut(0x50, 0x4b, 0x03, 0x04)) dire('Zip archive data');
      else if (debut(0x1f, 0x8b)) dire('gzip compressed data');
      else {
        const lu = decoder(b, 50 * 1024 * 1024);
        if (lu.binaire) { dire('data'); continue; }
        const ext = /\.([^.]+)$/.exec(arg)?.[1]?.toLowerCase();
        const ascii = b.every((x) => x < 128);
        let base = ascii ? 'ASCII text' : 'Unicode text, UTF-8 text';
        if (lu.finDeLigne === 'crlf') base += ', with CRLF line terminators';
        const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(lu.texte);
        if (ext === 'json') dire('JSON text data');
        else if (ext === 'svg') dire('SVG Scalable Vector Graphics image');
        else if (ext === 'html' || ext === 'htm') dire(`HTML document, ${base}`);
        else if (ext === 'xml') dire(`XML 1.0 document, ${base}`);
        else if (shebang) dire(`${/\b(ba)?sh$/.test(shebang[1]) || /\b(ba)?sh$/.test(shebang[2] ?? '') ? 'Bourne-Again shell script' : `a ${shebang[1]}${shebang[2] ? ` ${shebang[2]}` : ''} script`}, ${base}`);
        else dire(base);
      }
    }
  }

  function printenv(ctx) {
    if (ctx.args.length === 0) { for (const [k, v] of [...env].filter(([k]) => k !== '?').sort(([a], [b]) => (a < b ? -1 : 1))) ctx.out(`${k}=${v}\n`); return; }
    for (const a of ctx.args) { if (env.has(a) && a !== '?') ctx.out(`${env.get(a)}\n`); else ctx.code = 1; }
  }

  function xxd(ctx) {
    const op = options('xxd', ctx.args, [], ['l', 's'], ctx);
    if (!op) return;
    const limite = op.valeurs.l === undefined ? Infinity : nombreOk(op.valeurs.l); const saut = op.valeurs.s === undefined ? 0 : nombreOk(op.valeurs.s);
    if (limite === null || saut === null) { ctx.err(T.erreurs.nombre('xxd', op.valeurs.l ?? op.valeurs.s)); ctx.code = 1; return; }
    for (const e of entreesOctets('xxd', op.reste, ctx)) {
      const b = e.octets.slice(saut, Number.isFinite(limite) ? saut + limite : undefined);
      for (let i = 0; i < b.length; i += 16) {
        const ligne = b.subarray(i, i + 16);
        let hex = ''; for (let k = 0; k < 16; k += 2) hex += `${k < ligne.length ? ligne[k].toString(16).padStart(2, '0') : '  '}${k + 1 < ligne.length ? ligne[k + 1].toString(16).padStart(2, '0') : '  '} `;
        ctx.out(`${(i + saut).toString(16).padStart(8, '0')}: ${hex} ${[...ligne].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}\n`);
      }
    }
  }

  return {
    ls, tree, sed, tr, diff, tac, rev, nl, paste, comm, tee, seq, fold, column, base64, uname, which, file, printenv, xxd,
    md5sum: somme('md5sum'), sha1sum: somme('sha1sum'), sha256sum: somme('sha256sum'), sha512sum: somme('sha512sum'),
  };
}
