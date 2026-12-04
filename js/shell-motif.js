// Motifs « étendus » du shell (shopt -s extglob) : @(a|b), ?(a|b), *(a|b), +(a|b), !(a|b), avec jokers, classes [..] et groupes imbriqués.
// Un motif étendu ne se traduit pas en expression régulière (« !(…) » n'existe pas telle quelle) : on le lit en arbre et on le fait
// correspondre à la main, avec un plafond de pas pour qu'un motif vicieux ne gèle pas la page.

const CLASSES = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f' };
const PLAFOND = 300000;
const memo = new Map();

/** Vrai si le texte contient un groupe étendu : « @( », « ?( », « *( », « +( » ou « !( ». */
export const aGroupeEtendu = (t) => /[@?*+!]\(/.test(t);

/** La classe « [...] » qui commence en motif[i] : { re: RegExp d'un seul caractère, fin: indice du « ] » }, ou null si elle n'est pas fermée. */
function lireClasse(motif, i, nocase) {
  let j = i + 1;
  if (motif[j] === '!' || motif[j] === '^') j++;
  if (motif[j] === ']') j++;
  while (j < motif.length && motif[j] !== ']') {
    if (motif[j] === '[' && motif[j + 1] === ':') { const f = motif.indexOf(':]', j + 2); if (f > 0) { j = f + 2; continue; } }
    j++;
  }
  if (j >= motif.length) return null;
  let classe = motif.slice(i + 1, j); let nie = false;
  if (classe[0] === '!' || classe[0] === '^') { nie = true; classe = classe.slice(1); }
  classe = classe.replace(/\[:(\w+):\]/g, (t, nom) => CLASSES[nom] ?? '').replace(/\\/g, '\\\\').replace(/\]/g, (k, pos) => (pos === 0 ? '\\]' : k));
  try { return { re: new RegExp(`^[${nie ? '^' : ''}${classe}]$`, nocase ? 'si' : 's'), fin: j }; } catch { return null; }
}

/** Lit le motif en arbre : suite d'éléments { k: 'c' (caractère), '?', '*', 'cl' (classe), 'g' (groupe étendu) }. */
function lire(motif, { echap, nocase }) {
  let i = 0;
  function sequence(dansGroupe) {
    const items = [];
    while (i < motif.length) {
      const c = motif[i];
      if (dansGroupe && (c === '|' || c === ')')) break;
      if (c === '\\' && echap && i + 1 < motif.length) { items.push({ k: 'c', c: motif[i + 1] }); i += 2; continue; }
      if ('@?*+!'.includes(c) && motif[i + 1] === '(') {
        const depart = i; i += 2;
        const alts = [sequence(true)];
        while (motif[i] === '|') { i++; alts.push(sequence(true)); }
        if (motif[i] === ')') { i++; items.push({ k: 'g', t: c, alts }); continue; }
        i = depart; // groupe jamais fermé : le signe est un joker ou un caractère ordinaire, et « ( » un caractère ordinaire
        items.push(c === '?' ? { k: '?' } : c === '*' ? { k: '*' } : { k: 'c', c }); i++; continue;
      }
      if (c === '*') { items.push({ k: '*' }); i++; continue; }
      if (c === '?') { items.push({ k: '?' }); i++; continue; }
      if (c === '[') { const cl = lireClasse(motif, i, nocase); if (cl) { items.push({ k: 'cl', re: cl.re }); i = cl.fin + 1; continue; } }
      items.push({ k: 'c', c }); i++;
    }
    return items;
  }
  return sequence(false);
}

/**
 * Un motif étendu prêt à servir : `.test(texte)` dit si le texte entier correspond.
 * `segment` : un nom de fichier (« * », « ? » et « !(…) » ne franchissent jamais un « / »). `echap` : « \x » est le caractère x.
 */
export function motifEtendu(motif, { segment = false, echap = true, nocase = false } = {}) {
  const cle = `${segment ? 1 : 0}${echap ? 1 : 0}${nocase ? 1 : 0}${motif}`;
  let m = memo.get(cle);
  if (m) return m;
  const arbre = lire(motif, { echap, nocase });
  const egal = nocase ? (a, b) => a === b || a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
  m = {
    test(texte) {
      const s = [...texte]; const n = s.length; let pas = 0;
      const hors = (c) => segment && c === '/';
      // suite(items, idx, pos, k) : les éléments items[idx…] couvrent s[pos…] puis k(position atteinte) doit réussir
      function suite(items, idx, pos, k) {
        if (++pas > PLAFOND) return false;
        if (idx === items.length) return k(pos);
        const it = items[idx];
        switch (it.k) {
          case 'c': return pos < n && egal(s[pos], it.c) && suite(items, idx + 1, pos + 1, k);
          case '?': return pos < n && !hors(s[pos]) && suite(items, idx + 1, pos + 1, k);
          case 'cl': return pos < n && it.re.test(s[pos]) && suite(items, idx + 1, pos + 1, k);
          case '*': {
            for (let e = pos; e <= n; e++) { if (suite(items, idx + 1, e, k)) return true; if (e < n && hors(s[e])) break; }
            return false;
          }
          default: return groupe(items, idx, pos, k);
        }
      }
      function unAlt(it, pos, k) { for (const a of it.alts) if (suite(a, 0, pos, k)) return true; return false; }
      function groupe(items, idx, pos, k) {
        const it = items[idx]; const apres = (p) => suite(items, idx + 1, p, k);
        switch (it.t) {
          case '@': return unAlt(it, pos, apres);
          case '?': return unAlt(it, pos, apres) || apres(pos);
          case '*': case '+': {
            const rep = (p, fait) => ((fait || it.t === '*') && apres(p)) || unAlt(it, p, (q) => q > p && rep(q, true));
            return rep(pos, false);
          }
          default: { // « !(…) » : n'importe quel texte qui n'est PAS l'un des choix, jusqu'à une fin qui permet de finir le motif
            for (let e = pos; e <= n; e++) {
              if (!unAlt(it, pos, (q) => q === e) && apres(e)) return true;
              if (e < n && hors(s[e])) break;
            }
            return false;
          }
        }
      }
      return suite(arbre, 0, 0, (p) => p === n);
    },
  };
  if (memo.size > 1000) memo.clear();
  memo.set(cle, m);
  return m;
}
