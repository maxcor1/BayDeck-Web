// Commandes de texte de GNU coreutils / binutils absentes ailleurs : tsort, strings (puis basenc, fmt, shuf, csplit).
// Options, messages (en anglais) et codes de sortie comme les vrais outils (coreutils 9.12, binutils 2.47) ; chaque commande a été comparée
// au vrai outil (tests/shell-divers-*-cas.json).

import { lireOptions } from './shell-outils-gnu.js';
import { outilsLecture, citer } from './shell-commandes-gnu.js';
import { AIDE_GNU } from './textes-gnu-aide.js';
import { encoder, decoder } from './shell-basenc.js';
import { formaterFmt, cibleParDefaut, WIDTH } from './shell-fmt.js';
import { citerToujours } from './shell-commandes-gnu.js';
import { ErreurCsplit, analyserMotifs, analyserFormatSuffixe, decouper } from './shell-csplit.js';

const encodeur = new TextEncoder(); const decodeur = new TextDecoder();

/** Comparaison d'octets comme strcmp (tsort trie ses noeuds ainsi, quelle que soit la langue). */
const comparerOctets = (a, b) => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};

export function creerCommandesGnuTexte(o) {
  const { chemin, existe, type } = o;
  const { err, essayer, texteDisque, octets } = outilsLecture(o);

  // ===================================================================================================== tsort
  /**
   * Le tri topologique de GNU, port fidèle de tsort.c : les noeuds sont parcourus dans l'ordre de strcmp, la file des « sans prédécesseur »
   * se remplit dans cet ordre puis au fil des successeurs (le dernier lien enregistré d'abord) ; une boucle est écrite sur la sortie
   * d'erreur puis un lien est retiré pour la casser.
   */
  function tsort(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { w: 'ignore' } });
    if (lu.erreur) { err(ctx, 'tsort', lu.erreur); essayer(ctx, 'tsort'); ctx.code = 1; return; }
    if (lu.reste.length > 1) { err(ctx, 'tsort', `extra operand ${citerOperande(lu.reste[1])}`); essayer(ctx, 'tsort'); ctx.code = 1; return; }
    const nom = lu.reste[0] ?? '-';
    let donnees;
    if (nom === '-') donnees = ctx.stdin ?? '';
    else {
      const c = chemin(nom);
      if (!existe(c)) { err(ctx, 'tsort', `${citer(nom)}: No such file or directory`); ctx.code = 1; return; }
      if (type(c) === 'dossier') { err(ctx, 'tsort', `${citer(nom)}: read error: Is a directory`); ctx.code = 1; return; }
      donnees = decodeur.decode(o.lireOctets(c));
    }
    const jetons = donnees.split(/[ \t\n]+/).filter((x) => x !== '');
    const parNom = new Map();
    let j = null; let k = null;
    for (const mot of jetons) {
      let it = parNom.get(mot);
      if (!it) { it = { str: mot, octets: encodeur.encode(mot), count: 0, printed: false, qlink: null, top: [] }; parNom.set(mot, it); }
      k = it;
      if (j) {
        if (j.str !== k.str) { k.count++; j.top.unshift(k); } // « j précède k » : le lien le plus récent passe en tête
        k = null;
      }
      j = k;
    }
    if (k !== null) { err(ctx, 'tsort', `${citer(nom)}: input contains an odd number of tokens`); ctx.code = 1; return; }
    const arbre = [...parNom.values()].sort((a, b) => comparerOctets(a.octets, b.octets));
    const parcourir = (action) => { for (const it of arbre) if (action(it)) return; };
    let nChaines = arbre.length; let ok = true;
    let tete = null; let zeros = null; let boucle = null;
    const scanZeros = (it) => {
      if (it.count === 0 && !it.printed) { if (tete === null) tete = it; else zeros.qlink = it; zeros = it; }
      return false;
    };
    const detecterBoucle = (it) => {
      if (it.count <= 0) return false;
      if (boucle === null) { boucle = it; return false; }
      for (let i = 0; i < it.top.length; i++) {
        if (it.top[i].str !== boucle.str) continue;
        if (it.qlink) {
          while (boucle) {
            const suivant = boucle.qlink;
            err(ctx, 'tsort', boucle.str);
            if (boucle === it) { const s = it.top[i]; s.count--; it.top.splice(i, 1); break; }
            boucle.qlink = null; boucle = suivant;
          }
          while (boucle) { const suivant = boucle.qlink; boucle.qlink = null; boucle = suivant; }
          return true;
        }
        it.qlink = boucle; boucle = it;
        break;
      }
      return false;
    };
    const sortie = [];
    while (nChaines > 0) {
      parcourir(scanZeros);
      while (tete) {
        sortie.push(tete.str);
        tete.printed = true; nChaines--;
        for (const s of tete.top) {
          s.count--;
          if (s.count === 0) { zeros.qlink = s; zeros = s; }
        }
        tete = tete.qlink;
      }
      if (nChaines > 0) {
        if (sortie.length) { ctx.out(`${sortie.join('\n')}\n`); sortie.length = 0; }
        err(ctx, 'tsort', `${citer(nom)}: input contains a loop:`);
        ok = false;
        do parcourir(detecterBoucle); while (boucle);
      }
    }
    if (sortie.length) ctx.out(`${sortie.join('\n')}\n`);
    ctx.code = ok ? 0 : 1;
  }
  const citerOperande = (s) => `‘${s}’`;

  // ===================================================================================================== strings
  const ESPACES = new Set([9, 10, 11, 12, 13, 32]);
  const texteAideStrings = () => AIDE_GNU.strings?.aide ?? '';
  /** Message d'usage de binutils : le texte de --help, puis la liste des formats (identique chez tous les outils binutils). */
  const usageStrings = (ctx) => { ctx.err(texteAideStrings().replace(/\nReport bugs to [^\n]*\n?$/, '').replace(/\n$/, '')); };

  /** strtoul(texte, &fin, 0) : { valeur: BigInt, reste: string } (la valeur d'un nombre négatif revient modulo 2^64, comme en C). */
  function strtoul(texte) {
    const m = /^[ \t\n\v\f\r]*([+-]?)(0[xX](?=[0-9a-fA-F])[0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)/.exec(texte);
    if (!m) return { valeur: 0n, reste: texte };
    let v = /^0[xX]/.test(m[2]) ? BigInt(m[2]) : m[2][0] === '0' ? BigInt(`0o${m[2]}`) : BigInt(m[2]);
    if (m[1] === '-') v = (2n ** 64n - v) % (2n ** 64n);
    return { valeur: v, reste: texte.slice(m[0].length) };
  }

  function strings(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { a: 'tout', d: 'donnees', f: 'nomFichier', n: 'min:', t: 'radix:', o: 'octal', w: 'blancs', e: 'codage:', s: 'sep:', T: 'cible:', U: 'unicode:', h: 'aide', v: 'version', V: 'version' },
      longues: { all: 'tout', data: 'donnees', 'print-file-name': 'nomFichier', bytes: 'min:', radix: 'radix:', 'include-all-whitespace': 'blancs', encoding: 'codage:', unicode: 'unicode:', 'output-separator': 'sep:', target: 'cible:', help: 'aide', version: 'version' },
      nombres: true,
    });
    const usage = (message) => { if (message) err(ctx, 'strings', message); usageStrings(ctx); ctx.code = 1; };
    if (lu.erreur) { usage(lu.erreur); return; }
    const op = lu.o;
    if (lu.reste.includes('-') && !op.aide && !op.version) { usage(null); return; } // un « - » seul est refusé par binutils (usage)
    if (op.aide) { ctx.out(texteAideStrings()); return; }
    if (op.version) { ctx.out(AIDE_GNU.strings?.version ?? ''); return; }
    let min = 4;
    const argMin = op.min ?? (op.nombre !== undefined ? op.nombre : undefined);
    if (argMin !== undefined) {
      const { valeur, reste } = strtoul(argMin);
      if (reste !== '') { err(ctx, 'strings', `invalid integer argument ${argMin}`); ctx.code = 1; return; }
      if (valeur === 0n) { err(ctx, 'strings', `minimum string length is too small: ${argMin}`); ctx.code = 1; return; }
      if (valeur === 4294967295n) { err(ctx, 'strings', 'minimum string length 4294967295 is too big'); ctx.code = 1; return; }
      if (valeur > 4294967295n) { err(ctx, 'strings', `minimum string length is too big: ${argMin}`); ctx.code = 1; return; }
      min = Number(valeur);
    }
    let radix = null;
    if (op.octal) radix = 'o';
    if (op.radix !== undefined) {
      if (!['o', 'd', 'x'].includes(op.radix)) { usage(null); return; }
      radix = op.radix;
    }
    let codage = 's';
    if (op.codage !== undefined) {
      if (!['s', 'S', 'b', 'l', 'B', 'L'].includes(op.codage)) { usage(null); return; }
      codage = op.codage;
    }
    if (op.unicode !== undefined && !['d', 'l', 'i', 'x', 'e', 'h', 'default', 'locale', 'invalid', 'hex', 'escape', 'highlight'].includes(op.unicode)) { err(ctx, 'strings', `invalid argument to -U/--unicode: ${op.unicode}`); ctx.code = 1; return; }
    const sep = op.sep ?? '\n';
    const largeur = { s: 1, S: 1, b: 2, l: 2, B: 4, L: 4 }[codage];
    const graphique = (c) => c >= 0 && c <= 255 && (c === 9 || (c >= 32 && c <= 126) || (codage === 'S' && c > 127) || (op.blancs && ESPACES.has(c)));
    const lireCar = (d, p) => {
      if (p + largeur > d.length) return -1;
      if (largeur === 1) return d[p];
      if (largeur === 2) return codage === 'b' ? (d[p] << 8) | d[p + 1] : (d[p + 1] << 8) | d[p];
      return codage === 'B' ? ((d[p] * 2 ** 24) + (d[p + 1] << 16) + (d[p + 2] << 8) + d[p + 3]) : ((d[p + 3] * 2 ** 24) + (d[p + 2] << 16) + (d[p + 1] << 8) + d[p]);
    };
    const fichiers = lu.reste.length ? lu.reste : ['-'];
    let code = 0;
    for (const nom of fichiers) {
      let d;
      if (!lu.reste.length) d = encodeur.encode(ctx.stdin ?? '');
      else {
        const c = chemin(nom);
        if (!existe(c)) { err(ctx, 'strings', `'${nom}': No such file`); code = 1; continue; }
        if (type(c) === 'dossier') { err(ctx, 'strings', `Warning: '${nom}' is a directory`); code = 1; continue; }
        d = o.lireOctets(c);
      }
      const prefixe = op.nomFichier ? `${lu.reste.length ? nom : '{standard input}'}: ` : '';
      const sortie = [];
      const ecrire = (debut, texte) => {
        const adr = radix === null ? '' : `${debut.toString({ o: 8, d: 10, x: 16 }[radix]).padStart(7, ' ')} `;
        sortie.push(`${prefixe}${adr}${texte}${sep}`);
      };
      let pos = 0;
      while (pos < d.length) {
        // cherche `min` caractères graphiques d'affilée ; au premier qui ne l'est pas, on repart un octet après son début
        const debut = pos; let i = 0; let echec = false; const mots = [];
        for (; i < min; i++) {
          const c = lireCar(d, pos);
          if (c < 0) { pos = d.length + 1; echec = true; break; }
          if (!graphique(c)) { pos += 1; echec = true; break; }
          mots.push(c); pos += largeur;
        }
        if (echec) continue;
        for (;;) {
          const c = lireCar(d, pos);
          if (c < 0) break;
          if (!graphique(c)) { pos += 1; break; }
          mots.push(c); pos += largeur;
        }
        ecrire(debut, decodeur.decode(Uint8Array.from(mots)));
      }
      if (sortie.length) ctx.out(sortie.join(''));
    }
    ctx.code = code;
  }

  // ===================================================================================================== basenc, base64
  /** « -w N » : un entier décimal (espaces au début et « + » permis) ; au-delà de l'entier 64 bits, GNU n'ajoute plus de retour à la ligne. `null` si invalide. */
  const largeurColonnes = (texte) => {
    if (!/^[ \t\n\v\f\r]*\+?\d+$/.test(texte)) return null;
    const v = BigInt(texte.trim().replace(/^\+/, ''));
    return v > 9223372036854775807n ? 0 : Number(v);
  };
  /** `genreFixe` : « base64 » pour la commande base64 ; sinon le genre vient de l'option (--base64, --z85…). */
  function codage(nomCmd, genreFixe) {
    const longues = { decode: 'decode', 'ignore-garbage': 'ignorer', wrap: 'wrap:', help: 'aide', version: 'version' };
    if (!genreFixe) for (const g of ['base64', 'base64url', 'base58', 'base32', 'base32hex', 'base16', 'base2msbf', 'base2lsbf', 'z85']) longues[g] = `genre_${g}`;
    return function commande(ctx) {
      const lu = lireOptions(ctx.args, { courtes: { d: 'decode', i: 'ignorer', w: 'wrap:' }, longues });
      if (lu.erreur) { err(ctx, nomCmd, lu.erreur); essayer(ctx, nomCmd); ctx.code = 1; return; }
      const op = lu.o;
      // la dernière option de genre l'emporte : on relit les arguments dans l'ordre
      let genre = genreFixe ?? null;
      if (!genreFixe) for (const a of ctx.args) { if (a === '--') break; const m = /^--(base64url|base64|base58|base32hex|base32|base16|base2msbf|base2lsbf|z85)$/.exec(a); if (m) genre = m[1]; }
      if (op.aide) { ctx.out(AIDE_GNU[nomCmd]?.aide ?? ''); return; }
      if (op.version) { ctx.out(AIDE_GNU[nomCmd]?.version ?? ''); return; }
      let colonnes = 76;
      if (op.wrap !== undefined) {
        const w = largeurColonnes(op.wrap);
        if (w === null) { err(ctx, nomCmd, `invalid wrap size: ‘${op.wrap}’`); ctx.code = 1; return; }
        colonnes = w;
      }
      if (lu.reste.length > 1) { err(ctx, nomCmd, `extra operand ‘${lu.reste[1]}’`); essayer(ctx, nomCmd); ctx.code = 1; return; }
      if (!genre) { err(ctx, nomCmd, 'missing encoding type'); essayer(ctx, nomCmd); ctx.code = 1; return; }
      const nom = lu.reste[0] ?? '-';
      let donnees;
      if (nom !== '-' && existe(chemin(nom)) && type(chemin(nom)) === 'dossier') { err(ctx, nomCmd, 'read error: Is a directory'); ctx.code = 1; return; }
      donnees = octets(ctx, nomCmd, nom);
      if (donnees === null) { ctx.code = 1; return; }
      if (op.decode) {
        const r = decoder(decodeur.decode(donnees), genre, !!op.ignorer);
        if (r.octets.length) ctx.out(decodeur.decode(r.octets));
        if (!r.ok) { err(ctx, nomCmd, 'invalid input'); ctx.code = 1; }
        return;
      }
      const s = encoder(donnees, genre);
      if (s === null) { err(ctx, nomCmd, 'invalid input (length must be multiple of 4 characters)'); ctx.code = 1; return; }
      if (s === '') return;
      if (colonnes === 0) { ctx.out(s); return; }
      const lignes = []; for (let i = 0; i < s.length; i += colonnes) lignes.push(s.slice(i, i + colonnes));
      ctx.out(`${lignes.join('\n')}\n`);
    };
  }

  // ===================================================================================================== fmt
  /** Lit un entier décimal comme xnumtoumax / xdectoumax : espaces et « + » permis au début ; `{ valeur }` ou `{ invalide }` ou `{ depasse }`. */
  const entierDecimal = (texte) => {
    if (!/^[ \t\n\v\f\r]*\+?\d+$/.test(texte)) return { invalide: true };
    return { valeur: BigInt(texte.trim().replace(/^\+/, '')) };
  };
  function fmt(ctx) {
    let args = ctx.args; let largeurOption;
    if (args.length && /^-\d/.test(args[0])) { largeurOption = args[0].slice(1); args = args.slice(1); }
    const chiffres = {}; for (const d of '0123456789') chiffres[d] = 'chiffre';
    const lu = lireOptions(args, {
      courtes: { c: 'crown', s: 'split', t: 'tagged', u: 'uniform', w: 'largeur:', p: 'prefixe:', g: 'but:', ...chiffres },
      longues: { 'crown-margin': 'crown', prefix: 'prefixe:', 'split-only': 'split', 'tagged-paragraph': 'tagged', 'uniform-spacing': 'uniform', width: 'largeur:', goal: 'but:', help: 'aide', version: 'version' },
    });
    if (lu.erreur) { err(ctx, 'fmt', lu.erreur); essayer(ctx, 'fmt'); ctx.code = 1; return; }
    const op = lu.o;
    if (op.chiffre) {
      const d = args.find((a) => /^-[^-]*\d/.test(a))?.match(/\d/)?.[0] ?? '0';
      err(ctx, 'fmt', `invalid option -- ${d}; -WIDTH is recognized only when it is the first\noption; use -w N instead`); essayer(ctx, 'fmt'); ctx.code = 1; return;
    }
    if (op.aide) { ctx.out(AIDE_GNU.fmt?.aide ?? ''); return; }
    if (op.version) { ctx.out(AIDE_GNU.fmt?.version ?? ''); return; }
    if (op.largeur !== undefined) largeurOption = op.largeur;
    let maxWidth = WIDTH; let goalWidth;
    if (largeurOption !== undefined) {
      const n = entierDecimal(largeurOption);
      if (n.invalide) { err(ctx, 'fmt', `invalid width: ‘${largeurOption}’`); ctx.code = 1; return; }
      if (n.valeur > 2500n) { err(ctx, 'fmt', `invalid width: ‘${largeurOption}’: Numerical result out of range`); ctx.code = 1; return; }
      maxWidth = Number(n.valeur);
    }
    if (op.but !== undefined) {
      const n = entierDecimal(op.but);
      if (n.invalide) { err(ctx, 'fmt', `invalid width: ‘${op.but}’`); ctx.code = 1; return; }
      if (n.valeur > BigInt(maxWidth)) { err(ctx, 'fmt', `invalid width: ‘${op.but}’: Value too large for defined data type`); ctx.code = 1; return; }
      goalWidth = Number(n.valeur);
      if (largeurOption === undefined) maxWidth = goalWidth + 10;
    } else goalWidth = cibleParDefaut(maxWidth);
    const options = { crown: !!op.crown, tagged: !!op.tagged, split: !!op.split, uniform: !!op.uniform, maxWidth, goalWidth, prefix: op.prefixe !== undefined ? [...encodeur.encode(op.prefixe)] : [] };
    const fichiers = lu.reste.length ? lu.reste : ['-'];
    let code = 0; let stdinLu = false;
    for (const nom of fichiers) {
      let d;
      if (nom === '-') { d = stdinLu ? new Uint8Array() : encodeur.encode(ctx.stdin ?? ''); stdinLu = true; } // l'entrée standard ne se lit qu'une fois
      else {
        const c = chemin(nom);
        if (!existe(c)) { err(ctx, 'fmt', `cannot open ${citerToujours(nom)} for reading: No such file or directory`); code = 1; continue; }
        if (type(c) === 'dossier') { err(ctx, 'fmt', `error reading ${citerToujours(nom)}: Is a directory`); code = 1; continue; }
        d = o.lireOctets(c);
      }
      const r = formaterFmt([[...d]], options);
      if (r.length) ctx.out(decodeur.decode(r));
    }
    ctx.code = code;
  }

  // ===================================================================================================== csplit
  async function csplit(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { f: 'prefixe:', b: 'suffixe:', k: 'garder', n: 'chiffres:', s: 'silence', q: 'silence', z: 'elider' },
      longues: { digits: 'chiffres:', quiet: 'silence', silent: 'silence', 'keep-files': 'garder', 'elide-empty-files': 'elider', prefix: 'prefixe:', 'suffix-format': 'suffixe:', 'suppress-matched': 'supprimer', help: 'aide', version: 'version' },
    });
    if (lu.erreur) { err(ctx, 'csplit', lu.erreur); essayer(ctx, 'csplit'); ctx.code = 1; return; }
    const op = lu.o;
    if (op.aide) { ctx.out(AIDE_GNU.csplit?.aide ?? ''); return; }
    if (op.version) { ctx.out(AIDE_GNU.csplit?.version ?? ''); return; }
    let chiffres = 2;
    if (op.chiffres !== undefined) {
      const v = /^[ \t\n\v\f\r]*\+?\d+$/.test(op.chiffres) ? BigInt(op.chiffres.trim().replace(/^\+/, '')) : null;
      if (v === null && /^[ \t\n\v\f\r]*-\d+$/.test(op.chiffres)) { err(ctx, 'csplit', `invalid number: ‘${op.chiffres}’: Value too large for defined data type`); ctx.code = 1; return; }
      if (v === null) { err(ctx, 'csplit', `invalid number: ‘${op.chiffres}’`); ctx.code = 1; return; }
      if (v > 2147483647n) { err(ctx, 'csplit', `invalid number: ‘${op.chiffres}’: Value too large for defined data type`); ctx.code = 1; return; }
      chiffres = Number(v);
    }
    if (lu.reste.length < 2) {
      if (lu.reste.length === 0) err(ctx, 'csplit', 'missing operand'); else err(ctx, 'csplit', `missing operand after ‘${lu.reste[lu.reste.length - 1]}’`);
      essayer(ctx, 'csplit'); ctx.code = 1; return;
    }
    const prefixe = op.prefixe ?? 'xx';
    let nomFichier = (n) => `${prefixe}${String(n).padStart(chiffres, '0')}`;
    try {
      if (op.suffixe !== undefined) { const f = analyserFormatSuffixe(op.suffixe); nomFichier = (n) => `${prefixe}${f(n)}`; }
    } catch (e) { if (e instanceof ErreurCsplit) { err(ctx, 'csplit', e.message); ctx.code = 1; return; } throw e; }
    const [entree, ...motifs] = lu.reste;
    let donnees;
    if (entree === '-') donnees = encodeur.encode(ctx.stdin ?? '');
    else {
      const c = chemin(entree);
      if (!existe(c)) { err(ctx, 'csplit', `cannot open ${citerToujours(entree)} for reading: No such file or directory`); ctx.code = 1; return; }
      if (type(c) === 'dossier') { err(ctx, 'csplit', 'read error: Is a directory'); ctx.code = 1; return; }
      donnees = o.lireOctets(c);
    }
    let analyse;
    try { analyse = analyserMotifs(motifs); } catch (e) { if (e instanceof ErreurCsplit) { err(ctx, 'csplit', e.message); ctx.code = 1; return; } throw e; }
    for (const a of analyse.avertissements) err(ctx, 'csplit', a);
    // les fichiers de sortie : créés vides tout de suite, écrits à la fermeture (comme le vrai outil, qui tamponne)
    let crees = 0; let ouvert = null;
    const supprimerFichier = async (nom) => { try { await o.disque.supprimer(chemin(nom)); } catch { /* déjà absent */ } };
    const io = {
      async creer() {
        const nom = nomFichier(crees);
        const dossier = chemin(nom).replace(/\/[^/]*$/, '') || '/';
        if (!existe(dossier) || type(dossier) !== 'dossier') { err(ctx, 'csplit', `${citer(nom)}: ${existe(dossier) ? 'Not a directory' : 'No such file or directory'}`); await io.fermer(); await io.nettoyer(); throw Object.assign(new Error('fin'), { arret: true }); }
        try { await o.disque.ecrire(chemin(nom), new Uint8Array()); } catch (e) { err(ctx, 'csplit', `${citer(nom)}: ${texteDisque(e)}`); await io.fermer(); await io.nettoyer(); throw Object.assign(new Error('fin'), { arret: true }); }
        crees++; ouvert = { nom, morceaux: [], taille: 0 };
      },
      ecrire(b) { ouvert.morceaux.push(b); ouvert.taille += b.length; },
      async fermer() {
        if (!ouvert) return;
        const f = ouvert; ouvert = null;
        const tout = new Uint8Array(f.taille); let p = 0; for (const m of f.morceaux) { tout.set(m, p); p += m.length; }
        await o.disque.ecrire(chemin(f.nom), tout);
        if (f.taille === 0 && op.elider) { await supprimerFichier(f.nom); crees--; } else if (!op.silence) ctx.out(`${f.taille}\n`);
      },
      async nettoyer() {
        if (op.garder) return;
        for (let i = crees - 1; i >= 0; i--) await supprimerFichier(nomFichier(i));
        crees = 0;
      },
      erreur(m) { err(ctx, 'csplit', m); },
    };
    try { ctx.code = await decouper(donnees, analyse.controles, { supprimerAppariees: !!op.supprimer, io }); } catch (e) { if (e?.arret) { ctx.code = 1; return; } throw e; }
  }

  // ===================================================================================================== shuf
  const PLAFOND = 18446744073709551615n;
  /** Un tirage au hasard : « getrandom » (crypto) ou, avec --random-source, un générateur graine par les octets du fichier (l'ordre n'est donc pas celui de GNU). */
  function sourceAleatoire(octetsSource) {
    if (octetsSource === null) {
      const tampon = new Uint32Array(1);
      return (n) => { // entier dans [0, n) sans biais (rejet)
        const limite = Math.floor(4294967296 / n) * n;
        let v; do { globalThis.crypto.getRandomValues(tampon); v = tampon[0]; } while (v >= limite);
        return v % n;
      };
    }
    let etat = 2166136261;
    for (const b of octetsSource) etat = Math.imul(etat ^ b, 16777619) >>> 0;
    etat = etat || 1;
    const suivant = () => { etat ^= etat << 13; etat >>>= 0; etat ^= etat >>> 17; etat ^= etat << 5; etat >>>= 0; return etat; };
    return (n) => suivant() % n;
  }
  async function shuf(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { e: 'echo', i: 'plage:', n: 'compte:', o: 'sortie:', r: 'repeter', z: 'zero' },
      longues: { echo: 'echo', 'input-range': 'plage:', 'head-count': 'compte:', output: 'sortie:', 'random-source': 'source:', repeat: 'repeter', 'zero-terminated': 'zero', help: 'aide', version: 'version' },
      repetees: ['plage', 'compte', 'sortie', 'source'],
    });
    const fin = (m, usage = false) => { err(ctx, 'shuf', m); if (usage) essayer(ctx, 'shuf'); ctx.code = 1; };
    if (lu.erreur) { fin(lu.erreur, true); return; }
    const op = lu.o;
    if (op.aide) { ctx.out(AIDE_GNU.shuf?.aide ?? ''); return; }
    if (op.version) { ctx.out(AIDE_GNU.shuf?.version ?? ''); return; }
    // les options dans l'ordre : les erreurs de valeur tombent à la première rencontrée
    let tetes = null; let plage = null;
    for (const v of op.plage ?? []) {
      if (plage) { fin('multiple -i options specified'); return; }
      const m = /^[ \t\n\v\f\r]*\+?(\d+)-[ \t\n\v\f\r]*\+?(\d+)$/.exec(v);
      if (!m) { fin(`invalid input range: ‘${v}’`); return; }
      const lo = BigInt(m[1]); const hi = BigInt(m[2]);
      if (lo > PLAFOND || hi > PLAFOND) { fin(`invalid input range: ‘${v}’: Value too large for defined data type`); return; }
      const n = (hi - lo + 1n) & PLAFOND;
      if ((lo <= hi) === (n === 0n)) { fin(`invalid input range: ‘${v}’`); return; }
      plage = { lo, hi, n };
    }
    for (const v of op.compte ?? []) {
      if (!/^[ \t\n\v\f\r]*\+?\d+$/.test(v)) { fin(`invalid line count: ‘${v}’`); return; }
      const n = BigInt(v.trim().replace(/^\+/, ''));
      if (n <= PLAFOND) tetes = tetes === null || n < tetes ? n : tetes;
    }
    const sorties = new Set(op.sortie ?? []); const sources = new Set(op.source ?? []);
    if (sorties.size > 1) { fin('multiple output files specified'); return; }
    if (sources.size > 1) { fin('multiple random sources specified'); return; }
    const fichiers = lu.reste;
    if (op.echo && plage) { fin('cannot combine -e and -i options', true); return; }
    if (plage ? fichiers.length > 0 : !op.echo && fichiers.length > 1) { fin(`extra operand ‘${fichiers[plage ? 0 : 1]}’`, true); return; }
    const eol = op.zero ? '\0' : '\n';
    // l'entrée
    let lignes = []; // chaînes SANS terminateur
    if (tetes === 0n) lignes = [];
    else if (op.echo) lignes = [...fichiers];
    else if (plage) lignes = null;
    else {
      let texte;
      if (fichiers.length === 0 || fichiers[0] === '-') texte = ctx.stdin ?? '';
      else {
        const c = chemin(fichiers[0]);
        if (!existe(c)) { fin(`${citer(fichiers[0])}: No such file or directory`); return; }
        if (type(c) === 'dossier') { fin('read error: Is a directory'); return; }
        texte = decodeur.decode(o.lireOctets(c));
      }
      lignes = texte === '' ? [] : texte.split(eol); if (lignes.length && lignes[lignes.length - 1] === '') lignes.pop();
    }
    const nLignes = plage ? plage.n : BigInt(lignes.length);
    let source = null;
    if ([...sources][0] !== undefined) {
      const f = [...sources][0]; const c = chemin(f);
      if (!existe(c)) { fin(`${citer(f)}: No such file or directory`); return; }
      if (type(c) === 'dossier') { fin(`${citer(f)}: read error: Is a directory`); return; }
      source = o.lireOctets(c);
    }
    const hasard = sourceAleatoire(source);
    const nombre = op.repeter ? (tetes === null ? null : Number(tetes)) : Number(tetes === null || tetes >= nLignes ? nLignes : tetes);
    const resultat = [];
    const element = (k) => (plage ? String(plage.lo + BigInt(k)) : lignes[k]);
    if (op.repeter) {
      if (tetes !== 0n) {
        if (nLignes === 0n) { fin('no lines to repeat'); return; }
        // sans -n, GNU répète à l'infini : on s'arrête à une limite raisonnable pour ne pas figer la page
        const max = nombre ?? 10000;
        for (let i = 0; i < max; i++) resultat.push(element(hasard(Number(nLignes))));
      }
    } else {
      const n = Number(nLignes);
      const ordre = Array.from({ length: Math.min(n, 5_000_000) }, (_, i) => i);
      const voulu = Math.min(nombre, ordre.length);
      for (let i = 0; i < voulu; i++) { const j = i + hasard(ordre.length - i); [ordre[i], ordre[j]] = [ordre[j], ordre[i]]; resultat.push(element(ordre[i])); }
    }
    const texteSortie = resultat.map((x) => `${x}${eol}`).join('');
    const nomSortie = [...sorties][0];
    if (nomSortie !== undefined) {
      const c = chemin(nomSortie);
      const dossier = c.replace(/\/[^/]*$/, '') || '/';
      if (!existe(dossier) || type(dossier) !== 'dossier') { fin(`${citer(nomSortie)}: ${existe(dossier) ? 'Not a directory' : 'No such file or directory'}`); return; }
      if (existe(c) && type(c) === 'dossier') { fin(`${citer(nomSortie)}: Is a directory`); return; }
      try { await o.disque.ecrire(c, encodeur.encode(texteSortie)); } catch (e) { fin(`${citer(nomSortie)}: ${texteDisque(e)}`); }
    } else if (texteSortie) ctx.out(texteSortie);
  }

  return { tsort, strings, fmt, csplit, shuf, basenc: codage('basenc', null), base64: codage('base64', 'base64') };
}
