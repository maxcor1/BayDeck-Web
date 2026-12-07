// Les droits des fichiers comme GNU coreutils 9.12 : lecture d'un mode (octal « 755 » ou symbolique « u+x,go-w »), application à un mode existant,
// affichage (« rwxr-xr-x », « 0755 »). Pas de propriétaire ni de groupe : un seul utilisateur, donc seuls les droits du propriétaire comptent.

const U = 0o4700; const G = 0o2070; const O = 0o1007; // ce que touchent « u », « g », « o » (avec setuid, setgid, sticky)
const TOUS = 0o7777;

/** Un mode octal ou symbolique → la liste des changements, ou `null` si ce n'est pas un mode. */
export function analyserMode(texte) {
  if (/^[0-7]+$/.test(texte)) {
    const valeur = parseInt(texte, 8);
    if (valeur > 0o7777) return null;
    const cites = texte.length < 5 ? (valeur & 0o6000) | 0o1000 | 0o777 : TOUS; // un mode de moins de 5 chiffres ne touche pas setuid/setgid d'un dossier s'il ne les cite pas
    return [{ genre: 'octal', valeur, cites }];
  }
  const changements = []; let i = 0;
  for (;;) {
    let touche = 0;
    for (; i < texte.length && 'ugoa'.includes(texte[i]); i++) touche |= texte[i] === 'u' ? U : texte[i] === 'g' ? G : texte[i] === 'o' ? O : TOUS;
    if (!'+-='.includes(texte[i] ?? '#')) return null;
    for (;;) {
      const op = texte[i++]; let valeur = 0; let genre = 'simple';
      if ('ugo'.includes(texte[i] ?? '#')) { // « g=u » : copier les droits d'une autre partie
        valeur = texte[i] === 'u' ? 0o700 : texte[i] === 'g' ? 0o070 : 0o007; genre = 'copie'; i++;
      } else {
        for (; i < texte.length && 'rwxXst'.includes(texte[i]); i++) {
          const c = texte[i];
          if (c === 'r') valeur |= 0o444; else if (c === 'w') valeur |= 0o222; else if (c === 'x') valeur |= 0o111;
          else if (c === 'X') genre = 'x-si-un-x'; else if (c === 's') valeur |= 0o6000; else valeur |= 0o1000;
        }
      }
      changements.push({ op, touche, valeur, genre, cites: valeur & 0o7777 }); // cités : les bits écrits (« s » cite setuid et setgid) ; un dossier garde ceux qui ne le sont pas
      if (i >= texte.length) return changements;
      if (texte[i] === ',') { i++; break; }
      if (!'+-='.includes(texte[i])) return null;
    }
  }
}

/** Applique les changements à `ancien` (dossier : setuid/setgid gardés comme GNU) ; `masque` : le umask (utilisé quand « u », « g », « o », « a » n'est pas écrit). */
export function appliquerMode(changements, ancien, dossier, masque = 0o022) {
  let mode = ancien & TOUS;
  for (const c of changements) {
    if (c.genre === 'octal') {
      const garde = dossier ? 0o6000 & ~c.cites : 0;
      mode = (c.valeur & ~garde) | (mode & garde);
      continue;
    }
    let valeur = c.valeur;
    if (c.genre === 'copie') {
      valeur &= mode;
      valeur |= (valeur & 0o444 ? 0o444 : 0) | (valeur & 0o222 ? 0o222 : 0) | (valeur & 0o111 ? 0o111 : 0);
    } else if (c.genre === 'x-si-un-x') {
      if ((mode & 0o111) !== 0 || dossier) valeur |= 0o111;
    }
    valeur &= c.touche !== 0 ? c.touche : ~masque; // sans « ugoa » : le umask retire des droits
    const omis = dossier ? 0o6000 & ~c.cites : 0;
    if (c.op === '=') {
      const garde = (c.touche !== 0 ? ~c.touche : 0) | omis; // sans « ugoa », « = » efface tout
      mode = (mode & garde) | valeur;
    } else if (c.op === '+') mode |= valeur;
    else mode &= ~valeur;
  }
  return mode & TOUS;
}

/** « rwxr-xr-x » (avec s, S, t, T pour setuid, setgid et sticky). */
export function droitsTexte(mode) {
  const t = (bit, lettre) => (mode & bit ? lettre : '-');
  const x = (bitX, bitS, s) => (mode & bitS ? (mode & bitX ? s : s.toUpperCase()) : t(bitX, 'x'));
  return `${t(0o400, 'r')}${t(0o200, 'w')}${x(0o100, 0o4000, 's')}${t(0o040, 'r')}${t(0o020, 'w')}${x(0o010, 0o2000, 's')}${t(0o004, 'r')}${t(0o002, 'w')}${x(0o001, 0o1000, 't')}`;
}

/** « 0755 » */
export const modeOctal = (mode) => (mode & TOUS).toString(8).padStart(4, '0');

/** Un umask en texte : « 0022 ». */
export const umaskOctal = (m) => m.toString(8).padStart(4, '0');

/** `umask -S` : « u=rwx,g=rx,o=rx ». */
export function umaskSymbolique(m) {
  const part = (v) => `${v & 4 ? '' : 'r'}${v & 2 ? '' : 'w'}${v & 1 ? '' : 'x'}`;
  return `u=${part((m >> 6) & 7)},g=${part((m >> 3) & 7)},o=${part(m & 7)}`;
}

/** Le umask donné à `umask` (octal ou symbolique, ce dernier décrit les droits ACCORDÉS) ; `null` si invalide. */
export function analyserUmask(texte, actuel) {
  if (/^[0-7]+$/.test(texte)) { const v = parseInt(texte, 8); return v <= 0o7777 ? v & 0o777 : null; } // comme bash : seuls les 9 bits comptent
  if (!/^([ugoa]*[-+=]([rwx]*|[ugo]))(,[ugoa]*[-+=]([rwx]*|[ugo]))*$/.test(texte)) return null;
  const changements = analyserMode(texte.replace(/[sXt]/g, ''));
  if (changements === null) return null;
  return (~appliquerMode(changements, ~actuel & 0o777, false, 0)) & 0o777;
}
