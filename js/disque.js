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

/** Erreur du disque : `code` ∈ existe, introuvable, nom, dossier, fichier, racine, profondeur, taille, interdit. */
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
export function problemeDeNom(nom) {
  if (typeof nom !== 'string' || nom.trim() === '') return 'vide';
  if (nom !== nom.trim()) return 'espaces';
  if (nom === '.' || nom === '..') return 'point';
  if (/[/\\]/.test(nom)) return 'separateur';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(nom)) return 'controle';
  if ([...nom].length > LIMITES.longueurNom) return 'long';
  return null;
}

/** Chemin propre : « /a/b », sans doublons de « / », sans « . » ni « .. ». Refuse « .. » (jamais de sortie du disque). */
export function normaliser(chemin) {
  if (typeof chemin !== 'string') throw new ErreurDisque('nom', 'chemin invalide');
  const morceaux = [];
  for (const m of chemin.split('/')) {
    if (m === '' || m === '.') continue;
    if (m === '..') throw new ErreurDisque('interdit', 'chemin avec « .. »', { chemin });
    const probleme = problemeDeNom(m);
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
        try { chemin = normaliser(n.chemin); } catch { continue; }
        if (chemin === '/') continue;
        if (n.type === 'dossier') this.noeuds.set(chemin, { type: 'dossier', contenu: null, modifie: Number(n.modifie) || 0 });
        else if (n.type === 'fichier' && n.contenu instanceof Uint8Array) {
          this.noeuds.set(chemin, { type: 'fichier', contenu: n.contenu, modifie: Number(n.modifie) || 0 });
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
    for (const n of this.noeuds.values()) this.octets += n.contenu?.length ?? 0;
  }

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
    const c = normaliser(chemin);
    return c === '/' ? 'dossier' : (this.noeuds.get(c)?.type ?? null);
  }

  existe(chemin) {
    return this.type(chemin) !== null;
  }

  info(chemin) {
    const c = normaliser(chemin);
    if (c === '/') return { chemin: '/', nom: '', type: 'dossier', taille: 0, modifie: 0 };
    const n = this.noeuds.get(c);
    if (!n) throw new ErreurDisque('introuvable', `introuvable : ${c}`);
    return { chemin: c, nom: nomDe(c), type: n.type, taille: n.contenu?.length ?? 0, modifie: n.modifie };
  }

  /** Contenu d'un dossier : dossiers d'abord, puis fichiers, chacun trié par nom. */
  lister(chemin) {
    const c = normaliser(chemin);
    if (this.type(c) !== 'dossier') throw new ErreurDisque(this.existe(c) ? 'fichier' : 'introuvable', `pas un dossier : ${c}`);
    const prefixe = c === '/' ? '/' : `${c}/`;
    const sortie = [];
    for (const [chemin2, n] of this.noeuds) {
      if (!chemin2.startsWith(prefixe)) continue;
      const reste = chemin2.slice(prefixe.length);
      if (reste.includes('/')) continue;
      sortie.push({ chemin: chemin2, nom: reste, type: n.type, taille: n.contenu?.length ?? 0, modifie: n.modifie });
    }
    return sortie.sort((a, b) => (a.type === b.type ? comparer(a.nom, b.nom) : a.type === 'dossier' ? -1 : 1));
  }

  lire(chemin) {
    const c = normaliser(chemin);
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
    const racine = normaliser(depuis);
    const prefixe = racine === '/' ? '/' : `${racine}/`;
    const sortie = [];
    for (const [chemin, n] of this.noeuds) {
      if (chemin === racine || chemin.startsWith(prefixe)) {
        sortie.push({ chemin, type: n.type, contenu: n.contenu?.slice() ?? null, modifie: n.modifie });
      }
    }
    return sortie.sort((a, b) => (a.chemin < b.chemin ? -1 : 1));
  }

  /** Les fichiers (pas les dossiers) sous un dossier, sans copier leur contenu : [{ chemin, taille }]. */
  fichiers(depuis = '/') {
    const racine = normaliser(depuis);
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
  async ecrire(chemin, octets, { creerParents = true } = {}) {
    const c = normaliser(chemin);
    if (c === '/') throw new ErreurDisque('racine', 'impossible : la racine est un dossier');
    const contenu = typeof octets === 'string' ? encodeur.encode(octets) : new Uint8Array(octets);
    if (contenu.length > LIMITES.octetsFichier) throw new ErreurDisque('taille', 'fichier trop gros', { motif: 'fichier', chemin: c });
    const existant = this.noeuds.get(c);
    if (existant?.type === 'dossier') throw new ErreurDisque('dossier', `« ${c} » est un dossier`, { chemin: c });
    const crees = this.#creerParents(c);
    if (crees.length && !creerParents) throw new ErreurDisque('introuvable', `dossier introuvable : ${parent(c)}`, { chemin: parent(c) });
    this.#verifierLimites(contenu.length - (existant?.contenu.length ?? 0), crees.length + (existant ? 0 : 1));
    // La date d'un fichier réécrit tombe toujours dans une SECONDE POSTÉRIEURE à la précédente : Git repère les fichiers modifiés par
    // leur taille et leur date à la seconde près, et rate une réécriture de même taille faite dans la même seconde.
    const maintenant = Math.max(this.maintenant(), existant ? (Math.floor(existant.modifie / 1000) + 1) * 1000 : 0);
    for (const p of crees) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    this.noeuds.set(c, { type: 'fichier', contenu, modifie: maintenant });
    this.#recompter();
    await this.#sauver([...crees, c], []);
  }

  async creerDossier(chemin) {
    const c = normaliser(chemin);
    if (c === '/') throw new ErreurDisque('existe', 'la racine existe déjà');
    if (this.noeuds.has(c)) throw new ErreurDisque('existe', `« ${c} » existe déjà`, { chemin: c });
    const crees = this.#creerParents(c);
    this.#verifierLimites(0, crees.length + 1);
    const maintenant = this.maintenant();
    for (const p of [...crees, c]) this.noeuds.set(p, { type: 'dossier', contenu: null, modifie: maintenant });
    await this.#sauver([...crees, c], []);
  }

  async supprimer(chemin) {
    const c = normaliser(chemin);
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
    const a = normaliser(ancien);
    const n = normaliser(nouveau);
    if (a === '/' || n === '/') throw new ErreurDisque('racine', 'la racine ne peut pas bouger');
    if (!this.noeuds.has(a)) throw new ErreurDisque('introuvable', `introuvable : ${a}`, { chemin: a });
    if (a === n) return;
    if (n.startsWith(`${a}/`)) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
    if (this.noeuds.has(n)) throw new ErreurDisque('existe', `« ${n} » existe déjà`, { chemin: n });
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
  async copier(source, destination) {
    const a = normaliser(source);
    const n = normaliser(destination);
    if (a === '/' || n === '/') throw new ErreurDisque('racine', 'la racine ne peut pas être copiée');
    if (!this.noeuds.has(a)) throw new ErreurDisque('introuvable', `introuvable : ${a}`, { chemin: a });
    if (n === a || n.startsWith(`${a}/`)) throw new ErreurDisque('interdit', 'un dossier ne peut pas entrer dans lui-même');
    if (this.noeuds.has(n)) throw new ErreurDisque('existe', `« ${n} » existe déjà`, { chemin: n });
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
      const cible = normaliser(k === a ? n : n + k.slice(a.length));
      const x = this.noeuds.get(k);
      this.noeuds.set(cible, { type: x.type, contenu: x.contenu ? x.contenu.slice() : null, modifie: maintenant });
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
    const parentNormal = normaliser(dossierParent);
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
