// Les messages d'erreur des outils GNU (coreutils, findutils, sed…), tels que les écrivent les vrais programmes en anglais (« C ») et en français (fr_FR).
// Relevés sur de vrais outils : le simulateur reproduit la phrase, la ponctuation et les guillemets de chaque commande.
// Chaque tableau donne, pour une commande, le début du message (avant « : Aucun fichier ou dossier de ce nom »).
import { BUILTINS_BASH } from './shell-recherche.js';

const LANGUES = {
  en: {
    errno: { absent: 'No such file or directory', dossier: 'Is a directory', pasDossier: 'Not a directory', existe: 'File exists', refuse: 'Permission denied', nonVide: 'Directory not empty', boucle: 'Too many levels of symbolic links' },
    // lecture d'un fichier ou d'un chemin qui n'existe pas (ou n'est pas un dossier, ou refusé)
    acces: {
      ls: (p) => `cannot access '${p}'`, du: (p) => `cannot access '${p}'`, chmod: (p) => `cannot access '${p}'`, chown: (p) => `cannot access '${p}'`,
      rm: (p) => `cannot remove '${p}'`, cp: (p) => `cannot stat '${p}'`, mv: (p) => `cannot stat '${p}'`,
      head: (p) => `cannot open '${p}' for reading`, tail: (p) => `cannot open '${p}' for reading`, sort: (p) => `cannot read: ${p}`,
      rmdir: (p) => `failed to remove '${p}'`, stat: (p) => `cannot statx '${p}'`, find: (p) => `‘${p}’`, touch: (p) => `cannot touch '${p}'`,
      mkdir: (p) => `cannot create directory ‘${p}’`, tac: (p) => `failed to open '${p}' for reading`, rev: (p) => `cannot open ${p}`,
      ln: (p) => `failed to access '${p}'`, sed: (p) => `can't read ${p}`, truncate: (p) => `cannot open '${p}' for writing`,
      awk: (p) => `fatal: cannot open file \`${p}' for reading`,
    },
    // création : le chemin visé ne peut pas être créé
    creer: {
      touch: (p) => `cannot touch '${p}'`, mkdir: (p) => `cannot create directory ‘${p}’`, cp: (p) => `cannot create regular file '${p}'`,
      mv: (p, e) => `cannot move ${e.source === undefined ? 'file' : `'${e.source}'`} to '${p}'`,
      ln: (p, e) => (e.dur ? `failed to create hard link '${p}'${e.source === undefined ? '' : ` => '${e.source}'`}` : `failed to create symbolic link '${p}'`),
      install: (p) => `cannot create regular file '${p}'`, truncate: (p) => `cannot open '${p}' for writing`,
    },
    dossier: {
      cat: (p) => `${p}`, rm: (p) => `cannot remove '${p}'`, head: (p) => `error reading '${p}'`, tail: (p) => `error reading '${p}'`,
      sort: (p) => `read failed: ${p}`, cp: (p) => `-r not specified; omitting directory '${p}'`,
    },
    option: (c, o) => (o.startsWith('--') ? `${c}: unrecognized option '${o}'` : `${c}: invalid option -- '${o[1]}'`),
    essayer: (c) => `Try '${c} --help' for more information.`,
    optionBuiltin: (c, o) => `${c}: ${o}: invalid option`,
    manque: { operande: 'missing operand', fichier: 'missing file operand', cible: 'missing destination file operand', apres: (a, ascii) => ` after ${ascii ? `'${a}'` : `‘${a}’`}` },
    deuxChaines: 'Two strings must be given when translating.',
    divers: {
      argumentOption: (c, o) => `${c}: option requires an argument -- '${o}'`,
      nombre: (c, quoi, v) => `${c}: invalid number of ${quoi === 'octets' ? 'bytes' : 'lines'}: ‘${v}’`,
      operandeSupp: (c, v) => `${c}: extra operand ‘${v}’`,
      flottant: (c, v) => `${c}: invalid floating point argument: ‘${v}’`,
      intervalle: (c, v) => `${c}: invalid time interval ‘${v}’`,
      dateInvalide: (v) => `date: invalid date ‘${v}’`,
      listeCut: 'cut: you must specify a list of bytes, characters, or fields',
      trDeux: (a) => `tr: missing operand after ‘${a}’\nTwo strings must be given when translating.`,
      memeFichier: (c, a, b) => `${c}: '${a}' and '${b}' are the same file`,
      grepUsage: "Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.",
      diffManque: (a) => `diff: missing operand after ‘${a}’\ndiff: Try 'diff --help' for more information.`,
      sansDossierParent: (c, p) => `${c}: ${p}`,
    },
  },
  fr: {
    errno: { absent: 'Aucun fichier ou dossier de ce nom', dossier: 'est un dossier', pasDossier: "N'est pas un dossier", existe: 'Le fichier existe', refuse: 'Permission non accordée', nonVide: "Le dossier n'est pas vide", boucle: 'Trop de niveaux de liens symboliques' },
    acces: {
      ls: (p) => `impossible d'accéder à '${p}'`, du: (p) => `impossible d'accéder à '${p}'`, chmod: (p) => `impossible d'accéder à '${p}'`, chown: (p) => `impossible d'accéder à '${p}'`,
      rm: (p) => `impossible de supprimer '${p}'`, cp: (p) => `impossible d'évaluer '${p}'`, mv: (p) => `impossible d'évaluer '${p}'`,
      head: (p) => `impossible d'ouvrir '${p}' en lecture`, tail: (p) => `impossible d'ouvrir '${p}' en lecture`, sort: (p) => `impossible de lire: ${p}`,
      rmdir: (p) => `impossible de supprimer '${p}'`, stat: (p) => `impossible d'exécuter statx '${p}'`, find: (p) => `« ${p} »`, touch: (p) => `impossible de faire un touch '${p}'`,
      mkdir: (p) => `impossible de créer le répertoire « ${p} »`, tac: (p) => `impossible d'ouvrir '${p}' en lecture`, rev: (p) => `impossible d'ouvrir ${p}`,
      ln: (p) => `impossible d'accéder à '${p}'`, sed: (p) => `impossible de lire ${p}`, truncate: (p) => `impossible d'ouvrir '${p}' en écriture`,
      awk: (p) => `fatal : impossible d'ouvrir le fichier « ${p} » en lecture `,
    },
    creer: {
      touch: (p) => `impossible de faire un touch '${p}'`, mkdir: (p) => `impossible de créer le répertoire « ${p} »`, cp: (p) => `impossible de créer le fichier standard '${p}'`,
      mv: (p, e) => `impossible de déplacer ${e.source === undefined ? 'le fichier' : `'${e.source}'`} vers '${p}'`,
      ln: (p, e) => (e.dur ? `impossible de créer le lien direct '${p}'${e.source === undefined ? '' : ` → '${e.source}'`}` : `impossible de créer le lien symbolique '${p}'`),
      install: (p) => `impossible de créer le fichier standard '${p}'`, truncate: (p) => `impossible d'ouvrir '${p}' en écriture`,
    },
    dossier: {
      cat: (p) => `${p}`, rm: (p) => `impossible de supprimer '${p}'`, head: (p) => `erreur de lecture dans '${p}'`, tail: (p) => `erreur de lecture dans '${p}'`,
      sort: (p) => `échec de lecture: ${p}`, cp: (p) => `-r non spécifié ; omission du répertoire '${p}'`,
    },
    option: (c, o) => (o.startsWith('--') ? `${c} : option non reconnue '${o}'` : `${c} : option invalide -- '${o[1]}'`),
    essayer: (c) => `Saisissez « ${c} --help » pour plus d'informations.`,
    optionBuiltin: (c, o) => `${c}: ${o} : option non valable`,
    manque: { operande: 'opérande manquant', fichier: 'opérande de fichier manquant', cible: 'opérande de fichier cible manquant', apres: (a, ascii) => ` après ${ascii ? `'${a}'` : `« ${a} »`}` },
    deuxChaines: 'Deux chaînes doivent être indiquées lors de la conversion.',
    divers: {
      argumentOption: (c, o) => `${c} : l'option requiert un argument -- ${o}`,
      nombre: (c, quoi, v) => `${c}: nombre ${quoi === 'octets' ? "d'octets" : 'de lignes'} incorrect: « ${v} »`,
      operandeSupp: (c, v) => `${c}: opérande supplémentaire « ${v} »`,
      flottant: (c, v) => `${c}: argument à virgule flottante incorrect : « ${v} »`,
      intervalle: (c, v) => `${c}: intervalle de temps « ${v} » incorrect`,
      dateInvalide: (v) => `date: date « ${v} » incorrecte`,
      listeCut: "cut: une liste d'octets, de caractères ou de champs doit être indiquée",
      trDeux: (a) => `tr: opérande manquant après « ${a} »\nDeux chaînes doivent être indiquées lors de la conversion.`,
      memeFichier: (c, a, b) => `${c}: '${a}' et '${b}' identifient le même fichier`,
      grepUsage: "Usage : grep [OPTION]... MOTIFS [FICHIER]...\nExécutez « grep --help » pour obtenir des renseignements complémentaires.",
      diffManque: (a) => `diff: opérande manquante après « ${a} »\ndiff: Utilisez « diff --help » pour en savoir d'avantage.`,
      sansDossierParent: (c, p) => `${c}: ${p}`,
    },
  },
};

