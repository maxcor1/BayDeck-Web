// Le stockage du navigateur (IndexedDB) peut être vidé par le navigateur lui-même quand la place manque, ou par l'utilisateur
// (« effacer les données du site »). Un site peut demander le stockage « persistant » : le navigateur ne le vide alors plus de lui-même.
// Chromium l'accorde selon l'usage du site, Firefox demande à l'utilisateur ; Safari refuse souvent. Quand il n'est pas accordé, l'accueil
// rappelle d'exporter ses projets en .zip.

export const stockage = { persistant: null }; // null : inconnu (ou navigateur sans cette fonction) ; true / false sinon
const ecoutes = new Set();
export const surChangementStockage = (f) => { ecoutes.add(f); return () => ecoutes.delete(f); };
const maj = (v) => { if (stockage.persistant !== v) { stockage.persistant = v; for (const f of ecoutes) f(v); } };

/** Lit l'état sans rien demander. */
export async function lirePersistance(nav = globalThis.navigator) {
  try { if (!nav?.storage?.persisted) { maj(null); return null; } const v = await nav.storage.persisted(); maj(v); return v; } catch { maj(null); return null; }
}

/** Demande le stockage persistant (à faire après un geste de l'utilisateur : Firefox affiche alors une question). */
export async function demanderPersistance(nav = globalThis.navigator) {
  try {
    if (!nav?.storage?.persist) { maj(null); return null; }
    if (await nav.storage.persisted()) { maj(true); return true; }
    const v = await nav.storage.persist();
    maj(v === true); return v === true;
  } catch { maj(null); return null; }
}
