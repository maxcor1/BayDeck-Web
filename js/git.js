// Git dans le navigateur : les opérations (init, statut, ajout, commit, journal, différences, branches, fusion, étiquettes,
// configuration, dépôts distants) au-dessus de la bibliothèque isomorphic-git et du disque virtuel. Les dépôts sont de VRAIS
// dépôts (dossier .git du projet). Aucune dépendance à la page : `charger()` fournit la bibliothèque (voir git-lib.js).
//
// Réseau : clone, fetch, pull et push ne marchent QUE via un serveur relais (« proxy CORS ») que l'utilisateur configure
// lui-même : les serveurs Git n'acceptent pas les requêtes d'une page web sans lui. Aucun relais n'est défini par défaut
// et aucune donnée ne part tant que l'utilisateur n'en choisit pas un. Les jetons d'accès restent en mémoire, jamais enregistrés.

import { creerSystemeDeFichiers } from './git-fs.js';
import { diffUnifie, lignesDe, operations } from './diff.js';
import { decoder } from './texte.js';
import { ErreurPaquet, extrairePaquet, verifierPaquet } from './git-paquet.js';

/** Au-delà, la réponse d'un serveur est refusée sans être lue plus loin (le disque virtuel entier tient dans 50 Mo). */
const TAILLE_MAX_REPONSE = 128 * 1048576;
/** Même chose pour une réponse qui n'est pas un paquet (liste des branches, résultat d'un envoi). */
const TAILLE_MAX_AUTRE_REPONSE = 32 * 1048576;

/** Erreur de Git : `code` identifie le cas ; la couche de commandes écrit le message dans la langue choisie. */
export class ErreurGit extends Error {
  constructor(code, details = {}, message = code) {
    super(message);
    this.name = 'ErreurGit';
    this.code = code;
    this.details = details;
  }
}

/** Les deux colonnes d'état « index / arbre de travail » d'une ligne de `statusMatrix` ([HEAD, workdir, stage]). */
function classer(h, w, s) {
  if (h === 0 && w === 2 && s === 0) return { index: ' ', arbre: '?', genre: 'nonSuivi' };
  if (h === 0 && w === 2 && s === 2) return { index: 'A', arbre: ' ', genre: 'ajoute' };
  if (h === 0 && w === 2 && s === 3) return { index: 'A', arbre: 'M', genre: 'ajoute' };
  if (h === 0 && w === 0 && s === 3) return { index: 'A', arbre: 'D', genre: 'ajoute' };
  if (h === 1 && w === 2 && s === 1) return { index: ' ', arbre: 'M', genre: 'modifie' };
  if (h === 1 && w === 2 && s === 2) return { index: 'M', arbre: ' ', genre: 'modifie' };
  if (h === 1 && w === 2 && s === 3) return { index: 'M', arbre: 'M', genre: 'modifie' };
  if (h === 1 && w === 0 && s === 1) return { index: ' ', arbre: 'D', genre: 'supprime' };
  if (h === 1 && w === 0 && s === 0) return { index: 'D', arbre: ' ', genre: 'supprime' };
  if (h === 1 && w === 1 && s === 0) return { index: 'D', arbre: '?', genre: 'supprime' };
  if (h === 1 && w === 1 && s === 3) return { index: 'M', arbre: ' ', genre: 'modifie' };
  if (h === 1 && w === 0 && s === 3) return { index: 'M', arbre: 'D', genre: 'modifie' };
  return null;
}

// --- Dépôts d'exercice : de FAUX dépôts distants gardés dans le navigateur (dossier caché du disque virtuel). Ils servent à
// apprendre push, fetch, pull et clone sans réseau ni compte : adresse « exercice://nom ». Aucune donnée ne sort du navigateur.
export const PREFIXE_EXERCICE = 'exercice://';
export const RACINE_EXERCICE = '/.depots-exercice';
export const estExercice = (url) => typeof url === 'string' && url.startsWith(PREFIXE_EXERCICE);
function nomExercice(url) {
  const n = url.slice(PREFIXE_EXERCICE.length).replace(/\/+$/, '').replace(/\.git$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(n)) throw new ErreurGit('exerciceNomInvalide', { nom: n });
  return n;
}

/**
 * @param opts {
 *   disque, charger() : Promise<{ git, http }>,
 *   auteur() : { name, email } | null          (réglage global de l'utilisateur),
 *   definirAuteur?({ name, email }),
 *   relais() : adresse du serveur relais ('' si aucun),
 *   demanderJeton?(url) : Promise<string | null>   (la page pose la question ; le jeton n'est jamais enregistré)
 * }
 */