/** Les messages d'une langue (`en` ou `fr`) : chaque fonction retourne le texte complet, sans retour à la ligne final. */
const GNU = new Set('ls cat rm cp mv mkdir rmdir touch ln head tail wc sort uniq cut tr tee seq expr date stat du find diff grep sed basename dirname chmod chown od nl tac rev paste comm truncate mktemp readlink realpath env printenv sleep xargs id uname whoami tar gzip gunzip zip unzip fmt shuf csplit tsort strings basenc base64 base32 sha256sum md5sum timeout cmp join split expand unexpand fold factor cksum sum link unlink nproc arch logname nohup nice groups tty'.split(' '));

export function creerMessagesGnu(langue) {
  const L = LANGUES[langue] ?? LANGUES.en;
  const e = L.errno;
  /** `ctx` : 'creer' (le chemin est créé ou écrit), 'cible' (« target 'x': Not a directory »), ou rien (le chemin est lu). `extra` : { source, dur }. */
  const fichier = (c, p, genre, ctx, extra = {}) => {
    const table = ctx === 'creer' ? L.creer : L.acces;
    let debut = (ctx === 'creer' ? table[c] : table[c])?.(p, extra) ?? p;
    if (genre === 'refuse' && c === 'ls' && ctx !== 'creer') debut = langue === 'fr' ? `impossible d'ouvrir le répertoire '${p}'` : `cannot open directory '${p}'`;
    return `${c}: ${debut}: ${e[genre]}`;
  };
  return {
    introuvable: (c, p, ctx, extra) => fichier(c, p, 'absent', ctx, extra),
    pasDossier: (c, p, ctx, extra) => (ctx === 'cible' ? `${c}: ${langue === 'fr' ? 'cible' : 'target'} '${p}': ${e.pasDossier}` : fichier(c, p, 'pasDossier', ctx, extra)),
    refuse: (c, p, ctx, extra) => fichier(c, p, 'refuse', ctx, extra),
    existe: (c, p, ctx, extra) => fichier(c, p, 'existe', 'creer', extra),
    nonVide: (c, p) => `${c}: ${(L.acces[c] ?? ((x) => x))(p)}: ${e.nonVide}`,
    estDossier: (c, p) => {
      if (c === 'cp' || c === 'mv') return `${c}: ${L.dossier.cp(p)}`;
      return `${c}: ${(L.dossier[c] ?? ((x) => x))(p)}: ${e.dossier}`;
    },
    option: (c, o) => {
      if (!/^--?[A-Za-z0-9]/.test(o) || /\s/.test(o) || (!GNU.has(c) && !BUILTINS_BASH.has(c))) return null; // un autre genre de texte : l'appelant garde le sien
      if (BUILTINS_BASH.has(c)) return L.optionBuiltin(c, o);
      return `${L.option(c, o)}\n${L.essayer(c)}`;
    },
    /** « missing operand » : `apres` (le dernier opérande donné) pour « missing destination file operand after 'a' ». */
    manque: (c, quoi, apres) => {
      const M = L.manque;
      let type = quoi === 'source' || quoi === 'destination' ? (['cp', 'mv', 'ln'].includes(c) ? 'fichier' : 'operande') : 'operande';
      if (['touch', 'cp', 'mv', 'ln'].includes(c) && apres === undefined) type = 'fichier';
      if (quoi === 'destination' && apres !== undefined) type = 'cible';
      const ascii = ['cp', 'mv', 'ln'].includes(c);
      return `${c}: ${M[type]}${apres === undefined ? '' : M.apres(apres, ascii)}\n${L.essayer(c)}`;
    },
    gnu: (c) => GNU.has(c),
    essayer: L.essayer,
    deuxChaines: L.deuxChaines,
    /** Messages précis de quelques outils ; `avecEssayer` ajoute la ligne « Try 'cmd --help' … ». */
    divers: (nom, ...args) => {
      const m = L.divers[nom];
      const texte = typeof m === 'function' ? m(...args) : m;
      return ['argumentOption', 'operandeSupp', 'flottant', 'intervalle', 'listeCut'].includes(nom) ? `${texte}\n${L.essayer(nom === 'listeCut' ? 'cut' : args[0])}` : texte;
    },
  };
}
