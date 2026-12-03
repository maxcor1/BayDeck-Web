// Socle du « node » simulé : path, Buffer, EventEmitter, util (inspect, format…), assert. Ce code s'exécute DANS le Worker isolé : la fonction
// `installerBase(R)` est copiée telle quelle (Function.prototype.toString) dans le texte du Worker, donc elle ne doit utiliser AUCUNE valeur
// extérieure à elle-même. Elle remplit l'objet partagé R (R.path, R.Buffer, R.EventEmitter, R.inspect, R.format, R.util, R.assert).
// Aucune page web ici : testé avec `node --test`, en comparant avec le vrai Node (path, util.inspect, util.format, Buffer).

export function installerBase(R) {
  'use strict';

  // =============================================================================================================== path (posix)
  const path = (() => {
    function normalizeString(p, allowAboveRoot) {
      let res = ''; let lastSegmentLength = 0; let lastSlash = -1; let dots = 0; let code = 0;
      for (let i = 0; i <= p.length; ++i) {
        if (i < p.length) code = p.charCodeAt(i); else if (code === 47) break; else code = 47;
        if (code === 47) {
          if (lastSlash === i - 1 || dots === 1) { /* rien */ } else if (dots === 2) {
            if (res.length < 2 || lastSegmentLength !== 2 || res.charCodeAt(res.length - 1) !== 46 || res.charCodeAt(res.length - 2) !== 46) {
              if (res.length > 2) {
                const k = res.lastIndexOf('/');
                if (k === -1) { res = ''; lastSegmentLength = 0; } else { res = res.slice(0, k); lastSegmentLength = res.length - 1 - res.lastIndexOf('/'); }
                lastSlash = i; dots = 0; continue;
              } else if (res.length !== 0) { res = ''; lastSegmentLength = 0; lastSlash = i; dots = 0; continue; }
            }
            if (allowAboveRoot) { res += res.length > 0 ? '/..' : '..'; lastSegmentLength = 2; }
          } else {
            if (res.length > 0) res += `/${p.slice(lastSlash + 1, i)}`; else res = p.slice(lastSlash + 1, i);
            lastSegmentLength = i - lastSlash - 1;
          }
          lastSlash = i; dots = 0;
        } else if (code === 46 && dots !== -1) ++dots; else dots = -1;
      }
      return res;
    }
    const verifier = (nom, v) => { if (typeof v !== 'string') { const e = new TypeError(`The "${nom}" argument must be of type string. Received ${v === null ? 'null' : typeof v === 'undefined' ? 'undefined' : `type ${typeof v}`}`); e.code = 'ERR_INVALID_ARG_TYPE'; throw e; } };
    const api = {
      sep: '/', delimiter: ':',
      resolve(...args) {
        let resolved = ''; let absolu = false;
        for (let i = args.length - 1; i >= -1 && !absolu; i--) {
          const p = i >= 0 ? args[i] : (R.cwd ? R.cwd() : '/');
          verifier(`paths[${i}]`, p);
          if (p.length === 0) continue;
          resolved = `${p}/${resolved}`; absolu = p.charCodeAt(0) === 47;
        }
        resolved = normalizeString(resolved, !absolu);
        if (absolu) return `/${resolved}`;
        return resolved.length > 0 ? resolved : '.';
      },
      normalize(p) {
        verifier('path', p);
        if (p.length === 0) return '.';
        const absolu = p.charCodeAt(0) === 47; const finSlash = p.charCodeAt(p.length - 1) === 47;
        p = normalizeString(p, !absolu);
        if (p.length === 0) { if (absolu) return '/'; return finSlash ? './' : '.'; }
        if (finSlash) p += '/';
        return absolu ? `/${p}` : p;
      },
      isAbsolute(p) { verifier('path', p); return p.length > 0 && p.charCodeAt(0) === 47; },
      join(...args) {
        if (args.length === 0) return '.';
        let joined;
        for (let i = 0; i < args.length; ++i) { const a = args[i]; verifier('path', a); if (a.length > 0) joined = joined === undefined ? a : `${joined}/${a}`; }
        if (joined === undefined) return '.';
        return api.normalize(joined);
      },
      relative(from, to) {
        verifier('from', from); verifier('to', to);
        if (from === to) return '';
        from = api.resolve(from); to = api.resolve(to);
        if (from === to) return '';
        const fromStart = 1; const fromEnd = from.length; const fromLen = fromEnd - fromStart; const toStart = 1; const toLen = to.length - toStart;
        const length = fromLen < toLen ? fromLen : toLen;
        let lastCommonSep = -1; let i = 0;
        for (; i < length; i++) {
          const fc = from.charCodeAt(fromStart + i);
          if (fc !== to.charCodeAt(toStart + i)) break; else if (fc === 47) lastCommonSep = i;
        }
        if (i === length) {
          if (toLen > length) { if (to.charCodeAt(toStart + i) === 47) return to.slice(toStart + i + 1); if (i === 0) return to.slice(toStart + i); } else if (fromLen > length) {
            if (from.charCodeAt(fromStart + i) === 47) lastCommonSep = i; else if (i === 0) lastCommonSep = 0;
          }
        }
        let out = '';
        for (i = fromStart + lastCommonSep + 1; i <= fromEnd; ++i) if (i === fromEnd || from.charCodeAt(i) === 47) out += out.length === 0 ? '..' : '/..';
        return `${out}${to.slice(toStart + lastCommonSep)}`;
      },
      toNamespacedPath(p) { return p; },
      dirname(p) {
        verifier('path', p);
        if (p.length === 0) return '.';
        const hasRoot = p.charCodeAt(0) === 47; let end = -1; let matchedSlash = true;
        for (let i = p.length - 1; i >= 1; --i) {
          if (p.charCodeAt(i) === 47) { if (!matchedSlash) { end = i; break; } } else matchedSlash = false;
        }
        if (end === -1) return hasRoot ? '/' : '.';
        if (hasRoot && end === 1) return '//';
        return p.slice(0, end);
      },
      basename(p, suffix) {
        if (suffix !== undefined) verifier('suffix', suffix);
        verifier('path', p);
        let start = 0; let end = -1; let matchedSlash = true;
        if (suffix !== undefined && suffix.length > 0 && suffix.length <= p.length) {
          if (suffix === p) return '';
          let extIdx = suffix.length - 1; let firstNonSlashEnd = -1;
          for (let i = p.length - 1; i >= 0; --i) {
            const code = p.charCodeAt(i);
            if (code === 47) { if (!matchedSlash) { start = i + 1; break; } } else {
              if (firstNonSlashEnd === -1) { matchedSlash = false; firstNonSlashEnd = i + 1; }
              if (extIdx >= 0) {
                if (code === suffix.charCodeAt(extIdx)) { if (--extIdx === -1) end = i; } else { extIdx = -1; end = firstNonSlashEnd; }
              }
            }
          }
          if (start === end) end = firstNonSlashEnd; else if (end === -1) end = p.length;
          return p.slice(start, end);
        }
        for (let i = p.length - 1; i >= 0; --i) {
          if (p.charCodeAt(i) === 47) { if (!matchedSlash) { start = i + 1; break; } } else if (end === -1) { matchedSlash = false; end = i + 1; }
        }
        if (end === -1) return '';
        return p.slice(start, end);
      },
      extname(p) {
        verifier('path', p);
        let startDot = -1; let startPart = 0; let end = -1; let matchedSlash = true; let preDotState = 0;
        for (let i = p.length - 1; i >= 0; --i) {
          const code = p.charCodeAt(i);
          if (code === 47) { if (!matchedSlash) { startPart = i + 1; break; } continue; }
          if (end === -1) { matchedSlash = false; end = i + 1; }
          if (code === 46) { if (startDot === -1) startDot = i; else if (preDotState !== 1) preDotState = 1; } else if (startDot !== -1) preDotState = -1;
        }
        if (startDot === -1 || end === -1 || preDotState === 0 || (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)) return '';
        return p.slice(startDot, end);
      },
      format(o) {
        if (o === null || typeof o !== 'object') { const e = new TypeError(`The "pathObject" argument must be of type object. Received ${o === null ? 'null' : `type ${typeof o}`}`); e.code = 'ERR_INVALID_ARG_TYPE'; throw e; }
        const dir = o.dir || o.root; const base = o.base || `${o.name || ''}${o.ext ? (o.ext[0] === '.' ? '' : '.') + o.ext : ''}`;
        if (!dir) return base;
        return dir === o.root ? `${dir}${base}` : `${dir}/${base}`;
      },
      parse(p) {
        verifier('path', p);
        const ret = { root: '', dir: '', base: '', ext: '', name: '' };
        if (p.length === 0) return ret;
        const isAbsolute = p.charCodeAt(0) === 47; let start;
        if (isAbsolute) { ret.root = '/'; start = 1; } else start = 0;
        let startDot = -1; let startPart = 0; let end = -1; let matchedSlash = true; let i = p.length - 1; let preDotState = 0;
        for (; i >= start; --i) {
          const code = p.charCodeAt(i);
          if (code === 47) { if (!matchedSlash) { startPart = i + 1; break; } continue; }
          if (end === -1) { matchedSlash = false; end = i + 1; }
          if (code === 46) { if (startDot === -1) startDot = i; else if (preDotState !== 1) preDotState = 1; } else if (startDot !== -1) preDotState = -1;
        }
        if (end !== -1) {
          const s = startPart === 0 && isAbsolute ? 1 : startPart;
          if (startDot === -1 || preDotState === 0 || (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)) ret.base = ret.name = p.slice(s, end);
          else { ret.name = p.slice(s, startDot); ret.base = p.slice(s, end); ret.ext = p.slice(startDot, end); }
        }
        if (startPart > 0) ret.dir = p.slice(0, startPart - 1); else if (isAbsolute) ret.dir = '/';
        return ret;
      },
    };
    api.posix = api; api.win32 = api;
    return api;
  })();
  R.path = path;

  // ============================================================================================================ EventEmitter
  class EventEmitter {
    constructor() { this._events = Object.create(null); this._maxListeners = undefined; }
    _liste(n) { if (!this._events) this._events = Object.create(null); return this._events[n]; }
    _ajouter(n, f, debut, unefois) {
      if (typeof f !== 'function') { const e = new TypeError(`The "listener" argument must be of type function. Received ${f === null ? 'null' : typeof f === 'undefined' ? 'undefined' : `type ${typeof f}`}`); e.code = 'ERR_INVALID_ARG_TYPE'; throw e; }
      if (this._liste('newListener') !== undefined && n !== 'newListener') this.emit('newListener', n, f.listener ? f.listener : f);
      const l = unefois ? Object.assign(function (...a) { this.emitter.removeListener(this.n, this.w); return f.apply(this.emitter, a); }.bind(null), {}) : f;
      let entree = f;
      if (unefois) {
        const etat = { emitter: this, n, w: null };
        const w = function (...a) { etat.emitter.removeListener(n, w); return f.apply(etat.emitter, a); };
        w.listener = f; etat.w = w; entree = w;
      }
      void l;
      const t = this._events[n] ?? (this._events[n] = []);
      if (debut) t.unshift(entree); else t.push(entree);
      return this;
    }
    on(n, f) { this._liste(n); return this._ajouter(n, f, false, false); }
    addListener(n, f) { return this.on(n, f); }
    prependListener(n, f) { this._liste(n); return this._ajouter(n, f, true, false); }
    once(n, f) { this._liste(n); return this._ajouter(n, f, false, true); }
    prependOnceListener(n, f) { this._liste(n); return this._ajouter(n, f, true, true); }
    off(n, f) { return this.removeListener(n, f); }
    removeListener(n, f) {
      const t = this._liste(n);
      if (t === undefined) return this;
      for (let i = t.length - 1; i >= 0; i--) {
        if (t[i] === f || t[i].listener === f) {
          t.splice(i, 1);
          if (t.length === 0) delete this._events[n];
          if (this._liste('removeListener') !== undefined) this.emit('removeListener', n, f);
          break;
        }
      }
      return this;
    }
    removeAllListeners(n) { if (n === undefined) this._events = Object.create(null); else if (this._events) delete this._events[n]; return this; }
    emit(n, ...args) {
      const t = this._liste(n);
      if (t === undefined || t.length === 0) {
        if (n === 'error') {
          const er = args[0];
          if (er instanceof Error) throw er;
          const e = new Error(`Unhandled error. (${R.inspect(er)})`); e.code = 'ERR_UNHANDLED_ERROR'; e.context = er; throw e;
        }
        return false;
      }
      for (const f of [...t]) f.apply(this, args);
      return true;
    }
    listenerCount(n) { return this._liste(n)?.length ?? 0; }
    listeners(n) { return (this._liste(n) ?? []).map((f) => f.listener ?? f); }
    rawListeners(n) { return [...(this._liste(n) ?? [])]; }
    eventNames() { return this._events ? Reflect.ownKeys(this._events) : []; }
    setMaxListeners(n) { this._maxListeners = n; return this; }
    getMaxListeners() { return this._maxListeners ?? EventEmitter.defaultMaxListeners; }
  }
  EventEmitter.defaultMaxListeners = 10;
  EventEmitter.EventEmitter = EventEmitter;
  EventEmitter.once = (em, nom) => new Promise((ok, ko) => {
    const err = (e) => { em.removeListener(nom, res); ko(e); };
    const res = (...a) => { if (nom !== 'error') em.removeListener('error', err); ok(a); };
    em.once(nom, res);
    if (nom !== 'error') em.once('error', err);
  });
  R.EventEmitter = EventEmitter;

  // =================================================================================================================== Buffer
  const ENCODAGES = { utf8: 'utf8', 'utf-8': 'utf8', hex: 'hex', base64: 'base64', base64url: 'base64url', latin1: 'latin1', binary: 'latin1', ascii: 'ascii', utf16le: 'utf16le', 'utf-16le': 'utf16le', ucs2: 'utf16le', 'ucs-2': 'utf16le' };
  const normEnc = (e) => {
    if (e === undefined || e === null) return 'utf8';
    const n = ENCODAGES[String(e).toLowerCase()];
    if (!n) { const x = new TypeError(`Unknown encoding: ${e}`); x.code = 'ERR_UNKNOWN_ENCODING'; throw x; }
    return n;
  };
  const encodeurTexte = new TextEncoder();
  const decodeurTexte = new TextDecoder('utf-8');
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function versBase64(octets, url) {
    let s = '';
    for (let i = 0; i < octets.length; i += 3) {
      const a = octets[i]; const b = octets[i + 1]; const c = octets[i + 2];
      s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
      s += i + 1 < octets.length ? B64[((b & 15) << 2) | ((c ?? 0) >> 6)] : '=';
      s += i + 2 < octets.length ? B64[c & 63] : '=';
    }
    return url ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
  }
  function deBase64(texte) {
    const t = texte.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
    const sortie = [];
    let acc = 0; let bits = 0;
    for (const ch of t) {
      acc = (acc << 6) | B64.indexOf(ch); bits += 6;
      if (bits >= 8) { bits -= 8; sortie.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
    }
    return Uint8Array.from(sortie);
  }
  function octetsDe(v, enc) {
    enc = normEnc(enc);
    if (enc === 'utf8') return encodeurTexte.encode(v);
    if (enc === 'hex') { const n = v.length >> 1; const o = []; for (let i = 0; i < n; i++) { const x = parseInt(v.substr(i * 2, 2), 16); if (Number.isNaN(x) || !/^[0-9a-fA-F]{2}$/.test(v.substr(i * 2, 2))) break; o.push(x); } return Uint8Array.from(o); }
    if (enc === 'base64' || enc === 'base64url') return deBase64(v);
    if (enc === 'latin1') return Uint8Array.from(v, (c) => c.charCodeAt(0) & 255);
    if (enc === 'ascii') return Uint8Array.from(v, (c) => c.charCodeAt(0) & 255);
    const o = new Uint8Array(v.length * 2);
    for (let i = 0; i < v.length; i++) { o[i * 2] = v.charCodeAt(i) & 255; o[i * 2 + 1] = v.charCodeAt(i) >> 8; }
    return o;
  }
  function texteDe(octets, enc) {
    enc = normEnc(enc);
    if (enc === 'utf8') return decodeurTexte.decode(octets);
    if (enc === 'hex') { let s = ''; for (const x of octets) s += x.toString(16).padStart(2, '0'); return s; }
    if (enc === 'base64') return versBase64(octets, false);
    if (enc === 'base64url') return versBase64(octets, true);
    if (enc === 'latin1') { let s = ''; for (const x of octets) s += String.fromCharCode(x); return s; }
    if (enc === 'ascii') { let s = ''; for (const x of octets) s += String.fromCharCode(x & 127); return s; }
    let s = ''; for (let i = 0; i + 1 < octets.length; i += 2) s += String.fromCharCode(octets[i] | (octets[i + 1] << 8));
    return s;
  }
  const erreurType = (msg, code = 'ERR_INVALID_ARG_TYPE') => { const e = new TypeError(msg); e.code = code; return e; };
  const decrire = (v) => (v === null ? 'null' : v === undefined ? 'undefined' : typeof v === 'function' ? `function ${v.name}` : typeof v === 'object' ? (v.constructor?.name ? `an instance of ${v.constructor.name}` : R.inspect(v, { depth: -1 })) : `type ${typeof v} (${R.inspect(v)})`);

  class Buffer extends Uint8Array {
    static from(v, enc, len) {
      if (typeof v === 'string') { const o = octetsDe(v, enc); const b = new Buffer(o.length); b.set(o); return b; }
      if (v instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer)) return new Buffer(v, enc ?? 0, len === undefined ? v.byteLength - (enc ?? 0) : len);
      if (ArrayBuffer.isView(v)) { const b = new Buffer(v.length ?? v.byteLength); b.set(v instanceof Uint8Array ? v : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); return b; }
      if (Array.isArray(v)) { const b = new Buffer(v.length); for (let i = 0; i < v.length; i++) b[i] = v[i] & 255; return b; }
      if (v && typeof v === 'object') {
        if (v.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data);
        if (typeof v.length === 'number') return Buffer.from(Array.from(v));
        if (typeof v.valueOf === 'function' && v.valueOf() !== v) return Buffer.from(v.valueOf(), enc, len);
      }
      throw erreurType(`The first argument must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object. Received ${decrire(v)}`);
    }
    static alloc(n, fill, enc) {
      if (typeof n !== 'number') throw erreurType(`The "size" argument must be of type number. Received ${decrire(n)}`);
      const b = new Buffer(n);
      if (fill !== undefined && fill !== 0) b.fill(fill, 0, n, enc);
      return b;
    }
    static allocUnsafe(n) { return Buffer.alloc(n); }
    static allocUnsafeSlow(n) { return Buffer.alloc(n); }
    static isBuffer(b) { return b instanceof Buffer; }
    static isEncoding(e) { return typeof e === 'string' && ENCODAGES[e.toLowerCase()] !== undefined; }
    static byteLength(v, enc) { if (typeof v === 'string') return octetsDe(v, enc).length; if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v.byteLength; throw erreurType(`The "string" argument must be of type string or an instance of Buffer or ArrayBuffer. Received ${decrire(v)}`); }
    static concat(liste, total) {
      if (!Array.isArray(liste)) throw erreurType(`The "list" argument must be an instance of Array. Received ${decrire(liste)}`);
      const n = total ?? liste.reduce((s, b) => s + b.length, 0);
      const r = Buffer.alloc(n); let pos = 0;
      for (const b of liste) { if (pos >= n) break; const part = pos + b.length > n ? b.subarray(0, n - pos) : b; r.set(part, pos); pos += part.length; }
      return r;
    }
    static compare(a, b) { return a.compare(b); }
    toString(enc, start = 0, end = this.length) {
      start = Math.max(0, start | 0); end = Math.min(this.length, end === undefined ? this.length : end | 0);
      if (end <= start) return '';
      return texteDe(this.subarray(start, end), enc);
    }
    toJSON() { return { type: 'Buffer', data: Array.from(this) }; }
    equals(o) { if (!(o instanceof Uint8Array)) throw erreurType(`The "otherBuffer" argument must be an instance of Buffer or Uint8Array. Received ${decrire(o)}`); return this.length === o.length && this.every((x, i) => x === o[i]); }
    compare(o) { const n = Math.min(this.length, o.length); for (let i = 0; i < n; i++) if (this[i] !== o[i]) return this[i] < o[i] ? -1 : 1; return this.length === o.length ? 0 : this.length < o.length ? -1 : 1; }
    slice(s, e) { return this.subarray(s, e); }
    subarray(s, e) { const r = super.subarray(s, e); Object.setPrototypeOf(r, Buffer.prototype); return r; }
    write(texte, off, len, enc) {
      if (typeof off === 'string') { enc = off; off = 0; len = undefined; } else if (typeof len === 'string') { enc = len; len = undefined; }
      off = off ?? 0;
      const o = octetsDe(texte, enc);
      const n = Math.min(o.length, len ?? this.length - off, this.length - off);
      this.set(o.subarray(0, n), off);
      return n;
    }
    fill(v, start = 0, end = this.length, enc) {
      if (typeof start === 'string') { enc = start; start = 0; end = this.length; } else if (typeof end === 'string') { enc = end; end = this.length; }
      if (typeof v === 'string') { const o = octetsDe(v, enc); if (o.length === 0) return super.fill(0, start, end); for (let i = start, k = 0; i < end; i++, k++) this[i] = o[k % o.length]; return this; }
      return super.fill(typeof v === 'number' ? v & 255 : v, start, end);
    }
    copy(cible, tStart = 0, sStart = 0, sEnd = this.length) { const part = this.subarray(sStart, sEnd); const n = Math.min(part.length, cible.length - tStart); cible.set(part.subarray(0, n), tStart); return n; }
    indexOf(v, from = 0, enc) { return this._chercher(v, from, enc, false); }
    lastIndexOf(v, from, enc) { return this._chercher(v, from ?? this.length, enc, true); }
    includes(v, from, enc) { return this.indexOf(v, from, enc) !== -1; }
    _chercher(v, from, enc, dernier) {
      if (typeof from === 'string') { enc = from; from = dernier ? this.length : 0; }
      const aig = typeof v === 'number' ? Uint8Array.of(v & 255) : typeof v === 'string' ? octetsDe(v, enc) : v;
      if (from < 0) from = Math.max(0, this.length + from);
      const ok = (i) => { for (let k = 0; k < aig.length; k++) if (this[i + k] !== aig[k]) return false; return true; };
      if (dernier) { for (let i = Math.min(from, this.length - aig.length); i >= 0; i--) if (ok(i)) return i; return -1; }
      for (let i = from; i <= this.length - aig.length; i++) if (ok(i)) return i;
      return -1;
    }
    swap16() { for (let i = 0; i + 1 < this.length; i += 2) { const t = this[i]; this[i] = this[i + 1]; this[i + 1] = t; } return this; }
    get parent() { return this.buffer; }
    get offset() { return this.byteOffset; }
    [Symbol.for('nodejs.util.inspect.custom')](_d, o) {
      const max = 50;
      let s = ''; for (let i = 0; i < Math.min(max, this.length); i++) s += `${i ? ' ' : ''}${this[i].toString(16).padStart(2, '0')}`;
      if (this.length > max) s += ` ... ${this.length - max} more byte${this.length - max > 1 ? 's' : ''}`;
      void o;
      return `<Buffer${s ? ` ${s}` : ''}>`;
    }
  }
  const lecteurs = [['UInt8', 1, 'getUint8'], ['Int8', 1, 'getInt8'], ['UInt16', 2, 'getUint16'], ['Int16', 2, 'getInt16'], ['UInt32', 4, 'getUint32'], ['Int32', 4, 'getInt32'], ['Float', 4, 'getFloat32'], ['Double', 8, 'getFloat64'], ['BigUInt64', 8, 'getBigUint64'], ['BigInt64', 8, 'getBigInt64']];
  const verifOff = (b, off, n) => {
    if (off === undefined) off = 0;
    if (typeof off !== 'number') throw erreurType(`The "offset" argument must be of type number. Received ${decrire(off)}`);
    if (!Number.isInteger(off) || off < 0 || off + n > b.length) { const e = new RangeError(b.length - n < 0 ? 'Attempt to access memory outside buffer bounds' : `The value of "offset" is out of range. It must be >= 0 and <= ${b.length - n}. Received ${off}`); e.code = b.length - n < 0 ? 'ERR_BUFFER_OUT_OF_BOUNDS' : 'ERR_OUT_OF_RANGE'; throw e; }
    return off;
  };
  for (const [nom, n, dv] of lecteurs) {
    const variantes = n === 1 ? [''] : ['LE', 'BE'];
    for (const v of variantes) {
      const petit = v === 'LE';
      const lire = function (off) { off = verifOff(this, off, n); return new DataView(this.buffer, this.byteOffset, this.length)[dv](off, petit); };
      const ecrire = function (val, off) { off = verifOff(this, off, n); new DataView(this.buffer, this.byteOffset, this.length)[dv.replace('get', 'set')](off, val, petit); return off + n; };
      Buffer.prototype[`read${nom}${v}`] = lire; Buffer.prototype[`write${nom}${v}`] = ecrire;
      if (nom.startsWith('UInt')) { Buffer.prototype[`readUint${nom.slice(4)}${v}`] = lire; Buffer.prototype[`writeUint${nom.slice(4)}${v}`] = ecrire; }
    }
  }
  Buffer.poolSize = 8192;
  R.Buffer = Buffer;

  // ================================================================================================================= util.inspect
  const CUSTOM = Symbol.for('nodejs.util.inspect.custom');
  const kObjet = 0; const kTableau = 1; const kExtrasTableau = 2;
  const OPTIONS_PAR_DEFAUT = { showHidden: false, depth: 2, colors: false, customInspect: true, showProxy: false, maxArrayLength: 100, maxStringLength: 10000, breakLength: 80, compact: 3, sorted: false, getters: false, numericSeparator: false };
  const reCle = /^[a-zA-Z_][a-zA-Z_0-9]*$/;
  const echap = (c) => {
    switch (c) {
      case '\b': return '\\b'; case '\t': return '\\t'; case '\n': return '\\n'; case '\f': return '\\f'; case '\r': return '\\r'; case "'": return "\\'"; case '\\': return '\\\\';
      default: { const n = c.charCodeAt(0); return `\\x${n.toString(16).toUpperCase().padStart(2, '0')}`; }
    }
  };
  function chaine(str) {
    let guillemet = "'";
    if (str.includes("'")) { if (!str.includes('"')) guillemet = '"'; else if (!str.includes('`') && !str.includes('${')) guillemet = '`'; }
    let res = '';
    for (let i = 0; i < str.length; i++) {
      const c = str[i]; const p = str.charCodeAt(i);
      if ((c === "'" && guillemet === "'") || c === '\\' || p < 32 || (p > 126 && p < 160)) res += echap(c);
      else if (p >= 0xd800 && p <= 0xdfff) {
        if (p <= 0xdbff && i + 1 < str.length && str.charCodeAt(i + 1) >= 0xdc00 && str.charCodeAt(i + 1) <= 0xdfff) { res += c + str[i + 1]; i++; } else res += `\\u${p.toString(16).toUpperCase()}`;
      } else res += c;
    }
    return guillemet + res + guillemet;
  }
  const aTag = (v) => Object.prototype.toString.call(v).slice(8, -1);
  const estClasse = (fn) => { const s = Function.prototype.toString.call(fn); return s.startsWith('class') && s.endsWith('}'); };
  const prefixe = (ctor, tag, repli, taille = '') => {
    if (ctor === null) return tag !== '' && repli !== tag ? `[${repli}${taille}: null prototype] [${tag}] ` : `[${repli}${taille}: null prototype] `;
    if (tag !== '' && ctor !== tag) return `${ctor}${taille} [${tag}] `;
    return `${ctor}${taille} `;
  };
  function nomConstructeur(obj) {
    const origine = obj; let premier;
    while (obj !== null && obj !== undefined) {
      const d = Object.getOwnPropertyDescriptor(obj, 'constructor');
      if (d !== undefined && typeof d.value === 'function' && d.value.name !== '') { let ok = false; try { ok = origine instanceof d.value; } catch { ok = false; } if (ok) return String(d.value.name); }
      obj = Object.getPrototypeOf(obj);
      if (premier === undefined) premier = obj;
    }
    if (premier === null) return null;
    return `${aTag(origine)} <Complex prototype>`;
  }
  const cles = (v, caches) => {
    let ks;
    if (caches) { ks = Object.getOwnPropertyNames(v); const sy = Object.getOwnPropertySymbols(v); if (sy.length) ks.push(...sy); } else { ks = Object.keys(v); const sy = Object.getOwnPropertySymbols(v).filter((s) => Object.prototype.propertyIsEnumerable.call(v, s)); if (sy.length) ks.push(...sy); }
    return ks;
  };
  const clesNonIndex = (v, caches) => cles(v, caches).filter((k) => typeof k === 'symbol' || !/^(0|[1-9][0-9]*)$/.test(k) || Number(k) >= 4294967295);
  const typeFonction = (f) => { const t = aTag(f); return t === 'AsyncGeneratorFunction' ? 'AsyncGeneratorFunction' : t === 'GeneratorFunction' ? 'GeneratorFunction' : t === 'AsyncFunction' ? 'AsyncFunction' : 'Function'; };
  function baseFonction(v, ctor, tag) {
    if (estClasse(v)) {
      const nom = (Object.prototype.hasOwnProperty.call(v, 'name') && v.name) || '(anonymous)';
      let base = `class ${nom}`;
      if (ctor !== 'Function' && ctor !== null) base += ` [${ctor}]`;
      if (tag !== '' && ctor !== tag) base += ` [${tag}]`;
      if (ctor !== null) { const sup = Object.getPrototypeOf(v).name; if (sup) base += ` extends ${sup}`; } else base += ' extends [null prototype]';
      return `[${base}]`;
    }
    const type = typeFonction(v);
    let base = `[${type}`;
    if (ctor === null) base += ' (null prototype)';
    base += v.name === '' ? ' (anonymous)' : `: ${v.name}`;
    base += ']';
    if (ctor !== type && ctor !== null) base += ` ${ctor}`;
    if (tag !== '' && ctor !== tag) base += ` [${tag}]`;
    return base;
  }
  function formatNombre(n) { return Object.is(n, -0) ? '-0' : `${n}`; }
  function formatPrimitif(ctx, v) {
    if (typeof v === 'string') {
      let fin = '';
      if (v.length > ctx.maxStringLength) { const r = v.length - ctx.maxStringLength; v = v.slice(0, ctx.maxStringLength); fin = `... ${r} more character${r > 1 ? 's' : ''}`; }
      if (ctx.compact !== true && v.length > 16 && v.length > ctx.breakLength - ctx.indentationLvl - 4) {
        return v.split(/(?<=\n)/).map((l) => chaine(l)).join(` +\n${' '.repeat(ctx.indentationLvl + 2)}`) + fin;
      }
      return chaine(v) + fin;
    }
    if (typeof v === 'number') return formatNombre(v);
    if (typeof v === 'bigint') return `${v}n`;
    if (typeof v === 'boolean') return `${v}`;
    if (v === undefined) return 'undefined';
    return String(v); // symbole
  }
  function formatTableau(ctx, v, rt) {
    const total = v.length; const n = Math.min(Math.max(0, ctx.maxArrayLength), total);
    const sortie = []; let i = 0; let restant = total - n;
    for (; i < n; i++) {
      if (!Object.prototype.hasOwnProperty.call(v, i)) {
        // tableau troué : on regroupe les trous
        let j = i; while (j < total && !Object.prototype.hasOwnProperty.call(v, j)) j++;
        const k = j - i; sortie.push(`<${k} empty item${k > 1 ? 's' : ''}>`); i = j - 1;
        if (sortie.length >= n) { restant = total - j; break; }
        continue;
      }
      sortie.push(formatPropriete(ctx, v, rt, i, kTableau));
    }
    if (restant > 0 && i >= n) sortie.push(`... ${restant} more item${restant > 1 ? 's' : ''}`);
    return sortie;
  }
  function formatTypee(ctx, v, rt) {
    const n = Math.min(Math.max(0, ctx.maxArrayLength), v.length);
    const sortie = [];
    for (let i = 0; i < n; i++) sortie.push(typeof v[i] === 'bigint' ? `${v[i]}n` : formatNombre(v[i]));
    const r = v.length - n;
    if (r > 0) sortie.push(`... ${r} more item${r > 1 ? 's' : ''}`);
    void rt;
    return sortie;
  }
  function formatSet(ctx, v, rt) { const s = []; ctx.indentationLvl += 2; for (const x of v) s.push(formatValeur(ctx, x, rt)); ctx.indentationLvl -= 2; return s; }
  function formatMap(ctx, v, rt) { const s = []; ctx.indentationLvl += 2; for (const [k, x] of v) s.push(`${formatValeur(ctx, k, rt)} => ${formatValeur(ctx, x, rt)}`); ctx.indentationLvl -= 2; return s; }
  function formatPropriete(ctx, valeur, rt, cle, type, desc) {
    let nom; let str; let extra = ' ';
    desc = desc || Object.getOwnPropertyDescriptor(valeur, cle) || { value: valeur[cle], enumerable: true };
    if (desc.value !== undefined) {
      const diff = (ctx.compact !== true || type !== kObjet) ? 2 : 3;
      ctx.indentationLvl += diff;
      str = formatValeur(ctx, desc.value, rt);
      if (diff === 3 && ctx.breakLength < str.length) extra = `\n${' '.repeat(ctx.indentationLvl)}`;
      ctx.indentationLvl -= diff;
    } else if (desc.get !== undefined) str = desc.set !== undefined ? '[Getter/Setter]' : '[Getter]';
    else if (desc.set !== undefined) str = '[Setter]'; else str = 'undefined';
    if (type === kTableau) return str;
    if (typeof cle === 'symbol') nom = `[${String(cle)}]`;
    else if (cle === '__proto__') nom = "['__proto__']";
    else if (desc.enumerable === false) nom = `[${cle.replace(/[\x00-\x1f\x27\x5c\x7f-\x9f]/g, echap)}]`;
    else if (reCle.test(cle)) nom = cle;
    else nom = chaine(cle);
    return `${nom}:${extra}${str}`;
  }
  function grouper(ctx, sortie, valeur) {
    let total = 0; let max = 0; let i = 0; let n = sortie.length;
    if (ctx.maxArrayLength < sortie.length) n--;
    const sep = 2; const len = new Array(n);
    for (; i < n; i++) { const l = sortie[i].length; len[i] = l; total += l + sep; if (max < l) max = l; }
    const actualMax = max + sep;
    if (actualMax * 3 + ctx.indentationLvl < ctx.breakLength && (total / actualMax > 5 || max <= 6)) {
      const biais = Math.sqrt(actualMax - total / sortie.length);
      const biaisMax = Math.max(actualMax - 3 - biais, 1);
      const colonnes = Math.min(Math.round(Math.sqrt(2.5 * biaisMax * n) / biaisMax), Math.floor((ctx.breakLength - ctx.indentationLvl) / actualMax), ctx.compact * 4, 15);
      if (colonnes <= 1) return sortie;
      const tmp = []; const maxLigne = [];
      for (let c = 0; c < colonnes; c++) { let l = 0; for (let j = c; j < sortie.length; j += colonnes) if (len[j] > l) l = len[j]; maxLigne.push(l + sep); }
      let ordre = 'padStart';
      if (valeur !== undefined) { for (let k = 0; k < sortie.length; k++) if (typeof valeur[k] !== 'number' && typeof valeur[k] !== 'bigint') { ordre = 'padEnd'; break; } }
      for (let k = 0; k < n; k += colonnes) {
        const m = Math.min(k + colonnes, n); let str = ''; let j = k;
        for (; j < m - 1; j++) str += `${sortie[j]}, `[ordre](maxLigne[j - k], ' ');
        if (ordre === 'padStart') str += sortie[j].padStart(maxLigne[j - k] - sep, ' '); else str += sortie[j];
        tmp.push(str);
      }
      if (ctx.maxArrayLength < sortie.length) tmp.push(sortie[n]);
      sortie = tmp;
    }
    return sortie;
  }
  function souslimite(ctx, sortie, debut, base) {
    let total = sortie.length + debut;
    if (total + sortie.length > ctx.breakLength) return false;
    for (let i = 0; i < sortie.length; i++) { total += sortie[i].length; if (total > ctx.breakLength) return false; }
    return base === '' || !base.includes('\n');
  }
  function reduire(ctx, sortie, base, accolades, extras, rt, valeur) {
    if (ctx.compact !== true) {
      if (typeof ctx.compact === 'number' && ctx.compact >= 1) {
        const entrees = sortie.length;
        if (extras === kExtrasTableau && entrees > 6) sortie = grouper(ctx, sortie, valeur);
        if (ctx.currentDepth - rt < ctx.compact && entrees === sortie.length) {
          const debut = sortie.length + ctx.indentationLvl + accolades[0].length + base.length + 10;
          if (souslimite(ctx, sortie, debut, base)) {
            const joint = sortie.join(', ');
            if (!joint.includes('\n')) return `${base ? `${base} ` : ''}${accolades[0]} ${joint} ${accolades[1]}`;
          }
        }
      }
      const indent = `\n${' '.repeat(ctx.indentationLvl)}`;
      return `${base ? `${base} ` : ''}${accolades[0]}${indent}  ${sortie.join(`,${indent}  `)}${indent}${accolades[1]}`;
    }
    if (souslimite(ctx, sortie, 0, base)) return `${accolades[0]}${base ? ` ${base}` : ''} ${sortie.join(', ')} ${accolades[1]}`;
    const indent = `\n${' '.repeat(ctx.indentationLvl)}`;
    const ligne = base === '' && accolades[0].length === 1 ? ' ' : `${base ? ` ${base}` : ''}\n${' '.repeat(ctx.indentationLvl)}  `;
    return `${accolades[0]}${ligne}${sortie.join(`,${indent}  `)} ${accolades[1]}`;
  }
  function formatErreur(err, ctor, tag, ctx, ks) {
    const nom = err.name != null ? String(err.name) : 'Error';
    let stack = err.stack ? String(err.stack) : Error.prototype.toString.call(err);
    for (const k of ['name', 'message', 'stack']) { const i = ks.indexOf(k); if (i !== -1 && (typeof err[k] !== 'string' || stack.includes(err[k]))) ks.splice(i, 1); }
    if ('cause' in err && (ks.length === 0 || !ks.includes('cause')) && Object.prototype.hasOwnProperty.call(err, 'cause')) ks.push('cause');
    if (Array.isArray(err.errors) && !ks.includes('errors')) ks.push('errors');
    // améliore la première ligne quand le nom de la classe n'y figure pas
    if (ctor !== null && ctor !== nom && !stack.split('\n')[0].includes(ctor) && nom === 'Error' && !stack.startsWith(ctor)) {
      stack = stack.replace(/^Error/, ctor);
    }
    let fin = stack.indexOf('\n    at');
    if (fin === -1) stack = `[${stack}]`;
    else { fin = 0; }
    if (ctx.indentationLvl !== 0) { const sp = ' '.repeat(ctx.indentationLvl); stack = stack.split('\n').join(`\n${sp}`); }
    void tag;
    return stack;
  }
  function formatBrut(ctx, valeur, rt, typee) {
    let ks; let protoProps;
    const ctor = nomConstructeur(valeur);
    let tag = valeur[Symbol.toStringTag];
    if (typeof tag !== 'string' || (tag !== '' && (ctx.showHidden ? Object.prototype.hasOwnProperty : Object.prototype.propertyIsEnumerable).call(valeur, Symbol.toStringTag))) tag = '';
    let base = ''; let formateur = () => []; let accolades; let noIterateur = true; let extras = kObjet;
    void typee; void protoProps;
    if (Symbol.iterator in valeur || ctor === null) {
      noIterateur = false;
      if (Array.isArray(valeur)) {
        const p = (ctor !== 'Array' || tag !== '') ? prefixe(ctor, tag, 'Array', `(${valeur.length})`) : '';
        ks = clesNonIndex(valeur, ctx.showHidden);
        accolades = [`${p}[`, ']'];
        if (valeur.length === 0 && ks.length === 0) return `${accolades[0]}]`;
        extras = kExtrasTableau; formateur = formatTableau;
      } else if (valeur instanceof Set) {
        const t = valeur.size; const p = prefixe(ctor, tag, 'Set', `(${t})`);
        ks = cles(valeur, ctx.showHidden);
        formateur = formatSet;
        if (t === 0 && ks.length === 0) return `${p}{}`;
        accolades = [`${p}{`, '}'];
      } else if (valeur instanceof Map) {
        const t = valeur.size; const p = prefixe(ctor, tag, 'Map', `(${t})`);
        ks = cles(valeur, ctx.showHidden);
        formateur = formatMap;
        if (t === 0 && ks.length === 0) return `${p}{}`;
        accolades = [`${p}{`, '}'];
      } else if (ArrayBuffer.isView(valeur) && !(valeur instanceof DataView)) {
        ks = clesNonIndex(valeur, ctx.showHidden);
        const repli = valeur.constructor?.name ?? aTag(valeur);
        const p = prefixe(ctor, tag, repli, `(${valeur.length})`);
        accolades = [`${p}[`, ']'];
        if (valeur.length === 0 && ks.length === 0) return `${accolades[0]}]`;
        formateur = formatTypee; extras = kExtrasTableau;
      } else noIterateur = true;
    }
    if (noIterateur) {
      ks = cles(valeur, ctx.showHidden);
      accolades = ['{', '}'];
      if (ctor === 'Object') {
        if (aTag(valeur) === 'Arguments') accolades[0] = '[Arguments] [';
        else if (tag !== '') accolades[0] = `${prefixe(ctor, tag, 'Object')}{`;
        if (ks.length === 0) return `${accolades[0]}}`;
        if (accolades[0] === '[Arguments] [') { accolades[1] = ']'; extras = kExtrasTableau; ks = clesNonIndex(valeur, ctx.showHidden); formateur = formatTableau; }
      } else if (typeof valeur === 'function') {
        base = baseFonction(valeur, ctor, tag);
        if (ks.length === 0) return base;
      } else if (valeur instanceof RegExp) {
        base = RegExp.prototype.toString.call(valeur);
        const p = prefixe(ctor, tag, 'RegExp'); if (p !== 'RegExp ') base = `${p}${base}`;
        if (ks.length === 0 || rt > ctx.depth) return base;
      } else if (valeur instanceof Date) {
        base = Number.isNaN(Date.prototype.getTime.call(valeur)) ? Date.prototype.toString.call(valeur) : Date.prototype.toISOString.call(valeur);
        const p = prefixe(ctor, tag, 'Date'); if (p !== 'Date ') base = `${p}${base}`;
        if (ks.length === 0) return base;
      } else if (valeur instanceof Error) {
        base = formatErreur(valeur, ctor, tag, ctx, ks);
        if (ks.length === 0) return base;
      } else if (valeur instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && valeur instanceof SharedArrayBuffer)) {
        const nom = aTag(valeur) || 'ArrayBuffer';
        const p = prefixe(ctor, tag, nom);
        if (typee === undefined) formateur = (c) => { const u = new Uint8Array(valeur); let s = ''; for (let i = 0; i < Math.min(u.length, c.maxArrayLength ?? 50, 50); i++) s += `${i ? ' ' : ''}${u[i].toString(16).padStart(2, '0')}`; if (u.length > 50) s += ` ... ${u.length - 50} more byte${u.length - 50 > 1 ? 's' : ''}`; return [`[Uint8Contents]: <${s}>`, `byteLength: ${u.length}`]; };
        accolades[0] = `${p}{`;
        if (ks.length === 0 && false) return `${accolades[0]}}`;
      } else if (valeur instanceof Promise) {
        accolades[0] = `${prefixe(ctor, tag, 'Promise')}{`;
        formateur = () => ['<pending>'];
      } else if (valeur instanceof WeakSet || valeur instanceof WeakMap) {
        accolades[0] = `${prefixe(ctor, tag, valeur instanceof WeakSet ? 'WeakSet' : 'WeakMap')}{`;
        formateur = () => ['<items unknown>'];
      } else if (['Number', 'String', 'Boolean', 'BigInt', 'Symbol'].includes(aTag(valeur)) && typeof valeur === 'object') {
        const t = aTag(valeur);
        const prim = valeur.valueOf();
        base = `[${t}${ctor !== t ? (ctor === null ? ' (null prototype)' : ` (${ctor})`) : ''}: ${formatPrimitif({ ...ctx, compact: 3 }, prim)}]`;
        if (t === 'String') ks = ks.filter((k) => typeof k === 'symbol' || !/^\d+$/.test(k) || Number(k) >= prim.length);
        if (ks.length === 0) return base;
      } else {
        if (ks.length === 0) return `${prefixe(ctor, tag, 'Object')}{}`;
        accolades[0] = `${prefixe(ctor, tag, 'Object')}{`;
      }
    }
    if (rt > ctx.depth && ctx.depth !== null) {
      let nom = prefixe(ctor, tag, 'Object').slice(0, -1);
      if (ctor !== null) nom = `[${nom}]`;
      return nom;
    }
    rt += 1;
    ctx.seen.push(valeur);
    ctx.currentDepth = rt;
    let sortie;
    try {
      sortie = formateur(ctx, valeur, rt);
      for (let i = 0; i < ks.length; i++) sortie.push(formatPropriete(ctx, valeur, rt, ks[i], extras));
    } catch (e) { ctx.seen.pop(); throw e; }
    if (ctx.circular !== undefined) {
      const idx = ctx.circular.get(valeur);
      if (idx !== undefined) { const ref = `<ref *${idx}>`; if (ctx.compact !== true) base = base === '' ? ref : `${ref} ${base}`; else accolades[0] = `${ref} ${accolades[0]}`; }
    }
    ctx.seen.pop();
    if (ctx.sorted) { const cmp = ctx.sorted === true ? undefined : ctx.sorted; if (extras === kObjet) sortie.sort(cmp); else if (ks.length > 1) { const s = sortie.slice(sortie.length - ks.length).sort(cmp); sortie.splice(sortie.length - ks.length, ks.length, ...s); } }
    return reduire(ctx, sortie, base, accolades, extras, rt, valeur);
  }
  function formatValeur(ctx, valeur, rt, typee) {
    if (typeof valeur !== 'object' && typeof valeur !== 'function') return formatPrimitif(ctx, valeur);
    if (valeur === null) return 'null';
    if (ctx.customInspect) {
      const f = valeur[CUSTOM];
      if (typeof f === 'function' && f !== inspect) {
        const profondeur = ctx.depth === null ? null : ctx.depth - rt;
        const opts = { ...ctx.userOptions, ...ctx, stylize: (s) => s };
        delete opts.seen; delete opts.circular; delete opts.budget; delete opts.userOptions;
        const r = f.call(valeur, profondeur, opts, inspect);
        if (r !== valeur) {
          if (typeof r !== 'string') return formatValeur(ctx, r, rt);
          return r.replace(/\n/g, `\n${' '.repeat(ctx.indentationLvl)}`);
        }
      }
    }
    if (ctx.seen.includes(valeur)) {
      let idx = 1;
      if (ctx.circular === undefined) { ctx.circular = new Map(); ctx.circular.set(valeur, idx); } else { idx = ctx.circular.get(valeur); if (idx === undefined) { idx = ctx.circular.size + 1; ctx.circular.set(valeur, idx); } }
      return `[Circular *${idx}]`;
    }
    return formatBrut(ctx, valeur, rt, typee);
  }
  function inspect(valeur, opts, ...resteArgs) {
    const ctx = { ...OPTIONS_PAR_DEFAUT, ...inspect.defaultOptions, seen: [], circular: undefined, indentationLvl: 0, currentDepth: 0, budget: {}, userOptions: undefined };
    if (arguments.length > 1) {
      if (arguments.length > 2) { ctx.depth = resteArgs[0]; if (arguments.length > 3 && resteArgs[1] !== undefined) ctx.colors = resteArgs[1]; }
      if (typeof opts === 'boolean') ctx.showHidden = opts;
      else if (opts) { ctx.userOptions = opts; for (const k of Object.keys(opts)) if (k in OPTIONS_PAR_DEFAUT || k === 'stylize') ctx[k] = opts[k]; }
    }
    if (ctx.maxArrayLength === null) ctx.maxArrayLength = Infinity;
    if (ctx.maxStringLength === null) ctx.maxStringLength = Infinity;
    if (ctx.depth === Infinity) ctx.depth = Infinity;
    return formatValeur(ctx, valeur, 0);
  }
  inspect.custom = CUSTOM;
  inspect.defaultOptions = { ...OPTIONS_PAR_DEFAUT };
  R.inspect = inspect;

  // ================================================================================================================== util.format
  const aToStringNatif = (v) => {
    let o = v;
    while (o !== null && o !== undefined) {
      if (Object.prototype.hasOwnProperty.call(o, 'toString')) { return o.toString === Object.prototype.toString || o.toString === Error.prototype.toString || o.toString === Date.prototype.toString || o.toString === Array.prototype.toString || o.toString === Function.prototype.toString || o.toString === RegExp.prototype.toString; }
      o = Object.getPrototypeOf(o);
      if (o === Object.prototype || o === null) return true;
    }
    return true;
  };
  function format(...args) { return formatAvecOptions(undefined, ...args); }
  function formatAvecOptions(opts, ...args) {
    const premier = args[0]; let a = 0; let sortie = ''; let dernier = 0;
    const insp = (v, o) => inspect(v, { ...opts, ...o });
    if (typeof premier === 'string') {
      if (args.length === 1) return premier;
      for (let i = 0; i < premier.length - 1; i++) {
        if (premier.charCodeAt(i) === 37) {
          const c = premier.charCodeAt(++i);
          if (a + 1 !== args.length) {
            let t;
            switch (c) {
              case 115: {
                const v = args[++a];
                if (typeof v === 'number') t = formatNombre(v);
                else if (typeof v === 'bigint') t = `${v}n`;
                else if (typeof v !== 'object' || v === null || !aToStringNatif(v)) t = String(v);
                else t = insp(v, { depth: 0, colors: false, compact: 3 });
                break;
              }
              case 106: { try { t = JSON.stringify(args[++a]); } catch (e) { if (/circular/i.test(String(e?.message))) t = '[Circular]'; else throw e; } break; }
              case 100: { const v = args[++a]; t = typeof v === 'bigint' ? `${v}n` : typeof v === 'symbol' ? 'NaN' : formatNombre(Number(v)); break; }
              case 79: t = insp(args[++a]); break;
              case 111: t = insp(args[++a], { showHidden: true, showProxy: true, depth: 4 }); break;
              case 105: { const v = args[++a]; t = typeof v === 'bigint' ? `${v}n` : typeof v === 'symbol' ? 'NaN' : formatNombre(parseInt(v)); break; }
              case 102: { const v = args[++a]; t = typeof v === 'symbol' ? 'NaN' : formatNombre(parseFloat(v)); break; }
              case 99: a += 1; t = ''; break;
              case 37: sortie += premier.slice(dernier, i); dernier = i + 1; continue;
              default: continue;
            }
            if (dernier !== i - 1) sortie += premier.slice(dernier, i - 1);
            sortie += t; dernier = i + 1;
          } else if (c === 37) { sortie += premier.slice(dernier, i); dernier = i + 1; }
        }
      }
      if (dernier !== 0) { a++; if (dernier < premier.length) sortie += premier.slice(dernier); }
    }
    while (a < args.length) {
      const v = args[a];
      sortie += a !== 0 ? ' ' : '';
      sortie += typeof v === 'string' ? v : insp(v);
      a++;
    }
    return sortie;
  }
  R.format = format; R.formatAvecOptions = formatAvecOptions;

  // ====================================================================================================== isDeepStrictEqual
  function egalProfond(a, b, strict, memo = []) {
    if (strict ? Object.is(a, b) : (a == b || (a !== a && b !== b))) return true; // eslint-disable-line eqeqeq
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    const ta = aTag(a);
    if (ta !== aTag(b)) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    for (const [x, y] of memo) if (x === a && y === b) return true;
    memo.push([a, b]);
    try {
      if (a instanceof Date) { if (a.getTime() !== b.getTime()) return false; } else if (a instanceof RegExp) { if (String(a) !== String(b) || a.lastIndex !== b.lastIndex) return false; } else if (a instanceof Error) { if (a.message !== b.message || a.name !== b.name) return false; } else if (ArrayBuffer.isView(a)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) if (!(strict ? Object.is(a[i], b[i]) : a[i] == b[i])) return false; // eslint-disable-line eqeqeq
      } else if (ta === 'Number' || ta === 'String' || ta === 'Boolean') { if (!Object.is(a.valueOf(), b.valueOf())) return false; }
      if (a instanceof Set) {
        if (a.size !== b.size) return false;
        outer: for (const x of a) {
          if (b.has(x)) continue;
          if (typeof x === 'object' && x !== null) { for (const y of b) if (egalProfond(x, y, strict, memo)) continue outer; }
          return false;
        }
      } else if (a instanceof Map) {
        if (a.size !== b.size) return false;
        outer2: for (const [k, v] of a) {
          if (b.has(k)) { if (!egalProfond(v, b.get(k), strict, memo)) return false; continue; }
          if (typeof k === 'object' && k !== null) { for (const [k2, v2] of b) if (egalProfond(k, k2, strict, memo) && egalProfond(v, v2, strict, memo)) continue outer2; }
          return false;
        }
      }
      const ka = Object.keys(a); const kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (const k of ka) { if (!Object.prototype.hasOwnProperty.call(b, k)) return false; if (!egalProfond(a[k], b[k], strict, memo)) return false; }
      if (strict) {
        const sa = Object.getOwnPropertySymbols(a).filter((s) => Object.prototype.propertyIsEnumerable.call(a, s));
        const sb = Object.getOwnPropertySymbols(b).filter((s) => Object.prototype.propertyIsEnumerable.call(b, s));
        if (sa.length !== sb.length) return false;
        for (const s of sa) { if (!Object.prototype.propertyIsEnumerable.call(b, s) || !egalProfond(a[s], b[s], strict, memo)) return false; }
      }
      return true;
    } finally { memo.pop(); }
  }

  // ======================================================================================================================= util
  const symPromisify = Symbol.for('nodejs.util.promisify.custom');
  const util = {
    format, formatWithOptions: formatAvecOptions, inspect,
    isDeepStrictEqual: (a, b) => egalProfond(a, b, true),
    promisify(f) {
      if (typeof f !== 'function') throw erreurType(`The "original" argument must be of type function. Received ${decrire(f)}`);
      if (f[symPromisify]) return f[symPromisify];
      const p = function (...args) { return new Promise((ok, ko) => { f.call(this, ...args, (err, ...v) => { if (err) ko(err); else ok(v.length > 1 && f.length === 0 ? v : v[0]); }); }); };
      Object.defineProperty(p, 'name', { value: f.name });
      return p;
    },
    callbackify(f) { return function (...args) { const cb = args.pop(); f.apply(this, args).then((v) => queueMicrotask(() => cb(null, v)), (e) => queueMicrotask(() => cb(e))); }; },
    inherits(ctor, sup) { Object.defineProperty(ctor, 'super_', { value: sup, writable: true, configurable: true }); Object.setPrototypeOf(ctor.prototype, sup.prototype); },
    deprecate(f, msg) { let vu = false; return function (...a) { if (!vu) { vu = true; R.avertir?.(msg, 'DeprecationWarning'); } return f.apply(this, a); }; },
    debuglog() { const f = () => {}; f.enabled = false; return f; },
    isArray: Array.isArray,
    stripVTControlCharacters: (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, ''),
    toUSVString: (s) => String(s).toWellFormed?.() ?? String(s),
    TextEncoder, TextDecoder,
    types: {
      isPromise: (v) => v instanceof Promise, isRegExp: (v) => v instanceof RegExp, isDate: (v) => v instanceof Date, isMap: (v) => v instanceof Map, isSet: (v) => v instanceof Set,
      isWeakMap: (v) => v instanceof WeakMap, isWeakSet: (v) => v instanceof WeakSet, isNativeError: (v) => v instanceof Error, isTypedArray: (v) => ArrayBuffer.isView(v) && !(v instanceof DataView),
      isUint8Array: (v) => v instanceof Uint8Array, isArrayBuffer: (v) => v instanceof ArrayBuffer, isAnyArrayBuffer: (v) => v instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer),
      isAsyncFunction: (v) => aTag(v) === 'AsyncFunction', isGeneratorFunction: (v) => aTag(v) === 'GeneratorFunction' || aTag(v) === 'AsyncGeneratorFunction', isBoxedPrimitive: (v) => ['Number', 'String', 'Boolean', 'BigInt', 'Symbol'].includes(aTag(v)) && typeof v === 'object',
      isDataView: (v) => v instanceof DataView, isSymbolObject: (v) => aTag(v) === 'Symbol' && typeof v === 'object',
    },
    isString: (v) => typeof v === 'string', isNumber: (v) => typeof v === 'number', isBoolean: (v) => typeof v === 'boolean', isFunction: (v) => typeof v === 'function', isObject: (v) => v !== null && typeof v === 'object',
    isUndefined: (v) => v === undefined, isNull: (v) => v === null, isRegExp: (v) => v instanceof RegExp, isDate: (v) => v instanceof Date, isError: (v) => v instanceof Error, isPrimitive: (v) => v === null || (typeof v !== 'object' && typeof v !== 'function'),
    styleText(fmt, texte) { const codes = { bold: 1, dim: 2, italic: 3, underline: 4, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36, white: 37, gray: 90, black: 30 }; const l = [].concat(fmt); return l.map((f) => `\u001b[${codes[f] ?? 0}m`).join('') + texte + '\u001b[0m'; },
  };
  R.util = util;
  R.egalProfond = egalProfond;

  // ===================================================================================================================== assert
  class AssertionError extends Error {
    constructor(o) {
      super(o.message ?? 'Failed');
      this.name = 'AssertionError'; this.code = 'ERR_ASSERTION';
      this.actual = o.actual; this.expected = o.expected; this.operator = o.operator; this.generatedMessage = o.message === undefined;
    }
  }
  const echouer = (message, defaut, actual, expected, operator) => {
    if (message instanceof Error) throw message;
    throw new AssertionError({ message: message ?? defaut, actual, expected, operator });
  };
  const ins = (v) => inspect(v);
  function assert(v, message) { if (!v) echouer(message, 'The expression evaluated to a falsy value:\n\n  assert(' + ins(v) + ')\n', v, true, '=='); }
  assert.ok = (v, message) => { if (!v) echouer(message, 'The expression evaluated to a falsy value:\n\n  assert.ok(' + ins(v) + ')\n', v, true, '=='); };
  assert.AssertionError = AssertionError;
  assert.fail = (message = 'Failed') => echouer(message, 'Failed', undefined, undefined, 'fail');
  assert.equal = (a, b, m) => { if (!(a == b || (a !== a && b !== b))) echouer(m, `${ins(a)} == ${ins(b)}`, a, b, '=='); }; // eslint-disable-line eqeqeq
  assert.notEqual = (a, b, m) => { if (a == b || (a !== a && b !== b)) echouer(m, `${ins(a)} != ${ins(b)}`, a, b, '!='); }; // eslint-disable-line eqeqeq
  assert.strictEqual = (a, b, m) => { if (!Object.is(a, b)) echouer(m, `Expected values to be strictly equal:\n\n${ins(a)} !== ${ins(b)}\n`, a, b, 'strictEqual'); };
  assert.notStrictEqual = (a, b, m) => { if (Object.is(a, b)) echouer(m, `Expected "actual" to be strictly unequal to: ${ins(b)}`, a, b, 'notStrictEqual'); };
  assert.deepEqual = (a, b, m) => { if (!egalProfond(a, b, false)) echouer(m, `Expected values to be loosely deep-equal:\n\n${ins(a)}\n\nshould loosely deep-equal\n\n${ins(b)}`, a, b, 'deepEqual'); };
  assert.notDeepEqual = (a, b, m) => { if (egalProfond(a, b, false)) echouer(m, `Expected "actual" not to be loosely deep-equal to: ${ins(b)}`, a, b, 'notDeepEqual'); };
  assert.deepStrictEqual = (a, b, m) => { if (!egalProfond(a, b, true)) echouer(m, `Expected values to be strictly deep-equal:\n${ins(a)}\n\nshould equal\n\n${ins(b)}`, a, b, 'deepStrictEqual'); };
  assert.notDeepStrictEqual = (a, b, m) => { if (egalProfond(a, b, true)) echouer(m, `Expected "actual" not to be strictly deep-equal to: ${ins(b)}`, a, b, 'notDeepStrictEqual'); };
  assert.ifError = (v) => { if (v !== null && v !== undefined) throw v instanceof Error ? v : new AssertionError({ message: `ifError got unwanted exception: ${ins(v)}`, actual: v, expected: null, operator: 'ifError' }); };
  assert.match = (s, re, m) => { if (typeof s !== 'string' || !re.test(s)) echouer(m, `The input did not match the regular expression ${ins(re)}. Input:\n\n${ins(s)}\n`, s, re, 'match'); };
  assert.doesNotMatch = (s, re, m) => { if (typeof s === 'string' && re.test(s)) echouer(m, `The input was expected to not match the regular expression ${ins(re)}. Input:\n\n${ins(s)}\n`, s, re, 'doesNotMatch'); };
  function verifierAttendu(erreur, attendu, m, operateur) {
    if (attendu === undefined) return;
    if (typeof attendu === 'function') {
      if (attendu.prototype !== undefined && erreur instanceof attendu) return;
      if (Error.isPrototypeOf(attendu)) echouer(m, `The error is expected to be an instance of "${attendu.name}". Received "${erreur?.constructor?.name}"\n\nError message:\n\n${erreur?.message}`, erreur, attendu, operateur);
      if (attendu.call({}, erreur) === true) return;
      echouer(m, `The ${attendu.name ? `"${attendu.name}" ` : ''}validation function is expected to return "true". Received ${ins(attendu.call({}, erreur))}\n\nCaught error:\n\n${erreur}`, erreur, attendu, operateur);
    }
    if (attendu instanceof RegExp) { if (attendu.test(String(erreur))) return; echouer(m, `The input did not match the regular expression ${ins(attendu)}. Input:\n\n${ins(String(erreur))}\n`, erreur, attendu, operateur); }
    if (typeof attendu === 'object' && attendu !== null) {
      for (const k of Object.keys(attendu)) {
        const ok = attendu[k] instanceof RegExp && typeof erreur[k] === 'string' ? attendu[k].test(erreur[k]) : egalProfond(erreur[k], attendu[k], true);
        if (!ok) echouer(m, `Expected values to be strictly deep-equal:\n${ins(erreur[k])}\n\nshould equal\n\n${ins(attendu[k])}`, erreur, attendu, operateur);
      }
    }
  }
  assert.throws = (f, attendu, m) => {
    if (typeof f !== 'function') throw erreurType(`The "fn" argument must be of type function. Received ${decrire(f)}`);
    if (typeof attendu === 'string') { m = attendu; attendu = undefined; }
    let leve = false; let erreur;
    try { f(); } catch (e) { leve = true; erreur = e; }
    if (!leve) echouer(m, `Missing expected exception${attendu && attendu.name ? ` (${attendu.name})` : ''}.`, undefined, attendu, 'throws');
    verifierAttendu(erreur, attendu, m, 'throws');
  };
  assert.doesNotThrow = (f, attendu, m) => { try { f(); } catch (e) { echouer(typeof attendu === 'string' ? attendu : m, `Got unwanted exception.\nActual message: "${e?.message}"`, e, attendu, 'doesNotThrow'); } };
  assert.rejects = async (p, attendu, m) => {
    let leve = false; let erreur;
    try { await (typeof p === 'function' ? p() : p); } catch (e) { leve = true; erreur = e; }
    if (!leve) echouer(m, `Missing expected rejection${attendu && attendu.name ? ` (${attendu.name})` : ''}.`, undefined, attendu, 'rejects');
    verifierAttendu(erreur, attendu, m, 'rejects');
  };
  assert.doesNotReject = async (p, attendu, m) => { try { await (typeof p === 'function' ? p() : p); } catch (e) { echouer(typeof attendu === 'string' ? attendu : m, `Got unwanted rejection.\nActual message: "${e?.message}"`, e, attendu, 'doesNotReject'); } };
  assert.strict = Object.assign((v, m) => assert(v, m), assert, { equal: assert.strictEqual, notEqual: assert.notStrictEqual, deepEqual: assert.deepStrictEqual, notDeepEqual: assert.notDeepStrictEqual });
  assert.strict.strict = assert.strict;
  R.assert = assert;
}
