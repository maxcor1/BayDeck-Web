// Les commandes qui parlent des noms de commandes : type, hash, enable, builtin, which, et le « command -v / -V ».
// Elles s'appuient sur `recherche` (js/shell-recherche.js) : builtins de bash, fichiers de PATH, table de hachage.

import { AIDE_GNU } from './textes-gnu-aide.js';
import { BUILTINS_BASH, SPECIAUX, CHEMIN_DEFAUT } from './shell-recherche.js';

const encodeur = new TextEncoder();

/** La fonction de hachage de bash (FNV-1, 32 bits) : sert à lister `hash` dans le même ordre que bash (256 seaux, le plus récent d'abord). */
function hachageBash(nom) {
  let i = 2166136261;
  for (const o of encodeur.encode(nom)) { i = Math.imul(i, 16777619) >>> 0; i = (i ^ o) >>> 0; }
  return i;
}

/**
 * `ctx` de l'interpréteur : { T, h, recherche, desactives, alias, fonctions, motsCles, texteFonction, guillemeter, cheminVar() → valeur de PATH
 * (undefined si absente), cheminExporte() → PATH tel que le voient les programmes, dossier() → dossier courant }.
 */
export function creerCommandesNoms(o) {
  const { T, recherche, desactives, alias, fonctions, motsCles, texteFonction } = o;
  const guillemetsSimples = (v) => `'${v.replace(/'/g, "'\\''")}'`;
  const introuvable = (ctx, cmd, nom) => ctx.err(T.erreurs.autre(cmd, T.script.pasTrouve(nom)));

  /**
   * Décrit `nom` comme bash (describe_command). `d` : { tous, sansFonctions, mode ('long', 'mot', 'chemin', 'v'), forcerChemin, cheminDefaut }.
   * Retourne vrai si trouvé.
   */
  function decrire(ctx, nom, d) {
    const { mode } = d; let trouve = false;
    const sortie = (long, mot, court) => { if (mode === 'long') ctx.out(`${long}\n`); else if (mode === 'mot') ctx.out(`${mot}\n`); else if (mode === 'v' && court !== undefined) ctx.out(`${court}\n`); };
    if (!d.forcerChemin) {
      if (alias.has(nom) && o.aliasActifs()) {
        sortie(T.script.type.alias(nom, alias.get(nom)), 'alias', `alias ${nom}=${guillemetsSimples(alias.get(nom))}`);
        trouve = true; if (!d.tous) return true;
      }
      if (motsCles.has(nom)) { sortie(T.script.type.motCle(nom), 'keyword', nom); trouve = true; if (!d.tous) return true; }
      if (!d.sansFonctions && fonctions.has(nom)) {
        sortie(`${T.script.type.fonction(nom)}\n${texteFonction(nom)}`, 'function', nom); trouve = true; if (!d.tous) return true;
      }
      if (recherche.estBuiltin(nom)) { sortie(T.script.type.builtin(nom), 'builtin', nom); trouve = true; if (!d.tous) return true; }
    }
    const chemin = d.cheminDefaut ? CHEMIN_DEFAUT : o.cheminVar();
    const fichier = (p, surHache = false) => {
      if (mode === 'long') ctx.out(`${surHache ? T.script.type.hache(nom, p) : T.script.type.fichier(nom, p)}\n`);
      else if (mode === 'mot') ctx.out('file\n');
      else ctx.out(`${p}\n`);
    };
    if (nom.includes('/')) { // un chemin : exécutable ou non
      const sys = recherche.programmeSysteme(nom);
      const c = o.h.chemin(nom);
      if (sys !== null || (o.h.existe(c) && o.h.type(c) !== 'dossier' && o.h.droit(c, 1))) { fichier(nom); return true; }
      return trouve;
    }
    if (!d.tous && !d.cheminDefaut) {
      const e = recherche.chercherHache(nom, chemin);
      if (e) { fichier(e.chemin, true); return true; }
    }
    if (chemin === undefined) return trouve;
    for (const r of recherche.dansChemin(nom, chemin, d.tous)) { fichier(r.chemin); trouve = true; if (!d.tous) break; }
    return trouve;
  }

  /** `type [-afptP] nom…` */
  function type(ctx) {
    const d = { tous: false, sansFonctions: false, mode: 'long', forcerChemin: false };
    let i = 0;
    for (; i < ctx.args.length; i++) {
      const a = ctx.args[i];
      if (a === '--') { i++; break; }
      if (!/^-./.test(a)) break;
      for (const l of a.slice(1)) {
        if (l === 'a') d.tous = true; else if (l === 'f') d.sansFonctions = true; else if (l === 'p') { d.mode = 'chemin'; d.forcerChemin = false; } else if (l === 'P') { d.mode = 'chemin'; d.forcerChemin = true; } else if (l === 't') { d.mode = 'mot'; d.forcerChemin = false; } else {
          ctx.err(T.erreurs.autre('type', `-${l}: invalid option`)); ctx.err('type: usage: type [-afptP] name [name ...]'); ctx.code = 2; return;
        }
      }
    }
    for (const nom of ctx.args.slice(i)) {
      if (!decrire(ctx, nom, d)) { if (d.mode === 'long') introuvable(ctx, 'type', nom); ctx.code = 1; }
    }
  }

  /** `command -v|-V [-p] nom…` (la partie qui décrit ; lancer une commande reste dans l'interpréteur). */
  function commandDecrire(ctx, noms, { verbeux, standard }) {
    const d = { tous: false, sansFonctions: false, mode: verbeux ? 'long' : 'v', forcerChemin: false, cheminDefaut: standard };
    let trouve = false; let echec = false;
    for (const nom of noms) {
      if (decrire(ctx, nom, d)) trouve = true; else { echec = true; if (verbeux) introuvable(ctx, 'command', nom); }
    }
    ctx.code = trouve ? 0 : 1;
  }

  // ------------------------------------------------------------------------------------------------- hash
  /** Les entrées de la table dans l'ordre de bash : par seau (hachage & 63), le plus récent d'abord dans un seau. */
  function entreesOrdonnees() {
    const liste = [...recherche.table.entries()].map(([nom, e], k) => ({ nom, e, seau: hachageBash(nom) & 255, k }));
    return liste.sort((a, b) => a.seau - b.seau || b.k - a.k);
  }
  function hash(ctx) {
    let reset = false; let liste = false; let supprimer = false; let afficher = false; let fixe = null; let i = 0; const args = ctx.args;
    const usage = () => { ctx.err('hash: usage: hash [-lr] [-p pathname] [-dt] [name ...]'); ctx.code = 2; };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (!/^-./.test(a)) break;
      for (let k = 1; k < a.length; k++) {
        const l = a[k];
        if (l === 'r') reset = true; else if (l === 'l') liste = true; else if (l === 'd') supprimer = true; else if (l === 't') afficher = true;
        else if (l === 'p') {
          const reste = a.slice(k + 1);
          if (reste !== '') fixe = reste; else if (args[i + 1] === undefined) { ctx.err(T.script.optionSansValeur('hash', 'p')); usage(); return; } else fixe = args[++i];
          break;
        } else { ctx.err(T.erreurs.autre('hash', `-${l}: invalid option`)); usage(); return; }
      }
    }
    const noms = args.slice(i);
    const cheminVar = o.cheminVar();
    recherche.synchroniser(cheminVar);
    if (reset) { recherche.table.clear(); }
    if (fixe !== null && noms.length === 0) { ctx.code = 1; return; }
    if (supprimer) {
      if (noms.length === 0) { ctx.code = 1; return; }
      for (const n of noms) { if (!recherche.table.delete(n)) { introuvable(ctx, 'hash', n); ctx.code = 1; } }
      return;
    }
    if (afficher) {
      if (noms.length === 0) { ctx.code = 1; return; }
      for (const n of noms) {
        const e = recherche.chercherHache(n, cheminVar);
        if (!e) { introuvable(ctx, 'hash', n); ctx.code = 1; continue; }
        ctx.out(liste ? `builtin hash -p ${guillemetsPour(e.chemin)} ${n}\n` : (noms.length > 1 ? `${n}\t${e.chemin}\n` : `${e.chemin}\n`));
      }
      return;
    }
    if (fixe !== null) { for (const n of noms) recherche.table.set(n, { chemin: fixe, systeme: false, fixe: true, hits: 0 }); return; }
    if (noms.length > 0) {
      for (const n of noms) {
        if (n.includes('/')) { recherche.table.set(n, { chemin: n, systeme: false, fixe: true, hits: 0 }); continue; }
        if (recherche.estBuiltin(n)) continue; // un builtin n'a rien à mémoriser
        const [r] = cheminVar === undefined ? [] : recherche.dansChemin(n, cheminVar);
        if (!r) { introuvable(ctx, 'hash', n); ctx.code = 1; continue; }
        recherche.table.set(n, { chemin: r.chemin, systeme: r.systeme, hits: 0 });
      }
      return;
    }
    if (reset) return;
    // sans nom : la liste
    const toutes = entreesOrdonnees();
    if (toutes.length === 0) { if (!liste) ctx.out(`${T.erreurs.autre('hash', T.script.hash.vide)}\n`); return; }
    if (liste) { for (const { nom, e } of toutes) ctx.out(`builtin hash -p ${guillemetsPour(e.chemin)} ${nom}\n`); return; }
    ctx.out(`${T.script.hash.entete}\n`);
    for (const { e } of toutes) ctx.out(`${String(e.hits).padStart(4)}\t${e.chemin}\n`);
  }
  const guillemetsPour = (v) => (/^[\w@%+=:,./-]*$/.test(v) ? v : guillemetsSimples(v));

  // ------------------------------------------------------------------------------------------------- enable
  /** `enable [-a] [-n] [-p] [-s] [-d] [-f fichier] [nom…]` */
  function enable(ctx) {
    let tous = false; let desactiver = false; let special = false; let i = 0; const args = ctx.args;
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (!/^-./.test(a)) break;
      for (const l of a.slice(1)) {
        if (l === 'a') tous = true; else if (l === 'n') desactiver = true; else if (l === 's') special = true; else if (l === 'p' || l === 'd') { /* -p : liste (par défaut) ; -d : rien à décharger */ } else if (l === 'f') { ctx.err(T.erreurs.autre('enable', 'dynamic loading not available')); ctx.code = 1; return; } else {
          ctx.err(T.erreurs.autre('enable', `-${l}: invalid option`)); ctx.err('enable: usage: enable [-a] [-dnps] [-f filename] [name ...]'); ctx.code = 2; return;
        }
      }
    }
    const noms = args.slice(i);
    if (noms.length === 0) {
      for (const n of [...BUILTINS_BASH].sort()) {
        if (special && !SPECIAUX.has(n)) continue;
        const off = desactives.has(n);
        if (tous) ctx.out(`enable ${off ? '-n ' : ''}${n}\n`);
        else if (desactiver ? off : !off) ctx.out(`enable ${off ? '-n ' : ''}${n}\n`);
      }
      return;
    }
    for (const n of noms) {
      if (!BUILTINS_BASH.has(n)) { ctx.err(T.erreurs.autre('enable', T.script.hash.pasBuiltin(n))); ctx.code = 1; continue; }
      if (desactiver) desactives.add(n); else desactives.delete(n);
    }
  }

  // ------------------------------------------------------------------------------------------------- builtin
  /** `builtin nom [args…]` : lance le builtin en ignorant fonctions et alias. */
  function builtin(ctx) {
    const args = ctx.args[0] === '--' ? ctx.args.slice(1) : ctx.args;
    if (args.length === 0) return undefined;
    const nom = args[0];
    if (!recherche.estBuiltin(nom)) { ctx.err(T.erreurs.autre('builtin', T.script.hash.pasBuiltin(nom))); ctx.code = 1; return undefined; }
    return (async () => { ctx.code = await o.lancerBuiltin(nom, args.slice(1), ctx.io); })();
  }

  // ------------------------------------------------------------------------------------------------- which
  /** `which [-a] nom…` : GNU which 2.x ; il lit PATH dans l'environnement exporté. */
  function which(ctx) {
    const noms = []; let tous = false; let fin = false;
    for (const a of ctx.args) {
      if (!fin && a === '--') { fin = true; continue; }
      if (!fin && a.startsWith('-') && a !== '-') {
        if (a === '--all') { tous = true; continue; }
        if (a === '--help') { ctx.out(AIDE_GNU.which.aide); return; }
        if (a === '--version') { ctx.out(AIDE_GNU.which.version); return; }
        if (a.startsWith('--')) { if (/^--(skip-dot|skip-tilde|show-dot|show-tilde|tty-only|read-alias|skip-alias|read-functions|skip-functions)$/.test(a) || /^--(?:a|al)$/.test(a)) { if (a.startsWith('--a')) tous = true; continue; } ctx.err(`which: unrecognized option '${a}'`); ctx.err(AIDE_GNU.which.aide.trimEnd()); ctx.code = 255; return; }
        let ok = true;
        for (const l of a.slice(1)) {
          if (l === 'a') tous = true; else if (l === 'i' || l === 'w') { /* sans effet ici */ } else if (l === 'v' || l === 'V') { ctx.out(AIDE_GNU.which.version); return; } else { ctx.err(`which: invalid option -- '${l}'`); ok = false; }
        }
        if (!ok) ctx.err(AIDE_GNU.which.aide.trimEnd());
        continue;
      }
      noms.push(a);
    }
    if (noms.length === 0) { ctx.err(AIDE_GNU.which.aide.trimEnd()); ctx.code = 255; return; }
    const chemin = o.cheminExporte();
    let manquants = 0;
    for (const nom of noms) {
      let trouves = [];
      if (nom.includes('/')) {
        const sys = recherche.programmeSysteme(nom);
        const c = o.h.chemin(nom);
        if (sys !== null || (o.h.existe(c) && o.h.type(c) !== 'dossier' && o.h.droit(c, 1))) trouves = [sys !== null ? nom : c];
        else { ctx.err(`which: no ${nom.replace(/^.*\//, '')} in (${nom.includes('/') ? (nom.replace(/\/[^/]*$/, '') || '/') : ''})`); manquants++; continue; }
      } else if (chemin !== undefined) {
        trouves = recherche.dansChemin(nom, chemin, tous).filter((r) => r.systeme || o.h.droit(o.h.chemin(r.chemin), 1))
          .map((r) => (r.chemin.startsWith('/') ? r.chemin : o.h.chemin(r.chemin)));
      }
      if (trouves.length === 0) { ctx.err(`which: no ${nom} in (${chemin ?? '(null)'})`); manquants++; continue; }
      for (const t of tous ? trouves : trouves.slice(0, 1)) ctx.out(`${t}\n`);
    }
    ctx.code = Math.min(manquants, 255);
  }

  return { decrire, type, commandDecrire, hash, enable, builtin, which };
}
