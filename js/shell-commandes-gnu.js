// Commandes de GNU coreutils / findutils absentes des autres modules : sommes de contrôle complètes (md5sum … b2sum avec -c, --tag…),
// split, truncate, link, unlink, egrep, fgrep, nproc, arch, logname. Options, messages (en anglais) et codes de sortie comme GNU coreutils 9.x ;
// chaque commande a été comparée au vrai outil (tests/shell-divers-*-cas.json).

import { lireOptions, tailleGnu, decouperSplit, suffixeSplit } from './shell-outils-gnu.js';
import { md5 } from './shell-commandes-fichiers.js';
import { sha224, blake2b } from './shell-hachages.js';
import { citerNom } from './shell-commandes-liens.js';
import { ErreurDisque, parent } from './disque.js';

/** Comme le style « shell-escape » de GNU (quotef) : entre apostrophes seulement si le nom contient autre chose que lettres, chiffres et _@%+=:,./- . */
export const citer = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : citerNom(s));
/** Comme quoteaf de GNU : toujours entre apostrophes (messages « cannot open 'x' », « creating file 'x' »…). */
export const citerToujours = (s) => (/^[^'\u0000-\u001f\u007f]*$/.test(s) ? `'${s}'` : citerNom(s));
const encodeur = new TextEncoder(); const decodeur = new TextDecoder();
const hex = (octets) => [...new Uint8Array(octets)].map((x) => x.toString(16).padStart(2, '0')).join('');
const subtle = async (algo, octets) => { if (!globalThis.crypto?.subtle) throw new Error('indisponible'); return hex(await globalThis.crypto.subtle.digest(algo, octets)); };

const ALGOS = {
  md5sum: { etiquette: 'MD5', hex: 32, calcul: async (b) => md5(b), phrase: '128-bit', nom: 'MD5' },
  sha1sum: { etiquette: 'SHA1', hex: 40, calcul: (b) => subtle('SHA-1', b) },
  sha224sum: { etiquette: 'SHA224', hex: 56, calcul: async (b) => sha224(b) },
  sha256sum: { etiquette: 'SHA256', hex: 64, calcul: (b) => subtle('SHA-256', b) },
  sha384sum: { etiquette: 'SHA384', hex: 96, calcul: (b) => subtle('SHA-384', b) },
  sha512sum: { etiquette: 'SHA512', hex: 128, calcul: (b) => subtle('SHA-512', b) },
  b2sum: { etiquette: 'BLAKE2b', hex: 128, variable: true, calcul: async (b, bits) => blake2b(b, bits / 8) },
};

/** Les petits outils que partagent les commandes GNU : écrire une erreur « cmd: message », la ligne « Try… », lire un fichier en octets. */
export function outilsLecture(o) {
  const { T, chemin, existe, type, lireOctets } = o;
  const err = (ctx, cmd, m) => ctx.err(T.erreurs.autre(cmd, m));
  const essayer = (ctx, cmd) => ctx.err(`Try '${cmd} --help' for more information.`);
  const texteDisque = (e) => (e instanceof ErreurDisque ? ({ introuvable: 'No such file or directory', existe: 'File exists', dossier: 'Is a directory', fichier: 'Not a directory', refuse: 'Permission denied', boucle: 'Too many levels of symbolic links' }[e.code] ?? e.message) : String(e?.message ?? e));
  /** Les octets d'un fichier (ou de l'entrée standard pour « - ») ; `null` après avoir écrit l'erreur « cmd: nom: raison ». */
  function octets(ctx, cmd, nom) {
    if (nom === '-') return encodeur.encode(ctx.stdin ?? '');
    if (nom === '/dev/null') return new Uint8Array();
    const c = chemin(nom);
    if (!existe(c)) { err(ctx, cmd, `${citer(nom)}: No such file or directory`); return null; }
    if (type(c) === 'dossier') { err(ctx, cmd, `${citer(nom)}: Is a directory`); return null; }
    return lireOctets(c);
  }
  return { err, essayer, texteDisque, octets };
}

export function creerCommandesGnu(o) {
  const { T, chemin, existe, type, lireOctets, disque, env } = o;
  const { err, essayer, texteDisque, octets } = outilsLecture(o);

  // ===================================================================================================== sommes de contrôle
  const plurielLigne = (n) => (n === 1 ? `${n} line is improperly formatted` : `${n} lines are improperly formatted`);
  const plurielFichier = (n) => (n === 1 ? `${n} listed file could not be read` : `${n} listed files could not be read`);
  const plurielSomme = (n) => (n === 1 ? `${n} computed checksum did NOT match` : `${n} computed checksums did NOT match`);

  /** Découpe une ligne de fichier de sommes : `{ hash, nom, bits }` ou `null` (mal formée). */
  function lireLigneSomme(ligne, algo) {
    let l = ligne; let echappe = false;
    if (l[0] === '\\') { echappe = true; l = l.slice(1); }
    let hash; let nom; let bits = null;
    const t = /^([A-Za-z0-9]+)(?:-(\d+))? \((.*)\) = ([0-9a-fA-F]+)$/.exec(l);
    if (t) {
      if (t[1] !== algo.etiquette || (t[2] !== undefined && !algo.variable)) return null;
      [, , , nom, hash] = t; if (t[2] !== undefined) bits = Number(t[2]);
    } else {
      const m = /^([0-9a-fA-F]+) [ *](.*)$/.exec(l);
      if (!m) return null;
      [, hash, nom] = m;
    }
    if (algo.variable) { if (hash.length % 2 || hash.length > 128) return null; bits = hash.length * 4; if (t && t[2] !== undefined && bits !== Number(t[2])) return null; } else if (hash.length !== algo.hex) return null;
    if (echappe) nom = nom.replace(/\\(\\|n)/g, (_, c) => (c === 'n' ? '\n' : '\\'));
    return { hash: hash.toLowerCase(), nom, bits };
  }

  const somme = (cmd) => async (ctx) => {
    const algo = ALGOS[cmd];
    const lu = lireOptions(ctx.args, {
      courtes: { b: 'binaire', t: 'texte', c: 'verifier', z: 'zero', w: 'avertir', ...(algo.variable ? { l: 'longueur:' } : {}) },
      longues: { binary: 'binaire', text: 'texte', check: 'verifier', zero: 'zero', tag: 'tag', untagged: 'sansTag', quiet: 'silencieux', status: 'statut', warn: 'avertir', strict: 'strict', 'ignore-missing': 'ignorer', ...(algo.variable ? { length: 'longueur:' } : {}) },
    });
    if (lu.erreur) { err(ctx, cmd, lu.erreur); essayer(ctx, cmd); ctx.code = 1; return; }
    const g = lu.o;
    let bits = 512;
    if (g.longueur !== undefined) {
      if (!/^\d+$/.test(g.longueur)) { err(ctx, cmd, `invalid length: ‘${g.longueur}’`); ctx.code = 1; return; }
      bits = Number(g.longueur);
      if (bits > 512) { err(ctx, cmd, `invalid length: ‘${g.longueur}’`); err(ctx, cmd, "maximum digest length for ‘BLAKE2b’ is 512 bits"); ctx.code = 1; return; }
      if (bits % 8) { err(ctx, cmd, `invalid length: ‘${g.longueur}’`); err(ctx, cmd, 'length is not a multiple of 8'); ctx.code = 1; return; }
      if (bits === 0) bits = 512;
    }
    const etiquette = algo.variable && bits !== 512 ? `${algo.etiquette}-${bits}` : algo.etiquette;
    const fichiers = lu.reste.length ? lu.reste : ['-'];
    if (g.verifier) {
      if (g.tag) { err(ctx, cmd, 'the --tag option is meaningless when verifying checksums'); essayer(ctx, cmd); ctx.code = 1; return; }
      return verifierSommes(ctx, cmd, algo, fichiers, g);
    }
    if (g.statut || g.silencieux || g.strict || g.avertir || g.ignorer) {
      const quoi = g.statut ? '--status' : g.silencieux ? '--quiet' : g.strict ? '--strict' : g.ignorer ? '--ignore-missing' : '--warn';
      err(ctx, cmd, `the ${quoi} option is meaningful only when verifying checksums`); essayer(ctx, cmd); ctx.code = 1; return;
    }
    for (const nom of fichiers) {
      const b = octets(ctx, cmd, nom);
      if (b === null) { ctx.code = 1; continue; }
      let h;
      try { h = await algo.calcul(b, bits); } catch { err(ctx, cmd, 'cannot compute this checksum here'); ctx.code = 1; return; }
      const fin = g.zero ? '\0' : '\n';
      const echappe = !g.zero && /[\\\n]/.test(nom);
      const affiche = echappe ? nom.replace(/\\/g, '\\\\').replace(/\n/g, '\\n') : nom;
      const debut = echappe ? '\\' : '';
      ctx.out(g.tag ? `${debut}${etiquette} (${affiche}) = ${h}${fin}` : `${debut}${h} ${g.binaire && !g.texte ? '*' : ' '}${affiche}${fin}`);
    }
  };

  async function verifierSommes(ctx, cmd, algo, fichiers, g) {
    let ok = true;
    for (const nomSommes of fichiers) {
      const brut = octets(ctx, cmd, nomSommes);
      if (brut === null) { ok = false; continue; }
      const fin = g.zero ? '\0' : '\n';
      const lignes = decodeur.decode(brut).split(fin); if (lignes.at(-1) === '') lignes.pop();
      let bien = 0; let mal = 0; let echecs = 0; let correctes = 0; let nonLus = 0; let propres = 0;
      for (let i = 0; i < lignes.length; i++) {
        const l = lignes[i];
        if (l === '' || l[0] === '#') continue;
        const p = lireLigneSomme(l, algo);
        if (p === null) { mal++; if (g.avertir) err(ctx, cmd, `${citer(nomSommes)}: ${i + 1}: improperly formatted ${algo.etiquette} checksum line`); continue; }
        propres++;
        const c = p.nom === '-' ? null : chemin(p.nom);
        if (c !== null && (!existe(c) || type(c) === 'dossier')) {
          if (g.ignorer && !existe(c)) continue;
          nonLus++;
          if (!g.statut) { err(ctx, cmd, `${citer(p.nom)}: ${existe(c) ? 'Is a directory' : 'No such file or directory'}`); ctx.out(`${citer(p.nom)}: FAILED open or read\n`); }
          continue;
        }
        const b = c === null ? encodeur.encode(ctx.stdin ?? '') : lireOctets(c);
        const h = await algo.calcul(b, p.bits);
        if (h === p.hash) { correctes++; if (!g.statut && !g.silencieux) ctx.out(`${citer(p.nom)}: OK\n`); } else { echecs++; if (!g.statut) ctx.out(`${citer(p.nom)}: FAILED\n`); }
        bien++;
      }
      if (propres === 0) { err(ctx, cmd, `${citer(nomSommes)}: no properly formatted checksum lines found`); ok = false; continue; }
      if (!g.statut) {
        if (mal) err(ctx, cmd, `WARNING: ${plurielLigne(mal)}`);
        if (nonLus) err(ctx, cmd, `WARNING: ${plurielFichier(nonLus)}`);
        if (echecs) err(ctx, cmd, `WARNING: ${plurielSomme(echecs)}`);
        if (g.ignorer && correctes === 0) err(ctx, cmd, `${citer(nomSommes)}: no file was verified`);
      }
      if (echecs || nonLus || (g.strict && mal) || (g.ignorer && correctes === 0)) ok = false;
      void bien;
    }
    if (!ok) ctx.code = 1;
  }

  // ===================================================================================================== egrep, fgrep
  const ancienGrep = (nom, option) => (ctx) => {
    ctx.err(`${nom}: warning: ${nom} is obsolescent; using grep ${option}`);
    const avant = ctx.args; ctx.args = [option, ...avant];
    try { return o.commandes().grep(ctx); } finally { ctx.args = avant; }
  };

  // ===================================================================================================== split
  async function split(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { l: 'lignes:', b: 'octets:', C: 'ligneOctets:', n: 'nombre:', a: 'longueur:', d: 'num', x: 'hexa', e: 'elider', t: 'sep:', u: 'direct' },
      longues: { lines: 'lignes:', bytes: 'octets:', 'line-bytes': 'ligneOctets:', number: 'nombre:', 'suffix-length': 'longueur:', 'numeric-suffixes': 'num?', 'hex-suffixes': 'hexa?',
        'additional-suffix': 'ajout:', 'elide-empty-files': 'elider', verbose: 'verbeux', separator: 'sep:', unbuffered: 'direct' },
    });
    const echec = (m, aide = false) => { err(ctx, 'split', m); if (aide) essayer(ctx, 'split'); ctx.code = 1; };
    if (lu.erreur) return echec(lu.erreur, true);
    const g = lu.o;
    const modes = ['lignes', 'octets', 'ligneOctets', 'nombre'].filter((k) => g[k] !== undefined);
    if (modes.length > 1) return echec('cannot split in more than one way', true);
    const spec = { mode: 'lignes', valeur: 1000 };
    if (g.lignes !== undefined) { if (!/^\d+$/.test(g.lignes) || Number(g.lignes) === 0) return echec(`invalid number of lines: ‘${g.lignes}’`); spec.valeur = Number(g.lignes); }
    if (g.octets !== undefined) { const v = tailleGnu(g.octets); if (v === null || v === 0) return echec(`invalid number of bytes: ‘${g.octets}’`); Object.assign(spec, { mode: 'octets', valeur: v }); }
    if (g.ligneOctets !== undefined) { const v = tailleGnu(g.ligneOctets); if (v === null || v === 0) return echec(`invalid number of bytes: ‘${g.ligneOctets}’`); Object.assign(spec, { mode: 'lignesOctets', valeur: v }); }
    if (g.nombre !== undefined) {
      const m = /^(?:(l|r)\/)?(?:(\d+)\/)?(\d+)$/.exec(g.nombre);
      if (!m) return echec(`invalid number of chunks: ‘${g.nombre}’`);
      const n = Number(m[3]);
      if (n === 0) return echec(`invalid number of chunks: ‘${m[3]}’`);
      let k = null;
      if (m[2] !== undefined) { k = Number(m[2]); if (k < 1 || k > n) return echec(`invalid chunk number: ‘${m[2]}’`); }
      Object.assign(spec, { mode: 'morceaux', n, k, type: m[1] === 'l' ? 'lignes' : m[1] === 'r' ? 'rr' : 'octets' });
    }
    let longueur = 2; let longueurDonnee = false;
    if (g.longueur !== undefined) { if (!/^\d+$/.test(g.longueur) || Number(g.longueur) === 0) return echec(`invalid suffix length: ‘${g.longueur}’`); longueur = Number(g.longueur); longueurDonnee = true; }
    const genre = g.hexa !== undefined ? 'hex' : g.num !== undefined ? 'num' : 'alpha';
    let depart = 0; let departDonne = false;
    const valeurDepart = genre === 'hex' ? g.hexa : g.num;
    if (typeof valeurDepart === 'string') {
      if (!(genre === 'hex' ? /^[0-9a-fA-F]+$/ : /^\d+$/).test(valeurDepart)) return echec(`invalid start value for ${genre === 'hex' ? 'hex' : 'numeric'} suffix: ‘${valeurDepart}’`);
      depart = parseInt(valeurDepart, genre === 'hex' ? 16 : 10); departDonne = true;
    }
    if (g.ajout !== undefined && g.ajout.includes('/')) return echec(`invalid suffix ‘${g.ajout}’, contains directory separator`);
    if (lu.reste.length > 2) return echec(`extra operand ${'‘'}${lu.reste[2]}’`, true);
    const [entree = '-', prefixe = 'x'] = lu.reste;
    let donnees;
    if (entree === '-') donnees = encodeur.encode(ctx.stdin ?? '');
    else {
      const c = chemin(entree);
      if (!existe(c)) return echec(`cannot open ${citerToujours(entree)} for reading: No such file or directory`);
      if (type(c) === 'dossier') return echec(`error reading ${citerToujours(entree)}: Is a directory`);
      donnees = lireOctets(c);
    }
    if (spec.mode === 'morceaux' && !longueurDonnee) { const base = genre === 'alpha' ? 26 : genre === 'hex' ? 16 : 10; let w = 1; while (base ** w < spec.n) w++; longueur = Math.max(2, w); }
    const fixe = longueurDonnee || departDonne || (spec.mode === 'morceaux' && genre !== 'alpha');
    const morceaux = decouperSplit(donnees, spec);
    if (spec.mode === 'morceaux' && spec.k !== null) { ctx.out(decodeur.decode(morceaux[0])); return; }
    let i = 0;
    for (const m of morceaux) {
      if (g.elider && m.length === 0) { continue; }
      const s = suffixeSplit(i, { genre, longueur, fixe, depart });
      if (s === null) return echec('output file suffixes exhausted');
      const nom = `${prefixe}${s}${g.ajout ?? ''}`;
      if (g.verbeux) ctx.out(`creating file ${citerToujours(nom)}\n`);
      try { await disque.ecrire(chemin(nom), m, { creerParents: false }); } catch (e) { return echec(`${citer(nom)}: ${texteDisque(e)}`); }
      i++;
    }
  }

  // ===================================================================================================== truncate
  async function truncate(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { c: 'sansCreer', o: 'blocs', r: 'ref:', s: 'taille:' }, longues: { 'no-create': 'sansCreer', 'io-blocks': 'blocs', reference: 'ref:', size: 'taille:' } });
    if (lu.erreur) { err(ctx, 'truncate', lu.erreur); essayer(ctx, 'truncate'); ctx.code = 1; return; }
    const g = lu.o;
    if (g.taille === undefined && g.ref === undefined) { err(ctx, 'truncate', 'you must specify either ‘--size’ or ‘--reference’'); essayer(ctx, 'truncate'); ctx.code = 1; return; }
    let genre = ''; let n = 0;
    if (g.taille !== undefined) {
      const m = /^([+\-<>/%]?)(.*)$/.exec(g.taille);
      genre = m[1]; const v = tailleGnu(m[2]);
      if (v === null) { err(ctx, 'truncate', `Invalid number: ‘${g.taille}’`); ctx.code = 1; return; }
      n = v;
      if (g.ref !== undefined && genre === '') { err(ctx, 'truncate', 'you must specify a relative ‘--size’ with ‘--reference’'); essayer(ctx, 'truncate'); ctx.code = 1; return; }
    }
    if (lu.reste.length === 0) { err(ctx, 'truncate', 'missing file operand'); essayer(ctx, 'truncate'); ctx.code = 1; return; }
    let base = null;
    if (g.ref !== undefined) {
      const c = chemin(g.ref);
      if (!existe(c)) { err(ctx, 'truncate', `cannot stat ${citerToujours(g.ref)}: No such file or directory`); ctx.code = 1; return; }
      base = type(c) === 'dossier' ? 4096 : lireOctets(c).length;
    }
    if (n === 0 && (genre === '/' || genre === '%')) { err(ctx, 'truncate', 'division by zero'); ctx.code = 1; return; }
    for (const nom of lu.reste) {
      const c = chemin(nom);
      if (existe(c) && type(c) === 'dossier') { err(ctx, 'truncate', `cannot open ${citerToujours(nom)} for writing: Is a directory`); ctx.code = 1; continue; }
      if (!existe(c) && g.sansCreer) continue;
      if (!existe(c) && parent(c) !== '/' && !existe(parent(c))) { err(ctx, 'truncate', `cannot open ${citerToujours(nom)} for writing: No such file or directory`); ctx.code = 1; continue; }
      const actuel = existe(c) ? lireOctets(c) : new Uint8Array();
      const depart = g.taille === undefined ? 0 : (base ?? actuel.length);
      let nouveau;
      if (g.taille === undefined) nouveau = base;
      else if (genre === '') nouveau = n;
      else if (genre === '+') nouveau = depart + n;
      else if (genre === '-') nouveau = Math.max(0, depart - n);
      else if (genre === '<') nouveau = Math.min(depart, n);
      else if (genre === '>') nouveau = Math.max(depart, n);
      else if (genre === '/') nouveau = Math.floor(depart / n) * n;
      else nouveau = Math.ceil(depart / n) * n;
      const bytes = new Uint8Array(nouveau); bytes.set(actuel.subarray(0, Math.min(nouveau, actuel.length)));
      try { await disque.ecrire(c, bytes, { creerParents: false }); } catch (e) { err(ctx, 'truncate', `cannot open ${citerToujours(nom)} for writing: ${texteDisque(e)}`); ctx.code = 1; }
    }
  }

  // ===================================================================================================== link, unlink
  async function link(ctx) {
    const lu = lireOptions(ctx.args, {});
    if (lu.erreur) { err(ctx, 'link', lu.erreur); essayer(ctx, 'link'); ctx.code = 1; return; }
    const r = lu.reste;
    if (r.length === 0) { err(ctx, 'link', 'missing operand'); essayer(ctx, 'link'); ctx.code = 1; return; }
    if (r.length === 1) { err(ctx, 'link', `missing operand after ‘${r[0]}’`); essayer(ctx, 'link'); ctx.code = 1; return; }
    if (r.length > 2) { err(ctx, 'link', `extra operand ‘${r[2]}’`); essayer(ctx, 'link'); ctx.code = 1; return; }
    const [a, b] = r; const echec = (m) => { err(ctx, 'link', `cannot create link ${citerToujours(b)} to ${citerToujours(a)}: ${m}`); ctx.code = 1; };
    const ca = chemin(a); const cb = chemin(b);
    if (!existe(ca)) return echec('No such file or directory');
    if (type(ca) === 'dossier') return echec('Operation not permitted');
    if (existe(cb)) return echec('File exists');
    try { await disque.creerLienDur(ca, cb); } catch (e) { echec(texteDisque(e)); }
  }
  async function unlink(ctx) {
    const lu = lireOptions(ctx.args, {});
    if (lu.erreur) { err(ctx, 'unlink', lu.erreur); essayer(ctx, 'unlink'); ctx.code = 1; return; }
    const r = lu.reste;
    if (r.length === 0) { err(ctx, 'unlink', 'missing operand'); essayer(ctx, 'unlink'); ctx.code = 1; return; }
    if (r.length > 1) { err(ctx, 'unlink', `extra operand ‘${r[1]}’`); essayer(ctx, 'unlink'); ctx.code = 1; return; }
    const c = chemin(r[0]); const echec = (m) => { err(ctx, 'unlink', `cannot unlink ${citerToujours(r[0])}: ${m}`); ctx.code = 1; };
    let info = null; try { info = disque.infoLien(c); } catch { info = null; }
    if (info === null && !existe(c)) return echec('No such file or directory');
    if (!(info?.lien) && existe(c) && type(c) === 'dossier') return echec('Is a directory');
    try { await disque.supprimer(c); } catch (e) { echec(texteDisque(e)); }
  }

  // ===================================================================================================== nproc, arch, logname
  function nproc(ctx) {
    const lu = lireOptions(ctx.args, { courtes: {}, longues: { all: 'tout', ignore: 'ignorer:' } });
    if (lu.erreur) { err(ctx, 'nproc', lu.erreur); essayer(ctx, 'nproc'); ctx.code = 1; return; }
    if (lu.reste.length) { err(ctx, 'nproc', `extra operand ‘${lu.reste[0]}’`); essayer(ctx, 'nproc'); ctx.code = 1; return; }
    let ignorer = 0;
    if (lu.o.ignorer !== undefined) { if (!/^\d+$/.test(lu.o.ignorer)) { err(ctx, 'nproc', `invalid number: ‘${lu.o.ignorer}’`); ctx.code = 1; return; } ignorer = Number(lu.o.ignorer); }
    const total = Math.max(1, Math.floor(globalThis.navigator?.hardwareConcurrency ?? 1));
    ctx.out(`${Math.max(1, total - ignorer)}\n`);
  }
  function arch(ctx) {
    if (ctx.args.length) { err(ctx, 'arch', `extra operand ${ctx.args[0].startsWith('-') ? `‘${ctx.args[0]}’` : `‘${ctx.args[0]}’`}`); essayer(ctx, 'arch'); ctx.code = 1; return; }
    ctx.out('browser\n');
  }
  function logname(ctx) {
    if (ctx.args.length) { err(ctx, 'logname', `extra operand ‘${ctx.args[0]}’`); essayer(ctx, 'logname'); ctx.code = 1; return; }
    const nom = env.get('LOGNAME') ?? env.get('USER');
    if (!nom) { err(ctx, 'logname', 'no login name'); ctx.code = 1; return; }
    ctx.out(`${nom}\n`);
  }

  const cmds = { egrep: ancienGrep('egrep', '-E'), fgrep: ancienGrep('fgrep', '-F'), split, truncate, link, unlink, nproc, arch, logname };
  for (const nom of Object.keys(ALGOS)) cmds[nom] = somme(nom);
  return cmds;
}
