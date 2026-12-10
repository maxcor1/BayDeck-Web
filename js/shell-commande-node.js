// La commande `node` du terminal : `node fichier.js [arguments]`, `node -e "code"`, `node -p "expression"`, `node -v`, et un script reçu
// par un tube (`echo 'console.log(1)' | node`). Le JavaScript du projet est EXÉCUTÉ, mais dans un cadre isolé (voir node-isole.js) :
// sans réseau, sans accès à l'IDE, avec une COPIE du disque virtuel dont les modifications sont rendues à la fin. Aucune page web ici :
// l'exécuteur isolé est fourni par l'appelant (`o.node`), ce qui permet de tester la commande avec `node --test`.

import { normaliser } from './disque.js';

export const VERSION_NODE = 'v26.13.1';
export const DELAI_NODE_MS = 30000;

/** `o` : les outils du shell (voir shell.js) + `executerNode(ent, options)` et `surInterruption(f)` fournis par le contexte de la commande. */
export function creerCommandeNode(o) {
  const { T, disque, chemin, type, existe, lireOctets, env, exportes, cwd, racine = '/', executerNode, delaiMs = DELAI_NODE_MS } = o;
  let avertiDansCeShell = false;

  const decodeur = new TextDecoder();

  /**
   * Le dossier que le script a le droit de voir et de modifier : LE PROJET où se trouve le terminal (premier dossier du chemin courant),
   * jamais le reste du disque (les autres projets). Un terminal placé à la racine « / » retombe sur le projet de départ du shell.
   * (Audit du 10 décembre 2026 : un script du projet `t` lisait, écrivait et supprimait dans le projet `autre`.)
   */
  const portee = () => {
    const m = /^\/[^/]+/.exec(cwd());
    return m ? m[0] : racine;
  };
  const dansPortee = (c, base) => base === '/' || c === base || c.startsWith(`${base}/`);
  /**
   * L'écriture reste-t-elle dans le projet APRÈS avoir suivi les liens symboliques (un lien `projet/l → /autre/f` ferait écrire ailleurs) ?
   * Une suppression ne suit pas le dernier nom (elle retire le lien lui-même) : on regarde le dossier qui le contient.
   */
  const ecritureAutorisee = (c, op, base) => {
    if (!dansPortee(c, base)) return false;
    try {
      if (op === 'supprimer') {
        const i = c.lastIndexOf('/');
        return dansPortee(disque.cheminReel(i <= 0 ? '/' : c.slice(0, i)), base);
      }
      return dansPortee(disque.cheminReel(c), base);
    } catch { return false; }
  };

  const noyau = {
    async node(ctx) {
      const args = [...ctx.args];
      let eval_ = null; let source = null; let fichier = null; let lireStdin = false;
      while (args.length > 0) {
        const a = args[0];
        if (a === '--') { args.shift(); break; }
        if (a === '-v' || a === '--version') { ctx.out(`${VERSION_NODE}\n`); return; }
        if (a === '-h' || a === '--help') { ctx.out(T.node.aide); return; }
        if (a === '-e' || a === '--eval' || a === '-p' || a === '--print') {
          args.shift(); const code = args.shift();
          if (code === undefined) { ctx.err(`node: ${a} requires an argument`); ctx.code = 9; return; }
          eval_ = a === '-p' || a === '--print' ? 'p' : 'e'; source = code; break;
        }
        if (a === '-') { args.shift(); lireStdin = true; break; }
        if (a.startsWith('-') && a !== '-') { ctx.err(`node: bad option: ${a}`); ctx.code = 9; return; }
        break;
      }
      if (eval_ === null && !lireStdin) {
        if (args.length === 0) {
          if (ctx.entree) lireStdin = true;
          else { ctx.err(T.node.pasDeRepl); ctx.code = 1; return; }
        } else {
          const arg = args.shift();
          const c = chemin(arg);
          const candidats = [c, `${c}.js`, `${c}.json`, `${c}.cjs`, `${c}.mjs`, `${c === '/' ? '' : c}/index.js`, `${c === '/' ? '' : c}/index.cjs`, `${c === '/' ? '' : c}/index.mjs`];
          fichier = candidats.find((x) => existe(x) && type(x) === 'fichier') ?? null;
          if (fichier === null) {
            ctx.err(`node:internal/modules/cjs/loader\n  throw err;\n  ^\n\nError: Cannot find module '${c}'\n    at Module._resolveFilename (node:internal/modules/cjs/loader)\n    at Module._load (node:internal/modules/cjs/loader) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js ${VERSION_NODE}`);
            ctx.code = 1; return;
          }
          source = decodeur.decode(lireOctets(fichier));
        }
      }
      if (lireStdin) {
        source = ctx.stdin ?? '';
        if (ctx.entree) ctx.entree.pos = ctx.entree.texte.length;
        eval_ = 'e';
      }
      // la copie du disque : les fichiers et les dossiers, avec leur contenu
      const base = portee();
      const instantane = disque.tout(base).map((n) => ({ chemin: n.chemin, type: n.type, contenu: n.contenu, modifie: n.modifie }));
      const environnement = {};
      for (const [k, v] of env) if (exportes.has(k) && k !== '?') environnement[k] = v;
      if (!avertiDansCeShell) { avertiDansCeShell = true; ctx.io.err(`${T.node.avertissement}\n`); }
      let erreurDeSortie = null; let execution = null;
      const envoyer = (flux, texte) => {
        if (erreurDeSortie) return;
        try { (flux === 'e' ? ctx.io.err : ctx.io.out)(texte); } catch (e) { erreurDeSortie = e; execution?.arreter(); }
      };
      execution = executerNode({
        fichier, source, eval: eval_, argv: args, env: environnement, cwd: cwd(), stdin: ctx.entree ? (lireStdin ? '' : ctx.stdin ?? '') : null, tty: ctx.tty,
        instantane, version: VERSION_NODE, nomMachine: env.get('HOSTNAME'), utilisateur: env.get('USER'),
      }, { surSortie: (t) => envoyer('o', t), surErreur: (t) => envoyer('e', t), delaiMs });
      const arret = ctx.surInterruption(() => execution.arreter());
      let r;
      try { r = await execution.promesse; } finally { arret(); }
      if (erreurDeSortie) throw erreurDeSortie;
      if (r.arrete) { ctx.code = 130; return; }
      if (r.delai) { ctx.err(T.node.delai(Math.round(delaiMs / 1000))); ctx.code = 124; return; }
      if (r.erreur !== undefined) { ctx.err(T.node.impossible(r.erreur)); ctx.code = 1; return; }
      ctx.code = r.code;
      // Les modifications du disque faites par le script, appliquées maintenant (elles n'existent pas si le script a été arrêté).
      await disque.groupe(async () => {
        for (const w of r.ecritures) {
          if (!w || typeof w.chemin !== 'string' || typeof w.op !== 'string') continue;
          try {
            const c = normaliser(w.chemin);
            if (c === '/') continue;
            if (!ecritureAutorisee(c, w.op, base)) { ctx.err(T.node.ecritureRefusee(w.chemin, T.node.horsProjet)); if (ctx.code === 0) ctx.code = 1; continue; }
            if (w.op === 'supprimer') { if (disque.existe(c)) await disque.supprimer(c); } else if (w.op === 'dossier') { if (!disque.existe(c)) await disque.creerDossier(c); } else if (w.op === 'fichier' && w.contenu instanceof Uint8Array) {
              if (disque.type(c) === 'dossier') await disque.supprimer(c);
              await disque.ecrire(c, w.contenu);
            }
          } catch (e) { ctx.err(T.node.ecritureRefusee(w.chemin, o.texteErreurDisque(e))); if (ctx.code === 0) ctx.code = 1; }
        }
      });
    },
  };
  return noyau;
}
