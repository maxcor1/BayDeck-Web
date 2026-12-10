// L'interpréteur du shell simulé : exécute l'arbre produit par shell-analyse.js. Variables et portées, développements
// (`$var`, `${…}`, `$(…)`, `$((…))`, `~`, `{a,b}`, jokers), tubes (chaque étape dans un sous-shell, comme bash), redirections,
// `if` `for` `while` `until` `case`, fonctions, `break` `continue` `return` `exit`, et les commandes qui touchent à l'état du shell
// (`read`, `shift`, `local`, `set`, `alias`, `source`, `sh`, `eval`, `xargs`, `test`, `expr`…).
// Les commandes « de fichiers » (ls, grep…) restent dans shell.js et shell-commandes-*.js : l'interpréteur les appelle.
// Aucune page web ici (les accès au disque passent par les crochets `h`) : testé avec `node --test`.

import { analyserScript, analyserMotBrut } from './shell-analyse.js';
import { motifEtendu, aGroupeEtendu } from './shell-motif.js';
import { evaluerArith, ErreurArith } from './shell-arith.js';
import { evaluerTest, evaluerCondition, ErreurTest } from './shell-test.js';
import { regexPosix, formaterPrintf, formaterDate, echappements, citerSimple, citerAnsiC, aControle, ErreurTexte } from './shell-texte.js';
import { decoderBrut } from './texte.js';
import { ErreurDisque } from './disque.js';
import { motifLineaire } from './motif-lineaire.js';
import { deparserFonction } from './shell-deparse.js';
import { analyserOptionsTimeout } from './shell-timeout.js';
import { AIDE_GNU } from './textes-gnu-aide.js';
import { analyserUmask, umaskOctal, umaskSymbolique } from './shell-chmod.js';
import { creerRecherche, CHEMIN_DEFAUT } from './shell-recherche.js';
import { creerCommandesNoms } from './shell-commandes-noms.js';
import { creerCommandesSysteme } from './shell-commandes-systeme.js';
import { creerCompletion } from './shell-completion.js';

export const LIMITE_SORTIE = 1_000_000;
const MAX_PAS = 5_000_000;
const MAX_TACHES = 32; // tâches de fond vivantes en même temps (tout le terminal, enfants compris)
const MAX_PROFONDEUR_FORK = 4; // une tâche de fond qui lance une tâche de fond qui…
const SIGNAUX = { HUP: 1, INT: 2, QUIT: 3, ILL: 4, TRAP: 5, ABRT: 6, BUS: 7, FPE: 8, KILL: 9, USR1: 10, SEGV: 11, USR2: 12, PIPE: 13, ALRM: 14, TERM: 15, STKFLT: 16, CHLD: 17, CONT: 18, STOP: 19, TSTP: 20, TTIN: 21, TTOU: 22, URG: 23, XCPU: 24, XFSZ: 25, VTALRM: 26, PROF: 27, WINCH: 28, IO: 29, PWR: 30, SYS: 31 };
/** Numéro → nom pour les 64 signaux de Linux (les temps réels : RTMIN, RTMIN+1 … RTMAX-1, RTMAX), et l'inverse. */
const NOMS_SIGNAUX = (() => {
  const m = new Map(Object.entries(SIGNAUX).map(([k, v]) => [v, k]));
  m.set(34, 'RTMIN'); for (let i = 1; i <= 15; i++) m.set(34 + i, `RTMIN+${i}`);
  for (let i = 14; i >= 1; i--) m.set(64 - i, `RTMAX-${i}`);
  m.set(64, 'RTMAX');
  return m;
})();
const NUM_PAR_NOM = new Map([...NOMS_SIGNAUX].map(([n, k]) => [k, n]));
/** « kill -l » et « trap -l » : cinq signaux par ligne, séparés par des tabulations, comme bash. */
function listeDesSignaux() {
  let t = ''; let k = 0;
  for (const [n, nom] of [...NOMS_SIGNAUX].sort((a, b) => a[0] - b[0])) { t += `${String(n).padStart(2)}) SIG${nom}${++k % 5 === 0 ? '\n' : '\t'}`; }
  return k % 5 === 0 ? t : `${t}\n`;
}
const SIGNAUX_IGNORES = new Set([0, 17, 18, 19, 20, 21, 22, 23, 28]); // sans effet ici (pas d'arrêt ni de reprise de tâche)
const MAX_FONCTIONS_IMBRIQUEES = 100;
const MAX_SOUS_SHELLS = 200;
const MAX_ACCOLADES = 10_000;

class Signal extends Error {}
class Sortie extends Signal { constructor(code) { super('exit'); this.code = code; } }
class Retour extends Signal { constructor(code) { super('return'); this.code = code; } }
class Rupture extends Signal { constructor(genre, n) { super(genre); this.genre = genre; this.n = n; } }
/** Une échéance de `timeout` atteinte : arrête tout jusqu'à ce `timeout`-là (`delai` : son objet). */
class Delai extends Signal { constructor(delai) { super('delai'); this.delai = delai; } }
class Interruption extends Signal { constructor(trop = false) { super('interruption'); this.trop = trop; } }
/** Une erreur de l'exécution dont le message est prêt à être affiché (variable non définie, division par zéro…). */
class ErreurExec extends Error {}
/** « shopt -s failglob » : un motif sans correspondance annule la ligne en cours (comme bash). */
class ErreurGlob extends ErreurExec {}

/** Les options de « shopt » avec leur valeur au départ (celles d'un `bash -c`), et celles de « set -o ». */
const SHOPT_DEFAUT = Object.fromEntries(('array_expand_once assoc_expand_once autocd bash_source_fullpath cdable_vars cdspell checkhash checkjobs checkwinsize:1 cmdhist:1 compat31 compat32 compat40 compat41 compat42 compat43 compat44 complete_fullquote:1 direxpand dirspell dotglob execfail expand_aliases extdebug extglob extquote:1 failglob force_fignore:1 globasciiranges:1 globskipdots:1 globstar gnu_errfmt histappend histreedit histverify hostcomplete:1 huponexit inherit_errexit interactive_comments:1 lastpipe lithist localvar_inherit localvar_unset login_shell mailwarn no_empty_cmd_completion nocaseglob nocasematch noexpand_translation nullglob patsub_replacement:1 progcomp:1 progcomp_alias promptvars:1 restricted_shell shift_verbose sourcepath:1 varredir_close xpg_echo').split(' ').map((x) => { const [n, v] = x.split(':'); return [n, v === '1']; }));
/** Variables que bash définit toujours (valeurs de la machine de référence) ; une affectation les remplace. */
const VARIABLES_DE_BASH = { OSTYPE: 'linux-gnu', HOSTTYPE: 'x86_64', MACHTYPE: 'x86_64-pc-linux-gnu', SHLVL: '1' };
const SETO_DEFAUT = Object.fromEntries(('allexport braceexpand:1 emacs errexit errtrace functrace hashall:1 histexpand history ignoreeof interactive-comments:1 keyword monitor noclobber noexec noglob nolog notify nounset onecmd physical pipefail posix privileged verbose vi xtrace').split(' ').map((x) => { const [n, v] = x.split(':'); return [n, v === '1']; }));
/** Les lettres de « set -x » et le nom d'option qu'elles activent. */
const LETTRES_SET = { a: 'allexport', B: 'braceexpand', b: 'notify', C: 'noclobber', e: 'errexit', E: 'errtrace', f: 'noglob', h: 'hashall', H: 'histexpand', k: 'keyword', m: 'monitor', n: 'noexec', p: 'privileged', P: 'physical', t: 'onecmd', T: 'functrace', u: 'nounset', v: 'verbose', x: 'xtrace' };

const echapperRegex = (c) => c.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const CLASSES_GLOB = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f' };
const memoGlob = new Map();
/** Un motif de joker (avec « \x » pour un signe littéral) en expression régulière qui doit couvrir tout le texte. */
export function globVersRegex(motif, ext = false, nocase = false) {
  if (ext && aGroupeEtendu(motif)) return motifEtendu(motif, { nocase }); // shopt -s extglob : @(a|b), !(a|b)…
  const cle = nocase ? `i${motif}` : motif;
  let re = memoGlob.get(cle);
  if (re) return re;
  // Le motif devient une liste d'éléments : { c } caractère, { q: true } « ? », { cl } classe, { etoile: true } « * ».
  // Le test n'utilise PAS d'expression régulière avec « .* » : « a*a*a*a*b » y demandait un temps qui croît comme la puissance du nombre
  // d'étoiles et gelait le terminal sur quelques noms longs (audit du 10 décembre 2026, point I). Ici : une seule reprise possible par étoile.
  const el = [];
  for (let i = 0; i < motif.length; i++) {
    const c = motif[i];
    if (c === '\\' && i + 1 < motif.length) el.push({ c: motif[++i] });
    else if (c === '*') { if (!el.at(-1)?.etoile) el.push({ etoile: true }); }
    else if (c === '?') el.push({ q: true });
    else if (c === '[') {
      let j = i + 1;
      if (motif[j] === '!' || motif[j] === '^') j++;
      if (motif[j] === ']') j++;
      while (j < motif.length && motif[j] !== ']') { if (motif[j] === '[' && motif[j + 1] === ':') { const f = motif.indexOf(':]', j + 2); if (f > 0) { j = f + 2; continue; } } j++; }
      if (j >= motif.length) { el.push({ c: '[' }); continue; }
      let classe = motif.slice(i + 1, j); let nie = false;
      if (classe[0] === '!' || classe[0] === '^') { nie = true; classe = classe.slice(1); }
      classe = classe.replace(/\[:(\w+):\]/g, (t, nom) => CLASSES_GLOB[nom] ?? '').replace(/\\/g, '\\\\').replace(/\]/g, (k, pos) => (pos === 0 ? '\\]' : k));
      let reClasse;
      try { reClasse = new RegExp(`[${nie ? '^' : ''}${classe}]`, nocase ? 'si' : 's'); } catch { reClasse = null; }
      el.push(reClasse ? { cl: reClasse } : { c: '[' });
      i = j;
    } else el.push({ c });
  }
  re = motifLineaire(el, { nocase });
  if (memoGlob.size > 1000) memoGlob.clear();
  memoGlob.set(cle, re);
  return re;
}

