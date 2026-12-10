// Le disque virtuel : des fichiers et des dossiers gardés en mémoire et, si possible, enregistrés
// dans le navigateur (IndexedDB, voir persistance.js). Aucune dépendance à la page : testé avec
// `node --test`. Un fichier est une suite d'octets (Uint8Array) ; les textes sont codés en UTF-8.

export const LIMITES = {
  profondeur: 32,
  longueurNom: 255,
  nombre: 20000,
  octetsFichier: 20 * 1024 * 1024,
  octetsTotal: 50 * 1024 * 1024,
};

/** Droits par défaut (comme un `umask 022` sous Linux) : fichier rw-r--r--, dossier rwxr-xr-x, lien symbolique rwxrwxrwx. */
export const MODE_FICHIER = 0o644;
export const MODE_DOSSIER = 0o755;
export const MODE_LIEN = 0o777;
const MAX_LIENS = 40; // comme Linux : au-delà, « Too many levels of symbolic links »

/** Erreur du disque : `code` ∈ existe, introuvable, nom, dossier, fichier, racine, profondeur, taille, interdit, boucle, lien-dossier. */
export class ErreurDisque extends Error {
  /**
   * @param code     la famille d'erreur (voir ci-dessus)
   * @param message  texte FRANÇAIS pour les développeurs et les tests
   * @param details  { motif?, chemin?, nom?… } : de quoi l'interface écrit le message dans la langue choisie
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ErreurDisque';
    this.code = code;
    this.details = details;
  }
}

const encodeur = new TextEncoder();
const decodeur = new TextDecoder('utf-8');

/** Un nom de fichier ou de dossier valable (jamais un chemin). Retourne null si valable, sinon la raison. */
// Les caractères qui changent le sens d'écriture (U+202A à U+202E, U+2066 à U+2069) : un nom comme « fichier\u202Egnp.exe » s'afficherait « fichierexe.png »
// (audit du 10 décembre 2026). Les simples marques U+200E / U+200F, utiles à l'hébreu et à l'arabe, restent permises.
const SENS_D_ECRITURE = /[\u202A-\u202E\u2066-\u2069]/;

export function problemeDeNom(nom, { permissif = false } = {}) {
  if (typeof nom !== 'string' || nom.trim() === '') return 'vide';
  if (nom !== nom.trim()) return 'espaces';
  if (nom === '.' || nom === '..') return 'point';
  if (/[/\\]/.test(nom)) return 'separateur';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(nom)) return 'controle';
  if (!permissif && SENS_D_ECRITURE.test(nom)) return 'sens';
  if ([...nom].length > LIMITES.longueurNom) return 'long';
  return null;
}

/** Chemin propre : « /a/b », sans doublons de « / », sans « . » ni « .. ». Refuse « .. » (jamais de sortie du disque). */
export function normaliser(chemin, { permissif = false } = {}) {
  if (typeof chemin !== 'string') throw new ErreurDisque('nom', 'chemin invalide');
  const morceaux = [];
  for (const m of chemin.split('/')) {
    if (m === '' || m === '.') continue;
    if (m === '..') throw new ErreurDisque('interdit', 'chemin avec « .. »', { chemin });
    const probleme = problemeDeNom(m, { permissif });
    if (probleme) throw new ErreurDisque('nom', `nom invalide (${probleme}) : ${m}`, { nom: m, motif: probleme });
    morceaux.push(m);
  }
  if (morceaux.length > LIMITES.profondeur) throw new ErreurDisque('profondeur', 'trop de niveaux de dossiers');
  return '/' + morceaux.join('/');
}

export const parent = (chemin) => (chemin === '/' ? '/' : chemin.slice(0, chemin.lastIndexOf('/')) || '/');
export const nomDe = (chemin) => chemin.slice(chemin.lastIndexOf('/') + 1);
export const joindre = (dossier, nom) => (dossier === '/' ? `/${nom}` : `${dossier}/${nom}`);

const comparer = (a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);

