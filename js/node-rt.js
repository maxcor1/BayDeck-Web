// Le « node » simulé : exécute un script JavaScript (CommonJS ou modules ES) contre une COPIE du disque virtuel, avec `console`, `process`,
// `require('fs' | 'path' | 'os' | 'util' | 'events' | 'assert' | 'readline' | 'url' | 'crypto' | …)` réécrits ici. Aucun vrai Node, aucun
// accès au réseau ni à la page : ce code tourne DANS un Worker isolé (voir node-isole.js), jamais dans la page de l'IDE.
//
// `executerScriptNode(R, ent, hote)` est copiée telle quelle (Function.prototype.toString) dans le texte du Worker : elle ne doit donc
// utiliser AUCUNE valeur extérieure à elle-même, hormis `R` (le socle de node-rt-base.js : path, Buffer, EventEmitter, inspect, format,
// util, assert) et les globales d'un Worker. Les modifications faites au disque sont rendues à la fin (`ecritures`), l'IDE les applique.
//
// ent  : { fichier (chemin absolu ou null), source, eval ('e' | 'p' | null), argv, env, cwd, stdin (texte ou null), tty, instantane, version, nomMachine, utilisateur }
// hote : { sortie(texte), erreur(texte), global, surRejet(fonction) }
// Retourne { code, ecritures : [{ op: 'supprimer' | 'dossier' | 'fichier', chemin, contenu? }] }

