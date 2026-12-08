// Où se trouve une commande : les « builtins » de bash, les fichiers cherchés dans PATH, la table de hachage (`hash`).
// Le terminal simule un système où les programmes usuels (ls, cat, grep…) vivent dans /usr/bin et /bin ; les fichiers du disque virtuel
// (scripts rendus exécutables avec chmod +x) sont cherchés dans les mêmes dossiers de PATH, avant ou après selon l'ordre de PATH.

/** Les builtins de bash 5.3 (`enable -a`), triés comme dans bash. */
export const BUILTINS_BASH = new Set('. : [ alias bg bind break builtin caller cd command compgen complete compopt continue declare dirs disown echo enable eval exec exit export false fc fg getopts hash help history jobs kill let local logout mapfile popd printf pushd pwd read readarray readonly return set shift shopt source suspend test times trap true type typeset ulimit umask unalias unset wait'.split(' '));
/** Les builtins « spéciaux » de POSIX (`enable -s`). */
export const SPECIAUX = new Set('. : break continue eval exec exit export readonly return set shift source times trap unset'.split(' '));
/** Ceux qui existent aussi comme programme dans /usr/bin (`type -a echo` : builtin puis fichier). */
const AUSSI_FICHIER = new Set(['[', 'echo', 'false', 'kill', 'printf', 'pwd', 'test', 'true']);
/** Les dossiers où vivent les commandes du terminal (/bin est un lien vers /usr/bin sur un système récent). */
const DOSSIERS_SYSTEME = new Set(['/usr/bin', '/bin']);
/** Le PATH de départ du terminal et celui de `command -p` (confstr _CS_PATH). */
export const CHEMIN_DEPART = '/usr/local/sbin:/usr/local/bin:/usr/bin';
export const CHEMIN_DEFAUT = '/bin:/usr/bin';

/**
 * `h` : { chemin(arg) → chemin absolu, existe(c), type(c), droit(c, bit) }. `commandes` : la table des commandes du terminal.
 * `desactives` : les builtins désactivés par `enable -n`.
 */
export function creerRecherche({ h, commandes, desactives }) {
  /** La table de `hash` : nom → { chemin, hits }. Elle est vidée quand PATH change. */
  const table = new Map();
  let cheminDeLaTable = null;

  const estBuiltin = (nom) => BUILTINS_BASH.has(nom) && !desactives.has(nom) && Object.hasOwn(commandes, nom);
  const estProgramme = (nom) => Object.hasOwn(commandes, nom) && (!BUILTINS_BASH.has(nom) || AUSSI_FICHIER.has(nom));

  /** Les dossiers d'un PATH (un élément vide désigne le dossier courant). */
  const dossiers = (chemin) => chemin.split(':').map((d) => (d === '' ? '.' : d.length > 1 ? d.replace(/\/+$/, '') : d));

  /**
   * Les fichiers de ce nom dans PATH : `{ chemin, systeme }` (systeme : un programme du terminal, sans fichier sur le disque).
   * Sans `tous`, au plus un : le premier exécutable, à défaut le premier fichier ordinaire (le lancer donnera « Permission denied »).
   */
  function dansChemin(nom, chemin, tous = false) {
    const trouves = []; let sansDroit = null;
    for (const d of dossiers(chemin)) {
      const plein = `${d === '/' ? '' : d}/${nom}`;
      const c = h.chemin(plein);
      const surDisque = h.existe(c) && h.type(c) !== 'dossier';
      if (surDisque) {
        if (h.droit(c, 1)) { trouves.push({ chemin: plein, systeme: false }); if (!tous) return trouves; } else sansDroit ??= { chemin: plein, systeme: false };
      } else if (DOSSIERS_SYSTEME.has(d) && estProgramme(nom)) { trouves.push({ chemin: plein, systeme: true }); if (!tous) return trouves; }
    }
    if (trouves.length === 0 && sansDroit) trouves.push(sansDroit);
    return trouves;
  }

  /** Un nom de la forme « /usr/bin/ls » ou « /bin/ls » : le programme du terminal qu'il désigne (sauf si un vrai fichier du disque porte ce nom). */
  function programmeSysteme(arg) {
    const m = /^(\/usr\/bin|\/bin)\/([^/]+)$/.exec(arg);
    if (!m || !estProgramme(m[2])) return null;
    const c = h.chemin(arg);
    return h.existe(c) ? null : m[2];
  }

  /** Vide la table si PATH a changé depuis la dernière fois (bash la vide à chaque affectation de PATH). */
  function synchroniser(cheminVar) {
    if (cheminVar !== cheminDeLaTable) { table.clear(); cheminDeLaTable = cheminVar ?? null; }
  }

  /** La recherche faite pour lancer `nom` : la table de hachage d'abord, puis PATH (et on retient le résultat). `null` si introuvable. */
  function pourLancer(nom, cheminVar) {
    synchroniser(cheminVar);
    const e = table.get(nom);
    if (e) {
      const c = h.chemin(e.chemin);
      if (e.systeme || e.fixe || (h.existe(c) && h.type(c) !== 'dossier')) { e.hits++; return { chemin: e.chemin, systeme: e.systeme }; }
      table.delete(nom);
    }
    if (cheminVar === undefined || cheminVar === null) return null;
    const [r] = dansChemin(nom, cheminVar);
    if (!r) return null;
    table.set(nom, { chemin: r.chemin, systeme: r.systeme, hits: 1 });
    return r;
  }

  /** Ce que `hash`, `type` et `command -v` voient dans la table (sans compter de « hit »). */
  const hache = (nom, cheminVar) => { synchroniser(cheminVar); return table.get(nom) ?? null; };
  /** Comme `hache`, mais compte un « hit » (c'est ce que fait phash_search dans bash : type, command -v et hash -t comptent aussi). */
  const chercherHache = (nom, cheminVar) => { const e = hache(nom, cheminVar); if (e) e.hits++; return e; };

  const vider = () => table.clear();

  return { vider, table, estBuiltin, estProgramme, dansChemin, programmeSysteme, pourLancer, hache, chercherHache, synchroniser };
}
