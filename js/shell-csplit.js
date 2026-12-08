// `csplit` de GNU coreutils : analyse des motifs, noms de fichiers (-b, -n) et découpage. Même comportement que coreutils 9.12 — mêmes messages (en anglais),
// même ordre des opérations (le fichier de sortie est créé avant la recherche ; une erreur ferme le fichier en cours, écrit sa taille puis efface les
// fichiers créés sauf avec -k ; avec « {*} » la fin des lignes n'est pas une erreur pour une expression régulière, mais en est une pour un numéro de ligne).
// Chaque cas a été comparé au vrai outil (tests/shell-divers-csplit-cas.json).

import { regexPosix } from './shell-texte.js';

/** Une erreur qui arrête csplit tout de suite (message déjà formulé, sans le préfixe « csplit: »). */
export class ErreurCsplit extends Error {
  constructor(message, { essayer = false } = {}) { super(message); this.essayer = essayer; }
}

/** quote() de GNU en locale UTF-8 : entre ‘ ’, avec \\ pour une barre oblique inverse et \n, \t… pour les caractères de contrôle. */
const quote = (s) => `‘${[...String(s)].map((c) => {
  if (c === '\\') return '\\\\';
  const n = c.codePointAt(0);
  if (n === 10) return '\\n'; if (n === 9) return '\\t'; if (n === 13) return '\\r'; if (n === 11) return '\\v'; if (n === 12) return '\\f'; if (n === 7) return '\\a'; if (n === 8) return '\\b';
  return n < 32 || n === 127 ? `\\${n.toString(8).padStart(3, '0')}` : c;
}).join('')}’`;

/** Le message de la bibliothèque regex de GNU pour une expression basique invalide (ou `null` si elle est valide). */
function diagnostiquerBre(p) {
  if (p === '[') return 'Invalid regular expression';
  if (/(^|[^\\])(\\\\)*\\$/.test(p)) return 'Trailing backslash';
  let ouvertes = 0; let fermees = 0; let groupesFermes = 0; const pile = [];
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '[') {
      let j = i + 1;
      if (p[j] === '^') j++;
      if (p[j] === ']') j++;
      let ferme = false;
      while (j < p.length) {
        if (p[j] === '[' && /[:.=]/.test(p[j + 1] ?? '')) { const f = p.indexOf(`${p[j + 1]}]`, j + 2); if (f < 0) return 'Unmatched [, [^, [:, [., or [='; j = f + 2; continue; }
        if (p[j] === ']') { ferme = true; break; }
        j++;
      }
      if (!ferme) return 'Unmatched [, [^, [:, [., or [=';
      i = j; continue;
    }
    if (c !== '\\') continue;
    const d = p[++i];
    if (d === '(') { ouvertes++; pile.push(1); }
    else if (d === ')') { if (pile.length === 0) return 'Unmatched ) or \\)'; pile.pop(); fermees++; groupesFermes++; }
    else if (/[1-9]/.test(d)) { if (Number(d) > groupesFermes) return 'Invalid back reference'; }
    else if (d === '{') {
      const f = p.indexOf('\\}', i + 1);
      if (f < 0) return 'Unmatched \\{';
      const m = /^(\d*)(?:(,)(\d*))?$/.exec(p.slice(i + 1, f));
      if (!m || (m[1] === '' && m[2] === undefined) || (m[1] === '' && m[2] !== undefined && m[3] === '' )) return 'Invalid content of \\{\\}';
      const mini = m[1] === '' ? 0 : Number(m[1]); const maxi = m[2] === undefined ? mini : (m[3] === '' ? Infinity : Number(m[3]));
      if (mini > 32767 || (maxi !== Infinity && maxi > 32767)) return 'Regular expression too big';
      if (mini > maxi) return 'Invalid content of \\{\\}';
      i = f + 1;
    }
  }
  if (pile.length > 0) return 'Unmatched ( or \\(';
  return null;
}
const MAX_ENTIER = 9223372036854775807n;

/** Un entier décimal à la façon de xstrtoimax / xstrtoumax : espaces et « + » permis au début ; `null` si invalide. */
const entier = (texte, { signe = false } = {}) => {
  const m = (signe ? /^[ \t\n\v\f\r]*[+-]?\d+$/ : /^[ \t\n\v\f\r]*\+?\d+$/).exec(texte);
  return m ? BigInt(texte.trim().replace(/^\+/, '')) : null;
};

/**
 * Les motifs de la ligne de commande (parse_patterns). Retourne `{ controles, avertissements }` ; lève ErreurCsplit.
 * Un contrôle : { regexpr, ignore, re, offset (BigInt→Number), lignes, repeat, forever, argnum, arg }.
 */
