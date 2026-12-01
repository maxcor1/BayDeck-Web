// Vérification de la syntaxe JavaScript par le moteur du navigateur lui-même : aucune bibliothèque, et AUCUN code n'est exécuté
// (le texte est seulement « compilé » en fonction, jamais appelée). Le moteur dit s'il y a une erreur et laquelle, mais pas où :
// la ligne est retrouvée en cherchant le plus court début du texte qui a déjà une vraie erreur (et non un simple « fin trop tôt »).
// Fonctions pures, testées avec `node --test`.

import { colorer } from './coloration.js';

const FonctionAsync = Object.getPrototypeOf(async function () { /* sert seulement à obtenir le constructeur */ }).constructor;

/** Le texte d'un module rendu lisible comme un corps de fonction : « import » / « export » effacés (mêmes lignes, mêmes colonnes). */
export function neutraliser(texte) {
  const blanc = (m) => m.replace(/[^\n]/g, ' ');
  return texte
    .replace(/^([ \t]*)import[ \t]*(?:[\w$*{}\s,]*?[ \t\n]from[ \t]*)?(['"])[^'"\n]*\2[ \t]*(?:with[ \t]*\{[^}]*\})?;?/gm, blanc) // import a from 'x' ; import 'x'
    .replace(/^([ \t]*)export[ \t]*(?:\*(?:[ \t]+as[ \t]+[\w$]+)?[ \t]+from|\{[^}]*\}[ \t]*(?:from[ \t]*(['"])[^'"\n]*\2)?)[ \t]*;?/gm, blanc) // export * from 'x' ; export { a }
    .replace(/^([ \t]*)export[ \t]+default[ \t]+/gm, (m, e) => `${e}void${' '.repeat(m.length - e.length - 4)}`)
    .replace(/^([ \t]*)export[ \t]+(?=(?:async|function|class|const|let|var)\b)/gm, (m) => ' '.repeat(m.length))
    .replace(/\bimport\.meta\b/g, 'undefined  ');
}

const compile = (code) => { try { new FonctionAsync(code); return null; } catch (e) { return e instanceof SyntaxError ? e.message : null; } }; // eslint-disable-line no-new
const incomplet = (message) => /end of input|unterminated|Unterminated/i.test(message);
// Le moteur enveloppe le texte dans une fonction : une construction non terminée est alors signalée sur « ) » ou « } » de l'enveloppe.
const DE_L_ENVELOPPE = /^Unexpected token '[)}]'$/;

/** Les signes fermants qui manquent à la fin de `code` (hors chaînes, commentaires et expressions régulières). */
function fermetures(code, jetons) {
  const pile = [];
  let k = 0;
  for (let i = 0; i < code.length; i++) {
    while (k < jetons.length && jetons[k].f <= i) k++;
    if (k < jetons.length && jetons[k].d <= i && ['chaine', 'commentaire', 'regex', 'interpolation'].includes(jetons[k].t)) { i = jetons[k].f - 1; continue; }
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') pile.push(c === '(' ? ')' : c === '[' ? ']' : '}');
    else if (c === ')' || c === ']' || c === '}') pile.pop();
  }
  return pile.reverse().join('');
}

/**
 * Cherche une erreur de syntaxe. Retourne null si le code est valide, sinon { d, f, message } : la ligne de l'erreur
 * (positions dans `texte`) et le message du moteur.
 */
export function verifierSyntaxeJs(texte) {
  if (texte.trim() === '') return null;
  const code = neutraliser(texte);
  const complet = compile(code);
  if (complet === null) return null;
  const lignes = code.split('\n');
  const debuts = [];
  let pos = 0;
  for (const l of lignes) { debuts.push(pos); pos += l.length + 1; }
  const plage = (i) => {
    const l = lignes[i];
    const d = debuts[i] + (l.length - l.trimStart().length);
    return { d, f: Math.max(d + 1, debuts[i] + l.trimEnd().length) };
  };
  const dernier = () => { let i = lignes.length - 1; while (i > 0 && lignes[i].trim() === '') i--; return i; };
  if (incomplet(complet)) return { ...plage(dernier()), message: complet }; // le texte se termine avant la fin d'une construction
  const debut = (n) => lignes.slice(0, n).join('\n');
  if (!DE_L_ENVELOPPE.test(complet)) {
    // Le plus petit début du texte qui donne déjà CE message (un début trop court donne un autre message : fin trop tôt, ou « ) » de l'enveloppe).
    let bas = 1; let haut = lignes.length;
    while (bas < haut) {
      const milieu = (bas + haut) >> 1;
      if (compile(debut(milieu)) === complet) haut = milieu; else bas = milieu + 1;
    }
    return { ...plage(haut - 1), message: complet };
  }
  // Message ambigu (« ) » ou « } » inattendu) : on complète chaque début par ses fermetures manquantes et on garde la première
  // ligne qui contient ce signe et pour laquelle l'erreur est bien là.
  const signe = complet[18];
  const jetons = colorer(code, 'js').tokens;
  for (let n = 1; n <= lignes.length; n++) {
    if (!lignes[n - 1].includes(signe)) continue;
    const p = debut(n);
    if (compile(p + fermetures(p, jetons)) === complet) return { ...plage(n - 1), message: complet };
  }
  return { ...plage(dernier()), message: complet };
}