export async function executerScriptNode(R, ent, hote) {
  const g = hote.global;
  const P = R.path;
  const vraiSetTimeout = g.setTimeout.bind(g);
  const vraiClearTimeout = g.clearTimeout.bind(g);
  const vraiSetInterval = g.setInterval.bind(g);
  const vraiClearInterval = g.clearInterval.bind(g);
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const ENV = { PATH: '/usr/local/bin:/usr/bin:/bin', ...ent.env };
  let cwd = ent.cwd || '/';
  const VERSION = ent.version || 'v22.12.0';
  R.cwd = () => cwd;

  const erreurType = (msg, code = 'ERR_INVALID_ARG_TYPE', Classe = TypeError) => { const e = new Classe(msg); e.code = code; return e; };
  const decrire = (v) => (v === null ? 'null' : v === undefined ? 'undefined' : typeof v === 'function' ? `function ${v.name}` : typeof v === 'object' ? (v.constructor?.name ? `an instance of ${v.constructor.name}` : R.inspect(v, { depth: -1 })) : `type ${typeof v} (${R.inspect(v)})`);
  const erreurNode = (message, code, Classe = Error) => { const e = new Classe(message); e.code = code; return e; };

  // ============================================================================================================== état du processus
  let fini = false;
  let codeSortie = 0;
  let actifs = 0; // minuteries, immédiats et opérations asynchrones en cours : tant qu'il y en a, le processus reste vivant
  let reposPlanifie = false;
  const minuteries = new Set();
  let resoudreFin;
  const termine = new Promise((ok) => { resoudreFin = ok; });
  class SortieProcessus { constructor(code) { this.code = code; } }

  const ecrireSortie = (t) => { if (!fini) hote.sortie(t); };
  const ecrireErreur = (t) => { if (!fini) hote.erreur(t); };

  // ================================================================================================================ disque en mémoire
  const FS = new Map();
  for (const n of ent.instantane) FS.set(n.chemin, n.type === 'dossier' ? { t: 'd', m: n.modifie || 0 } : { t: 'f', c: n.contenu, m: n.modifie || 0 });
  FS.set('/', { t: 'd', m: 0 });
  const INITIAL = new Map(FS);
  const ERRNO = {
    ENOENT: [-2, 'no such file or directory'], EEXIST: [-17, 'file already exists'], ENOTDIR: [-20, 'not a directory'], EISDIR: [-21, 'illegal operation on a directory'],
    ENOTEMPTY: [-39, 'directory not empty'], EACCES: [-13, 'permission denied'], EINVAL: [-22, 'invalid argument'], ENOSYS: [-38, 'function not implemented'], EBADF: [-9, 'bad file descriptor'],
  };
  const originaux = new Map();
  function erreurFs(code, appel, chemin, dest) {
    chemin = originaux.get(chemin) ?? chemin; dest = originaux.get(dest) ?? dest;
    const e = new Error(`${code}: ${ERRNO[code][1]}, ${appel}${chemin === undefined ? '' : ` '${chemin}'`}${dest === undefined ? '' : ` -> '${dest}'`}`);
    e.errno = ERRNO[code][0]; e.code = code; e.syscall = appel;
    if (chemin !== undefined) e.path = chemin;
    if (dest !== undefined) e.dest = dest;
    return e;
  }
  function cheminDe(p, nom = 'path') {
    if (typeof p === 'string') { /* ok */ } else if (p instanceof Uint8Array) p = dec.decode(p);
    else if (p && typeof p === 'object' && p.href && p.protocol === 'file:') p = decodeURIComponent(p.pathname);
    else throw erreurType(`The "${nom}" argument must be of type string or an instance of Buffer or URL. Received ${decrire(p)}`);
    if (p.includes('\u0000')) throw erreurType(`The argument '${nom}' must be a string, Uint8Array, or URL without null bytes. Received ${R.inspect(p)}`, 'ERR_INVALID_ARG_VALUE');
    const absolu = P.resolve(cwd, p);
    originaux.set(absolu, p);
    return absolu;
  }
  const typeDe = (c) => FS.get(c)?.t;
  const enfants = (c) => {
    const pre = c === '/' ? '/' : `${c}/`; const noms = [];
    for (const k of FS.keys()) if (k !== c && k.startsWith(pre) && !k.slice(pre.length).includes('/')) noms.push(k.slice(pre.length));
    return noms.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  };
  const verifierParent = (c, appel, original) => {
    const pr = P.dirname(c);
    if (typeDe(pr) === undefined) throw erreurFs('ENOENT', appel, original ?? c);
    if (typeDe(pr) !== 'd') throw erreurFs('ENOTDIR', appel, original ?? c);
  };
  const octetsDe = (donnees, encodage) => {
    if (typeof donnees === 'string') return R.Buffer.from(donnees, encodage);
    if (ArrayBuffer.isView(donnees)) return new Uint8Array(donnees.buffer, donnees.byteOffset, donnees.byteLength);
    throw erreurType(`The "data" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received ${decrire(donnees)}`);
  };
  const optEnc = (o) => (typeof o === 'string' ? o : o?.encoding ?? null);
  const stdinOctets = () => R.Buffer.from(ent.stdin ?? '', 'utf8');

  class Stats {
    constructor(e, taille) {
      const dir = e.t === 'd';
      this.dev = 2049; this.mode = dir ? 0o40755 : 0o100644; this.nlink = 1; this.uid = 1000; this.gid = 1000; this.rdev = 0; this.blksize = 4096; this.ino = 0;
      this.size = dir ? 4096 : taille; this.blocks = Math.ceil(this.size / 512);
      this.atimeMs = this.mtimeMs = this.ctimeMs = this.birthtimeMs = e.m;
      this.atime = new Date(e.m); this.mtime = new Date(e.m); this.ctime = new Date(e.m); this.birthtime = new Date(e.m);
      Object.defineProperty(this, '_d', { value: dir });
    }
    isFile() { return !this._d; }
    isDirectory() { return this._d; }
    isSymbolicLink() { return false; }
    isFIFO() { return false; }
    isSocket() { return false; }
    isBlockDevice() { return false; }
    isCharacterDevice() { return false; }
  }
  class Dirent {
    constructor(nom, dossier, dir) { this.name = nom; this.parentPath = dossier; this.path = dossier; Object.defineProperty(this, '_d', { value: dir }); }
    isFile() { return !this._d; }
    isDirectory() { return this._d; }
    isSymbolicLink() { return false; }
    isFIFO() { return false; }
    isSocket() { return false; }
    isBlockDevice() { return false; }
    isCharacterDevice() { return false; }
  }

  function lectureFichier(p, opts) {
    if (p === 0 || p === '/dev/stdin') { const b = stdinOctets(); const e = optEnc(opts); return e ? b.toString(e) : b; }
    const c = cheminDe(p);
    const e = FS.get(c);
    if (!e) throw erreurFs('ENOENT', 'open', c);
    if (e.t === 'd') throw erreurFs('EISDIR', 'read');
    const b = R.Buffer.from(e.c);
    const encodage = optEnc(opts);
    return encodage ? b.toString(encodage) : b;
  }
  function ecritureFichier(p, donnees, opts, ajouter) {
    const c = cheminDe(p);
    const o = typeof opts === 'string' ? { encoding: opts } : opts ?? {};
    const octets = octetsDe(donnees, o.encoding);
    ajouter = ajouter || (typeof o.flag === 'string' && o.flag.startsWith('a'));
    if (c === '/dev/stdout') { ecrireSortie(dec.decode(octets)); return; }
    if (c === '/dev/stderr') { ecrireErreur(dec.decode(octets)); return; }
    if (c === '/dev/null') return;
    const ex = FS.get(c);
    if (ex?.t === 'd') throw erreurFs('EISDIR', 'open', c);
    if (!ex) verifierParent(c, 'open', c);
    else if (typeof o.flag === 'string' && o.flag.includes('x')) throw erreurFs('EEXIST', 'open', c);
    let contenu;
    if (ajouter && ex) { contenu = new Uint8Array(ex.c.length + octets.length); contenu.set(ex.c); contenu.set(octets, ex.c.length); } else contenu = new Uint8Array(octets);
    FS.set(c, { t: 'f', c: contenu, m: Date.now() });
  }
  function creerDossier(p, opts) {
    const c = cheminDe(p);
    const recursif = typeof opts === 'object' && opts !== null && opts.recursive === true;
    if (recursif) {
      let premier;
      const manquants = [];
      for (let q = c; q !== '/'; q = P.dirname(q)) {
        const t = typeDe(q);
        if (t === 'f') throw erreurFs(q === c ? 'EEXIST' : 'ENOTDIR', 'mkdir', c);
        if (t === undefined) manquants.unshift(q);
      }
      for (const q of manquants) { FS.set(q, { t: 'd', m: Date.now() }); premier ??= q; }
      return premier;
    }
    if (FS.has(c)) throw erreurFs('EEXIST', 'mkdir', c);
    verifierParent(c, 'mkdir', c);
    FS.set(c, { t: 'd', m: Date.now() });
    return undefined;
  }
  function supprimerArbre(c) { for (const k of [...FS.keys()]) if (k === c || k.startsWith(`${c}/`)) FS.delete(k); }
  function renommer(a, b) {
    const ca = cheminDe(a, 'oldPath'); const cb = cheminDe(b, 'newPath');
    if (!FS.has(ca)) throw erreurFs('ENOENT', 'rename', ca, cb);
    verifierParent(cb, 'rename', ca);
    if (ca === cb) return;
    if (cb.startsWith(`${ca}/`)) throw erreurFs('EINVAL', 'rename', ca, cb);
    const src = FS.get(ca); const dst = FS.get(cb);
    if (dst) {
      if (dst.t === 'd' && src.t === 'f') throw erreurFs('EISDIR', 'rename', ca, cb);
      if (dst.t === 'f' && src.t === 'd') throw erreurFs('ENOTDIR', 'rename', ca, cb);
      if (dst.t === 'd' && enfants(cb).length > 0) throw erreurFs('ENOTEMPTY', 'rename', ca, cb);
      supprimerArbre(cb);
    }
    const deplaces = [...FS.entries()].filter(([k]) => k === ca || k.startsWith(`${ca}/`));
    for (const [k] of deplaces) FS.delete(k);
    for (const [k, v] of deplaces) FS.set(cb + k.slice(ca.length), v);
  }
  function copierArbre(ca, cb, recursif, exclusif) {
    const src = FS.get(ca);
    if (!src) throw erreurFs('ENOENT', 'cp', ca, cb);
    if (src.t === 'f') {
      if (FS.get(cb)?.t === 'd') throw erreurFs('EISDIR', 'cp', ca, cb);
      if (exclusif && FS.has(cb)) throw erreurFs('EEXIST', 'copyfile', ca, cb);
      verifierParent(cb, 'copyfile', ca);
      FS.set(cb, { t: 'f', c: new Uint8Array(src.c), m: Date.now() });
      return;
    }
    if (!recursif) throw erreurNode(`Recursive option is required to copy a directory: cp returned EISDIR (${ca} is a directory (not copied)) ${ca}`, 'ERR_FS_EISDIR');
    if (!FS.has(cb)) FS.set(cb, { t: 'd', m: Date.now() });
    for (const nom of enfants(ca)) copierArbre(`${ca === '/' ? '' : ca}/${nom}`, `${cb}/${nom}`, true, false);
  }

  const fsSync = {
    existsSync(p) { try { const c = cheminDe(p); return FS.has(c); } catch { return false; } },
    readFileSync: lectureFichier,
    writeFileSync(p, d, o) { ecritureFichier(p, d, o, false); },
    appendFileSync(p, d, o) { ecritureFichier(p, d, o, true); },
    mkdirSync: creerDossier,
    readdirSync(p, o) {
      const c = cheminDe(p);
      const e = FS.get(c);
      if (!e) throw erreurFs('ENOENT', 'scandir', c);
      if (e.t !== 'd') throw erreurFs('ENOTDIR', 'scandir', c);
      const avecTypes = typeof o === 'object' && o !== null && o.withFileTypes === true;
      if (typeof o === 'object' && o !== null && o.recursive === true) {
        const sortie = [];
        const pre = c === '/' ? '/' : `${c}/`;
        for (const k of [...FS.keys()].sort()) if (k !== c && k.startsWith(pre)) sortie.push(avecTypes ? new Dirent(P.basename(k), P.dirname(k), FS.get(k).t === 'd') : k.slice(pre.length));
        return sortie;
      }
      return enfants(c).map((nom) => (avecTypes ? new Dirent(nom, c, FS.get(`${c === '/' ? '' : c}/${nom}`).t === 'd') : nom));
    },
    statSync(p, o) {
      const c = cheminDe(p); const e = FS.get(c);
      if (!e) { if (o?.throwIfNoEntry === false) return undefined; throw erreurFs('ENOENT', 'stat', c); }
      return new Stats(e, e.c?.length ?? 0);
    },
    unlinkSync(p) { const c = cheminDe(p); const e = FS.get(c); if (!e) throw erreurFs('ENOENT', 'unlink', c); if (e.t === 'd') throw erreurFs('EISDIR', 'unlink', c); FS.delete(c); },
    rmdirSync(p, o) {
      const c = cheminDe(p); const e = FS.get(c);
      if (!e) throw erreurFs('ENOENT', 'rmdir', c);
      if (e.t !== 'd') throw erreurFs('ENOTDIR', 'rmdir', c);
      if (enfants(c).length > 0) { if (o?.recursive) { supprimerArbre(c); return; } throw erreurFs('ENOTEMPTY', 'rmdir', c); }
      if (c === '/') throw erreurFs('EACCES', 'rmdir', c);
      FS.delete(c);
    },
    rmSync(p, o = {}) {
      const c = cheminDe(p); const e = FS.get(c);
      if (!e) { if (o.force) return; throw erreurFs('ENOENT', 'stat', c); }
      if (e.t === 'd') { if (!o.recursive) throw erreurNode(`Path is a directory: rm returned EISDIR (is a directory) ${c}`, 'ERR_FS_EISDIR', Error); if (c === '/') throw erreurFs('EACCES', 'rm', c); supprimerArbre(c); } else FS.delete(c);
    },
    renameSync: renommer,
    copyFileSync(a, b, mode) { copierArbre(cheminDe(a, 'src'), cheminDe(b, 'dest'), false, (mode & 1) === 1); },
    cpSync(a, b, o = {}) { copierArbre(cheminDe(a, 'src'), cheminDe(b, 'dest'), o.recursive === true, o.force === false); },
    accessSync(p) { const c = cheminDe(p); if (!FS.has(c)) throw erreurFs('ENOENT', 'access', c); },
    realpathSync(p) { const c = cheminDe(p); if (!FS.has(c)) throw erreurFs('ENOENT', 'lstat', c); return c; },
    mkdtempSync(prefixe) { for (;;) { const c = prefixe + Math.random().toString(36).slice(2, 8).padEnd(6, '0'); if (!FS.has(P.resolve(cwd, c))) { creerDossier(c, { recursive: true }); return c; } } },
    chmodSync(p) { const c = cheminDe(p); if (!FS.has(c)) throw erreurFs('ENOENT', 'chmod', c); },
    utimesSync(p, a, m) { const c = cheminDe(p); const e = FS.get(c); if (!e) throw erreurFs('ENOENT', 'utime', c); FS.set(c, { ...e, m: m instanceof Date ? m.getTime() : Number(m) * 1000 }); },
    truncateSync(p, n = 0) { const c = cheminDe(p); const e = FS.get(c); if (!e) throw erreurFs('ENOENT', 'open', c); const r = new Uint8Array(n); r.set(e.c.subarray(0, n)); FS.set(c, { t: 'f', c: r, m: Date.now() }); },
    writeSync(fd, donnees) {
      const t = typeof donnees === 'string' ? donnees : dec.decode(octetsDe(donnees));
      if (fd === 1) ecrireSortie(t); else if (fd === 2) ecrireErreur(t); else throw erreurFs('EBADF', 'write');
      return enc.encode(t).length;
    },
    symlinkSync() { throw erreurFs('ENOSYS', 'symlink'); },
    readlinkSync(p) { const c = cheminDe(p); throw erreurFs(FS.has(c) ? 'EINVAL' : 'ENOENT', 'readlink', c); },
    linkSync() { throw erreurFs('ENOSYS', 'link'); },
    openSync() { throw erreurFs('ENOSYS', 'open'); },
    closeSync() {},
  };
  fsSync.lstatSync = fsSync.statSync;

  /** Une opération asynchrone (rappel ou promesse) : elle maintient le processus en vie jusqu'à son tour. */
  function tacheAsync(travail) {
    return new Promise((ok, ko) => {
      actifs++;
      vraiSetTimeout(() => {
        actifs--;
        if (fini) return;
        try { ok(travail()); } catch (e) { ko(e); }
        planifierRepos();
      }, 0);
    });
  }
  const fsRappel = {}; const fsPromesses = {};
  for (const nom of Object.keys(fsSync)) {
    if (nom === 'existsSync' || nom === 'writeSync' || nom === 'closeSync') continue;
    const court = nom.slice(0, -4);
    fsPromesses[court] = (...args) => tacheAsync(() => fsSync[nom](...args));
    fsRappel[court] = (...args) => {
      const cb = args.pop();
      if (typeof cb !== 'function') throw erreurType(`The "cb" argument must be of type function. Received ${decrire(cb)}`);
      fsPromesses[court](...args).then((v) => appelerProtege(() => cb(null, v)), (e) => appelerProtege(() => cb(e)));
    };
  }
  fsPromesses.access = (p) => tacheAsync(() => fsSync.accessSync(p));
  fsRappel.exists = (p, cb) => { tacheAsync(() => fsSync.existsSync(p)).then((v) => appelerProtege(() => cb(v))); };
  const fsConstants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1, COPYFILE_EXCL: 1, COPYFILE_FICLONE: 2, O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2 };

  // ----- flux de fichiers (version minimale : tout le contenu d'un coup)
  function creerFluxEcriture(p, opts) {
    const c = cheminDe(p);
    const o = typeof opts === 'string' ? { encoding: opts } : opts ?? {};
    const s = new R.EventEmitter();
    let ouvert = false; let clos = false;
    const ouvrir = () => { if (!ouvert) { ouvert = true; ecritureFichier(c, '', null, o.flags?.startsWith('a')); } };
    s.path = c; s.writable = true; s.bytesWritten = 0;
    actifs++;
    vraiSetTimeout(() => { actifs--; if (!fini) { try { ouvrir(); s.emit('open', 3); s.emit('ready'); } catch (e) { s.emit('error', e); } planifierRepos(); } }, 0);
    s.write = (d, e2, cb) => {
      if (typeof e2 === 'function') { cb = e2; e2 = undefined; }
      try { ouvrir(); const b = octetsDe(d, e2 ?? o.encoding); ecritureFichier(c, b, null, true); s.bytesWritten += b.length; } catch (e) { s.emit('error', e); return false; }
      if (cb) vraiSetTimeout(cb, 0);
      return true;
    };
    s.end = (d, e2, cb) => {
      if (typeof d === 'function') { cb = d; d = undefined; } else if (typeof e2 === 'function') { cb = e2; e2 = undefined; }
      if (d !== undefined && d !== null) s.write(d, e2);
      if (clos) return s;
      clos = true; s.writable = false; actifs++;
      vraiSetTimeout(() => { actifs--; if (fini) return; try { ouvrir(); } catch (e) { s.emit('error', e); } s.emit('finish'); s.emit('close'); if (cb) appelerProtege(cb); planifierRepos(); }, 0);
      return s;
    };
    s.destroy = () => s.end();
    s.cork = () => {}; s.uncork = () => {};
    return s;
  }
  function creerFluxLecture(p, opts) {
    const c = cheminDe(p);
    const o = typeof opts === 'string' ? { encoding: opts } : opts ?? {};
    const s = new R.EventEmitter();
    s.path = c; s.readable = true; s.setEncoding = (e2) => { o.encoding = e2; return s; };
    let demarre = false;
    const lancer = () => {
      if (demarre) return; demarre = true; actifs++;
      vraiSetTimeout(() => {
        actifs--;
        if (fini) return;
        try {
          const brut = lectureFichier(c, null);
          s.emit('open', 3); s.emit('ready');
          const taille = o.highWaterMark ?? 65536;
          for (let i = 0; i < Math.max(1, brut.length); i += taille) {
            if (brut.length === 0) break;
            const morceau = brut.subarray(i, i + taille);
            s.emit('data', o.encoding ? morceau.toString(o.encoding) : morceau);
          }
          s.emit('end'); s.emit('close');
        } catch (e) { s.emit('error', e); }
        planifierRepos();
      }, 0);
    };
    const surAjout = s.on.bind(s);
    s.on = (n, f) => { surAjout(n, f); if (n === 'data' || n === 'readable' || n === 'end') lancer(); return s; };
    s.addListener = s.on;
    s.resume = () => { lancer(); return s; }; s.pause = () => s;
    s.pipe = (dest) => { s.on('data', (d) => dest.write(d)); s.on('end', () => { if (dest !== P && dest.end && dest !== procStdout && dest !== procStderr) dest.end(); }); return dest; };
    s.destroy = () => { s.removeAllListeners(); };
    s[Symbol.asyncIterator] = async function* () {
      const morceaux = []; let fin = false; let attente = null; let erreur = null;
      s.on('data', (d) => { morceaux.push(d); attente?.(); }); s.on('end', () => { fin = true; attente?.(); }); s.on('error', (e) => { erreur = e; attente?.(); });
      for (;;) {
        if (erreur) throw erreur;
        if (morceaux.length) { yield morceaux.shift(); continue; }
        if (fin) return;
        await new Promise((ok) => { attente = ok; }); attente = null;
      }
    };
    return s;
  }

  const fs = {
    ...fsSync, ...fsRappel, promises: fsPromesses, constants: fsConstants, Stats, Dirent, createWriteStream: creerFluxEcriture, createReadStream: creerFluxLecture,
    F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1,
  };

  // ================================================================================================================ minuteries
  const symPromisify = Symbol.for('nodejs.util.promisify.custom');
  class Timeout {
    constructor(f, ms, args, repete) { this._f = f; this._ms = ms; this._args = args; this._repete = repete; this._ref = true; this._actif = false; this._id = null; this._debut = 0; }
    ref() { if (!this._ref) { this._ref = true; if (this._actif) actifs++; } return this; }
    unref() { if (this._ref) { this._ref = false; if (this._actif) { actifs--; planifierRepos(); } } return this; }
    hasRef() { return this._ref; }
    refresh() { if (this._actif) { vraiClearTimeout(this._id); this._armer(); } return this; }
    close() { annulerTimeout(this); return this; }
    [Symbol.toPrimitive]() { return Number(this._numero ??= ++compteurTimeout); }
    _armer() { this._id = vraiSetTimeout(() => this._tic(), this._ms); }
    _tic() {
      if (fini || !this._actif) return;
      if (!this._repete) { this._actif = false; minuteries.delete(this); if (this._ref) actifs--; } else this._armer();
      appelerProtege(() => this._f(...this._args));
      planifierRepos();
    }
  }
  let compteurTimeout = 0;
  function annulerTimeout(t) {
    if (!(t instanceof Timeout)) { if (typeof t === 'number' || typeof t === 'string') { for (const x of minuteries) if (Number(x) === Number(t)) annulerTimeout(x); } return; }
    if (t._actif) { t._actif = false; vraiClearTimeout(t._id); minuteries.delete(t); if (t._ref) actifs--; planifierRepos(); }
  }
  function minuterie(f, ms, args, repete) {
    if (typeof f !== 'function') throw erreurType(`The "callback" argument must be of type function. Received ${decrire(f)}`);
    ms = Number(ms); if (!(ms >= 1 && ms <= 2147483647)) ms = 1;
    const t = new Timeout(f, ms, args, repete);
    t._actif = true; actifs++; minuteries.add(t); t._armer();
    return t;
  }
  const nSetTimeout = (f, ms, ...args) => minuterie(f, ms, args, false);
  const nSetInterval = (f, ms, ...args) => minuterie(f, ms, args, true);
  // setImmediate passe avant les minuteries : un MessageChannel réveille la boucle plus vite qu'un setTimeout (limité à 1 ms ou plus)
  const canalImmediat = new MessageChannel();
  const fileImmediats = [];
  canalImmediat.port1.onmessage = () => { const lot = fileImmediats.splice(0); for (const t of lot) t._tic(); };
  const nSetImmediate = (f, ...args) => {
    if (typeof f !== 'function') throw erreurType(`The "callback" argument must be of type function. Received ${decrire(f)}`);
    const t = new Timeout(f, 0, args, false); t._actif = true; actifs++; minuteries.add(t);
    fileImmediats.push(t); canalImmediat.port2.postMessage(0);
    return t;
  };
  nSetTimeout[symPromisify] = (ms, valeur) => new Promise((ok) => { nSetTimeout(ok, ms, valeur); });
  nSetImmediate[symPromisify] = (valeur) => new Promise((ok) => { nSetImmediate(ok, valeur); });
  const timersPromises = {
    setTimeout: (ms, valeur) => nSetTimeout[symPromisify](ms, valeur),
    setImmediate: (valeur) => nSetImmediate[symPromisify](valeur),
    setInterval: async function* (ms, valeur) { for (;;) { await nSetTimeout[symPromisify](ms); yield valeur; } },
  };
  const timers = { setTimeout: nSetTimeout, setInterval: nSetInterval, setImmediate: nSetImmediate, clearTimeout: annulerTimeout, clearInterval: annulerTimeout, clearImmediate: annulerTimeout, promises: timersPromises };

  // nextTick : exécuté tout de suite après la tâche en cours, avant les promesses (comme Node)
  const ticks = [];
  function viderTicks() { while (ticks.length > 0) { const [f, a] = ticks.shift(); appelerProtege(() => f(...a)); } }
  function nextTick(f, ...args) {
    if (typeof f !== 'function') throw erreurType(`The "callback" argument must be of type function. Received ${decrire(f)}`);
    ticks.push([f, args]); queueMicrotask(viderTicks);
  }

  // ================================================================================================================ process & console
  const process = new R.EventEmitter();
  const procStdout = new R.EventEmitter(); const procStderr = new R.EventEmitter();
  for (const [flux, ecrire, fd] of [[procStdout, ecrireSortie, 1], [procStderr, ecrireErreur, 2]]) {
    flux.fd = fd; flux.writable = true; flux.isTTY = ent.tty === true ? true : undefined; if (ent.tty === true) { flux.columns = 80; flux.rows = 24; } flux._isStdio = true;
    flux.write = (d, e2, cb) => { if (typeof e2 === 'function') { cb = e2; } ecrire(typeof d === 'string' ? d : dec.decode(octetsDe(d))); if (cb) vraiSetTimeout(cb, 0); return true; };
    flux.end = (d) => { if (d !== undefined && typeof d !== 'function') flux.write(d); };
    flux.getWindowSize = () => [80, 24]; flux.hasColors = () => false; flux.getColorDepth = () => 1; flux.cork = () => {}; flux.uncork = () => {}; flux.destroy = () => {};
  }
  // stdin : le texte reçu par le tube (ou rien) est livré une fois, quand un lecteur se présente
  const procStdin = new R.EventEmitter();
  let stdinLivre = false; let stdinEncodage = null; let stdinPos = 0; let stdinPause = true;
  procStdin.fd = 0; procStdin.readable = true; procStdin.isTTY = false;
  procStdin.setEncoding = (e2) => { stdinEncodage = e2; return procStdin; };
  procStdin.setRawMode = () => procStdin;
  procStdin.ref = () => procStdin; procStdin.unref = () => procStdin;
  function livrerStdin() {
    if (stdinLivre) return; stdinLivre = true; actifs++;
    vraiSetTimeout(() => {
      actifs--;
      if (fini) return;
      const b = stdinOctets();
      if (b.length > 0) { stdinPos = b.length; procStdin.emit('data', stdinEncodage ? b.toString(stdinEncodage) : b); }
      procStdin.emit('end'); procStdin.emit('close');
      planifierRepos();
    }, 0);
  }
  const surAjoutStdin = procStdin.on.bind(procStdin);
  procStdin.on = (n, f) => { surAjoutStdin(n, f); if (n === 'data' || n === 'end' || n === 'readable' || n === 'close') livrerStdin(); return procStdin; };
  procStdin.addListener = procStdin.on;
  procStdin.once = (n, f) => { R.EventEmitter.prototype.once.call(procStdin, n, f); if (n === 'data' || n === 'end' || n === 'readable' || n === 'close') livrerStdin(); return procStdin; };
  procStdin.resume = () => { stdinPause = false; livrerStdin(); return procStdin; };
  procStdin.pause = () => { stdinPause = true; return procStdin; };
  procStdin.read = () => { if (stdinPos > 0) return null; stdinPos = 1; const b = stdinOctets(); return b.length === 0 ? null : stdinEncodage ? b.toString(stdinEncodage) : b; };
  procStdin.pipe = (dest) => { procStdin.on('data', (d) => dest.write(d)); return dest; };
  procStdin[Symbol.asyncIterator] = async function* () { const b = stdinOctets(); if (b.length > 0) yield stdinEncodage ? b.toString(stdinEncodage) : b; };
  void stdinPause;

  const t0 = Date.now();
  const hrtime = (prec) => {
    const ms = (g.performance?.now?.() ?? Date.now() - t0) + 1e5; const s = Math.floor(ms / 1000); const ns = Math.floor((ms % 1000) * 1e6);
    if (prec) { const ds = s - prec[0]; const dn = ns - prec[1]; return dn < 0 ? [ds - 1, dn + 1e9] : [ds, dn]; }
    return [s, ns];
  };
  hrtime.bigint = () => BigInt(Math.floor((g.performance?.now?.() ?? Date.now() - t0) * 1e6)) + 100000000000n;
  Object.assign(process, {
    title: 'node', version: VERSION, versions: { node: VERSION.slice(1), v8: '12.4.254.21-node.21', uv: '1.48.0', modules: '127' }, arch: 'x64', platform: 'linux',
    release: { name: 'node', lts: 'Jod' }, argv: ['/usr/local/bin/node', ...(ent.fichier ? [ent.fichier] : []), ...ent.argv], argv0: 'node', execPath: '/usr/local/bin/node', execArgv: [],
    env: ENV, pid: 4242, ppid: 1, exitCode: undefined, stdout: procStdout, stderr: procStderr, stdin: procStdin,
    features: { inspector: false }, config: { variables: {} }, hrtime, nextTick,
    cwd: () => cwd,
    chdir(d) { const c = cheminDe(d, 'directory'); if (typeDe(c) !== 'd') throw erreurFs(FS.has(c) ? 'ENOTDIR' : 'ENOENT', 'chdir', c); cwd = c; },
    exit(code) { if (code !== undefined) process.exitCode = code; throw new SortieProcessus(Number(process.exitCode ?? 0) || 0); },
    uptime: () => (Date.now() - t0) / 1000,
    memoryUsage: Object.assign(() => ({ rss: 50331648, heapTotal: 6291456, heapUsed: 4194304, external: 1048576, arrayBuffers: 10240 }), { rss: () => 50331648 }),
    cpuUsage: () => ({ user: 40000, system: 10000 }), resourceUsage: () => ({}), umask: () => 0o22, getuid: () => 1000, geteuid: () => 1000, getgid: () => 1000, getegid: () => 1000,
    kill() { throw erreurFs('ENOSYS', 'kill'); }, abort() { throw new SortieProcessus(134); },
    emitWarning(w, type) {
      const nom = typeof type === 'string' ? type : type?.type ?? (w instanceof Error ? w.name : 'Warning');
      ecrireErreur(`(node:4242) ${nom === 'Warning' ? '' : `[${w?.code ?? ''}] `.replace('[] ', '')}${nom}: ${w instanceof Error ? w.message : w}\n(Use \`node --trace-warnings ...\` to show where the warning was created)\n`);
    },
    binding() { throw new Error('No such module'); },
  });
  Object.defineProperty(process, 'exitCode', { get() { return codeSortie === undefined ? undefined : codeSortie; }, set(v) { codeSortie = v; }, enumerable: true, configurable: true });
  codeSortie = undefined;

  // console
  let indentation = '';
  const compteurs = new Map(); const chronos = new Map();
  const ligneDe = (texte) => (indentation === '' ? texte : texte.split('\n').map((l) => indentation + l).join('\n'));
  function tableau(donnees, colonnes) {
    if (donnees === null || typeof donnees !== 'object') return R.format(donnees);
    const fmt = (v) => R.inspect(v, { depth: 0, breakLength: Infinity, compact: 3 });
    const lignes = []; const cles = new Set(); let aValeurs = false;
    const entrees = donnees instanceof Map ? [...donnees.entries()].map(([k, v], i) => [i, v, k]) : donnees instanceof Set ? [...donnees].map((v, i) => [i, v]) : Object.entries(donnees);
    const indexNom = donnees instanceof Map ? '(iteration index)' : donnees instanceof Set ? '(iteration index)' : '(index)';
    for (const [k, v, cleMap] of entrees) {
      const ligne = { __idx: String(k) };
      if (cleMap !== undefined) ligne.Key = fmt(cleMap);
      if (v !== null && typeof v === 'object' && !(donnees instanceof Map)) { for (const [kk, vv] of Object.entries(v)) { if (!colonnes || colonnes.includes(kk)) { cles.add(kk); ligne[kk] = fmt(vv); } } } else { aValeurs = true; ligne.__val = fmt(v); }
      lignes.push(ligne);
    }
    const cols = [indexNom, ...(donnees instanceof Map ? ['Key'] : []), ...(colonnes ?? [...cles]), ...(aValeurs ? ['Values'] : [])];
    const cell = (l, col) => (col === indexNom ? l.__idx : col === 'Values' ? (l.__val ?? '') : (l[col] ?? ''));
    const larg = cols.map((c) => Math.max([...c].length, ...lignes.map((l) => [...cell(l, c)].length)) + 2);
    const centre = (t, w) => ` ${t}${' '.repeat(Math.max(0, w - 1 - [...t].length))}`;
    const sep = (a, b, c) => a + larg.map((w) => '─'.repeat(w)).join(b) + c;
    return [sep('┌', '┬', '┐'), `│${cols.map((c, i) => centre(c, larg[i])).join('│')}│`, sep('├', '┼', '┤'), ...lignes.map((l) => `│${cols.map((c, i) => centre(cell(l, c), larg[i])).join('│')}│`), sep('└', '┴', '┘')].join('\n');
  }
  const console_ = {
    log: (...a) => ecrireSortie(`${ligneDe(R.format(...a))}\n`),
    error: (...a) => ecrireErreur(`${ligneDe(R.format(...a))}\n`),
    dir: (o, opts) => ecrireSortie(`${ligneDe(R.inspect(o, { customInspect: false, ...opts }))}\n`),
    dirxml: (...a) => console_.log(...a),
    table: (d, cols) => ecrireSortie(`${ligneDe(tableau(d, cols))}\n`),
    assert(c, ...a) { if (!c) { if (typeof a[0] === 'string') a[0] = `Assertion failed: ${a[0]}`; else a.unshift('Assertion failed'); console_.warn(...a); } },
    count(l = 'default') { const n = (compteurs.get(l) ?? 0) + 1; compteurs.set(l, n); console_.log(`${l}: ${n}`); },
    countReset(l = 'default') { compteurs.delete(l); },
    group(...a) { if (a.length) console_.log(...a); indentation += '  '; },
    groupEnd() { indentation = indentation.slice(0, -2); },
    time(l = 'default') { chronos.set(l, Date.now()); },
    timeEnd(l = 'default') { const d = chronos.get(l); if (d === undefined) return; chronos.delete(l); console_.log(`${l}: ${Date.now() - d}ms`); },
    timeLog(l = 'default', ...a) { const d = chronos.get(l); if (d === undefined) return; console_.log(`${l}: ${Date.now() - d}ms`, ...a); },
    trace(...a) { console_.error(`Trace${a.length ? `: ${R.format(...a)}` : ''}\n${(new Error().stack ?? '').split('\n').slice(1).join('\n')}`); },
    clear() {},
  };
  console_.info = console_.log; console_.debug = console_.log; console_.warn = console_.error; console_.groupCollapsed = console_.group;
  for (const k of Object.keys(console_)) { const f = console_[k]; Object.defineProperty(f, 'name', { value: k }); }

  // =================================================================================================================== modules
  const os = {
    EOL: '\n', platform: () => 'linux', type: () => 'Linux', arch: () => 'x64', release: () => '6.0.0-devstation', version: () => '#1 DevStation', endianness: () => 'LE', machine: () => 'x86_64',
    homedir: () => ENV.HOME ?? '/', tmpdir: () => '/tmp', hostname: () => ent.nomMachine ?? 'devstation', uptime: () => 12345.67, loadavg: () => [0, 0, 0],
    totalmem: () => 8589934592, freemem: () => 4294967296, cpus: () => [], availableParallelism: () => 1, networkInterfaces: () => ({}),
    userInfo: () => ({ uid: 1000, gid: 1000, username: ent.utilisateur ?? 'dev', homedir: ENV.HOME ?? '/', shell: '/bin/devsh' }), devNull: '/dev/null',
    constants: { signals: { SIGINT: 2, SIGTERM: 15, SIGKILL: 9 }, errno: {} },
  };
  const octetsAleatoires = (n) => { const b = R.Buffer.alloc(n); for (let i = 0; i < n; i += 65536) g.crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536))); return b; };
  const hachage = (algo) => {
    const rot = (x, n) => (x << n) | (x >>> (32 - n));
    const preparer = (m, grand) => {
      const l = m.length; const nb = ((l + 9 + 63) >> 6) << 6; const t = new Uint8Array(nb); t.set(m); t[l] = 0x80;
      const v = new DataView(t.buffer); const bits = l * 8;
      if (grand) { v.setUint32(nb - 8, Math.floor(bits / 4294967296)); v.setUint32(nb - 4, bits >>> 0); } else { v.setUint32(nb - 8, bits >>> 0, true); v.setUint32(nb - 4, Math.floor(bits / 4294967296), true); }
      return v;
    };
    if (algo === 'sha256') {
      const K = new Uint32Array(64); const primes = []; for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
      primes.forEach((p, i) => { K[i] = Math.floor((p ** (1 / 3) % 1) * 4294967296); });
      return (m) => {
        const v = preparer(m, true); const H = new Uint32Array(primes.slice(0, 8).map((p) => Math.floor((p ** 0.5 % 1) * 4294967296)));
        const w = new Uint32Array(64);
        for (let o = 0; o < v.byteLength; o += 64) {
          for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
          for (let i = 16; i < 64; i++) { const s0 = rot(w[i - 15], 25) ^ rot(w[i - 15], 14) ^ (w[i - 15] >>> 3); const s1 = rot(w[i - 2], 15) ^ rot(w[i - 2], 13) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
          let [a, b, c, d, e, f, gg, h] = H;
          for (let i = 0; i < 64; i++) {
            const S1 = rot(e, 26) ^ rot(e, 21) ^ rot(e, 7); const ch = (e & f) ^ (~e & gg); const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
            const S0 = rot(a, 30) ^ rot(a, 19) ^ rot(a, 10); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) | 0;
            h = gg; gg = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
          }
          H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += gg; H[7] += h;
        }
        const out = new Uint8Array(32); const ov = new DataView(out.buffer); H.forEach((x, i) => ov.setUint32(i * 4, x)); return out;
      };
    }
    if (algo === 'sha1') {
      return (m) => {
        const v = preparer(m, true); let h0 = 0x67452301; let h1 = 0xefcdab89 | 0; let h2 = 0x98badcfe | 0; let h3 = 0x10325476; let h4 = 0xc3d2e1f0 | 0; const w = new Uint32Array(80);
        for (let o = 0; o < v.byteLength; o += 64) {
          for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
          for (let i = 16; i < 80; i++) w[i] = rot(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
          let a = h0; let b = h1; let c = h2; let d = h3; let e = h4;
          for (let i = 0; i < 80; i++) {
            const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc | 0] : [b ^ c ^ d, 0xca62c1d6 | 0];
            const t = (rot(a, 5) + f + e + k + w[i]) | 0; e = d; d = c; c = rot(b, 30); b = a; a = t;
          }
          h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
        }
        const out = new Uint8Array(20); const ov = new DataView(out.buffer); [h0, h1, h2, h3, h4].forEach((x, i) => ov.setUint32(i * 4, x)); return out;
      };
    }
    if (algo === 'md5') {
      const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]; const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
      return (m) => {
        const v = preparer(m, false); let a0 = 0x67452301; let b0 = 0xefcdab89 | 0; let c0 = 0x98badcfe | 0; let d0 = 0x10325476;
        for (let o = 0; o < v.byteLength; o += 64) {
          let a = a0; let b = b0; let c = c0; let d = d0;
          for (let i = 0; i < 64; i++) {
            let f; let gi;
            if (i < 16) { f = (b & c) | (~b & d); gi = i; } else if (i < 32) { f = (d & b) | (~d & c); gi = (5 * i + 1) % 16; } else if (i < 48) { f = b ^ c ^ d; gi = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); gi = (7 * i) % 16; }
            f = (f + a + K[i] + v.getUint32(o + gi * 4, true)) | 0; a = d; d = c; c = b; b = (b + rot(f, S[(i >> 4) * 4 + (i % 4)])) | 0;
          }
          a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
        }
        const out = new Uint8Array(16); const ov = new DataView(out.buffer); [a0, b0, c0, d0].forEach((x, i) => ov.setUint32(i * 4, x, true)); return out;
      };
    }
    return null;
  };
  const crypto = {
    randomBytes: (n) => octetsAleatoires(n),
    randomUUID: () => { const b = octetsAleatoires(16); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = b.toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; },
    randomInt(a, b) { if (b === undefined) { b = a; a = 0; } return a + Math.floor((octetsAleatoires(4).readUInt32BE(0) / 4294967296) * (b - a)); },
    getRandomValues: (t) => g.crypto.getRandomValues(t),
    createHash(algo) {
      const f = hachage(String(algo).toLowerCase());
      if (!f) throw erreurNode('Digest method not supported', 'ERR_OSSL_EVP_UNSUPPORTED');
      const morceaux = [];
      const h = { update(d, e2) { morceaux.push(octetsDe(d, e2)); return h; }, digest(e2) { const tout = R.Buffer.concat(morceaux); const r = R.Buffer.from(f(tout)); return e2 ? r.toString(e2) : r; } };
      return h;
    },
    getHashes: () => ['md5', 'sha1', 'sha256'],
  };
  const url = {
    URL: g.URL, URLSearchParams: g.URLSearchParams,
    fileURLToPath(u) { const x = typeof u === 'string' ? new g.URL(u) : u; if (x.protocol !== 'file:') throw erreurType('The URL must be of scheme file', 'ERR_INVALID_URL_SCHEME'); return decodeURIComponent(x.pathname); },
    pathToFileURL(p) { return new g.URL(`file://${P.resolve(cwd, p).split('/').map(encodeURIComponent).join('/')}`); },
  };
  // readline : lit les lignes d'un flux (stdin ou fichier) ; `question` affiche l'invite et lit la ligne suivante
  function creerInterface(opts) {
    const o = opts ?? {};
    const rl = new R.EventEmitter();
    const sortie = o.output ?? null; const lignes = []; let reste = ''; let fin = false; let clos = false; let questions = [];
    const livrer = () => {
      while (lignes.length > 0) {
        const l = lignes.shift();
        if (questions.length > 0) { const q = questions.shift(); appelerProtege(() => q(l)); } else rl.emit('line', l);
      }
      if (fin && !clos) fermer();
    };
    const fermer = () => { if (clos) return; clos = true; rl.emit('close'); };
    const entree = o.input ?? procStdin;
    entree.on('data', (d) => { reste += typeof d === 'string' ? d : dec.decode(d); const morceaux = reste.split(/\r?\n/); reste = morceaux.pop(); lignes.push(...morceaux); livrer(); });
    entree.on('end', () => { if (reste !== '') { lignes.push(reste); reste = ''; } fin = true; livrer(); });
    rl.question = (q, a, b) => { const cb = typeof a === 'function' ? a : b; sortie?.write?.(q); if (clos) throw erreurNode('readline was closed', 'ERR_USE_AFTER_CLOSE'); questions.push(cb); };
    rl.close = fermer; rl.setPrompt = () => {}; rl.prompt = () => { sortie?.write?.('> '); }; rl.write = () => {}; rl.pause = () => rl; rl.resume = () => rl; rl.getPrompt = () => '> ';
    rl[Symbol.asyncIterator] = async function* () {
      const file = []; let attente = null; let ferme = false;
      rl.on('line', (l) => { file.push(l); attente?.(); }); rl.on('close', () => { ferme = true; attente?.(); });
      for (;;) { if (file.length) { yield file.shift(); continue; } if (ferme) return; await new Promise((ok) => { attente = ok; }); attente = null; }
    };
    return rl;
  }
  const readline = { createInterface: creerInterface, promises: null, clearLine: () => true, cursorTo: () => true, moveCursor: () => true, clearScreenDown: () => true, emitKeypressEvents() {} };
  readline.promises = { createInterface: (o) => { const rl = creerInterface(o); const q = rl.question; rl.question = (txt) => new Promise((ok) => q(txt, ok)); return rl; } };
  const childProcess = new Proxy({}, { get() { throw erreurNode('child_process n\'est pas disponible dans le terminal de DevStation (aucun programme ne peut être lancé depuis un script).', 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM'); } });

  const integres = {
    fs, 'fs/promises': fsPromesses, path: P, 'path/posix': P, os, util: R.util, events: R.EventEmitter, assert: R.assert, 'assert/strict': R.assert.strict, buffer: { Buffer: R.Buffer, constants: { MAX_LENGTH: 4294967296 } },
    url, timers, 'timers/promises': timersPromises, readline, 'readline/promises': readline.promises, crypto, process, console: console_, string_decoder: { StringDecoder: class { constructor(e2 = 'utf8') { this.e = e2; } write(b) { return R.Buffer.from(b).toString(this.e); } end(b) { return b ? this.write(b) : ''; } } },
    perf_hooks: { performance: g.performance }, child_process: childProcess, module: { builtinModules: [], createRequire: (f) => fabriquerRequire(typeof f === 'string' ? f.replace(/^file:\/\//, '') : url.fileURLToPath(f)) },
    tty: { isatty: () => false }, v8: {}, worker_threads: { isMainThread: true, parentPort: null, workerData: null, threadId: 0 },
  };
  const NOMS_INTEGRES = new Set(Object.keys(integres));

  // ------------------------------------------------------------------------------------------ modules ES (traduction vers CommonJS)
  const reImport = /(?<=^|[;}])[ \t]*import\s+(?!\()([\s\S]*?)\s+from\s*(['"])([^'"\n]+)\2[ \t]*;?/gm;
  const reImportSimple = /(?<=^|[;}])[ \t]*import\s*(['"])([^'"\n]+)\1[ \t]*;?/gm;
  const EN_ESM = /^\s*(?:import\s*(?:[\w${*]|['"])|export\s+(?:default\b|const\b|let\b|var\b|function\b|class\b|async\b|\{|\*))/m;
  function transformerEsm(code) {
    const getters = [];
    const nouvelles = (m) => '\n'.repeat((m.match(/\n/g) ?? []).length);
    let t = code.replace(reImportSimple, (m, q, mod) => `require(${JSON.stringify(mod)});${nouvelles(m)}`);
    t = t.replace(reImport, (m, clause, q, mod) => {
      const req = `__h.ns(require(${JSON.stringify(mod)}))`;
      const parties = []; let c = clause.trim();
      const ns = /^(?:([\w$]+)\s*,\s*)?\*\s+as\s+([\w$]+)$/.exec(c);
      const accolades = /^(?:([\w$]+)\s*,\s*)?\{([\s\S]*)\}$/.exec(c);
      if (ns) { if (ns[1]) parties.push(`const ${ns[1]} = __h.def(require(${JSON.stringify(mod)}));`); parties.push(`const ${ns[2]} = ${req};`); } else if (accolades) {
        if (accolades[1]) parties.push(`const ${accolades[1]} = __h.def(require(${JSON.stringify(mod)}));`);
        const noms = accolades[2].split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [a, b] = s.split(/\s+as\s+/); return b ? `${a.replace(/^type\s+/, '')}: ${b}` : a; });
        if (noms.length) parties.push(`const { ${noms.join(', ')} } = ${req};`);
      } else { c = c.replace(/\s+/g, ' '); parties.push(`const ${c} = __h.def(require(${JSON.stringify(mod)}));`); }
      return parties.join(' ') + nouvelles(m);
    });
    t = t.replace(/(?<=^|[;}])([ \t]*)export\s+default\s+(async\s+function\s*\*?|function\s*\*?|class)\s+([\w$]+)/gm, (m, sp, mot, nom) => { getters.push(['default', nom]); return `${sp}${mot} ${nom}`; });
    t = t.replace(/(?<=^|[;}])([ \t]*)export\s+default\s+/gm, '$1exports.default = ');
    t = t.replace(/(?<=^|[;}])([ \t]*)export\s+(async\s+function\s*\*?|function\s*\*?|class)\s+([\w$]+)/gm, (m, sp, mot, nom) => { getters.push([nom, nom]); return `${sp}${mot} ${nom}`; });
    t = t.replace(/(?<=^|[;}])([ \t]*)export\s+(const|let|var)\s+(\{[^}]*\}|\[[^\]]*\]|[\w$]+)/gm, (m, sp, mot, noms) => {
      const liste = /^[{[]/.test(noms) ? noms.slice(1, -1).split(',').map((s) => s.split(':').pop().split('=')[0].trim()).filter(Boolean) : [noms];
      for (const n of liste) getters.push([n, n]);
      return `${sp}${mot} ${noms}`;
    });
    t = t.replace(/(?<=^|[;}])[ \t]*export\s*\{([\s\S]*?)\}\s*(?:from\s*(['"])([^'"\n]+)\2)?[ \t]*;?/gm, (m, noms, q, mod) => {
      const liste = noms.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+as\s+/));
      if (mod) return `{ const __m = __h.ns(require(${JSON.stringify(mod)})); ${liste.map(([a, b]) => `Object.defineProperty(exports, ${JSON.stringify(b ?? a)}, { enumerable: true, get: () => __m[${JSON.stringify(a)}] });`).join(' ')} }${nouvelles(m)}`;
      for (const [a, b] of liste) getters.push([b ?? a, a]);
      return nouvelles(m);
    });
    t = t.replace(/(?<=^|[;}])[ \t]*export\s*\*\s*from\s*(['"])([^'"\n]+)\1[ \t]*;?/gm, (m, q, mod) => `Object.assign(exports, __h.ns(require(${JSON.stringify(mod)})));${nouvelles(m)}`);
    const prefixe = `Object.defineProperty(exports, '__esModule', { value: true }); ${getters.map(([ext, loc]) => `Object.defineProperty(exports, ${JSON.stringify(ext)}, { enumerable: true, get: () => ${loc} });`).join(' ')} `;
    return { code: t, prefixe };
  }

  // ------------------------------------------------------------------------------------------ chargement des modules (require)
  const cache = {};
  const NOMS_ENTREE = ['', '.js', '.json', '.cjs', '.mjs', '/index.js', '/index.json', '/index.cjs', '/index.mjs'];
  function chercherFichier(c) {
    if (typeDe(c) === 'f') return c;
    if (typeDe(c) === 'd') {
      const pj = `${c}/package.json`;
      if (typeDe(pj) === 'f') { try { const j = JSON.parse(dec.decode(FS.get(pj).c)); const m = j.main ?? (typeof j.exports === 'string' ? j.exports : j.exports?.['.']?.require ?? j.exports?.['.']?.default ?? j.exports?.['.']); if (typeof m === 'string') { const r = chercherFichier(P.resolve(c, m)); if (r) return r; } } catch { /* package.json abîmé */ } }
    }
    for (const e2 of NOMS_ENTREE.slice(1)) if (typeDe(c + e2) === 'f') return c + e2;
    return null;
  }
  function resoudreModule(spec, depuis) {
    if (typeof spec !== 'string') throw erreurType(`The "id" argument must be of type string. Received ${decrire(spec)}`);
    const nu = spec.startsWith('node:') ? spec.slice(5) : spec;
    if (NOMS_INTEGRES.has(nu)) return { integre: nu };
    let trouve = null;
    if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/') || spec === '.' || spec === '..') trouve = chercherFichier(P.resolve(P.dirname(depuis), spec));
    else if (spec.startsWith('file://')) trouve = chercherFichier(url.fileURLToPath(spec));
    else for (let d = P.dirname(depuis); ; d = P.dirname(d)) { trouve = chercherFichier(P.join(d, 'node_modules', spec)); if (trouve || d === '/') break; }
    if (!trouve) { const e = new Error(`Cannot find module '${spec}'\nRequire stack:\n- ${depuis}`); e.code = 'MODULE_NOT_FOUND'; e.requireStack = [depuis]; throw e; }
    return { fichier: trouve };
  }
  function packageTypeModule(c) {
    for (let d = P.dirname(c); ; d = P.dirname(d)) {
      const pj = `${d === '/' ? '' : d}/package.json`;
      if (typeDe(pj) === 'f') { try { return JSON.parse(dec.decode(FS.get(pj).c)).type === 'module'; } catch { return false; } }
      if (d === '/') return false;
    }
  }
  const aidesEsm = {
    ns: (m) => (m && m.__esModule ? m : (m !== null && (typeof m === 'object' || typeof m === 'function') ? Object.assign(Object.create(null), m, { default: m }) : { default: m })),
    def: (m) => (m && m.__esModule ? m.default : m),
  };
  async function importDynamique(spec, depuis) {
    const r = resoudreModule(spec, depuis);
    const m = r.integre ? integres[r.integre] : chargerFichier(r.fichier, null);
    return aidesEsm.ns(m);
  }
  function fabriquerRequire(depuis, module_) {
    const req = (spec) => {
      const r = resoudreModule(spec, depuis);
      return r.integre ? integres[r.integre] : chargerFichier(r.fichier, module_ ?? null);
    };
    req.resolve = (spec) => { const r = resoudreModule(spec, depuis); return r.integre ? spec : r.fichier; };
    req.cache = cache; Object.defineProperty(req, 'main', { get: () => principal, enumerable: true });
    return req;
  }
  let principal;
  const CADRE_DEBUT = '(async function (exports, require, module, __filename, __dirname, __h) {';
  function compiler(fichier, code, esm) {
    let prefixe = ''; let corps = code;
    if (esm) { const r = transformerEsm(code); corps = r.code; prefixe = r.prefixe; }
    corps = corps.replace(/(?<![\w$.])import\s*\(/g, '__h.imp(').replace(/(?<![\w$.])import\.meta\b/g, '__h.meta');
    if (corps.startsWith('#!')) corps = `//${corps}`;
    const entete = esm ? CADRE_DEBUT : '(function (exports, require, module, __filename, __dirname, __h) {';
    const f = (0, eval)(`${entete}${prefixe}${corps}\n})\n//# sourceURL=${fichier}`);
    decalages[fichier] = entete.length + prefixe.length;
    return { f };
  }
  function chargerFichier(fichier, parent) {
    if (cache[fichier]) return cache[fichier].exports;
    const brut = dec.decode(FS.get(fichier).c);
    const module_ = { exports: {}, id: fichier, filename: fichier, loaded: false, children: [], paths: [], parent, path: P.dirname(fichier), require: null };
    module_.require = fabriquerRequire(fichier, module_);
    cache[fichier] = module_;
    if (fichier.endsWith('.json')) {
      try { module_.exports = JSON.parse(brut.replace(/^﻿/, '')); } catch (e) { delete cache[fichier]; e.message = `${fichier}: ${e.message}`; throw e; }
      module_.loaded = true; return module_.exports;
    }
    const esm = fichier.endsWith('.mjs') || (!fichier.endsWith('.cjs') && (EN_ESM.test(brut) || (fichier.endsWith('.js') && packageTypeModule(fichier) && /\b(import|export)\b/.test(brut))));
    const { f } = compiler(fichier, brut, esm);
    const aides = { ...aidesEsm, imp: (s) => importDynamique(s, fichier), meta: { url: `file://${fichier}`, filename: fichier, dirname: P.dirname(fichier), resolve: (s) => (s.startsWith('.') ? `file://${P.resolve(P.dirname(fichier), s)}` : s) } };
    let rendu;
    try { rendu = f.call(module_.exports, module_.exports, module_.require, module_, fichier, P.dirname(fichier), aides); } catch (e) { delete cache[fichier]; throw e; }
    if (esm && rendu && typeof rendu.then === 'function') {
      rendu.catch((e) => { delete cache[fichier]; echecFatal(e); });
      attentesModules.push(rendu);
    }
    module_.loaded = true;
    return module_.exports;
  }
  const attentesModules = [];
  const decalages = {};

  // ================================================================================================================ erreurs fatales
  function afficherErreurFatale(e, rejet) {
    let corps; let entete = '';
    const estErreur = e instanceof Error || (e && typeof e === 'object' && typeof e.stack === 'string');
    if (estErreur) {
      const m = /(\/[^\s()]*):(\d+):(\d+)/.exec(String(e.stack).split('\n').find((l) => l.startsWith('    at ') && /\(?\/[^\s()]*:\d+:\d+\)?$/.test(l)) ?? '');
      if (m && FS.get(m[1])?.t === 'f') {
        const lignes = dec.decode(FS.get(m[1]).c).split('\n'); const n = Number(m[2]); let col = Number(m[3]) - 1;
        if (lignes[n - 1] !== undefined) {
          // une erreur levée par « throw new X() » : Node montre le « throw », pas le « new »
          if (!rejet) { const t = lignes[n - 1].lastIndexOf('throw', col); if (t >= 0 && lignes[n - 1].slice(t + 5, col).trim() === '') col = t; }
          entete = `${m[1]}:${n}\n${lignes[n - 1]}\n${' '.repeat(Math.max(0, col))}^\n\n`;
        }
      }
      corps = R.inspect(e);
    } else if (rejet) {
      corps = `[UnhandledPromiseRejection: This error originated either by throwing inside of an async function without a catch block, or by rejecting a promise which was not handled with .catch(). The promise rejected with the reason "${R.inspect(e)}".] {\n  code: 'ERR_UNHANDLED_REJECTION'\n}`;
    } else corps = `Uncaught ${R.inspect(e)}\n(Use \`node --trace-uncaught ...\` to show where the exception was thrown)`;
    ecrireErreur(`${entete}${corps}\n\nNode.js ${VERSION}\n`);
  }
  function echecFatal(e, rejet = false) {
    if (fini) return;
    if (e instanceof SortieProcessus) { terminer(e.code); return; }
    const ecouteurs = process.listenerCount(rejet ? 'unhandledRejection' : 'uncaughtException');
    if (ecouteurs > 0) {
      try { if (rejet) process.emit('unhandledRejection', e, Promise.resolve()); else process.emit('uncaughtException', e, 'uncaughtException'); } catch (x) { echecFatal(x); }
      planifierRepos();
      return;
    }
    afficherErreurFatale(e, rejet);
    codeSortie = rejet ? 1 : 1;
    terminer(1, true);
  }
  function appelerProtege(f) {
    try { f(); } catch (e) { echecFatal(e); }
    if (!fini) viderTicks();
  }
  hote.surRejet?.((raison) => echecFatal(raison, true));

  // ================================================================================================================ fin du processus
  function planifierRepos() {
    if (reposPlanifie || fini || actifs > 0) return;
    reposPlanifie = true;
    vraiSetTimeout(() => {
      reposPlanifie = false;
      if (fini || actifs > 0) return;
      try { process.emit('beforeExit', codeSortie ?? 0); } catch (e) { echecFatal(e); return; }
      if (fini) return;
      if (actifs > 0) return;
      terminer(codeSortie ?? 0);
    }, 0);
  }
  function terminer(code, dejaErreur = false) {
    if (fini) return;
    codeSortie = code;
    if (!dejaErreur) { try { process.emit('exit', code); } catch (e) { if (!(e instanceof SortieProcessus)) { afficherErreurFatale(e, false); codeSortie = 1; } else codeSortie = e.code; } }
    else { try { process.emit('exit', code); } catch { /* ignoré */ } }
    fini = true;
    canalImmediat.port1.close(); canalImmediat.port2.close();
    for (const t of minuteries) { vraiClearTimeout(t._id); vraiClearInterval(t._id); }
    minuteries.clear();
    const ecritures = [];
    const supprimes = [...INITIAL.keys()].filter((k) => !FS.has(k) || (INITIAL.get(k).t !== FS.get(k).t));
    supprimes.sort((a, b) => b.length - a.length).forEach((k) => ecritures.push({ op: 'supprimer', chemin: k }));
    const nouveaux = [...FS.entries()].filter(([k, v]) => k !== '/' && INITIAL.get(k) !== v && (INITIAL.get(k)?.t !== v.t || v.t === 'f' || !INITIAL.has(k)));
    nouveaux.sort((a, b) => (a[1].t === b[1].t ? (a[0] < b[0] ? -1 : 1) : a[1].t === 'd' ? -1 : 1));
    for (const [k, v] of nouveaux) ecritures.push(v.t === 'd' ? { op: 'dossier', chemin: k } : { op: 'fichier', chemin: k, contenu: v.c });
    resoudreFin({ code: Number(code) || 0, ecritures });
  }

  // ================================================================================================================ lancement
  const globales = { process, console: console_, Buffer: R.Buffer, setTimeout: nSetTimeout, setInterval: nSetInterval, setImmediate: nSetImmediate, clearTimeout: annulerTimeout, clearInterval: annulerTimeout, clearImmediate: annulerTimeout, global: g };
  for (const [k, v] of Object.entries(globales)) Object.defineProperty(g, k, { value: v, configurable: true, writable: true, enumerable: false });
  // Les frames de la pile qui viennent du moteur de simulation sont cachées : on ne garde que celles du projet.
  Error.prepareStackTrace = (err, sites) => {
    let tete; try { tete = Error.prototype.toString.call(err); } catch { tete = 'Error'; }
    const lignes = [];
    for (const s of sites) {
      const n = s.getScriptNameOrSourceURL?.() || s.getFileName?.() || '';
      if (!(n.startsWith('/') || n === '[eval]')) continue;
      let l = s.getLineNumber(); let c = s.getColumnNumber();
      if (l === 1 && decalages[n]) c -= decalages[n];
      let nom = s.getFunctionName();
      const t = s.getTypeName?.();
      if (!nom && t && !s.isToplevel?.() && !s.isEval?.()) nom = `${t}.<anonymous>`; else if (nom && t && t !== 'Object' && s.isMethodCall?.() && !nom.startsWith(`${t}.`)) nom = `${t}.${nom}`;
      const lieu = `${n}:${l}:${c}`;
      lignes.push(`\n    at ${s.isAsync?.() ? 'async ' : ''}${nom ? `${nom} (${lieu})` : lieu}`);
    }
    return tete + lignes.join('');
  };

  vraiSetTimeout(() => {
    try {
      if (ent.eval) {
        const wrapper = (0, eval)('(function (exports, require, module, __filename, __dirname, __h, __code) { return eval(__code); })');
        const module_ = { exports: {}, id: '[eval]', filename: P.join(cwd, '[eval]'), loaded: false, children: [], paths: [], parent: null, path: cwd, require: null };
        module_.require = fabriquerRequire(P.join(cwd, '[eval]'), module_);
        principal = module_;
        const aides = { ...aidesEsm, imp: (s) => importDynamique(s, P.join(cwd, '[eval]')), meta: {} };
        const r = wrapper.call(module_.exports, module_.exports, module_.require, module_, '[eval]', cwd, aides, `${ent.source}\n//# sourceURL=[eval]`);
        if (ent.eval === 'p') console_.log(r);
      } else {
        const module_ = { exports: {}, id: '.', filename: ent.fichier, loaded: false, children: [], paths: [], parent: null, path: P.dirname(ent.fichier), require: null };
        module_.require = fabriquerRequire(ent.fichier, module_);
        principal = module_;
        cache[ent.fichier] = module_;
        // le fichier principal se lit depuis le disque (il a déjà été vérifié par la commande) : on le compile ici pour garder la même mécanique
        const brut = ent.source;
        const esm2 = ent.fichier.endsWith('.mjs') || (!ent.fichier.endsWith('.cjs') && (EN_ESM.test(brut) || (ent.fichier.endsWith('.js') && packageTypeModule(ent.fichier) && /\b(import|export)\b/.test(brut))));
        const { f } = compiler(ent.fichier, brut, esm2);
        const aides = { ...aidesEsm, imp: (s) => importDynamique(s, ent.fichier), meta: { url: `file://${ent.fichier}`, filename: ent.fichier, dirname: P.dirname(ent.fichier), resolve: (s) => (s.startsWith('.') ? `file://${P.resolve(P.dirname(ent.fichier), s)}` : s) } };
        const rendu = f.call(module_.exports, module_.exports, module_.require, module_, ent.fichier, P.dirname(ent.fichier), aides);
        if (esm2 && rendu && typeof rendu.then === 'function') rendu.then(() => {}, (e) => echecFatal(e));
        module_.loaded = true;
      }
    } catch (e) { echecFatal(e); }
    if (!fini) { viderTicks(); planifierRepos(); }
  }, 0);
  return termine;
}