export function analyserMotifs(args) {
  const controles = []; const avertissements = [];
  let dernier = 0n;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    let p;
    if (a[0] === '/' || a[0] === '%') {
      const delim = a[0];
      const fermeture = a.lastIndexOf(delim);
      if (fermeture < 1) throw new ErreurCsplit(`${/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : quote(a)}: closing delimiter '${delim}' missing`);
      p = { regexpr: true, ignore: delim === '%', offset: 0, repeat: 0, forever: false, argnum: i, arg: a, lignes: 0 };
      const corps = a.slice(1, fermeture);
      const probleme = diagnostiquerBre(corps);
      if (probleme) throw new ErreurCsplit(`${quote(a)}: invalid regular expression: ${probleme}`);
      try { p.re = regexPosix(corps.replace(/\\\{,/g, '\\{0,')); } catch (e) { // GNU accepte « \{,n\} » comme « \{0,n\} »
        const detail = { crochet: 'Unmatched [, [^, [:, [., or [=', barre: 'Trailing backslash', classe: 'Invalid character class name' }[e.code] ?? 'Invalid regular expression';
        throw new ErreurCsplit(`${quote(a)}: invalid regular expression: ${detail}`);
      }
      const reste = a.slice(fermeture + 1);
      if (reste !== '') {
        const v = entier(reste, { signe: true });
        if (v === null || v > MAX_ENTIER || v < -MAX_ENTIER - 1n) throw new ErreurCsplit(`${quote(a)}: integer expected after delimiter`);
        p.offset = Number(v);
      }
    } else {
      const v = entier(a);
      if (v === null || v > MAX_ENTIER) throw new ErreurCsplit(`${quote(a)}: invalid pattern`);
      if (v === 0n) throw new ErreurCsplit(`${a}: line number must be greater than zero`);
      if (v < dernier) throw new ErreurCsplit(`line number ${quote(a)} is smaller than preceding line number, ${dernier}`);
      if (v === dernier) avertissements.push(`warning: line number ${quote(a)} is the same as preceding line number`);
      dernier = v;
      p = { regexpr: false, ignore: false, offset: 0, repeat: 0, forever: false, argnum: i, arg: a, lignes: Number(v) };
    }
    controles.push(p);
    if (i + 1 < args.length && args[i + 1][0] === '{') {
      i++;
      const r = args[i];
      if (r[r.length - 1] !== '}') throw new ErreurCsplit(`${quote(r)}: '}' is required in repeat count`);
      const interieur = r.slice(1, -1);
      if (interieur === '*') p.forever = true;
      else {
        const n = entier(interieur);
        if (n === null || n > MAX_ENTIER) throw new ErreurCsplit(`${quote(r.slice(0, -1))}}: integer required between '{' and '}'`);
        p.repeat = Number(n);
      }
    }
  }
  return { controles, avertissements };
}

/** sprintf pour le format de suffixe (-b) : une seule conversion %d %i %u %o %x %X avec drapeaux - 0 ' #, largeur et précision. Lève ErreurCsplit si le format est invalide. */
export function analyserFormatSuffixe(format) {
  let trouve = null;
  for (let i = 0; i < format.length; i++) {
    if (format[i] !== '%') continue;
    if (format[i + 1] === '%') { i++; continue; }
    if (trouve) throw new ErreurCsplit('too many % conversion specifications in suffix');
    let j = i + 1; let drapeaux = 0; const flags = { moins: false, zero: false };
    for (;; j++) {
      if (format[j] === '-') flags.moins = true;
      else if (format[j] === '0') flags.zero = true;
      else if (format[j] === "'") drapeaux |= 1;
      else if (format[j] === '#') drapeaux |= 2;
      else break;
    }
    let largeur = ''; while (/\d/.test(format[j] ?? '')) largeur += format[j++];
    let precision = null;
    if (format[j] === '.') { j++; precision = ''; while (/\d/.test(format[j] ?? '')) precision += format[j++]; }
    const conv = format[j];
    let compatibles = 1;
    if (conv === undefined) throw new ErreurCsplit('missing conversion specifier in suffix');
    if ('di'.includes(conv) || conv === 'u') compatibles = 1;
    else if ('oxX'.includes(conv)) compatibles = 2;
    else {
      const code = conv.charCodeAt(0);
      throw new ErreurCsplit(code >= 32 && code < 127 ? `invalid conversion specifier in suffix: ${conv}` : `invalid conversion specifier in suffix: \\${code.toString(8).padStart(3, '0')}`);
    }
    if (drapeaux & ~compatibles) throw new ErreurCsplit(`invalid flags in conversion specification: %${drapeaux & ~compatibles & 2 ? '#' : "'"}${conv}`);
    trouve = { debut: i, fin: j + 1, flags, drapeaux, largeur: largeur === '' ? 0 : Number(largeur), precision: precision === null ? null : Number(precision || 0), conv: conv === 'u' ? 'd' : conv };
    i = j;
  }
  if (!trouve) throw new ErreurCsplit('missing % conversion specification in suffix');
  return (n) => {
    const t = trouve;
    let corps = t.conv === 'o' ? n.toString(8) : t.conv === 'x' ? n.toString(16) : t.conv === 'X' ? n.toString(16).toUpperCase() : String(n);
    if (t.precision !== null) corps = n === 0 && t.precision === 0 ? '' : corps.padStart(t.precision, '0'); // « %.d » : zéro avec précision 0 donne une chaîne vide
    if (t.drapeaux & 2 && n !== 0) corps = (t.conv === 'o' ? '0' : t.conv === 'x' ? '0x' : t.conv === 'X' ? '0X' : '') + corps;
    if (t.largeur > corps.length) corps = t.flags.moins ? corps.padEnd(t.largeur, ' ') : (t.flags.zero && t.precision === null ? corps.padStart(t.largeur, '0') : corps.padStart(t.largeur, ' '));
    return `${format.slice(0, t.debut).replace(/%%/g, '%')}${corps}${format.slice(t.fin).replace(/%%/g, '%')}`;
  };
}