/** Chemin d'un nœud qui existe peut-être déjà : on le retrouve même si son nom est devenu interdit (rien n'est perdu). Les NOUVEAUX noms passent par `exigerNoms`. */
const lire = (chemin) => normaliser(chemin, { permissif: true });

export class Disque {
  /**
   * @param adaptateur  null (mémoire seule) ou { toutCharger(), appliquer({ ecrire, supprimer }), vider() }
   * @param maintenant  horloge (remplaçable dans les tests)
   */
  constructor(adaptateur = null, maintenant = () => Date.now()) {
    this.adaptateur = adaptateur;
    this.maintenant = maintenant;
    this.noeuds = new Map(); // chemin -> { type: 'fichier' | 'dossier', contenu: Uint8Array | null, modifie }
    this.ecouteurs = new Set();
    /** false si l'enregistrement dans le navigateur a échoué : les données sont alors perdues à la fermeture. */
    this.persistant = adaptateur !== null;
    this.octets = 0;
    this.#profondeurGroupe = 0;
    this.#enAttente = { ecrire: new Set(), supprimer: new Set() };
  }

  #profondeurGroupe;
  #enAttente;

  /**
   * Regroupe de nombreuses modifications (Git écrit des centaines de petits fichiers) : une seule notification et un seul
   * enregistrement à la fin, au lieu d'un par fichier. Les groupes peuvent s'imbriquer.
   */
  async groupe(fonction) {
    this.#profondeurGroupe++;
    try {
      return await fonction();
    } finally {
      this.#profondeurGroupe--;
      if (this.#profondeurGroupe === 0) {
        const ecrire = [...this.#enAttente.ecrire].filter((c) => this.noeuds.has(c));
        const supprimer = [...this.#enAttente.supprimer];
        this.#enAttente = { ecrire: new Set(), supprimer: new Set() };
        if (ecrire.length > 0 || supprimer.length > 0) await this.#sauver(ecrire, supprimer);
      }
    }
  }

  /** Lit ce qui est enregistré. Échec : on continue avec un disque vide (et `persistant` = false). */
  async charger() {
    if (!this.adaptateur) return;
    try {
      const lus = await this.adaptateur.toutCharger();
      for (const n of lus) {
        let chemin;
        try { chemin = normaliser(n.chemin, { permissif: true }); } catch { continue; } // à la lecture on garde ce qui était déjà enregistré
        if (chemin === '/') continue;
        const droits = Number.isInteger(n.mode) && n.mode >= 0 && n.mode <= 0o7777 ? { mode: n.mode } : {};
        if (n.type === 'dossier') this.noeuds.set(chemin, { type: 'dossier', contenu: null, modifie: Number(n.modifie) || 0, ...droits });
        else if (n.type === 'fichier' && n.contenu instanceof Uint8Array) {
          this.noeuds.set(chemin, { type: 'fichier', contenu: n.contenu, modifie: Number(n.modifie) || 0, ...droits, ...(n.lien === true ? { lien: true } : {}), ...(Number.isInteger(n.ino) ? { ino: n.ino } : {}) });
        }
      }
      // Les dossiers parents manquants (données abîmées) sont recréés.
      for (const chemin of [...this.noeuds.keys()]) {
        for (let p = parent(chemin); p !== '/'; p = parent(p)) {
          if (!this.noeuds.has(p)) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: 0 });
        }
      }
      this.#recompter();
    } catch {
      this.persistant = false;
    }
    this.#prevenir();
  }

  surChangement(fonction) {
    this.ecouteurs.add(fonction);
    return () => this.ecouteurs.delete(fonction);
  }

