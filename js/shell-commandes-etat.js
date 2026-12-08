// Les commandes qui décrivent l'état de la machine : uptime, free, df, ps, who, w.
// Il n'y a pas de vraie machine derrière le terminal : ces commandes montrent un système SIMULÉ (une machine de 16 Go, un utilisateur, un bash et ses
// commandes) et l'occupation réelle du disque virtuel (df). Les formats, les options et les messages sont ceux de procps-ng 4.0 et de coreutils 9.12 ;
// seuls les chiffres de la machine sont inventés (ils ne peuvent pas être comparés au vrai système).
// (--help et --version de df : voir js/textes-gnu-aide.js, géré par l'interpréteur.)

import { lireOptions } from './shell-outils-gnu.js';
import { outilsLecture, citerToujours } from './shell-commandes-gnu.js';
import { LIMITES } from './disque.js';

const p2 = (n) => String(n).padStart(2, '0');

/** La machine simulée (en kio, comme /proc/meminfo). */
const MEMOIRE = { total: 16318456, utilise: 4021832, libre: 8312716, partage: 281220, cache: 3983908, disponible: 12296624, tampons: 212300, swapTotal: 8388604, swapUtilise: 0 };

/** Un nombre d'octets en « 7.7Gi » (puissances de 1024) ou « 7.9G » (si : puissances de 1000), comme les outils GNU et procps. */
function lisible(octets, si, sansI = false) {
  const base = si ? 1000 : 1024; const unites = si ? ['B', 'k', 'M', 'G', 'T', 'P'] : sansI ? ['B', 'K', 'M', 'G', 'T', 'P'] : ['B', 'Ki', 'Mi', 'Gi', 'Ti', 'Pi'];
  if (sansI && octets === 0) return '0';
  let v = octets; let k = 0;
  while (v >= base && k < unites.length - 1) { v /= base; k++; }
  if (k === 0) return sansI ? String(Math.round(v)) : `${Math.round(v)}B`;
  const arrondi = Math.ceil(v * 10 - 1e-9) / 10;
  return `${arrondi < 10 ? arrondi.toFixed(1) : String(Math.ceil(v - 1e-9))}${unites[k]}`;
}

