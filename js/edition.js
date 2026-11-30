// Fonctions pures d'édition (comme dans les éditeurs de code) : commenter une ligne, dupliquer, déplacer, supprimer une ligne,
// fermeture automatique des paires, aller à une ligne. Chaque fonction reçoit le texte et la sélection et retourne
// { de, a, par, debut, fin } (remplacer texte[de, a) par `par`, puis sélectionner [debut, fin)), ou null si rien à faire.
// Testées avec `node --test`.

const COMMENTAIRES = {
  js: '//', ts: '//', jsx: '//', tsx: '//', rs: '//', go: '//', c: '//', cpp: '//', cs: '//', java: '//', kt: '//', swift: '//', dart: '//', php: '//', scss: '//', less: '//',
  py: '#', rb: '#', sh: '#', yaml: '#', toml: '#', ini: '#', dockerfile: '#', make: '#', sql: '--', lua: '--',
};
const BLOC = { css: ['/*', '*/'], html: ['<!--', '-->'], xml: ['<!--', '-->'], md: ['<!--', '-->'], json: null };

/** Le début et la fin des lignes touchées par la sélection [d, f]. */
function lignesTouchees(t, d, f) {
  const debut = t.lastIndexOf('\n', d - 1) + 1;
  const apres = f > d && t[f - 1] === '\n' ? f - 1 : f; // une sélection qui finit juste après un « \n » ne touche pas la ligne suivante
  let fin = t.indexOf('\n', apres);
  if (fin < 0) fin = t.length;
  return { debut, fin };
}

/** Commente ou décommente les lignes sélectionnées (Ctrl + /). Langage sans commentaire de ligne (CSS, HTML) : commentaire de bloc. */
export function basculerCommentaire(t, d, f, langue) {
  const { debut, fin } = lignesTouchees(t, d, f);
  const lignes = t.slice(debut, fin).split('\n');
  const marque = COMMENTAIRES[langue];
  let nouvelles;
  if (marque) {
    const utiles = lignes.filter((l) => l.trim() !== '');
    if (utiles.length === 0) return null;
    const tousCommentes = utiles.every((l) => l.trimStart().startsWith(marque));
    if (tousCommentes) {
      nouvelles = lignes.map((l) => { const i = l.indexOf(marque); return i < 0 || l.slice(0, i).trim() !== '' ? l : l.slice(0, i) + l.slice(i + marque.length).replace(/^ /, ''); });
    } else {
      const indent = Math.min(...utiles.map((l) => l.length - l.trimStart().length));
      nouvelles = lignes.map((l) => (l.trim() === '' ? l : `${l.slice(0, indent)}${marque} ${l.slice(indent)}`));
    }
  } else if (BLOC[langue]) {
    const [o, c] = BLOC[langue];
    const texte = lignes.join('\n');
    const m = texte.trim();
    nouvelles = (m.startsWith(o) && m.endsWith(c))
      ? [texte.replace(o, '').replace(new RegExp(`${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\s\\S]*${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`), '').replace(/^ /, '').replace(/ $/, '')]
      : [`${o} ${texte} ${c}`];
    nouvelles = nouvelles[0].split('\n');
  } else return null;
  const par = nouvelles.join('\n');
  const delta = par.length - (fin - debut);
  return { de: debut, a: fin, par, debut: d === f ? Math.max(debut, d + (nouvelles[0].length - lignes[0].length)) : debut, fin: d === f ? Math.max(debut, d + (nouvelles[0].length - lignes[0].length)) : fin + delta };
}

/** Duplique les lignes sélectionnées au-dessous (Maj + Alt + Bas). */
export function dupliquerLignes(t, d, f) {
  const { debut, fin } = lignesTouchees(t, d, f);
  const bloc = t.slice(debut, fin);
  return { de: fin, a: fin, par: `\n${bloc}`, debut: d + bloc.length + 1, fin: f + bloc.length + 1 };
}

