// Enregistrement du disque virtuel dans IndexedDB (la base du navigateur). Un seul « magasin » :
// un enregistrement par fichier ou dossier, rangé par chemin. Si IndexedDB n'existe pas ou refuse
// de s'ouvrir (navigation privée de certains navigateurs), `ouvrirBase` retourne null : le disque
// fonctionne alors en mémoire et prévient l'utilisateur.

const BASE = 'devstation-web-disque';
const MAGASIN = 'noeuds';

export async function ouvrirBase(nom = BASE, usine = globalThis.indexedDB) {
  if (!usine) return null;
  let db;
  try {
    db = await new Promise((ok, ko) => {
      const demande = usine.open(nom, 1);
      demande.onupgradeneeded = () => demande.result.createObjectStore(MAGASIN, { keyPath: 'chemin' });
      demande.onsuccess = () => ok(demande.result);
      demande.onerror = () => ko(demande.error);
      demande.onblocked = () => ko(new Error('base bloquée'));
    });
  } catch {
    return null;
  }
  const transaction = (mode, travail) => new Promise((ok, ko) => {
    const t = db.transaction(MAGASIN, mode);
    const magasin = t.objectStore(MAGASIN);
    let resultat;
    try { resultat = travail(magasin); } catch (e) { ko(e); return; }
    t.oncomplete = () => ok(resultat);
    t.onerror = () => ko(t.error ?? new Error('IndexedDB : transaction en échec'));
    t.onabort = () => ko(t.error ?? new Error('IndexedDB : transaction annulée (quota ?)'));
  });
  return {
    async toutCharger() {
      // La requête est terminée quand la transaction l'est : son résultat est déjà là.
      const requete = await transaction('readonly', (m) => m.getAll());
      return requete.result;
    },
    /** Applique les changements en UNE transaction : tout ou rien. */
    appliquer({ ecrire, supprimer }) {
      return transaction('readwrite', (m) => {
        for (const c of supprimer) m.delete(c);
        for (const e of ecrire) m.put({ chemin: e.chemin, type: e.type, contenu: e.contenu, modifie: e.modifie });
      });
    },
    async vider() {
      await transaction('readwrite', (m) => m.clear());
    },
    fermer() { db.close(); },
  };
}
