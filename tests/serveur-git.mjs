// Un serveur de test : il joue le rôle du « relais » (chemin /relais/<hôte>/…) ET du serveur Git (le vrai `git http-backend`,
// en CGI), avec les en-têtes CORS. Il permet de tester clone, fetch, pull et push SANS réseau. Uniquement pour les tests.
import http from 'node:http';
import { spawn } from 'node:child_process';

export function demarrerServeurGit({ dossierDepots, env, jeton = null }) {
  const requetes = [];
  const serveur = http.createServer((req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    const url = new URL(req.url, 'http://x');
    // /relais/127.0.0.1:PORT/depot.git/info/refs  →  PATH_INFO = /depot.git/info/refs
    const m = /^\/relais\/[^/]+(\/.*)$/.exec(url.pathname) ?? /^(\/.*)$/.exec(url.pathname);
    requetes.push({ methode: req.method, chemin: m[1], autorisation: req.headers.authorization ?? null });
    if (jeton !== null) {
      const attendu = [`Basic ${Buffer.from(`${jeton}:x-oauth-basic`).toString('base64')}`];
      if (!attendu.includes(req.headers.authorization)) { res.writeHead(401, { ...cors, 'www-authenticate': 'Basic realm="git"' }); res.end('auth'); return; }
    }
    const cgi = spawn('git', ['http-backend'], {
      env: {
        ...env, GIT_PROJECT_ROOT: dossierDepots, GIT_HTTP_EXPORT_ALL: '1', REQUEST_METHOD: req.method, PATH_INFO: m[1], QUERY_STRING: url.search.slice(1),
        CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: req.headers['content-length'] ?? '', REMOTE_USER: 'test', REMOTE_ADDR: '127.0.0.1',
        HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '',
      },
    });
    req.pipe(cgi.stdin);
    const morceaux = [];
    cgi.stdout.on('data', (d) => morceaux.push(d));
    cgi.on('close', () => {
      const tout = Buffer.concat(morceaux);
      const sep = tout.indexOf('\r\n\r\n');
      const entete = tout.slice(0, sep).toString('utf8').split('\r\n');
      let statut = 200;
      const h = { ...cors };
      for (const l of entete) { const k = l.indexOf(':'); if (k < 0) continue; const nom = l.slice(0, k).trim().toLowerCase(); const v = l.slice(k + 1).trim(); if (nom === 'status') statut = Number.parseInt(v, 10); else h[nom] = v; }
      res.writeHead(statut, h);
      res.end(tout.slice(sep + 4));
    });
  });
  return new Promise((ok) => serveur.listen(0, '127.0.0.1', () => ok({
    port: serveur.address().port, requetes, arreter: () => new Promise((fini) => serveur.close(fini)),
  })));
}