export function creerCommandesEtat(o) {
  const { T, chemin, existe, disque } = o;
  const { err, essayer } = outilsLecture(o);
  const utilisateur = () => o.env.get('USER') ?? 'dev';
  const maintenant = () => new Date(o.maintenant());
  const debut = maintenant().getTime();
  const demarrage = () => new Date(debut - (2 * 3600 + 14 * 60) * 1000); // la machine « tourne » depuis 2 h 14 min avant l'ouverture du terminal
  const dureeSecondes = () => Math.max(0, Math.floor((maintenant().getTime() - demarrage().getTime()) / 1000));
  const date = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const heure = (d, secondes = true) => `${p2(d.getHours())}:${p2(d.getMinutes())}${secondes ? `:${p2(d.getSeconds())}` : ''}`;

  // ===================================================================================================== uptime
  function uptime(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { p: 'p', s: 's', V: 'V', h: 'h' }, longues: { pretty: 'p', since: 's', version: 'V', help: 'h' } });
    if (lu.erreur) { ctx.err(`${lu.erreur.replace(/^(invalid option -- |unrecognized option )/, (m) => (m.startsWith('invalid') ? 'invalid option -- ' : m))}`); ctx.err('Usage:\n uptime [options]\n\nOptions:\n -p, --pretty   show uptime in pretty format\n -h, --help     display this help and exit\n -s, --since    system up since\n -V, --version  output version information and exit\n\nFor more details see uptime(1).'); ctx.code = 1; return; }
    if (lu.reste.length > 0) { ctx.err('Usage:\n uptime [options]\n\nOptions:\n -p, --pretty   show uptime in pretty format\n -h, --help     display this help and exit\n -s, --since    system up since\n -V, --version  output version information and exit\n\nFor more details see uptime(1).'); ctx.code = 1; return; }
    const g = lu.o;
    if (g.h) { ctx.out('\nUsage:\n uptime [options]\n\nOptions:\n -p, --pretty   show uptime in pretty format\n -h, --help     display this help and exit\n -s, --since    system up since\n -V, --version  output version information and exit\n\nFor more details see uptime(1).\n'); return; }
    if (g.V) { ctx.out('uptime from procps-ng 4.0.7\n'); return; }
    if (g.s) { ctx.out(`${date(demarrage())} ${heure(demarrage())}\n`); return; }
    const s = dureeSecondes();
    const jours = Math.floor(s / 86400); const heures = Math.floor((s % 86400) / 3600); const minutes = Math.floor((s % 3600) / 60);
    if (g.p) {
      const morceaux = [];
      if (jours > 0) morceaux.push(`${jours} ${jours === 1 ? 'day' : 'days'}`);
      if (heures > 0) morceaux.push(`${heures} ${heures === 1 ? 'hour' : 'hours'}`);
      if (minutes > 0 || morceaux.length === 0) morceaux.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
      ctx.out(`up ${morceaux.join(', ')}\n`);
      return;
    }
    const duree = jours > 0 ? `${jours} ${jours === 1 ? 'day' : 'days'}, ${String(heures).padStart(2, ' ')}:${p2(minutes)}` : heures > 0 ? ` ${heures}:${p2(minutes)}` : `${minutes} min`;
    ctx.out(` ${heure(maintenant())} up ${duree},  1 user,  load average: 0.15, 0.10, 0.05\n`);
  }

  // ===================================================================================================== free
  function free(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { b: 'b', k: 'k', m: 'm', g: 'g', h: 'h', l: 'l', t: 't', v: 'v', w: 'w', s: 's:', c: 'c:' },
      longues: { bytes: 'b', kilo: 'kilo', mega: 'mega', giga: 'giga', tera: 'tera', peta: 'peta', kibi: 'k', mebi: 'm', gibi: 'g', tebi: 'tebi', pebi: 'pebi', human: 'h', si: 'si', lohi: 'l', total: 't', wide: 'w', seconds: 's:', count: 'c:', help: 'aide', version: 'V' },
    });
    if (lu.erreur) { ctx.err(`free: ${lu.erreur}`); ctx.err('\nUsage:\n free [options]\n\nTry \'free --help\' for more information.'); ctx.code = 1; return; }
    const g = lu.o;
    if (g.V) { ctx.out('free from procps-ng 4.0.7\n'); return; }
    if (g.aide) { ctx.out('\nUsage:\n free [options]\n\nOptions:\n -b, --bytes         show output in bytes\n     --kilo          show output in kilobytes\n     --mega          show output in megabytes\n     --giga          show output in gigabytes\n     --tera          show output in terabytes\n     --peta          show output in petabytes\n -k, --kibi          show output in kibibytes\n -m, --mebi          show output in mebibytes\n -g, --gibi          show output in gibibytes\n     --tebi          show output in tebibytes\n     --pebi          show output in pebibytes\n -h, --human         show human-readable output\n     --si            use powers of 1000 not 1024\n -l, --lohi          show detailed low and high memory statistics\n -L, --line          show output on a single line\n -t, --total         show total for RAM + swap\n -v, --committed     show committed memory and commit limit\n -s, --seconds N     repeat printing every N seconds\n -c, --count N       repeat printing N times, then exit\n -w, --wide          wide output\n\n     --help     display this help and exit\n -V, --version  output version information and exit\n\nFor more details see free(1).\n'); return; }
    const si = Boolean(g.si);
    let diviseur = 1024; let humain = Boolean(g.h);
    if (g.b) diviseur = 1 / 1024 * 1; // octets : on multiplie par 1024 plus bas
    if (g.k) diviseur = 1; if (g.m) diviseur = 1024; if (g.g) diviseur = 1024 * 1024;
    if (g.kilo) diviseur = 1000 / 1024; if (g.mega) diviseur = (1000 * 1000) / 1024; if (g.giga) diviseur = (1000 ** 3) / 1024; if (g.tera) diviseur = (1000 ** 4) / 1024;
    if (g.tebi) diviseur = 1024 ** 3; if (g.pebi) diviseur = 1024 ** 4; if (g.peta) diviseur = (1000 ** 5) / 1024;
    if (g.k && !g.m && !g.g) diviseur = 1;
    if (si && !g.k && !g.m && !g.g && !g.b && !g.h) diviseur = 1000 / 1024; // --si seul : comme --kilo
    const nombre = (kio) => {
      if (humain) return lisible(kio * 1024, si);
      if (g.b) return String(kio * 1024);
      return String(Math.floor(kio / diviseur));
    };
    const m = MEMOIRE;
    const swapLibre = m.swapTotal - m.swapUtilise;
    const colonnes = g.w ? ['total', 'used', 'free', 'shared', 'buffers', 'cache', 'available'] : ['total', 'used', 'free', 'shared', 'buff/cache', 'available'];
    const ligne = (nom, valeurs) => `${nom.padEnd(8)}${valeurs.map((v) => String(v).padStart(12)).join('')}\n`;
    const afficher = () => {
      let texte = `${' '.repeat(8)}${colonnes.map((c) => c.padStart(12)).join('')}\n`;
      const mem = g.w ? [m.total, m.utilise, m.libre, m.partage, m.tampons, m.cache - m.tampons, m.disponible] : [m.total, m.utilise, m.libre, m.partage, m.cache, m.disponible];
      texte += ligne('Mem:', mem.map(nombre));
      if (g.l) { texte += ligne('Low:', [m.total, m.utilise, m.libre].map(nombre)); texte += ligne('High:', [0, 0, 0].map(nombre)); }
      texte += ligne('Swap:', [m.swapTotal, m.swapUtilise, swapLibre].map(nombre));
      if (g.t) texte += ligne('Total:', [m.total + m.swapTotal, m.utilise + m.swapUtilise, m.libre + swapLibre].map(nombre));
      return texte;
    };
    const repetitions = g.c !== undefined ? Number(g.c) : 1;
    if (g.c !== undefined && (!/^\d+$/.test(g.c) || Number(g.c) === 0)) { ctx.err(`free: failed to parse count argument: '${g.c}'`); ctx.code = 1; return; }
    if (g.s !== undefined && !(Number(g.s) > 0)) { ctx.err(`free: seconds argument '${g.s}' failed`); ctx.code = 1; return; }
    for (let k = 0; k < repetitions; k++) { if (k > 0) ctx.out('\n'); ctx.out(afficher()); }
  }

  // ===================================================================================================== df
  function df(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { a: 'a', B: 'B:', h: 'h', H: 'H', i: 'i', k: 'k', l: 'l', P: 'P', t: 't:', T: 'T', x: 'x:', m: 'm' },
      longues: { all: 'a', 'block-size': 'B:', 'human-readable': 'h', si: 'H', inodes: 'i', local: 'l', portability: 'P', 'type': 't:', 'print-type': 'T', 'exclude-type': 'x:', total: 'total', sync: 'sync', 'no-sync': 'nosync', output: 'sortie?' },
    });
    if (lu.erreur) { err(ctx, 'df', lu.erreur); essayer(ctx, 'df'); ctx.code = 1; return; }
    const g = lu.o;
    // -B : « 1M », « K », « 1000 », « 3 »… ; la taille d'un bloc, l'étiquette de l'en-tête et un suffixe éventuel (« K » seul) derrière les nombres
    const SUFFIXES = { '': 1, K: 1024, M: 1048576, G: 1073741824, T: 1099511627776, KB: 1000, MB: 1e6, GB: 1e9, TB: 1e12, k: 1024, KiB: 1024, MiB: 1048576, GiB: 1073741824 };
    let unite = g.m ? 1048576 : 1024; let etiquette = g.m ? '1M-blocks' : '1K-blocks'; let suffixeValeur = '';
    if (g.B !== undefined) {
      const m = /^(\d*)([A-Za-z]*)$/.exec(g.B);
      if (!m || !Object.hasOwn(SUFFIXES, m[2]) || (m[1] === '' && m[2] === '') || (m[1] !== '' && Number(m[1]) === 0)) { err(ctx, 'df', `invalid ${ctx.args.some((a) => a.startsWith('--block-size')) ? '--block-size' : '-B'} argument ‘${g.B}’`); ctx.code = 1; return; }
      const n = m[1] === '' ? 1 : Number(m[1]);
      unite = n * SUFFIXES[m[2]];
      const nom = m[2] === 'KB' ? 'kB' : m[2];
      etiquette = `${n}${nom === '' ? 'B' : nom}-blocks`;
      if (m[1] === '' && m[2] !== '') suffixeValeur = m[2];
    }
    if (g.P && g.B === undefined && !g.m) etiquette = '1024-blocks';
    const total = LIMITES.octetsTotal; const utilises = Math.min(total, disque.octets ?? 0);
    const noeudsTotal = LIMITES.nombre; const noeudsUtilises = disque.noeuds?.size ?? 0;
    const cible = (arg) => {
      if (!existe(chemin(arg))) { err(ctx, 'df', `${arg}: No such file or directory`); ctx.code = 1; return false; }
      return true;
    };
    for (const a of lu.reste) cible(a);
    if (lu.reste.length > 0 && lu.reste.every((a) => !existe(chemin(a)))) return;
    if (g.t !== undefined && g.t !== 'devstation') { ctx.err('df: no file systems processed'); ctx.code = 1; return; }
    if (g.x !== undefined && g.x === 'devstation') { ctx.err('df: no file systems processed'); ctx.code = 1; return; }
    const humain = g.h || g.H;
    const cel = (n) => (humain ? lisible(n, Boolean(g.H), true) : `${Math.ceil(n / unite)}${suffixeValeur}`);
    let lignes; let entetes; let alignements;
    const nomUnite = g.h || g.H ? 'Size' : etiquette;
    if (g.i) {
      const libres = noeudsTotal - noeudsUtilises;
      entetes = ['Filesystem', ...(g.T ? ['Type'] : []), 'Inodes', 'IUsed', 'IFree', 'IUse%', 'Mounted on'];
      lignes = [['devstation', ...(g.T ? ['ext4'] : []), String(noeudsTotal), String(noeudsUtilises), String(libres), `${Math.ceil((noeudsUtilises * 100) / noeudsTotal)}%`, '/']];
      alignements = ['g', ...(g.T ? ['g'] : []), 'd', 'd', 'd', 'd', 'g'];
    } else {
      entetes = ['Filesystem', ...(g.T ? ['Type'] : []), nomUnite, 'Used', humain ? 'Avail' : 'Available', 'Use%', 'Mounted on'];
      lignes = [['devstation', ...(g.T ? ['ext4'] : []), cel(total), cel(utilises), cel(total - utilises), `${Math.ceil((utilises * 100) / total)}%`, '/']];
      alignements = ['g', ...(g.T ? ['g'] : []), 'd', 'd', 'd', 'd', 'g'];
    }
    if (g.P) entetes[entetes.length - 2] = 'Capacity';
    if (g.total) lignes.push(lignes[0].map((v, k) => (k === 0 ? 'total' : k === lignes[0].length - 1 ? '-' : g.T && k === 1 ? '-' : v)));
    const minimum = humain ? [14, ...(g.T ? [4] : []), 5, 5, 5, 4, 0] : [14, ...(g.T ? [4] : []), 9, 8, 9, 4, 0];
    const largeurs = entetes.map((e, k) => Math.max(e.length, minimum[k] ?? 0, ...lignes.map((l) => l[k].length)));
    const formater = (cases) => `${cases.map((c, k) => (k === cases.length - 1 ? c : alignements[k] === 'g' ? c.padEnd(largeurs[k]) : c.padStart(largeurs[k]))).join(' ')}\n`;
    ctx.out(formater(entetes));
    for (const l of lignes) ctx.out(formater(l));
  }

  // ===================================================================================================== ps
  /** Les processus de la machine simulée : le système, le bash du terminal, et `ps` lui-même. */
  const PID_SHELL = 4242;
  function processus() {
    const u = utilisateur(); const ps = PID_SHELL + 17;
    const hDemarrage = heure(demarrage(), false); const hShell = heure(new Date(debut), false);
    return [
      { uid: 'root', pid: 1, ppid: 0, tty: '?', stat: 'Ss', debut: hDemarrage, temps: 3, cmd: '/sbin/init', court: 'systemd', terminal: false },
      { uid: 'root', pid: 2, ppid: 0, tty: '?', stat: 'S', debut: hDemarrage, temps: 0, cmd: '[kthreadd]', court: 'kthreadd', terminal: false },
      { uid: u, pid: 809, ppid: 1, tty: '?', stat: 'Ss', debut: hDemarrage, temps: 1, cmd: '/usr/lib/systemd/systemd --user', court: 'systemd', terminal: false },
      { uid: u, pid: PID_SHELL, ppid: 809, tty: 'pts/0', stat: 'Ss', debut: hShell, temps: 0, cmd: '-bash', court: 'bash', terminal: true },
      { uid: u, pid: ps, ppid: PID_SHELL, tty: 'pts/0', stat: 'R+', debut: heure(maintenant(), false), temps: 0, cmd: 'ps', court: 'ps', terminal: true },
    ];
  }
  const horloge = (s) => `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
  function ps(ctx) {
    let args = ctx.args.slice(); const opts = new Set(); let colonnes = null; let pids = null; let utilisateurs = null; let sansEntete = false; let format = 'defaut';
    const echec = (m) => { ctx.err(m); ctx.err('\nUsage:\n ps [options]\n\n Try \'ps --help <simple|list|output|threads|misc|all>\'\n  or \'ps --help <s|l|o|t|m|a>\'\n for additional help text.\n\nFor more details see ps(1).'); ctx.code = 1; };
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--no-headers' || a === '--no-heading') { sansEntete = true; continue; }
      if (a === '--help') { ctx.out('\nUsage:\n ps [options]\n\n Try \'ps --help <simple|list|output|threads|misc|all>\'\n  or \'ps --help <s|l|o|t|m|a>\'\n for additional help text.\n\nFor more details see ps(1).\n'); return; }
      if (a === '--version' || a === '-V') { ctx.out('ps from procps-ng 4.0.7\n'); return; }
      if (/^-[A-Za-z]+$/.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const c = a[k];
          if ('eAaxfFlj'.includes(c)) opts.add(c);
          else if (c === 'o' || c === 'p' || c === 'u' || c === 'U') {
            const v = a.slice(k + 1) || args[++i];
            if (v === undefined) { echec('error: improper list'); return; }
            if (c === 'o') colonnes = v.split(/[ ,]+/).filter(Boolean); else if (c === 'p') pids = v.split(',').map(Number); else utilisateurs = v.split(',');
            break;
          } else { echec(`ps: invalid option -- '${c}'`); return; }
        }
        continue;
      }
      if (/^[a-zA-Z]+$/.test(a) && i === 0) { // le style BSD : « ps aux »
        for (const c of a) { if ('auxfw'.includes(c)) { if (c === 'a' || c === 'x') opts.add(c === 'a' ? 'a' : 'x'); if (c === 'u') format = 'u'; } else { ctx.err('error: unsupported SysV option'); ctx.code = 1; return; } }
        continue;
      }
      if (/^\d+(,\d+)*$/.test(a)) { pids = a.split(',').map(Number); continue; }
      ctx.err('error: garbage option'); ctx.code = 1; return;
    }
    if (opts.has('f')) format = format === 'u' ? 'u' : 'f';
    if (opts.has('l')) format = 'l';
    let liste = processus();
    const tous = opts.has('e') || opts.has('A') || opts.has('x') || (opts.has('a') && !pids);
    if (pids !== null) liste = liste.filter((p) => pids.includes(p.pid));
    else if (utilisateurs !== null) liste = liste.filter((p) => utilisateurs.includes(p.uid));
    else if (!tous) liste = liste.filter((p) => p.terminal);
    const lignes = []; const entetes = [];
    const lien = { PID: ['PID', (p) => String(p.pid), 'd'], PPID: ['PPID', (p) => String(p.ppid), 'd'], TTY: ['TTY', (p) => p.tty, 'g'], TIME: ['TIME', (p) => horloge(p.temps), 'd'],
      CMD: ['CMD', (p) => p.court, 'g'], COMMAND: ['COMMAND', (p) => p.cmd.replace(/^-/, ''), 'g'], USER: ['USER', (p) => p.uid, 'g'], COMM: ['COMMAND', (p) => p.court, 'g'], ARGS: ['COMMAND', (p) => p.cmd.replace(/^-/, ''), 'g'], STAT: ['STAT', (p) => p.stat, 'g'], PCPU: ['%CPU', () => '0.0', 'd'], PMEM: ['%MEM', () => '0.0', 'd'], '%CPU': ['%CPU', () => '0.0', 'd'], '%MEM': ['%MEM', () => '0.0', 'd'] };
    let defs;
    if (colonnes !== null) {
      defs = [];
      for (const c of colonnes) {
        const [nom, titre] = c.split('=');
        const cle = nom.toUpperCase() === 'CMD' || nom === 'cmd' ? 'CMD' : nom.toUpperCase();
        if (!lien[cle] && !(cle === 'ARGS' || cle === 'COMM')) { ctx.err(`error: unknown user-defined format specifier "${nom}"`); ctx.err('\nUsage:\n ps [options]\n\n Try \'ps --help <simple|list|output|threads|misc|all>\'\n  or \'ps --help <s|l|o|t|m|a>\'\n for additional help text.\n\nFor more details see ps(1).'); ctx.code = 1; return; }
        const d = [...lien[cle]]; if (titre !== undefined) d[0] = titre; defs.push(d);
      }
      if (colonnes.every((c) => c.includes('='))) sansEntete = sansEntete || colonnes.every((c) => c.split('=')[1] === '');
    } else if (format === 'u') defs = [['USER', (p) => p.uid, 'g'], ['PID', (p) => String(p.pid), 'd'], ['%CPU', () => '0.0', 'd'], ['%MEM', () => '0.0', 'd'], ['VSZ', (p) => String(p.pid === 2 ? 0 : 12000 + p.pid), 'd'], ['RSS', (p) => String(p.pid === 2 ? 0 : 4000 + (p.pid % 1000)), 'd'], ['TTY', (p) => p.tty, 'g'], ['STAT', (p) => p.stat, 'g'], ['START', (p) => p.debut, 'd'], ['TIME', (p) => `${Math.floor(p.temps / 60)}:${p2(p.temps % 60)}`, 'd'], ['COMMAND', (p) => p.cmd, 'g']];
    else if (format === 'f') defs = [['UID', (p) => p.uid, 'g'], ['PID', (p) => String(p.pid), 'd'], ['PPID', (p) => String(p.ppid), 'd'], ['C', () => '0', 'd'], ['STIME', (p) => p.debut, 'd'], ['TTY', (p) => p.tty, 'g'], ['TIME', (p) => horloge(p.temps), 'd'], ['CMD', (p) => p.cmd, 'g']];
    else if (format === 'l') defs = [['F', () => '0', 'd'], ['S', (p) => p.stat[0], 'g'], ['UID', (p) => (p.uid === 'root' ? '0' : '1000'), 'd'], ['PID', (p) => String(p.pid), 'd'], ['PPID', (p) => String(p.ppid), 'd'], ['C', () => '0', 'd'], ['PRI', () => '80', 'd'], ['NI', () => '0', 'd'], ['ADDR', () => '-', 'd'], ['SZ', (p) => String(3000 + (p.pid % 1000)), 'd'], ['WCHAN', () => '-', 'g'], ['TTY', (p) => p.tty, 'g'], ['TIME', (p) => horloge(p.temps), 'd'], ['CMD', (p) => p.court, 'g']];
    else defs = [lien.PID, lien.TTY, lien.TIME, lien.CMD];
    for (const d of defs) entetes.push(d[0]);
    for (const p of liste) lignes.push(defs.map((d) => d[1](p)));
    // les largeurs minimales de procps : les numéros de processus sur 7 caractères (pid_max à 7 chiffres), le terminal sur 8…
    const MIN = { USER: 8, UID: format === 'l' ? 5 : 8, PID: 7, PPID: 7, '%CPU': 4, '%MEM': 4, VSZ: 6, RSS: 5, TTY: 8, STAT: 4, START: 5, TIME: format === 'u' ? 6 : 8, C: 2, STIME: 5, PRI: 3, NI: 3, ADDR: 4, SZ: 5, WCHAN: 6 };
    const largeurs = entetes.map((e, k) => Math.max(e.length, MIN[e] ?? 0, ...lignes.map((l) => l[k].length)));
    const fmt = (cases) => `${cases.map((c, k) => (k === cases.length - 1 && defs[k][2] === 'g' ? c : defs[k][2] === 'g' ? c.padEnd(largeurs[k]) : c.padStart(largeurs[k]))).join(' ')}\n`;
    if (!sansEntete) ctx.out(fmt(entetes));
    for (const l of lignes) ctx.out(fmt(l));
    if (liste.length === 0 && (pids !== null || utilisateurs !== null)) ctx.code = 1;
  }

  // ===================================================================================================== who / w
  const connexion = () => new Date(debut);
  function who(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { H: 'H', q: 'q', b: 'b', u: 'u', a: 'a', m: 'm', s: 's', T: 'T', w: 'w', r: 'r', d: 'd', l: 'l', p: 'p', t: 't', i: 'u' }, longues: { heading: 'H', count: 'q', boot: 'b', users: 'u', all: 'a', mesg: 'T', message: 'T', writable: 'T', runlevel: 'r', dead: 'd', login: 'l', process: 'p', time: 't', lookup: 'lookup', 'ips': 'ips' } });
    if (lu.erreur) { err(ctx, 'who', lu.erreur); essayer(ctx, 'who'); ctx.code = 1; return; }
    const g = lu.o;
    if (lu.reste.length > 2) { err(ctx, 'who', `extra operand ${citerToujours(lu.reste[2])}`); essayer(ctx, 'who'); ctx.code = 1; return; }
    if (g.q) { ctx.out(`${utilisateur()}\n# users=1\n`); return; }
    if (g.b) { ctx.out(`         system boot ${date(demarrage())} ${heure(demarrage(), false)}\n`); return; }
    const moiSeulement = g.m || (lu.reste.length === 2);
    if (g.H) ctx.out(`${'NAME'.padEnd(8)} ${g.T ? '  ' : ''}${'LINE'.padEnd(12)} ${'TIME'.padEnd(16)}${g.u ? ' IDLE          PID ' : ' '}COMMENT\n`);
    void moiSeulement;
    ctx.out(`${utilisateur().padEnd(8)} ${g.T ? '+ ' : ''}${'pts/0'.padEnd(12)} ${date(connexion())} ${heure(connexion(), false)}${g.u ? '   .          4242' : ''} (:0)\n`);
  }
  function w(ctx) {
    const lu = lireOptions(ctx.args, { courtes: { h: 'h', u: 'u', s: 's', f: 'f', i: 'i', n: 'n', o: 'o', V: 'V' }, longues: { 'no-header': 'h', 'short': 's', 'from': 'f', 'ip-addr': 'i', 'old-style': 'o', version: 'V' } });
    if (lu.erreur) { ctx.err(`w: ${lu.erreur}`); ctx.code = 1; return; }
    const g = lu.o;
    if (g.V) { ctx.out('w from procps-ng 4.0.7\n'); return; }
    if (!g.h) { uptime({ ...ctx, args: [], out: ctx.out, err: ctx.err }); ctx.out(g.s ? 'USER     TTY      IDLE WHAT\n' : 'USER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU WHAT\n'); }
    const hLogin = heure(connexion(), false);
    ctx.out(g.s ? `${utilisateur().padEnd(8)} ${'pts/0'.padEnd(8)} ${'0.00s'.padStart(5)} -bash\n` : `${utilisateur().padEnd(8)} ${'pts/0'.padEnd(8)} ${':0'.padEnd(16)} ${hLogin.padEnd(8)} ${'0.00s'.padStart(6)} ${'0.01s'.padStart(6)} ${'0.00s'.padStart(5)} -bash\n`);
  }

  void T;
  return { uptime, free, df, ps, who, w };
}
