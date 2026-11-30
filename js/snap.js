// Aimantation des fenêtres : pendant un déplacement ou un redimensionnement, un bord proche d'un
// bord de l'espace de travail ou d'une autre fenêtre « colle » dessus. Fonctions pures (sans page),
// testées avec `node --test`.
// Un rectangle est { x, y, w, h } en pixels.

export const SEUIL = 10;
export const TAILLE_MINI = { w: 180, h: 110 };

/** Positions verticales (x) puis horizontales (y) où l'on peut coller : bords de l'espace et des autres fenêtres. */
function cibles(limites, autres) {
  const xs = [0, limites.w];
  const ys = [0, limites.h];
  for (const r of autres) {
    xs.push(r.x, r.x + r.w);
    ys.push(r.y, r.y + r.h);
  }
  return { xs, ys };
}

/** Le décalage (positif ou négatif) qui amène une des `valeurs` sur la cible la plus proche, ou 0. */
function meilleurDecalage(valeurs, positions, seuil) {
  let meilleur = 0;
  let distance = seuil + 1;
  for (const v of valeurs) {
    for (const p of positions) {
      const d = p - v;
      if (Math.abs(d) < distance) {
        distance = Math.abs(d);
        meilleur = d;
      }
    }
  }
  return distance <= seuil ? meilleur : 0;
}

/** Déplace le rectangle `r` en le collant aux bords proches. Il reste dans l'espace de travail. */
export function aimanterDeplacement(r, limites, autres, seuil = SEUIL) {
  const { xs, ys } = cibles(limites, autres);
  const dx = meilleurDecalage([r.x, r.x + r.w], xs, seuil);
  const dy = meilleurDecalage([r.y, r.y + r.h], ys, seuil);
  return { ...r, x: r.x + dx, y: r.y + dy };
}

/**
 * Redimensionne : `bords` dit quels bords bougent ({ gauche, droite, haut, bas } en booléens).
 * Seuls ces bords sont collés ; la taille ne descend jamais sous le minimum.
 */
export function aimanterRedimension(r, bords, limites, autres, seuil = SEUIL) {
  const { xs, ys } = cibles(limites, autres);
  let gauche = r.x;
  let droite = r.x + r.w;
  let haut = r.y;
  let bas = r.y + r.h;
  if (bords.gauche) gauche += meilleurDecalage([gauche], xs, seuil);
  if (bords.droite) droite += meilleurDecalage([droite], xs, seuil);
  if (bords.haut) haut += meilleurDecalage([haut], ys, seuil);
  if (bords.bas) bas += meilleurDecalage([bas], ys, seuil);
  return { x: gauche, y: haut, w: droite - gauche, h: bas - haut };
}

/** Garde le rectangle entièrement dans l'espace de travail (déplacement). */
export function garderDedans(r, limites) {
  const w = Math.min(r.w, limites.w);
  const h = Math.min(r.h, limites.h);
  const x = Math.min(Math.max(r.x, 0), limites.w - w);
  const y = Math.min(Math.max(r.y, 0), limites.h - h);
  return { x, y, w, h };
}

/**
 * Calcule le rectangle après redimensionnement par `bords` quand le pointeur a bougé de (dx, dy).
 * Garde la taille minimale (le bord opposé ne bouge pas) et reste dans l'espace de travail.
 */
export function redimensionner(depart, bords, dx, dy, limites, mini = TAILLE_MINI) {
  let gauche = depart.x;
  let droite = depart.x + depart.w;
  let haut = depart.y;
  let bas = depart.y + depart.h;
  if (bords.gauche) gauche = Math.min(Math.max(depart.x + dx, 0), droite - mini.w);
  if (bords.droite) droite = Math.max(Math.min(droite + dx, limites.w), gauche + mini.w);
  if (bords.haut) haut = Math.min(Math.max(depart.y + dy, 0), bas - mini.h);
  if (bords.bas) bas = Math.max(Math.min(bas + dy, limites.h), haut + mini.h);
  return { x: gauche, y: haut, w: droite - gauche, h: bas - haut };
}