/** Un tableau du shell : indexé (clés = nombres) ou associatif (clés = textes), comme `declare -a` / `declare -A`. */
class Tab {
  constructor(assoc = false) { this.assoc = assoc; this.m = new Map(); this.nu = false; /* déclaré (declare -a x) mais jamais rempli */ }
  copie() { const t = new Tab(this.assoc); t.m = new Map(this.m); t.nu = this.nu; return t; }
  cles() { const k = [...this.m.keys()]; return this.assoc ? k : k.sort((a, b) => a - b); }
  valeurs() { return this.cles().map((k) => this.m.get(k)); }
  max() { let mx = -1; for (const k of this.m.keys()) if (typeof k === 'number' && k > mx) mx = k; return mx; }
  premier() { return this.m.get(this.assoc ? '0' : 0); }
}
/** Une référence de nom (« declare -n r=v ») : lire ou écrire `r` lit ou écrit la variable désignée (ou un élément « t[1] »). */
class Ref {
  constructor(cible) { this.cible = cible; }
}
const ELEM = /^([A-Za-z_][A-Za-z0-9_]*)\[(.*)\]$/s;
const tabDepuisListe = (liste) => { const t = new Tab(false); liste.forEach((v, i) => t.m.set(i, v)); return t; };
const copiePortee = (m) => new Map([...m].map(([k, v]) => [k, v instanceof Tab ? v.copie() : v instanceof Ref ? new Ref(v.cible) : v]));
const decouperIFS = (t, ifs) => {
  const blanc = (c) => ifs.includes(c) && /\s/.test(c);
  const sortie = []; let cur = ''; let i = 0;
  while (i < t.length && blanc(t[i])) i++;
  while (i < t.length) {
    const c = t[i];
    if (ifs.includes(c)) {
      sortie.push(cur); cur = '';
      if (blanc(c)) { while (i < t.length && blanc(t[i])) i++; if (i < t.length && ifs.includes(t[i]) && !blanc(t[i])) { i++; while (i < t.length && blanc(t[i])) i++; } } else { i++; while (i < t.length && blanc(t[i])) i++; }
      continue;
    }
    cur += c; i++;
  }
  if (cur !== '') sortie.push(cur);
  return sortie;
};
const echapperDq = (v) => v.replace(/(["\\$`])/g, '\\$1');
/** La valeur d'une variable dans « declare -p » : entre guillemets, ou « $'…' » avec des caractères de contrôle (comme bash). */
const valeurDq = (v) => (aControle(v) ? citerAnsiC(v) : `"${echapperDq(v)}"`);
/** La valeur dans « set » et « declare » seuls : sans guillemets si possible, entre apostrophes sinon, « $'…' » avec des caractères de contrôle. */
const valeurReutilisable = (v) => (aControle(v) ? citerAnsiC(v) : guillemeter(v));

/** Les mots réservés du shell : « type if » ne répond pas « introuvable ». */
const MOTS_CLES = new Set(['if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until', 'do', 'done', 'in', 'function', 'time', '{', '}', '!', '[[', ']]', 'coproc']);
const estId = (n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n);
const guillemeter = (v) => (/^[\w@%+=:,./-]*$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`);

/**
 * @param h  les crochets fournis par creerShell :
 *   T, env (Map des variables), exportes (Set), commandes (objet nom → fonction(ctx)), disque, chemin(arg), existe(c), type(c), lireOctets(c),
 *   texteErreurDisque(e), glob(texte, masque) → liste, dossier() → [cwd, précédent], fixerDossier([cwd, précédent]), couleurs,
 *   lireLigne(invite) → promesse de texte | null (lecture interactive, facultatif), maintenant()
 */
export function creerInterprete(h) {
  const { T, env: vars, exportes, commandes } = h;
  const lectureSeule = new Set();
  const fonctions = new Map();
  const entiers = new Set(); // variables « declare -i » : chaque valeur affectée est calculée comme une expression arithmétique
  const sansValeur = new Set(); // variables déclarées (declare -l x, export x, readonly x…) mais sans valeur : `declare -p x` les montre sans « = », ${x+…} les voit non définies
  const trace = new Set(); // variables « declare -t » (attribut trace)
  const casse = new Map(); // variables « declare -l / -u / -c » : nom → 'l' (minuscules), 'u' (majuscules) ou 'c' (majuscule initiale), appliqué à chaque valeur affectée
  const refs = new Map(); // les références de nom globales (celles d'une fonction sont dans `portees`)
  let refsActives = false; // devient vrai au premier « declare -n » : tant qu'il est faux, aucune résolution à payer
  const tabs = new Map(); // les tableaux globaux (ceux d'une fonction sont dans `portees`, avec les variables locales)
  let litterauxCourants = null; // « declare -A m=(…) » : les littéraux de tableau de la commande en cours (nom → { ajout, items })
  const alias = new Map();
  const desactives = new Set(); // les builtins désactivés par « enable -n »
  const recherche = creerRecherche({ h, commandes, desactives });
  /** PATH tel que le voit le shell (undefined s'il n'existe pas) et tel que le voient les programmes lancés (exporté). */
  const cheminVar = () => vars.get('PATH');
  /** Un programme que `execvp` trouverait : ni builtin ni fonction, mais un fichier de PATH ou un chemin exécutable. */
  const existeProgramme = (nom) => {
    if (nom.includes('/')) {
      if (recherche.programmeSysteme(nom) !== null) return true;
      const c = h.chemin(nom); return h.existe(c) && h.type(c) !== 'dossier' && h.droit(c, 1);
    }
    const p = cheminVar();
    return p !== undefined && recherche.dansChemin(nom, p).some((r) => r.systeme || h.droit(h.chemin(r.chemin), 1));
  };
  const systeme = creerCommandesSysteme({
    T, h, env: vars,
    lancer: (argv, io) => lancerArgv(argv, io, { sansFonctions: true }),
    ecrire: (c, octets, mode) => h.disque.ecrire(c, octets, mode === undefined ? undefined : { mode }),
    existeProgramme: (nom) => existeProgramme(nom),
  });
  const completion = creerCompletion({
    T, h, vars, alias, fonctions, exportes, desactives, motsCles: MOTS_CLES,
    tabs: () => [...tousLesTabs().keys()],
    programmes: () => Object.keys(commandes).filter((n) => recherche.estProgramme(n)).sort(),
    shoptNoms: () => Object.keys(SHOPT_DEFAUT).sort(),
    setoNoms: () => Object.keys(SETO_DEFAUT).sort(),
    jobs: () => ordreJobs.map((n) => jobs.get(n)).filter(Boolean).map((j) => ({ texte: j.texte, fini: j.fini === true, arret: false })),
    signaux: () => Object.keys(SIGNAUX),
    utilisateur: () => vars.get('USER') ?? 'dev',
    glob: (texte) => h.glob(texte, [...texte].map((c) => '*?['.includes(c)), {}),
    poserTableau: (nom, liste) => poserTab(nom, tabDepuisListe(liste)),
  });
  const noms = creerCommandesNoms({
    T, h, recherche, desactives, alias, fonctions, motsCles: MOTS_CLES, texteFonction: (n) => texteFonction(n),
    cheminVar, cheminExporte: () => (exportes.has('PATH') ? vars.get('PATH') : undefined),
    aliasActifs: () => options.shopt.expand_aliases !== false,
    lancerBuiltin: (nom, args, io) => appelerCommande(commandes[nom], nom, args, io),
  });
  const pieges = new Map();
  const debut = Date.now();
  let portees = [];
  let params = { args: [], nom: 'devsh' };
  let getoptsSp = 0; // `getopts` : position dans un argument groupé (« -abc ») ; 0 = au début d'un argument
  let options = { e: false, u: false, x: false, pipefail: false, f: false, shopt: {}, autres: {} }; // shopt / autres : seulement ce qui diffère des valeurs de départ
  const shoptOn = (nom) => options.shopt[nom] ?? SHOPT_DEFAUT[nom] ?? false;
  /** L'état d'une option de « set -o » (les quatre qui ont un effet ont leur propre drapeau). */
  const setoOn = (nom) => (nom === 'errexit' ? options.e : nom === 'nounset' ? options.u : nom === 'xtrace' ? options.x : nom === 'pipefail' ? options.pipefail : nom === 'noglob' ? options.f : options.autres[nom] ?? SETO_DEFAUT[nom] ?? false);
  const setSetO = (nom, v) => {
    if (nom === 'errexit') options.e = v; else if (nom === 'nounset') options.u = v; else if (nom === 'xtrace') options.x = v; else if (nom === 'pipefail') options.pipefail = v; else if (nom === 'noglob') options.f = v; else options.autres[nom] = v;
  };
  let profFonctions = 0; let profSousShells = 0;
  let dernierPipe = [0]; // PIPESTATUS : les codes du dernier tube (ou d'une commande seule)
  const pileAppels = []; // les appels en cours (fonctions et « source »), du plus ancien au plus récent : { nom, ligne }
  let niveauErr = 0; // profondeur « fonction ou sous-shell » pour le piège ERR (remis à 0 à la racine d'un script) ; set -E le lève
  let fichierCourant = null; let racineFichier = null; const fichiersFonctions = new Map(); // BASH_SOURCE : le fichier en cours d'exécution, celui du script principal, et où chaque fonction a été définie
  let niveauSub = 0; const signauxEnAttente = []; // « kill -SIG $$ » lancé depuis un sous-shell : le shell père le reçoit quand le sous-shell est fini
  let enFichier = false; // un script lu dans un fichier : sa pile d'appels se termine par « main » (pas avec « bash -c » ni au clavier)
  let piegeRetourAppel = null; let dansPiegeRetour = false; // l'appel où le piège RETURN a été posé : il ne vaut que pour lui (sauf set -T)
  let dansPiegeErr = false;
  const PID_SHELL = '1000';
  let pidBash = PID_SHELL; let compteurPid = 1000; // BASHPID : le numéro du shell en cours (un sous-shell en reçoit un nouveau) ; « $$ » reste celui du shell principal
  let commandeCourante = ''; let dansPiegeDebug = false; let ligneDebug = 0; let sauterDebug = false; let poseDebug = { f: 0, s: 0 }; // poseDebug : profondeur (fonctions, sous-shells) où le piège DEBUG a été posé ; sauterDebug : l'étage de tube dont DEBUG vient de partir dans le père
  // BASH_COMMAND ; le piège DEBUG en cours ; la ligne de la commande qu'il surveille (LINENO dans le piège)
  const delais = []; // les `timeout` en cours, du plus extérieur au plus intérieur : { fin } (ms depuis 1970)
  let pas = 0; let interrompu = false; let sortieTotale = 0; const surInterruptions = new Set();
  let enCondition = 0; let echecTolere = false; let codeSub = null; let ligneCourante = 0;
  const etat = { effacer: false, quitter: false };
  // Tâches de fond (« cmd & ») : chacune tourne dans une COPIE du shell (h.fork), comme un vrai sous-shell
  const partage = h.partage ?? { vivants: 0, pid: 5000 };
  const jobs = new Map(); // numéro → { num, pid, texte, enfant, promesse, fini, code, signal, vu }
  const ordreJobs = []; // du plus ancien au plus récent : le dernier est « + » (courant), l'avant-dernier « - »
  const memoireJobs = new Map(); // pid et « %n » des tâches terminées et déjà attendues → code (pour un deuxième « wait »)
  let dernierPid = null; let interactif = false;
  let executionActive = null; const sortieEnAttente = [];

  // ------------------------------------------------------------------------------------------ variables
  function lire(nom) {
    switch (nom) {
      case '#': return String(params.args.length);
      case '@': case '*': return params.args.join(' ');
      case '0': return params.nom;
      case '$': return PID_SHELL;
      case 'BASHPID': return pidBash;
      case 'PIPESTATUS': return String(dernierPipe[0] ?? '');
      case 'BASH_VERSION': return '5.3.20(1)-release';
      case 'BASH_VERSINFO': return '5';
      case '!': return dernierPid === null ? '' : String(dernierPid);
      case '-': return [...'abefhkmnptuvxBCHP'].filter((l) => setoOn(LETTRES_SET[l])).join('');
      case 'RANDOM': return String(Math.floor(Math.random() * 32768));
      case 'SECONDS': return String(Math.floor((Date.now() - debut) / 1000));
      case 'LINENO': return String(dansPiegeDebug ? ligneDebug : ligneCourante);
      case 'BASH_COMMAND': return commandeCourante;
      default: break;
    }
    if (/^[1-9][0-9]*$/.test(nom)) return params.args[Number(nom) - 1];
    if (refsActives) {
      const n = resoudre(nom);
      if (n !== nom) { const e = ELEM.exec(n); if (e) { const t = trouverTab(e[1]); return lireElem(e[1], cleDeTexte(t, e[2], true), t); } return lire(n); }
    }
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { const v = portees[i].get(nom); return v instanceof Tab ? v.premier() : v instanceof Ref ? undefined : v; }
    const t = tabs.get(nom);
    if (t) return t.premier();
    return vars.get(nom) ?? VARIABLES_DE_BASH[nom];
  }
  // ---- références de nom
  /** La référence visible sous ce nom (locale si le nom est local à une fonction), ou null. */
  function refDe(nom) {
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { const v = portees[i].get(nom); return v instanceof Ref ? v : null; }
    return refs.get(nom) ?? null;
  }
  /** Suit les références jusqu'à la vraie variable (au plus 10 niveaux : une boucle « a → b → a » s'arrête là). */
  function resoudre(nom) {
    if (!refsActives) return nom;
    for (let n = 0; n < 10; n++) { const r = refDe(nom); if (!r || r.cible === '') return nom; nom = r.cible; }
    return nom;
  }
  /** Le nom de la variable (sans « [indice] ») derrière une référence, pour les opérations sur un tableau entier. */
  function nomDeBase(nom) { const n = resoudre(nom); return ELEM.exec(n)?.[1] ?? n; }

  /** Convertit une valeur selon l'attribut de casse de la variable, caractère par caractère comme bash (en majuscules un caractère qui deviendrait plusieurs reste tel quel : « ß »). */
  function convCasse(nom, valeur) {
    const k = casse.size > 0 ? casse.get(nom) : undefined;
    if (k === undefined) return valeur;
    const un = (c, haut) => { const r = haut ? c.toUpperCase() : c.toLowerCase(); return [...r].length === 1 ? r : (haut ? c : String.fromCodePoint(r.codePointAt(0))); }; // « İ » en minuscules : « i » (table simple de la bibliothèque C)
    return [...valeur].map((c, i) => un(c, k === 'u' || (k === 'c' && i === 0))).join('');
  }
  /** Une affectation ; avec « set -a » (allexport), la variable est aussi exportée. */
  function affecter(nom, valeur) {
    affecterBrut(nom, valeur);
    if (options.autres.allexport === true && /^[A-Za-z_]\w*$/.test(nom)) exportes.add(nomDeBase(nom));
  }
  function affecterBrut(nom, valeur) {
    if (refsActives) {
      const r = refDe(nom);
      if (r && r.cible === '') { r.cible = valeur; return; } // « declare -n r » sans cible : la première valeur donnée la désigne
      const n = resoudre(nom);
      if (n !== nom) { const e = ELEM.exec(n); if (e) ecrireElem(e[1], cleDeTexte(trouverTab(e[1]), e[2]), valeur); else affecter(n, valeur); return; }
    }
    if (lectureSeule.has(nom)) throw new ErreurExec(T.script.lectureSeule(nom));
    if (nom === 'PATH') recherche.vider(); // bash oublie les chemins mémorisés dès que PATH est affectée
    if (entiers.size > 0 && entiers.has(nom)) valeur = String(calculer(valeur));
    valeur = convCasse(nom, valeur);
    if (nom === 'OPTIND') getoptsSp = 0; // une nouvelle valeur d'OPTIND recommence l'analyse, comme dans bash
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { const v = portees[i].get(nom); if (v instanceof Tab) v.m.set(v.assoc ? '0' : 0, valeur); else portees[i].set(nom, valeur); return; }
    const t = tabs.get(nom);
    if (t) { t.m.set(t.assoc ? '0' : 0, valeur); return; }
    vars.set(nom, valeur);
  }
  function supprimerVar(nom, laReference = false) {
    if (refsActives) {
      if (laReference) { // unset -n r : on retire la référence elle-même
        for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { if (portees[i].get(nom) instanceof Ref) portees[i].delete(nom); return; }
        refs.delete(nom); return;
      }
      nom = nomDeBase(nom); // unset r : on supprime la variable désignée
    }
    if (lectureSeule.has(nom)) throw new ErreurExec(T.script.lectureSeule(nom));
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { portees[i].delete(nom); return; }
    vars.delete(nom); tabs.delete(nom); exportes.delete(nom); casse.delete(nom); sansValeur.delete(nom); trace.delete(nom);
  }

  // ------------------------------------------------------------------------------------------ tableaux
  /** Le tableau visible sous ce nom, ou null (variable simple ou inconnue). */
  function trouverTab(nom) {
    if (nom === 'PIPESTATUS' || nom === 'BASH_VERSINFO') { // calculés à la demande
      const t = new Tab(false);
      (nom === 'PIPESTATUS' ? dernierPipe.map(String) : ['5', '3', '20', '1', 'release', 'x86_64-pc-linux-gnu']).forEach((x, i) => t.m.set(i, x));
      return t;
    }
    if (refsActives) nom = nomDeBase(nom);
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { const v = portees[i].get(nom); return v instanceof Tab ? v : null; }
    return tabs.get(nom) ?? null;
  }
  /** Met `tab` à la place de la variable `nom` (la plus proche : locale si elle existe, sinon globale). */
  function poserTab(nom, tab) {
    if (refsActives) nom = nomDeBase(nom);
    if (lectureSeule.has(nom)) throw new ErreurExec(T.script.lectureSeule(nom));
    for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(nom)) { portees[i].set(nom, tab); return; }
    vars.delete(nom); tabs.set(nom, tab);
  }
  /** La clé d'un indice déjà développé : un texte (associatif) ou un nombre (indexé ; négatif = depuis la fin). */
  function cleDeTexte(tab, texte, lecture = false) {
    if (tab?.assoc) return texte;
    let n = calculer(texte);
    if (n < 0) n += (tab ? tab.max() : -1) + 1;
    if (n < 0) { if (lecture) return null; throw new ErreurExec(T.script.indiceInvalide(texte)); }
    return n;
  }
  async function cleDe(tab, brut, io, lecture = false) {
    return cleDeTexte(tab, /[$`]/.test(brut) ? await developperTexteDe(analyserMotBrut(brut, true), io) : brut, lecture);
  }
  function lireElem(nom, cle, tab) {
    if (cle === null) return undefined;
    if (tab) return tab.m.get(cle);
    return cle === 0 ? lire(nom) : undefined;
  }
  function ecrireElem(nom, cle, valeur) {
    if (refsActives) nom = nomDeBase(nom);
    if (lectureSeule.has(nom)) throw new ErreurExec(T.script.lectureSeule(nom));
    let tab = trouverTab(nom);
    if (!tab) { // une variable simple devient le premier élément d'un tableau
      tab = new Tab(false);
      const sc = lire(nom);
      if (sc !== undefined) tab.m.set(0, sc);
      poserTab(nom, tab);
    }
    tab.m.set(cle, convCasse(nom, valeur)); tab.nu = false;
  }
  const calculer = (expr) => {
    try {
      return evaluerArith(expr, {
        get: (n, num, brut) => (num === undefined ? lire(n) : (() => { const t = trouverTab(n); return lireElem(n, t?.assoc ? brut : (num < 0 ? num + (t ? t.max() : -1) + 1 : num), t); })()),
        set: (n, v, num, brut) => { if (num === undefined) affecter(n, String(v)); else { const t = trouverTab(n); ecrireElem(n, t?.assoc ? brut : (num < 0 ? num + (t ? t.max() : -1) + 1 : num), String(v)); } },
      });
    } catch (e) {
      if (e instanceof ErreurArith) { const m = T.script.arith[e.code] ?? e.code; throw new ErreurExec(`${expr.trim()} : ${typeof m === 'function' ? m(e.detail) : m}`); }
      throw e;
    }
  };

  /** Une expression de `$(( ))`, `(( ))` ou `for ((;;))` : les `$var` et `$(…)` qu'elle contient sont développés avant le calcul. */
  async function calculerDev(expr, io) {
    return calculer(/[$`]/.test(expr) ? await developperTexteDe(analyserMotBrut(expr, true), io) : expr);
  }

  // ------------------------------------------------------------------------------------------ sous-shell
  function photo() {
    return { umask: h.umask.lire(), poseDebug: { ...poseDebug }, entiers: new Set(entiers), sansValeur: new Set(sansValeur), trace: new Set(trace), casse: new Map(casse), refs: new Map([...refs].map(([k, r]) => [k, new Ref(r.cible)])), vars: new Map(vars), tabs: new Map([...tabs].map(([k, v]) => [k, v.copie()])), exportes: new Set(exportes), fonctions: new Map(fonctions), alias: new Map(alias), portees: portees.map(copiePortee), params, getoptsSp, options: { ...options, shopt: { ...options.shopt }, autres: { ...options.autres } }, dossier: h.dossier(), lectureSeule: new Set(lectureSeule), pieges: new Map(pieges), pile: pileAppels.map((x) => ({ ...x })) };
  }
  function restaurer(p) {
    vars.clear(); for (const [k, v] of p.vars) vars.set(k, v);
    refs.clear(); for (const [k, v] of p.refs) refs.set(k, v);
    entiers.clear(); for (const k of p.entiers) entiers.add(k);
    sansValeur.clear(); for (const k of p.sansValeur) sansValeur.add(k);
    trace.clear(); for (const k of p.trace) trace.add(k);
    casse.clear(); for (const [k, v] of p.casse) casse.set(k, v);
    tabs.clear(); for (const [k, v] of p.tabs) tabs.set(k, v);
    exportes.clear(); for (const k of p.exportes) exportes.add(k);
    fonctions.clear(); for (const [k, v] of p.fonctions) fonctions.set(k, v);
    alias.clear(); for (const [k, v] of p.alias) alias.set(k, v);
    lectureSeule.clear(); for (const k of p.lectureSeule) lectureSeule.add(k);
    pieges.clear(); for (const [k, v] of p.pieges) pieges.set(k, v); poseDebug = p.poseDebug; h.umask.ecrire(p.umask);
    pileAppels.length = 0; for (const x of p.pile) pileAppels.push(x);
    portees = p.portees; params = p.params; options = p.options; getoptsSp = p.getoptsSp;
    h.fixerDossier(p.dossier);
  }
  /** Exécute `f` dans un sous-shell : ce qu'elle change (variables, dossier…) disparaît ensuite. `exit` ne ferme que ce sous-shell. */
  async function sousShell(f, io = null, racine = false) {
    if (++profSousShells > MAX_SOUS_SHELLS) { profSousShells--; throw new ErreurExec(T.script.recursion); }
    const p = photo(); const exitAvant = pieges.get('EXIT'); const nivAvant = niveauErr; const subAvant = niveauSub; const pidAvant = pidBash;
    if (!racine) pidBash = String(++compteurPid);
    niveauErr = racine ? 0 : nivAvant + 1; niveauSub = racine ? 0 : subAvant + 1; // ERR : un sous-shell est un niveau de plus, un script lancé par « sh » repart de zéro
    try {
      let code = 0;
      try { code = await f(); } catch (e) {
        if (e instanceof Sortie || e instanceof Retour) code = e.code;
        else if (e instanceof Rupture) code = 0;
        else if (e instanceof ErreurGlob) code = 1; // failglob : la ligne du sous-shell est abandonnée, pas celle du shell qui l'a lancé
        else if (e instanceof ErreurExec && io && !racine) { io.err(`${e.message}\n`); code = 1; } // « ${x:?} », variable non définie avec -u… : seul le sous-shell s'arrête
        else throw e;
      }
      const sortie = pieges.get('EXIT'); // un piège EXIT posé DANS le sous-shell s'exécute quand il se termine
      if (io && !racine && sortie && sortie !== exitAvant) {
        pieges.delete('EXIT'); vars.set('?', String(code));
        try { await executerTexte(sortie, io); } catch (e) { if (e instanceof Sortie) code = e.code; else throw e; }
      }
      return code;
    } finally {
      profSousShells--; niveauErr = nivAvant; niveauSub = subAvant; pidBash = pidAvant; restaurer(p);
      if (niveauSub === 0 && signauxEnAttente.length > 0) for (const q of signauxEnAttente.splice(0)) await livrerSignal(q.sig, { io: q.io });
    }
  }

  // ------------------------------------------------------------------------------------------ contrôle
  async function verifier() {
    if (interrompu) throw new Interruption();
    controlerDelais();
    if (delais.length > 0) await livrerSignauxDeDelai();
    if (++pas > MAX_PAS) throw new ErreurExec(T.script.tropLong);
    if (pas % 200 === 0) { await new Promise((ok) => setTimeout(ok, 0)); if (interrompu) throw new Interruption(); }
  }
  /** Si une échéance de `timeout` est passée, abandonne tout jusqu'à lui (le plus extérieur d'abord). */
  function controlerDelais() {
    if (delais.length === 0) return;
    const maintenant = Date.now();
    for (const d of delais) {
      if (maintenant < d.fin) continue;
      if (!d.signale) {
        d.signale = true; d.surSignal?.(d.sig);
        const action = pieges.get(NOMS_SIGNAUX.get(d.sig));
        // une commande qui n'est pas un shell, un signal sans piège (action par défaut) ou KILL : elle s'arrête tout de suite ; un script avec « trap '' SIG » continue, avec un piège il l'exécute
        if (!d.coque || d.sig === 9 || (action === undefined && !SIGNAUX_IGNORES.has(d.sig))) throw new Delai(d);
        if (action !== undefined && action !== '') d.pendant = true;
        d.finKill = d.kill > 0 ? maintenant + d.kill * 1000 : Infinity;
      }
      if (maintenant >= d.finKill) { d.tue = true; d.surSignal?.(9); throw new Delai(d); }
    }
  }
  /** Après un signal de `timeout` à un script qui a un piège pour ce signal : la commande en cours s'arrête (comme `sleep`) puis le piège s'exécute. */
  async function livrerSignauxDeDelai() { for (const d of delais) if (d.pendant) { d.pendant = false; await livrerSignal(d.sig, { io: d.io }); } }
  const attendre = async (ms) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (interrompu) throw new Interruption(); controlerDelais(); if (delais.some((d) => d.pendant)) return; /* tué par le signal : le piège passe d'abord */ await new Promise((ok) => setTimeout(ok, Math.min(50, Math.max(1, fin - Date.now())))); } };

  // ---------------------------------------------------------------------------------------- développements
  function sansFinDeLigne(t) { return t.replace(/\n+$/, ''); }

  /** `$(< fichier)` : un seul « < » et aucune commande, comme `$(cat fichier)` en plus rapide. */
  const estLectureSeule = (ast) => {
    const c = ast?.t === 'seq' && ast.cmds.length === 1 ? ast.cmds[0] : null;
    return c?.t === 'simple' && c.affectations.length === 0 && c.mots.length === 0 && c.redirs.length === 1 && c.redirs[0].op === '<' && (c.redirs[0].fd ?? 0) === 0;
  };
  async function substitution(ast, io) {
    if (estLectureSeule(ast)) { // on la traite comme `command cat < fichier`
      const mot = (s) => [{ t: 'lit', s, q: 'n' }];
      const c = ast.cmds[0];
      const cible = await developperTexteDe(c.redirs[0].cible ?? [], io);
      if (cible !== DEV_NULL && h.existe(h.chemin(cible)) && h.type(h.chemin(cible)) === 'dossier') { // un dossier : l'erreur est dite mais le code reste 0, comme bash
        io.err(`${T.erreurs.estDossier('', cible).replace(/^ ?: ?/, '')}\n`); vars.set('?', '0'); codeSub = 0; return '';
      }
      ast = { ...ast, cmds: [{ ...c, mots: [mot('command'), mot('cat')] }] };
    }
    let tampon = '';
    const io2 = { entree: io.entree, out: (s) => { tampon += s; }, err: io.err, tty: false, fds: io.fds, orig: io.orig };
    const code = await sousShell(() => exec(ast, io2), io2);
    vars.set('?', String(code)); codeSub = code;
    return sansFinDeLigne(tampon);
  }

  // ------------------------------------------------------------------------------------------ substitution de processus
  const fantomesOuverts = []; // { chemin, ast } : « <(…) » et « >(…) » créés par la commande en cours, libérés à sa fin
  /** « <(cmd) » : cmd s'exécute tout de suite, sa sortie devient le contenu d'un fichier /dev/fd/N ; « >(cmd) » : un fichier à écrire, lu par cmd après la commande. */
  async function procSubstitution(part, io) {
    let octets = new Uint8Array();
    if (part.sens === '<') {
      let tampon = '';
      const io2 = { entree: { texte: '', pos: 0 }, out: (s) => { tampon += s; }, err: io.err, tty: false, fds: io.fds, orig: io.orig };
      const avant = vars.get('?');
      await sousShell(() => exec(part.ast, io2), io2);
      if (avant !== undefined) vars.set('?', avant);
      octets = new TextEncoder().encode(tampon);
    }
    const chemin = h.creerFantome ? h.creerFantome(octets) : null;
    if (chemin === null) throw new ErreurExec(T.script.procTrop);
    fantomesOuverts.push({ chemin, ast: part.sens === '>' ? part.ast : null });
    return chemin;
  }
  /** La commande est finie : les fichiers fantômes qu'elle a ouverts sont libérés ; ceux de « >(cmd) » nourrissent leur commande (sa sortie va où va celle de la commande). */
  async function fermerFantomes(marque, io) {
    const lot = fantomesOuverts.splice(marque).map((f) => ({ ast: f.ast, octets: h.fermerFantome(f.chemin) })); // tous libérés d'abord, dans l'ordre de création
    for (const f of lot) {
      if (!f.ast) continue;
      const lu = decoderBrut(f.octets);
      const io2 = { entree: { texte: lu.binaire ? '' : lu.texte, pos: 0 }, out: io.out, err: io.err, tty: false };
      await sousShell(() => exec(f.ast, io2), io2);
    }
  }

  const motif = (texte, ci = false) => globVersRegex(texte, shoptOn('extglob'), ci && shoptOn('nocasematch')); // nocasematch ne joue que pour « ${v/motif/…} », pas pour # ni %
  function retirerPrefixe(v, m, long) {
    const re = motif(m);
    if (long) { for (let k = v.length; k >= 0; k--) if (re.test(v.slice(0, k))) return v.slice(k); } else { for (let k = 0; k <= v.length; k++) if (re.test(v.slice(0, k))) return v.slice(k); }
    return v;
  }
  function retirerSuffixe(v, m, long) {
    const re = motif(m);
    if (long) { for (let k = 0; k <= v.length; k++) if (re.test(v.slice(k))) return v.slice(0, k); } else { for (let k = v.length; k >= 0; k--) if (re.test(v.slice(k))) return v.slice(0, k); }
    return v;
  }
  /** Le texte qui remplace une occurrence : « & » est le texte reconnu (patsub_replacement), « \\& » et « \\\\ » sont littéraux. */
  function remplacementPour(rempl, trouve) {
    if (!shoptOn('patsub_replacement') || !/[&\\]/.test(rempl)) return rempl;
    let t = '';
    for (let k = 0; k < rempl.length; k++) {
      const c = rempl[k];
      if (c === '\\' && (rempl[k + 1] === '&' || rempl[k + 1] === '\\')) t += rempl[++k]; else if (c === '&') t += trouve; else t += c;
    }
    return t;
  }
  function remplacerMotif(v, m, rempl, tout, ancre) {
    if (m === '') return v;
    const re = motif(m, true);
    const n = v.length; let sortie = ''; let i = 0; let fait = false;
    // Chaque position essaie jusqu'à n morceaux : sur un texte de plusieurs milliers de caractères, cela se compte en milliards d'opérations
    // (audit du 10 décembre 2026) ; au-delà du budget la substitution est arrêtée avec un message plutôt que de geler la page.
    let travail = 0;
    while (i <= n) {
      if (fait && !tout) break;
      if (ancre === '#' && i > 0) break;
      let trouve = -1;
      for (let k = n; k > i; k--) { if ((ancre !== '%' || k === n) && (travail += k - i) > 300_000_000) throw new ErreurExec(T.script.substitutionTropLongue); if ((ancre !== '%' || k === n) && re.test(v.slice(i, k))) { trouve = k; break; } }
      if (trouve > i) { sortie += remplacementPour(rempl, v.slice(i, trouve)); i = trouve; fait = true; if (ancre) break; } else { if (i < n) sortie += v[i]; i++; }
    }
    return fait ? sortie + (i < n ? v.slice(i) : '') : v;
  }

  /** Les opérations qui agissent sur un texte (retrait de préfixe / suffixe, remplacement, majuscules) : pour une variable et pour chaque élément d'un tableau. */
  async function opChaine(mod, v, io, dq) {
    switch (mod.op) {
      case 'prefixe': return retirerPrefixe(v, await patternDe(mod.arg, io), mod.long);
      case 'suffixe': return retirerSuffixe(v, await patternDe(mod.arg, io), mod.long);
      case 'remplace': return remplacerMotif(v, await patternDe(mod.motif, io), await texteRemplacement(mod.rempl, io), mod.tout, mod.ancre);
      case 'transfo': return transfoSimple(mod.c, v);
      case 'casse': {
        const t = [...v];
        const f = (c) => (mod.haut ? c.toUpperCase() : c.toLowerCase());
        return mod.tout ? t.map(f).join('') : (t.length ? f(t[0]) + t.slice(1).join('') : '');
      }
      default: return v;
    }
  }

  /** ${v@P} : le texte développé comme une invite (\u utilisateur, \h machine, \w dossier, \t heure…). */
  function inviteDe(texte) {
    const maintenant = h.maintenant ? new Date(h.maintenant()) : new Date();
    const cwd = h.dossier()[0]; const home = vars.get('HOME');
    const court = !home || home.length < 2 ? cwd : cwd === home ? '~' : cwd.startsWith(`${home}/`) ? `~${cwd.slice(home.length)}` : cwd; // comme bash : un HOME d'un seul caractère (« / ») n'est pas abrégé
    const date = (f) => formaterDate(maintenant, f, { langue: 'en' });
    return texte.replace(/\\(?:([0-7]{3})|(.))/gs, (tout, oct, c) => {
      if (oct) return String.fromCharCode(parseInt(oct, 8));
      switch (c) {
        case 'a': return '\u0007'; case 'e': return '\u001b'; case 'n': return '\n'; case 'r': return '\r'; case '\\': return '\\';
        case 'u': return vars.get('USER') ?? 'user'; case 'h': return (vars.get('HOSTNAME') ?? 'baydeck').split('.')[0]; case 'H': return vars.get('HOSTNAME') ?? 'baydeck';
        case 'w': return court; case 'W': return court === '/' || court === '~' ? court : court.slice(court.lastIndexOf('/') + 1);
        case '$': return '$'; case 's': return 'bash'; case 'v': return '5.3'; case 'V': return '5.3.20';
        case 't': return date('%H:%M:%S'); case 'T': return date('%I:%M:%S'); case '@': return date('%I:%M %p'); case 'A': return date('%H:%M'); case 'd': return date('%a %b %d');
        case '!': case '#': return '1'; case 'j': return String(jobs.size); case 'l': return 'tty'; case '[': case ']': return '';
        default: return tout;
      }
    });
  }
  /** Les transformations ${v@U} ${v@u} ${v@L} ${v@Q} ${v@E} ${v@P} d'un texte (K et k : comme Q pour une variable simple). */
  function transfoSimple(c, v) {
    switch (c) {
      case 'Q': case 'K': case 'k': return citerSimple(v);
      case 'E': return echappements(v, { arret: false }).texte;
      case 'P': return inviteDe(v);
      case 'U': return v.toUpperCase();
      case 'L': return v.toLowerCase();
      case 'u': { const t = [...v]; return t.length ? t[0].toUpperCase() + t.slice(1).join('') : ''; }
      default: return v;
    }
  }
  /** Les attributs d'une variable, dans l'ordre de bash (a A i n r x) : ce que montre ${v@a}. */
  function drapeauxDe(nom) {
    const t = trouverTab(nom);
    return `${t ? (t.assoc ? 'A' : 'a') : ''}${entiers.has(nom) ? 'i' : ''}${refsActives && refDe(nom) ? 'n' : ''}${lectureSeule.has(nom) ? 'r' : ''}${trace.has(nom) ? 't' : ''}${exportes.has(nom) ? 'x' : ''}${casse.get(nom) ?? ''}`;
  }
  /** ${v@A} : la commande qui recrée la variable (« x='5' », « declare -i n='3' », « declare -a a=([0]="1") »). `tout` : le tableau entier. */
  function affectationDe(nom, valeur, tout) {
    const t = trouverTab(nom); const f = drapeauxDe(nom);
    if (tout && t) return decrireTab(nom, t).slice(0, -1);
    if (valeur === undefined || (valeur === '' && entiers.has(nom))) return f ? `declare -${f} ${nom}` : ''; // « declare -i n » sans valeur : rien à recréer
    return `${f ? `declare -${f} ` : ''}${nom}=${citerSimple(valeur)}`;
  }
  /** Les noms de toutes les variables que voit le shell (globales, locales, tableaux, références). */
  function nomsVisibles() {
    const n = new Set([...vars.keys(), ...tabs.keys(), ...refs.keys()]);
    for (const p of portees) for (const k of p.keys()) n.add(k);
    return [...n].filter((k) => /^[A-Za-z_]\w*$/.test(k)).sort();
  }

  /** « ${a[@]} », « ${a[*]} », « ${#a[@]} », « ${!a[@]} », « ${a[@]:1:2} », « ${a[@]/x/y} » : tous les éléments. */
  async function valeurTousElements(part, io) {
    const { nom, mod } = part;
    const dq = part.q === 'd';
    const tab = trouverTab(nom);
    let cles; let vals;
    if (tab) { cles = tab.cles(); vals = cles.map((k) => tab.m.get(k)); } else { const v = lire(nom); vals = v === undefined ? [] : [v]; cles = vals.length ? [0] : []; }
    const rendre = (liste) => (dq && part.idx === '@' ? { at: liste } : { s: liste.join(dq && part.idx === '*' ? (lire('IFS') ?? ' ')[0] ?? '' : ' ') });
    if (mod === null) return rendre(vals);
    const arg = (a) => developperTexteDe(analyserMotBrut(a, dq), io);
    switch (mod.op) {
      case 'longueur': return { s: String(vals.length) };
      case 'cles': return rendre(cles.map(String));
      case 'defaut': case 'affecte': return vals.length === 0 ? { s: await arg(mod.arg) } : rendre(vals);
      case 'alt': return vals.length === 0 ? { s: '' } : { s: await arg(mod.arg) };
      case 'erreur': if (vals.length === 0) throw new ErreurExec(T.script.parametreVide(nom, await arg(mod.arg))); return rendre(vals);
      case 'sous': {
        let off = calculer(await arg(mod.off)); const len = mod.len === null ? null : calculer(await arg(mod.len));
        let paires = cles.map((k, n) => [k, vals[n]]);
        if (tab && !tab.assoc) { if (off < 0) off = Math.max(0, off + tab.max() + 1); paires = paires.filter(([k]) => k >= off); } else { if (off < 0) off = Math.max(0, off + paires.length); paires = paires.slice(off); }
        if (len !== null && len < 0) throw new ErreurExec(T.script.sousNegative(len));
        if (len !== null) paires = paires.slice(0, len);
        return rendre(paires.map((x) => x[1]));
      }
      case 'transfo': {
        const c = mod.c;
        if (c === 'A') return { s: tab || vals.length ? affectationDe(nom, tab ? undefined : vals[0], true) : '' };
        if (c === 'a') return rendre(vals.map(() => drapeauxDe(nom)));
        if (c === 'K') { const g = (k, x) => `${k} "${echapperDq(x)}"`; return { s: cles.map((k, n) => g(k, vals[n])).join(' ') + (tab?.assoc ? ' ' : '') }; }
        if (c === 'k') { const mots = cles.flatMap((k, n) => [String(k), vals[n]]); return dq && part.idx === '@' ? { at: mots } : { s: mots.join(' ') }; }
        return rendre(vals.map((v) => transfoSimple(c, v)));
      }
      default: { const sortie = []; for (const v of vals) sortie.push(await opChaine(mod, v, io, dq)); return rendre(sortie); }
    }
  }

  /** La valeur d'une partie « variable » : { s } (texte) ou { at: liste } pour « $@ ». */
  async function valeurVar(part, io) {
    const { nom, mod } = part;
    const dq = part.q === 'd';
    if (part.idx === '@' || part.idx === '*') return valeurTousElements(part, io);
    const arg = (a) => developperTexteDe(analyserMotBrut(a, dq), io);
    const operande = async (a) => (dq ? { s: await arg(a) } : { segs: (await segments(analyserMotBrut(a, false), io)).map((x) => (x.at || x.prot ? x : { ...x, div: true })) });
    let v;
    let cleElem = null;
    if (part.idx !== undefined) {
      const tab = trouverTab(nom);
      cleElem = await cleDe(tab, part.idx, io, true);
      if (cleElem === null) io.err(`${T.script.indiceInvalide(nom)}\n`);
      v = lireElem(nom, cleElem, tab);
    } else v = lire(nom);
    if (mod === null) {
      if (nom === '@') return dq ? { at: [...params.args] } : { s: params.args.join(' ') };
      if (nom === '*') return { s: params.args.join(dq ? (lire('IFS') ?? ' ')[0] ?? '' : ' ') };
      if (v === undefined && options.u && /^[A-Za-z_]/.test(nom)) throw new ErreurExec(T.script.nonLie(nom));
      return { s: v ?? '' };
    }
    switch (mod.op) {
      case 'longueur': return { s: String([...(v ?? '')].length) };
      case 'indirect': { const r = refsActives && part.idx === undefined ? refDe(nom) : null; if (r) return { s: r.cible }; const c = lire(v ?? ''); return { s: c ?? '' }; } // ${!r} d'une référence : le nom désigné
      // Sans guillemets autour du ${…}, le mot par défaut garde ses propres guillemets : « ${v:-'a  b'} » reste un seul mot (comme bash)
      case 'defaut': return v === undefined || (mod.deuxPoints && v === '') ? operande(mod.arg) : { s: v };
      case 'affecte': {
        if (v === undefined || (mod.deuxPoints && v === '')) {
          const d = await arg(mod.arg);
          if (cleElem !== null) ecrireElem(nom, cleElem, d); else if (part.idx !== undefined) { /* indice invalide : rien */ } else if (/^[A-Za-z_]/.test(nom)) affecter(nom, d);
          return { s: d }; // bash assigne, puis découpe la valeur affectée (les guillemets de l'opérande n'y sont plus)
        }
        return { s: v };
      }
      case 'alt': return v === undefined || (mod.deuxPoints && v === '') ? { s: '' } : operande(mod.arg);
      case 'erreur': {
        if (v === undefined || (mod.deuxPoints && v === '')) throw new ErreurExec(T.script.parametreVide(nom, await arg(mod.arg)));
        return { s: v };
      }
      case 'prefixe': case 'suffixe': case 'remplace': case 'casse': return { s: await opChaine(mod, v ?? '', io, dq) };
      case 'nomsPrefixe': { const noms = nomsVisibles().filter((k) => k.startsWith(nom)); return dq && mod.at ? { at: noms } : { s: noms.join(dq ? (lire('IFS') ?? ' ')[0] ?? '' : ' ') }; }
      case 'transfo': {
        if (nom === '@' || nom === '*') { const l = params.args.map((x) => transfoSimple(mod.c, x)); return dq && nom === '@' ? { at: l } : { s: l.join(dq ? (lire('IFS') ?? ' ')[0] ?? '' : ' ') }; }
        if (mod.c === 'A') return { s: affectationDe(nom, v, false) };
        if (mod.c === 'a') return { s: drapeauxDe(nom) };
        return { s: v === undefined ? '' : transfoSimple(mod.c, v) };
      }
      case 'sous': {
        const off = calculer(await arg(mod.off)); const len = mod.len === null ? null : calculer(await arg(mod.len));
        if (nom === '@' || nom === '*') {
          const liste = [off === 0 ? params.nom : undefined, ...params.args].filter((x) => x !== undefined);
          const d = off === 0 ? 0 : off > 0 ? off - 1 : Math.max(0, params.args.length + off);
          const base = off === 0 ? liste : params.args;
          const part2 = base.slice(off === 0 ? 0 : d, len === null ? undefined : (off === 0 ? 0 : d) + len);
          return dq && nom === '@' ? { at: part2 } : { s: part2.join(' ') };
        }
        const t = [...(v ?? '')];
        const d = off < 0 ? Math.max(0, t.length + off) : off;
        const f = len === null ? t.length : len < 0 ? t.length + len : d + len;
        return { s: t.slice(d, Math.max(d, f)).join('') };
      }
      default: return { s: v ?? '' };
    }
  }

  /** Un motif (texte avec « \x » pour les signes littéraux) à partir d'un texte brut d'opérande. */
  async function patternDe(brut, io) { return texteMotif(analyserMotBrut(brut, false), io); }

  /** Les segments d'un mot développé : { s, prot (ni découpe ni joker), div (à découper) } ou { at: liste }. */
  async function segments(mot, io) {
    const segs = [];
    for (let k = 0; k < mot.length; k++) {
      const part = mot[k];
      if (part.t === 'lit') {
        let s = part.s;
        if (k === 0 && part.q === 'n' && (s === '~' || s.startsWith('~/'))) { segs.push({ s: vars.get('HOME') ?? '/', prot: true, div: false }); s = s.slice(1); }
        if (s !== '' || part.q !== 'n') segs.push({ s, prot: part.q !== 'n', div: false });
      } else if (part.t === 'var') {
        const r = await valeurVar(part, io);
        if (r.at) segs.push({ at: r.at }); else if (r.segs) segs.push(...r.segs); else segs.push({ s: r.s, prot: part.q === 'd', div: part.q === 'n' });
      } else if (part.t === 'proc') {
        const chemin = await procSubstitution(part, io);
        segs.push({ s: chemin, prot: true, div: false });
      } else if (part.t === 'sub') segs.push({ s: await substitution(part.ast, io), prot: part.q === 'd', div: part.q === 'n' });
      else segs.push({ s: String(await calculerDev(part.expr, io)), prot: part.q === 'd', div: part.q === 'n' });
    }
    return segs;
  }

  async function developperTexteDe(mot, io) {
    return (await segments(mot, io)).map((x) => (x.at ? x.at.join(' ') : x.s)).join('');
  }
  /** Le remplacement de « ${v/motif/…} » développé comme un mot sans guillemets (les guillemets s'enlèvent) ; avec patsub_replacement, les « & » et « \\ » protégés sont mis à l'abri. */
  async function texteRemplacement(brut, io) {
    const segs = await segments(analyserMotBrut(brut, false), io);
    const abri = shoptOn('patsub_replacement');
    return segs.map((x) => (x.at ? x.at.join(' ') : (abri && x.prot ? x.s.replace(/[\\&]/g, '\\$&') : x.s))).join('');
  }
  async function texteMotif(mot, io) {
    return (await segments(mot, io)).map((x) => (x.at ? x.at.join(' ') : (x.prot ? x.s.replace(/[\\*?[\]()|@+!]/g, '\\$&') : x.s))).join('');
  }

  /** « {a,b} » et « {1..3} » dans les morceaux sans guillemets d'un mot. */
  function accolades(texte) {
    const resultat = [];
    const parcourir = (s) => {
      if (resultat.length > MAX_ACCOLADES) return;
      let i = s.indexOf('{');
      while (i >= 0) {
        let prof = 0; let j = i; const virgules = [];
        for (; j < s.length; j++) {
          if (s[j] === '{') prof++;
          else if (s[j] === '}') { prof--; if (prof === 0) break; } else if (s[j] === ',' && prof === 1) virgules.push(j);
        }
        if (j < s.length && prof === 0) {
          const dedans = s.slice(i + 1, j); let alts = null;
          if (virgules.length > 0) { alts = []; let d = i + 1; for (const v of virgules) { alts.push(s.slice(d, v)); d = v + 1; } alts.push(s.slice(d, j)); }
          else {
            const m = /^(-?\d+|[a-zA-Z])\.\.(-?\d+|[a-zA-Z])(?:\.\.(-?\d+))?$/.exec(dedans);
            if (m) {
              alts = [];
              if (/\d/.test(m[1]) && /\d/.test(m[2])) {
                const a = Number(m[1]); const b = Number(m[2]); const pasN = Math.max(1, Math.abs(Number(m[3] ?? 1)));
                const large = /^-?0\d/.test(m[1]) || /^-?0\d/.test(m[2]) ? Math.max(m[1].length, m[2].length) : 0;
                for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? pasN : -pasN) { alts.push(large ? String(x).padStart(large, '0') : String(x)); if (alts.length > MAX_ACCOLADES) break; }
              } else if (!/\d/.test(m[1]) && !/\d/.test(m[2])) {
                const a = m[1].charCodeAt(0); const b = m[2].charCodeAt(0);
                for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? 1 : -1) alts.push(String.fromCharCode(x));
              } else alts = null;
            }
          }
          if (alts) { for (const a of alts) parcourir(s.slice(0, i) + a + s.slice(j + 1)); return; }
        }
        i = s.indexOf('{', i + 1);
      }
      resultat.push(s);
    };
    parcourir(texte);
    return resultat;
  }
  function motsAccolades(mot) {
    if (!setoOn('braceexpand')) return [mot]; // « set +B »
    if (!mot.some((p) => p.t === 'lit' && p.q === 'n' && p.s.includes('{'))) return [mot];
    let sortie = [[]];
    for (const p of mot) {
      const variantes = p.t === 'lit' && p.q === 'n' && p.s.includes('{') ? accolades(p.s).map((s) => ({ t: 'lit', s, q: 'n' })) : [p];
      sortie = sortie.flatMap((m) => variantes.map((v) => [...m, v]));
      if (sortie.length > MAX_ACCOLADES) break;
    }
    return sortie;
  }

  /** Quels caractères d'un champ jouent le rôle de joker : « * ? [ », et avec extglob les groupes « @(…) » entiers. */
  function masqueGlob(ch) {
    const m = ch.map((x) => x.glob && '*?['.includes(x.c));
    if (!shoptOn('extglob')) return m;
    for (let i = 0; i < ch.length - 1; i++) {
      if (!ch[i].glob || !'@?*+!'.includes(ch[i].c) || ch[i + 1].c !== '(' || !ch[i + 1].glob) continue;
      let prof = 0; let j = i + 1;
      for (; j < ch.length; j++) { if (!ch[j].glob) continue; if (ch[j].c === '(') prof++; else if (ch[j].c === ')' && --prof === 0) break; }
      if (j < ch.length) for (let k = i; k <= j; k++) if (ch[k].glob) m[k] = true;
    }
    return m;
  }
  /** Développe un mot en une liste de champs : accolades, variables, découpage, jokers. */
  async function developperMot(mot, io) {
    const sortie = [];
    for (const m of motsAccolades(mot)) {
      const segs = await segments(m, io);
      const ifs = lire('IFS') ?? ' \t\n';
      const champs = []; let cur = null;
      const ajouter = (c, glob) => { (cur ??= []).push({ c, glob }); };
      const finChamp = () => { if (cur !== null) { champs.push(cur); cur = null; } };
      for (const seg of segs) {
        if (seg.at) {
          if (seg.at.length === 0) continue;
          seg.at.forEach((x, k) => { if (k > 0) finChamp(); cur ??= []; for (const c of x) cur.push({ c, glob: false }); });
          continue;
        }
        if (seg.prot) { cur ??= []; for (const c of seg.s) cur.push({ c, glob: false }); continue; }
        if (!seg.div) { for (const c of seg.s) ajouter(c, true); continue; }
        for (const c of seg.s) {
          if (ifs.includes(c)) { if (/\s/.test(c)) finChamp(); else { champs.push(cur ?? []); cur = null; } } else ajouter(c, true);
        }
      }
      finChamp();
      for (const ch of champs) {
        const texte = ch.map((x) => x.c).join('');
        const masque = options.f ? [] : masqueGlob(ch);
        if (masque.some(Boolean)) {
          const trouves = h.glob(texte, masque, { ext: shoptOn('extglob'), dotglob: shoptOn('dotglob'), globstar: shoptOn('globstar'), nocase: shoptOn('nocaseglob') });
          if (trouves.length > 0) sortie.push(...trouves);
          else if (shoptOn('failglob')) { io.err(`${T.erreurs.pasDeCorrespondance(texte)}\n`); throw new ErreurGlob(texte); }
          else if (!shoptOn('nullglob')) sortie.push(texte);
        } else sortie.push(texte);
      }
    }
    return sortie;
  }
  async function developperMots(mots, io) { const sortie = []; for (const m of mots) sortie.push(...await developperMot(m, io)); return sortie; }

  // ------------------------------------------------------------------------------------------ redirections
  const DEV_NULL = '/dev/null';
  /**
   * Les descripteurs. Chaque « cible » de sortie est { k: 'f', f } (une fonction d'écriture : le terminal, un tube…), { k: 'fichier', … } (écrit à la fin de la commande, ou après chaque
   * commande pour un fichier ouvert par `exec`) ou { k: 'null' }. `io.fds` : les descripteurs 3 à 9 et plus, { sortie, entree } ; les 0, 1 et 2 restent `io.entree`, `io.out` et `io.err`
   * (la fonction porte alors sa cible dans `.cible`).
   */
  const coprocFds = new Map(); // les descripteurs des coproc (valables partout, comme ceux d'un processus) : n → { sortie, entree }
  const coprocs = new Set(); // les coproc pas encore terminés
  const persistants = new Set(); // les fichiers ouverts par « exec 3>f » : leur contenu est écrit après chaque commande
  let ioPersistant = null; // ce que « exec > f » a changé pour le terminal : il dure d'une ligne à l'autre
  const outRacine = (s) => racinePousser('sortie', s);
  const errRacine = (s) => racinePousser('erreur', s);
  let racinePousser = () => {};
  const cibleDe = (f, secours) => f?.cible ?? { k: 'f', f: f ?? secours };
  const ecrireCible = (cible, s) => {
    if (cible.k === 'null') return;
    if (cible.k === 'ferme') { ecritureFermee = true; return; }
    if (cible.k === 'fichier') { cible.tampon += s; return; }
    cible.f(s);
  };
  let ecritureFermee = false; // une commande a écrit sur une sortie fermée (« echo a >&- ») : « write error: Bad file descriptor »
  const erreurFd = (n) => new ErreurExec(`${n}: ${T.script.descripteurInvalide}`);
  /** Le texte d'une redirection qui échoue, comme bash : « a/b: No such file or directory ». */
  function messageRedirection(e, arg) {
    if (e instanceof ErreurDisque) {
      const f = { introuvable: 'introuvable', existe: 'existe', dossier: 'estDossier', fichier: 'pasDossier', refuse: 'refuse' }[e.code];
      if (f) return T.erreurs[f]('', arg).replace(/^ ?: ?/, '');
      return T.erreurs.redirection(h.texteErreurDisque(e));
    }
    return T.erreurs.redirection(String(e?.message ?? e));
  }
  async function viderFichier(d) {
    if (d.tampon === '' && d.vide) return;
    const existe = h.existe(d.chemin) && h.type(d.chemin) === 'fichier';
    if (h.existe(d.chemin) && h.type(d.chemin) === 'dossier') throw new ErreurDisque('dossier', d.chemin, { chemin: d.chemin });
    const existant = existe && (d.ajout || d.rw) ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(h.lireOctets(d.chemin)) : ''; // ignoreBOM : le BOM du fichier reste
    let contenu;
    if (d.rw) {
      const pos = d.lien ? d.lien.pos : d.pos ?? 0;
      contenu = existant.slice(0, pos) + d.tampon + existant.slice(pos + d.tampon.length);
      if (d.lien) { d.lien.pos = pos + d.tampon.length; d.lien.texte = contenu; } else d.pos = pos + d.tampon.length;
    } else contenu = existant + d.tampon;
    await h.disque.ecrire(d.chemin, contenu, { creerParents: false });
    d.tampon = ''; d.ajout = true; d.vide = true;
  }
  async function viderPersistants() {
    for (const d of persistants) { try { await viderFichier(d); } catch { /* le fichier a disparu : rien à écrire */ } }
  }
  async function redirections(redirs, io, persister = false) {
    const cib = { 1: cibleDe(io.out), 2: cibleDe(io.err) };
    const fds = new Map([...coprocFds, ...(io.fds ?? [])]);
    const fermerFd = (n) => { fds.delete(n); fermerFdCoproc(n); };
    let entree = io.entree;
    const fichiers = new Map();
    const echecs = [];
    const getSortie = (n) => (n === 1 || n === 2 ? cib[n] : fds.get(n)?.sortie ?? null);
    const getEntree = (n) => (n === 0 ? entree : fds.get(n)?.entree ?? null);
    const existeFd = (n) => n <= 2 || fds.has(n);
    const poser = (n, sortie, ent) => {
      if (n === 0) { entree = ent ?? { texte: '', pos: 0 }; if (sortie) fds.delete(0); return; }
      if (n === 1 || n === 2) { cib[n] = sortie ?? { k: 'null' }; return; }
      fds.set(n, { sortie, entree: ent });
    };
    const dest = async (texte, ajout, forcer = false, rw = false) => {
      if (texte === DEV_NULL) return { k: 'null' };
      const fd = /^\/(?:dev|proc\/self)\/fd\/(\d+)$/.exec(texte);
      if (fd && getSortie(Number(fd[1]))) return getSortie(Number(fd[1]));
      if (texte === '/dev/tty') return { k: 'f', f: (io.orig ?? { out: io.out }).out };
      // « set -C » : « > » et « &> » n'écrasent pas un fichier ordinaire existant (« >| » le permet, « >> » aussi)
      if (!ajout && !forcer && !rw && setoOn('noclobber') && texte !== '/dev/stdout' && texte !== '/dev/stderr' && !fichiers.has(h.chemin(texte)) && h.existe(h.chemin(texte)) && h.type(h.chemin(texte)) === 'fichier') {
        throw new ErreurExec(`${texte}: cannot overwrite existing file`);
      }
      if (texte === '/dev/stdout') return cib[1];
      if (texte === '/dev/stderr') return cib[2];
      const c = h.chemin(texte);
      let d = fichiers.get(c);
      if (!d) { d = { k: 'fichier', chemin: c, arg: texte, ajout: ajout || rw, rw, pos: 0, tampon: '' }; fichiers.set(c, d); }
      return d;
    };
    const lireEntree = (texte) => {
      if (texte === DEV_NULL) return { texte: '', pos: 0 };
      const fd = /^\/(?:dev|proc\/self)\/fd\/(\d+)$/.exec(texte);
      if (fd && getEntree(Number(fd[1]))) return getEntree(Number(fd[1]));
      if (texte === '/dev/stdin') return entree ?? { texte: '', pos: 0 };
      const c = h.chemin(texte);
      if (!h.existe(c) || h.type(c) === 'dossier') { throw new ErreurExec(h.type(c) === 'dossier' ? T.erreurs.estDossier('', texte).replace(/^ ?: ?/, '') : T.erreurs.introuvable('', texte).replace(/^ ?: ?/, '')); }
      const octets = h.lireOctets(c); const lu = decoderBrut(octets);
      if (lu.binaire) throw new ErreurExec(T.erreurs.binaire('', texte).replace(/^ ?: ?/, ''));
      return { texte: lu.texte, pos: 0, taille: octets.length }; // `taille` : la commande sait que c'est un fichier (largeur des colonnes de `wc`)
    };
    for (const r of redirs) {
      const texte = r.cible === null || r.cible === undefined ? '' : await developperTexteDe(r.cible, io);
      let fd = r.fd;
      let nouveauVar = null;
      if (r.varfd) {
        if ((r.op === '>&' || r.op === '<&') && texte === '-') { fd = Number(lireNomIndexe(r.varfd)); if (!Number.isInteger(fd)) throw new ErreurExec(`${r.varfd}: ${T.script.redirectionAmbigue}`); }
        else { fd = 10; while (fds.has(fd)) fd++; nouveauVar = [r.varfd, String(fd)]; }
      }
      if (r.op === '<<' || r.op === '<<-') { poser(fd, null, { texte: await developperTexteDe(r.corps ?? [], io), pos: 0 }); }
      else if (r.op === '<<<') poser(fd, null, { texte: `${texte}\n`, pos: 0 });
      else if (r.op === '<') poser(fd, null, lireEntree(texte));
      else if (r.op === '<>') {
        const d = await dest(texte, false, true, true);
        if (d.k === 'fichier') { const c = d.chemin; if (!h.existe(c)) await h.disque.ecrire(c, '', { creerParents: false }); }
        const lu = d.k === 'fichier' ? lireEntree(texte) : { texte: '', pos: 0 };
        if (d.k === 'fichier') d.lien = lu; // la lecture et l'écriture partagent la même position
        poser(fd, d, lu);
      } else if (r.op === '<&' || r.op === '>&') {
        const m = /^(\d+)(-?)$/.exec(texte);
        if (texte === '-') { if (fd === 0) entree = null; else if (fd === 1) cib[fd] = { k: 'ferme' }; else if (fd === 2) cib[fd] = { k: 'null' }; else fermerFd(fd); }
        else if (m) {
          const src = Number(m[1]);
          if (!existeFd(src) && !(src === 0)) throw erreurFd(src);
          const e = getEntree(src); const s = getSortie(src);
          if (src > 2 && e === null && s === null) throw erreurFd(src);
          if (e?.coproc) await materialiser(e); // la lecture d'un coproc : sa commande tourne d'abord sur ce qu'on lui a écrit
          if (fd === 0) entree = e ?? entree; else if (fd === 1 || fd === 2) cib[fd] = s ?? cib[fd]; else fds.set(fd, { sortie: s, entree: e });
          if (m[2] === '-') { if (src === 0) entree = null; else if (src === 1) cib[src] = { k: 'ferme' }; else if (src === 2) cib[src] = { k: 'null' }; else fermerFd(src); }
        } else if (r.op === '>&') { const d = await dest(texte, false, r.forcer); cib[1] = d; cib[2] = d; } // « >&fichier » : sortie et erreurs
        else throw new ErreurExec(`${texte}: ${T.script.redirectionAmbigue}`);
      } else if (r.op === '&>' || r.op === '&>>') { const d = await dest(texte, r.op === '&>>', r.forcer); cib[1] = d; cib[2] = d; }
      else if (r.op === '>' || r.op === '>>') {
        const d = await dest(texte, r.op === '>>', r.forcer);
        if (d.k === 'fichier' && r.op === '>>') d.ajout = true;
        poser(fd, d, null);
      } else throw new ErreurExec(T.erreurs.redirection(r.op));
      if (nouveauVar) affecter(nouveauVar[0], nouveauVar[1]);
    }
    const out = Object.assign((s) => ecrireCible(cib[1], s), { cible: cib[1] });
    const err = Object.assign((s) => ecrireCible(cib[2], s), { cible: cib[2] });
    const io2 = { entree, tty: cib[1].k === 'f' && cib[1].f === io.out && io.tty === true, out, err, fds, orig: io.orig };
    const fin = async () => {
      for (const d of fichiers.values()) {
        if (persister) { persistants.add(d); continue; }
        try { await viderFichier(d); } catch (e) { io.err(`${messageRedirection(e, d.arg)}\n`); echecs.push(d.arg); }
      }
      return echecs.length === 0 ? 0 : 1;
    };
    return { io: io2, fin };
  }
  /** `exec` sans commande : les redirections changent les descripteurs du shell lui-même, pour la suite. */
  async function redirectionsDurables(redirs, io) {
    let R;
    try { R = await redirections(redirs, io, true); } catch (e) { if (e instanceof ErreurExec) { io.err(`${e.message}\n`); return 1; } throw e; }
    io.out = R.io.out; io.err = R.io.err; io.entree = R.io.entree; io.fds = R.io.fds; io.tty = R.io.tty;
    await R.fin();
    const gardes = new Set([io.out.cible, io.err.cible, ...[...io.fds.values()].map((x) => x.sortie)]);
    let dernier = null;
    try { for (const d of [...persistants]) { dernier = d; await viderFichier(d); if (io.racine && !gardes.has(d)) persistants.delete(d); } } catch (e) { io.err(`${messageRedirection(e, dernier?.arg ?? '')}\n`); return 1; }
    if (io.racine) ioPersistant = { out: io.out, err: io.err, entree: io.entree, fds: io.fds, tty: io.tty };
    return 0;
  }
  async function avecRedirs(redirs, io, f) {
    if (!redirs || redirs.length === 0) return f(io);
    const marque = fantomesOuverts.length;
    try { return await avecRedirsInterne(redirs, io, f); } finally { await fermerFantomes(marque, io); }
  }
  async function avecRedirsInterne(redirs, io, f) {
    let R;
    try { R = await redirections(redirs, io); } catch (e) { if (e instanceof ErreurExec) { io.err(`${e.message}\n`); return 1; } throw e; }
    let code;
    try { code = await f(R.io); } finally { const c = await R.fin(); if (code === 0 && c !== 0) code = c; }
    return code;
  }

  // --------------------------------------------------------------------------------------------- exécution
  /** PIPESTATUS : une commande simple, un sous-shell, « (( )) » ou « [[ ]] » seuls donnent un seul code ; les commandes composées (if, for…) laissent celui de leur dernier tube. */
  const fixerPipe = (code) => { dernierPipe = [code]; return code; };
  const COMPOSEES = new Set(['si', 'pour', 'select', 'pourArith', 'tantque', 'cas', 'groupe', 'fonction']);
  async function exec(n, io) {
    if (persistants.size === 0) return execInterne(n, io);
    try { return await execInterne(n, io); } finally { await viderPersistants(); }
  }
  async function execInterne(n, io) {
    switch (n.t) {
      case 'seq': return seq(n, io);
      case 'et': case 'ou': return etOu(n, io);
      case 'pipe': return n.temps ? avecTemps(n, io) : tube(n, io);
      case 'simple': return fixerPipe(await simple(n, io));
      case 'fond': if (n.cmd.t === 'simple') await avantCommande(n.cmd.texte, io); return lancerFond(n, io);
      case 'coproc': return lancerCoproc(n, io);
      case 'si': return avecRedirs(n.redirs, io, (i) => si(n, i));
      case 'pour': return avecRedirs(n.redirs, io, (i) => pour(n, i));
      case 'select': return avecRedirs(n.redirs, io, (i) => selectCmd(n, i));
      case 'pourArith': return avecRedirs(n.redirs, io, (i) => pourArith(n, i));
      case 'tantque': return avecRedirs(n.redirs, io, (i) => tantque(n, i));
      case 'cas': return avecRedirs(n.redirs, io, (i) => cas(n, i));
      case 'groupe': return avecRedirs(n.redirs, io, (i) => exec(n.corps, i));
      case 'sous': return fixerPipe(await avecRedirs(n.redirs, io, (i) => { const copie = { ...i, racine: false, fds: i.fds ? new Map(i.fds) : undefined }; return sousShell(() => exec(n.corps, copie), copie); }));
      case 'fonction': fonctions.set(n.nom, n.corps); fichiersFonctions.set(n.nom, fichierCourant ?? params.nom); return 0;
      case 'arith': return fixerPipe(await avecRedirs(n.redirs, io, async (i) => { ligneCourante = n.ligne; if (!(await avantCommande(n.texte, i))) return 0; return (await calculerDev(n.expr, i)) !== 0 ? 0 : 1; }));
      case 'cond': return fixerPipe(await avecRedirs(n.redirs, io, async (i) => ((await avantCommande(n.texte, i)) ? condition(n, i) : 0)));
      default: throw new ErreurExec(`nœud inconnu : ${n.t}`);
    }
  }

  /** `haut` : la liste de tête d'un texte (ligne tapée, script) ; un motif sans correspondance sous « failglob » en abandonne la ligne en cours, pas le reste. */
  async function seq(n, io, haut = false) {
    let code = 0; let saut = false;
    for (let k = 0; k < n.cmds.length; k++) {
      if (options.autres.noexec === true) break; // « set -n » : les commandes suivantes sont lues mais pas lancées (même « set +n »)
      if (saut && n.nl?.[k] !== true) continue;
      saut = false;
      echecTolere = false;
      try { code = await exec(n.cmds[k], io); } catch (e) {
        if (!haut || !(e instanceof ErreurGlob)) throw e;
        code = 1; saut = true;
      }
      vars.set('?', String(code));
      if (code !== 0 && enCondition === 0 && !echecTolere) {
        if (pieges.get('ERR') && !COMPOSEES.has(n.cmds[k].t) && n.cmds[k].t !== 'fond') await piegeErr(code, io);
        if (options.e) throw new Sortie(code);
      }
    }
    return code;
  }
  /** Le piège ERR : une commande a échoué hors condition ; seulement au niveau du script (ni fonction ni sous-shell) sauf « set -E ». */
  async function piegeErr(code, io) {
    if (dansPiegeErr || (niveauErr > 0 && !setoOn('errtrace'))) return;
    dansPiegeErr = true; const ligne = ligneCourante;
    try { vars.set('?', String(code)); await executerTexte(pieges.get('ERR'), io); } finally { dansPiegeErr = false; vars.set('?', String(code)); ligneCourante = ligne; }
  }
  const execHaut = (ast, io) => (ast.t === 'seq' ? seq(ast, io, true) : exec(ast, io));
  async function enCond(f) { enCondition++; try { return await f(); } finally { enCondition--; } }

  async function etOu(n, io) {
    const g = await enCond(() => exec(n.g, io));
    vars.set('?', String(g));
    if (n.t === 'et' ? g === 0 : g !== 0) return exec(n.d, io);
    echecTolere = true;
    return g;
  }

  /** `time [-p] pipeline` : le temps écoulé s'écrit sur la sortie d'erreur, au format de TIMEFORMAT (réglage par défaut de bash sans cette variable). */
  async function avecTemps(n, io) {
    const t0 = performance.now(); let code;
    try { code = await tube(n, io); } finally {
      const reel = (performance.now() - t0) / 1000;
      const fmt = lire('TIMEFORMAT') ?? (n.temps.posix ? 'real %2R\nuser %2U\nsys %2S' : '\nreal\t%3lR\nuser\t%3lU\nsys\t%3lS');
      if (fmt !== '') {
        const valeurs = { R: reel, U: reel, S: 0 };
        const texte = fmt.replace(/%(\d?)(l?)([RUSP%])/g, (m, prec, long, c) => {
          if (c === '%') return '%';
          if (c === 'P') return (reel > 0 ? 100 : 0).toFixed(Number(prec === '' ? 2 : prec));
          const p = prec === '' ? 3 : Math.min(3, Number(prec));
          const v = valeurs[c];
          if (long === '') return v.toFixed(p);
          const min = Math.floor(v / 60); const sec = v - min * 60;
          return `${min}m${sec.toFixed(p)}s`;
        });
        io.err(`${texte}\n`);
      }
    }
    return code;
  }
  async function tube(n, io) {
    let entree = io.entree; const codes = [];
    for (let k = 0; k < n.cmds.length; k++) {
      const dernier = k === n.cmds.length - 1;
      let tampon = '';
      const ioK = n.cmds.length === 1 ? io : { entree, tty: dernier ? io.tty : false, out: dernier ? io.out : (s) => { tampon += s; }, err: io.err, fds: io.fds ? new Map(io.fds) : undefined, orig: io.orig };
      if (n.cmds.length === 1) codes.push(await exec(n.cmds[k], ioK));
      else { // bash lance DEBUG dans le père, avant chaque commande SIMPLE d'un tube (rien pour un groupe ou un sous-shell), et il écrit à l'écran, pas dans le tube
        if (n.cmds[k].t === 'simple') { await verifier(); await avantCommande(n.cmds[k].texte, io); sauterDebug = true; }
        if (dernier && shoptOn('lastpipe')) codes.push(await exec(n.cmds[k], ioK)); // « shopt -s lastpipe » : la dernière commande tourne dans le shell lui-même
        else codes.push(await sousShell(() => exec(n.cmds[k], ioK), ioK));
      }
      if (!dernier) entree = { texte: tampon, pos: 0 };
    }
    if (n.cmds.length > 1 || !COMPOSEES.has(n.cmds[0].t)) dernierPipe = [...codes];
    let code = options.pipefail ? (codes.findLast((c) => c !== 0) ?? 0) : codes.at(-1);
    if (n.nie) { code = code === 0 ? 1 : 0; echecTolere = true; }
    return code;
  }

  async function si(n, io) {
    for (const b of n.branches) {
      const c = await enCond(() => exec(b.cond, io));
      vars.set('?', String(c));
      if (c === 0) return exec(b.corps, io);
    }
    return n.sinon ? exec(n.sinon, io) : 0;
  }

  /** Les « break » / « continue » : `true` pour sortir de la boucle ; relance ce qui concerne une boucle plus extérieure. */
  function gererRupture(e) {
    if (!(e instanceof Rupture)) throw e;
    if (e.n > 1) { e.n--; throw e; }
    return e.genre === 'break';
  }
  async function corpsDeBoucle(corps, io) {
    try { return { code: await exec(corps, io), stop: false }; } catch (e) { const stop = gererRupture(e); return { code: 0, stop }; }
  }

  async function pour(n, io) {
    const items = n.mots === null ? [...params.args] : await developperMots(n.mots, io);
    let code = 0;
    for (const v of items) {
      await verifier();
      if (!(await avantCommande(n.texte, io))) break;
      const ref = refsActives ? refDe(n.nom) : null;
      if (ref !== null) ref.cible = v; else affecter(n.nom, v); // une référence de nom change de cible à chaque tour (comme bash)
      const r = await corpsDeBoucle(n.corps, io);
      code = r.code; vars.set('?', String(code));
      if (r.stop) break;
    }
    return code;
  }
  // ------------------------------------------------------------------------------------------ tâches de fond
  /** La sortie d'une tâche de fond : dans la commande en cours (elle s'affiche au fil de l'eau), sinon vers le terminal, sinon mise de côté. */
  function sortirFond(seg) {
    if (seg.flux === 'effacer' || seg.texte === '') return;
    if (executionActive) { executionActive.segs.push(seg); executionActive.sur?.(seg); } else if (h.surSortieFond) h.surSortieFond(seg); else if (sortieEnAttente.length < 5000) sortieEnAttente.push(seg);
  }
  const courant = () => ordreJobs.at(-1) ?? null;
  const precedent = () => ordreJobs.at(-2) ?? null;
  function retirerJob(job) {
    jobs.delete(job.num);
    const k = ordreJobs.indexOf(job); if (k >= 0) ordreJobs.splice(k, 1);
  }
  function oublier(job, code) {
    retirerJob(job);
    if (job.coproc) nettoyerCoproc(job.coproc);
    memoireJobs.set(String(job.pid), code); memoireJobs.set(`%${job.num}`, code);
    if (memoireJobs.size > 200) memoireJobs.delete(memoireJobs.keys().next().value);
  }
  // ------------------------------------------------------------------------------------------ coproc
  // Un coproc est une commande lancée en parallèle dont l'entrée et la sortie sont deux descripteurs du shell (NOM[0] : lire sa sortie, NOM[1] : lui écrire).
  // Ici la commande ne tourne pas en même temps que le shell : elle s'exécute (dans une copie du shell) quand on lit sa sortie, quand on l'attend, ou à la fin de la ligne,
  // sur tout ce qui lui a été écrit depuis son dernier passage. Une commande qui lit son entrée (cat, tr, read…) est relancée sur chaque nouveau lot de données.
  const lireNomIndexe = (nom) => {
    const el = /^([A-Za-z_]\w*)\[(.*)\]$/s.exec(nom);
    if (!el) return lire(nom);
    const tab = trouverTab(el[1]);
    return lireElem(el[1], cleDeTexte(tab, el[2]), tab);
  };
  function fermerFdCoproc(n) {
    const e = coprocFds.get(n);
    if (!e) return;
    coprocFds.delete(n);
    if (e.sortie?.coproc) e.sortie.coproc.ferme = true; // le coproc voit la fin de son entrée
  }
  async function executerCoproc(c) {
    const avant = c.verrou;
    c.verrou = (async () => {
      try { await avant; } catch { /* le passage précédent a échoué : on continue */ }
      const reçu = c.ecrit.slice(c.traite); c.traite = c.ecrit.length; c.execute = true;
      const enfant = h.fork(photo(), sortirFond);
      let touchee = false;
      const ent = new Proxy({ texte: reçu, pos: 0 }, { get(o, k) { if (k === 'texte' || k === 'pos') touchee = true; return o[k]; }, set(o, k, v) { o[k] = v; return true; } });
      const r = await enfant.lancer(c.cmd, (seg) => { if (seg.flux === 'sortie') c.sortie.texte += seg.texte; else sortirFond(seg); }, ent).catch(() => ({ code: 1 }));
      c.code = r.code; c.consomme = c.consomme || touchee;
    })();
    await c.verrou;
  }
  function terminerCoproc(c, code) {
    if (c.termine) return;
    c.termine = true; coprocs.delete(c);
    const job = c.job; job.fini = true; job.code = job.signal !== null ? 128 + job.signal : code; partage.vivants--;
    c.resoudre(job.code);
  }
  function nettoyerCoproc(c) { // le coproc est « récolté » (wait, ou annonce de fin) : ses variables et ses descripteurs disparaissent
    for (const n of c.fds) coprocFds.delete(n);
    tabs.delete(c.nom); vars.delete(`${c.nom}_PID`);
  }
  async function avancerCoproc(c) {
    if (c.termine) return;
    const nouveau = c.ecrit.length > c.traite;
    if (!c.execute || (nouveau && c.consomme)) await executerCoproc(c);
    if (c.execute && (!c.consomme || c.ferme)) terminerCoproc(c, c.code ?? 0);
  }
  const avancerCoprocs = async () => { for (const c of [...coprocs]) await avancerCoproc(c); };
  /** Lire la sortie d'un coproc : sa commande tourne d'abord sur ce qui lui a été écrit. */
  async function materialiser(ent) {
    const c = ent?.coproc;
    if (!c || c.termine) return;
    await c.verrou;
    const nouveau = c.ecrit.length > c.traite;
    if (!c.execute || (nouveau && c.consomme)) await executerCoproc(c);
  }
  async function lancerCoproc(n, io) {
    const nom = n.nom ?? 'COPROC';
    if (!estId(nom)) { io.err(`${T.script.identifiant(nom)}\n`); return 1; }
    if (!h.fork || partage.vivants >= MAX_TACHES || (h.profondeur ?? 0) >= MAX_PROFONDEUR_FORK) { io.err(`${T.script.jobs.trop}\n`); return 1; }
    const c = { nom, cmd: n.cmd, ecrit: '', traite: 0, ferme: false, consomme: false, execute: false, termine: false, code: null, verrou: Promise.resolve(), sortie: { texte: '', pos: 0 }, fds: [], job: null, resoudre: () => {} };
    c.sortie.coproc = c;
    let lecture = 63; while (coprocFds.has(lecture) || coprocFds.has(lecture - 3) || io.fds?.has(lecture) || io.fds?.has(lecture - 3)) lecture--;
    const ecriture = lecture - 3;
    coprocFds.set(lecture, { sortie: null, entree: c.sortie });
    coprocFds.set(ecriture, { sortie: { k: 'f', f: (s) => { c.ecrit += s; }, coproc: c }, entree: null });
    c.fds = [lecture, ecriture];
    const tab = new Tab(false); tab.m.set(0, String(lecture)); tab.m.set(1, String(ecriture));
    vars.delete(nom); tabs.set(nom, tab);
    let num = 1; while (jobs.has(num)) num++;
    const job = { num, pid: ++partage.pid, texte: n.texte, enfant: { interrompre: () => terminerCoproc(c, 143), fermer: () => terminerCoproc(c, 129) }, promesse: null, fini: false, code: null, signal: null, vu: false, abandonne: false, ignoreInt: true, coproc: c };
    job.promesse = new Promise((ok) => { c.resoudre = ok; });
    job.forcer = async () => { c.ferme = true; await avancerCoproc(c); };
    c.job = job;
    jobs.set(num, job); ordreJobs.push(job); partage.vivants++; coprocs.add(c);
    vars.set(`${nom}_PID`, String(job.pid));
    dernierPid = job.pid;
    if (interactif && !enScript) io.err(`[${num}] ${job.pid}\n`);
    return 0;
  }
  async function lancerFond(n, io) {
    if (!h.fork || partage.vivants >= MAX_TACHES || (h.profondeur ?? 0) >= MAX_PROFONDEUR_FORK) { io.err(`${T.script.jobs.trop}\n`); return 1; }
    const enfant = h.fork(photo(), sortirFond); // ses propres tâches de fond écrivent aussi chez nous, même quand la copie a fini
    let num = 1; while (jobs.has(num)) num++;
    const job = { num, pid: ++partage.pid, texte: n.texte, enfant, promesse: null, fini: false, code: null, signal: null, vu: false, abandonne: false, ignoreInt: !(interactif && !enScript) };
    jobs.set(num, job); ordreJobs.push(job); partage.vivants++;
    dernierPid = job.pid;
    job.promesse = enfant.lancer(n.cmd, sortirFond).then((r) => r, () => ({ code: 1 })).then((r) => {
      job.fini = true; job.code = job.signal !== null ? 128 + job.signal : r.code; partage.vivants--;
      return job.code;
    });
    if (interactif && !enScript) io.err(`[${num}] ${job.pid}\n`);
    return 0;
  }
  const texteEtatJob = (job) => {
    if (!job.fini) return T.script.jobs.enCours;
    if (job.signal !== null) return T.script.jobs.signal(job.signal);
    return job.code === 0 ? T.script.jobs.fini : T.script.jobs.sortie(job.code);
  };
  function ligneJob(job, { pid = false } = {}) {
    const marque = job === courant() ? '+' : job === precedent() ? '-' : ' ';
    const texte = job.texte.replace(/^\((?![ (])/, '( ').replace(/(?<![ )])\)$/, ' )'); // bash écrit « ( exit 7 ) »
    return `[${job.num}]${marque}  ${pid ? `${job.pid} ` : ''}${texteEtatJob(job).padEnd(27)}${texte}${job.fini ? '' : ' &'}`;
  }
  /** Les tâches terminées qu'on n'a pas encore signalées : leurs lignes (« [1]+  Fini … »), et elles quittent la table. */
  function avisJobs() {
    const lignes = [];
    for (const job of [...ordreJobs]) if (job.fini && !job.vu && !job.abandonne) { lignes.push(ligneJob(job)); job.vu = true; }
    for (const job of [...ordreJobs]) if (job.vu) oublier(job, job.code);
    return lignes;
  }
  /** « %n », « %% », « %+ », « %- », « %texte », « %?texte » ou un numéro de processus. */
  function trouverJob(spec) {
    if (spec === undefined || spec === '%' || spec === '%%' || spec === '%+') return courant();
    if (spec === '%-') return precedent() ?? courant();
    if (/^%\d+$/.test(spec)) return jobs.get(Number(spec.slice(1))) ?? null;
    if (/^%\?/.test(spec)) return [...ordreJobs].reverse().find((j) => j.texte.includes(spec.slice(2))) ?? null;
    if (spec.startsWith('%')) return [...ordreJobs].reverse().find((j) => j.texte.startsWith(spec.slice(1))) ?? null;
    if (/^\d+$/.test(spec)) return [...jobs.values()].find((j) => j.pid === Number(spec)) ?? null;
    return null;
  }
  /** Attend `promesse` ; Ctrl + C (interruption du shell) arrête seulement l'attente. */
  async function attendreOuInterrompre(ctx, promesse) {
    let annuler = () => {};
    const coupure = new Promise((ok) => { annuler = ctx.surInterruption(() => ok(null)); });
    try { return await Promise.race([promesse, coupure]); } finally { annuler(); }
  }
  async function waitCmd(ctx) {
    const args = [...ctx.args]; let unSeul = false;
    while (args[0]?.startsWith('-') && args[0] !== '-' && !/^-\d/.test(args[0])) { const a = args.shift(); if (a === '--') break; if (a.includes('n')) unSeul = true; }
    if (unSeul) {
      const vivants = [...jobs.values()].filter((j) => !j.abandonne && !(j.fini && j.vu));
      if (vivants.length === 0) { ctx.code = 127; return; }
      const prets = vivants.filter((j) => j.fini);
      const job = prets[0] ?? null;
      const code = job ? job.code : await attendreOuInterrompre(ctx, Promise.race(vivants.map((j) => j.promesse)));
      if (code === null) { ctx.code = 130; return; }
      const fini = job ?? vivants.find((j) => j.fini);
      if (fini) oublier(fini, code);
      ctx.code = code; return;
    }
    if (args.length === 0) {
      for (const job of [...jobs.values()].filter((j) => !j.abandonne)) {
        if (job.forcer) await job.forcer();
        const code = await attendreOuInterrompre(ctx, job.promesse);
        if (code === null) { ctx.code = 130; return; }
        if (jobs.has(job.num)) oublier(job, code);
      }
      ctx.code = 0; return;
    }
    let code = 0;
    for (const a of args) {
      const job = trouverJob(a);
      if (!job) {
        if (memoireJobs.has(a)) { code = memoireJobs.get(a); continue; }
        ctx.err(T.erreurs.autre('wait', a.startsWith('%') ? T.script.jobs.inexistante(a) : T.script.jobs.pasFils(a))); code = 127; continue;
      }
      if (job.forcer) await job.forcer();
      const r = await attendreOuInterrompre(ctx, job.promesse);
      if (r === null) { ctx.code = 130; return; }
      code = r;
      if (jobs.has(job.num)) oublier(job, r);
    }
    ctx.code = code;
  }
  function jobsCmd(ctx) {
    const args = [...ctx.args]; let pids = false; let longue = false; let seulementEnCours = false; let seulementArretes = false; let sansNouveau = false;
    while (args[0]?.startsWith('-') && args[0] !== '-') {
      const a = args.shift(); if (a === '--') break;
      for (const f of a.slice(1)) { if (f === 'p') pids = true; else if (f === 'l') longue = true; else if (f === 'r') seulementEnCours = true; else if (f === 's') seulementArretes = true; else if (f === 'n') sansNouveau = true; else { ctx.err(T.erreurs.option('jobs', `-${f}`)); ctx.code = 2; return; } }
    }
    let liste = [...ordreJobs];
    if (args.length > 0) {
      liste = [];
      for (const a of args) { const j = trouverJob(a); if (j) liste.push(j); else { ctx.err(T.erreurs.autre('jobs', T.script.jobs.inexistante(a))); ctx.code = 1; } }
    }
    if (seulementArretes) liste = [];
    if (seulementEnCours) liste = liste.filter((j) => !j.fini);
    if (sansNouveau) liste = liste.filter((j) => j.fini && !j.vu);
    for (const j of liste) ctx.out(pids ? `${j.pid}\n` : `${ligneJob(j, { pid: longue })}\n`);
    for (const j of liste) if (j.fini) { j.vu = true; oublier(j, j.code); }
  }
  function numeroSignal(nom) {
    if (/^\d+$/.test(nom)) return Number(nom) >= 0 && Number(nom) <= 64 ? Number(nom) : null;
    return NUM_PAR_NOM.get(nom.toUpperCase().replace(/^SIG/, '')) ?? null;
  }
  /** « kill -SIG $$ » : le signal arrive au shell lui-même (piège, ou action par défaut). */
  async function livrerSignal(sig, ctx) {
    if (niveauSub > 0) { signauxEnAttente.push({ sig, io: ctx.io }); return; } // envoyé depuis un sous-shell : le père le reçoit après lui
    if (sig === 9) { pieges.delete('EXIT'); throw new Sortie(137); } // KILL ne se piège pas et n'exécute pas EXIT
    const action = pieges.get(NOMS_SIGNAUX.get(sig));
    if (action === '') return; // « trap '' SIG » : ignoré
    if (action !== undefined) { vars.set('?', '0'); await executerTexte(action, ctx.io); vars.set('?', '0'); return; }
    if (SIGNAUX_IGNORES.has(sig)) return;
    if (interactif && !enScript && (sig === 2 || sig === 3 || sig === 15)) return; // un shell interactif ignore INT, QUIT et TERM
    throw new Sortie(128 + sig); // mort par le signal : code 128 + numéro, EXIT s'exécute
  }
  async function killCmd(ctx) {
    const args = [...ctx.args]; let sig = 15;
    if (args[0] === '-l' || args[0] === '-L') {
      const nomDe = (k) => NOMS_SIGNAUX.get(k);
      if (args.length === 1) { ctx.out(listeDesSignaux()); return; }
      for (const a of args.slice(1)) {
        if (/^\d+$/.test(a)) { const nom = nomDe(Number(a) > 128 ? Number(a) - 128 : Number(a)); if (nom) ctx.out(`${nom}\n`); else { ctx.err(T.erreurs.autre('kill', T.script.jobs.signalInvalide(a))); ctx.code = 1; } }
        else { const k = numeroSignal(a); if (k !== null) ctx.out(`${k}\n`); else { ctx.err(T.erreurs.autre('kill', T.script.jobs.signalInvalide(a))); ctx.code = 1; } }
      }
      return;
    }
    if (args[0] === '-s' || args[0] === '-n') { const v = args[1]; if (v === undefined) { ctx.err(T.erreurs.manque('kill', 'signal')); ctx.code = 2; return; } const k = numeroSignal(v); if (k === null) { ctx.err(T.erreurs.autre('kill', T.script.jobs.signalInvalide(v))); ctx.code = 1; return; } sig = k; args.splice(0, 2); }
    else if (/^-[A-Za-z0-9]+$/.test(args[0] ?? '')) { const k = numeroSignal(args[0].slice(1)); if (k === null) { ctx.err(T.erreurs.autre('kill', T.script.jobs.signalInvalide(args[0].slice(1)))); ctx.code = 1; return; } sig = k; args.shift(); }
    if (args[0] === '--') args.shift();
    if (args.length === 0) { ctx.err(T.erreurs.manque('kill', 'pid')); ctx.code = 2; return; }
    for (const a of args) {
      if (a === PID_SHELL) { if (sig !== 0) await livrerSignal(sig, ctx); continue; }
      const j = trouverJob(a);
      if (!j) { ctx.err(T.erreurs.autre('kill', a.startsWith('%') ? T.script.jobs.inexistante(a) : T.script.jobs.pasProcessus(a))); ctx.code = 1; continue; }
      if (j.fini || sig === 0 || SIGNAUX_IGNORES.has(sig)) continue;
      if ((sig === 2 || sig === 3) && j.ignoreInt) continue; // lancée par un script : comme dans bash, une tâche de fond ignore Ctrl+C (INT) et QUIT
      j.signal = sig; j.enfant.interrompre();
    }
  }
  async function fgCmd(ctx) {
    if (!interactif || enScript) { ctx.err(T.erreurs.autre('fg', T.script.jobs.pasDeControle)); ctx.code = 1; return; }
    const spec = ctx.args[0];
    const job = trouverJob(spec);
    if (!job) { ctx.err(T.erreurs.autre('fg', spec === undefined ? T.script.jobs.aucuneCourante : T.script.jobs.inexistante(spec))); ctx.code = 1; return; }
    ctx.io.out(`${job.texte}\n`); // tout de suite : la sortie de la tâche arrive pendant l'attente
    const r = await attendreOuInterrompre(ctx, job.promesse);
    if (r === null) { job.signal = 2; job.enfant.interrompre(); const code = await job.promesse; oublier(job, code); ctx.code = 130; return; } // Ctrl + C va à la tâche au premier plan
    if (jobs.has(job.num)) oublier(job, r);
    ctx.code = r;
  }
  function bgCmd(ctx) {
    if (!interactif || enScript) { ctx.err(T.erreurs.autre('bg', T.script.jobs.pasDeControle)); ctx.code = 1; return; }
    const spec = ctx.args[0];
    const job = trouverJob(spec);
    if (!job) { ctx.err(T.erreurs.autre('bg', spec === undefined ? T.script.jobs.aucuneCourante : T.script.jobs.inexistante(spec))); ctx.code = 1; return; }
    if (job.fini) { ctx.err(T.erreurs.autre('bg', T.script.jobs.dejaTerminee(job.num))); ctx.code = 1; return; }
    ctx.out(`[${job.num}]${job === courant() ? '+' : job === precedent() ? '-' : ' '} ${job.texte} &\n`);
  }
  function disownCmd(ctx) {
    const args = ctx.args.filter((a) => !/^-[ahr]+$/.test(a));
    const tout = ctx.args.some((a) => /^-[a-z]*a/.test(a));
    const cibles = tout ? [...ordreJobs] : args.length === 0 ? [courant()].filter(Boolean) : args.map((a) => { const j = trouverJob(a); if (!j) { ctx.err(T.erreurs.autre('disown', T.script.jobs.inexistante(a))); ctx.code = 1; } return j; }).filter(Boolean);
    if (cibles.length === 0 && args.length === 0 && !tout) { ctx.err(T.erreurs.autre('disown', T.script.jobs.aucuneCourante)); ctx.code = 1; return; }
    for (const j of cibles) { j.abandonne = true; retirerJob(j); }
  }
  function fermerTaches() { for (const j of jobs.values()) if (!j.fini) { j.signal = 1; j.enfant.fermer(); } }

  /** `select nom in mots; do …; done` : un menu numéroté (sur l'erreur standard), PS3, REPLY ; mêmes règles que bash (voir tests/shell-select.test.js). */
  async function selectCmd(n, io) {
    const items = n.mots === null ? [...params.args] : await developperMots(n.mots, io);
    if (items.length === 0) return 0;
    const largeur = (s) => [...s].length;
    const chiffres = (x) => String(x).length;
    const colonnes = Number.parseInt(lire('COLUMNS') ?? '', 10) > 0 ? Number.parseInt(lire('COLUMNS'), 10) : 80;
    const indices = chiffres(items.length);
    const maxElem = Math.max(...items.map(largeur)) + indices + 2 + 2;
    const indenter = (de, vers) => { let s = ''; while (de < vers) { if (Math.floor(vers / 8) > Math.floor(de / 8)) { s += '\t'; de += 8 - (de % 8); } else { s += ' '; de++; } } return s; };
    const afficherMenu = () => {
      let cols = Math.max(1, Math.floor(colonnes / maxElem));
      let rows = Math.floor(items.length / cols) + (items.length % cols !== 0 ? 1 : 0);
      cols = Math.floor(items.length / rows) + (items.length % rows !== 0 ? 1 : 0);
      if (rows === 1) { rows = cols; cols = 1; }
      const premiere = chiffres(rows);
      let sortie = '';
      for (let row = 0; row < rows; row++) {
        let ind = row; let pos = 0;
        for (;;) {
          const l = pos === 0 ? premiere : indices;
          sortie += `${String(ind + 1).padStart(l)}) ${items[ind]}`;
          const elem = largeur(items[ind]) + l + 2;
          ind += rows;
          if (ind >= items.length) break;
          sortie += indenter(pos + elem, pos + maxElem);
          pos += maxElem;
        }
        sortie += '\n';
      }
      io.err(sortie);
    };
    const faux = { args: [], entree: io.entree, io, code: 0, out: (s) => io.out(s), err: (s) => io.err(`${s}\n`) };
    let code = 0; let menu = true;
    for (;;) {
      await verifier();
      if (!(await avantCommande(n.texte, io))) return 0;
      let choix = null;
      for (;;) { // une question : le menu (au besoin), l'invite, une ligne
        if (menu) afficherMenu();
        io.err(lire('PS3') ?? '#? ');
        faux.code = 0;
        await readCmd(faux);
        const reponse = lire('REPLY');
        if (faux.code !== 0 || reponse === undefined) { io.out('\n'); return 1; }
        if (reponse === '') { menu = true; continue; }
        const nb = /^\s*[+-]?\d+\s*$/.test(reponse) ? Number(reponse) : NaN;
        choix = nb >= 1 && nb <= items.length ? items[nb - 1] : '';
        break;
      }
      affecter(n.nom, choix);
      const r = await corpsDeBoucle(n.corps, io);
      code = r.code; vars.set('?', String(code));
      if (r.stop) break;
      menu = lire('REPLY') === '';
    }
    return code;
  }
  async function pourArith(n, io) {
    ligneCourante = 0;
    const texteDe = (x) => `((${x.trimStart() || '1'}))`; // bash écrit « ((1)) » pour une partie vide
    if (await avantCommande(texteDe(n.init), io)) { if (n.init.trim() !== '') await calculerDev(n.init, io); }
    let code = 0;
    for (;;) {
      await verifier();
      if (!(await avantCommande(texteDe(n.cond), io))) break;
      if (n.cond.trim() !== '' && (await calculerDev(n.cond, io)) === 0) break;
      const r = await corpsDeBoucle(n.corps, io);
      code = r.code;
      if (r.stop) break;
      if (await avantCommande(texteDe(n.pas), io)) { if (n.pas.trim() !== '') await calculerDev(n.pas, io); }
    }
    return code;
  }
  async function tantque(n, io) {
    let code = 0;
    for (;;) {
      await verifier();
      const c = await enCond(() => exec(n.cond, io));
      if (n.jusqua ? c === 0 : c !== 0) break;
      const r = await corpsDeBoucle(n.corps, io);
      code = r.code; vars.set('?', String(code));
      if (r.stop) break;
    }
    return code;
  }

  async function cas(n, io) {
    if (!(await avantCommande(n.texte, io))) return 0;
    const valeur = await developperTexteDe(n.mot, io);
    let code = 0; let suite = false; // suite : « ;& » a demandé d'exécuter la branche suivante sans tester son motif
    for (const b of n.branches) {
      let ok = suite;
      if (!ok) for (const m of b.motifs) { if (globVersRegex(await texteMotif(m, io), shoptOn('extglob'), shoptOn('nocasematch')).test(valeur)) { ok = true; break; } }
      if (!ok) continue;
      code = await exec(b.corps, io);
      if (b.fin === ';;') return code;
      suite = b.fin === ';&'; // « ;;& » : on teste les motifs des branches suivantes
    }
    return code;
  }

  const peripherique = (p) => { try { return Boolean(h.disque.info(p).peripherique); } catch { return false; } };
  const hooksTest = () => ({
    type: (c) => { const p = h.chemin(c); return h.existe(p) ? (peripherique(p) ? 'peripherique' : h.type(p)) : null; },
    taille: (c) => { const p = h.chemin(c); return h.existe(p) && h.type(p) === 'fichier' ? h.disque.info(p).taille : 0; },
    lien: (c) => { const i = h.infoLien(h.chemin(c)); return i !== null && i.lien; },
    droit: (c, bit) => { const p = h.chemin(c); return h.existe(p) && h.droit(p, bit); },
    meme: (a, b) => { const x = h.chemin(a); const y = h.chemin(b); return h.existe(x) && h.existe(y) && h.disque.meme(x, y); },
    modif: (c) => { const p = h.chemin(c); return h.existe(p) ? h.disque.info(p).modifie : null; },
    glob: (t, m) => globVersRegex(m, shoptOn('extglob'), shoptOn('nocasematch')).test(t),
    regex: (t, m) => {
      let r;
      try { r = regexPosix(m, { etendu: true, insensible: shoptOn('nocasematch') }).exec(t); } catch (e) { if (e instanceof ErreurTexte) throw new ErreurTest('regex', m); throw e; }
      // BASH_REMATCH : [0] = le texte reconnu, puis un élément par groupe « ( ) » ; vide quand rien ne correspond
      const tab = new Tab(false);
      if (r) r.forEach((x, k) => tab.m.set(k, x ?? ''));
      vars.delete('BASH_REMATCH'); tabs.set('BASH_REMATCH', tab);
      return r !== null;
    },
    nameref: (nom) => refsActives && refDe(nom) !== null,
    variable: (nom) => {
      const el = /^([A-Za-z_]\w*)\[(.*)\]$/s.exec(nom);
      if (!el) return lire(nom) !== undefined;
      const tab = trouverTab(el[1]);
      if (el[2] === '@' || el[2] === '*') return tab ? tab.m.size > 0 : lire(el[1]) !== undefined;
      return lireElem(el[1], cleDeTexte(tab, el[2]), tab) !== undefined;
    },
  });
  function erreurTest(e) {
    const m = T.script.test[e.code] ?? e.code;
    return `${typeof m === 'function' ? m(e.detail) : m}`;
  }
  async function condition(n, io) {
    ligneCourante = n.ligne;
    const items = [];
    for (const it of n.items) {
      if (it.op !== null) { items.push({ t: it.op, c: false }); continue; }
      const texte = await developperTexteDe(it.parts, io);
      const cite = it.parts.some((p) => p.q !== 'n');
      items.push({ t: texte, c: cite, motif: await texteMotif(it.parts, io) });
    }
    try { return evaluerCondition(items, hooksTest()) ? 0 : 1; } catch (e) {
      if (e instanceof ErreurTest) { io.err(`${T.erreurs.autre('[[', erreurTest(e))}\n`); return 2; }
      throw e;
    }
  }

  // -------------------------------------------------------------------------------------- affectations et tableaux
  /** Les éléments d'un littéral « (a b [k]=v) », développés : [{ cle: texte | null, valeur, ajout }]. */
  async function evaluerLitteral(elems, io) {
    const items = [];
    for (const e of elems) {
      if (e.cle) items.push({ cle: await developperTexteDe(e.cle, io), valeur: await developperTexteDe(e.valeur, io), ajout: e.ajout });
      else for (const champ of await developperMot(e.valeur, io)) items.push({ cle: null, valeur: champ, ajout: false });
    }
    return items;
  }
  /** Remplit `tab` avec les éléments d'un littéral ; `ajout` : à la suite de ce qui existe (a+=(…)). */
  function remplirTab(tab, items, ajout, nom = null) {
    const cv = (v) => (nom === null ? v : convCasse(nom, v));
    tab.nu = false;
    if (tab.assoc) {
      let attente = null;
      for (const it of items) {
        if (it.cle !== null) tab.m.set(it.cle, cv((it.ajout ? (tab.m.get(it.cle) ?? '') : '') + it.valeur));
        else if (attente === null) attente = it.valeur; else { tab.m.set(attente, cv(it.valeur)); attente = null; }
      }
      if (attente !== null) tab.m.set(attente, '');
      return;
    }
    let suivant = ajout ? tab.max() + 1 : 0;
    for (const it of items) {
      if (it.cle !== null) suivant = cleDeTexte(tab, it.cle);
      tab.m.set(suivant, cv((it.ajout ? (tab.m.get(suivant) ?? '') : '') + it.valeur));
      suivant++;
    }
  }
  /** « nom=(…) » ou « nom+=(…) » : crée ou complète le tableau visible sous ce nom (associatif s'il l'était déjà). */
  function affecterLitteral(nom, items, ajout) {
    const existant = trouverTab(nom);
    let tab;
    if (ajout && existant) tab = existant;
    else {
      tab = new Tab(existant?.assoc ?? false);
      if (ajout) { const sc = lire(nom); if (sc !== undefined) tab.m.set(0, sc); }
    }
    remplirTab(tab, items, ajout, nom);
    poserTab(nom, tab);
  }
  /** Une affectation « nom=valeur », « nom+=valeur », « nom=(…) » ou « nom[i]=valeur ». */
  async function appliquerAffectation(a, io) {
    if (a.tableau) { affecterLitteral(a.nom, await evaluerLitteral(a.tableau, io), a.ajout); return; }
    let v = await developperTexteDe(a.valeur, io);
    if (a.idx) {
      const tab = trouverTab(a.nom);
      const cle = cleDeTexte(tab, await developperTexteDe(a.idx, io));
      if (a.ajout) v = (lireElem(a.nom, cle, tab) ?? '') + v;
      ecrireElem(a.nom, cle, v);
      return;
    }
    if (a.ajout) v = entiers.has(a.nom) ? String(calculer(`${lire(a.nom) || 0}+(${v})`)) : (lire(a.nom) ?? '') + v; // « n+=2 » : une somme si n est entier
    affecter(a.nom, v);
  }

  // -------------------------------------------------------------------------------------- commandes simples
  /**
   * Avant une commande (texte tel que bash l'écrit) : retient BASH_COMMAND et lance le piège DEBUG ; `false` si « shopt -s extdebug » et que le piège a échoué (la commande est alors sautée).
   * DEBUG ne s'applique ni dans une fonction ou un « source » (sauf « set -T »), ni dans un sous-shell, une substitution ou un autre script, ni dans le piège lui-même.
   */
  async function avantCommande(texte, io) {
    if (texte === undefined || dansPiegeDebug) return true;
    commandeCourante = texte;
    if (sauterDebug) { sauterDebug = false; return true; }
    const action = pieges.get('DEBUG');
    if (!action) return true;
    if (!setoOn('functrace') && (niveauSub > poseDebug.s || pileAppels.length > poseDebug.f)) return true;
    const avant = vars.get('?'); const ligne = ligneCourante; let code = 0;
    dansPiegeDebug = true; ligneDebug = ligne;
    try { code = await executerTexte(action, io); } finally { dansPiegeDebug = false; vars.set('?', avant ?? '0'); ligneCourante = ligne; }
    return !(code !== 0 && shoptOn('extdebug'));
  }
  async function simple(n, io) {
    const marque = fantomesOuverts.length;
    try { return await simpleInterne(n, io); } finally { if (fantomesOuverts.length > marque) await fermerFantomes(marque, io); }
  }
  async function simpleInterne(n, io) {
    await verifier();
    ligneCourante = n.ligne;
    if (!(await avantCommande(n.texte, io))) return 0;
    echecTolere = false;
    codeSub = null;
    // « declare -A m=([a]=1) » : les littéraux de tableau sont développés ici, la commande reçoit seulement le nom
    const lits = new Map();
    const mots = [];
    for (const mot of n.mots) {
      if (mot.length === 1 && mot[0].t === 'tabl') { lits.set(mot[0].nom, { ajout: mot[0].ajout, items: await evaluerLitteral(mot[0].elems, io) }); mots.push([{ t: 'lit', s: mot[0].nom, q: 'n' }]); } else mots.push(mot);
    }
    const argv = await developperMots(mots, io);
    if (options.x) io.err(`+ ${[...n.affectations.map((a) => `${a.nom}=`), ...argv].map(guillemeter).join(' ')}\n`);
    if (argv.length === 1 && argv[0] === 'exec' && n.redirs?.length > 0 && n.affectations.length === 0 && recherche.estBuiltin('exec') && !fonctions.has('exec') && !alias.has('exec')) return redirectionsDurables(n.redirs, io); // « exec 3>f », « exec >f » : pour toute la suite
    if (argv.length === 0) {
      return avecRedirs(n.redirs, io, async () => {
        for (const a of n.affectations) await appliquerAffectation(a, io);
        return codeSub ?? 0;
      });
    }
    // « X=1 commande » : valable pendant la commande seulement
    const anciennes = [];
    for (const a of n.affectations) {
      if (a.tableau || a.idx) { await appliquerAffectation(a, io); continue; } // un tableau n'est pas restitué après la commande
      let v = await developperTexteDe(a.valeur, io);
      if (a.ajout) v = (lire(a.nom) ?? '') + v;
      anciennes.push([a.nom, vars.get(a.nom), vars.has(a.nom)]);
      vars.set(a.nom, v);
      exportes.add(a.nom);
    }
    try {
      return await avecRedirs(n.redirs, io, (i) => { litterauxCourants = lits.size > 0 ? lits : null; return lancerArgv(argv, i); });
    } finally {
      litterauxCourants = null;
      for (const [nom, ancienne, existait] of anciennes.reverse()) { if (existait) vars.set(nom, ancienne); else { vars.delete(nom); exportes.delete(nom); } }
    }
  }

  async function lancerArgv(argv, io, { sansFonctions = false, dejaAlias = new Set(), standard = false } = {}) {
    const nom = argv[0];
    // alias : remplacé une fois (pas de boucle)
    if (!sansFonctions && alias.has(nom) && !dejaAlias.has(nom) && options.shopt.expand_aliases !== false) { // le terminal est interactif : les alias marchent sauf « shopt -u expand_aliases »
      const r = analyserScript(alias.get(nom));
      const unique = r.ast?.cmds.length === 1 && r.ast.cmds[0].t === 'simple' ? r.ast.cmds[0] : null;
      if (unique && unique.mots.length > 0) {
        const debutArgv = await developperMots(unique.mots, io);
        return lancerArgv([...debutArgv, ...argv.slice(1)], io, { sansFonctions, dejaAlias: new Set([...dejaAlias, nom]) });
      }
      if (r.ast) return exec(r.ast, io);
    }
    if (!sansFonctions && fonctions.has(nom)) return appelerFonction(fonctions.get(nom), argv.slice(1), io, nom);
    if (recherche.estBuiltin(nom)) return appelerCommande(commandes[nom], nom, argv.slice(1), io);
    const systeme = nom.includes('/') ? recherche.programmeSysteme(nom) : null; // « /usr/bin/ls » : le programme du terminal
    if (systeme !== null) return appelerCommande(commandes[systeme], systeme, argv.slice(1), io);
    if (!nom.includes('/')) { // un nom simple : la table de hachage, puis les dossiers de PATH
      const r = standard ? (recherche.dansChemin(nom, CHEMIN_DEFAUT)[0] ?? null) : recherche.pourLancer(nom, cheminVar());
      if (r === null) {
        io.err(`${cheminVar() === undefined && !standard ? T.erreurs.autre(nom, T.script.aucunFichier) : T.erreurs.inconnue(nom)}\n`);
        return 127;
      }
      if (r.systeme) return appelerCommande(commandes[nom], nom, argv.slice(1), io);
      return lancerArgv([r.chemin, ...argv.slice(1)], io, { sansFonctions: true });
    }
    {
      const c = h.chemin(nom);
      if (!h.existe(c)) { io.err(`${T.erreurs.autre(nom, T.script.aucunFichier)}\n`); return 127; }
      if (h.type(c) === 'dossier') { io.err(`${T.erreurs.autre(nom, T.script.estDossier)}\n`); return 126; }
      if (!h.droit(c, 1)) { io.err(`${T.erreurs.autre(nom, T.script.permissionRefusee)}\n`); return 126; } // comme sous Linux : il faut le droit d'exécution (chmod +x)
      const lu = decoderBrut(h.lireOctets(c));
      if (!lu.binaire) return lancerScript(lu.texte, nom, argv.slice(1), io, true);
      io.err(`${T.erreurs.autre(nom, T.script.nonExecutable)}\n`); return 126;
    }
    io.err(`${T.erreurs.inconnue(nom)}\n`);
    return 127;
  }

  async function appelerFonction(corps, args, io, nom) {
    if (profFonctions >= MAX_FONCTIONS_IMBRIQUEES) throw new ErreurExec(T.script.recursion);
    profFonctions++;
    const ancien = params;
    params = { args, nom: ancien.nom };
    const portee = new Map(); portees.push(portee);
    pileAppels.push({ nom, ligne: ligneCourante, fichier: fichiersFonctions.get(nom) ?? fichierCourant ?? params.nom }); majPile(); niveauErr++;
    try {
      let code;
      if (setoOn('functrace') && pieges.has('DEBUG')) await avantCommande(commandeCourante, io); // avec « set -T » : DEBUG aussi à l'entrée de la fonction (BASH_COMMAND reste l'appel)
      try { code = await exec(corps, io); } catch (e) { if (e instanceof Retour) code = e.code; else throw e; }
      return await piegeRetour(code, io);
    } finally { portees.pop(); if (portee.traceLocal) for (const k of portee.traceLocal) trace.delete(k);
      if (portee.casseAvant) for (const [k, v] of portee.casseAvant) { if (v === undefined) casse.delete(k); else casse.set(k, v); } params = ancien; profFonctions--; niveauErr--; pileAppels.pop(); majPile(); }
  }
  /** La pile d'appels, du plus récent au plus ancien, avec « main » en bas pour un script lancé par `bash fichier` : ce que lit `caller`. */
  let pileInterne = { noms: [], lignes: [], fichiers: [] };
  function majPile() {
    const noms = [...pileAppels].reverse().map((x) => x.nom); const lignes = [...pileAppels].reverse().map((x) => String(x.ligne));
    const fichiers = [...pileAppels].reverse().map((x) => x.fichier);
    if (enFichier) { noms.push('main'); lignes.push('0'); fichiers.push(racineFichier); }
    pileInterne = { noms, lignes, fichiers };
    const tabDe = (liste) => { const tab = new Tab(false); liste.forEach((x, i) => tab.m.set(i, x)); return tab; };
    // comme bash : FUNCNAME n'existe que pendant une vraie fonction (un « source » ou le niveau principal d'un script ne suffisent pas), BASH_LINENO et BASH_SOURCE dès qu'il y a un niveau
    if (pileAppels.some((x) => x.nom !== 'source' && x.nom !== '.')) tabs.set('FUNCNAME', tabDe(noms)); else tabs.delete('FUNCNAME');
    if (lignes.length > 0) { tabs.set('BASH_LINENO', tabDe(lignes)); tabs.set('BASH_SOURCE', tabDe(fichiers)); } else { tabs.delete('BASH_LINENO'); tabs.delete('BASH_SOURCE'); }
  }
  /** Le piège RETURN : il s'exécute quand finit l'appel (fonction ou « source ») où il a été posé, ou tous avec « set -T » ; `$?` est conservé. */
  async function piegeRetour(code, io, source = false) {
    const a = pieges.get('RETURN');
    if (!a || dansPiegeRetour || !(source || setoOn('functrace') || (piegeRetourAppel !== null && pileAppels.at(-1) === piegeRetourAppel))) return code;
    dansPiegeRetour = true;
    try { await executerTexte(a, io); } finally { dansPiegeRetour = false; vars.set('?', String(code)); } // dans le piège, `$?` est celui d'avant « return »
    return code;
  }

  const ARRET_AU_PREMIER_MOT = new Set(['timeout', 'env', 'xargs', 'awk']);
  /** Le texte de `--help` ou `--version` si l'appel le demande (options lues dans l'ordre, arrêt à `--` et, pour certains outils, au premier mot qui n'en est pas une) ; sinon `null`. */
  function demandeAideGnu(nom, args) {
    const gnu = AIDE_GNU[nom];
    if (gnu === undefined) return null;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') return null;
      if (a === '--help') return gnu.aide;
      if (a === '--version') return gnu.version;
      if (ARRET_AU_PREMIER_MOT.has(nom) && (a[0] !== '-' || a === '-')) return null; // « timeout 5 cmd --help » : l'option appartient à cmd
    }
    return null;
  }
  // Les commandes qui peuvent modifier des centaines de fichiers d'un coup : une seule notification et un seul enregistrement à la fin
  // (avant : une par fichier, soit 3 000 redessins de l'explorateur pour un `cp -r` ; audit, point P). Pas les commandes qui peuvent durer
  // sans fin (sleep, tail -f, read…) : un groupe ouvert retiendrait les notifications.
  const COMMANDES_EN_GROUPE = new Set(['cp', 'mv', 'rm', 'rmdir', 'mkdir', 'touch', 'chmod', 'chown', 'chgrp', 'ln', 'install', 'tar', 'zip', 'unzip', 'gzip', 'gunzip', 'split', 'csplit', 'find', 'truncate', 'dd', 'rsync']);
  async function appelerCommande(f, nom, args, io) {
    const demande = demandeAideGnu(nom, args); // « --help » / « --version » : le texte du vrai outil, comme avant toute autre chose
    if (demande !== null) { if (demande !== '') io.out(demande); return 0; }
    const entree = io.entree; let lu = false;
    const ctx = {
      args, code: 0, effacer: false, quitter: false, xpgEcho: shoptOn('xpg_echo'), tty: io.tty === true, couleur: io.tty === true && h.couleurs !== false, entree, io,
      flux: { sortie: '', erreur: '' },
      /** Appelle `f` si l'utilisateur interrompt (Ctrl+C) pendant la commande ; retourne la fonction qui annule l'inscription. */
      surInterruption(f) { surInterruptions.add(f); return () => surInterruptions.delete(f); },
      out(s) { this.flux.sortie += s; },
      err(s) { this.flux.erreur += `${s}\n`; },
    };
    Object.defineProperty(ctx, 'stdin', { get() { lu = true; return entree ? entree.texte.slice(entree.pos) : null; }, enumerable: true });
    const livrer = () => {
      if (lu && entree) entree.pos = entree.texte.length;
      if (ctx.effacer) { etat.effacer = true; etat.signalerEffacer?.(); }
      if (ctx.quitter) etat.quitter = true;
      if (ctx.flux.erreur) io.err(ctx.flux.erreur);
      if (ctx.flux.sortie) io.out(ctx.flux.sortie);
    };
    try { await (COMMANDES_EN_GROUPE.has(nom) && typeof h.disque?.groupe === 'function' ? h.disque.groupe(() => f(ctx)) : f(ctx)); } catch (e) {
      if (e instanceof Signal || e instanceof ErreurExec) { livrer(); throw e; }
      ctx.err(T.erreurs.autre(nom, String(e?.message ?? e))); ctx.code = 1;
    }
    livrer();
    if (ecritureFermee) { ecritureFermee = false; io.err(`${T.erreurs.autre(nom, T.script.erreurEcriture)}\n`); if (ctx.code === 0) ctx.code = 1; }
    return ctx.code;
  }

  /** Exécute un texte de script (sh, source, eval). `sous` : dans un sous-shell (sh) ou dans le shell courant (source, eval). */
  async function executerTexte(texte, io, { nom = null, args = null } = {}) {
    const r = analyserScript(texte);
    if (r.erreur) { io.err(`${messageAnalyse(r.erreur)}\n`); return 2; }
    const ancien = params;
    if (args !== null) params = { args, nom: nom ?? ancien.nom };
    try { return await execHaut(r.ast, io); } catch (e) { if (e instanceof Retour) return e.code; throw e; } finally { if (args !== null) params = ancien; }
  }
  /** Un script lancé dans son propre sous-shell : `exit` ne le quitte que lui, et son piège EXIT s'exécute à la fin. */
  async function lancerScript(texte, nom, args, io, fichier = false) {
    return sousShell(async () => {
      pieges.delete('EXIT'); pieges.delete('DEBUG'); // un autre bash n'hérite pas du piège DEBUG
      const avant = enScript; enScript = true; const avantFichier = enFichier; const avantRacine = racineFichier; const avantCourant = fichierCourant; enFichier = fichier; if (fichier) { racineFichier = nom; fichierCourant = null; } majPile();
      let code;
      try { code = await executerTexte(texte, io, { nom, args }); } catch (e) { if (e instanceof Sortie) code = e.code; else throw e; } finally { enScript = avant; enFichier = avantFichier; racineFichier = avantRacine; fichierCourant = avantCourant; majPile(); }
      return finDeScript(code, io);
    }, null, true);
  }
  async function finDeScript(code, io) {
    const p = pieges.get('EXIT');
    if (p) { pieges.delete('EXIT'); await executerTexte(p, io); }
    return code;
  }

  function messageAnalyse(e) {
    if (e.type === 'guillemet') return T.erreurs.guillemet;
    if (e.type === 'subst') return T.erreurs.syntaxe(T.script.analyse.subst(e.pres));
    if (e.type === 'tableau') return T.erreurs.syntaxe(T.script.analyse.tableau);
    if (e.type === 'heredoc') return T.erreurs.syntaxe(T.script.analyse.heredoc(e.pres));
    return T.erreurs.syntaxe(e.pres === '' ? T.script.analyse.fin : T.erreurs.pres(e.pres));
  }

  // ---------------------------------------------------------------------------------------------- builtins
  const lireLigneDe = async (ctx, invite, source = ctx.entree) => {
    if (source) {
      const e = source;
      if (e.pos >= e.texte.length) return null;
      let f = e.texte.indexOf('\n', e.pos);
      const fin = f < 0;
      if (fin) f = e.texte.length;
      const l = e.texte.slice(e.pos, f);
      e.pos = fin ? f : f + 1;
      return { texte: l, complet: !fin };
    }
    if (h.lireLigne) { const l = await h.lireLigne(invite); return l === null ? null : { texte: l, complet: true }; }
    return null;
  };

  const builtins = {
    ':': () => {},
    true: () => {},
    false(ctx) { ctx.code = 1; },
    test(ctx) { return testCmd(ctx, ctx.args, 'test'); },
    '['(ctx) {
      if (ctx.args.at(-1) !== ']') { ctx.err(T.erreurs.autre('[', T.script.test.fermeture)); ctx.code = 2; return undefined; }
      return testCmd(ctx, ctx.args.slice(0, -1), '[');
    },
    exit(ctx) {
      const v = ctx.args[0];
      if (v !== undefined && !/^-?\d+$/.test(v)) { ctx.err(T.erreurs.nombre('exit', v)); throw new Sortie(2); }
      throw new Sortie(v === undefined ? Number(vars.get('?') ?? 0) : ((Number(v) % 256) + 256) % 256);
    },
    return(ctx) {
      if (profFonctions === 0 && !enScript) { ctx.err(T.erreurs.autre('return', T.script.retour)); ctx.code = 2; return; }
      const v = ctx.args[0];
      throw new Retour(v === undefined ? Number(vars.get('?') ?? 0) : Number(v) || 0);
    },
    break(ctx) { rupture(ctx, 'break'); },
    continue(ctx) { rupture(ctx, 'continue'); },
    shift(ctx) {
      const k = ctx.args[0] === undefined ? 1 : Number(ctx.args[0]);
      if (!Number.isInteger(k) || k < 0) { ctx.err(T.erreurs.nombre('shift', ctx.args[0])); ctx.code = 1; return; }
      if (k > params.args.length) { ctx.code = 1; return; }
      params = { ...params, args: params.args.slice(k) };
    },
    local(ctx) {
      if (portees.length === 0) { ctx.err(T.erreurs.autre('local', T.script.localHorsFonction)); ctx.code = 1; return; }
      declarer(ctx, 'local', { local: true, herite: false });
    },
    declare(ctx) { declarer(ctx, 'declare'); },
    typeset(ctx) { declarer(ctx, 'typeset'); },
    readonly(ctx) {
      if (litterauxCourants || ctx.args.some((a) => /^-[a-zA-Z]*[aA]/.test(a))) { declarer(ctx, 'readonly', { local: false, ro: true }); return; }
      for (const a of ctx.args) {
        const m = /^([A-Za-z_]\w*)(?:=(.*))?$/s.exec(a);
        if (!m) { ctx.err(T.erreurs.autre('readonly', T.script.identifiant(a))); ctx.code = 1; continue; }
        if (m[2] !== undefined) affecter(m[1], m[2]);
        if (m[2] === undefined && lire(m[1]) === undefined && !trouverTab(m[1])) sansValeur.add(m[1]);
        lectureSeule.add(m[1]);
      }
    },
    export(ctx) {
      let afficher = ctx.args.length === 0; let retirer = false; let finOptions = false;
      for (const a of ctx.args) {
        if (!finOptions && a === '--') { finOptions = true; continue; }
        if (!finOptions && /^-[a-zA-Z]+$/.test(a)) {
          for (const l of a.slice(1)) {
            if (l === 'p') afficher = true; else if (l === 'n') retirer = true; else if (l === 'f') { /* fonctions exportées : sans effet ici */ } else { ctx.err(T.erreurs.autre('export', `-${l}: invalid option`)); ctx.err('export: usage: export [-fn] [name[=value] ...] or export -p'); ctx.code = 2; return; }
          }
          continue;
        }
        const m = /^([A-Za-z_]\w*)(\+?)=(.*)$/s.exec(a);
        if (m) { affecter(m[1], (m[2] ? (lire(m[1]) ?? '') : '') + m[3]); if (retirer) exportes.delete(m[1]); else exportes.add(m[1]); } else if (estId(a)) { if (retirer) exportes.delete(a); else { exportes.add(a); if (lire(a) === undefined && !trouverTab(a)) sansValeur.add(a); } }
        else { ctx.err(T.erreurs.autre('export', T.script.identifiant(a))); ctx.code = 1; }
      }
      if (afficher) for (const k of [...exportes].sort()) { if (vars.has(k)) ctx.out(`declare -x ${k}="${vars.get(k).replace(/(["\\$`])/g, '\\$1')}"\n`); else if (sansValeur.has(k)) ctx.out(`declare -x ${k}\n`); }
    },
    async unset(ctx) {
      let fonction = false; let refVar = false;
      for (const a of ctx.args) {
        if (a === '-f') { fonction = true; continue; }
        if (a === '-v') { fonction = false; continue; }
        const el = !fonction && !refVar ? /^([A-Za-z_]\w*)\[(.*)\]$/s.exec(a) : null;
        if (el) { // unset 'a[1]' : un seul élément
          try {
            const tab = trouverTab(el[1]);
            if (lectureSeule.has(el[1])) throw new ErreurExec(T.script.lectureSeule(el[1]));
            if (el[2] === '@' || el[2] === '*') supprimerVar(el[1]); else if (tab) tab.m.delete(await cleDe(tab, el[2], ctx.io)); else if (el[2] === '0' && lire(el[1]) !== undefined) supprimerVar(el[1]);
          } catch (e) { if (e instanceof ErreurExec) { ctx.err(e.message); ctx.code = 1; } else throw e; }
          continue;
        }
        if (a === '-n') { refVar = true; continue; }
        if (fonction) fonctions.delete(a); else if (a !== '?') { try { supprimerVar(a, refVar); } catch (e) { if (e instanceof ErreurExec) { ctx.err(e.message); ctx.code = 1; } else throw e; } }
      }
    },
    set(ctx) { return setCmd(ctx); },
    env(ctx) {
      const args = [...ctx.args]; const aff = [];
      if (args[0] !== undefined && /^-[A-Za-z]/.test(args[0]) && !['-i', '-0', '-u', '-C', '-S', '-v'].includes(args[0].slice(0, 2)) && !/^--/.test(args[0])) { ctx.err(T.erreurs.option('env', args[0])); ctx.code = 125; return undefined; }
      while (args.length > 0 && /^[A-Za-z_]\w*=/.test(args[0])) aff.push(args.shift());
      if (args.length === 0) {
        for (const k of [...exportes].sort()) if (vars.has(k)) ctx.out(`${k}=${vars.get(k)}\n`);
        return undefined;
      }
      return (async () => {
        const anciennes = aff.map((a) => { const [k, ...v] = a.split('='); const o = [k, vars.get(k), vars.has(k)]; vars.set(k, v.join('=')); return o; });
        try { ctx.code = await lancerArgv(args, ctx.io); } finally { for (const [k, v, e] of anciennes) { if (e) vars.set(k, v); else vars.delete(k); } }
      })();
    },
    printenv(ctx) {
      const faux = ctx.args.find((a) => /^-[A-Za-z]/.test(a));
      if (faux !== undefined) { ctx.err(T.erreurs.option('printenv', faux)); ctx.code = 2; return; }
      if (ctx.args.length === 0) { for (const k of [...exportes].sort()) if (vars.has(k)) ctx.out(`${k}=${vars.get(k)}\n`); return; }
      for (const a of ctx.args) { if (exportes.has(a) && vars.has(a)) ctx.out(`${vars.get(a)}\n`); else ctx.code = 1; }
    },
    alias(ctx) {
      if (ctx.args.length === 0) { for (const [k, v] of [...alias].sort(([a], [b]) => (a < b ? -1 : 1))) ctx.out(`alias ${k}=${guillemeter(v)}\n`); return; }
      for (const a of ctx.args) {
        const i = a.indexOf('=');
        if (i < 0) { if (alias.has(a)) ctx.out(`alias ${a}=${guillemeter(alias.get(a))}\n`); else { ctx.err(T.erreurs.autre('alias', T.script.aliasInconnu(a))); ctx.code = 1; } continue; }
        const nom = a.slice(0, i);
        if (!/^[^\s=$`'"\\|&;<>()]+$/.test(nom)) { ctx.err(T.erreurs.autre('alias', T.script.identifiant(nom))); ctx.code = 1; continue; }
        alias.set(nom, a.slice(i + 1));
      }
    },
    unalias(ctx) {
      for (const a of ctx.args) { if (a === '-a') alias.clear(); else if (!alias.delete(a)) { ctx.err(T.erreurs.autre('unalias', T.script.aliasInconnu(a))); ctx.code = 1; } }
    },
    type(ctx) { noms.type(ctx); },
    hash(ctx) { noms.hash(ctx); },
    enable(ctx) { noms.enable(ctx); },
    builtin(ctx) { return noms.builtin(ctx); },
    which(ctx) { noms.which(ctx); },
    id(ctx) { systeme.id(ctx); },
    groups(ctx) { systeme.groups(ctx); },
    tty(ctx) { systeme.tty(ctx); },
    nice(ctx) { return systeme.nice(ctx); },
    nohup(ctx) { return systeme.nohup(ctx); },
    ulimit(ctx) { systeme.ulimit(ctx); },
    compgen(ctx) { completion.compgen(ctx); },
    complete(ctx) { completion.complete(ctx); },
    compopt(ctx) { completion.compopt(ctx); },
    bind(ctx) { completion.bind(ctx); },
    suspend(ctx) { completion.suspend(ctx); },
    logout(ctx) { completion.logout(ctx); },
    exec(ctx) { return execCmd(ctx); },
    command(ctx) {
      const args = [...ctx.args]; let v = false; let verbeux = false; let standard = false;
      for (;;) { // les options : -p -v -V (dans n'importe quel ordre, -- les termine)
        const a = args[0];
        if (a === '--') { args.shift(); break; }
        if (!/^-[pvV]+$/.test(a ?? '')) break;
        for (const l of a.slice(1)) { if (l === 'p') standard = true; else if (l === 'v') v = true; else { v = true; verbeux = true; } }
        args.shift();
      }
      if (args.length === 0) return undefined;
      if (v) { noms.commandDecrire(ctx, args, { verbeux, standard }); return undefined; }
      return (async () => { ctx.code = await lancerArgv(args, ctx.io, { sansFonctions: true, standard }); })();
    },
    eval(ctx) { return (async () => { ctx.code = await executerTexte(ctx.args.join(' '), ctx.io); })(); },
    source(ctx) { return sourceCmd(ctx, 'source'); },
    '.'(ctx) { return sourceCmd(ctx, '.'); },
    sh(ctx) { return shCmd(ctx, 'sh'); },
    bash(ctx) { return shCmd(ctx, 'bash'); },
    read(ctx) { return readCmd(ctx); },
    let(ctx) {
      if (ctx.args.length === 0) { ctx.err(T.erreurs.manque('let', 'expression')); ctx.code = 1; return; }
      let v = 0;
      for (const a of ctx.args) v = calculer(a);
      ctx.code = v !== 0 ? 0 : 1;
    },
    expr(ctx) { exprCmd(ctx); },
    printf(ctx) {
      let args = [...ctx.args]; let cible = null; // « -v var » et « -- » se lisent dans n'importe quel ordre avant le format
      for (;;) {
        if (args[0] === '-v') {
          if (args[1] === undefined) { ctx.err(T.erreurs.autre('printf', "-v: option requires an argument")); ctx.err('printf: usage: printf [-v var] format [arguments]'); ctx.code = 2; return; }
          cible = args[1]; args = args.slice(2);
        } else if (args[0] === '--') { args.shift(); break; } else if (/^-./.test(args[0] ?? '')) {
          ctx.err(T.erreurs.option('printf', args[0].slice(0, 2))); ctx.err('printf: usage: printf [-v var] format [arguments]'); ctx.code = 2; return;
        } else break;
      }
      if (args.length === 0) { ctx.err(T.erreurs.manque('printf', 'format')); ctx.code = 2; return; }
      if (cible !== null) {
        const elem = /^([A-Za-z_][A-Za-z0-9_]*)\[(.*)\]$/s.exec(cible); // « a[1] », « m[clé] » : un élément de tableau
        if (!elem && !estId(cible)) { ctx.err(T.erreurs.autre('printf', T.script.identifiant(cible))); ctx.code = 2; return; }
        const texte = formaterPrintf(args[0], args.slice(1));
        return (async () => { // comme bash : une variable en lecture seule affiche l'erreur et rend 1, sans arrêter le script
          try { if (elem) ecrireElem(elem[1], await cleDe(trouverTab(elem[1]), elem[2], ctx.io), texte); else affecter(cible, texte); } catch (e) { if (!(e instanceof ErreurExec)) throw e; ctx.err(T.erreurs.autre('printf', e.message)); ctx.code = 1; }
        })();
      }
      ctx.out(formaterPrintf(args[0], args.slice(1)));
    },
    trap(ctx) { return trapCmd(ctx); },
    wait(ctx) { return waitCmd(ctx); },
    jobs(ctx) { jobsCmd(ctx); },
    kill(ctx) { return killCmd(ctx); },
    fg(ctx) { return fgCmd(ctx); },
    bg(ctx) { bgCmd(ctx); },
    disown(ctx) { disownCmd(ctx); },
    async sleep(ctx) {
      const args = ctx.args.filter((a) => a !== '--');
      const faux = args.find((a) => /^-[A-Za-z]/.test(a)) ?? null;
      if (faux !== null) { ctx.err(T.erreurs.option('sleep', faux)); ctx.code = 1; return; }
      if (args.length === 0) { ctx.err(T.erreurs.manque('sleep', 'chemin')); ctx.code = 1; return; }
      let total = 0;
      for (const a of args) {
        const m = /^(\d*\.?\d+|\d+\.)([smhd]?)$/.exec(a);
        if (!m) { ctx.err(T.erreurs.gnu.divers('intervalle', 'sleep', a)); ctx.code = 1; return; }
        total += Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2] || 's']);
      }
      await attendre(Math.min(total, 5) * 1000);
    },
    xargs(ctx) { return xargsCmd(ctx); },
    timeout(ctx) { return timeoutCmd(ctx); },
    umask(ctx) { umaskCmd(ctx); },
    caller(ctx) { callerCmd(ctx); },
    yes(ctx) {
      const ligne = `${ctx.args.length === 0 ? 'y' : ctx.args.join(' ')}\n`;
      ctx.out(ligne.repeat(Math.ceil(LIMITE_SORTIE / ligne.length))); // sans fin dans un vrai terminal : ici jusqu'à la limite de sortie (`yes | head` fonctionne)
    },
    getopts(ctx) { getoptsCmd(ctx); },
    shopt(ctx) { shoptCmd(ctx); },
    mapfile(ctx) { return mapfileCmd(ctx, 'mapfile'); },
    readarray(ctx) { return mapfileCmd(ctx, 'readarray'); },
  };
  let enScript = false;

  /** `exec [-cl] [-a nom] [commande [args…]]` : la commande remplace le shell, qui se termine avec son code. Sans commande, rien à faire ici (les redirections seules sont traitées avec les descripteurs). */
  async function execCmd(ctx) {
    const args = [...ctx.args]; let vide = false;
    while (args.length > 0 && /^-./.test(args[0])) {
      const a = args.shift();
      if (a === '--') break;
      for (let k = 1; k < a.length; k++) {
        const l = a[k];
        if (l === 'c') vide = true; else if (l === 'l') { /* argv[0] précédé d'un tiret : sans effet ici */ } else if (l === 'a') { if (k + 1 === a.length) args.shift(); break; } else { ctx.err(T.erreurs.autre('exec', `-${l}: invalid option`)); ctx.err('exec: usage: exec [-cl] [-a name] [command [argument ...]] [redirection ...]'); ctx.code = 2; return; }
      }
    }
    if (args.length === 0) return;
    const nom = args[0];
    const echec = (message, code) => {
      ctx.err(message); ctx.code = code;
      if (!interactif && !shoptOn('execfail')) throw new Sortie(code); // un shell non interactif s'arrête si l'exec échoue (sauf « shopt -s execfail »)
    };
    if (nom.includes('/')) {
      const c = h.chemin(nom);
      if (recherche.programmeSysteme(nom) === null) {
        if (!h.existe(c)) { echec(`${nom}: ${T.script.aucunFichier}`, 127); return; }
        if (h.type(c) === 'dossier') { echec(`${nom}: ${T.script.estDossier}`, 126); return; }
        if (!h.droit(c, 1)) { echec(`${nom}: ${T.script.permissionRefusee}`, 126); return; }
      }
    } else if (!existeProgramme(nom)) { echec(T.erreurs.autre('exec', T.script.pasTrouve(nom)), 127); return; }
    const avant = vide ? [...exportes] : null;
    if (vide) exportes.clear();
    let code;
    try { code = await lancerArgv(args, ctx.io, { sansFonctions: true }); } finally { if (avant) for (const x of avant) exportes.add(x); }
    throw new Sortie(code);
  }

  function rupture(ctx, genre) {
    const k = ctx.args[0] === undefined ? 1 : Number(ctx.args[0]);
    if (!Number.isInteger(k) || k < 1) { ctx.err(T.erreurs.nombre(genre, ctx.args[0])); ctx.code = 1; return; }
    throw new Rupture(genre, k);
  }

  function testCmd(ctx, args, nom) {
    try { ctx.code = evaluerTest(args, hooksTest()) ? 0 : 1; } catch (e) {
      if (e instanceof ErreurTest) { ctx.err(T.erreurs.autre(nom, erreurTest(e))); ctx.code = 2; } else throw e;
    }
  }

  /** « declare -a a=([0]="x") » : la ligne qui décrit un tableau (format de bash). */
  const decrireTab = (nom, tab) => (tab.nu && tab.m.size === 0 ? `declare -${drapeauxDe(nom) || (tab.assoc ? 'A' : 'a')} ${nom}\n` : `declare -${drapeauxDe(nom) || (tab.assoc ? 'A' : 'a')} ${nom}=(${tab.cles().map((k) => `[${k}]=${valeurDq(tab.m.get(k))}`).join(' ')}${tab.assoc ? ' ' : ''})\n`);
  const decrireTabSet = (nom, tab) => `${nom}=(${tab.cles().map((k) => `[${k}]=${valeurDq(tab.m.get(k))}`).join(' ')}${tab.assoc ? ' ' : ''})\n`;
  /** Tous les tableaux visibles (les locaux masquent les globaux). */
  function tousLesTabs() {
    const r = new Map(tabs);
    for (const m of portees) for (const [k, v] of m) { if (v instanceof Tab) r.set(k, v); else r.delete(k); }
    return r;
  }

  /** declare / typeset / local / readonly. opts : { local (forcé), herite (une variable locale reprend la valeur existante), ro }. */
  function declarer(ctx, nomCmd, opts = {}) {
    let entier = false; let ro = opts.ro === true; let ex = false; let afficher = false; let local = opts.local ?? portees.length > 0; let typeTab = null; let nameref = false; let sansRef = false; let sansEntier = false; let tr = false; let sansTrace = false; let modeFonction = null; const casses = new Set(); const sansCasse = new Set(); let listerCasse = null;
    const lits = litterauxCourants ?? new Map(); litterauxCourants = null;
    const noms = [];
    for (const a of ctx.args) {
      if (a === '+n') { sansRef = true; continue; }
      if (a === '+i') { sansEntier = true; continue; }
      if (a === '+t') { sansTrace = true; continue; }
      if (/^\+[luc]$/.test(a)) { sansCasse.add(a[1]); continue; }
      if (/^-[a-zA-Z]+$/.test(a)) {
        for (const f of a.slice(1)) {
          if (f === 'n') nameref = true; else if (f === 'i') entier = true; else if (f === 'r') ro = true; else if (f === 'x') ex = true; else if (f === 't') tr = true; else if (f === 'p') afficher = true; else if (f === 'g') local = false;
          else if (f === 'l' || f === 'u' || f === 'c') casses.add(f);
          else if (f === 'a' || f === 'A') typeTab = f;
          else if (f === 'f' || f === 'F') modeFonction = f;
          else { ctx.err(T.erreurs.option(nomCmd, `-${f}`)); ctx.code = 2; return; }
        }
      } else noms.push(a);
    }
    if (modeFonction !== null) { // declare -f [nom…] : le texte des fonctions ; -F : seulement « declare -f nom »
      const liste = noms.length > 0 ? noms : [...fonctions.keys()].sort();
      for (const k of liste) { if (!fonctions.has(k)) { ctx.code = 1; continue; } ctx.out(modeFonction === 'F' ? (noms.length > 0 ? `${k}\n` : `declare -f ${k}\n`) : `${texteFonction(k)}\n`); }
      return;
    }
    if (noms.length === 0 && !afficher && ctx.args.length === 0 && nomCmd !== 'readonly') { listerVariables(ctx); return; } // « declare » seul : comme « set »
    if (noms.length === 0 || afficher) {
      const tous = tousLesTabs();
      if (noms.length === 0 && casses.size === 1 && !typeTab) { // declare -l : les variables en minuscules automatiques, comme `declare -i`
        const att = [...casses][0];
        for (const k of [...casse.keys()].filter((c) => casse.get(c) === att).sort()) { const v = lire(k); if (v !== undefined) ctx.out(`declare -${drapeauxDe(k)} ${k}=${valeurDq(v)}\n`); }
        return;
      }
      if (noms.length === 0 && typeTab) { for (const [k, t] of [...tous].sort(([a], [b]) => (a < b ? -1 : 1))) if (t.assoc === (typeTab === 'A')) ctx.out(decrireTab(k, t)); return; }
      const liste = noms.length ? noms : [...new Set([...vars.keys(), ...tous.keys(), ...refs.keys(), ...sansValeur])].filter((k) => k !== '?').sort();
      const sansVal = (k) => { for (let i = portees.length - 1; i >= 0; i--) if (portees[i].has(k)) return portees[i].get(k) === undefined; return sansValeur.has(k) && !vars.has(k) && !tabs.has(k); };
      for (const k of liste) {
        const rf = refsActives ? refDe(k) : null;
        if (rf) { ctx.out(rf.cible === '' ? `declare -n ${k}\n` : `declare -n ${k}="${echapperDq(rf.cible)}"\n`); continue; }
        if (tous.has(k)) { ctx.out(decrireTab(k, tous.get(k))); continue; }
        const v = lire(k);
        if (v !== undefined) ctx.out(`declare -${drapeauxDe(k) || '-'} ${k}=${valeurDq(v)}\n`);
        else if (sansVal(k)) ctx.out(`declare -${drapeauxDe(k) || '-'} ${k}\n`);
        else if (noms.length) { ctx.err(T.erreurs.autre(nomCmd, T.script.pasTrouve(k))); ctx.code = 1; }
      }
      return;
    }
    for (const a of noms) {
      const m = /^([A-Za-z_]\w*)(?:=(.*))?$/s.exec(a);
      if (!m) { ctx.err(T.erreurs.autre(nomCmd, T.script.identifiant(a))); ctx.code = 1; continue; }
      const nom = m[1];
      let v = m[2];
      if (nameref || sansRef) {
        const existante = refsActives ? refDe(nom) : null;
        if (sansRef) { // declare +n r : r redevient une variable ordinaire qui contient le nom qu'elle désignait
          if (existante) { if (local) portees.at(-1).set(nom, existante.cible); else { refs.delete(nom); vars.set(nom, existante.cible); } }
          continue;
        }
        const cible = v ?? existante?.cible ?? (local ? '' : (vars.get(nom) ?? ''));
        if (cible !== '' && !/^[A-Za-z_][A-Za-z0-9_]*(\[.*\])?$/s.test(cible)) { ctx.err(T.erreurs.autre(nomCmd, T.script.refInvalide(cible))); ctx.code = 1; continue; }
        if (cible === nom) { ctx.err(T.erreurs.autre(nomCmd, T.script.refCirculaire(nom))); ctx.code = 1; continue; }
        refsActives = true;
        if (local) portees.at(-1).set(nom, new Ref(cible)); else { vars.delete(nom); tabs.delete(nom); refs.set(nom, new Ref(cible)); }
        if (ro) lectureSeule.add(nom);
        continue;
      }
      let attr; // 'l', 'u', 'c' : le nouvel attribut ; null : le retirer ; undefined : ne rien changer. Deux attributs de casse demandés ensemble s'annulent, comme dans bash.
      if (casses.size >= 2) attr = null; else if (casses.size === 1) attr = [...casses][0];
      else for (const c of sansCasse) if (casse.get(nom) === c) attr = null;
      if (attr !== undefined) {
        if (local && portees.length > 0) { const sc = portees.at(-1); sc.casseAvant ??= new Map(); if (!sc.casseAvant.has(nom)) sc.casseAvant.set(nom, casse.get(nom)); }
        if (attr === null) casse.delete(nom); else casse.set(nom, attr);
      }
      try {
        if (lectureSeule.has(nom) && (v !== undefined || lits.has(nom) || typeTab)) throw new ErreurExec(T.script.lectureSeule(nom));
        const lit = lits.get(nom);
        if (typeTab || lit) {
          const portee = local ? portees.at(-1) : null;
          let tab = portee ? (portee.get(nom) instanceof Tab ? portee.get(nom) : null) : (tabs.get(nom) ?? null);
          const assoc = typeTab ? typeTab === 'A' : (tab?.assoc ?? false);
          if (!tab || tab.assoc !== assoc) {
            const sc = portee ? portee.get(nom) : vars.get(nom);
            tab = new Tab(assoc); tab.nu = true;
            if (typeof sc === 'string' && sc !== '') tab.m.set(assoc ? '0' : 0, sc);
            if (portee) portee.set(nom, tab); else { vars.delete(nom); tabs.set(nom, tab); }
          }
          if (v !== undefined && !lit) { tab.m.set(assoc ? '0' : 0, convCasse(nom, v)); tab.nu = false; }
          if (lit) { if (!lit.ajout) tab.m.clear(); remplirTab(tab, lit.items, lit.ajout, nom); }
        } else {
          if (v !== undefined && entier) v = String(calculer(v));
          if (local) { // une variable locale sans valeur n'est pas définie (elle cache celle du dehors) ; « local y » après « local y=2 » garde 2
            const sc = portees.at(-1);
            if (v !== undefined) sc.set(nom, convCasse(nom, v)); else if (!sc.has(nom)) sc.set(nom, undefined);
            if (nom === 'OPTIND') getoptsSp = 0;
          } else if (v !== undefined) { affecter(nom, v); sansValeur.delete(nom); } else if (!vars.has(nom) && !trouverTab(nom)) sansValeur.add(nom);
        }
      } catch (e) { if (e instanceof ErreurExec) { ctx.err(T.erreurs.autre(nomCmd, e.message)); ctx.code = 1; continue; } throw e; }
      if (ex) exportes.add(nom);
      if (ro) lectureSeule.add(nom);
      if (entier) entiers.add(nom);
      if (sansEntier) entiers.delete(nom);
      if (tr) { trace.add(nom); if (local && portees.length > 0) (portees.at(-1).traceLocal ??= []).push(nom); }
      if (sansTrace) trace.delete(nom);
    }
  }

  /** Un nom de signal ou de piège (« INT », « SIGINT », « 2 », « EXIT », « 0 », « ERR », « RETURN »…) → la clé de `pieges`, ou null. */
  function clePiege(spec) {
    const t = String(spec).toUpperCase().replace(/^SIG(?=.)/, '');
    if (t === 'EXIT' || t === '0') return 'EXIT';
    if (t === 'ERR' || t === 'RETURN' || t === 'DEBUG') return t;
    if (/^\d+$/.test(t)) return NOMS_SIGNAUX.get(Number(t)) ?? null;
    return NUM_PAR_NOM.has(t) ? t : null;
  }
  /** trap [-lp] [[action] signal …] : poser, retirer (« - »), ignorer (« '' ») ou lister les pièges (EXIT, ERR, RETURN et les signaux). */
  async function trapCmd(ctx) {
    const args = [...ctx.args]; let liste = false; let lSignaux = false;
    while (args[0] !== undefined && /^-./.test(args[0]) && args[0] !== '--') {
      for (const l of args.shift().slice(1)) {
        if (l === 'p' || l === 'P') liste = true; else if (l === 'l') lSignaux = true;
        else { ctx.err(T.erreurs.option('trap', `-${l}`)); ctx.err(T.erreurs.trapUsage); ctx.code = 2; return; }
      }
    }
    if (args[0] === '--') args.shift();
    if (lSignaux) { ctx.out(listeDesSignaux()); return; }
    const ordre = ['EXIT', ...[...NOMS_SIGNAUX.keys()].sort((a, b) => a - b).map((n) => NOMS_SIGNAUX.get(n)), 'DEBUG', 'ERR', 'RETURN'];
    const montrer = (cle) => ctx.out(`trap -- '${pieges.get(cle).replace(/'/g, "'\\''")}' ${cle === 'EXIT' || cle === 'ERR' || cle === 'RETURN' || cle === 'DEBUG' ? cle : `SIG${cle}`}\n`);
    if (args.length === 0 || liste) {
      if (args.length === 0) { for (const cle of ordre) if (pieges.has(cle)) montrer(cle); return; }
      for (const spec of args) { const cle = clePiege(spec); if (cle === null) { ctx.err(T.erreurs.signalSpec('trap', spec)); ctx.code = 1; } else if (pieges.has(cle)) montrer(cle); }
      return;
    }
    let action = args.shift(); let specs = args;
    if (specs.length === 0 || /^\d+$/.test(action)) { // « trap INT » ou « trap 2 3 » : on retire les pièges
      specs = [action, ...specs]; action = '-';
      if (specs.length === 1 && clePiege(specs[0]) === null) { ctx.err(T.erreurs.trapUsage); ctx.code = 2; return; }
    }
    for (const spec of specs) {
      const cle = clePiege(spec);
      if (cle === null) { ctx.err(T.erreurs.signalSpec('trap', spec)); ctx.code = 1; continue; }
      if (action === '-') pieges.delete(cle); else pieges.set(cle, action);
      if (cle === 'DEBUG') poseDebug = { f: pileAppels.length, s: niveauSub };
      if (cle === 'RETURN') piegeRetourAppel = pileAppels.at(-1) ?? null;
    }
  }

  /** shopt [-pqsu] [-o] [option…] : les options du shell (extglob, globstar, nullglob…) ; avec -o, celles de « set -o ». */
  function shoptCmd(ctx) {
    const args = [...ctx.args]; const f = { s: false, u: false, q: false, p: false, o: false };
    while (args.length > 0 && /^-./.test(args[0]) && args[0] !== '--') {
      for (const l of args.shift().slice(1)) {
        if (!(l in f)) { ctx.err(T.erreurs.option('shopt', `-${l}`)); ctx.err(T.erreurs.shoptUsage); ctx.code = 2; return; }
        f[l] = true;
      }
    }
    if (args[0] === '--') args.shift();
    if (f.s && f.u) { ctx.err(T.erreurs.shoptConflit); ctx.code = 1; return; }
    const table = f.o ? SETO_DEFAUT : SHOPT_DEFAUT; const etat = f.o ? setoOn : shoptOn;
    const ligne = (nom) => {
      const on = etat(nom);
      if (f.p) return f.o ? `set ${on ? '-' : '+'}o ${nom}\n` : `shopt -${on ? 's' : 'u'} ${nom}\n`;
      return `${nom.padEnd(f.o && args.length === 0 ? 15 : 20)}\t${on ? 'on' : 'off'}\n`;
    };
    if (args.length === 0) {
      if (f.q) return;
      for (const nom of Object.keys(table)) if ((!f.s || etat(nom)) && (!f.u || !etat(nom))) ctx.out(ligne(nom));
      return;
    }
    let code = 0;
    for (const nom of args) {
      if (!(nom in table)) { ctx.err(T.erreurs.optionShell('shopt', nom)); code = 1; continue; }
      if (f.s || f.u) { if (f.o) setSetO(nom, f.s); else options.shopt[nom] = f.s; continue; }
      if (!etat(nom)) code = 1;
      if (!f.q) ctx.out(ligne(nom));
    }
    ctx.code = code;
  }

  /** Le texte d'une fonction comme bash le réécrit. */
  const texteFonction = (nom) => deparserFonction(nom, fonctions.get(nom));
  /** « set » et « declare » seuls : toutes les variables sous la forme « nom=valeur » (triées comme en locale C). */
  function listerVariables(ctx) {
    const tous = tousLesTabs();
    for (const k of [...new Set([...vars.keys(), ...tous.keys(), ...refs.keys()])].filter((x) => x !== '?').sort()) {
      if (tous.has(k)) ctx.out(decrireTabSet(k, tous.get(k)));
      else if (!vars.has(k) && refs.has(k)) { if (refs.get(k).cible !== '') ctx.out(`${k}=${valeurReutilisable(refs.get(k).cible)}\n`); } else ctx.out(`${k}=${valeurReutilisable(vars.get(k))}\n`);
    }
    for (const k of [...fonctions.keys()].sort()) ctx.out(`${texteFonction(k)}\n`); // puis les fonctions
  }
  function setCmd(ctx) {
    const args = [...ctx.args];
    if (args.length === 0) { listerVariables(ctx); return; }
    while (args.length > 0) {
      const a = args.shift();
      if (a === '--') { params = { ...params, args }; return; }
      if (a === '-o' || a === '+o') {
        const o = args[0] !== undefined && !/^[-+]/.test(args[0]) ? args.shift() : undefined;
        if (o === undefined) { // « set -o » : le tableau des options ; « set +o » : les commandes qui les rétablissent
          for (const nom of Object.keys(SETO_DEFAUT)) ctx.out(a === '-o' ? `${nom.padEnd(15)}\t${setoOn(nom) ? 'on' : 'off'}\n` : `set ${setoOn(nom) ? '-' : '+'}o ${nom}\n`);
          continue;
        }
        if (!(o in SETO_DEFAUT)) { ctx.err(T.erreurs.optionShell('set', o)); ctx.code = 2; return; }
        setSetO(o, a === '-o');
        continue;
      }
      if (/^[-+][a-zA-Z]+$/.test(a)) {
        for (const f of a.slice(1)) {
          if (LETTRES_SET[f]) setSetO(LETTRES_SET[f], a[0] === '-'); else { ctx.err(T.erreurs.option('set', `${a[0]}${f}`)); ctx.code = 2; return; }
        }
        continue;
      }
      params = { ...params, args: [a, ...args] }; return;
    }
  }

  async function sourceCmd(ctx, nom) {
    if (ctx.args.length === 0) { ctx.err(T.erreurs.manque(nom, 'fichier')); ctx.code = 2; return; }
    const c = h.chemin(ctx.args[0]);
    if (!h.existe(c)) { ctx.err(T.erreurs.introuvable(nom, ctx.args[0])); ctx.code = 1; return; }
    if (h.type(c) === 'dossier') { ctx.err(T.erreurs.estDossier(nom, ctx.args[0])); ctx.code = 1; return; }
    const lu = decoderBrut(h.lireOctets(c));
    if (lu.binaire) { ctx.err(T.erreurs.binaire(nom, ctx.args[0])); ctx.code = 1; return; }
    const avant = enScript; enScript = true;
    pileAppels.push({ nom: 'source', ligne: ligneCourante, fichier: ctx.args[0] }); const avantFichier = fichierCourant; fichierCourant = ctx.args[0]; majPile();
    try { ctx.code = await piegeRetour(await executerTexte(lu.texte, ctx.io, ctx.args.length > 1 ? { args: ctx.args.slice(1), nom: params.nom } : {}), ctx.io, true); } finally { enScript = avant; fichierCourant = avantFichier; pileAppels.pop(); majPile(); }
  }

  async function shCmd(ctx, nom) {
    const args = [...ctx.args];
    let texte = null; let nomScript = nom; let reste = []; let deFichier = false;
    while (args.length > 0 && /^-[a-zA-Z]+$/.test(args[0]) ) {
      const a = args.shift();
      if (a.includes('c')) { texte = args.shift(); if (texte === undefined) { ctx.err(T.erreurs.manque(nom, 'commande')); ctx.code = 2; return; } if (args.length > 0) { nomScript = args.shift(); } reste = args.splice(0); break; }
      for (const f of a.slice(1)) {
        if (f === 'e') options.e = true; else if (f === 'u') options.u = true; else if (f === 'x') options.x = true;
        else if (!'sivl'.includes(f)) { ctx.err(T.erreurs.option(nom, a)); ctx.code = 2; return; }
      }
    }
    if (texte === null) {
      if (args.length === 0) {
        if (ctx.entree) { texte = ctx.stdin ?? ''; } else { ctx.err(T.erreurs.manque(nom, 'fichier')); ctx.code = 2; return; }
      } else {
        const f = args.shift(); nomScript = f; reste = args;
        const c = h.chemin(f);
        if (!h.existe(c)) { ctx.err(T.erreurs.introuvable(nom, f)); ctx.code = 127; return; }
        if (h.type(c) === 'dossier') { ctx.err(T.erreurs.estDossier(nom, f)); ctx.code = 126; return; }
        const lu = decoderBrut(h.lireOctets(c));
        if (lu.binaire) { ctx.err(T.erreurs.binaire(nom, f)); ctx.code = 126; return; }
        texte = lu.texte; deFichier = true;
      }
    }
    const t = texte;
    ctx.code = await lancerScript(t, nomScript, reste, ctx.io, deFichier);
  }

  async function readCmd(ctx) {
    let brut = false; let invite = ''; let delim = '\n'; let nbCar = null; let nomTab = null; let fdLecture = null;
    const args = [...ctx.args]; const noms = [];
    while (args.length > 0) {
      const a = args.shift();
      if (a === '--') { noms.push(...args.splice(0)); break; }
      if (/^-[a-zA-Z]/.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const f = a[k];
          if (f === 'r') brut = true; else if (f === 's') { /* pas d'écho : rien à masquer ici */ }
          else if (f === 'p') { invite = a.slice(k + 1) || args.shift() || ''; break; }
          else if (f === 'd') { delim = a.slice(k + 1) || args.shift() || '\n'; break; }
          else if (f === 'a') { nomTab = a.slice(k + 1) || args.shift() || ''; break; }
          else if (f === 'n' || f === 'N') { const v = a.slice(k + 1) || args.shift(); nbCar = Number(v); if (!Number.isInteger(nbCar) || nbCar < 0) { ctx.err(T.erreurs.nombre('read', v)); ctx.code = 2; return; } break; }
          else if (f === 'u') { fdLecture = a.slice(k + 1) || args.shift() || ''; break; }
          else if (f === 't') { args.shift(); break; }
          else { ctx.err(T.erreurs.option('read', `-${f}`)); ctx.code = 2; return; }
        }
        continue;
      }
      noms.push(a);
    }
    if (nomTab !== null && !estId(nomTab)) { ctx.err(T.erreurs.autre('read', T.script.identifiant(nomTab))); ctx.code = 1; return; }
    for (const nom of noms) if (!estId(nom)) { ctx.err(T.erreurs.autre('read', T.script.identifiant(nom))); ctx.code = 1; return; }
    let l;
    let source = ctx.entree;
    if (fdLecture !== null) {
      const n = /^\d+$/.test(fdLecture) ? Number(fdLecture) : -1;
      if (n < 0) { ctx.err(T.erreurs.autre('read', `${fdLecture}: ${T.script.descripteurSpec}`)); ctx.code = 1; return; }
      source = n === 0 ? ctx.entree : (ctx.io.fds?.get(n) ?? coprocFds.get(n))?.entree;
      if (source?.coproc) await materialiser(source);
      if (source === undefined || source === null && n !== 0) { ctx.err(T.erreurs.autre('read', `${n}: ${T.script.descripteurNonValide}: ${T.script.descripteurInvalide}`)); ctx.code = 1; return; }
    }
    if (source && (delim !== '\n' || nbCar !== null)) {
      const e = source;
      if (e.pos >= e.texte.length) l = null;
      else if (nbCar !== null) { l = { texte: e.texte.slice(e.pos, e.pos + nbCar), complet: true }; e.pos += nbCar; }
      else { let f = e.texte.indexOf(delim, e.pos); const fin = f < 0; if (fin) f = e.texte.length; l = { texte: e.texte.slice(e.pos, f), complet: !fin }; e.pos = fin ? f : f + delim.length; }
    } else {
      if (invite !== '' && !source) { ctx.io.err(invite); }
      l = await lireLigneDe(ctx, invite, source);
      if (l && !brut) { // « \ » en fin de ligne : la ligne continue
        while (l.texte.endsWith('\\') && l.complet) { const s = await lireLigneDe(ctx, '', source); if (!s) break; l = { texte: l.texte.slice(0, -1) + s.texte, complet: s.complet }; }
        l = { ...l, texte: l.texte.replace(/\\(.)/g, '$1') };
      }
    }
    if (nomTab !== null) {
      const t = new Tab(false);
      if (l !== null) decouperIFS(l.texte, lire('IFS') ?? ' \t\n').forEach((x, k) => t.m.set(k, x));
      try { poserTab(nomTab, t); } catch (e) { if (e instanceof ErreurExec) { ctx.err(T.erreurs.autre('read', e.message)); ctx.code = 1; return; } throw e; }
      ctx.code = l !== null && l.complet ? 0 : 1; return;
    }
    if (l === null) { for (const nom of noms.length ? noms : ['REPLY']) affecter(nom, ''); ctx.code = 1; return; }
    if (noms.length === 0) { affecter('REPLY', l.texte); ctx.code = l.complet ? 0 : 1; return; }
    const ifs = lire('IFS') ?? ' \t\n';
    let reste = l.texte;
    const blancs = (c) => ifs.includes(c) && /\s/.test(c);
    reste = reste.replace(new RegExp(`^[${[...ifs].filter(blancs).map(echapperRegex).join('')}]+`), ifs.split('').some(blancs) ? '' : '$&');
    noms.forEach((nom, k) => {
      if (k === noms.length - 1) { affecter(nom, reste.replace(new RegExp(`[${[...ifs].filter(blancs).map(echapperRegex).join('') || '\\0'}]+$`), '')); return; }
      let j = 0;
      while (j < reste.length && !ifs.includes(reste[j])) j++;
      affecter(nom, reste.slice(0, j));
      let q = j;
      while (q < reste.length && blancs(reste[q])) q++;
      if (q < reste.length && ifs.includes(reste[q]) && !blancs(reste[q])) { q++; while (q < reste.length && blancs(reste[q])) q++; }
      reste = reste.slice(q);
    });
    ctx.code = l.complet ? 0 : 1;
  }

  /** getopts optstring nom [arguments] : une option par appel (OPTIND, OPTARG, OPTERR comme dans bash) ; code 1 quand il n'y en a plus. */
  function getoptsCmd(ctx) {
    const a = [...ctx.args];
    if (a.length < 2) { ctx.err(T.erreurs.manque('getopts', a.length === 0 ? 'optstring' : 'nom')); ctx.code = 2; return; }
    const [spec, nom, ...liste] = a;
    if (!estId(nom)) { ctx.err(T.erreurs.autre('getopts', T.script.identifiant(nom))); ctx.code = 1; return; }
    const args = a.length > 2 ? liste : params.args;
    const silencieux = spec.startsWith(':');
    const opts = silencieux ? spec.slice(1) : spec;
    let optind = Number.parseInt(lire('OPTIND') ?? '1', 10);
    if (!(optind >= 1)) optind = 1;
    const prog = params.nom;
    const afficher = !silencieux && lire('OPTERR') !== '0';
    try {
      const rendre = (indice, sp, valeurNom, optarg, code) => {
        affecter('OPTIND', String(indice)); getoptsSp = sp;
        affecter(nom, valeurNom);
        if (optarg === undefined) { if (!lectureSeule.has('OPTARG')) supprimerVar('OPTARG'); } else affecter('OPTARG', optarg);
        ctx.code = code;
      };
      let sp = getoptsSp;
      const arg = args[optind - 1];
      if (sp > 0 && (arg === undefined || sp >= arg.length)) sp = 0;
      if (sp === 0) {
        if (arg === undefined || arg === '-' || !arg.startsWith('-')) { rendre(optind, 0, '?', undefined, 1); return; }
        if (arg === '--') { rendre(optind + 1, 0, '?', undefined, 1); return; }
        sp = 1;
      }
      const c = arg[sp++];
      const fini = sp >= arg.length; // dernier caractère de cet argument
      const idx = c === ':' ? -1 : opts.indexOf(c);
      if (idx < 0) {
        if (afficher) ctx.err(T.script.optionInvalide(prog, c));
        if (fini) rendre(optind + 1, 0, '?', silencieux ? c : undefined, 0); else rendre(optind, sp, '?', silencieux ? c : undefined, 0);
        return;
      }
      if (opts[idx + 1] !== ':') { // sans valeur
        if (fini) rendre(optind + 1, 0, c, undefined, 0); else rendre(optind, sp, c, undefined, 0);
        return;
      }
      if (!fini) { rendre(optind + 1, 0, c, arg.slice(sp), 0); return; } // « -ovaleur »
      if (optind < args.length) { rendre(optind + 2, 0, c, args[optind], 0); return; } // « -o valeur »
      if (afficher) ctx.err(T.script.optionSansValeur(prog, c));
      if (silencieux) rendre(optind + 1, 0, ':', c, 0); else rendre(optind + 1, 0, '?', undefined, 0);
    } catch (e) { if (e instanceof ErreurExec) { ctx.err(T.erreurs.autre('getopts', e.message)); ctx.code = 1; } else throw e; }
  }

  /** mapfile / readarray [-t] [-n N] [-s N] [-O origine] [-d délim] [nom] : les lignes de l'entrée dans un tableau (MAPFILE par défaut). */
  async function mapfileCmd(ctx, nomCmd) {
    const args = [...ctx.args]; let retirer = false; let max = 0; let saut = 0; let origine = 0; let delim = '\n'; let nom = 'MAPFILE'; let fdU = null;
    while (args.length > 0) {
      const a = args.shift();
      if (a === '--') { if (args.length) nom = args.shift(); break; }
      if (/^-[a-zA-Z]+$/.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const f = a[k];
          if (f === 't') retirer = true;
          else if ('nsOdu'.includes(f)) {
            const v = a.slice(k + 1) || args.shift();
            if (f === 'u') fdU = v ?? '';
            else if (f === 'd') delim = v ?? '\n';
            else { const x = Number(v); if (!Number.isInteger(x) || x < 0) { ctx.err(T.erreurs.nombre(nomCmd, v ?? '')); ctx.code = 2; return; } if (f === 'n') max = x; else if (f === 's') saut = x; else origine = x; }
            break;
          } else { ctx.err(T.erreurs.option(nomCmd, `-${f}`)); ctx.code = 2; return; }
        }
        continue;
      }
      nom = a;
    }
    if (!estId(nom)) { ctx.err(T.erreurs.autre(nomCmd, T.script.identifiant(nom))); ctx.code = 1; return; }
    let texte;
    if (fdU !== null) {
      const n = /^\d+$/.test(fdU) ? Number(fdU) : -1;
      if (n < 0) { ctx.err(T.erreurs.autre(nomCmd, `${fdU}: ${T.script.descripteurSpec}`)); ctx.code = 2; return; }
      const e = n === 0 ? ctx.entree : (ctx.io.fds?.get(n) ?? coprocFds.get(n))?.entree;
      if (e?.coproc) await materialiser(e);
      if (!e) { ctx.err(T.erreurs.autre(nomCmd, `${n}: ${T.script.descripteurNonValide}: ${T.script.descripteurInvalide}`)); ctx.code = 1; return; }
      texte = e.texte.slice(e.pos); e.pos = e.texte.length;
    } else {
      if (!ctx.entree) { ctx.err(T.erreurs.manque(nomCmd, 'entrée')); ctx.code = 1; return; }
      texte = ctx.stdin ?? '';
    }
    const d = delim === '' ? '\0' : delim;
    const morceaux = [];
    let pos = 0;
    while (pos < texte.length) {
      const f = texte.indexOf(d, pos);
      if (f < 0) { morceaux.push(texte.slice(pos)); break; }
      morceaux.push(texte.slice(pos, retirer ? f : f + d.length)); pos = f + d.length;
    }
    let lignes = morceaux.slice(saut);
    if (max > 0) lignes = lignes.slice(0, max);
    const existant = trouverTab(nom);
    const t = origine > 0 && existant && !existant.assoc ? existant : new Tab(false);
    lignes.forEach((x, k) => t.m.set(origine + k, x));
    try { poserTab(nom, t); } catch (e) { if (e instanceof ErreurExec) { ctx.err(T.erreurs.autre(nomCmd, e.message)); ctx.code = 1; return; } throw e; }
  }

  function exprCmd(ctx) {
    const a = ctx.args;
    if (a.length === 0) { ctx.err(T.erreurs.manque('expr', 'expression')); ctx.code = 2; return; }
    const sortie = (v) => { ctx.out(`${v}\n`); ctx.code = v === '' || v === '0' ? 1 : 0; };
    if (a[0] === 'length' && a.length === 2) { sortie(String([...a[1]].length)); return; }
    if (a[0] === 'substr' && a.length === 4) { const p = Number(a[2]); const n = Number(a[3]); sortie([...a[1]].slice(Math.max(0, p - 1), Math.max(0, p - 1 + n)).join('')); return; }
    if (a[0] === 'index' && a.length === 3) { const k = [...a[1]].findIndex((c) => a[2].includes(c)); sortie(String(k + 1)); return; }
    if (a.length === 3 && a[1] === ':') { const m = regexPosix(`^${a[2]}`, {}).exec(a[0]); sortie(m ? (m[1] ?? String(m[0].length)) : (/\\\(/.test(a[2]) ? '' : '0')); return; }
    if (a.length === 3 && ['=', '!=', '<', '>', '<=', '>='].includes(a[1])) {
      const num = /^-?\d+$/.test(a[0]) && /^-?\d+$/.test(a[2]);
      const x = num ? Number(a[0]) : a[0]; const y = num ? Number(a[2]) : a[2];
      const r = { '=': x === y, '!=': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[a[1]];
      sortie(r ? '1' : '0'); return;
    }
    try { sortie(String(evaluerArith(a.join(' ').replace(/\\([()*<>|&])/g, '$1'), { get: () => undefined, set: () => {} }))); } catch (e) {
      if (e instanceof ErreurArith) { ctx.err(T.erreurs.autre('expr', T.script.exprInvalide)); ctx.code = 2; } else throw e;
    }
  }

  async function xargsCmd(ctx) {
    const args = [...ctx.args];
    let n = null; let rempl = null; let nul = false; let delim = null; let sansRien = false; let echo = false;
    while (args.length > 0 && args[0].startsWith('-') && args[0] !== '-') {
      const a = args.shift();
      if (a === '--') break;
      if (a === '-0' || a === '--null') nul = true;
      else if (a === '-r' || a === '--no-run-if-empty') sansRien = true;
      else if (a === '-t' || a === '--verbose') echo = true;
      else if (a === '-n') { n = Number(args.shift()); } else if (/^-n\d+$/.test(a)) n = Number(a.slice(2));
      else if (a === '-I' || a === '-i') rempl = a === '-i' ? '{}' : args.shift(); else if (a.startsWith('-I')) rempl = a.slice(2);
      else if (a === '-d') delim = args.shift(); else if (a === '-P' || a === '-s' || a === '-L') args.shift();
      else { ctx.err(T.erreurs.option('xargs', a)); ctx.code = 1; return; }
    }
    if ((n !== null && (!Number.isInteger(n) || n < 1))) { ctx.err(T.erreurs.nombre('xargs', String(n))); ctx.code = 1; return; }
    const cmd = args.length > 0 ? args : ['echo'];
    const texte = ctx.stdin ?? '';
    let items;
    if (nul) items = texte.split('\0').filter((x, k, t) => x !== '' || k < t.length - 1);
    else if (delim !== null) items = texte.split(echappementDelim(delim)).filter((x) => x !== '');
    else if (rempl !== null) items = texte.split('\n').filter((x) => x.trim() !== '').map((x) => x.replace(/^\s+/, ''));
    else items = decouperMots(texte);
    if (items.length === 0 && sansRien) return;
    const lots = [];
    if (rempl !== null) for (const it of items) lots.push(cmd.map((c) => c.split(rempl).join(it)));
    else if (n !== null) for (let i = 0; i < items.length; i += n) lots.push([...cmd, ...items.slice(i, i + n)]);
    else lots.push([...cmd, ...items]);
    if (lots.length === 0) lots.push(cmd);
    let echec = 0;
    for (const l of lots) {
      await verifier();
      if (echo) ctx.io.err(`${l.map(guillemeter).join(' ')}\n`);
      const ioX = { entree: null, tty: false, out: (s) => ctx.out(s), err: (s) => { ctx.flux.erreur += s; } };
      const c = await lancerArgv(l, ioX);
      if (c === 255) { ctx.code = 124; return; }
      if (c !== 0) echec = 123;
    }
    ctx.code = echec;
  }
  /** `umask [-p] [-S] [MODE]` : les droits retirés aux fichiers créés (0022 : les autres ne peuvent pas écrire). */
  function umaskCmd(ctx) {
    const args = [...ctx.args]; let symbolique = false; let rejouer = false;
    while (args.length > 0 && /^-[a-zA-Z]+$/.test(args[0])) {
      for (const l of args.shift().slice(1)) {
        if (l === 'S') symbolique = true; else if (l === 'p') rejouer = true;
        else { ctx.err(T.erreurs.option('umask', `-${l}`)); ctx.err('umask: usage: umask [-p] [-S] [mode]'); ctx.code = 2; return; }
      }
    }
    if (args[0] === '--') args.shift();
    const actuel = h.umask.lire();
    if (args.length === 0) {
      const texte = symbolique ? umaskSymbolique(actuel) : umaskOctal(actuel);
      ctx.out(`${rejouer ? `umask ${symbolique ? '-S ' : ''}` : ''}${texte}\n`); return;
    }
    const v = analyserUmask(args[0], actuel);
    if (v === null || (/^[0-7]+$/.test(args[0]) && parseInt(args[0], 8) > 0o7777)) {
      ctx.err(T.erreurs.autre('umask', /^[0-9]+$/.test(args[0]) ? `${args[0]}: octal number out of range` : `\`${args[0].replace(/^[ugoa]*/, '')[0] ?? args[0]}': invalid symbolic mode ${/^[ugoa]*[-+=]/.test(args[0]) ? 'character' : 'operator'}`)); ctx.code = 1; return;
    }
    h.umask.ecrire(v);
  }
  /** `caller [N]` : la ligne, la fonction et le fichier d'où la fonction courante a été appelée (N : le Nᵉ appel au-dessus) ; 1 hors fonction. */
  function callerCmd(ctx) {
    const args = [...ctx.args];
    if (args[0] === '--') args.shift();
    if (args.length > 0 && /^-./.test(args[0])) { ctx.err(T.erreurs.option('caller', args[0])); ctx.err('caller: usage: caller [expr]'); ctx.code = 2; return; }
    const { noms, lignes, fichiers } = pileInterne;
    if (args.length > 0 && !/^[+]?\d+$/.test(args[0])) { ctx.err(T.erreurs.autre('caller', `${args[0]}: ${T.script.nombreInvalide ?? 'invalid number'}`)); ctx.err('caller: usage: caller [expr]'); ctx.code = 2; return; }
    if (lignes.length === 0) { ctx.code = 1; return; }
    if (args.length === 0) { ctx.out(`${lignes[0]} ${fichiers[1] ?? 'NULL'}\n`); return; }
    const n = Number(args[0]);
    if (lignes[n] === undefined || noms[n + 1] === undefined) { ctx.code = 1; return; }
    ctx.out(`${lignes[n]} ${noms[n + 1]} ${fichiers[n + 1] ?? 'NULL'}\n`);
  }
  /** `timeout DURÉE commande…` : la commande est abandonnée à l'échéance ; code 124, ou 137 avec KILL, ou 128 + signal avec --preserve-status. */
  async function timeoutCmd(ctx) {
    const o = analyserOptionsTimeout(ctx.args, numeroSignal);
    if (o.erreur !== undefined) {
      if (o.erreur) ctx.err(o.option ? T.erreurs.option('timeout', o.option) : T.erreurs.autre('timeout', o.erreur));
      if (o.aide && !o.option) ctx.err("Try 'timeout --help' for more information.");
      ctx.code = 125; return;
    }
    const nom = o.commande[0];
    if (!Object.hasOwn(commandes, nom) && !nom.includes('/')) { // une fonction ou un alias ne peut pas être lancé par un autre programme : comme GNU, le message de timeout et le code 127
      ctx.err(T.erreurs.autre('timeout', `failed to run command ‘${nom}’: No such file or directory`)); ctx.code = 127; return;
    }
    const echeance = {
      fin: Number.isFinite(o.duree) && o.duree > 0 ? Date.now() + o.duree * 1000 : Infinity, sig: o.signal, kill: o.kill ?? 0, io: ctx.io,
      coque: nom === 'bash' || nom === 'sh' || nom.includes('/'), // un shell (ou un script) peut ignorer le signal ou le piéger ; une autre commande s'arrête
      surSignal: (s) => { if (o.verbose) ctx.io.err(`${T.erreurs.autre('timeout', `sending signal ${NOMS_SIGNAUX.get(s) ?? s} to command ‘${nom}’`)}\n`); },
    };
    if (echeance.fin !== Infinity) delais.push(echeance);
    try {
      const code = await lancerArgv(o.commande, ctx.io, { sansFonctions: true });
      ctx.code = echeance.signale && !o.preserve ? 124 : code; // signalée mais finie d'elle-même : 124, ou son propre code avec --preserve-status
    } catch (e) {
      if (!(e instanceof Delai) || e.delai !== echeance) throw e;
      ctx.code = echeance.tue ? 137 : o.preserve ? 128 + o.signal : (o.signal === 9 ? 137 : 124);
    } finally { const k = delais.indexOf(echeance); if (k >= 0) delais.splice(k, 1); }
  }
  const echappementDelim = (d) => d.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  function decouperMots(texte) {
    const mots = []; let cur = null; let i = 0;
    while (i < texte.length) {
      const c = texte[i];
      if (/\s/.test(c)) { if (cur !== null) { mots.push(cur); cur = null; } i++; continue; }
      if (c === "'" || c === '"') { const f = texte.indexOf(c, i + 1); if (f < 0) { cur = (cur ?? '') + texte.slice(i + 1); break; } cur = (cur ?? '') + texte.slice(i + 1, f); i = f + 1; continue; }
      if (c === '\\' && i + 1 < texte.length) { cur = (cur ?? '') + texte[i + 1]; i += 2; continue; }
      cur = (cur ?? '') + c; i++;
    }
    if (cur !== null) mots.push(cur);
    return mots;
  }

  // ------------------------------------------------------------------------------------------- interface
  /** Exécute une ligne (ou un script) tapé dans le terminal. */
  async function executer(texte, options2 = {}) {
    const r = analyserScript(texte);
    return executerArbre(r.erreur ? null : r.ast, options2, r.erreur ?? null);
  }
  /** Exécute un arbre déjà analysé (ou, si `ast` est null, affiche l'erreur d'analyse). `interactif` : terminal d'un utilisateur ([1] 4242 au lancement d'une tâche de fond, « Fini » avant l'invite, fg et bg). */
  async function executerArbre(ast, opts, erreurAnalyse = null) {
    try { return await executerArbreInterne(ast, opts, erreurAnalyse); } finally { executionActive = null; interactif = false; }
  }
  async function executerArbreInterne(ast, { surSegment = null, interactif: inter = false, entree = null, enfant = false } = {}, erreurAnalyse = null) {
    const segmentsSortie = [];
    etat.effacer = false; etat.quitter = false;
    interrompu = false; pas = 0; sortieTotale = 0; enCondition = 0; echecTolere = false;
    interactif = inter;
    executionActive = { segs: segmentsSortie, sur: surSegment };
    for (const sg of sortieEnAttente.splice(0)) { segmentsSortie.push(sg); surSegment?.(sg); } // ce que les tâches de fond ont écrit entre deux commandes
    const pousser = (flux, s) => {
      if (s === '') return;
      let t = s;
      if (sortieTotale + t.length > LIMITE_SORTIE) {
        t = t.slice(0, Math.max(0, LIMITE_SORTIE - sortieTotale));
        sortieTotale = LIMITE_SORTIE;
        if (t) { const sg = { flux, texte: t }; segmentsSortie.push(sg); surSegment?.(sg); }
        throw new Interruption(true);
      }
      sortieTotale += t.length;
      const sg = { flux, texte: t };
      segmentsSortie.push(sg); surSegment?.(sg);
    };
    etat.signalerEffacer = () => { const sg = { flux: 'effacer', texte: '' }; segmentsSortie.push(sg); surSegment?.(sg); };
    racinePousser = pousser;
    const io = { entree, tty: true, out: outRacine, err: errRacine, racine: true, orig: { out: outRacine, err: errRacine } };
    if (ioPersistant) { io.out = ioPersistant.out; io.err = ioPersistant.err; io.fds = ioPersistant.fds; io.tty = ioPersistant.tty; if (ioPersistant.entree) io.entree = ioPersistant.entree; }
    const pousserSecurise = (t) => { try { pousser('erreur', t); } catch { /* sortie trop longue : rien de plus */ } };
    let code = 0;
    const erreur = (m) => { const sg = { flux: 'erreur', texte: `${m}\n` }; segmentsSortie.push(sg); surSegment?.(sg); };
    if (erreurAnalyse) { erreur(messageAnalyse(erreurAnalyse)); code = 2; } else {
      try { code = await execHaut(ast, io); await avancerCoprocs(); } catch (e) {
        if (e instanceof Sortie) { code = e.code; etat.quitter = true; try { await finDeScript(code, io); } catch { /* ignoré */ } }
        else if (e instanceof Retour) code = e.code;
        else if (e instanceof Rupture) code = 0;
        else if (e instanceof Interruption) { if (e.trop) erreur(T.erreurs.trop); else if (!enfant) erreur(T.interrompu); code = e.trop ? 1 : 130; }
        else if (e instanceof ErreurGlob) code = 1;
        else if (e instanceof ErreurExec) { erreur(e.message); code = 1; }
        else throw e;
      }
    }
    if (inter && !etat.quitter) for (const l of avisJobs()) pousserSecurise(`${l}\n`); // comme bash : juste avant l'invite suivante
    portees = []; profFonctions = 0; profSousShells = 0; etat.signalerEffacer = null;
    executionActive = null; interactif = false;
    vars.set('?', String(code));
    return { segments: segmentsSortie, code, effacer: etat.effacer, quitter: etat.quitter };
  }

  return {
    executer,
    histexpandActif: () => options.autres.histexpand !== false,
    completionPour: (commande, mot) => completion.candidatsPour(commande, mot),
    executerArbre,
    avisTaches: () => avisJobs(),
    photo, restaurerEnfant(p) { restaurer(p); pieges.clear(); },
    /** Le terminal se ferme : les tâches de fond s'arrêtent avec lui. */
    fermer() { fermerTaches(); interrompu = true; for (const f of [...surInterruptions]) f(); },
    interrompre() { interrompu = true; for (const f of [...surInterruptions]) f(); },
    builtins,
    noms: () => [...fonctions.keys(), ...alias.keys()],
    lancerArgv: (argv, io) => lancerArgv(argv, io),
    /** Une ligne de commande complète (tubes, redirections…) dans un sous-shell : pour « print | "cmd" » d'awk. */
    executerLigne: (texte, io) => sousShell(() => executerTexte(texte, io), null, true),
    developper: (mot, io) => developperMot(mot, io),
  };
}

