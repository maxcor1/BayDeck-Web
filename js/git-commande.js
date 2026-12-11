// La commande « git » du terminal simulé : lit les arguments, appelle les opérations de git.js et écrit les résultats
// (messages dans la langue choisie, voir textes-terminal-*.js, clé « git »). Fonctions sans page web, testées avec `node --test`.

import { ErreurGit } from './git.js';
import { resoudreChemin } from './shell.js';

/**
 * @param git     le résultat de creerGit()
 * @param textes  les textes du terminal (textes.git)
 * @returns async (args, { cwd, out(texte), err(texte), progres? }) => code de sortie
 */
export function creerCommandeGit({ git, textes }) {
  const G = textes.git;

  function messageErreur(e) {
    if (!(e instanceof ErreurGit)) return `git : ${String(e?.message ?? e)}`;
    const f = G.erreursGit[e.code];
    const d = e.details ?? {};
    if (typeof f === 'string') return f;
    if (typeof f !== 'function') return `git : ${e.code}`;
    switch (e.code) {
      case 'rienACommiter': return f(d.nonIndexes ?? 0);
      case 'introuvable': case 'ignore': case 'nonSuivi': return f(d.chemin);
      case 'conflitBascule': case 'conflitFusion': case 'annulationImpossible': case 'conflitFusionEnCours': case 'conflitsRestants': return f(d.fichiers ?? []);
      case 'brancheExiste': case 'brancheInconnue': case 'nomInvalide': case 'distantExiste': case 'distantInconnu': case 'etiquetteExiste': case 'etiquetteInconnue': case 'brancheCourante': return f(d.nom);
      case 'dossierNonVide': return f(d.dir);
      case 'exerciceNomInvalide': case 'exerciceExiste': case 'aucuneBrancheDistante': return f(d.nom);
      case 'marquesRestantes': case 'fichierBinaire': return f(d.chemin);
      case 'reseau': case 'depotIntrouvable': return f(d.url);
      case 'delai': return f(d.url, d.secondes);
      case 'cheminDangereux': return f(d.chemin);
      case 'depotRefuse': return f(d.detail);
      case 'http': return f(d.statut);
      case 'pushRefuse': return f(d.raison);
      case 'configGlobale': return f(d.cle);
      default: return f();
    }
  }

  /** Ctrl + C pendant un clone, un fetch, un pull ou un push : la requête en cours est interrompue. */
  async function executer(args, ctx) {
    const desinscrire = ctx.surInterruption?.(() => git.annulerReseau?.());
    try { return await executerSousCommande(args, ctx); } finally { desinscrire?.(); }
  }

  async function executerSousCommande(args, ctx) {
    const [sous, ...reste] = args;
    const { out, err } = ctx;
    if (sous === undefined || sous === 'help' || sous === '--help') { out(`${G.usage}\n`); return 0; }
    // Dossier du dépôt et chemins relatifs à celui-ci
    const dir = git.racine(ctx.cwd);
    const rel = (arg) => {
      const abs = resoudreChemin(ctx.cwd, arg);
      if (abs === dir) return '.';
      if (!abs.startsWith(`${dir}/`)) throw new ErreurGit('introuvable', { chemin: arg });
      return abs.slice(dir.length + 1);
    };
    const options = (liste, avecValeur = []) => {
      const o = new Set(); const v = {}; const pos = [];
      for (let i = 0; i < liste.length; i++) {
        const a = liste[i];
        if (a === '--') { pos.push(...liste.slice(i + 1)); break; }
        if (a.startsWith('--')) { if (avecValeur.includes(a)) v[a] = liste[++i]; else o.add(a); } else if (/^-\d+$/.test(a)) v['-n'] = a.slice(1);
        else if (a.length > 1 && a[0] === '-' && a !== '-') { for (let k = 1; k < a.length; k++) { if (avecValeur.includes(`-${a[k]}`)) { v[`-${a[k]}`] = a.slice(k + 1) || liste[++i]; break; } o.add(`-${a[k]}`); } } else pos.push(a);
      }
      return { o, v, pos };
    };
    try {
      if (sous === 'init') { await git.init(resoudreChemin(ctx.cwd, '.')); out(`${G.initialise(resoudreChemin(ctx.cwd, '.').replace(/\/$/, ''))}\n`); return 0; }
      if (sous === 'clone') {
        const { v, pos } = options(reste, ['--depth']);
        if (pos.length === 0) { err(`${G.erreursGit.cheminsManquants}\n`); return 129; }
        const url = pos[0];
        const nom = (pos[1] ?? url.replace(/\/+$/, '').split('/').at(-1).replace(/\.git$/, '')) || 'depot';
        const cible = resoudreChemin(ctx.cwd, nom);
        out(`${G.clone(url, nom)}\n`);
        await git.cloner(url, cible, { profondeur: Number(v['--depth']) || 0 });
        out(`${G.clonageFini(nom)}\n`);
        return 0;
      }
      if (sous === 'config' && (reste.includes('--global') || dir === null)) {
        const { o, pos } = options(reste);
        const cle = pos[0];
        if (o.has('--list') || cle === undefined) { for (const k of ['user.name', 'user.email', 'baydeck.relay']) { const x = await git.lireConfig(dir ?? '/', k, { global: true }); if (x) out(`${k}=${x}\n`); } return 0; }
        if (pos.length >= 2) { await git.ecrireConfig(dir ?? '/', cle, pos.slice(1).join(' '), { global: true }); out(`${G.configEcrite(cle, pos.slice(1).join(' '))}\n`); return 0; }
        const x = await git.lireConfig(dir ?? '/', cle, { global: true });
        if (x === undefined || x === '') { err(`${G.configAbsente(cle)}\n`); return 1; }
        out(`${x}\n`); return 0;
      }
      if (dir === null) { err(`${G.pasDepot}\n`); return 128; }
      switch (sous) {
        case 'status': {
          const { o } = options(reste);
          const s = await git.statut(dir);
          if (o.has('-s') || o.has('--short')) { for (const f of s.fichiers) out(`${f.index === ' ' && f.arbre === '?' ? '??' : `${f.index}${f.arbre}`} ${f.chemin}\n`); return 0; }
          out(`${s.branche ? G.surBranche(s.branche) : G.detache}\n`);
          if (s.premierCommit) out(`${G.aucunCommit}\n`);
          const nom = (f, indexe) => G.etats[f.genre === 'ajoute' && indexe ? 'nouveau' : (indexe ? f.index : f.arbre) === 'D' ? 'supprime' : f.genre === 'ajoute' ? 'nouveau' : 'modifie'];
          const indexes = s.fichiers.filter((f) => f.index !== ' ' && f.index !== '?');
          const arbre = s.fichiers.filter((f) => f.arbre === 'M' || f.arbre === 'D');
          const nonSuivis = s.fichiers.filter((f) => f.arbre === '?' && f.index === ' ');
          if (indexes.length) { out(`\n${G.sectionIndex}\n`); for (const f of indexes) out(`  ${f.index === 'A' ? G.etats.nouveau : f.index === 'D' ? G.etats.supprime : G.etats.modifie} : ${f.chemin}\n`); }
          if (arbre.length) { out(`\n${G.sectionArbre}\n`); for (const f of arbre) out(`  ${nom(f, false)} : ${f.chemin}\n`); }
          if (nonSuivis.length) { out(`\n${G.sectionNonSuivis}\n`); for (const f of nonSuivis) out(`  ${f.chemin}\n`); }
          if (s.propre) out(`${G.propre}\n`);
          return 0;
        }
        case 'add': {
          const { o, pos } = options(reste);
          const cibles = o.has('-A') || o.has('--all') ? ['.'] : pos.map(rel);
          if (cibles.length === 0) { err(`${G.erreursGit.cheminsManquants}\n`); return 1; }
          const faits = await git.ajouter(dir, cibles);
          out(`${faits.length === 0 ? G.rienAAjouter : G.ajoute(faits.length)}\n`);
          return 0;
        }
        case 'commit': {
          const { o, v, pos } = options(reste, ['-m', '--message']);
          const message = v['-m'] ?? v['--message'] ?? (pos.length > 0 && o.has('-a') ? undefined : undefined);
          const r = await git.commit(dir, message ?? '', { tout: o.has('-a') });
          out(`${G.commite(r.branche ?? 'HEAD', r.oid.slice(0, 7), r.message.split('\n')[0])}\n`);
          return 0;
        }
        case 'log': {
          const { o, v } = options(reste, ['-n']);
          const n = Number(v['-n']) || 20;
          const liste = await git.journal(dir, { n });
          for (const c of liste) {
            if (o.has('--oneline')) out(`${c.court} ${c.titre}\n`);
            else out(`commit ${c.oid}\nAuthor: ${c.auteur} <${c.email}>\nDate:   ${c.date.toISOString().slice(0, 19).replace('T', ' ')}\n\n    ${c.message.split('\n').join('\n    ')}\n\n`);
          }
          return 0;
        }
        case 'diff': {
          const { o, pos } = options(reste);
          const r = await git.diff(dir, { indexe: o.has('--staged') || o.has('--cached'), chemins: pos.map(rel) });
          for (const f of r.fichiers) out(f.binaire ? `${G.binaire(f.chemin)}\n` : `diff --git a/${f.chemin} b/${f.chemin}\n${f.texte}`);
          return 0;
        }
        case 'branch': {
          const { o, pos } = options(reste);
          if (o.has('-d') || o.has('-D')) { for (const n of pos) { await git.supprimerBranche(dir, n); out(`${G.brancheSupprimee(n)}\n`); } return 0; }
          if (pos.length > 0) { await git.creerBranche(dir, pos[0]); out(`${G.brancheCree(pos[0])}\n`); return 0; }
          const b = await git.branches(dir);
          for (const n of b.liste) out(`${n === b.courante ? '* ' : '  '}${n}\n`);
          return 0;
        }
        case 'checkout': case 'switch': {
          const { o, v, pos } = options(reste);
          void v;
          if (reste.includes('--')) { const i = reste.indexOf('--'); const faits = await git.restaurer(dir, reste.slice(i + 1).map(rel)); out(`${faits.length ? G.restaure(faits.length) : G.rienARestaurer}\n`); return 0; }
          if (pos.length === 0) { err(`${G.erreursGit.brancheInconnue('')}\n`); return 1; }
          if (o.has('-b') || o.has('-c')) { await git.creerBranche(dir, pos[0], { basculer: true }); out(`${G.brancheCree(pos[0])}\n${G.basculeSur(pos[0])}\n`); return 0; }
          await git.basculer(dir, pos[0]); out(`${G.basculeSur(pos[0])}\n`); return 0;
        }
        case 'restore': {
          const { o, pos } = options(reste);
          if (o.has('--staged') || o.has('-S')) { const faits = await git.desindexer(dir, pos.map(rel)); out(`${G.desindexe(faits.length)}\n`); return 0; }
          const faits = await git.restaurer(dir, pos.map(rel));
          out(`${faits.length ? G.restaure(faits.length) : G.rienARestaurer}\n`);
          return 0;
        }
        case 'reset': {
          const { o, pos } = options(reste);
          if (o.has('--hard')) { await git.reinitialiserTout(dir); out(`${G.reinitialise}\n`); return 0; }
          const faits = await git.desindexer(dir, pos.map(rel));
          out(`${G.desindexe(faits.length)}\n`);
          return 0;
        }
        case 'rm': {
          const { o, pos } = options(reste);
          if (pos.length === 0) { err(`${G.erreursGit.cheminsManquants}\n`); return 1; }
          for (const p of pos) { await git.supprimerFichier(dir, rel(p), { gardeLeFichier: o.has('--cached') }); out(`${G.retire(p)}\n`); }
          return 0;
        }
        case 'merge': {
          if (reste.length === 0) { err(`${G.erreursGit.brancheInconnue('')}\n`); return 1; }
          const r = await git.fusionner(dir, reste[0]);
          out(`${r.dejaFusionnee ? G.dejaAJour : r.avanceRapide ? G.fusionAvance : G.fusionFaite}\n`);
          return 0;
        }
        case 'tag': {
          const { o, pos } = options(reste);
          if (o.has('-d')) { for (const n of pos) { await git.supprimerEtiquette(dir, n); out(`${G.etiquetteSupprimee(n)}\n`); } return 0; }
          if (pos.length > 0) { await git.creerEtiquette(dir, pos[0]); out(`${G.etiquetteCreee(pos[0])}\n`); return 0; }
          for (const n of await git.etiquettes(dir)) out(`${n}\n`);
          return 0;
        }
        case 'config': {
          const { o, pos } = options(reste);
          if (o.has('--list') || pos.length === 0) { for (const [k, x] of await git.toutesLesConfig(dir)) out(`${k}=${x}\n`); return 0; }
          if (pos.length >= 2) { await git.ecrireConfig(dir, pos[0], pos.slice(1).join(' ')); out(`${G.configEcrite(pos[0], pos.slice(1).join(' '))}\n`); return 0; }
          const x = await git.lireConfig(dir, pos[0]);
          if (x === undefined || x === '') { err(`${G.configAbsente(pos[0])}\n`); return 1; }
          out(`${x}\n`); return 0;
        }
        case 'remote': {
          const { o, pos } = options(reste);
          if (pos[0] === 'add') { await git.ajouterDistant(dir, pos[1], pos[2]); out(`${G.distantAjoute(pos[1])}\n`); return 0; }
          if (pos[0] === 'remove' || pos[0] === 'rm') { await git.supprimerDistant(dir, pos[1]); out(`${G.distantSupprime(pos[1])}\n`); return 0; }
          for (const r of await git.distants(dir)) out(o.has('-v') ? `${r.remote}\t${r.url}\n` : `${r.remote}\n`);
          return 0;
        }
        case 'fetch': case 'pull': case 'push': {
          const { pos } = options(reste);
          const opts = { remote: pos[0] ?? 'origin' };
          if (sous === 'fetch') await git.recuperer(dir, opts); else if (sous === 'pull') await git.tirer(dir, opts); else await git.pousser(dir, opts);
          out(`${G.operationFinie(sous)}\n`);
          return 0;
        }
        default: err(`${G.sousInconnue(sous)}\n`); return 1;
      }
    } catch (e) { err(`${messageErreur(e)}\n`); return e instanceof ErreurGit ? 1 : 128; }
  }
  executer.messageErreur = messageErreur; // pour la fenêtre Git
  return executer;
}
