// Fonctions pures d'édition (comme dans les éditeurs de code) : commenter une ligne, dupliquer, déplacer, supprimer une ligne,
// fermeture automatique des paires, aller à une ligne. Chaque fonction reçoit le texte et la sélection et retourne
// { de, a, par, debut, fin } (remplacer texte[de, a) par `par`, puis sélectionner [debut, fin)), ou null si rien à faire.
// Testées avec `node --test`.

import { baliseOuverte, nomDeBalise, BALISES_VIDES } from './texte.js';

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
    if ((langue === 'html' || langue === 'xml') && (signe !== '"' || baliseOuverte(t, d) === null)) return null; // en HTML, seuls les guillemets d'une balise se ferment
    if (/\w/.test(avant) || (apres !== '' && /\w/.test(apres))) return null; // « l'arbre », « don't »
    if (signe === "'" && ['md', 'brut', undefined, null, 'txt'].includes(langue)) return null; // apostrophes du texte courant
    if (signe === '`' && !['js', 'ts', 'jsx', 'tsx', 'md', 'sh', 'sql', 'kt', 'go'].includes(langue)) return null;
  } else if (apres !== '' && /\w/.test(apres)) return null; // devant un mot : pas de fermant automatique
  return { de: d, a: f, par: `${signe}${ferme}`, debut: d + 1, fin: d + 1 };
}

/** On tape « > » après « <div class="a" » : écrit aussi la balise fermante (« </div> »). Pas pour les balises vides du HTML ni pour « /> ». */
export function fermetureBalise(t, d, f, langue) {
  if (d !== f || (langue !== 'html' && langue !== 'xml') || t[d - 1] === '/') return null;
  const ouverte = baliseOuverte(t, d);
  if (ouverte === null) return null;
  const nom = nomDeBalise(ouverte);
  if (!nom) return null;
  if (langue === 'html' && BALISES_VIDES.has(nom.toLowerCase())) return null;
  return { de: d, a: d, par: `></${nom}>`, debut: d + 1, fin: d + 1 };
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

const OUVRANTS = { '(': ')', '[': ']', '{': '}' };
const FERMANTS = { ')': '(', ']': '[', '}': '{' };
const TYPES_IGNORES = new Set(['commentaire', 'chaine', 'bloc', 'regex', 'code', 'interpolation']);
const PORTEE_CROCHETS = 50000;

/**
 * La parenthèse, le crochet ou l'accolade qui correspond à celui qui est sous le curseur ou juste avant lui.
 * Les signes dans les chaînes et les commentaires (`jetons`, facultatifs) ne comptent pas.
 * Retourne { a, b } (position du signe trouvé près du curseur, position de son correspondant) ou null.
 */
export function crochetCorrespondant(t, curseur, jetons = []) {
  const ignore = (pos) => {
    let x = 0; let y = jetons.length;
    while (x < y) { const m = (x + y) >> 1; if (jetons[m].f > pos) y = m; else x = m + 1; }
    return x < jetons.length && jetons[x].d <= pos && TYPES_IGNORES.has(jetons[x].t);
  };
  for (const a of [curseur, curseur - 1]) {
    const c = t[a];
    if (c === undefined || !(c in OUVRANTS || c in FERMANTS) || ignore(a)) continue;
    const avant = c in OUVRANTS;
    const ouvre = avant ? c : FERMANTS[c];
    const ferme = avant ? OUVRANTS[c] : c;
    let profondeur = 0;
    if (avant) {
      for (let i = a, fin = Math.min(t.length, a + PORTEE_CROCHETS); i < fin; i++) {
        const x = t[i];
        if ((x !== ouvre && x !== ferme) || ignore(i)) continue;
        profondeur += x === ouvre ? 1 : -1;
        if (profondeur === 0) return { a, b: i };
      }
    } else {
      for (let i = a, fin = Math.max(0, a - PORTEE_CROCHETS); i >= fin; i--) {
        const x = t[i];
        if ((x !== ouvre && x !== ferme) || ignore(i)) continue;
        profondeur += x === ferme ? 1 : -1;
        if (profondeur === 0) return { a, b: i };
      }
    }
    return null;
  }
  return null;
}

const MOTS_PLAN = new Set(['fn', 'struct', 'enum', 'trait', 'impl', 'mod', 'def', 'class', 'function', 'interface', 'type', 'func', 'sub', 'module', 'object', 'protocol', 'extension', 'fun', 'defp', 'defmodule', 'namespace', 'record']);
const MODIFICATEURS_PLAN = /^(?:(?:pub(?:\([^)]*\))?|async|export|default|public|private|protected|static|abstract|final|unsafe|const|extern)\s+)+/;
const SANS_PLAN = new Set(['html', 'xml', 'json', 'ini', 'toml', 'yaml', 'sql', 'make', 'dockerfile', 'css', 'scss', 'less', 'sh']);
const ARROW = /^(?:export\s+)?(?:const|let|var)\s+([\p{L}\p{N}_$]+)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[\p{L}\p{N}_$]+\s*=>)/u;

/**
 * Le plan d'un fichier : les titres en Markdown (décalés selon leur niveau), les définitions (fonctions, types, classes,
 * modules…) pour le code. Repérage simple par le début de la ligne, sans analyse complète du langage.
 * Retourne [{ ligne (à partir de 1), titre }].
 */
export function plan(texte, langue) {
  const sortie = [];
  if (langue !== 'md' && (!langue || SANS_PLAN.has(langue))) return sortie;
  let bloc = false;
  texte.split('\n').forEach((brute, i) => {
    const ligne = brute.trimStart();
    if (langue === 'md') {
      if (ligne.startsWith('```') || ligne.startsWith('~~~')) { bloc = !bloc; return; }
      const m = bloc ? null : /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?\s*$/.exec(ligne);
      if (m && m[2] !== '') sortie.push({ ligne: i + 1, titre: `${'  '.repeat(m[1].length - 1)}${m[2]}` });
      return;
    }
    if (ligne.startsWith('//') || ligne.startsWith('#') || ligne.startsWith('*') || ligne.startsWith('--')) return; // commentaire
    const fleche = ['js', 'ts', 'jsx', 'tsx'].includes(langue) ? ARROW.exec(ligne) : null;
    if (fleche) { sortie.push({ ligne: i + 1, titre: `function ${fleche[1]}` }); return; }
    const reste = ligne.replace(MODIFICATEURS_PLAN, '');
    const m = /^([a-z]+)\s+(.*)$/s.exec(reste) ?? /^(impl)$/.exec(reste);
    if (!m || !MOTS_PLAN.has(m[1])) return;
    const suite = m[2] ?? '';
    if (m[1] === 'impl') { sortie.push({ ligne: i + 1, titre: `impl ${suite.replace(/\{\s*$/, '').trim()}`.trimEnd() }); return; }
    const nom = /^[\p{L}\p{N}_:.<>$]+/u.exec(suite);
    if (nom) sortie.push({ ligne: i + 1, titre: `${m[1]} ${nom[0].replace(/[:.]+$/, '')}` });
  });
  return sortie;
}
