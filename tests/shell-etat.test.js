// uptime, free, df, ps, who, w : un système SIMULÉ ; on vérifie les formats (ceux de procps-ng et de coreutils) et ce qui est réel (l'occupation du disque virtuel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';

async function lancer(src, preparer) {
  const d = new Disque(); await d.creerDossier('/p');
  if (preparer) await preparer(d);
  const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
  const r = await sh.executer(src); sh.fermer();
  return { sortie: r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join(''), err: r.segments.filter((s) => s.flux !== 'sortie').map((s) => s.texte).join(''), code: r.code };
}

test('uptime : la ligne a la forme de procps, -p et -s aussi', async () => {
  const r = await lancer('uptime; uptime -p; uptime -s; uptime -V');
  const l = r.sortie.split('\n');
  assert.match(l[0], /^ \d\d:\d\d:\d\d up +[\d:]+(?: min)?,  1 user,  load average: \d\.\d\d, \d\.\d\d, \d\.\d\d$/);
  assert.match(l[1], /^up (\d+ hours?, )?\d+ minutes?$/);
  assert.match(l[2], /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.match(l[3], /^uptime from procps-ng /);
});

test('free : en-tête et lignes alignées sur 12 colonnes ; -h, -m, -t, -w', async () => {
  const r = await lancer('free; free -h; free -m -t; free -w');
  const l = r.sortie.split('\n');
  assert.equal(l[0], `${' '.repeat(15)}total        used        free      shared  buff/cache   available`);
  assert.match(l[1], /^Mem: {8}\s*\d+(\s+\d+){5}$/);
  assert.match(l[2], /^Swap: +\d+ +\d+ +\d+$/);
  assert.match(l[4], /^Mem: +\d+\.\dGi|^Mem: +\d+Gi/);
  assert.ok(l.some((x) => x.startsWith('Total:')));
  assert.ok(l.some((x) => x.includes('buffers') && x.includes('cache') && !x.includes('buff/cache')));
});

test('df : le disque virtuel est vraiment mesuré (taille limite, octets utilisés, inodes)', async () => {
  const vide = await lancer('df -k /p | tail -1');
  assert.match(vide.sortie, /^devstation +51200 +\d+ +\d+ +\d+% \/$/m);
  const plein = await lancer('df -B1 . | tail -1', async (d) => { await d.ecrire('/p/gros', new Uint8Array(4 * 1024 * 1024)); });
  const m = /^devstation +(\d+) +(\d+) +(\d+) +(\d+)%/.exec(plein.sortie);
  assert.equal(Number(m[1]), 50 * 1024 * 1024);
  assert.ok(Number(m[2]) >= 4 * 1024 * 1024);
  assert.equal(Number(m[1]), Number(m[2]) + Number(m[3]));
  const h = await lancer('df -h | head -1; df -i | head -1; df -T | head -1; df nofile; echo $?');
  assert.match(h.sortie, /^Filesystem +Size +Used +Avail Use% Mounted on\nFilesystem +Inodes +IUsed +IFree IUse% Mounted on\nFilesystem +Type +1K-blocks/);
  assert.equal(h.err, 'df: nofile: No such file or directory\n');
  assert.match(h.sortie, /1\n$/);
});

test('ps, who, w : formats de procps et de coreutils', async () => {
  const r = await lancer('ps; ps -ef | head -1; ps aux | head -1; ps -p 1 -o comm=; ps -o pid,cmd --no-headers | wc -l; ps -p 99999; echo "[$?]"');
  const l = r.sortie.split('\n');
  assert.match(l[0], /^ +PID TTY +TIME CMD$/);
  assert.match(l[1], /^ *\d+ pts\/0 +00:00:00 bash$/);
  assert.equal(l[3], 'UID          PID    PPID  C STIME TTY          TIME CMD');
  assert.equal(l[4], 'USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
  assert.equal(l[5], 'systemd');
  const q = await lancer('who; who -q; w -h | wc -l; w | head -2 | tail -1');
  const m = q.sortie.split('\n');
  assert.match(m[0], /^dev +pts\/0 +\d{4}-\d\d-\d\d \d\d:\d\d \(:0\)$/);
  assert.equal(m[1], 'dev');
  assert.equal(m[2], '# users=1');
  assert.equal(m[3], '1');
  assert.match(m[4], /^USER +TTY +FROM +LOGIN@ +IDLE +JCPU +PCPU WHAT$/);
});

test('stat -f : l’état du disque virtuel (blocs de 4 Kio, fichiers comptés)', async () => {
  const r = await lancer('stat -f -c "%S %b %c %l %T" .; stat -f -t . | wc -w; stat -f . | head -3; stat -f nosuch; echo "[$?]"');
  assert.match(r.sortie, /^4096 12800 20000 255 ext2\/ext3\n11\n  File: \.\n    ID: [0-9a-f]+ Namelen: 255     Type: ext2\/ext3\nBlock size: 4096       Fundamental block size: 4096\n\[1\]\n$/);
  assert.equal(r.err, "stat: cannot read file system information for 'nosuch': No such file or directory\n");
});

test('/dev : null, zero, random, urandom existent comme fichiers spéciaux', async () => {
  const r = await lancer('echo x > /dev/null; cat /dev/null | wc -c; head -c 3 /dev/zero | od -An -c; [ -c /dev/null ] && echo car; ls /dev/null; stat -c %F /dev/zero');
  assert.equal(r.sortie, '0\n  \\0  \\0  \\0\ncar\n/dev/null\ncharacter special file\n');
});

test('time : le temps écrit sur la sortie d’erreur, TIMEFORMAT respecté', async () => {
  const r = await lancer('TIMEFORMAT="t=%R"; time true');
  assert.match(r.err, /^t=\d+\.\d{3}\n$/);
  assert.equal(r.sortie, '');
});
