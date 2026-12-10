// Les commandes « de texte » du shell simulé (grep, sed, sort, diff, ls, date…). Elles utilisent les algorithmes de
// shell-texte.js et les outils du shell (`creerShell` les passe dans `outils`). Aucune page web ici : testé avec `node --test`.
// Une commande reçoit `ctx` : { args, stdin, tty, out(), err(), code, flux }. `ctx.tty` est vrai quand la sortie va à
// l'écran (dernière commande d'un tube, sans redirection) : seulement alors on ajoute des couleurs, comme les vrais programmes.

import {
  regexPosix, echappements, formaterPrintf, tr as trTexte, analyserSed, executerSed, diffNormal, diffUnifie, operationsDiff,
  formaterDate, lireDate, calendrier, ErreurTexte,
} from './shell-texte.js';
import { decoderBrut } from './texte.js';
import { risqueDeBlocage } from './regex-sure.js';
import { nomDe } from './disque.js';
import { creerAides } from './shell-aides.js';

const echapperRegex = (t) => t.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');

export function creerCommandesTexte(o) {
  const { T, options, entrees, lireTexteFichier, chemin, existe, type, lireOctets, disque, maintenant, env, erreurDisque, sousFichiers, jokerVersRegex, nombreOk } = o;
  const { C, lignesDe, longues, prendre, couleurActive, colorierNom, comparerNoms, erreurTexte } = creerAides(o);
  const encodeur = new TextEncoder();
  const langue = T.codeLangue ?? 'fr';

  // ===================================================================================================== grep
  const tableGrep = {
    'ignore-case': 'i', 'line-number': 'n', 'invert-match': 'v', count: 'c', recursive: 'r', 'dereference-recursive': 'R', 'files-with-matches': 'l',
    'files-without-match': 'L', 'extended-regexp': 'E', 'fixed-strings': 'F', 'perl-regexp': 'P', 'basic-regexp': 'G', 'only-matching': 'o',
    'word-regexp': 'w', 'line-regexp': 'x', quiet: 'q', silent: 'q', 'no-messages': 's', 'with-filename': 'H', 'no-filename': 'h',
    'max-count': 'm', 'after-context': 'A', 'before-context': 'B', context: 'C', regexp: 'e',
    color: '=color', colour: '=color', include: '=include', exclude: '=exclude', 'exclude-dir': '=excludedir', text: 'a',
  };

  function grep(ctx) {
    const L = longues('grep', ctx.args, tableGrep, ctx);
    if (!L) return;
    const E = prendre(L.args, 'e');
    const op = options('grep', E.args, ['i', 'n', 'v', 'c', 'l', 'L', 'r', 'R', 'E', 'G', 'F', 'P', 'o', 'w', 'x', 'q', 's', 'H', 'h', 'a', 'I', 'U'], ['A', 'B', 'C', 'm'], ctx);
    if (!op) return;
    const motifs = [...E.valeurs];
    let reste = op.reste;
    if (motifs.length === 0) { if (reste.length === 0) { ctx.err(T.erreurs.gnu.divers('grepUsage')); ctx.code = 2; return; } motifs.push(reste[0]); reste = reste.slice(1); }
    const nombres = {};
    for (const k of ['A', 'B', 'C', 'm']) if (op.valeurs[k] !== undefined) { const v = nombreOk(op.valeurs[k]); if (v === null) { ctx.err(T.erreurs.nombre('grep', op.valeurs[k])); ctx.code = 2; return; } nombres[k] = v; }
    const apres = nombres.A ?? nombres.C ?? 0; const avant = nombres.B ?? nombres.C ?? 0;
    const maxM = nombres.m ?? Infinity;
    const insensible = op.opts.has('i');
    // Le motif : une ou plusieurs expressions (une par ligne ou par -e), réunies en une seule
    const morceaux = [];
    try {
      for (const m of motifs.flatMap((x) => x.split('\n'))) {
        if (op.opts.has('F')) morceaux.push(echapperRegex(m));
        else if (op.opts.has('P')) { new RegExp(m); if (risqueDeBlocage(m)) throw new ErreurTexte('regexLourde'); morceaux.push(m); }
        else morceaux.push(regexPosix(m, { etendu: op.opts.has('E'), insensible }).source);
      }
    } catch (e) { ctx.err(e instanceof ErreurTexte && e.code === 'regexLourde' ? T.erreurs.motifLourd('grep', motifs.join(' | ')) : T.erreurs.motif('grep', motifs.join(' | '))); ctx.code = 2; return; }
    let src = morceaux.length === 1 ? morceaux[0] : morceaux.map((m) => `(?:${m})`).join('|');
    if (op.opts.has('x')) src = `^(?:${src})$`; else if (op.opts.has('w')) src = `(?<![\\w])(?:${src})(?![\\w])`;
    let reTest; let reTous;
    try { reTest = new RegExp(src, insensible ? 'i' : ''); reTous = new RegExp(src, `g${insensible ? 'i' : ''}`); } catch { ctx.err(T.erreurs.motif('grep', motifs.join(' | '))); ctx.code = 2; return; }

    const recursif = op.opts.has('r') || op.opts.has('R');
    const inclure = typeof L.speciales.include === 'string' ? jokerVersRegex(L.speciales.include) : null;
    const exclure = typeof L.speciales.exclude === 'string' ? jokerVersRegex(L.speciales.exclude) : null;
    const exclureDossier = typeof L.speciales.excludedir === 'string' ? jokerVersRegex(L.speciales.excludedir) : null;
    const sources = [];
    const silence = op.opts.has('s');
    const erreurFichier = (m) => { if (!silence) ctx.err(m); ctx.code = 2; };
    if (reste.length === 0 && !recursif) { if (ctx.stdin !== null) sources.push({ nom: T.entreeStandard, texte: ctx.stdin }); }
    else {
      for (const arg of reste.length === 0 ? ['.'] : reste) {
        const c = chemin(arg);
        if (!existe(c)) { erreurFichier(T.erreurs.introuvable('grep', arg)); continue; }
        if (type(c) === 'dossier') {
          if (!recursif) { erreurFichier(T.erreurs.estDossier('grep', arg)); continue; }
          for (const f of sousFichiers(c).filter((x) => x.type === 'fichier')) {
            const rel = f.chemin.slice(c.length === 1 ? 1 : c.length + 1);
            const nom = nomDe(f.chemin);
            if (inclure && !inclure.test(nom)) continue;
            if (exclure && exclure.test(nom)) continue;
            if (exclureDossier && rel.split('/').slice(0, -1).some((d) => exclureDossier.test(d))) continue;
            const lu = decoderBrut(f.contenu, 50 * 1024 * 1024);
            if (lu.binaire && !op.opts.has('a')) continue;
            sources.push({ nom: reste.length === 0 || arg === '.' ? rel : `${arg.replace(/\/$/, '')}/${rel}`, texte: lu.binaire ? new TextDecoder().decode(f.contenu) : lu.texte });
          }
        } else {
          const texte = lireTexteFichier('grep', arg, { err: (m) => erreurFichier(m) });
          if (texte === null) continue;
          sources.push({ nom: arg, texte });
        }
      }
    }
    const couleur = couleurActive(L.speciales, ctx);
    const prefixer = op.opts.has('H') || (!op.opts.has('h') && (sources.length > 1 || recursif));
    const inverse = op.opts.has('v');
    const silencieux = op.opts.has('q');
    let trouve = false; let imprime = false;
    const sepNom = (nom, c) => (prefixer ? `${C(couleur, '35', nom)}${C(couleur, '36', c)}` : '');
    const surligner = (l) => {
      if (!couleur || inverse) return l;
      reTous.lastIndex = 0; let res = ''; let dernier = 0; let m;
      while ((m = reTous.exec(l)) !== null) {
        if (m[0] === '') { reTous.lastIndex++; continue; }
        res += l.slice(dernier, m.index) + C(true, '1;31', m[0]); dernier = m.index + m[0].length;
      }
      return res + l.slice(dernier);
    };
    for (const s of sources) {
      const lignes = lignesDe(s.texte);
      const sel = lignes.map((l) => reTest.test(l) !== inverse);
      if (maxM < Infinity) { let n = 0; for (let k = 0; k < sel.length; k++) { if (sel[k] && ++n === maxM) { for (let j = k + 1; j < sel.length; j++) sel[j] = false; break; } } }
      const compte = sel.filter(Boolean).length;
      if (compte > 0) trouve = true;
      if (silencieux) { if (trouve) break; continue; }
      if (op.opts.has('l')) { if (compte > 0) { ctx.out(`${C(couleur, '35', s.nom)}\n`); } continue; }
      if (op.opts.has('L')) { if (compte === 0) ctx.out(`${C(couleur, '35', s.nom)}\n`); continue; }
      if (op.opts.has('c')) { ctx.out(`${sepNom(s.nom, ':')}${compte}\n`); continue; }
      if (op.opts.has('o')) {
        lignes.forEach((l, k) => {
          if (!sel[k] || inverse) return;
          reTous.lastIndex = 0; let m;
          while ((m = reTous.exec(l)) !== null) {
            if (m[0] === '') { reTous.lastIndex++; continue; }
            ctx.out(`${sepNom(s.nom, ':')}${op.opts.has('n') ? `${C(couleur, '32', k + 1)}${C(couleur, '36', ':')}` : ''}${C(couleur, '1;31', m[0])}\n`);
          }
        });
        continue;
      }
      const genre = new Map();
      sel.forEach((v, k) => { if (v) { for (let d = 1; d <= avant; d++) if (k - d >= 0 && !genre.has(k - d)) genre.set(k - d, 'c'); for (let d = 1; d <= apres; d++) if (k + d < sel.length && !sel[k + d] && !genre.has(k + d)) genre.set(k + d, 'c'); } });
      sel.forEach((v, k) => { if (v) genre.set(k, 'm'); });
      let dernierK = -2;
      for (const k of [...genre.keys()].sort((a, b) => a - b)) {
        if ((apres > 0 || avant > 0) && imprime && k !== dernierK + 1) ctx.out(`${C(couleur, '36', '--')}\n`);
        const c = genre.get(k) === 'm' ? ':' : '-';
        ctx.out(`${sepNom(s.nom, c)}${op.opts.has('n') ? `${C(couleur, '32', k + 1)}${C(couleur, '36', c)}` : ''}${c === ':' ? surligner(lignes[k]) : lignes[k]}\n`);
        dernierK = k; imprime = true;
      }
    }
    if (silencieux) { ctx.code = trouve ? 0 : (ctx.code === 2 ? 2 : 1); return; }
    if (ctx.code === 0 && !trouve) ctx.code = 1;
    if (ctx.code === 2 && trouve && silencieux) ctx.code = 0;
  }

  // ===================================================================================================== sort / uniq / cut
  const tableSort = { reverse: 'r', 'numeric-sort': 'n', unique: 'u', 'ignore-case': 'f', 'ignore-leading-blanks': 'b', 'human-numeric-sort': 'h', 'version-sort': 'V', 'field-separator': 't', key: 'k', output: 'o', stable: 's', check: 'c' };
  const nombreDebut = (t) => { const m = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)/.exec(t); return m ? Number.parseFloat(m[0]) : 0; };
  const humain = (t) => { const m = /^\s*([-+]?\d+(?:\.\d+)?)\s*([KMGTPE]?)/i.exec(t); if (!m) return 0; return Number.parseFloat(m[1]) * 1024 ** (m[2] === '' ? 0 : 'KMGTPE'.indexOf(m[2].toUpperCase()) + 1); };

  async function sort(ctx) {
    const L = longues('sort', ctx.args, tableSort, ctx);
    if (!L) return;
    const K = prendre(L.args, 'k');
    const finOptions = K.args.indexOf('--') < 0 ? K.args.length : K.args.indexOf('--');
    if (K.args.slice(0, finOptions).some((a) => /^-[a-zA-Z]*k$/.test(a))) { ctx.err(T.erreurs.autre('sort', "option requires an argument -- 'k'")); ctx.err(T.erreurs.gnu.essayer('sort')); ctx.code = 2; return; }
    const op = options('sort', K.args, ['r', 'n', 'u', 'f', 'b', 'h', 'V', 's', 'c', 'd', 'g'], ['t', 'o'], ctx);
    if (!op) return;
    const cles = [];
    for (const spec of K.valeurs) {
      const m = /^(\d+)(?:\.(\d+))?([bdfghnrV]*)(?:,(\d+)(?:\.(\d+))?([bdfghnrV]*))?$/.exec(spec);
      if (!m || Number(m[1]) < 1) { ctx.err(T.erreurs.option('sort', `-k ${spec}`)); ctx.code = 2; return; }
      cles.push({ f1: Number(m[1]), c1: Number(m[2] ?? 0), f2: m[4] ? Number(m[4]) : null, c2: Number(m[5] ?? 0), opts: new Set([...(m[3] ?? ''), ...(m[6] ?? '')]) });
    }
    const globales = new Set([...op.opts]);
    if (cles.length === 0) cles.push({ f1: 1, c1: 0, f2: null, c2: 0, opts: new Set(), tout: true });
    const sep = op.valeurs.t;
    const champs = (l) => (sep !== undefined ? l.split(sep) : (l.match(/[ \t]*[^ \t]+/g) ?? []));
    const cle = (l, k) => {
      let texte;
      if (k.tout) texte = l;
      else {
        const fs = champs(l); const a = k.f1 - 1;
        if (a >= fs.length) texte = '';
        else {
          const sel = fs.slice(a, k.f2 ?? fs.length);
          if (k.f2 !== null && k.c2 > 0) sel[sel.length - 1] = sel.at(-1).slice(0, k.c2);
          if (k.c1 > 0) sel[0] = sel[0].slice(k.c1 - 1);
          texte = sel.join(sep ?? '');
        }
      }
      if (k.opts.has('b') || globales.has('b')) texte = texte.trimStart();
      return texte;
    };
    const comparer = (a, b, k) => {
      const fo = (x) => k.opts.has(x) || (k.opts.size === 0 && globales.has(x));
      let r;
      const x = cle(a, k); const y = cle(b, k);
      if (fo('n') || fo('g')) r = nombreDebut(x) - nombreDebut(y);
      else if (fo('h')) r = humain(x) - humain(y);
      else if (fo('V')) r = x.localeCompare(y, 'en', { numeric: true });
      else { const p = fo('f') ? x.toLowerCase() : x; const q = fo('f') ? y.toLowerCase() : y; r = p < q ? -1 : p > q ? 1 : 0; }
      return fo('r') ? -r : r;
    };
    const lignes = [];
    for (const e of entrees('sort', op.reste, ctx)) lignes.push(...lignesDe(e.texte));
    const cmp = (a, b) => { for (const k of cles) { const r = comparer(a, b, k); if (r !== 0) return r; } return 0; };
    const dernier = (a, b) => { if (op.opts.has('s')) return 0; const r = a < b ? -1 : a > b ? 1 : 0; return globales.has('r') && cles.every((k) => k.opts.size === 0) ? -r : r; };
    if (op.opts.has('c')) {
      for (let k = 1; k < lignes.length; k++) if (cmp(lignes[k - 1], lignes[k]) > 0 || (cmp(lignes[k - 1], lignes[k]) === 0 && op.opts.has('u'))) { ctx.err(T.erreurs.desordre('sort', k + 1, lignes[k])); ctx.code = 1; return; }
      return;
    }
    let tri = lignes.map((l, k) => [l, k]).sort((x, y) => cmp(x[0], y[0]) || dernier(x[0], y[0]) || x[1] - y[1]).map((x) => x[0]);
    if (op.opts.has('u')) tri = tri.filter((l, k) => k === 0 || cmp(tri[k - 1], l) !== 0);
    const texte = tri.length > 0 ? `${tri.join('\n')}\n` : '';
    if (op.valeurs.o !== undefined) {
      try { await disque.ecrire(chemin(op.valeurs.o), texte, { creerParents: false }); } catch (e) { erreurDisque('sort', ctx, e, op.valeurs.o); }
    } else ctx.out(texte);
  }

  function uniq(ctx) {
    const L = longues('uniq', ctx.args, { count: 'c', repeated: 'd', unique: 'u', 'ignore-case': 'i' }, ctx);
    if (!L) return;
    const op = options('uniq', L.args, ['c', 'd', 'u', 'i'], [], ctx);
    if (!op) return;
    const ents = entrees('uniq', op.reste.slice(0, 1), ctx);
    const norm = (l) => (op.opts.has('i') ? l.toLowerCase() : l);
    for (const e of ents) {
      const l = lignesDe(e.texte);
      let k = 0;
      while (k < l.length) {
        let m = k; while (m + 1 < l.length && norm(l[m + 1]) === norm(l[k])) m++;
        const n = m - k + 1;
        if ((!op.opts.has('d') || n > 1) && (!op.opts.has('u') || n === 1)) ctx.out(`${op.opts.has('c') ? `${String(n).padStart(7)} ` : ''}${l[k]}\n`);
        k = m + 1;
      }
    }
  }

  function parseListe(spec) {
    const plages = [];
    for (const p of spec.split(',')) {
      const m = /^(\d*)(-?)(\d*)$/.exec(p);
      if (!m || p === '' || p === '-') return null;
      const a = m[1] === '' ? 1 : Number(m[1]);
      const b = m[2] === '' ? a : (m[3] === '' ? Infinity : Number(m[3]));
      if (a < 1 || b < a) return null;
      plages.push([a, b]);
    }
    return plages;
  }

  function cut(ctx) {
    const L = longues('cut', ctx.args, { fields: 'f', delimiter: 'd', characters: 'c', bytes: 'b', 'only-delimited': 's', 'zero-terminated': 'z', complement: '=complement', 'output-delimiter': '=sortie' }, ctx);
    if (!L) return;
    const op = options('cut', L.args, ['s', 'z'], ['f', 'd', 'c', 'b'], ctx);
    if (!op) return;
    const modeCar = op.valeurs.c !== undefined || op.valeurs.b !== undefined;
    const spec = op.valeurs.f ?? op.valeurs.c ?? op.valeurs.b;
    if (spec === undefined) { ctx.err(T.erreurs.gnu.divers('listeCut')); ctx.code = 1; return; }
    const plages = parseListe(spec);
    if (plages === null) { ctx.err(T.erreurs.nombre('cut', spec)); ctx.code = 1; return; }
    const prendre1 = (i) => plages.some(([a, b]) => i >= a && i <= b) !== (L.speciales.complement === true);
    const sep = op.valeurs.d ?? '\t';
    const sortieSep = typeof L.speciales.sortie === 'string' ? L.speciales.sortie : sep;
    const fin = op.opts.has('z') ? '\0' : '\n'; // -z : les enregistrements finissent par un octet nul
    const decouper = (texte) => { if (fin === '\n') return lignesDe(texte); const l = texte.split('\0'); if (l.at(-1) === '') l.pop(); return l; };
    for (const e of entrees('cut', op.reste, ctx)) {
      for (const ligne of decouper(e.texte)) {
        if (modeCar) { ctx.out(`${[...ligne].filter((_, k) => prendre1(k + 1)).join('')}${fin}`); continue; }
        if (!ligne.includes(sep)) { if (!op.opts.has('s')) ctx.out(`${ligne}${fin}`); continue; }
        ctx.out(`${ligne.split(sep).filter((_, k) => prendre1(k + 1)).join(sortieSep)}${fin}`);
      }
    }
  }

  // ===================================================================================================== head / tail
  function tete(cmd, ctx, debut) {
    const brut = [];
    ctx.args.forEach((a, k) => { brut.push(/^-\d+$/.test(a) && !['-n', '-c'].includes(ctx.args[k - 1]) ? `-n${a.slice(1)}` : a); });
    const L = longues(cmd, brut, { lines: 'n', bytes: 'c', quiet: 'q', silent: 'q', verbose: 'v' }, ctx);
    if (!L) return;
    const op = options(cmd, L.args, ['q', 'v'], ['n', 'c'], ctx);
    if (!op) return;
    const octets = op.valeurs.c !== undefined;
    const brutN = octets ? op.valeurs.c : (op.valeurs.n ?? '10');
    const m = /^([+-]?)(\d+)$/.exec(brutN);
    if (!m) { ctx.err(T.erreurs.gnu.divers('nombre', cmd, octets ? 'octets' : 'lignes', brutN)); ctx.code = 1; return; }
    const n = Number(m[2]); const signe = m[1];
    const ents = entrees(cmd, op.reste, ctx);
    const entetes = op.opts.has('v') || (ents.length > 1 && !op.opts.has('q'));
    ents.forEach((e, k) => {
      if (entetes) ctx.out(`${k > 0 ? '\n' : ''}==> ${e.nom === '-' ? T.entreeStandard : e.nom} <==\n`);
      if (octets) {
        const b = encodeur.encode(e.texte);
        let part;
        if (debut) part = signe === '-' ? b.slice(0, Math.max(0, b.length - n)) : b.slice(0, n);
        else part = signe === '+' ? b.slice(Math.max(0, n - 1)) : b.slice(Math.max(0, b.length - n));
        ctx.out(new TextDecoder().decode(part));
        return;
      }
      const l = lignesDe(e.texte);
      let choisies;
      if (debut) choisies = signe === '-' ? l.slice(0, Math.max(0, l.length - n)) : l.slice(0, n);
      else choisies = signe === '+' ? l.slice(Math.max(0, n - 1)) : (n === 0 ? [] : l.slice(Math.max(0, l.length - n)));
      if (choisies.length > 0) ctx.out(`${choisies.join('\n')}\n`);
    });
  }

  // ===================================================================================================== echo / printf
  function echo(ctx) {
    let args = ctx.args; let nl = true; let esc = ctx.xpgEcho === true; // « shopt -s xpg_echo » : les échappements sont lus sans -e
    while (args.length > 0 && /^-[neE]+$/.test(args[0])) {
      for (const ch of args[0].slice(1)) { if (ch === 'n') nl = false; else esc = ch === 'e'; }
      args = args.slice(1);
    }
    let texte = args.join(' ');
    if (esc) { const r = echappements(texte, { echo: true }); texte = r.texte; if (r.fin) nl = false; }
    ctx.out(texte + (nl ? '\n' : ''));
  }

  function printf(ctx) {
    if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('printf', 'format')); ctx.code = 2; return; }
    ctx.out(formaterPrintf(ctx.args[0], ctx.args.slice(1)));
  }

  // ===================================================================================================== basename / dirname
  const sansBarres = (a) => { const t = a.replace(/\/+$/, ''); return t === '' && a.startsWith('/') ? '/' : t; };
  function basename(ctx) {
    const L = longues('basename', ctx.args, { multiple: 'a', suffix: 's', zero: 'z' }, ctx);
    if (!L) return;
    const op = options('basename', L.args, ['a', 'z'], ['s'], ctx);
    if (!op) return;
    if (op.reste.length === 0) { ctx.err(T.erreurs.manque('basename', 'chemin')); ctx.code = 1; return; }
    const multiple = op.opts.has('a') || op.valeurs.s !== undefined;
    const suffixe = op.valeurs.s ?? (multiple ? '' : (op.reste[1] ?? ''));
    for (const a of multiple ? op.reste : op.reste.slice(0, 1)) {
      const t = sansBarres(a);
      let n = t === '/' ? '/' : t.slice(t.lastIndexOf('/') + 1);
      if (suffixe !== '' && n !== suffixe && n.endsWith(suffixe)) n = n.slice(0, -suffixe.length);
      ctx.out(`${n}\n`);
    }
  }
  function dirname(ctx) {
    if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('dirname', 'chemin')); ctx.code = 1; return; }
    for (const a of ctx.args) {
      const t = sansBarres(a); const k = t.lastIndexOf('/');
      ctx.out(`${t === '/' ? '/' : k < 0 ? '.' : k === 0 ? '/' : t.slice(0, k).replace(/\/+$/, '') || '/'}\n`);
    }
  }

  // ===================================================================================================== date / cal
  function date(ctx) {
    let utc = false; let format = null; let source = null; let iso = null; let rfc = false; let fichier = null;
    const args = [...ctx.args];
    while (args.length > 0) {
      const a = args.shift();
      if (a === '-u' || a === '--utc' || a === '--universal') utc = true;
      else if (a === '-d' || a === '--date') { source = args.shift(); if (source === undefined) { ctx.err(T.erreurs.gnu.divers('argumentOption', 'date', 'd')); ctx.code = 1; return; } }
      else if (a.startsWith('--date=')) source = a.slice(7);
      else if (a === '-r' || a === '--reference') { fichier = args.shift(); }
      else if (a === '-I' || a === '--iso-8601') iso = 'date';
      else if (a.startsWith('-I') || a.startsWith('--iso-8601=')) iso = a.split(/=|^-I/).pop() || 'date';
      else if (a === '-R' || a === '--rfc-email') rfc = true;
      else if (a.startsWith('+')) format = a.slice(1);
      else { ctx.err(T.erreurs.option('date', a)); ctx.code = 1; return; }
    }
    let d = maintenant();
    if (fichier !== null) {
      const c = chemin(fichier);
      if (!existe(c)) { ctx.err(T.erreurs.introuvable('date', fichier)); ctx.code = 1; return; }
      d = new Date(disque.info(c).modifie || 0);
    } else if (source !== null) {
      d = lireDate(source, maintenant());
      if (d === null || Number.isNaN(d.getTime())) { ctx.err(T.erreurs.date('date', source)); ctx.code = 1; return; }
    }
    const o2 = { utc, langue };
    if (iso !== null) {
      if (iso === 'date') { ctx.out(`${formaterDate(d, '%F', o2)}\n`); return; }
      const dec = formaterDate(d, '%z', o2).replace(/(\d\d)(\d\d)$/, '$1:$2');
      const m = { hours: '%FT%H', minutes: '%FT%H:%M', seconds: '%FT%T', ns: '%FT%T,%N' }[iso] ?? '%FT%T';
      ctx.out(`${formaterDate(d, m, o2)}${dec}\n`); return;
    }
    if (rfc) { ctx.out(`${formaterDate(d, '%a, %d %b %Y %T %z', { utc, langue: 'en' })}\n`); return; }
    ctx.out(`${formaterDate(d, format ?? (langue === 'fr' ? '%a %e %b %Y %T %Z' : '%a %b %e %T %Z %Y'), o2)}\n`);
  }

  function cal(ctx) {
    const nombres = ctx.args.filter((a) => /^\d+$/.test(a)).map(Number);
    if (nombres.length !== ctx.args.length || nombres.length > 2) { ctx.err(T.erreurs.option('cal', ctx.args.join(' '))); ctx.code = 1; return; }
    const maint = maintenant();
    let mois; let annee;
    if (nombres.length === 0) { mois = maint.getMonth(); annee = maint.getFullYear(); }
    else if (nombres.length === 1) { annee = nombres[0]; mois = null; }
    else { mois = nombres[0] - 1; annee = nombres[1]; }
    if (annee < 1 || annee > 9999 || (mois !== null && (mois < 0 || mois > 11))) { ctx.err(T.erreurs.nombre('cal', ctx.args.join(' '))); ctx.code = 1; return; }
    const colore = ctx.couleur === true;
    const un = (m) => { const t = calendrier(annee, m, { langue, aujourdhui: maint }); return colore ? t : t.replace(/\u001b\[[0-9;]*m/g, ''); };
    if (mois !== null) ctx.out(un(mois));
    else { ctx.out(`${String(annee).padStart(33)}\n`); for (let m = 0; m < 12; m++) ctx.out(`\n${un(m)}`); }
  }

  return {
    grep, sort, uniq, cut, echo, printf, basename, dirname, date, cal,
    head(ctx) { tete('head', ctx, true); },
    tail(ctx) { tete('tail', ctx, false); },
  };
}