export function creerGit({ disque, charger, auteur = () => null, definirAuteur = () => {}, relais = () => '', definirRelais = () => {}, demanderJeton = null, delaiReseau = 60_000, plafondAutreReponse = TAILLE_MAX_AUTRE_REPONSE }) {
  const fs = creerSystemeDeFichiers(disque);
  const jetons = new Map(); // hôte → jeton, pour la session seulement

  const existe = (c) => c === '/' || disque.existe(c);

  /** Regroupe les écritures du disque (une seule notification, un seul enregistrement) pendant `f`. */
  const groupe = (f) => disque.groupe(f);

  /** Le dossier du dépôt qui contient `cwd` (on remonte jusqu'à trouver « .git »), ou null. */
  function racine(cwd) {
    let c = cwd;
    for (;;) {
      if (disque.type(`${c === '/' ? '' : c}/.git`) === 'dossier') return c;
      if (c === '/') return null;
      c = c.slice(0, c.lastIndexOf('/')) || '/';
    }
  }

  async function outils() {
    const { git, http } = await charger();
    erreurTaille = null;
    return { git, http: clientSurveille(http) };
  }

  // Un serveur qui ne répond plus ne doit pas laisser « en cours » pour toujours : sans aucun octet reçu pendant `delaiReseau`, la requête
  // est interrompue (erreur « délai »). `annulerReseau()` interrompt aussitôt toutes les requêtes en cours (Ctrl + C dans le terminal).
  const requetesEnCours = new Set();
  /** La bibliothèque avale parfois l'erreur qu'on lui lève au milieu d'une réponse (elle en invente une autre) : on garde la vraie cause ici. */
  let erreurTaille = null;
  function annulerReseau() { for (const c of requetesEnCours) c.abort(); }
  function clientSurveille(http) {
    if (!http) return http;
    return {
      async request(options) {
        const controleur = new AbortController();
        requetesEnCours.add(controleur);
        let minuterie; let delaiAtteint = false;
        const armer = () => { clearTimeout(minuterie); minuterie = setTimeout(() => { delaiAtteint = true; controleur.abort(); }, delaiReseau); };
        const fin = () => { clearTimeout(minuterie); requetesEnCours.delete(controleur); };
        const traduire = (e) => (delaiAtteint ? Object.assign(new Error('délai dépassé'), { code: 'GitDelai', secondes: Math.round(delaiReseau / 1000) }) : e);
        armer();
        let reponse;
        try { reponse = await http.request({ ...options, signal: controleur.signal }); } catch (e) { fin(); throw traduire(e); }
        armer();
        if (!reponse.body) { fin(); return reponse; }
        if (options.method === 'POST' && /git-upload-pack$/.test(String(options.url).split('?')[0])) {
          // La réponse d'un clone / fetch / pull : le paquet est vérifié AVANT d'être confié à la bibliothèque (bombes de décompression)
          try {
            const morceaux = []; let taille = 0;
            for await (const m of reponse.body) { armer(); taille += m.length; if (taille > TAILLE_MAX_REPONSE) throw new ErreurPaquet('tropGros', `réponse de plus de ${Math.round(TAILLE_MAX_REPONSE / 1048576)} Mo`); morceaux.push(m); }
            const tout = new Uint8Array(taille); let o = 0; for (const m of morceaux) { tout.set(m, o); o += m.length; }
            const paquet = extrairePaquet(tout);
            if (paquet !== null) await verifierPaquet(paquet);
            fin();
            return { ...reponse, body: (async function* rendre() { yield tout; }()) };
          } catch (e) { fin(); throw traduire(e); }
        }
        const corps = reponse.body;
        return {
          ...reponse,
          body: (async function* surveiller() {
            // Les autres réponses (liste des branches, résultat d'un push) sont petites : un flot sans fin ne doit pas remplir la mémoire
            let recu = 0;
            try {
              for await (const morceau of corps) {
                armer(); recu += morceau.length;
                if (recu > plafondAutreReponse) { controleur.abort(); throw (erreurTaille = new ErreurPaquet('tropGros', `réponse de plus de ${Math.round(plafondAutreReponse / 1048576) || '1'} Mo`)); }
                yield morceau;
              }
            } catch (e) { throw e instanceof ErreurPaquet ? e : traduire(e); } finally { fin(); }
          }()),
        };
      },
    };
  }

  async function brancheCourante(git, dir) {
    try { return (await git.currentBranch({ fs, dir, fullname: false })) ?? null; } catch { return null; }
  }

  async function aUnCommit(git, dir) {
    try { await git.resolveRef({ fs, dir, ref: 'HEAD' }); return true; } catch { return false; }
  }

  /** L'identité de l'auteur : celle du dépôt (git config), sinon celle des réglages de l'utilisateur. */
  async function identite(git, dir) {
    const nom = await git.getConfig({ fs, dir, path: 'user.name' });
    const email = await git.getConfig({ fs, dir, path: 'user.email' });
    if (nom && email) return { name: nom, email };
    const g = auteur();
    if (g?.name && g?.email) return { name: nom || g.name, email: email || g.email };
    throw new ErreurGit('auteur');
  }

  // ---------------------------------------------------------------------------------------------- dépôt
  async function init(dir) {
    const { git } = await outils();
    if (disque.type(`${dir}/.git`) === 'dossier') throw new ErreurGit('dejaDepot', { dir });
    await groupe(() => git.init({ fs, dir, defaultBranch: 'main' }));
  }

  async function statut(dir) {
    const { git } = await outils();
    const branche = await brancheCourante(git, dir);
    const matrice = await git.statusMatrix({ fs, dir });
    const fichiers = [];
    for (const [chemin, h, w, s] of matrice) {
      const c = classer(h, w, s);
      if (c) fichiers.push({ chemin, ...c });
    }
    fichiers.sort((a, b) => (a.chemin < b.chemin ? -1 : 1));
    return { branche, premierCommit: !(await aUnCommit(git, dir)), fichiers, propre: fichiers.length === 0 };
  }

  /** Ajoute à l'index. `chemins` : chemins relatifs à la racine du dépôt ; « . » = tout. Retourne les chemins ajoutés ou retirés. */
  async function ajouter(dir, chemins) {
    const { git } = await outils();
    const matrice = await git.statusMatrix({ fs, dir });
    const cibles = new Map();
    for (const brut of chemins) {
      const chemin = brut.replace(/^\.\//, '').replace(/\/+$/, '');
      const tout = chemin === '' || chemin === '.';
      const exact = matrice.filter(([f]) => tout || f === chemin || f.startsWith(`${chemin}/`));
      const present = exact.length > 0 || disque.existe(`${dir}/${chemin}`);
      if (!present) throw new ErreurGit('introuvable', { chemin: brut });
      // Un fichier explicitement nommé mais ignoré : Git refuse (comme le vrai)
      if (!tout && disque.type(`${dir}/${chemin}`) === 'fichier' && await git.isIgnored({ fs, dir, filepath: chemin })) throw new ErreurGit('ignore', { chemin: brut });
      for (const [f, h, w, s] of exact) { if (!(h === 1 && w === 1 && s === 1)) cibles.set(f, w); }
    }
    const faits = [];
    await groupe(async () => {
      for (const [f, w] of cibles) {
        if (w === 0) await git.remove({ fs, dir, filepath: f }); else await git.add({ fs, dir, filepath: f });
        faits.push(f);
      }
    });
    return faits;
  }

  /** Retire de l'index (« git restore --staged » / « git reset ») les chemins donnés (ou tout). */
  async function desindexer(dir, chemins) {
    const { git } = await outils();
    const etat = await statut(dir);
    const cibles = etat.fichiers.filter((f) => f.index !== ' ' && f.index !== '?' && (chemins.length === 0 || chemins.some((c) => c === '.' || f.chemin === c || f.chemin.startsWith(`${c.replace(/\/+$/, '')}/`))));
    if (chemins.length > 0 && !chemins.includes('.') && cibles.length === 0 && !etat.fichiers.some((f) => chemins.some((c) => f.chemin === c || f.chemin.startsWith(`${c}/`)))) throw new ErreurGit('introuvable', { chemin: chemins[0] });
    await groupe(async () => {
      for (const f of cibles) {
        if (etat.premierCommit || f.genre === 'ajoute') await git.remove({ fs, dir, filepath: f.chemin });
        else await git.resetIndex({ fs, dir, filepath: f.chemin });
      }
    });
    return cibles.map((f) => f.chemin);
  }

  async function commit(dir, message, { tout = false } = {}) {
    const { git } = await outils();
    const fusion = await etatFusion(dir);
    if (fusion) return commiterFusion(git, dir, fusion, message);
    if (!message || message.trim() === '') throw new ErreurGit('messageVide');
    if (tout) {
      const etat = await statut(dir);
      const suivis = etat.fichiers.filter((f) => f.genre !== 'nonSuivi' && f.arbre !== ' ' && f.arbre !== '?').map((f) => f.chemin);
      if (suivis.length > 0) await ajouter(dir, suivis);
    }
    const etat = await statut(dir);
    if (!etat.fichiers.some((f) => f.index !== ' ' && f.index !== '?')) throw new ErreurGit('rienACommiter', { nonIndexes: etat.fichiers.length });
    const a = await identite(git, dir);
    let oid;
    await groupe(async () => { oid = await git.commit({ fs, dir, message: message.trim(), author: a }); });
    return { oid, branche: await brancheCourante(git, dir), message: message.trim() };
  }

  async function journal(dir, { n = 20, ref = 'HEAD' } = {}) {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    const liste = await git.log({ fs, dir, ref, depth: n });
    return liste.map((c) => ({
      oid: c.oid, court: c.oid.slice(0, 7), message: c.commit.message.replace(/\n+$/, ''), titre: c.commit.message.split('\n')[0],
      auteur: c.commit.author.name, email: c.commit.author.email, date: new Date(c.commit.author.timestamp * 1000),
    }));
  }

  // ---------------------------------------------------------------------------------------------- différences
  /** Les blobs d'un arbre sous forme de Map chemin → oid, pour HEAD ou pour l'index. */
  async function oidsDe(git, dir, quoi) {
    const arbre = quoi === 'index' ? git.STAGE() : git.TREE({ ref: 'HEAD' });
    const carte = new Map();
    if (quoi === 'head' && !(await aUnCommit(git, dir))) return carte;
    await git.walk({
      fs, dir, trees: [arbre],
      map: async (chemin, [e]) => {
        if (chemin === '.' || !e) return undefined;
        if ((await e.type()) === 'blob') carte.set(chemin, await e.oid());
        return undefined;
      },
    });
    return carte;
  }

  async function texteDe(git, dir, oid) {
    const { blob } = await git.readBlob({ fs, dir, oid });
    const lu = decoder(blob, 20 * 1024 * 1024);
    return lu.binaire ? null : lu.texte;
  }

  /** Les différences : arbre de travail contre l'index (défaut), ou index contre HEAD (`indexe`). */
  async function diff(dir, { indexe = false, chemins = [] } = {}) {
    const { git } = await outils();
    const [tete, index] = [await oidsDe(git, dir, 'head'), await oidsDe(git, dir, 'index')];
    const correspond = (f) => chemins.length === 0 || chemins.some((c) => c === '.' || c === '' || f === c || f.startsWith(`${c.replace(/\/+$/, '')}/`));
    const sortie = [];
    let total = { ajouts: 0, suppressions: 0 };
    const gauche = indexe ? tete : index;
    const noms = new Set();
    if (indexe) { // index contre HEAD : les fichiers dont l'empreinte diffère
      for (const f of new Set([...tete.keys(), ...index.keys()])) if (tete.get(f) !== index.get(f)) noms.add(f);
    } else { // arbre de travail contre index : les fichiers modifiés ou supprimés (jamais les non suivis)
      const etat = await statut(dir);
      for (const f of etat.fichiers) if (f.arbre === 'M' || f.arbre === 'D') noms.add(f.chemin);
    }
    for (const f of [...noms].sort()) {
      if (!correspond(f)) continue;
      let ancien = null; let nouveau = null;
      if (gauche.has(f)) { ancien = await texteDe(git, dir, gauche.get(f)); if (ancien === null) { sortie.push({ chemin: f, binaire: true }); continue; } }
      if (indexe) {
        if (index.has(f)) { nouveau = await texteDe(git, dir, index.get(f)); if (nouveau === null) { sortie.push({ chemin: f, binaire: true }); continue; } }
      } else if (disque.type(`${dir}/${f}`) === 'fichier') {
        const lu = decoder(disque.lire(`${dir}/${f}`), 20 * 1024 * 1024);
        if (lu.binaire) { sortie.push({ chemin: f, binaire: true }); continue; }
        nouveau = lu.texte;
      }
      if (ancien === null && nouveau === null) continue;
      if (!indexe && ancien === null) continue; // fichier non suivi : « git diff » ne le montre pas
      const d = diffUnifie(ancien ?? '', nouveau ?? '', { nomA: f, nomB: f, existeA: ancien !== null, existeB: nouveau !== null });
      if (d.texte === '') continue;
      sortie.push({ chemin: f, nouveau: ancien === null, supprime: nouveau === null, texte: d.texte, ajouts: d.ajouts, suppressions: d.suppressions });
      total = { ajouts: total.ajouts + d.ajouts, suppressions: total.suppressions + d.suppressions };
    }
    return { fichiers: sortie, ...total };
  }

  // ---------------------------------------------------------------------------------------------- branches
  async function branches(dir) {
    const { git } = await outils();
    return { courante: await brancheCourante(git, dir), liste: (await git.listBranches({ fs, dir })).sort() };
  }

  async function creerBranche(dir, nom, { basculer = false } = {}) {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    if ((await git.listBranches({ fs, dir })).includes(nom)) throw new ErreurGit('brancheExiste', { nom });
    try { await groupe(() => git.branch({ fs, dir, ref: nom, checkout: basculer })); } catch (e) { if (e?.code === 'InvalidRefNameError') throw new ErreurGit('nomInvalide', { nom }); throw e; }
  }

  async function basculer(dir, nom) {
    const { git } = await outils();
    if (!(await git.listBranches({ fs, dir })).includes(nom)) throw new ErreurGit('brancheInconnue', { nom });
    try { await groupe(() => git.checkout({ fs, dir, ref: nom })); } catch (e) {
      if (e?.code === 'CheckoutConflictError') throw new ErreurGit('conflitBascule', { fichiers: e.data?.filepaths ?? [] });
      throw e;
    }
  }

  async function supprimerBranche(dir, nom) {
    const { git } = await outils();
    if (nom === await brancheCourante(git, dir)) throw new ErreurGit('brancheCourante', { nom });
    if (!(await git.listBranches({ fs, dir })).includes(nom)) throw new ErreurGit('brancheInconnue', { nom });
    await groupe(() => git.deleteBranch({ fs, dir, ref: nom }));
  }

  /** Restaure des fichiers à leur état du dernier commit (efface les modifications non indexées). */
  async function restaurer(dir, chemins) {
    const { git } = await outils();
    if (chemins.length === 0) throw new ErreurGit('cheminsManquants');
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    const etat = await statut(dir);
    const suivis = new Set((await git.listFiles({ fs, dir, ref: 'HEAD' })));
    const cibles = [];
    for (const c of chemins) {
      const base = c.replace(/^\.\//, '').replace(/\/+$/, '');
      const trouves = base === '' || base === '.' ? [...suivis] : [...suivis].filter((f) => f === base || f.startsWith(`${base}/`));
      if (trouves.length === 0) throw new ErreurGit('introuvable', { chemin: c });
      cibles.push(...trouves);
    }
    const modifies = new Set(etat.fichiers.filter((f) => f.arbre === 'M' || f.arbre === 'D').map((f) => f.chemin));
    const aRestaurer = [...new Set(cibles)].filter((f) => modifies.has(f));
    if (aRestaurer.length > 0) await groupe(() => git.checkout({ fs, dir, ref: 'HEAD', filepaths: aRestaurer, force: true, noUpdateHead: true }));
    return aRestaurer;
  }

  /** `reset --hard` : tout remettre comme au dernier commit (les fichiers non suivis restent). */
  async function reinitialiserTout(dir) {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    const etat = await statut(dir);
    await groupe(async () => {
      for (const f of etat.fichiers) {
        if (f.genre === 'ajoute') { await git.remove({ fs, dir, filepath: f.chemin }); if (disque.existe(`${dir}/${f.chemin}`)) await disque.supprimer(`${dir}/${f.chemin}`); }
      }
      const branche = await brancheCourante(git, dir);
      await git.checkout({ fs, dir, ref: branche ?? 'HEAD', force: true });
    });
    return etat.fichiers.filter((f) => f.genre !== 'nonSuivi').map((f) => f.chemin);
  }

  async function supprimerFichier(dir, chemin, { gardeLeFichier = false } = {}) {
    const { git } = await outils();
    const c = chemin.replace(/^\.\//, '');
    const suivis = new Set(await git.listFiles({ fs, dir }));
    if (!suivis.has(c)) throw new ErreurGit('nonSuivi', { chemin });
    await groupe(async () => {
      await git.remove({ fs, dir, filepath: c });
      if (!gardeLeFichier && disque.type(`${dir}/${c}`) === 'fichier') await disque.supprimer(`${dir}/${c}`);
    });
  }

  async function fusionner(dir, theirs) {
    const { git } = await outils();
    const nous = await brancheCourante(git, dir);
    if (!nous) throw new ErreurGit('tetePerdue');
    if (!(await git.listBranches({ fs, dir })).includes(theirs)) throw new ErreurGit('brancheInconnue', { nom: theirs });
    if (nous === theirs) throw new ErreurGit('fusionSoi', { nom: theirs });
    if (await etatFusion(dir)) throw new ErreurGit('fusionEnCours');
    const etat = await statut(dir);
    if (etat.fichiers.some((f) => f.genre !== 'nonSuivi')) throw new ErreurGit('modificationsEnCours');
    const a = await identite(git, dir);
    let resultat;
    try {
      await groupe(async () => {
        resultat = await git.merge({ fs, dir, ours: nous, theirs, author: a, message: `Merge branch '${theirs}' into ${nous}`, abortOnConflict: false });
        await git.checkout({ fs, dir, ref: nous, force: true });
      });
    } catch (e) {
      // Conflit : la fusion reste « en cours » (marques dans les fichiers) ; elle se termine dans la fenêtre Git.
      await garderFusion(git, dir, e, nous, `refs/heads/${theirs}`, `Merge branch '${theirs}' into ${nous}`);
    }
    return { dejaFusionnee: Boolean(resultat?.alreadyMerged), avanceRapide: Boolean(resultat?.fastForward), oid: resultat?.oid };
  }

  // ---------------------------------------------------------------------------------------------- historique : revenir, annuler
  /** Les fichiers d'un commit : Map chemin → empreinte du contenu. */
  async function arbreDe(git, dir, oid) {
    const carte = new Map();
    await git.walk({
      fs, dir, trees: [git.TREE({ ref: oid })],
      map: async (chemin, [e]) => {
        if (chemin === '.' || !e) return undefined;
        if ((await e.type()) === 'blob') carte.set(chemin, await e.oid());
        return undefined;
      },
    });
    return carte;
  }

  async function exigerPropre(dir) {
    const etat = await statut(dir);
    if (etat.fichiers.some((f) => f.genre !== 'nonSuivi')) throw new ErreurGit('modificationsEnCours');
  }

  /** Écrit (ou supprime) des fichiers pour qu'ils ressemblent à `cible`, puis fait un commit. Ne touche jamais un fichier non suivi. */
  async function appliquerEtCommiter(git, dir, actuel, cible, changes, message) {
    for (const f of changes) {
      if (!actuel.has(f) && disque.existe(`${dir}/${f}`)) throw new ErreurGit('modificationsEnCours');
    }
    const a = await identite(git, dir);
    let oid;
    await groupe(async () => {
      for (const f of changes) {
        if (cible.has(f)) {
          const { blob } = await git.readBlob({ fs, dir, oid: cible.get(f) });
          await disque.ecrire(`${dir}/${f}`, blob);
          await git.add({ fs, dir, filepath: f });
        } else {
          await git.remove({ fs, dir, filepath: f });
          if (disque.type(`${dir}/${f}`) === 'fichier') await disque.supprimer(`${dir}/${f}`);
        }
      }
      oid = await git.commit({ fs, dir, message, author: a });
    });
    return { oid, message };
  }

  /** Remet tous les fichiers comme à un ancien commit, PAR UN NOUVEAU COMMIT : l'historique n'est pas effacé. */
  async function revenirAEtat(dir, oid) {
    const { git } = await outils();
    await exigerPropre(dir);
    let cible;
    try { cible = await arbreDe(git, dir, oid); } catch { throw new ErreurGit('commitInconnu'); }
    const actuel = await oidsDe(git, dir, 'head');
    const changes = [...new Set([...actuel.keys(), ...cible.keys()])].filter((f) => actuel.get(f) !== cible.get(f));
    if (changes.length === 0) throw new ErreurGit('rienACommiter', { nonIndexes: 0 });
    return appliquerEtCommiter(git, dir, actuel, cible, changes, `Revenir à l'état ${oid.slice(0, 7)}`);
  }

  /** Défait ce seul commit par un nouveau commit. Refuse (sans rien changer) si un fichier concerné a changé depuis. */
  async function annulerCommit(dir, oid) {
    const { git } = await outils();
    await exigerPropre(dir);
    let c;
    try { [c] = await git.log({ fs, dir, ref: oid, depth: 1 }); } catch { throw new ErreurGit('commitInconnu'); }
    if (!c || c.commit.parent.length > 1) throw new ErreurGit('annulationImpossible', { fichiers: [] });
    const apres = await arbreDe(git, dir, oid);
    const avant = c.commit.parent.length === 1 ? await arbreDe(git, dir, c.commit.parent[0]) : new Map();
    const actuel = await oidsDe(git, dir, 'head');
    const changes = [...new Set([...avant.keys(), ...apres.keys()])].filter((f) => avant.get(f) !== apres.get(f));
    const conflits = changes.filter((f) => actuel.get(f) !== apres.get(f));
    if (conflits.length > 0) throw new ErreurGit('annulationImpossible', { fichiers: conflits });
    if (changes.length === 0) throw new ErreurGit('rienACommiter', { nonIndexes: 0 });
    return appliquerEtCommiter(git, dir, actuel, avant, changes, `Revert "${c.commit.message.split('\n')[0]}"`);
  }

  // ---------------------------------------------------------------------------------------------- .gitignore et suppression du dépôt
  const MODELE_GITIGNORE = '# Fichiers que Git ne doit jamais suivre\nnode_modules/\ndist/\nbuild/\n.env\n.DS_Store\n*.log\n';
  /** Ajoute un .gitignore de départ s'il n'y en a pas (un .gitignore existant n'est jamais modifié). Retourne true si ajouté. */
  async function ajouterGitignore(dir) {
    if (disque.existe(`${dir}/.gitignore`)) return false;
    await disque.ecrire(`${dir}/.gitignore`, new TextEncoder().encode(MODELE_GITIGNORE));
    return true;
  }
  const aGitignore = (dir) => disque.existe(`${dir}/.gitignore`);

  /** Retire l'historique, les branches et les destinations ; les fichiers de travail ne sont pas touchés. */
  async function supprimerDepot(dir) {
    if (disque.type(`${dir}/.git`) !== 'dossier') throw new ErreurGit('pasDepot', { dir });
    await groupe(() => disque.supprimer(`${dir}/.git`));
  }

  // ---------------------------------------------------------------------------------------------- étiquettes, config, distants
  async function etiquettes(dir) { const { git } = await outils(); return (await git.listTags({ fs, dir })).sort(); }
  async function creerEtiquette(dir, nom) {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    if ((await git.listTags({ fs, dir })).includes(nom)) throw new ErreurGit('etiquetteExiste', { nom });
    await groupe(() => git.tag({ fs, dir, ref: nom }));
  }
  async function supprimerEtiquette(dir, nom) {
    const { git } = await outils();
    if (!(await git.listTags({ fs, dir })).includes(nom)) throw new ErreurGit('etiquetteInconnue', { nom });
    await groupe(() => git.deleteTag({ fs, dir, ref: nom }));
  }

  async function lireConfig(dir, cle, { global = false } = {}) {
    if (global) { const a = auteur() ?? {}; return cle === 'user.name' ? a.name : cle === 'user.email' ? a.email : cle === 'baydeck.relay' ? relais() : undefined; }
    const { git } = await outils();
    return git.getConfig({ fs, dir, path: cle });
  }
  async function ecrireConfig(dir, cle, valeur, { global = false } = {}) {
    if (global) {
      if (cle === 'baydeck.relay') {
        if (valeur !== '' && !/^https?:\/\/[^\s]{1,500}$/.test(valeur)) throw new ErreurGit('configGlobale', { cle: `${cle} (adresse web du relais)` });
        definirRelais(valeur);
        return;
      }
      if (cle !== 'user.name' && cle !== 'user.email') throw new ErreurGit('configGlobale', { cle });
      const a = auteur() ?? {};
      definirAuteur({ name: cle === 'user.name' ? valeur : a.name ?? '', email: cle === 'user.email' ? valeur : a.email ?? '' });
      return;
    }
    const { git } = await outils();
    await groupe(() => git.setConfig({ fs, dir, path: cle, value: valeur }));
  }
  async function toutesLesConfig(dir) {
    const { git } = await outils();
    const sortie = [];
    for (const cle of ['user.name', 'user.email']) { const v = await git.getConfig({ fs, dir, path: cle }); if (v) sortie.push([cle, v]); }
    for (const r of await git.listRemotes({ fs, dir })) sortie.push([`remote.${r.remote}.url`, r.url]);
    return sortie;
  }

  async function distants(dir) { const { git } = await outils(); return git.listRemotes({ fs, dir }); }
  async function ajouterDistant(dir, nom, url) {
    const { git } = await outils();
    if ((await git.listRemotes({ fs, dir })).some((r) => r.remote === nom)) throw new ErreurGit('distantExiste', { nom });
    await groupe(() => git.addRemote({ fs, dir, remote: nom, url }));
  }
  async function supprimerDistant(dir, nom) {
    const { git } = await outils();
    if (!(await git.listRemotes({ fs, dir })).some((r) => r.remote === nom)) throw new ErreurGit('distantInconnu', { nom });
    await groupe(() => git.deleteRemote({ fs, dir, remote: nom }));
  }

  // ---------------------------------------------------------------------------------------------- fusion en cours (conflits)
  // Quand une fusion (récupérer) rencontre un conflit, les fichiers contiennent des marques « <<<<<<< ======= >>>>>>> » et un
  // fichier .git/MERGE_HEAD garde l'autre branche (comme le vrai Git) : l'utilisateur choisit une version, corrige à la main,
  // puis fait le commit de fusion (deux parents). « Annuler la fusion » remet tout comme avant.
  const aMarques = (texte) => /^<{7} /m.test(texte) && /^>{7} /m.test(texte);
  const FUSION_TETE = (dir) => `${dir}/.git/MERGE_HEAD`;
  const FUSION_MSG = (dir) => `${dir}/.git/MERGE_MSG`;

  async function etatFusion(dir) {
    if (!disque.existe(FUSION_TETE(dir))) return null;
    const theirs = disque.lireTexte(FUSION_TETE(dir)).trim();
    const message = disque.existe(FUSION_MSG(dir)) ? disque.lireTexte(FUSION_MSG(dir)).trim() : '';
    const conflits = [];
    const etat = await statut(dir);
    for (const f of etat.fichiers) {
      if (f.genre === 'nonSuivi' || disque.type(`${dir}/${f.chemin}`) !== 'fichier') continue;
      const lu = decoder(disque.lire(`${dir}/${f.chemin}`), 5 * 1024 * 1024);
      if (!lu.binaire && aMarques(lu.texte)) conflits.push(f.chemin);
    }
    return { theirs, message, conflits };
  }

  async function nettoyerFusion(dir) {
    for (const f of [FUSION_TETE(dir), FUSION_MSG(dir)]) if (disque.existe(f)) await disque.supprimer(f);
  }

  /** Une fusion a rencontré des conflits : on garde l'état « fusion en cours » (ou on remet tout si on ne sait pas le gérer). */
  async function garderFusion(git, dir, e, brancheNous, theirsRef, message) {
    if (e?.code !== 'MergeConflictError') throw e;
    const d = e.data ?? {};
    if ((d.bothModified?.length ?? 0) === 0 || (d.deleteByUs?.length ?? 0) + (d.deleteByTheirs?.length ?? 0) > 0) {
      await groupe(async () => { await git.checkout({ fs, dir, ref: brancheNous, force: true }); });
      throw new ErreurGit('conflitFusion', { fichiers: d.filepaths ?? [] });
    }
    const theirs = await git.resolveRef({ fs, dir, ref: theirsRef });
    await groupe(async () => {
      await disque.ecrire(FUSION_TETE(dir), new TextEncoder().encode(`${theirs}\n`));
      await disque.ecrire(FUSION_MSG(dir), new TextEncoder().encode(`${message}\n`));
    });
    throw new ErreurGit('conflitFusionEnCours', { fichiers: d.bothModified });
  }

  async function commiterFusion(git, dir, fusion, message) {
    if (fusion.conflits.length > 0) throw new ErreurGit('conflitsRestants', { fichiers: fusion.conflits });
    const a = await identite(git, dir);
    const etat = await statut(dir);
    const aAjouter = etat.fichiers.filter((f) => f.genre !== 'nonSuivi').map((f) => f.chemin);
    if (aAjouter.length > 0) await ajouter(dir, aAjouter);
    const tete = await git.resolveRef({ fs, dir, ref: 'HEAD' });
    const texte = message && message.trim() !== '' ? message.trim() : (fusion.message || 'Merge');
    let oid;
    await groupe(async () => {
      oid = await git.commit({ fs, dir, message: texte, author: a, parent: [tete, fusion.theirs] });
      await nettoyerFusion(dir);
    });
    return { oid, branche: await brancheCourante(git, dir), message: texte };
  }

  /** Garder ma version ('moi') ou prendre l'autre ('autre') d'un fichier en conflit. */
  async function resoudreConflit(dir, chemin, cote) {
    const { git } = await outils();
    const fusion = await etatFusion(dir);
    if (!fusion) throw new ErreurGit('pasDeFusion');
    if (!fusion.conflits.includes(chemin)) throw new ErreurGit('introuvable', { chemin });
    const oid = cote === 'moi' ? await git.resolveRef({ fs, dir, ref: 'HEAD' }) : fusion.theirs;
    await groupe(async () => {
      try {
        const { blob } = await git.readBlob({ fs, dir, oid, filepath: chemin });
        await disque.ecrire(`${dir}/${chemin}`, blob);
      } catch (e) {
        if (e?.code !== 'NotFoundError') throw e;
        await disque.supprimer(`${dir}/${chemin}`);
      }
    });
  }

  /** « Je l'ai corrigé à la main » : vérifie qu'il ne reste aucune marque de conflit dans le fichier. */
  async function verifierCorrige(dir, chemin) {
    if (!disque.existe(`${dir}/${chemin}`)) return;
    const lu = decoder(disque.lire(`${dir}/${chemin}`), 5 * 1024 * 1024);
    if (!lu.binaire && aMarques(lu.texte)) throw new ErreurGit('marquesRestantes', { chemin });
  }

  async function annulerFusion(dir) {
    const { git } = await outils();
    if (!(await etatFusion(dir))) throw new ErreurGit('pasDeFusion');
    const branche = await brancheCourante(git, dir);
    await groupe(async () => {
      await git.checkout({ fs, dir, ref: branche ?? 'HEAD', force: true });
      await nettoyerFusion(dir);
    });
  }

  // ---------------------------------------------------------------------------------------------- mises de côté (stash)
  // Rangées dans .git/baydeck-stash.json (le vrai Git ne les voit pas) : les fichiers modifiés, supprimés ou nouveaux.
  const FICHIER_STASH = (dir) => `${dir}/.git/baydeck-stash.json`;
  const versBase64 = (octets) => { let t = ''; for (let i = 0; i < octets.length; i += 0x8000) t += String.fromCharCode(...octets.subarray(i, i + 0x8000)); return btoa(t); };
  const depuisBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const lireStash = (dir) => { try { return JSON.parse(disque.lireTexte(FICHIER_STASH(dir))); } catch { return []; } };
  const ecrireStash = (dir, liste) => disque.ecrire(FICHIER_STASH(dir), new TextEncoder().encode(JSON.stringify(liste)));

  function misesDeCote(dir) {
    return lireStash(dir).map((e, i) => ({ index: i, message: e.message, date: new Date(e.date), branche: e.branche, fichiers: e.fichiers.map((f) => f.chemin) }));
  }

  async function mettreDeCote(dir, message = '') {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    if (await etatFusion(dir)) throw new ErreurGit('fusionEnCours');
    const etat = await statut(dir);
    if (etat.fichiers.length === 0) throw new ErreurGit('rienAMettreDeCote');
    const fichiers = etat.fichiers.map((f) => ({
      chemin: f.chemin, genre: f.genre,
      contenu: disque.type(`${dir}/${f.chemin}`) === 'fichier' ? versBase64(disque.lire(`${dir}/${f.chemin}`)) : null,
    }));
    const branche = await brancheCourante(git, dir);
    const liste = lireStash(dir);
    liste.unshift({ message: message.trim() || `WIP on ${branche ?? 'HEAD'}`, date: Date.now(), branche, fichiers });
    await groupe(async () => {
      await ecrireStash(dir, liste);
      await reinitialiserTout(dir);
      for (const f of etat.fichiers) if (f.genre === 'nonSuivi' && disque.type(`${dir}/${f.chemin}`) === 'fichier') await disque.supprimer(`${dir}/${f.chemin}`);
    });
    return fichiers.length;
  }

  async function reprendreMiseDeCote(dir, index) {
    await outils();
    const liste = lireStash(dir);
    const e = liste[index];
    if (!e) throw new ErreurGit('miseDeCoteInconnue');
    const etat = await statut(dir);
    if (etat.fichiers.length > 0) throw new ErreurGit('modificationsEnCours');
    await groupe(async () => {
      for (const f of e.fichiers) {
        if (f.contenu === null) { if (disque.type(`${dir}/${f.chemin}`) === 'fichier') await disque.supprimer(`${dir}/${f.chemin}`); } else await disque.ecrire(`${dir}/${f.chemin}`, depuisBase64(f.contenu));
      }
      liste.splice(index, 1);
      await ecrireStash(dir, liste);
    });
    return e.fichiers.length;
  }

  async function supprimerMiseDeCote(dir, index) {
    const liste = lireStash(dir);
    if (!liste[index]) throw new ErreurGit('miseDeCoteInconnue');
    liste.splice(index, 1);
    await groupe(() => ecrireStash(dir, liste));
  }

  // ---------------------------------------------------------------------------------------------- qui a écrit chaque ligne (blame)
  /** Pour chaque ligne du fichier tel qu'il est maintenant : le commit qui l'a écrite (oid null : pas encore commitée). */
  async function blame(dir, chemin) {
    const { git } = await outils();
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    if (disque.type(`${dir}/${chemin}`) !== 'fichier') throw new ErreurGit('introuvable', { chemin });
    const lu = decoder(disque.lire(`${dir}/${chemin}`), 5 * 1024 * 1024);
    if (lu.binaire) throw new ErreurGit('fichierBinaire', { chemin });
    const versionA = async (oid) => {
      try { const { blob } = await git.readBlob({ fs, dir, oid, filepath: chemin }); const t = decoder(blob, 5 * 1024 * 1024); return t.binaire ? null : lignesDe(t.texte).lignes; } catch { return null; }
    };
    const actuel = lignesDe(lu.texte).lignes;
    const auteur$ = new Array(actuel.length).fill(null);
    // `suivi[k]` : l'indice dans la version examinée de la ligne k du fichier actuel (null : déjà attribuée)
    let suivi = actuel.map((_, k) => k);
    let oid = await git.resolveRef({ fs, dir, ref: 'HEAD' });
    let version = await versionA(oid);
    if (version === null) { return actuel.map((texte, k) => ({ ligne: k + 1, texte, oid: null })); }
    // 1) le fichier actuel contre la version du dernier commit : les lignes changées ne sont pas encore commitées
    const ops0 = operations(version, actuel);
    if (ops0 === null) return actuel.map((texte, k) => ({ ligne: k + 1, texte, oid: null }));
    const versHead = new Array(actuel.length).fill(null);
    for (const o of ops0) if (o.t === '=') versHead[o.j] = o.i;
    suivi = versHead;
    for (let pas = 0; pas < 500 && suivi.some((x) => x !== null); pas++) {
      const { commit } = await git.readCommit({ fs, dir, oid });
      const parent = commit.parent[0];
      const avant = parent ? await versionA(parent) : null;
      const ops = operations(avant ?? [], version);
      if (ops === null) { // trop différent : tout ce qui reste est attribué à ce commit
        suivi.forEach((x, k) => { if (x !== null) { auteur$[k] = oid; suivi[k] = null; } });
        break;
      }
      const versParent = new Map();
      for (const o of ops) if (o.t === '=') versParent.set(o.j, o.i);
      suivi = suivi.map((x, k) => {
        if (x === null) return null;
        if (versParent.has(x)) return versParent.get(x);
        auteur$[k] = oid; // ligne ajoutée par ce commit
        return null;
      });
      if (!parent || avant === null) { suivi.forEach((x, k) => { if (x !== null) { auteur$[k] = oid; suivi[k] = null; } }); break; }
      oid = parent; version = avant;
    }
    const infos = new Map();
    const resultat = [];
    for (let k = 0; k < actuel.length; k++) {
      const o = auteur$[k];
      if (o !== null && !infos.has(o)) {
        const { commit } = await git.readCommit({ fs, dir, oid: o });
        infos.set(o, { oid: o, court: o.slice(0, 7), auteur: commit.author.name, date: new Date(commit.author.timestamp * 1000), titre: commit.message.split('\n')[0] });
      }
      resultat.push({ ligne: k + 1, texte: actuel[k], ...(o === null ? { oid: null } : infos.get(o)) });
    }
    return resultat;
  }

  // ---------------------------------------------------------------------------------------------- dépôts d'exercice (faux distants)
  const gitdirLocal = (dir) => `${dir}/.git`;
  const gitdirExercice = (url) => `${RACINE_EXERCICE}/${nomExercice(url)}.git`;

  /** Les noms des dépôts d'exercice qui existent. */
  function exercices() {
    if (disque.type(RACINE_EXERCICE) !== 'dossier') return [];
    return disque.lister(RACINE_EXERCICE).filter((n) => n.type === 'dossier' && n.nom.endsWith('.git')).map((n) => n.nom.slice(0, -4)).sort();
  }

  /** Crée un dépôt d'exercice vide ; retourne son adresse. */
  async function creerExercice(nom) {
    const { git } = await outils();
    const url = `${PREFIXE_EXERCICE}${nom}`;
    const gitdir = gitdirExercice(url);
    if (disque.existe(gitdir)) throw new ErreurGit('exerciceExiste', { nom });
    await groupe(async () => { await disque.creerDossier(RACINE_EXERCICE).catch(() => {}); await git.init({ fs, gitdir, bare: true, defaultBranch: 'main' }); });
    return url;
  }

  function ouvrirExercice(url) {
    const gitdir = gitdirExercice(url);
    if (disque.type(gitdir) !== 'dossier') throw new ErreurGit('depotIntrouvable', { url });
    return gitdir;
  }

  /** Copie d'un dépôt à l'autre les objets (commits, dossiers, fichiers) atteignables depuis `racines` qui manquent à l'arrivée. */
  async function copierObjets(git, depuis, vers, racines) {
    const vus = new Set();
    const pile = [...racines];
    const possede = async (oid) => { try { await git.readObject({ fs, gitdir: vers, oid, format: 'deflated' }); return true; } catch { return false; } };
    while (pile.length > 0) {
      const oid = pile.pop();
      if (vus.has(oid)) continue;
      vus.add(oid);
      if (await possede(oid)) continue; // un objet déjà là a déjà tout ce qu'il contient
      const { type, object } = await git.readObject({ fs, gitdir: depuis, oid, format: 'content' });
      await git.writeObject({ fs, gitdir: vers, type, object, format: 'content' });
      if (type === 'commit') {
        const { commit } = await git.readCommit({ fs, gitdir: depuis, oid });
        pile.push(commit.tree, ...commit.parent);
      } else if (type === 'tree') {
        const { tree } = await git.readTree({ fs, gitdir: depuis, oid });
        for (const e of tree) if (e.type !== 'commit') pile.push(e.oid);
      }
    }
  }

  const refOuNull = async (git, gitdir, ref) => { try { return await git.resolveRef({ fs, gitdir, ref }); } catch { return null; } };

  async function pousserExercice(git, dir, remote, url) {
    const branche = await brancheCourante(git, dir);
    if (!branche) throw new ErreurGit('tetePerdue');
    const arrivee = ouvrirExercice(url);
    const local = gitdirLocal(dir);
    const nous = await refOuNull(git, local, `refs/heads/${branche}`);
    if (!nous) throw new ErreurGit('aucunCommit');
    const leur = await refOuNull(git, arrivee, `refs/heads/${branche}`);
    if (leur === nous) return { rien: true, branche };
    if (leur !== null) {
      let avance = false;
      try { avance = await git.isDescendent({ fs, gitdir: local, oid: nous, ancestor: leur, depth: -1 }); } catch { avance = false; }
      if (!avance) throw new ErreurGit('pushRefuse', { raison: 'non-fast-forward' });
    }
    await groupe(async () => {
      await copierObjets(git, local, arrivee, [nous]);
      await git.writeRef({ fs, gitdir: arrivee, ref: `refs/heads/${branche}`, value: nous, force: true });
      await git.writeRef({ fs, gitdir: local, ref: `refs/remotes/${remote}/${branche}`, value: nous, force: true });
    });
    return { rien: false, branche };
  }

  async function recupererExercice(git, dir, remote, url) {
    const depuis = ouvrirExercice(url);
    const local = gitdirLocal(dir);
    const branches = await git.listBranches({ fs, gitdir: depuis });
    await groupe(async () => {
      for (const b of branches) {
        const oid = await git.resolveRef({ fs, gitdir: depuis, ref: `refs/heads/${b}` });
        await copierObjets(git, depuis, local, [oid]);
        await git.writeRef({ fs, gitdir: local, ref: `refs/remotes/${remote}/${b}`, value: oid, force: true });
      }
    });
    return branches;
  }

  async function tirerExercice(git, dir, remote, url) {
    const a = await identite(git, dir);
    const branche = await brancheCourante(git, dir);
    if (!branche) throw new ErreurGit('tetePerdue');
    if (await etatFusion(dir)) throw new ErreurGit('fusionEnCours');
    const etat = await statut(dir);
    if (etat.fichiers.some((f) => f.genre !== 'nonSuivi')) throw new ErreurGit('modificationsEnCours');
    await recupererExercice(git, dir, remote, url);
    const local = gitdirLocal(dir);
    const leur = await refOuNull(git, local, `refs/remotes/${remote}/${branche}`);
    if (!leur) throw new ErreurGit('aucuneBrancheDistante', { nom: branche });
    const nous = await refOuNull(git, local, `refs/heads/${branche}`);
    try {
      await groupe(async () => {
        if (nous === null) {
          await git.writeRef({ fs, gitdir: local, ref: `refs/heads/${branche}`, value: leur, force: true });
        } else {
          await git.merge({ fs, dir, ours: branche, theirs: `refs/remotes/${remote}/${branche}`, author: a, message: `Merge ${remote}/${branche} into ${branche}`, abortOnConflict: false });
        }
        await git.checkout({ fs, dir, ref: branche, force: true });
      });
    } catch (e) {
      await garderFusion(git, dir, e, branche, `refs/remotes/${remote}/${branche}`, `Merge ${remote}/${branche} into ${branche}`);
    }
  }

  async function clonerExercice(git, url, dir) {
    const depuis = ouvrirExercice(url);
    const branches = await git.listBranches({ fs, gitdir: depuis });
    await groupe(async () => {
      await disque.creerDossier(dir).catch(() => {});
      await git.init({ fs, dir, defaultBranch: 'main' });
      await git.addRemote({ fs, dir, remote: 'origin', url });
      if (branches.length === 0) return; // dépôt vide : comme le vrai Git, on obtient un dépôt vide relié à son origine
      const choisie = branches.includes('main') ? 'main' : branches[0];
      await recupererExercice(git, dir, 'origin', url);
      const oid = await git.resolveRef({ fs, gitdir: gitdirLocal(dir), ref: `refs/remotes/origin/${choisie}` });
      await git.writeRef({ fs, gitdir: gitdirLocal(dir), ref: `refs/heads/${choisie}`, value: oid, force: true });
      await git.writeRef({ fs, gitdir: gitdirLocal(dir), ref: 'HEAD', value: `refs/heads/${choisie}`, symbolic: true, force: true });
      await git.checkout({ fs, dir, ref: choisie, force: true });
    });
  }

  /** Où en est la branche courante par rapport à sa destination : commits à envoyer et commits à récupérer. */
  async function ecart(dir) {
    const { git } = await outils();
    const distantsListe = await git.listRemotes({ fs, dir });
    if (distantsListe.length === 0) return { distant: null };
    const r = distantsListe.find((x) => x.remote === 'origin') ?? distantsListe[0];
    const branche = await brancheCourante(git, dir);
    const local = gitdirLocal(dir);
    const nous = branche ? await refOuNull(git, local, `refs/heads/${branche}`) : null;
    const leur = branche ? await refOuNull(git, local, `refs/remotes/${r.remote}/${branche}`) : null;
    const oids = async (ref) => { try { return (await git.log({ fs, gitdir: local, ref, depth: 500 })).map((c) => c.oid); } catch { return []; } };
    const [aNous, aLeur] = [nous ? await oids(nous) : [], leur ? await oids(leur) : []];
    const setLeur = new Set(aLeur); const setNous = new Set(aNous);
    return { distant: r.remote, url: r.url, aEnvoyer: aNous.filter((o) => !setLeur.has(o)).length, aRecuperer: aLeur.filter((o) => !setNous.has(o)).length, suivie: leur !== null };
  }

  // ---------------------------------------------------------------------------------------------- réseau (via le relais)
  function verifierRelais(url) {
    const r = relais();
    if (/^file:|^\//.test(url)) return '';
    if (!r) throw new ErreurGit('relais');
    return r;
  }

  /** Les identifiants pour un serveur : le jeton est demandé à l'utilisateur la première fois, gardé en mémoire seulement. */
  function authentification(url, progres) {
    const hote = (() => { try { return new URL(url).host; } catch { return url; } })();
    return {
      onAuth: async () => {
        let jeton = jetons.get(hote);
        if (jeton === undefined) {
          jeton = demanderJeton ? await demanderJeton(url) : null;
          if (!jeton) return { cancel: true };
          jetons.set(hote, jeton);
        }
        if (/gitlab/i.test(hote)) return { username: 'oauth2', password: jeton };
        if (/bitbucket/i.test(hote)) return { username: 'x-token-auth', password: jeton };
        return { username: jeton, password: 'x-oauth-basic' };
      },
      onAuthFailure: () => { jetons.delete(hote); return { cancel: true }; },
      onProgress: progres ? (e) => progres(e) : undefined,
    };
  }

  /** Les erreurs réseau de la bibliothèque, ramenées à quelques cas que l'on sait expliquer. */
  function traduireReseau(e, url) {
    if (erreurTaille !== null) { e = erreurTaille; erreurTaille = null; }
    let code = e?.code;
    if (e instanceof ErreurGit) return e;
    // Plusieurs fichiers refusés à la fois : on explique le premier (le texte anglais de la bibliothèque n'aide pas)
    if (code === 'MultipleGitError' && Array.isArray(e.errors) && e.errors.length > 0) {
      const premier = e.errors.find((x) => x?.code === 'GitTropGros' || x?.code === 'UnsafeFilepathError') ?? e.errors[0];
      if (premier?.code === 'UnsafeFilepathError') return new ErreurGit('cheminDangereux', { chemin: premier.data?.filepath ?? '' });
      const t = traduireReseau(premier, url);
      if (t instanceof ErreurGit) return t;
      return new ErreurGit('depotRefuse', { detail: `${String(premier?.message ?? premier).slice(0, 160)}${e.errors.length > 1 ? ` (+ ${e.errors.length - 1})` : ''}` });
    }
    if (code === 'GitTropGros') return new ErreurGit('tropGros', { detail: e.message });
    if (code === 'GitPaquetInvalide') return new ErreurGit('depotRefuse', { detail: e.message });
    if (code === 'GitDelai') return new ErreurGit('delai', { url, secondes: e.secondes });
    if (code === 'UnsafeFilepathError') return new ErreurGit('cheminDangereux', { chemin: e.data?.filepath ?? '' });
    if (e?.name === 'AbortError') return new ErreurGit('annule');
    if (code === 'HttpError') return new ErreurGit('http', { statut: e.data?.statusCode, url });
    if (code === 'UserCanceledError') return new ErreurGit('annule');
    if (code === 'NotFoundError') return new ErreurGit('depotIntrouvable', { url });
    if (code === 'MergeNotSupportedError' || code === 'MergeConflictError') return new ErreurGit('conflitFusion', { fichiers: e.data?.filepaths ?? [] });
    if (code === 'PushRejectedError') return new ErreurGit('pushRefuse', { raison: e.data?.reason });
    if (e instanceof TypeError || /fetch|network/i.test(String(e?.message))) return new ErreurGit('reseau', { url });
    return e;
  }

  async function cloner(url, dir, { profondeur = 0, progres = null } = {}) {
    const { git, http } = await outils();
    if (existe(dir) && disque.type(dir) === 'dossier' && disque.lister(dir).length > 0) throw new ErreurGit('dossierNonVide', { dir });
    if (estExercice(url)) {
      try { await clonerExercice(git, url, dir); } catch (e) { if (existe(dir)) await disque.supprimer(dir).catch(() => {}); throw e; }
      return;
    }
    const corsProxy = verifierRelais(url);
    try {
      await groupe(() => git.clone({
        fs, http, dir, url, corsProxy: corsProxy || undefined, singleBranch: true, depth: profondeur > 0 ? profondeur : undefined, ...authentification(url, progres),
      }));
    } catch (e) {
      if (existe(dir)) await disque.supprimer(dir).catch(() => {}); // pas de dépôt à moitié cloné
      throw traduireReseau(e, url);
    }
  }

  async function urlDistant(git, dir, nom) {
    const r = (await git.listRemotes({ fs, dir })).find((x) => x.remote === nom);
    if (!r) throw new ErreurGit('distantInconnu', { nom });
    return r.url;
  }

  async function recuperer(dir, { remote = 'origin', progres = null } = {}) {
    const { git, http } = await outils();
    const url = await urlDistant(git, dir, remote);
    if (estExercice(url)) { await recupererExercice(git, dir, remote, url); return; }
    const corsProxy = verifierRelais(url);
    try { await groupe(() => git.fetch({ fs, http, dir, remote, corsProxy: corsProxy || undefined, ...authentification(url, progres) })); } catch (e) { throw traduireReseau(e, url); }
  }

  async function tirer(dir, { remote = 'origin', progres = null } = {}) {
    const { git, http } = await outils();
    const url = await urlDistant(git, dir, remote);
    if (estExercice(url)) { await tirerExercice(git, dir, remote, url); return; }
    const corsProxy = verifierRelais(url);
    const a = await identite(git, dir);
    const etat = await statut(dir);
    if (etat.fichiers.some((f) => f.genre !== 'nonSuivi')) throw new ErreurGit('modificationsEnCours');
    try { await groupe(() => git.pull({ fs, http, dir, remote, corsProxy: corsProxy || undefined, singleBranch: true, author: a, ...authentification(url, progres) })); } catch (e) { throw traduireReseau(e, url); }
  }

  async function pousser(dir, { remote = 'origin', progres = null } = {}) {
    const { git, http } = await outils();
    const url = await urlDistant(git, dir, remote);
    if (!(await aUnCommit(git, dir))) throw new ErreurGit('aucunCommit');
    if (estExercice(url)) return pousserExercice(git, dir, remote, url);
    const corsProxy = verifierRelais(url);
    try { return await git.push({ fs, http, dir, remote, corsProxy: corsProxy || undefined, ...authentification(url, progres) }); } catch (e) { throw traduireReseau(e, url); }
  }

  return {
    annulerReseau, racine, init, statut, ajouter, desindexer, commit, journal, diff, branches, creerBranche, basculer, supprimerBranche, restaurer,
    reinitialiserTout, supprimerFichier, fusionner, etatFusion, resoudreConflit, verifierCorrige, annulerFusion, misesDeCote, mettreDeCote, reprendreMiseDeCote, supprimerMiseDeCote, blame, revenirAEtat, annulerCommit, ajouterGitignore, aGitignore, supprimerDepot, etiquettes, creerEtiquette, supprimerEtiquette, lireConfig, ecrireConfig, toutesLesConfig,
    distants, ajouterDistant, supprimerDistant, cloner, recuperer, tirer, pousser, exercices, creerExercice, ecart,
    /** Oublie les jetons gardés en mémoire. */
    oublierJetons: () => jetons.clear(),
  };
}
