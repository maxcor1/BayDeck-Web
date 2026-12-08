// La complétion programmable de bash : compgen, complete, compopt ; et quelques builtins « interactifs » : bind, suspend, logout.
// Les listes (fonctions readline, sujets d'aide, signaux, options) sont celles de bash 5.3.

import { BUILTINS_BASH } from './shell-recherche.js';

const FONCTIONS_READLINE = `abort accept-line alias-expand-line arrow-key-prefix backward-byte backward-char backward-delete-char backward-kill-line backward-kill-word backward-word bash-vi-complete beginning-of-history beginning-of-line bracketed-paste-begin call-last-kbd-macro capitalize-word character-search character-search-backward clear-display clear-screen complete complete-command complete-filename complete-hostname complete-into-braces complete-username complete-variable copy-backward-word copy-forward-word copy-region-as-kill dabbrev-expand delete-char delete-char-or-list delete-horizontal-space digit-argument display-shell-version do-lowercase-version downcase-word dump-functions dump-macros dump-variables dynamic-complete-history edit-and-execute-command emacs-editing-mode end-kbd-macro end-of-history end-of-line exchange-point-and-mark execute-named-command export-completions fetch-history forward-backward-delete-char forward-byte forward-char forward-search-history forward-word glob-complete-word glob-expand-word glob-list-expansions history-and-alias-expand-line history-expand-line history-search-backward history-search-forward history-substring-search-backward history-substring-search-forward insert-comment insert-completions insert-last-argument kill-line kill-region kill-whole-line kill-word magic-space menu-complete menu-complete-backward next-history next-screen-line non-incremental-forward-search-history non-incremental-forward-search-history-again non-incremental-reverse-search-history non-incremental-reverse-search-history-again old-menu-complete operate-and-get-next overwrite-mode possible-command-completions possible-completions possible-filename-completions possible-hostname-completions possible-username-completions possible-variable-completions previous-history previous-screen-line print-last-kbd-macro quoted-insert redraw-current-line re-read-init-file reverse-search-history revert-line self-insert set-mark shell-backward-kill-word shell-backward-word shell-expand-line shell-forward-word shell-kill-word shell-transpose-words skip-csi-sequence spell-correct-word start-kbd-macro tab-insert tilde-expand transpose-chars transpose-words tty-status undo universal-argument unix-filename-rubout unix-line-discard unix-word-rubout upcase-word vi-append-eol vi-append-mode vi-arg-digit vi-back-to-indent vi-backward-bigword vi-backward-word vi-bword vi-bWord vi-change-case vi-change-char vi-change-to vi-char-search vi-column vi-complete vi-delete vi-delete-to vi-edit-and-execute-command vi-editing-mode vi-end-bigword vi-end-word vi-eof-maybe vi-eword vi-eWord vi-fetch-history vi-first-print vi-forward-bigword vi-forward-word vi-fword vi-fWord vi-goto-mark vi-insert-beg vi-insertion-mode vi-match vi-movement-mode vi-next-word vi-overstrike vi-overstrike-delete vi-prev-word vi-put vi-redo vi-replace vi-rubout vi-search vi-search-again vi-set-mark vi-subst vi-tilde-expand vi-undo vi-unix-word-rubout vi-yank-arg vi-yank-pop vi-yank-to yank yank-last-arg yank-nth-arg yank-pop`.split(' ');
const SUJETS_AIDE = '! % (( ... )) . : [ [[ ... ]] alias bg bind break builtin caller case cd command compgen complete compopt continue coproc declare dirs disown echo enable eval exec exit export false fc fg for for (( function getopts hash help history if jobs kill let local logout mapfile popd printf pushd pwd read readarray readonly return select set shift shopt source suspend test time times trap true type typeset ulimit umask unalias unset until variables wait while { ... }'.split(' ');
const SERVICES = ['tcpmux', 'echo', 'discard', 'systat', 'daytime', 'netstat', 'qotd', 'chargen', 'ftp-data', 'ftp', 'ssh', 'telnet', 'smtp', 'time', 'whois', 'domain', 'tftp', 'gopher', 'finger', 'http', 'kerberos', 'pop3', 'sunrpc', 'nntp', 'ntp', 'imap2', 'snmp', 'ldap', 'https', 'syslog', 'imaps', 'pop3s'];
const OPTIONS_O = ['bashdefault', 'default', 'dirnames', 'filenames', 'noquote', 'nosort', 'nospace', 'plusdirs'];
const ACTIONS = ['alias', 'arrayvar', 'binding', 'builtin', 'command', 'directory', 'disabled', 'enabled', 'export', 'file', 'function', 'group', 'helptopic', 'hostname', 'job', 'keyword', 'running', 'service', 'setopt', 'shopt', 'signal', 'stopped', 'user', 'variable'];
/** Les options courtes de compgen/complete et l'action qu'elles désignent (dans l'ordre où bash les affiche). */
const COURTES = [['a', 'alias'], ['b', 'builtin'], ['c', 'command'], ['d', 'directory'], ['e', 'export'], ['f', 'file'], ['g', 'group'], ['j', 'job'], ['k', 'keyword'], ['s', 'service'], ['u', 'user'], ['v', 'variable']];
const VARIABLES_SPECIALES = ['BASH', 'BASHOPTS', 'BASHPID', 'BASH_ALIASES', 'BASH_ARGC', 'BASH_ARGV', 'BASH_CMDS', 'BASH_COMMAND', 'BASH_LINENO', 'BASH_SOURCE', 'BASH_SUBSHELL', 'BASH_VERSINFO', 'BASH_VERSION', 'DIRSTACK', 'EUID', 'FUNCNAME', 'GROUPS', 'HISTCMD', 'IFS', 'LINENO', 'MACHTYPE', 'OPTERR', 'OSTYPE', 'PIPESTATUS', 'PPID', 'RANDOM', 'SECONDS', 'SHELLOPTS', 'SHLVL', 'UID'];

