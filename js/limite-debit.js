// Limite de débit (« seau à jetons ») : laisse passer une rafale au plus de `capacite` événements, puis `parSeconde` par seconde.
// Sert à protéger l'IDE des messages envoyés en boucle par une page d'aperçu piégée (sans limite, chaque message coûte un
// dessin et l'onglet se fige pendant des dizaines de secondes). Sans page : `maintenant` peut être remplacée dans les tests.

/**
 * @param {{capacite?: number, parSeconde?: number, maintenant?: () => number}} options
 * @returns {{ admettre(): boolean, ignores(): number, remettreAZero(): void }}
 *   `admettre()` dit si l'événement passe ; `ignores()` compte les refusés depuis le dernier `remettreAZero()`.
 */
export function creerLimiteDeDebit({ capacite = 600, parSeconde = 300, maintenant = () => Date.now() } = {}) {
  let jetons = capacite;
  let dernier = maintenant();
  let refuses = 0;
  return {
    admettre() {
      const t = maintenant();
      if (t > dernier) { jetons = Math.min(capacite, jetons + ((t - dernier) / 1000) * parSeconde); dernier = t; }
      else if (t < dernier) dernier = t; // horloge reculée : on repart de là
      if (jetons >= 1) { jetons -= 1; return true; }
      refuses++;
      return false;
    },
    ignores: () => refuses,
    remettreAZero() { refuses = 0; },
  };
}