/** Déplace les lignes sélectionnées vers le haut (sens = -1) ou le bas (sens = 1) (Alt + flèches). */
export function deplacerLignes(t, d, f, sens) {
  const { debut, fin } = lignesTouchees(t, d, f);
  if (sens < 0) {
    if (debut === 0) return null;
    const debutPrec = t.lastIndexOf('\n', debut - 2) + 1;
    const prec = t.slice(debutPrec, debut - 1);
    const bloc = t.slice(debut, fin);
    return { de: debutPrec, a: fin, par: `${bloc}\n${prec}`, debut: d - (prec.length + 1), fin: f - (prec.length + 1) };
  }
  if (fin >= t.length) return null;
  let finSuiv = t.indexOf('\n', fin + 1);
  if (finSuiv < 0) finSuiv = t.length;
  const suiv = t.slice(fin + 1, finSuiv);
  const bloc = t.slice(debut, fin);
  return { de: debut, a: finSuiv, par: `${suiv}\n${bloc}`, debut: d + suiv.length + 1, fin: f + suiv.length + 1 };
}

/** Supprime les lignes sélectionnées (Ctrl + Maj + K). */
export function supprimerLignes(t, d, f) {
  const { debut, fin } = lignesTouchees(t, d, f);
  const de = fin < t.length ? debut : Math.max(0, debut - 1);
  const a = fin < t.length ? fin + 1 : fin;
  return { de, a, par: '', debut: de, fin: de };
}

const PAIRES = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };

/**
 * Frappe d'un signe : ouvrant → ajoute le fermant (ou entoure la sélection) ; fermant déjà présent juste après → on passe dessus.
 * Pour les guillemets, rien dans un mot (« l'» de « l'arbre »). Retourne null si la frappe doit rester normale.
 */
export function fermetureAuto(t, d, f, signe, langue) {
  const apres = t[f] ?? '';
  const avant = d > 0 ? t[d - 1] : '';
  if (d === f && apres === signe && Object.values(PAIRES).includes(signe) && (signe in PAIRES ? true : true)) {
    // on tape un fermant qui est déjà là : on le saute
    if (!(signe in PAIRES) || signe === '"' || signe === "'" || signe === '`') return { de: d, a: d, par: '', debut: d + 1, fin: d + 1 };
    return null;
  }
  if (!(signe in PAIRES)) return d === f && apres === signe ? { de: d, a: d, par: '', debut: d + 1, fin: d + 1 } : null;
  const ferme = PAIRES[signe];
  if (d !== f) { const sel = t.slice(d, f); return { de: d, a: f, par: `${signe}${sel}${ferme}`, debut: d + 1, fin: f + 1 }; } // entoure la sélection
  const guillemet = signe === '"' || signe === "'" || signe === '`';
  if (guillemet) {
    if (/\w/.test(avant) || (apres !== '' && /\w/.test(apres))) return null; // « l'arbre », « don't »
    if (signe === "'" && ['md', 'brut', undefined, null, 'txt'].includes(langue)) return null; // apostrophes du texte courant
    if (signe === '`' && !['js', 'ts', 'jsx', 'tsx', 'md', 'sh', 'sql', 'kt', 'go'].includes(langue)) return null;
  } else if (apres !== '' && /\w/.test(apres)) return null; // devant un mot : pas de fermant automatique
  return { de: d, a: f, par: `${signe}${ferme}`, debut: d + 1, fin: d + 1 };
}

/** Efface un ouvrant juste suivi de son fermant d'un seul coup (Retour arrière entre « ( » et « ) »). */
export function effacementPaire(t, d, f) {
  if (d !== f || d === 0) return null;
  const o = t[d - 1];
  return o in PAIRES && t[d] === PAIRES[o] ? { de: d - 1, a: d + 1, par: '', debut: d - 1, fin: d - 1 } : null;
}

/** Aller à la ligne `n` (à partir de 1), colonne 1 : retourne la position, ou null si le numéro est invalide. */
export function positionDeLigne(t, n) {
  if (!Number.isInteger(n) || n < 1) return null;
  let pos = 0;
  for (let i = 1; i < n; i++) { const k = t.indexOf('\n', pos); if (k < 0) return t.length; pos = k + 1; }
  return pos;
}