/** La fonction de hachage de bash (FNV-1) : `complete -p` liste ses règles dans l'ordre de la table de hachage (512 seaux, le plus récent d'abord). */
function hachageBash(nom) {
  let i = 2166136261;
  for (const o of new TextEncoder().encode(nom)) { i = Math.imul(i, 16777619) >>> 0; i = (i ^ o) >>> 0; }
  return i;
}

const quoteSimple = (v) => `'${v.replace(/'/g, "'\\''")}'`;

/**
 * `o` : { T, h (chemin, existe, type, disque), alias: Map, fonctions: Map, vars: Map, exportes: Set, tabs() → noms de tableaux, motsCles: Set, recherche,
 * desactives: Set, programmes() → noms de programmes, shoptNoms(), setoNoms(), jobs() → [{ texte, fini, arret }], signaux() → noms, utilisateur() }.
 */
export function creerCompletion(o) {
  const { T } = o;
  const uniques = (liste) => liste; // les doublons sont conservés comme dans bash (une commande qui est à la fois alias et builtin…)
  const regles = new Map(); // nom (ou « -D » / « -E » / « -I ») → { actions: Set, options: Set, G, W, F, C, X, P, S }
  let enCours = false; // « compopt » n'a de sens que pendant une fonction de complétion

  /** Les fichiers d'un mot comme « /etc/ho » : [dossier du mot, préfixe de nom]. */
  function candidatsFichiers(mot, seulementDossiers) {
    const sep = mot.lastIndexOf('/');
    const dossierMot = sep >= 0 ? mot.slice(0, sep + 1) : '';
    const debut = mot.slice(sep + 1);
    const brut = dossierMot === '' ? '.' : dossierMot;
    const dossier = o.h.chemin(brut.startsWith('~') ? (o.vars.get('HOME') ?? '/') + brut.slice(1) : brut);
    if (!o.h.existe(dossier) || o.h.type(dossier) !== 'dossier') return [];
    let entrees; try { entrees = o.h.disque.lister(dossier); } catch { return []; }
    return entrees.filter((e) => e.nom.startsWith(debut) && (!seulementDossiers || e.type === 'dossier')).map((e) => `${dossierMot}${e.nom}`).sort();
  }

  /** Les candidats d'une action pour un mot (déjà filtrés par préfixe). */
  function action(nom, mot) {
    const pref = (liste) => liste.filter((x) => x.startsWith(mot));
    switch (nom) {
      case 'alias': return pref([...o.alias.keys()].sort());
      case 'arrayvar': return pref(['BASH_ALIASES', 'BASH_ARGC', 'BASH_ARGV', 'BASH_CMDS', 'BASH_LINENO', 'BASH_SOURCE', 'BASH_VERSINFO', 'DIRSTACK', 'FUNCNAME', 'GROUPS', 'PIPESTATUS', ...o.tabs()].sort());
      case 'binding': return pref(FONCTIONS_READLINE);
      case 'builtin': return pref([...BUILTINS_BASH].filter((n) => !o.desactives.has(n)).concat([...o.desactives]).sort());
      case 'command': return pref([...o.alias.keys(), ...o.motsCles, ...o.fonctions.keys(), ...[...BUILTINS_BASH].filter((n) => !o.desactives.has(n)), ...o.programmes()]);
      case 'directory': return candidatsFichiers(mot, true);
      case 'disabled': return pref([...o.desactives].sort());
      case 'enabled': return pref([...BUILTINS_BASH].filter((n) => !o.desactives.has(n)).sort());
      case 'export': return pref([...o.exportes].filter((n) => /^[A-Za-z_]\w*$/.test(n)).sort());
      case 'file': return candidatsFichiers(mot, false);
      case 'function': return pref([...o.fonctions.keys()].sort());
      case 'group': return pref(['root', o.utilisateur(), 'nobody'].sort());
      case 'helptopic': return pref(SUJETS_AIDE);
      case 'hostname': return pref(['localhost', '::1', o.vars.get('HOSTNAME') ?? 'localhost'].filter((x, k, a) => a.indexOf(x) === k));
      case 'job': return pref(o.jobs().map((j) => j.texte));
      case 'keyword': return pref([...o.motsCles].sort());
      case 'running': return pref(o.jobs().filter((j) => !j.fini && !j.arret).map((j) => j.texte));
      case 'service': return pref(SERVICES);
      case 'setopt': return pref(o.setoNoms());
      case 'shopt': return pref(o.shoptNoms());
      case 'signal': return pref(['EXIT', ...o.signaux().map((s) => `SIG${s}`), 'DEBUG', 'ERR', 'RETURN']);
      case 'stopped': return pref(o.jobs().filter((j) => !j.fini && j.arret).map((j) => j.texte));
      case 'user': return pref(['root', o.utilisateur(), 'nobody'].sort());
      case 'variable': return pref([...new Set([...[...o.vars.keys()].filter((n) => /^[A-Za-z_]\w*$/.test(n)), ...VARIABLES_SPECIALES, ...o.tabs()])].sort());
      default: return [];
    }
  }

  /** Filtre -X : « motif » retire les correspondances, « !motif » ne garde que les correspondances. */
  function filtrer(liste, motif, mot) {
    if (motif === undefined || motif === '') return liste;
    const inverse = motif.startsWith('!');
    let m = inverse ? motif.slice(1) : motif;
    m = m.replace(/(?<!\\)&/g, mot);
    const re = new RegExp(`^${m.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 's');
    return liste.filter((x) => re.test(x) === inverse);
  }

  /** Les candidats d'une règle pour un mot, dans l'ordre de bash : actions, motif -G, liste -W ; puis -X, -P, -S. */
  function generer(regle, mot) {
    let res = [];
    for (const a of ACTIONS) if (regle.actions.has(a)) res.push(...action(a, mot));
    if (regle.G !== undefined) res.push(...(o.glob(regle.G) ?? []).filter((x) => x.startsWith(mot)));
    if (regle.W !== undefined) {
      const ifs = o.vars.get('IFS') ?? ' \t\n';
      const mots = regle.W.split(new RegExp(`[${ifs.replace(/[\]\\^-]/g, '\\$&')}]+`)).filter((x) => x !== '');
      res.push(...mots.filter((x) => x.startsWith(mot)));
    }
    res = filtrer(res, regle.X, mot);
    if (regle.P !== undefined || regle.S !== undefined) res = res.map((x) => `${regle.P ?? ''}${x}${regle.S ?? ''}`);
    return uniques(res);
  }

  const USAGE_COMPGEN = 'compgen: usage: compgen [-V varname] [-abcdefgjksuv] [-o option] [-A action] [-G globpat] [-W wordlist] [-F function] [-C command] [-X filterpat] [-P prefix] [-S suffix] [word]';
  const USAGE_COMPLETE = 'complete: usage: complete [-abcdefgjksuv] [-pr] [-DEI] [-o option] [-A action] [-G globpat] [-W wordlist] [-F function] [-C command] [-X filterpat] [-P prefix] [-S suffix] [name ...]';
  const USAGE_COMPOPT = 'compopt: usage: compopt [-o|+o option] [-DEI] [name ...]';

  /**
   * Lit les options communes à compgen et complete. Retourne { regle, noms, p, r, D, E, I, V, plus } ou null après avoir écrit l'erreur (ctx.code fixé).
   */
  function lireRegle(ctx, cmd, usage, permis) {
    const regle = { actions: new Set(), options: new Set(), W: undefined, G: undefined, F: undefined, C: undefined, X: undefined, P: undefined, S: undefined };
    const r = { regle, p: false, r: false, D: false, E: false, I: false, V: undefined };
    const args = ctx.args; let i = 0;
    const echec = (m, avecUsage, code = 2) => { ctx.err(T.erreurs.autre(cmd, m)); if (avecUsage) ctx.err(usage); ctx.code = code; return null; };
    const valeur = (l, k, a) => { // la valeur d'une option : fin du mot ou mot suivant
      const reste = a.slice(k + 1);
      if (reste !== '') return [reste, true];
      if (args[i + 1] === undefined) return [null, false];
      i++; return [args[i], true];
    };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (!/^-./.test(a)) break;
      for (let k = 1; k < a.length; k++) {
        const l = a[k];
        const court = COURTES.find(([c]) => c === l);
        if (court) { regle.actions.add(court[1]); continue; }
        if ('oAGWFCXPSV'.includes(l) && !(l === 'V' && cmd !== 'compgen')) {
          const [v, ok] = valeur(l, k, a);
          if (!ok) return echec(`-${l}: option requires an argument`, true);
          if (l === 'o') { if (!OPTIONS_O.includes(v)) return echec(`${v}: invalid option name`, false); regle.options.add(v); } else if (l === 'A') { if (!ACTIONS.includes(v)) return echec(`${v}: invalid action name`, false); regle.actions.add(v); } else if (l === 'V') r.V = v; else regle[l] = v;
          break;
        }
        if (permis.includes(l)) { r[l] = true; continue; }
        return echec(`-${l}: invalid option`, true);
      }
    }
    r.noms = args.slice(i);
    return r;
  }

  // ------------------------------------------------------------------------------------------------- compgen
  function compgen(ctx) {
    const l = lireRegle(ctx, 'compgen', USAGE_COMPGEN, '');
    if (!l) return;
    const { regle } = l;
    if (regle.F !== undefined) ctx.err(T.erreurs.autre('compgen', 'warning: -F option may not work as you expect'));
    if (regle.C !== undefined) ctx.err(T.erreurs.autre('compgen', 'warning: -C option may not work as you expect'));
    const mot = l.noms[0] ?? '';
    const res = generer(regle, mot);
    if (l.V !== undefined) { ctx.code = res.length > 0 ? 0 : 1; o.poserTableau?.(l.V, res); return; }
    for (const x of res) ctx.out(`${x}\n`);
    const sansCritere = regle.actions.size === 0 && regle.W === undefined && regle.G === undefined && regle.F === undefined && regle.C === undefined;
    ctx.code = res.length > 0 || sansCritere ? 0 : 1;
  }

  // ------------------------------------------------------------------------------------------------- complete
  /** « complete -W 'a b' foo » : la commande qui recréerait cette règle (ordre de bash). */
  function decrire(nom, r) {
    const p = ['complete'];
    for (const op of OPTIONS_O) if (r.options.has(op)) p.push(`-o ${op}`);
    for (const [c, a] of COURTES) if (r.actions.has(a)) p.push(`-${c}`);
    for (const a of ACTIONS) if (r.actions.has(a) && !COURTES.some(([, x]) => x === a)) p.push(`-A ${a}`);
    for (const k of ['G', 'W', 'F', 'C', 'P', 'S', 'X']) if (r[k] !== undefined) p.push(k === 'F' ? `-F ${r.F}` : `-${k} ${quoteSimple(r[k])}`);
    p.push(nom.startsWith('-') ? nom : nom.replace(/^(?!\w)/, (x) => x));
    return p.join(' ');
  }
  function ordre() {
    return [...regles.entries()].map(([nom, regle], k) => ({ nom, regle, seau: hachageBash(nom) & 511, k })).sort((a, b) => a.seau - b.seau || b.k - a.k);
  }
  function complete(ctx) {
    const l = lireRegle(ctx, 'complete', USAGE_COMPLETE, 'prDEI');
    if (!l) return;
    const speciaux = ['D', 'E', 'I'].filter((x) => l[x]).map((x) => `-${x}`);
    const cibles = speciaux.length > 0 ? speciaux : l.noms;
    const aucuneOption = l.regle.actions.size === 0 && l.regle.options.size === 0 && ['W', 'G', 'F', 'C', 'X', 'P', 'S'].every((k) => l.regle[k] === undefined);
    if (l.r) {
      if (cibles.length === 0) { regles.clear(); return; }
      for (const n of cibles) if (!regles.delete(n)) { ctx.err(T.erreurs.autre('complete', `${specialNom(n)}: no completion specification`)); ctx.code = 1; }
      return;
    }
    if (l.p || (l.noms.length === 0 && speciaux.length === 0 && aucuneOption)) {
      if (cibles.length === 0) { for (const { nom, regle } of ordre()) ctx.out(`${decrire(nom, regle)}\n`); return; }
      for (const n of cibles) {
        const r = regles.get(n);
        if (!r) { ctx.err(T.erreurs.autre('complete', `${specialNom(n)}: no completion specification`)); ctx.code = 1; continue; }
        ctx.out(`${decrire(n, r)}\n`);
      }
      return;
    }
    if (cibles.length === 0) { ctx.err(USAGE_COMPLETE); ctx.code = 2; return; }
    for (const n of cibles) regles.set(n, { ...l.regle, actions: new Set(l.regle.actions), options: new Set(l.regle.options) });
  }
  const specialNom = (n) => ({ '-D': '_DefaultCmD_', '-E': '_EmptycmD_', '-I': '_InitialWorD_' })[n] ?? n;

  // ------------------------------------------------------------------------------------------------- compopt
  function compopt(ctx) {
    const args = ctx.args; const ajouter = new Set(); const retirer = new Set(); const speciaux = []; let i = 0;
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (a === '-o' || a === '+o') {
        const v = args[++i];
        if (v === undefined) { ctx.err(T.erreurs.autre('compopt', `${a}: option requires an argument`)); ctx.err(USAGE_COMPOPT); ctx.code = 2; return; }
        if (!OPTIONS_O.includes(v)) { ctx.err(T.erreurs.autre('compopt', `${v}: invalid option name`)); ctx.code = 2; return; }
        (a === '-o' ? ajouter : retirer).add(v); continue;
      }
      if (/^-[DEI]+$/.test(a)) { for (const c of a.slice(1)) speciaux.push(`-${c}`); continue; }
      if (/^-./.test(a)) { ctx.err(T.erreurs.autre('compopt', `${a.slice(0, 2)}: invalid option`)); ctx.err(USAGE_COMPOPT); ctx.code = 2; return; }
      break;
    }
    const noms = speciaux.length > 0 ? speciaux : args.slice(i);
    if (noms.length === 0) {
      if (!enCours) { ctx.err(T.erreurs.autre('compopt', 'not currently executing completion function')); ctx.code = 1; }
      return;
    }
    for (const n of noms) {
      const r = regles.get(n);
      if (!r) { ctx.err(T.erreurs.autre('compopt', `${specialNom(n)}: no completion specification`)); ctx.code = 1; continue; }
      for (const x of ajouter) r.options.add(x);
      for (const x of retirer) r.options.delete(x);
    }
  }

  // ------------------------------------------------------------------------------------------------- bind, suspend, logout
  function bind(ctx) {
    ctx.err(T.erreurs.autre('bind', 'warning: line editing not enabled'));
    const args = ctx.args;
    if (args.includes('-l')) { for (const f of FONCTIONS_READLINE) ctx.out(`${f}\n`); return; }
    const q = args.indexOf('-q');
    if (q >= 0 && args[q + 1] !== undefined) {
      if (!FONCTIONS_READLINE.includes(args[q + 1])) { ctx.err(T.erreurs.autre('bind', `\`${args[q + 1]}': unknown function name`)); ctx.code = 1; } else ctx.out(`${args[q + 1]} is not bound to any keys.\n`);
    }
  }
  function suspend(ctx) {
    for (const a of ctx.args) {
      if (a === '--') break;
      if (a === '-f') continue;
      if (a.startsWith('-') && a !== '-') { ctx.err(T.erreurs.autre('suspend', `${a.slice(0, 2)}: invalid option`)); ctx.err('suspend: usage: suspend [-f]'); ctx.code = 2; return; }
    }
    ctx.err(T.erreurs.autre('suspend', 'cannot suspend: no job control')); ctx.code = 1;
  }
  function logout(ctx) { ctx.err(T.erreurs.autre('logout', "not login shell: use `exit'")); ctx.code = 1; }

  /** Les candidats que `complete` a prévus pour `commande` (utilisés par la touche Tab) : null si aucune règle. */
  function candidatsPour(commande, mot) {
    const r = regles.get(commande);
    if (!r) return null;
    return generer(r, mot);
  }

  return { compgen, complete, compopt, bind, suspend, logout, candidatsPour, regles, action };
}
