// L'historique de bash : l'expansion « !! », « !$ », « ^a^b^ »… (bibliothèque readline) et la commande `history`.
// Fonctions sur une liste de lignes (tableau de textes) : indices à partir de 1 pour l'affichage, comme dans bash.

/** Les mots d'une ligne, comme history_tokenize : séparés par les blancs, guillemets conservés, les opérateurs du shell sont des mots à part. */
export function mots(ligne) {
  const res = []; let i = 0;
  while (i < ligne.length) {
    if (/\s/.test(ligne[i])) { i++; continue; }
    let j = i;
    const op = /^(?:&&|\|\||;;|<<-?|>>|>&|<&|&>>?|\|&|[;&|()<>])/.exec(ligne.slice(i));
    if (op) { res.push(op[0]); i += op[0].length; continue; }
    while (j < ligne.length && !/\s/.test(ligne[j]) && !/[;&|()<>]/.test(ligne[j])) {
      const c = ligne[j];
      if (c === '\\') { j += 2; continue; }
      if (c === "'" || c === '"') { const f = ligne.indexOf(c, j + 1); j = f < 0 ? ligne.length : f + 1; continue; }
      j++;
    }
    res.push(ligne.slice(i, j)); i = j;
  }
  return res;
}

/** Une erreur d'expansion : le texte est celui de bash après « bash: ». */
export class ErreurHistorique extends Error {}

/**
 * Développe les « ! » de `ligne` d'après `historique` (tableau de lignes, la plus récente en dernier).
 * Retourne { texte, change, affichageSeul } ; lève ErreurHistorique (message comme bash : « !x: event not found »).
 */
