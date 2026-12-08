// `fmt` de GNU coreutils : port fidèle de src/fmt.c (Ross Paterson) — même algorithme de coupure optimale (coûts, bonus de fin de phrase, veuves et
// orphelines…), mêmes limites (1000 mots et 5000 caractères par bloc, après quoi le paragraphe est coupé « proprement »). Travaille sur des OCTETS
// comme l'original : la largeur d'un mot est son nombre d'octets.

export const WIDTH = 75;
const LEEWAY = 7;
const DEF_INDENT = 3;
const SQR = (n) => n * n;
const EQUIV = (n) => SQR(n);
const SHORT_COST = (n) => EQUIV(n * 10);
const RAGGED_COST = (n) => Math.trunc(SHORT_COST(n) / 2);
const LINE_COST = EQUIV(70);
const WIDOW_COST = (n) => Math.trunc(EQUIV(200) / (n + 2));
const ORPHAN_COST = (n) => Math.trunc(EQUIV(150) / (n + 2));
const SENTENCE_BONUS = EQUIV(50);
const NOBREAK_COST = EQUIV(600);
const PAREN_BONUS = EQUIV(40);
const PUNCT_BONUS = EQUIV(40);
const LINE_CREDIT = EQUIV(3);
const MAXCOST = Number.MAX_SAFE_INTEGER;
const MAXWORDS = 1000;
const MAXCHARS = 5000;
const TABWIDTH = 8;
const EOF = -1;

const estEspace = (c) => c === 32 || (c >= 9 && c <= 13);
const estPonctuation = (c) => (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126);
const OUVRANTS = new Set([...'([\'`"'].map((x) => x.charCodeAt(0)));
const FERMANTS = new Set([...')]\'"'].map((x) => x.charCodeAt(0)));
const FINALES = new Set([...'.?!'].map((x) => x.charCodeAt(0)));

/** Largeur par défaut de la cible : 93 % de la largeur maximale. */
export const cibleParDefaut = (max) => Math.trunc((max * (2 * (100 - LEEWAY) + 1)) / 200);

/**
 * Reformate `entrees` (une liste d'octets par fichier). `o` : { crown, tagged, split, uniform, prefix (octets), maxWidth, goalWidth }.
 * Retourne les octets écrits.
 */