class Fin extends Error { constructor(code) { super('fin'); this.code = code; } }

/**
 * Découpe `donnees` (octets). `io` : { creer(): Promise, ecrire(octets), fermer(): Promise (écrit la taille ou efface si -z), nettoyer(): Promise (efface les
 * fichiers créés sauf -k), erreur(message) }. Retourne le code de sortie.
 */
export async function decouper(donnees, controles, { supprimerAppariees = false, io }) {
  const lignes = []; let d = 0;
  for (let i = 0; i < donnees.length; i++) if (donnees[i] === 10) { lignes.push([d, i + 1]); d = i + 1; }
  if (d < donnees.length) lignes.push([d, donnees.length]);
  const total = lignes.length; let retire = 0; let courante = 0;
  const trouver = (n) => (n >= 1 && n <= total ? lignes[n - 1] : null);
  const plusDeLignes = () => trouver(courante + 1) === null;
  const premiere = () => (retire < total ? retire + 1 : 0);
  const retirer = () => { if (retire >= total) return null; if (courante < retire + 1) courante = retire + 1; retire++; return lignes[retire - 1]; };
  const sauver = (l) => io.ecrire(donnees.subarray(l[0], l[1]));
  const fatal = async () => { await io.fermer(); await io.nettoyer(); throw new Fin(1); };
  const videReste = () => { let l; while ((l = retirer()) !== null) sauver(l); };
  const suffixe = (rep) => (rep ? ` on repetition ${rep}` : '');

  const erreurLigne = async (p, rep) => { io.erreur(`${quote(p.lignes)}: line number out of range${suffixe(rep)}`); await fatal(); };
  const traiterNombre = async (p, rep) => {
    const derniere = p.lignes * (rep + 1);
    await io.creer();
    if (plusDeLignes() && supprimerAppariees) await erreurLigne(p, rep);
    let n = premiere();
    if (!n) await erreurLigne(p, rep);
    while (n++ < derniere) { const l = retirer(); if (l === null) await erreurLigne(p, rep); sauver(l); }
    await io.fermer();
    if (supprimerAppariees) retirer();
    if (plusDeLignes() && !supprimerAppariees) await erreurLigne(p, rep);
  };
  const traiterRegexp = async (p, rep) => {
    const ignore = p.ignore;
    if (!ignore) await io.creer();
    const texteLigne = (l) => { const fin = donnees[l[1] - 1] === 10 ? l[1] - 1 : l[1]; return new TextDecoder().decode(donnees.subarray(l[0], fin)); };
    for (;;) {
      const l = trouver(++courante);
      if (l === null) {
        if (p.forever) { if (!ignore) { videReste(); await io.fermer(); } throw new Fin(0); }
        io.erreur(`${quote(p.arg)}: match not found${suffixe(rep)}`);
        if (!ignore) { videReste(); await io.fermer(); }
        await io.nettoyer(); throw new Fin(1);
      }
      const trouve = p.re.test(texteLigne(l));
      if (p.offset >= 0) {
        if (trouve) break;
        const r = retirer(); if (!ignore) sauver(r);
      } else if (trouve) break;
    }
    const coupure = courante + p.offset;
    // write_to_file
    const premier = premiere();
    if (!premier || premier > coupure) { io.erreur(`${quote(p.arg)}: line number out of range`); await fatal(); }
    for (let i = 0; i < coupure - premier; i++) {
      const l = retirer();
      if (l === null) { io.erreur(`${quote(p.arg)}: line number out of range`); await fatal(); }
      if (!ignore) sauver(l);
    }
    if (!ignore) await io.fermer();
    if (p.offset > 0) courante = coupure;
    if (supprimerAppariees) retirer();
  };

  try {
    for (const p of controles) {
      for (let j = 0; p.forever || j <= p.repeat; j++) await (p.regexpr ? traiterRegexp(p, j) : traiterNombre(p, j));
    }
    await io.creer(); videReste(); await io.fermer();
    return 0;
  } catch (e) {
    if (e instanceof Fin) return e.code;
    throw e;
  }
}