  #prevenir() {
    for (const f of this.ecouteurs) f();
  }

  #recompter() {
    this.octets = 0;
    const vus = new Set();
    for (const n of this.noeuds.values()) {
      if (n.ino !== undefined) { if (vus.has(n.ino)) continue; vus.add(n.ino); } // des liens durs : le contenu n'existe qu'une fois
      this.octets += n.contenu?.length ?? 0;
    }
  }

  /**
   * Le chemin RÉEL : les liens symboliques rencontrés sont suivis (ceux des dossiers toujours, celui du dernier nom seulement si `suivreFinal`).
   * Les « .. » d'une cible de lien se lisent sur le chemin déjà résolu, comme sous Linux. Plus de 40 liens : erreur « boucle ».
   */
  #resoudre(chemin, suivreFinal = true) {
    let file = chemin.split('/').filter(Boolean); let courant = []; let sauts = 0;
    while (file.length > 0) {
      const m = file.shift();
      if (m === '.' || m === '') continue;
      if (m === '..') { courant.pop(); continue; }
      const n = this.noeuds.get(`/${[...courant, m].join('/')}`);
      if (n?.lien === true && (file.length > 0 || suivreFinal)) {
        if (++sauts > MAX_LIENS) throw new ErreurDisque('boucle', `trop de niveaux de liens symboliques : ${chemin}`, { chemin });
        const cible = decodeur.decode(n.contenu);
        if (cible.startsWith('/')) courant = [];
        file = [...cible.split('/'), ...file];
        continue;
      }
      courant.push(m);
    }
    return `/${courant.join('/')}`;
  }
  /** Le chemin réel d'un chemin donné ; `suivre` : suivre aussi le dernier lien. */
  /** Un nom qu'on s'apprête à CRÉER doit être propre (voir `problemeDeNom`) ; ce qui existe déjà n'est pas revérifié. */
  #exigerNoms(c) {
    let cumul = '';
    for (const m of c.split('/').slice(1)) {
      cumul += `/${m}`;
      if (this.noeuds.has(cumul)) continue;
      const probleme = problemeDeNom(m);
      if (probleme) throw new ErreurDisque('nom', `nom invalide (${probleme}) : ${m}`, { nom: m, motif: probleme });
    }
  }

  #reel(chemin, suivre = true) { return this.#resoudre(lire(chemin), suivre); }
  #noeud(chemin, suivre = true) { const c = this.#reel(chemin, suivre); return c === '/' ? { type: 'dossier', contenu: null, modifie: 0 } : this.noeuds.get(c); }

  async #sauver(ecrire, supprimer) {
    if (this.#profondeurGroupe > 0) { // dans un groupe : on retient, tout sera enregistré à la fin
      for (const c of ecrire) { this.#enAttente.ecrire.add(c); this.#enAttente.supprimer.delete(c); }
      for (const c of supprimer) { this.#enAttente.supprimer.add(c); this.#enAttente.ecrire.delete(c); }
      return;
    }
    this.#prevenir();
    if (!this.adaptateur || !this.persistant) return;
    try {
      await this.adaptateur.appliquer({
        ecrire: ecrire.map((chemin) => ({ chemin, ...this.noeuds.get(chemin) })),
        supprimer,
      });
    } catch {
      this.persistant = false;
      this.#prevenir();
    }
  }

  type(chemin) {
    let c; try { c = this.#reel(chemin); } catch (e) { if (e instanceof ErreurDisque && e.code === 'boucle') return null; throw e; }
    return c === '/' ? 'dossier' : (this.noeuds.get(c)?.type ?? null);
  }

  existe(chemin) {
    return this.type(chemin) !== null;
  }

  /** Ce que dit `stat` : le lien symbolique est suivi (voir `infoLien` pour le lien lui-même). */
  info(chemin) {
    const c = lire(chemin);
    if (c === '/') return { chemin: '/', nom: '', type: 'dossier', taille: 0, modifie: 0, mode: this.mode('/'), liens: 1 };
    const r = this.#reel(c);
    const n = this.noeuds.get(r);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${c}`, { chemin: c });
    return { chemin: c, nom: nomDe(c), type: n.type, taille: n.contenu?.length ?? 0, modifie: n.modifie, mode: n.mode ?? (n.type === 'dossier' ? MODE_DOSSIER : MODE_FICHIER), liens: this.#nombreDeLiens(n) };
  }

  /** Ce que dit `lstat` : le dernier nom n'est pas suivi. `lien` : vrai pour un lien symbolique ; `cible` : le texte du lien. */
  /** Le numéro d'inode (celui du lien lui-même, pas de sa cible) : celui des liens durs s'il y en a, sinon un nombre stable tiré du chemin. */
  inode(chemin) {
    const c = this.#reel(chemin, false);
    const n = this.noeuds.get(c);
    if (n?.ino !== undefined) return n.ino;
    let h = 2166136261;
    for (let i = 0; i < c.length; i++) { h ^= c.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return 100000 + (h % 9000000);
  }

  infoLien(chemin) {
    const c = this.#reel(chemin, false);
    if (c === '/') return { ...this.info('/'), lien: false, cible: null };
    const n = this.noeuds.get(c);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    const lien = n.lien === true;
    return { chemin: lire(chemin), nom: nomDe(c), type: n.type, taille: n.contenu?.length ?? 0, modifie: n.modifie, mode: n.mode ?? (lien ? MODE_LIEN : n.type === 'dossier' ? MODE_DOSSIER : MODE_FICHIER), liens: this.#nombreDeLiens(n), lien, cible: lien ? decodeur.decode(n.contenu) : null };
  }

  #nombreDeLiens(n) {
    if (n.ino === undefined) return 1;
    let k = 0;
    for (const x of this.noeuds.values()) if (x.ino === n.ino) k++;
    return k;
  }

  /** Les droits (0o644 pour un fichier sans réglage, 0o755 pour un dossier). */
  mode(chemin) {
    const n = this.#noeud(chemin);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    return n.mode ?? (n.type === 'dossier' ? MODE_DOSSIER : MODE_FICHIER);
  }

  /** `chmod` : le lien symbolique est suivi. La date de modification ne change pas. */
  async definirMode(chemin, mode) {
    const c = this.#reel(chemin);
    const n = c === '/' ? null : this.noeuds.get(c);
    if (!n) throw new ErreurDisque(c === '/' ? 'racine' : 'introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    if (!Number.isInteger(mode) || mode < 0 || mode > 0o7777) throw new ErreurDisque('nom', 'droits invalides');
    n.mode = mode;
    const memes = n.ino === undefined ? [] : [...this.noeuds].filter(([k, x]) => x !== n && x.ino === n.ino);
    for (const [k, x] of memes) x.mode = mode; // les liens durs partagent les droits
    await this.#sauver([c, ...memes.map(([k]) => k)], []);
  }

  /** `touch` : fixe la date de modification (en millisecondes). `suivre` faux : le lien lui-même. */
  async definirDate(chemin, ms, suivre = true) {
    const c = this.#reel(chemin, suivre);
    const n = c === '/' ? null : this.noeuds.get(c);
    if (!n) throw new ErreurDisque(c === '/' ? 'racine' : 'introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    n.modifie = ms;
    const memes = n.ino === undefined ? [] : [...this.noeuds].filter(([k, x]) => x !== n && x.ino === n.ino);
    for (const [, x] of memes) x.modifie = ms; // les liens durs partagent la date
    await this.#sauver([c, ...memes.map(([k]) => k)], []);
  }

  /** Le même fichier (`test -ef`) : même chemin réel, ou deux liens durs d'un même contenu. */
  meme(a, b) {
    const x = this.#reel(a); const y = this.#reel(b);
    const nx = x === '/' ? null : this.noeuds.get(x); const ny = y === '/' ? null : this.noeuds.get(y);
    if (x === y) return x === '/' || nx !== undefined;
    return nx !== undefined && ny !== undefined && nx.ino !== undefined && nx.ino === ny.ino;
  }

  /** Le texte d'un lien symbolique (`readlink`), ou null si ce n'est pas un lien. */
  cible(chemin) {
    const c = this.#reel(chemin, false);
    const n = c === '/' ? null : this.noeuds.get(c);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    return n.lien === true ? decodeur.decode(n.contenu) : null;
  }

  /** Le chemin réel, tous les liens suivis (`readlink -f`, `realpath`) ; `existant` : le dernier nom doit exister. */
  cheminReel(chemin, { existant = false } = {}) {
    const r = this.#reel(chemin);
    if (existant && r !== '/' && !this.noeuds.has(r)) throw new ErreurDisque('introuvable', `introuvable : ${lire(chemin)}`, { chemin: lire(chemin) });
    return r;
  }

  /** `ln -s CIBLE CHEMIN` : crée un lien symbolique (la cible est un texte, elle peut ne pas exister). */
  async creerLien(cible, chemin) {
    if (typeof cible !== 'string' || cible === '') throw new ErreurDisque('nom', 'cible de lien vide');
    const c = this.#reel(chemin, false);
    if (c === '/' || this.noeuds.has(c)) throw new ErreurDisque('existe', `« ${lire(chemin)} » existe déjà`, { chemin: lire(chemin) });
    const contenu = encodeur.encode(cible);
    this.#exigerNoms(c);
    const crees = this.#creerParents(c);
    this.#verifierLimites(contenu.length, crees.length + 1);
    const maintenant = this.maintenant();
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    this.noeuds.set(c, { type: 'fichier', contenu, modifie: maintenant, lien: true });
    this.#recompter();
    await this.#sauver([...crees, c], []);
  }

  /** `ln SOURCE CHEMIN` : un lien dur (même contenu, mêmes droits, écrits ensemble) ; pas pour un dossier. Un lien symbolique est lié lui-même. */
  async creerLienDur(source, chemin) {
    const s = this.#reel(source, false);
    const n = s === '/' ? { type: 'dossier' } : this.noeuds.get(s);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${lire(source)}`, { chemin: lire(source) });
    if (n.type === 'dossier') throw new ErreurDisque('lien-dossier', `lien dur interdit pour un dossier : ${lire(source)}`, { chemin: lire(source) });
    const c = this.#reel(chemin, false);
    if (c === '/' || this.noeuds.has(c)) throw new ErreurDisque('existe', `« ${lire(chemin)} » existe déjà`, { chemin: lire(chemin) });
    this.#exigerNoms(c);
    const crees = this.#creerParents(c);
    this.#verifierLimites(0, crees.length + 1);
    if (n.ino === undefined) { let max = 0; for (const x of this.noeuds.values()) if (x.ino !== undefined && x.ino > max) max = x.ino; n.ino = max + 1; }
    const maintenant = this.maintenant();
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    this.noeuds.set(c, { ...n });
    await this.#sauver([...crees, s, c], []);
  }

  /** Contenu d'un dossier : dossiers d'abord, puis fichiers, chacun trié par nom. */
  lister(chemin) {
    const c = this.#reel(chemin);
    if (this.type(c) !== 'dossier') throw new ErreurDisque(this.existe(c) ? 'fichier' : 'introuvable', `pas un dossier : ${c}`);
    const prefixe = c === '/' ? '/' : `${c}/`;
    const sortie = [];
    for (const [chemin2, n] of this.noeuds) {
      if (!chemin2.startsWith(prefixe)) continue;
      const reste = chemin2.slice(prefixe.length);
      if (reste.includes('/')) continue;
      sortie.push({ chemin: chemin2, nom: reste, type: n.type, taille: n.contenu?.length ?? 0, modifie: n.modifie, mode: n.mode ?? (n.lien === true ? MODE_LIEN : n.type === 'dossier' ? MODE_DOSSIER : MODE_FICHIER), liens: this.#nombreDeLiens(n), lien: n.lien === true, cible: n.lien === true ? decodeur.decode(n.contenu) : null });
    }
    return sortie.sort((a, b) => (a.type === b.type ? comparer(a.nom, b.nom) : a.type === 'dossier' ? -1 : 1));
  }

  lire(chemin) {
    const c = this.#reel(chemin);
    const n = this.noeuds.get(c);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${c}`, { chemin: c });
    if (n.type !== 'fichier') throw new ErreurDisque('dossier', `c'est un dossier : ${c}`, { chemin: c });
    return n.contenu.slice();
  }

  lireTexte(chemin) {
    return decodeur.decode(this.lire(chemin));
  }

  /** Tous les nœuds (pour l'export), triés par chemin ; `depuis` limite à un dossier. */
  tout(depuis = '/') {
    const racine = lire(depuis);
    const prefixe = racine === '/' ? '/' : `${racine}/`;
    const sortie = [];
    for (const [chemin, n] of this.noeuds) {
      if (chemin === racine || chemin.startsWith(prefixe)) {
        sortie.push({ chemin, type: n.type, contenu: n.contenu?.slice() ?? null, modifie: n.modifie, ...(n.mode !== undefined ? { mode: n.mode } : {}), ...(n.lien === true ? { lien: true } : {}) });
      }
    }
    return sortie.sort((a, b) => (a.chemin < b.chemin ? -1 : 1));
  }

  /** Les fichiers (pas les dossiers) sous un dossier, sans copier leur contenu : [{ chemin, taille }]. */
  fichiers(depuis = '/') {
    const racine = lire(depuis);
    const prefixe = racine === '/' ? '/' : `${racine}/`;
    const sortie = [];
    for (const [chemin, n] of this.noeuds) {
      if (n.type === 'fichier' && chemin.startsWith(prefixe)) sortie.push({ chemin, taille: n.contenu.length });
    }
    return sortie;
  }

  nombre() {
    return this.noeuds.size;
  }

  /** Y a-t-il la place pour ajouter ces octets et ces éléments ? Lève l'erreur « disque plein / trop de fichiers » sinon, sans rien changer (copies en plusieurs fois, « tout ou rien »). */
  verifierPlace(ajoutOctets, ajoutNoeuds) { this.#verifierLimites(ajoutOctets, ajoutNoeuds); }

  #verifierLimites(ajoutOctets, ajoutNoeuds) {
    if (this.noeuds.size + ajoutNoeuds > LIMITES.nombre) throw new ErreurDisque('taille', 'trop de fichiers', { motif: 'nombre' });
    if (this.octets + ajoutOctets > LIMITES.octetsTotal) throw new ErreurDisque('taille', 'le disque virtuel est plein', { motif: 'disque-plein' });
  }

  /** Crée les dossiers manquants sur le chemin ; retourne la liste de ceux qui ont été créés. */
  #creerParents(chemin) {
    const crees = [];
    const manquants = [];
    for (let p = parent(chemin); p !== '/'; p = parent(p)) manquants.unshift(p);
    for (const p of manquants) {
      const t = this.noeuds.get(p)?.type;
      if (t === 'fichier') throw new ErreurDisque('fichier', `« ${p} » est un fichier, pas un dossier`, { chemin: p });
      if (!t) crees.push(p);
    }
    return crees;
  }

  /** Écrit un fichier (le crée ou le remplace). `octets` : Uint8Array ou texte. */
  async ecrire(chemin, octets, { creerParents = true, mode } = {}) {
    const c = this.#reel(chemin); // écrire dans un lien symbolique écrit dans sa cible (et la crée si elle manque)
    if (c === '/') throw new ErreurDisque('racine', 'impossible : la racine est un dossier');
    const contenu = typeof octets === 'string' ? encodeur.encode(octets) : new Uint8Array(octets);
    if (contenu.length > LIMITES.octetsFichier) throw new ErreurDisque('taille', 'fichier trop gros', { motif: 'fichier', chemin: c });
    const existant = this.noeuds.get(c);
    if (existant?.type === 'dossier') throw new ErreurDisque('dossier', `« ${c} » est un dossier`, { chemin: c });
    if (!existant) this.#exigerNoms(c);
    const crees = this.#creerParents(c);
    if (crees.length && !creerParents) throw new ErreurDisque('introuvable', `dossier introuvable : ${parent(c)}`, { chemin: parent(c) });
    this.#verifierLimites(contenu.length - (existant?.contenu.length ?? 0), crees.length + (existant ? 0 : 1));
    // La date d'un fichier réécrit tombe toujours dans une SECONDE POSTÉRIEURE à la précédente : Git repère les fichiers modifiés par
    // leur taille et leur date à la seconde près, et rate une réécriture de même taille faite dans la même seconde.
    const maintenant = Math.max(this.maintenant(), existant ? (Math.floor(existant.modifie / 1000) + 1) * 1000 : 0);
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    const droits = existant ? existant.mode : mode; // réécrire un fichier garde ses droits ; `mode` ne sert qu'à la création
    this.noeuds.set(c, { type: 'fichier', contenu, modifie: maintenant, ...(droits !== undefined ? { mode: droits } : {}), ...(existant?.ino !== undefined ? { ino: existant.ino } : {}) });
    const memes = existant?.ino === undefined ? [] : [...this.noeuds].filter(([k, x]) => k !== c && x.ino === existant.ino);
    for (const [, x] of memes) { x.contenu = contenu; x.modifie = maintenant; } // les liens durs voient la même écriture
    this.#recompter();
    await this.#sauver([...crees, c, ...memes.map(([k]) => k)], []);
  }

  async creerDossier(chemin, { mode } = {}) {
    const c = this.#reel(chemin, false);
    if (c === '/') throw new ErreurDisque('existe', 'la racine existe déjà');
    if (this.noeuds.has(c)) throw new ErreurDisque('existe', `« ${c} » existe déjà`, { chemin: c });
    this.#exigerNoms(c);
    const crees = this.#creerParents(c);
    this.#verifierLimites(0, crees.length + 1);
    const maintenant = this.maintenant();
    for (const p of [...crees, c]) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant, ...(p === c && mode !== undefined ? { mode } : {}) });
    await this.#sauver([...crees, c], []);
  }

  async supprimer(chemin) {
    const c = this.#reel(chemin, false);
    if (c === '/') throw new ErreurDisque('racine', 'impossible de supprimer la racine');
    if (!this.noeuds.has(c)) throw new ErreurDisque('introuvable', `introuvable : ${c}`, { chemin: c });
    const prefixe = `${c}/`;
    const supprimes = [...this.noeuds.keys()].filter((k) => k === c || k.startsWith(prefixe));
    for (const k of supprimes) this.noeuds.delete(k);
    this.#recompter();
    await this.#sauver([], supprimes);
  }

  /** Renomme ou déplace. Jamais d'écrasement : si la destination existe, erreur « existe ». */
  async renommer(ancien, nouveau) {
    const a = this.#reel(ancien, false);
    const n = this.#reel(nouveau, false);
    if (a === '/' || n === '/') throw new ErreurDisque('racine', 'la racine ne peut pas bouger');
    if (!this.noeuds.has(a)) throw new ErreurDisque('introuvable', `introuvable : ${a}`, { chemin: a });
    if (a === n) return;
    if (n.startsWith(`${a}/`)) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
    if (this.noeuds.has(n)) throw new ErreurDisque('existe', `« ${n} » existe déjà`, { chemin: n });
    this.#exigerNoms(n);
    const crees = this.#creerParents(n);
    this.#verifierLimites(0, crees.length);
    const maintenant = this.maintenant();
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    const prefixe = `${a}/`;
    const deplaces = [...this.noeuds.keys()].filter((k) => k === a || k.startsWith(prefixe));
    const ecrire = [...crees];
    for (const k of deplaces) {
      const cible = k === a ? n : n + k.slice(a.length);
      this.noeuds.set(cible, this.noeuds.get(k));
      this.noeuds.delete(k);
      ecrire.push(cible);
    }
    await this.#sauver(ecrire, deplaces);
  }

  /**
   * Copie un fichier ou un dossier (avec tout son contenu) vers un chemin qui n'existe pas encore. Jamais d'écrasement.
   * Tout ou rien : si une limite est dépassée, rien n'est copié.
   */
  async copier(source, destination, { suivre = true } = {}) {
    const a = this.#reel(source, suivre);
    const n = this.#reel(destination, false);
    if (a === '/' || n === '/') throw new ErreurDisque('racine', 'la racine ne peut pas être copiée');
    if (!this.noeuds.has(a)) throw new ErreurDisque('introuvable', `introuvable : ${a}`, { chemin: a });
    if (n === a || n.startsWith(`${a}/`)) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
    if (this.noeuds.has(n)) throw new ErreurDisque('existe', `« ${n} » existe déjà`, { chemin: n });
    this.#exigerNoms(n);
    const crees = this.#creerParents(n);
    const prefixe = `${a}/`;
    const sources = [...this.noeuds.keys()].filter((k) => k === a || k.startsWith(prefixe));
    let octets = 0;
    for (const k of sources) octets += this.noeuds.get(k).contenu?.length ?? 0;
    this.#verifierLimites(octets, crees.length + sources.length);
    const maintenant = this.maintenant();
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    const ecrire = [...crees];
    for (const k of sources) {
      const cible = lire(k === a ? n : n + k.slice(a.length));
      const x = this.noeuds.get(k);
      this.noeuds.set(cible, { type: x.type, contenu: x.contenu ? x.contenu.slice() : null, modifie: maintenant, ...(x.mode !== undefined ? { mode: x.mode } : {}), ...(x.lien === true ? { lien: true } : {}) });
      ecrire.push(cible);
    }
    this.#recompter();
    await this.#sauver(ecrire, []);
  }

  /** Efface tout (le disque redevient vide). */
  async vider() {
    const tous = [...this.noeuds.keys()];
    this.noeuds.clear();
    this.octets = 0;
    await this.#sauver([], tous);
  }

  /**
   * Ajoute des nœuds (import d'un .zip) sous `dossier`, sans rien écraser : retourne le chemin du
   * dossier créé (« nom », « nom (2) »…) qui contient le tout. `dossierParent` : où le créer (la racine par défaut).
   */
  async importer(entrees, nomDossier, dossierParent = '/') {
    const base = nomDossier && problemeDeNom(nomDossier) === null ? nomDossier : 'import';
    const parentNormal = lire(dossierParent);
    if (this.type(parentNormal) !== 'dossier') throw new ErreurDisque('introuvable', `dossier introuvable : ${parentNormal}`, { chemin: parentNormal });
    let racine = joindre(parentNormal, base);
    for (let i = 2; this.noeuds.has(racine); i++) racine = joindre(parentNormal, `${base} (${i})`);
    // 1. Tout est préparé dans une table à part (rien n'est modifié si une entrée est mauvaise).
    const maintenant = this.maintenant();
    const neufs = new Map([[racine, { type: 'dossier', contenu: null, modifie: maintenant }]]);
    let octets = 0;
    for (const e of entrees) {
      const chemin = normaliser(racine + normaliser(e.chemin));
      if (e.type !== 'dossier' && e.contenu.length > LIMITES.octetsFichier) {
        throw new ErreurDisque('taille', `fichier trop gros : ${e.chemin}`, { motif: 'fichier', chemin: e.chemin });
      }
      for (let p = parent(chemin); p !== racine && p !== '/'; p = parent(p)) {
        const t = neufs.get(p)?.type;
        if (t === 'fichier') throw new ErreurDisque('fichier', `« ${p} » est à la fois un fichier et un dossier`, { chemin: p, motif: 'double' });
        if (!t) neufs.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
      }
      const deja = neufs.get(chemin);
      if (e.type === 'dossier') {
        if (deja?.type === 'fichier') throw new ErreurDisque('fichier', `« ${chemin} » est à la fois un fichier et un dossier`, { chemin, motif: 'double' });
        if (!deja) neufs.set(chemin, { type: 'dossier', contenu: null, modifie: e.modifie ?? maintenant });
      } else {
        if (deja) throw new ErreurDisque('existe', `« ${chemin} » apparaît deux fois`, { chemin, motif: 'doublon' });
        octets += e.contenu.length;
        neufs.set(chemin, { type: 'fichier', contenu: e.contenu, modifie: e.modifie ?? maintenant });
      }
    }
    this.#verifierLimites(octets, neufs.size);
    // 2. Tout est bon : on applique d'un coup.
    for (const [chemin, noeud] of neufs) this.noeuds.set(chemin, noeud);
    this.#recompter();
    await this.#sauver([...neufs.keys()], []);
    return racine;
  }
}
