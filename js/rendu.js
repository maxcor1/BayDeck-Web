// Fabrique le HTML de la coloration pour une portion du texte : des <span class="t-…"> pour les jetons et
// un soulignement ondulé pour les problèmes. Fonction pure, testée : le TEXTE affiché doit toujours être
// exactement celui du fichier (la couche colorée est alignée caractère par caractère avec le champ de saisie).

export function echapper(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Premier jeton qui finit après `position` (jetons triés, sans chevauchement). */
function premierApres(jetons, position) {
  let a = 0; let b = jetons.length;
  while (a < b) { const m = (a + b) >> 1; if (jetons[m].f > position) b = m; else a = m + 1; }
  return a;
}

/**
 * @param texte     le texte entier
 * @param jetons    [{ d, f, t }] triés
 * @param de, a     la portion à rendre : texte[de, a)
 * @param soulignes [{ d, f, severite }] : les problèmes à souligner (triés par début)
 * @param marques   [{ d, f, courante }] : les résultats de la recherche (triés, sans chevauchement)
 * @param crochets  [position] : les deux signes d'une paire (parenthèse, crochet, accolade) à mettre en valeur
 */
export function htmlDeCoupe(texte, jetons, de, a, soulignes = [], marques = [], crochets = []) {
  if (a <= de) return '';
  const points = new Set([de, a]);
  const dansCoupe = [];
  for (let k = premierApres(jetons, de); k < jetons.length && jetons[k].d < a; k++) {
    dansCoupe.push(jetons[k]);
    points.add(Math.max(jetons[k].d, de));
    points.add(Math.min(jetons[k].f, a));
  }
  const problemes = [];
  for (const s of soulignes) {
    if (s.f <= de || s.d >= a) continue;
    problemes.push(s);
    points.add(Math.max(s.d, de));
    points.add(Math.min(s.f, a));
  }
  const trouvees = [];
  for (const m of marques) {
    if (m.f <= de || m.d >= a) continue;
    trouvees.push(m);
    points.add(Math.max(m.d, de));
    points.add(Math.min(m.f, a));
  }
  const paire = crochets.filter((p) => p >= de && p < a);
  for (const p of paire) { points.add(p); points.add(p + 1); }
  const bornes = [...points].sort((x, y) => x - y);
  let sortie = '';
  let tk = 0;
  for (let k = 0; k + 1 < bornes.length; k++) {
    const x = bornes[k]; const y = bornes[k + 1];
    while (tk < dansCoupe.length && dansCoupe[tk].f <= x) tk++;
    const jeton = dansCoupe[tk] && dansCoupe[tk].d <= x ? dansCoupe[tk] : null;
    let gravite = null;
    for (const p of problemes) if (p.d <= x && p.f >= y && p.f > p.d) { if (gravite !== 'erreur') gravite = p.severite; }
    const texteSegment = echapper(texte.slice(x, y));
    const marque = trouvees.find((m) => m.d <= x && m.f >= y);
    const crochet = paire.includes(x);
    if (!jeton && !gravite && !marque && !crochet) { sortie += texteSegment; continue; }
    const classes = [jeton ? `t-${jeton.t}` : '', gravite ? `diag-${gravite}` : '', marque ? (marque.courante ? 'rech rech-courante' : 'rech') : '', crochet ? 'crochet' : ''].filter(Boolean).join(' ');
    sortie += `<span class="${classes}">${texteSegment}</span>`;
  }
  return sortie;
}
