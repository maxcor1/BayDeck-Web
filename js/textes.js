// Choix de la langue et accès aux textes. Deux langues : français et anglais (la version native en
// propose 15 ; elles pourront s'ajouter ici). Changer de langue recharge la page : tout le texte de
// l'interface est construit au démarrage.
import { fr } from './textes-fr.js';
import { en } from './textes-en.js';

export const LANGUES = { fr, en };
export const CLE_LANGUE = 'devstation-web:langue';

/** La langue à utiliser : le choix enregistré, sinon celle du navigateur (français si elle commence par « fr »). */
export function choisirLangue(enregistree, langueNavigateur) {
  if (enregistree && Object.hasOwn(LANGUES, enregistree)) return enregistree;
  return String(langueNavigateur ?? '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

function lireChoix() {
  try { return globalThis.localStorage?.getItem(CLE_LANGUE); } catch { return null; }
}

export const langue = choisirLangue(lireChoix(), globalThis.navigator?.language);
export const T = LANGUES[langue];

/** Enregistre la langue choisie (la page doit ensuite être rechargée). */
export function memoriserLangue(code, stockage = globalThis.localStorage) {
  if (!Object.hasOwn(LANGUES, code)) return false;
  try { stockage.setItem(CLE_LANGUE, code); return true; } catch { return false; }
}

/** Le texte d'une erreur du disque ou d'une archive, dans la langue choisie. */
export function texteErreur(e) {
  const d = e?.details ?? {};
  const f = T.erreurs[e?.code];
  try { return f ? f(d) : String(e?.message ?? e); } catch { return String(e?.message ?? e); }
}
