// numfmt comme GNU coreutils 9.12 : convertit des nombres vers et depuis des tailles lisibles (1.5K, 2Mi…). Options, messages (en anglais) et codes de sortie
// comparés au vrai outil (tests/shell-divers-numfmt-cas.json). (--help et --version : voir js/textes-gnu-aide.js, géré par l'interpréteur.)

import { lireOptions } from './shell-outils-gnu.js';
import { outilsLecture } from './shell-commandes-gnu.js';

const LETTRES = ['K', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y', 'R', 'Q'];
const SORTIE = { si: ['', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y', 'R', 'Q'], iec: ['', 'K', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y', 'R', 'Q'], 'iec-i': ['', 'Ki', 'Mi', 'Gi', 'Ti', 'Pi', 'Ei', 'Zi', 'Yi', 'Ri', 'Qi'] };
const ARRONDIS = ['up', 'down', 'from-zero', 'towards-zero', 'nearest'];
const guill = (s) => `‘${s}’`;

/** Arrondit `x` à `chiffres` décimales selon la méthode (« up » : vers +∞, « down » : vers −∞, « from-zero » : éloigné de zéro…). */
function arrondir(x, chiffres, methode) {
  const f = 10 ** chiffres; const v = x * f; const e = 1e-9 * Math.max(1, Math.abs(v));
  const entier = Math.abs(v - Math.round(v)) < e ? Math.round(v) : null;
  if (entier !== null) return entier / f;
  let r;
  if (methode === 'up') r = Math.ceil(v); else if (methode === 'down') r = Math.floor(v);
  else if (methode === 'towards-zero') r = Math.trunc(v);
  else if (methode === 'nearest') r = Math.sign(v) * Math.round(Math.abs(v));
  else r = Math.sign(v) * Math.ceil(Math.abs(v)); // from-zero (le défaut)
  return r / f;
}

/** Comme printf("%.Nf") : les égalités exactes (2.5 → « 2 ») sont arrondies au pair, pas toujours vers le haut comme toFixed. */
function imprimer(x, chiffres) {
  const f = 10 ** chiffres; const v = Math.abs(x) * f;
  if (Math.abs(v - Math.trunc(v) - 0.5) < 1e-9 * Math.max(1, v) && v < 1e15) {
    const bas = Math.trunc(v); const r = (bas % 2 === 0 ? bas : bas + 1) / f;
    return `${x < 0 && r !== 0 ? '-' : ''}${r.toFixed(chiffres)}`;
  }
  return x.toFixed(chiffres);
}

/** « 1,3-5 », « 2- », « -3 », « - » → fonction (n) → dans la liste ?, ou null si la liste est invalide. */
function lireChamps(texte) {
  const plages = [];
  for (const m of texte.split(',')) {
    const r = /^(\d*)(?:(-)(\d*))?$/.exec(m);
    if (!r || m === '') return null;
    if (r[2] === undefined) { if (r[1] === '') return null; plages.push([Number(r[1]), Number(r[1])]); } else plages.push([r[1] === '' ? 1 : Number(r[1]), r[3] === '' ? Infinity : Number(r[3])]);
  }
  return (n) => plages.some(([a, b]) => n >= a && n <= b);
}

export function creerNumfmt(o) {
  const { T } = o;
  const { err, essayer } = outilsLecture(o);

  async function numfmt(ctx) {
    const lu = lireOptions(ctx.args, {
      courtes: { d: 'd:', z: 'z' },
      longues: { delimiter: 'd:', field: 'champ:', format: 'format:', from: 'from:', 'from-unit': 'fromUnit:', grouping: 'grouping', header: 'header?', invalid: 'invalid:', padding: 'padding:', round: 'round:', suffix: 'suffix:', to: 'to:', 'to-unit': 'toUnit:', 'zero-terminated': 'z', debug: 'debug' },
    });
    const echec = (m, aide = false) => { err(ctx, 'numfmt', m); if (aide) essayer(ctx, 'numfmt'); ctx.code = 1; };
    if (lu.erreur) { echec(lu.erreur, true); return; }
    const g = lu.o;
    const valides = (nom, valeur, liste) => {
      if (valeur === undefined || liste.includes(valeur)) return true;
      ctx.err(`${T.erreurs.autre('numfmt', `invalid argument ${guill(valeur)} for ‘--${nom}’`)}\nValid arguments are:\n${liste.map((x) => `  - ${guill(x)}`).join('\n')}\nTry 'numfmt --help' for more information.`);
      ctx.code = 1; return false;
    };
    if (!valides('from', g.from, ['none', 'auto', 'si', 'iec', 'iec-i']) || !valides('to', g.to, ['none', 'si', 'iec', 'iec-i']) || !valides('round', g.round, ARRONDIS) || !valides('invalid', g.invalid, ['abort', 'fail', 'warn', 'ignore'])) return;
    const entierPositif = (v, nom, message) => { if (v === undefined) return undefined; if (!/^\d+$/.test(v) || Number(v) === 0) { echec(message(v)); return null; } return Number(v); };
    const deUnite = entierPositif(g.fromUnit, 'from-unit', (v) => `invalid unit size: ${guill(v)}`);
    if (deUnite === null) return;
    const versUnite = entierPositif(g.toUnit, 'to-unit', (v) => `invalid unit size: ${guill(v)}`);
    if (versUnite === null) return;
    let bourrage = null;
    if (g.padding !== undefined) { if (!/^-?\d+$/.test(g.padding) || Number(g.padding) === 0) { echec(`invalid padding value ${guill(g.padding)}`); return; } bourrage = Number(g.padding); }
    let champs = (n) => n === 1;
    if (g.champ !== undefined) {
      if (g.champ.startsWith('0') && /^0+$/.test(g.champ)) { echec('fields are numbered from 1', true); return; }
      if (/(^|[,-])0(?!\d)/.test(g.champ)) { echec('fields are numbered from 1', true); return; }
      champs = lireChamps(g.champ);
      if (champs === null) { echec(`invalid field value ${guill(g.champ)}`, true); return; }
    }
    let delim = null;
    if (g.d !== undefined) { if ([...g.d].length !== 1) { echec('the delimiter must be a single character', true); return; } delim = g.d; }
    let format = null;
    if (g.format !== undefined) {
      const sansDouble = g.format.replaceAll('%%', '');
      if (!sansDouble.includes('%')) { echec(`format ${guill(g.format)} has no % directive`); return; }
      if ((sansDouble.match(/%/g) ?? []).length > 1) { echec(`format ${guill(g.format)} has too many % directives`); return; }
      const m = /^((?:[^%]|%%)*)%([-0']*)(\d*)(?:\.(\d+))?f((?:[^%]|%%)*)$/.exec(g.format);
      if (!m) { echec(`invalid format ${guill(g.format)}, ${/%.*%/.test(g.format.replaceAll('%%', '')) ? 'format string may not have more than one conversion specification' : 'directive must be %[0][\'][-][N][.][N]f'}`); return; }
      if (g.padding !== undefined) { echec('--format and --padding options are mutually exclusive', true); return; }
      format = { avant: m[1].replaceAll('%%', '%'), drapeaux: m[2], largeur: m[3] === '' ? 0 : Number(m[3]), precision: m[4] === undefined ? null : Number(m[4]), apres: m[5].replaceAll('%%', '%') };
    }
    const groupe = false; // la locale du terminal n'a pas de séparateur de milliers : --grouping et « ' » ne changent rien, comme avec LC_ALL=C
    if (g.grouping && g.to !== undefined && g.to !== 'none') { echec('grouping cannot be combined with --to'); return; }
    const suffixe = g.suffix ?? '';
    const methode = g.round ?? 'from-zero';
    const enEntete = g.header === undefined ? 0 : g.header === true ? 1 : Number(g.header);
    if (typeof g.header === 'string' && (!/^\d+$/.test(g.header) || Number(g.header) === 0)) { echec(`invalid header value ${guill(g.header)}`); return; }
    const mode = g.invalid ?? 'abort';
    const separateurLigne = g.z ? '\0' : '\n';

    // lire un nombre : retourne { valeur, decimales } ou { erreur }
    const lire = (brut) => {
      const texte = brut.replace(/^\s+/, '');
      const m = /^(-?)(\d+(?:\.\d+)?|\.\d+)(.*)$/s.exec(texte);
      if (!m) return { erreur: `invalid number: ${guill(brut)}` };
      const [, signe, nombre, fin] = m; let reste = fin;
      let valeur = Number(nombre) * (signe === '-' ? -1 : 1);
      if (fin.startsWith('.')) return { erreur: `invalid number: ${guill(brut)}` };
      let decimales = nombre.includes('.') ? nombre.length - nombre.indexOf('.') - 1 : 0;
      const de = g.from ?? 'none';
      const lettre = /^[KkMGTPEZYRQ]/.exec(reste);
      if (lettre !== null) {
        if (de === 'none') { if (reste === lettre[0] || reste === suffixe || reste.slice(1) === suffixe || (reste[1] === 'i' && (reste.length === 2 || reste.slice(2) === suffixe))) return { erreur: `rejecting suffix in input: ${guill(texte)} (consider using --from)` }; return { erreur: `invalid suffix in input ${guill(texte)}: ${guill(reste.slice(lettre[0].length + (reste[1] === 'i' ? 1 : 0)))}` }; }
        const rang = LETTRES.indexOf(lettre[0].toUpperCase()) + 1;
        let apres = reste.slice(1); let base = 1000;
        const avecI = apres.startsWith('i');
        if (avecI && (de === 'iec-i' || de === 'auto')) { apres = apres.slice(1); base = 1024; } else if (de === 'iec-i') return { erreur: `missing 'i' suffix in input: ${guill(texte)} (e.g Ki/Mi/Gi)` };
        else if (de === 'iec') base = 1024;
        if (lettre[0] === 'k' && de === 'iec') return { erreur: `invalid suffix in input ${guill(texte)}: ${guill(reste.slice(1))}` };
        if (apres !== '' && apres !== suffixe) return { erreur: `invalid suffix in input ${guill(texte)}: ${guill(apres)}` };
        valeur *= base ** rang; reste = ''; decimales = 0;
      } else if (reste !== '' && reste !== suffixe) return { erreur: `invalid suffix in input: ${guill(texte)}` };
      if (deUnite !== undefined) valeur *= deUnite;
      return { valeur, decimales };
    };
    const grouper = (s) => s.replace(/^(-?)(\d+)/, (_, sg, ent) => sg + ent.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    // produire le texte du nombre
    const ecrire = (valeur, decimalesEntree) => {
      let x = valeur; if (versUnite !== undefined) x /= versUnite;
      const vers = g.to ?? 'none';
      let corps; let lettre = '';
      const prec = format?.precision ?? null;
      if (vers === 'none') {
        if (prec === null) corps = format === null && versUnite === undefined && deUnite === undefined ? x.toFixed(decimalesEntree) : imprimer(arrondir(x, Math.max(decimalesEntree, Math.abs(x) < 10 ? 1 : 0), methode), Math.max(decimalesEntree, 0));
        else corps = imprimer(arrondir(x, prec, methode), prec);
      } else {
        const base = vers === 'si' ? 1000 : 1024; const lettres = SORTIE[vers];
        let v = Math.abs(x); let p = 0;
        while (v >= base && p < lettres.length - 1) { v /= base; p++; }
        let chiffres = v < 10 ? 1 : 0;
        let r = arrondir(v, prec === null ? chiffres : Math.max(prec, chiffres), methode);
        if (r >= base && p < lettres.length - 1) { p++; v = r / base; chiffres = v < 10 ? 1 : 0; r = arrondir(v, prec === null ? chiffres : Math.max(prec, chiffres), methode); }
        if (prec === null && r >= 10) chiffres = 0;
        corps = imprimer(r, prec ?? (p > 0 ? (r < 10 ? 1 : 0) : 0)); lettre = lettres[p];
        if (x < 0 && r !== 0) corps = `-${corps}`;
      }
      let texte = `${corps}${lettre}${suffixe}`;
      if (format !== null) {
        const largeur = format.largeur;
        if (format.drapeaux.includes('-')) texte = texte.padEnd(largeur);
        else if (format.drapeaux.includes('0')) texte = texte.replace(/^(-?)(.*)$/, (_, sg, r) => sg + r.padStart(largeur - sg.length, '0'));
        else texte = texte.padStart(largeur);
        texte = `${format.avant}${texte}${format.apres}`;
      } else if (bourrage !== null) texte = bourrage < 0 ? texte.padEnd(-bourrage) : texte.padStart(bourrage);
      return texte;
    };

    // traiter une ligne : { texte, erreurs, partiel } (« partiel » : ce qui était écrit avant la première erreur)
    const traiter = (ligne) => {
      let jetons;
      if (delim !== null) jetons = ligne.split(delim).map((x, k) => ({ blanc: k === 0 ? '' : delim, texte: x }));
      else { jetons = []; const re = /(\s*)(\S*)/g; let m; while ((m = re.exec(ligne)) !== null) { if (m[0] === '') break; jetons.push({ blanc: m[1], texte: m[2] }); } }
      let sortie = ''; const erreurs = []; let partiel = null;
      if (delim === null && jetons.every((j) => j.texte === '') && champs(1)) { erreurs.push(`invalid number: ${guill('')}`); partiel = ''; }
      jetons.forEach((j, k) => {
        const n = k + 1;
        if (!champs(n) || (j.texte === '' && delim === null)) { sortie += j.blanc + j.texte; return; }
        const r = lire(j.texte);
        if (r.erreur) { erreurs.push(r.erreur); if (partiel === null) partiel = sortie + j.blanc; sortie += j.blanc + j.texte; return; }
        const blanc = delim !== null ? j.blanc : (bourrage === null && format === null ? j.blanc : (k === 0 || j.blanc === '' ? '' : ' '));
        sortie += blanc + ecrire(r.valeur, r.decimales);
      });
      return { texte: sortie, erreurs, partiel };
    };

    const lignes = []; let derniereSansFin = false;
    if (lu.reste.length > 0) lignes.push(...lu.reste);
    else { const texte = ctx.stdin ?? ''; const morceaux = texte.split(separateurLigne); if (morceaux.at(-1) === '') morceaux.pop(); else derniereSansFin = true; lignes.push(...morceaux); }
    let k = 0; let echecs = 0;
    for (const ligne of lignes) {
      k++;
      if (lu.reste.length === 0 && k <= enEntete) { ctx.out(`${ligne}${separateurLigne}`); continue; }
      const r = traiter(ligne);
      if (r.erreurs.length > 0 && mode === 'abort') { ctx.out(r.partiel); err(ctx, 'numfmt', r.erreurs[0]); ctx.code = 2; return; }
      if (mode === 'warn' || mode === 'fail') for (const e of r.erreurs) err(ctx, 'numfmt', e);
      if (r.erreurs.length > 0) echecs++;
      ctx.out(`${r.texte}${derniereSansFin && k === lignes.length ? '' : separateurLigne}`);
    }
    if (echecs > 0 && mode === 'fail') ctx.code = 2;
  }
  return { numfmt };
}
