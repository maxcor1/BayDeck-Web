# Résultat de l'audit de sécurité (aperçu et terminal), 30 novembre 2026

Aucune faille d'isolation trouvée par lecture du code (bac à sable sans `allow-same-origin`, messages validés, sorties par `textContent`) ;
rien n'a été testé dans un vrai navigateur. Défauts relevés (A à X), état :

CORRIGÉS : A (regex quadratiques du CSS : classes bornées), F (jokers : résultats plafonnés), L (`> a*` ambigu : refusé), S (joker invalide :
ne lève plus), T (chemin invalide dans l'aperçu : attrapé).
RESTE À FAIRE : B (copie du tableau des balises à chaque script/style), C (colorateur lent sur 2 Mo de « <a » non fermés), D (aucune limite
de débit des messages du cadre), E (chemins manquants non dédupliqués dans la console), G (grep : motifs à retour arrière catastrophique),
H (cut -f 1-N énorme), I (joker `*a*a*…` polynomial), J (sleep non interruptible), K (`rm -rf /*` supprime tous les projets : le terminal agit sur
tout le disque ; envisager de confiner au projet), M (dossiers créés par faute de frappe : touch/cp/redirection), N (cp -r non atomique),
O (mv écrase en deux temps), P (le shell n'utilise pas Disque.groupe : 3 000 notifications pour cp -r), Q (`"\$HOME"` affiche un NUL),
R (plafond de sortie par commande seulement), U (U+202E accepté dans les noms), V, W (aucune CSP), X (\t ou \n dans un href).

**Mise à jour du 10 décembre 2026** : audit complet refait, voir `resultat-securite-2026-12-10.md` (D, G, K, U, W confirmés ; F, H, Q non reproduits).
