// Les en-têtes HTTP à envoyer avec la page quand BayDeck est mis en ligne (voir deploiement/LISEZMOI.md).
// Source unique : `_headers` (Netlify, Cloudflare Pages), `nginx.conf` et les tests (`EN_TETES=1`) en sont tirés / comparés à ce fichier.
//
// Ce qui n'y est PAS, volontairement : une règle `Content-Security-Policy` complète (script-src, style-src…). Les cadres d'aperçu (`srcdoc`)
// héritent de la règle de la page qui les contient : une règle stricte bloquerait les scripts, styles et images des projets (voir
// audits/resultat-securite-2026-12-10.md). Seule `frame-ancestors` est mise : elle ne concerne que la page elle-même.
export const EN_TETES = {
  // Personne ne peut intégrer BayDeck dans un cadre (détournement de clics) ; `X-Frame-Options` pour les navigateurs anciens.
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  // L'adresse de l'IDE n'est pas envoyée aux sites que l'aperçu contacte.
  'Referrer-Policy': 'no-referrer',
  // Les fenêtres ouvertes depuis l'aperçu n'ont aucun lien avec l'IDE.
  'Cross-Origin-Opener-Policy': 'same-origin',
};
// À activer seulement en HTTPS, une fois sûr de rester en HTTPS : 'Strict-Transport-Security': 'max-age=31536000'