export function formaterFmt(entrees, o) {
  const sortie = [];
  const putchar = (c) => { sortie.push(c); };
  const { crown = false, tagged = false, split = false, uniform = false, maxWidth, goalWidth } = o;
  // préfixe : on retire les espaces de tête et de queue
  const brut = o.prefix ?? [];
  let prefixLeadSpace = 0; let d = 0;
  while (brut[d] === 32) { prefixLeadSpace++; d++; }
  const prefixFullLength = brut.length - d;
  let f = brut.length; while (f > d && brut[f - 1] === 32) f--;
  const prefix = brut.slice(d, f);
  const prefixLength = prefix.length;
  // les mots du paragraphe : { text (décalage dans parabuf), length, space, paren, period, punct, final, lineLength, bestCost, nextBreak (indice) }
  const mot = () => ({ text: 0, length: 0, space: 0, paren: false, period: false, punct: false, final: false, lineLength: 0, bestCost: 0, nextBreak: 0 });
  const word = Array.from({ length: MAXWORDS }, mot);
  const parabuf = new Uint8Array(MAXCHARS);
  let wptr = 0; let wordLimit = 0;
  let tabs = false; let prefixIndent = 0; let firstIndent = 0; let otherIndent = 0;
  let nextChar = 0; let nextPrefixIndent = 0; let lastLineLength = 0;
  let inColumn = 0; let outColumn = 0;
  let src = []; let pos = 0;
  const getc = () => (pos < src.length ? src[pos++] : EOF);

  function putSpace(espace) {
    const cible = outColumn + espace;
    if (tabs) {
      const tabCible = Math.trunc(cible / TABWIDTH) * TABWIDTH;
      if (outColumn + 1 < tabCible) {
        while (outColumn < tabCible) { putchar(9); outColumn = (Math.trunc(outColumn / TABWIDTH) + 1) * TABWIDTH; }
      }
    }
    while (outColumn < cible) { putchar(32); outColumn++; }
  }
  const putWord = (w) => { for (let k = 0; k < w.length; k++) putchar(parabuf[w.text + k]); outColumn += w.length; };
  function putLine(iw, indent) {
    outColumn = 0;
    putSpace(prefixIndent);
    for (const c of prefix) putchar(c);
    outColumn += prefixLength;
    putSpace(indent - outColumn);
    const fin = word[iw].nextBreak - 1;
    let i = iw;
    for (; i !== fin; i++) { putWord(word[i]); putSpace(word[i].space); }
    putWord(word[i]);
    lastLineLength = outColumn;
    putchar(10);
  }
  function putParagraph(finish) {
    putLine(0, firstIndent);
    for (let w = word[0].nextBreak; w !== finish; w = word[w].nextBreak) putLine(w, otherIndent);
  }

  function baseCost(t) {
    let cost = LINE_COST;
    if (t > 0) {
      const p = word[t - 1];
      if (p.period) { if (p.final) cost -= SENTENCE_BONUS; else cost += NOBREAK_COST; }
      else if (p.punct) cost -= PUNCT_BONUS;
      else if (t > 1 && word[t - 2].final) cost += WIDOW_COST(p.length);
    }
    if (word[t].paren) cost -= PAREN_BONUS;
    else if (word[t].final) cost += ORPHAN_COST(word[t].length);
    return cost;
  }
  function lineCost(next, len) {
    if (next === wordLimit) return 0;
    let n = goalWidth - len;
    let cost = SHORT_COST(n);
    if (word[next].nextBreak !== wordLimit) { n = len - word[next].lineLength; cost += RAGGED_COST(n); }
    return cost;
  }
  function fmtParagraph() {
    word[wordLimit].bestCost = 0;
    const savedLength = word[wordLimit].length;
    word[wordLimit].length = maxWidth; // sentinelle
    for (let start = wordLimit - 1; start >= 0; start--) {
      let best = MAXCOST;
      let len = start === 0 ? firstIndent : otherIndent;
      let w = start;
      len += word[w].length;
      do {
        w++;
        let wcost = lineCost(w, len) + word[w].bestCost;
        if (start === 0 && lastLineLength > 0) wcost += RAGGED_COST(len - lastLineLength);
        if (wcost < best) { best = wcost; word[start].nextBreak = w; word[start].lineLength = len; }
        if (w === wordLimit) break;
        len += word[w - 1].space + word[w].length;
      } while (len <= maxWidth);
      word[start].bestCost = best + baseCost(start);
    }
    word[wordLimit].length = savedLength;
  }

  function flushParagraph() {
    if (wordLimit === 0) { for (let k = 0; k < wptr; k++) putchar(parabuf[k]); wptr = 0; return; }
    fmtParagraph();
    let splitPoint = wordLimit; let bestBreak = MAXCOST;
    for (let w = word[0].nextBreak; w !== wordLimit; w = word[w].nextBreak) {
      if (word[w].bestCost - word[word[w].nextBreak].bestCost < bestBreak) { splitPoint = w; bestBreak = word[w].bestCost - word[word[w].nextBreak].bestCost; }
      if (bestBreak <= MAXCOST - LINE_CREDIT) bestBreak += LINE_CREDIT;
    }
    putParagraph(splitPoint);
    const debut = word[splitPoint].text;
    parabuf.copyWithin(0, debut, wptr);
    const shift = debut;
    wptr -= shift;
    for (let w = splitPoint; w <= wordLimit; w++) word[w].text -= shift;
    const n = wordLimit - splitPoint + 1;
    const copie = word.slice(splitPoint, splitPoint + n).map((x) => ({ ...x }));
    // mémoire d'abord, les indices de nextBreak sont des positions absolues : on les décale comme les pointeurs d'origine
    for (let k = 0; k < n; k++) { word[k] = { ...copie[k], nextBreak: copie[k].nextBreak - splitPoint }; }
    wordLimit -= splitPoint;
  }

  function getSpace(c) {
    for (;;) {
      if (c === 32) inColumn++;
      else if (c === 9) { tabs = true; inColumn = (Math.trunc(inColumn / TABWIDTH) + 1) * TABWIDTH; }
      else return c;
      c = getc();
    }
  }
  function getPrefix() {
    inColumn = 0;
    let c = getSpace(getc());
    if (prefixLength === 0) nextPrefixIndent = prefixLeadSpace < inColumn ? prefixLeadSpace : inColumn;
    else {
      nextPrefixIndent = inColumn;
      for (const pc of prefix) { if (c !== pc) return c; inColumn++; c = getc(); }
      c = getSpace(c);
    }
    return c;
  }
  function checkPunctuation(w) {
    let debut = w.text; let fin = w.text + w.length - 1;
    const dernier = parabuf[fin];
    w.paren = OUVRANTS.has(parabuf[debut]);
    w.punct = estPonctuation(dernier);
    while (debut < fin && FERMANTS.has(parabuf[fin])) fin--;
    w.period = FINALES.has(parabuf[fin]);
  }
  const memePara = (c) => nextPrefixIndent === prefixIndent && inColumn >= nextPrefixIndent + prefixFullLength && c !== 10 && c !== EOF;
  function setOtherIndent(memeParagraphe) {
    if (split) otherIndent = firstIndent;
    else if (crown) otherIndent = memeParagraphe ? inColumn : firstIndent;
    else if (tagged) {
      if (memeParagraphe && inColumn !== firstIndent) otherIndent = inColumn;
      else if (otherIndent === firstIndent) otherIndent = firstIndent === 0 ? DEF_INDENT : 0;
    } else otherIndent = firstIndent;
  }
  function getLine(c) {
    const finMots = MAXWORDS - 2;
    do {
      word[wordLimit].text = wptr;
      do {
        if (wptr === MAXCHARS) { setOtherIndent(true); flushParagraph(); }
        parabuf[wptr++] = c;
        c = getc();
      } while (c !== EOF && !estEspace(c));
      const w = word[wordLimit];
      w.length = wptr - w.text; inColumn += w.length;
      checkPunctuation(w);
      const debut = inColumn;
      c = getSpace(c);
      w.space = inColumn - debut;
      w.final = c === EOF || (w.period && (c === 10 || w.space > 1));
      if (c === 10 || c === EOF || uniform) w.space = w.final ? 2 : 1;
      if (wordLimit === finMots) { setOtherIndent(true); flushParagraph(); }
      wordLimit++;
    } while (c !== 10 && c !== EOF);
    return getPrefix();
  }
  function copyRest(c) {
    outColumn = 0;
    if (inColumn > nextPrefixIndent || (c !== 10 && c !== EOF)) {
      putSpace(nextPrefixIndent);
      for (let i = 0; outColumn !== inColumn && i < prefix.length; i++, outColumn++) putchar(prefix[i]);
      if (c !== EOF && c !== 10) putSpace(inColumn - outColumn);
      if (c === EOF && inColumn >= nextPrefixIndent + prefixLength) putchar(10);
    }
    while (c !== 10 && c !== EOF) { putchar(c); c = getc(); }
    return c;
  }
  function getParagraph() {
    lastLineLength = 0;
    let c = nextChar;
    while (c === 10 || c === EOF || nextPrefixIndent < prefixLeadSpace || inColumn < nextPrefixIndent + prefixFullLength) {
      c = copyRest(c);
      if (c === EOF) { nextChar = EOF; return false; }
      putchar(10);
      c = getPrefix();
    }
    prefixIndent = nextPrefixIndent;
    firstIndent = inColumn;
    wptr = 0; wordLimit = 0;
    c = getLine(c);
    setOtherIndent(memePara(c));
    if (split) { /* rien */ }
    else if (crown) { if (memePara(c)) { do c = getLine(c); while (memePara(c) && inColumn === otherIndent); } }
    else if (tagged) { if (memePara(c) && inColumn !== firstIndent) { do c = getLine(c); while (memePara(c) && inColumn === otherIndent); } }
    else { while (memePara(c) && inColumn === otherIndent) c = getLine(c); }
    word[wordLimit - 1].period = true; word[wordLimit - 1].final = true;
    nextChar = c;
    return true;
  }

  for (const octets of entrees) {
    src = octets; pos = 0;
    tabs = false; otherIndent = 0;
    nextChar = getPrefix();
    while (getParagraph()) { fmtParagraph(); putParagraph(wordLimit); }
  }
  return Uint8Array.from(sortie);
}