export function developper(ligne, historique) {
  if (!ligne.includes('!') && !ligne.startsWith('^')) return { texte: ligne, change: false, affichageSeul: false };
  let affichageSeul = false;
  let derniereRecherche = ''; // « %  » : le mot trouvé par le dernier « !?s? »
  const fin = historique.length;
  const recent = (k) => historique[fin - k]; // k = 1 : la dernière ligne
  let sortie = ''; let i = 0; let change = false;
  let simple = false; let double = false;
  const lire = (re) => { const m = re.exec(ligne.slice(i)); if (m) i += m[0].length; return m; };

  // « ^ancien^nouveau^ » en tête de ligne
  if (ligne.startsWith('^')) {
    const m = /^\^([^^]*)\^([^^]*)(?:\^|$)(.*)$/s.exec(ligne);
    if (m) {
      const base = recent(1);
      if (base === undefined) throw new ErreurHistorique(`${ligne.split(/\s/)[0]}: event not found`);
      const idx = base.indexOf(m[1]);
      if (idx < 0) throw new ErreurHistorique(`${ligne.trimEnd()}: substitution failed`);
      return { texte: base.slice(0, idx) + m[2] + base.slice(idx + m[1].length) + m[3], change: true, affichageSeul: false };
    }
  }

  const evenement = () => {
    // retourne { ligne, texteEvenement } pour l'événement désigné à la position i (juste après « ! »)
    let m;
    if (ligne[i] === '!') { i++; const l = recent(1); if (l === undefined) throw new ErreurHistorique('!!: event not found'); return l; }
    if ((m = lire(/^-(\d+)/))) { const l = recent(Number(m[1])); if (l === undefined) throw new ErreurHistorique(`!-${m[1]}: event not found`); return l; }
    if ((m = lire(/^(\d+)/))) { const l = historique[Number(m[1]) - 1]; if (l === undefined || Number(m[1]) < 1) throw new ErreurHistorique(`!${m[1]}: event not found`); return l; }
    if (ligne[i] === '#') { i++; return sortie; }
    if (ligne[i] === '?') {
      const f = ligne.indexOf('?', i + 1);
      const chaine = ligne.slice(i + 1, f < 0 ? ligne.length : f);
      i = f < 0 ? ligne.length : f + 1;
      for (let k = fin; k >= 1; k--) if (historique[k - 1].includes(chaine)) { derniereRecherche = chaine; return historique[k - 1]; }
      throw new ErreurHistorique(`!?${chaine}${f < 0 ? '' : '?'}: event not found`);
    }
    m = /^[^\s:;&|()<>=$^*%'"\\!-][^\s:;&|()<>'"\\!]*/.exec(ligne.slice(i)) ?? /^[^\s:;&|()<>=$^*%'"\\!]/.exec(ligne.slice(i));
    if (!m) return null;
    i += m[0].length;
    for (let k = fin; k >= 1; k--) if (historique[k - 1].startsWith(m[0])) return historique[k - 1];
    throw new ErreurHistorique(`!${m[0]}: event not found`);
  };

  /** Désignation de mots (après « : », ou directe pour ^ $ * -) : le texte, ou null s'il n'y a pas de désignation ; lève « bad word specifier ». */
  const designateur = (base, enTete) => {
    const ws = mots(base);
    const m = /^(\d+|\^|\$|%)?(?:(-)(\d+|\$|%|\^)?|(\*))?/.exec(ligne.slice(i));
    if (!m || m[0] === '') return null;
    i += m[0].length;
    const mauvais = () => new ErreurHistorique(`${ligne.slice(finEvenement, i)}: bad word specifier`);
    const val = (s) => {
      if (s === '^') return 1;
      if (s === '$') return ws.length - 1;
      if (s === '%') { const k = ws.findIndex((w) => derniereRecherche !== '' && w.includes(derniereRecherche)); if (k < 0) throw mauvais(); return k; }
      return Number(s);
    };
    let a = m[1] !== undefined ? val(m[1]) : undefined; let b;
    if (m[4]) { a ??= 1; b = ws.length - 1; if (a > b) { if (a === ws.length) return ''; throw mauvais(); } } else if (m[2]) { a ??= 0; b = m[3] !== undefined ? val(m[3]) : ws.length - 2; } else b = a;
    if (ws.length === 0 && (m[1] === '$' || m[1] === '^')) return '';
    if (a < 0 || b < 0 || a > ws.length - 1 || b > ws.length - 1 || a > b) { if (m[2] && m[3] === undefined && b === a - 1) return ''; throw mauvais(); }
    return ws.slice(a, b + 1).join(' ');
  };

  let finEvenement = 0; // position juste après l'événement : les messages d'erreur de bash citent le texte qui suit (« :9: bad word specifier »)
  const appliquerModificateurs = (texte) => {
    let global = false; let dernierS = null;
    while (ligne[i] === ':') {
      let j = i + 1;
      if (ligne[j] === 'g' || ligne[j] === 'a') { global = true; j++; }
      const c = ligne[j];
      if (c === undefined || !'htreqxpsu&l'.includes(c)) { global = false; break; }
      i = j + 1;
      const fonc = {
        h: (t) => (t.includes('/') ? t.slice(0, t.lastIndexOf('/')) || '/' : t),
        t: (t) => t.slice(t.lastIndexOf('/') + 1),
        r: (t) => { const k = t.lastIndexOf('.'); return k > t.lastIndexOf('/') && k > 0 ? t.slice(0, k) : t; },
        e: (t) => { const k = t.lastIndexOf('.'); return k > t.lastIndexOf('/') && k >= 0 ? t.slice(k) : ''; },
        u: (t) => t.toUpperCase(), l: (t) => t.toLowerCase(),
      };
      const parMots = (f) => (t) => (global ? mots(t).map(f).join(' ') : (() => { const w = mots(t); if (w.length === 0) return t; w[w.length - 1] = f(w[w.length - 1]); return w.join(' '); })());
      if (c === 'p') { affichageSeul = true; global = false; continue; }
      if (c === 'q') { texte = `'${texte.replace(/'/g, "'\\''")}'`; global = false; continue; }
      if (c === 'x') { texte = mots(texte).map((w) => `'${w.replace(/'/g, "'\\''")}'`).join(' '); global = false; continue; }
      if (fonc[c]) { texte = parMots(fonc[c])(texte); global = false; continue; }
      if (c === 's' || c === '&') {
        let ancien; let nouveau;
        if (c === 's') {
          const delim = ligne[i]; if (delim === undefined) throw new ErreurHistorique(`${ligne.slice(finEvenement, i)}: bad modifier`);
          i++;
          const lireJusque = () => { let r = ''; while (i < ligne.length && ligne[i] !== delim) { if (ligne[i] === '\\' && ligne[i + 1] === delim) { r += delim; i += 2; } else r += ligne[i++]; } const ferme = ligne[i] === delim; if (ferme) i++; return r; };
          ancien = lireJusque(); nouveau = lireJusque();
          if (ancien === '') ancien = derniereRecherche;
          dernierS = { ancien, nouveau };
        } else {
          if (!dernierS) throw new ErreurHistorique(`${ligne.slice(finEvenement, i)}: substitution failed`);
          ({ ancien, nouveau } = dernierS);
        }
        const rempl = nouveau.replace(/(?<!\\)&/g, ancien).replace(/\\&/g, '&');
        if (ancien === '' || !texte.includes(ancien)) throw new ErreurHistorique(`${ligne.slice(finEvenement, i)}: substitution failed`);
        texte = global ? texte.split(ancien).join(rempl) : texte.replace(ancien, () => rempl);
        global = false; continue;
      }
    }
    return texte;
  };

  while (i < ligne.length) {
    const c = ligne[i];
    if (c === '\\') { sortie += ligne.slice(i, i + 2); i += 2; continue; }
    if (c === "'" && !double) { simple = !simple; sortie += c; i++; continue; }
    if (c === '"' && !simple) { double = !double; sortie += c; i++; continue; }
    if (c !== '!' || simple) { sortie += c; i++; continue; }
    const suivant = ligne[i + 1];
    const avant = sortie.at(-1);
    if (suivant === undefined || /[\s=(]/.test(suivant) || avant === '$' || (avant === '[' && true) || (avant === '{' && sortie.at(-2) === '$')) { sortie += c; i++; continue; }
    const depart = i; i++;
    let base;
    if (ligne[i] === ':' || ligne[i] === '$' || ligne[i] === '^' || ligne[i] === '*') { // « !$ » « !^ » « !* » « !:1 » : l'événement est la dernière ligne
      base = recent(1);
      if (base === undefined) throw new ErreurHistorique(`!${ligne[i]}: event not found`);
    } else {
      base = evenement();
      if (base === null) { sortie += '!'; continue; }
    }
    finEvenement = i;
    let texte = base;
    if (ligne[i] === ':') {
      const sauve = i; i++;
      const d = designateur(base, ligne.slice(depart, sauve + 1));
      if (d === null) { i = sauve; } else texte = d;
    } else if (/[$^*]/.test(ligne[i] ?? '')) {
      const d = designateur(base, ligne.slice(depart, i));
      if (d !== null) texte = d;
    }
    texte = appliquerModificateurs(texte);
    sortie += texte; change = true;
  }
  return { texte: sortie, change, affichageSeul };
}


// ------------------------------------------------------------------------------------------------------- history et fc
const USAGE_HISTORY = 'history: usage: history [-c] [-d offset] [n] or history -anrw [filename] or history -ps arg [arg...]';

/**
 * `e` : { T, lignes: string[], heures: number[] (secondes), env: Map, lireFichier(nom) → texte | null, ecrireFichier(nom, texte, ajout),
 * formaterHeure(secondes, format), executer(texte, io) → code (pour `fc`) }.
 * La liste contient déjà la ligne en cours (`history` lui-même, comme dans bash).
 */
export function creerCommandesHistorique(e) {
  const { T } = e;
  const err = (ctx, m) => ctx.err(T.erreurs.autre('history', m));
  const fichierHistorique = (nom) => nom ?? e.env.get('HISTFILE') ?? `${e.env.get('HOME') ?? ''}/.bash_history`;

  function history(ctx) {
    const args = [...ctx.args]; const flags = new Set(); let k = 0; let offset = null; let plage = null;
    for (; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { k++; break; }
      if (!/^-./.test(a)) break;
      for (let j = 1; j < a.length; j++) {
        const l = a[j];
        if (l === 'd') {
          const reste = a.slice(j + 1);
          if (reste !== '') offset = reste; else if (args[k + 1] === undefined) { err(ctx, '-d: option requires an argument'); ctx.err(USAGE_HISTORY); ctx.code = 2; return; } else offset = args[++k];
          flags.add('d'); break;
        }
        if ('canrwps'.includes(l)) flags.add(l); else { err(ctx, `-${l}: invalid option`); ctx.err(USAGE_HISTORY); ctx.code = 2; return; }
      }
    }
    const reste = args.slice(k);
    const fichiers = ['a', 'n', 'r', 'w'].filter((f) => flags.has(f));
    if (fichiers.length > 1 || (fichiers.length === 1 && (flags.has('c') || flags.has('d') || flags.has('p') || flags.has('s')))) {
      if (fichiers.length > 1 || flags.has('c')) { err(ctx, 'cannot use more than one of -anrw'); ctx.code = 1; return; }
    }
    if (flags.has('c')) { e.lignes.length = 0; e.heures.length = 0; if (!flags.has('d')) return; }
    if (flags.has('d')) {
      const m = /^(-?\d+)(?:-(-?\d+))?$/.exec(offset);
      if (!m) { err(ctx, `${offset}: history position out of range`); ctx.code = 1; return; }
      const n = e.lignes.length;
      const pos = (v) => { const x = Number(v); return x < 0 ? n + x + 1 : x; }; // négatif : depuis la fin
      const a = pos(m[1]); const b = m[2] !== undefined ? pos(m[2]) : a;
      if (a < 1 || b > n || a > b) { err(ctx, `${offset}: history position out of range`); ctx.code = 1; return; }
      e.lignes.splice(a - 1, b - a + 1); e.heures.splice(a - 1, b - a + 1);
      return;
    }
    if (flags.has('s')) { e.lignes.pop(); e.heures.pop(); if (reste.length > 0) { e.lignes.push(reste.join(' ')); e.heures.push(Math.floor(Date.now() / 1000)); } return; }
    if (flags.has('p')) { e.lignes.pop(); e.heures.pop(); for (const r of reste) { try { ctx.out(`${developper(r, e.lignes).texte}\n`); } catch (x) { if (!(x instanceof ErreurHistorique)) throw x; err(ctx, x.message); ctx.code = 1; } } return; }
    if (fichiers.length === 1) {
      const nom = fichierHistorique(reste[0]);
      const f = fichiers[0];
      if (f === 'w') e.ecrireFichier(nom, e.lignes.map((l) => `${l}\n`).join(''), false);
      else if (f === 'a') { const nouvelles = e.lignes.slice(e.dejaEcrites ?? 0); e.ecrireFichier(nom, nouvelles.map((l) => `${l}\n`).join(''), true); e.dejaEcrites = e.lignes.length; }
      else { // r, n : lire le fichier
        const t = e.lireFichier(nom);
        if (t === null) { err(ctx, `${nom}: cannot read: No such file or directory`); ctx.code = 1; return; }
        const lus = t.split('\n').filter((l) => l !== '');
        const courante = e.lignes.pop(); const hc = e.heures.pop();
        for (const l of lus) { e.lignes.push(l); e.heures.push(Math.floor(Date.now() / 1000)); }
        if (courante !== undefined) { e.lignes.push(courante); e.heures.push(hc); }
      }
      return;
    }
    let debut = 0;
    if (reste.length > 0) {
      if (!/^\d+$/.test(reste[0])) { err(ctx, `${reste[0]}: numeric argument required`); ctx.code = 1; return; }
      debut = Math.max(0, e.lignes.length - Number(reste[0]));
    }
    if (reste.length > 1) { err(ctx, 'too many arguments'); ctx.code = 1; return; }
    const fmt = e.env.get('HISTTIMEFORMAT');
    for (let i = debut; i < e.lignes.length; i++) {
      const horo = fmt !== undefined && fmt !== '' ? e.formaterHeure(e.heures[i], fmt) : '';
      ctx.out(`${String(i + 1).padStart(5)}  ${horo}${e.lignes[i]}\n`);
    }
  }

  /** `fc [-e éditeur] [-lnr] [début [fin]]` ou `fc -s [ancien=nouveau] [commande]`. */
  async function fc(ctx) {
    const errfc = (m) => ctx.err(T.erreurs.autre('fc', m));
    const usage = 'fc: usage: fc [-e ename] [-lnr] [first] [last] or fc -s [pat=rep] [command]';
    const args = [...ctx.args]; let liste = false; let sansNum = false; let inverse = false; let sub = false; let editeur = null; let k = 0;
    for (; k < args.length; k++) {
      const a = args[k];
      if (a === '--') { k++; break; }
      if (!/^-[a-zA-Z]/.test(a)) break;
      for (let j = 1; j < a.length; j++) {
        const l = a[j];
        if (l === 'l') liste = true; else if (l === 'n') sansNum = true; else if (l === 'r') inverse = true; else if (l === 's') sub = true;
        else if (l === 'e') {
          const reste = a.slice(j + 1);
          if (reste !== '') editeur = reste; else if (args[k + 1] === undefined) { errfc('-e: option requires an argument'); ctx.err(usage); ctx.code = 2; return; } else editeur = args[++k];
          break;
        } else { errfc(`-${l}: invalid option`); ctx.err(usage); ctx.code = 2; return; }
      }
    }
    if (editeur === '-') sub = true;
    const reste = args.slice(k);
    const lignes = e.lignes; const n = lignes.length - 1; // sans la ligne « fc » elle-même
    if (n < 1 && !sub) { errfc('no command found'); ctx.code = 1; return; }
    const trouver = (spec, parDefaut) => {
      if (spec === undefined) return parDefaut;
      if (/^-?\d+$/.test(spec)) { let v = Number(spec); if (v < 0) v = n + 1 + v; if (v === 0) v = n; return v > n ? 1 : Math.max(1, v); }
      for (let i = n; i >= 1; i--) if (lignes[i - 1].startsWith(spec)) return i;
      return null;
    };
    if (sub) {
      let ancien = null; let nouveau = ''; let cmd = reste[0];
      const m = cmd !== undefined && /^([^=]+)=(.*)$/s.exec(cmd);
      if (m) { ancien = m[1]; nouveau = m[2]; cmd = reste[1]; }
      const i = cmd === undefined ? n : trouver(cmd, n);
      if (i === null || i < 1) { errfc('no command found'); ctx.code = 1; return; }
      let texte = lignes[i - 1];
      if (ancien !== null) texte = texte.split(ancien).join(nouveau);
      ctx.io.err(`${texte}\n`);
      lignes[lignes.length - 1] = texte; // l'entrée devient la commande rejouée
      ctx.code = await e.executer(texte, ctx.io);
      return;
    }
    const premier = trouver(reste[0], Math.max(1, n - 15));
    const dernier = trouver(reste[1], liste ? n : premier);
    if (premier === null || dernier === null) { errfc('no command found'); ctx.code = 1; return; }
    let a = premier; let b = dernier;
    let renverse = inverse;
    if (a > b) { [a, b] = [b, a]; renverse = !renverse; }
    const indices = []; for (let i = a; i <= b; i++) indices.push(i);
    if (renverse) indices.reverse();
    if (liste) { for (const i of indices) ctx.out(`${sansNum ? '' : i}\t ${lignes[i - 1]}\n`); return; }
    // édition : un éditeur ouvre un fichier temporaire, puis son contenu est exécuté
    const ed = editeur ?? e.env.get('FCEDIT') ?? e.env.get('EDITOR') ?? 'ed';
    const temp = `/tmp/bash-fc.${Math.floor(Math.random() * 1e6)}`;
    const texte = `${indices.map((i) => lignes[i - 1]).join('\n')}\n`;
    await e.ecrireFichier(temp, texte, false);
    const code = await e.executer(`${ed} ${temp}`, ctx.io);
    if (code !== 0) { ctx.code = code; return; }
    const apres = e.lireFichier(temp) ?? '';
    for (const l of apres.split('\n').filter((x) => x !== '')) { ctx.err(l); ctx.code = await e.executer(l, ctx.io); }
  }

  return { history, fc };
}
