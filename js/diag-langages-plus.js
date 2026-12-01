// Analyses propres aux langages ajoutés pour être au niveau de la version native (Objective-C, Haskell, OCaml, Elixir,
// Erlang, Julia, Perl, Solidity, Batch, Assembleur, GraphQL, Protobuf, Terraform, Nix, Vim, Diff, fichiers ignore, LaTeX,
// CMake…). Comme celles de diag-langages.js : fonctions pures, sur le texte masqué (sans commentaires ni contenu des chaînes),
// qui ajoutent leurs problèmes à `problemes`. Chaque règle évite les faux positifs : dans le doute, elle ne dit rien.

import { creer, lignes, chaqueCorrespondance, LIGNE_MAX } from './diag-base.js';

const E = 'erreur';
const A = 'avertissement';

/** Le jeton (de `tokens`, triés) qui contient la position `pos`, ou null. */
function jetonEn(tokens, pos) {
  let a = 0; let b = tokens.length;
  while (a < b) { const k = (a + b) >> 1; if (tokens[k].f > pos) b = k; else a = k + 1; }
  return a < tokens.length && tokens[a].d <= pos ? tokens[a] : null;
}

/**
 * Blocs ouverts et fermés par des mots (« do … end »). `evenements(ligne)` retourne [{ type: 'ouvre' | 'ferme', mot, index }]
 * dans l'ordre de la ligne ; chaque fermeture ferme le dernier bloc ouvert.
 */
function appariements(m, evenements, codes, problemes) {
  const pile = [];
  for (const l of lignes(m)) {
    if (l.texte.length > LIGNE_MAX) continue;
    for (const ev of evenements(l.texte)) {
      const pos = l.d + ev.index;
      if (ev.type === 'ouvre') pile.push({ mot: ev.mot, d: pos });
      else if (pile.length === 0) problemes.push(creer(codes.enTrop, E, pos, pos + ev.mot.length, { mot: ev.mot }));
      else pile.pop();
    }
  }
  for (const b of pile) problemes.push(creer(codes.manquant, E, b.d, b.d + b.mot.length, { mot: b.mot }));
}

/** Les correspondances d'une expression globale dans une ligne, sous forme d'événements. */
function motsDeLigne(texte, re, type, mot) {
  const sortie = [];
  chaqueCorrespondance(re, texte, (r) => sortie.push({ type: typeof type === 'function' ? type(r) : type, mot: mot ?? r[1], index: r.index + (r[0].length - r[1].length) }));
  return sortie;
}

/** Une tabulation dans l'indentation (hors commentaires et chaînes). */
export function analyserTabulations(t, tokens, code, severite, problemes) {
  let d = 0;
  for (;;) {
    const fin = t.indexOf('\n', d);
    const ligne = t.slice(d, fin < 0 ? t.length : fin);
    const blanc = /^[ \t]*/.exec(ligne)[0];
    if (blanc.includes('\t') && ligne.length <= LIGNE_MAX) {
      const j = jetonEn(tokens, d);
      if (!(j && (j.t === 'commentaire' || j.t === 'chaine'))) problemes.push(creer(code, severite, d, d + blanc.length));
    }
    if (fin < 0) break;
    d = fin + 1;
  }
}

/** « if (a = b) » écrit sans parenthèses (Julia, Nim) : une affectation à la place d'une comparaison. */
export function affectationSansParentheses(m, problemes, mots) {
  const debut = new RegExp(`^[ \\t]*(?:\\}[ \\t]*)?(?:${mots.join('|')})[ \\t]+`, 'm');
  for (const l of lignes(m)) {
    if (l.texte.length > LIGNE_MAX) continue;
    const r = debut.exec(l.texte);
    if (!r) continue;
    let prof = 0;
    for (let i = r[0].length; i < l.texte.length; i++) {
      const c = l.texte[i];
      if ('([{'.includes(c)) prof++;
      else if (')]}'.includes(c)) prof--;
      else if (c === ';' || c === '#' || (c === ':' && prof === 0 && l.texte[i + 1] !== ':')) break; // Nim : « : » termine la condition
      else if (c === '=' && prof === 0) {
        const avant = l.texte[i - 1]; const apres = l.texte[i + 1];
        if (apres === '=') { i += l.texte[i + 2] === '=' ? 2 : 1; continue; }
        if (!'=!<>+-*/%&|^~\\÷≤≥≠'.includes(avant) && apres !== '>') problemes.push(creer('affectation-condition', A, l.d + i, l.d + i + 1));
        break;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------ Objective-C
/** « @interface », « @implementation » et « @protocol » se ferment par « @end ». */
export function analyserObjc(m, problemes) {
  const pile = [];
  chaqueCorrespondance(/@(interface|implementation|protocol|end)\b/g, m, (r) => {
    const d = r.index; const suite = m.slice(d + r[0].length, d + r[0].length + 80);
    if (r[1] === 'end') { if (pile.length === 0) problemes.push(creer('objc-end-en-trop', E, d, d + 4)); else pile.pop(); return; }
    if (r[1] === 'protocol' && (/^\s*\(/.test(suite) || /^\s+[\w<>, ]+;/.test(suite))) return; // « @protocol(Nom) » ou une déclaration anticipée
    pile.push({ mot: `@${r[1]}`, d });
  });
  for (const b of pile) problemes.push(creer('objc-end-manquant', E, b.d, b.d + b.mot.length, { mot: b.mot }));
}

// ---------------------------------------------------------------------------------------------- Haskell
/** Haskell : tabulations dans l'indentation (avertissement du compilateur) et « import » écrit après des définitions. */
export function analyserHaskell(t, m, tokens, problemes) {
  analyserTabulations(t, tokens, 'hs-tabulation', A, problemes);
  let definitions = false;
  for (const l of lignes(m)) {
    if (!/^\S/.test(l.texte) || l.texte.length > LIGNE_MAX) continue;
    if (/^(?:module\b|\)|,|where\b)/.test(l.texte)) continue;
    if (/^import\b/.test(l.texte)) { if (definitions) problemes.push(creer('hs-import-tardif', E, l.d, l.d + 6)); continue; }
    definitions = true;
  }
}

// ------------------------------------------------------------------------------------------------ OCaml
/** OCaml : « begin », « struct », « sig » et « object » se ferment par « end » ; « do » par « done ». */
export function analyserOcaml(m, problemes) {
  appariements(m, (l) => motsDeLigne(l, /(?<![\w'.])(begin|struct|sig|object|end)(?![\w'])/g, (r) => (r[1] === 'end' ? 'ferme' : 'ouvre')), { enTrop: 'ml-end-en-trop', manquant: 'ml-end-manquant' }, problemes);
  appariements(m, (l) => motsDeLigne(l, /(?<![\w'.])(do|done)(?![\w'])/g, (r) => (r[1] === 'done' ? 'ferme' : 'ouvre')), { enTrop: 'ml-done-en-trop', manquant: 'ml-done-manquant' }, problemes);
}

// ------------------------------------------------------------------------------------------------ Elixir
/** Elixir : chaque « do » et chaque « fn » se ferme par « end » (« do: » en une ligne n'ouvre pas de bloc). */
export function analyserElixir(m, problemes) {
  appariements(m, (l) => motsDeLigne(l, /(?<![\w.:@&])(do|fn|end)(?![\w?!:])/g, (r) => (r[1] === 'end' ? 'ferme' : 'ouvre')), { enTrop: 'ex-end-en-trop', manquant: 'ex-end-manquant' }, problemes);
}

// ------------------------------------------------------------------------------------------------ Erlang
/** Erlang : chaque définition finit par « . » (ou « ; » entre les clauses d'une fonction) ; « case », « if », « fun(… »… se ferment par « end ». */
export function analyserErlang(m, problemes) {
  appariements(m, (l) => motsDeLigne(l, /(?<![\w@])(begin|case|if|receive|try|fun(?=\s*\()|end)(?![\w@])/g, (r) => (r[1] === 'end' ? 'ferme' : 'ouvre')), { enTrop: 'erl-end-en-trop', manquant: 'erl-end-manquant' }, problemes);
  // Définitions : un bloc commence à une ligne écrite tout à gauche (une ligne qui ne fait que continuer la précédente commence par un signe fermant).
  const formes = [];
  for (const l of lignes(m)) {
    if (l.texte.trim() === '' || l.texte.length > LIGNE_MAX) continue;
    if (/^\S/.test(l.texte) && !/^[)\]}]|^(?:end|of|after|catch|when)\b/.test(l.texte)) formes.push({ d: l.d, fin: l.d + l.texte.trimEnd().length });
    else if (formes.length > 0) formes.at(-1).fin = l.d + l.texte.trimEnd().length;
  }
  for (const f of formes) {
    const dernier = m[f.fin - 1];
    if (dernier !== '.' && dernier !== ';') problemes.push(creer('erl-point-manquant', E, f.fin - 1, f.fin));
  }
}

// ------------------------------------------------------------------------------------------------ Clojure
/** Clojure : un fichier qui définit des fonctions commence par « (ns … ) ». */
export function analyserClojure(m, problemes) {
  const def = /\(\s*(?:defn-?|defmacro|defrecord|defprotocol|defmulti|deftype)\s/.exec(m);
  if (def && !/\(\s*ns\s/.test(m)) problemes.push(creer('clj-ns-manquant', A, def.index, def.index + 1));
}

// ------------------------------------------------------------------------------------------------- Julia
const OUVREURS_JULIA = 'if|for|while|begin|let|struct|mutable\\s+struct|module|baremodule|try|quote|abstract\\s+type|primitive\\s+type|macro';
/** Julia : « function », « if », « for », « begin », « struct »… se ferment par « end » (le « end » d'un indice « a[end] » ne compte pas). */
export function analyserJulia(m, problemes) {
  const reOuvre = new RegExp(`(?:^|[;=]|->|\\breturn\\b)[ \\t]*(?:@[\\w.]+[ \\t]+)*(${OUVREURS_JULIA})(?![\\w!?])`, 'g');
  appariements(m, (l) => {
    const ev = [];
    let r;
    reOuvre.lastIndex = 0;
    while ((r = reOuvre.exec(l)) !== null) ev.push({ type: 'ouvre', mot: r[1].replace(/\s+/g, ' '), index: r.index + r[0].length - r[1].length });
    ev.push(...motsDeLigne(l, /(?<![\w.:@$])(function)(?![\w!?])/g, 'ouvre'));
    ev.push(...motsDeLigne(l, /(?<![\w.:@$])(do)(?![\w!?])/g, 'ouvre'));
    if (!ev.some((e) => e.mot === 'begin')) ev.push(...motsDeLigne(l, /(?<![\w.:@$])(begin)[ \t]*$/g, 'ouvre'));
    // « end » : seulement hors crochets et parenthèses de la ligne
    let prof = 0;
    const fins = new Set();
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if ('([{'.includes(c)) prof++;
      else if (')]}'.includes(c)) prof = Math.max(0, prof - 1);
      else if (prof === 0 && c === 'e' && l.startsWith('end', i) && !/[\w.:@$!?]/.test(l[i - 1] ?? ' ') && !/[\w!?(:]/.test(l[i + 3] ?? ' ')) fins.add(i);
    }
    for (const index of fins) ev.push({ type: 'ferme', mot: 'end', index });
    return ev.sort((a, b) => a.index - b.index);
  }, { enTrop: 'jl-end-en-trop', manquant: 'jl-end-manquant' }, problemes);
}

// -------------------------------------------------------------------------------------------------- Perl
const IMPLIQUE_STRICT = /\buse\s+(?:strict\b|v?5\.(?:0?1[2-9]|0?[2-9]\d|[2-9]\d\d)|v5\.\d+|Moose\b|Moo\b|Mojo::Base\b|Modern::Perl\b|Mojolicious::Lite\b|common::sense\b|Dancer2?\b|Test2::V0\b|Test::Most\b)/;
const IMPLIQUE_WARNINGS = /\buse\s+(?:warnings\b|v?5\.(?:0?3[6-9]|0?[4-9]\d)|v5\.(?:3[6-9]|[4-9]\d)|Moose\b|Moo\b|Mojo::Base\b|Modern::Perl\b|Mojolicious::Lite\b|common::sense\b|Dancer2?\b|Test2::V0\b|Test::Most\b)/;
/** Perl : « use strict » et « use warnings » (sauf si un module les active à notre place). */
export function analyserPerl(t, m, problemes) {
  const code = /(?<![\w$@%])(my|our|sub)\b/.exec(m);
  if (!code) return;
  if (!IMPLIQUE_STRICT.test(m)) problemes.push(creer('pl-strict-manquant', A, code.index, code.index + code[1].length));
  if (!IMPLIQUE_WARNINGS.test(m) && !/^#!.*\s-\w*w/.test(t)) problemes.push(creer('pl-warnings-manquant', A, code.index, code.index + code[1].length));
}

// --------------------------------------------------------------------------------------------- Solidity
/** Solidity : la ligne de licence et « pragma solidity » en haut du fichier. */
export function analyserSolidity(t, m, problemes) {
  const debut = /(?<![\w.])(pragma|contract|library|interface)\b/.exec(m);
  if (!debut) return;
  if (!/SPDX-License-Identifier/.test(t)) problemes.push(creer('sol-licence-manquante', A, debut.index, debut.index + debut[1].length));
  if (!/\bpragma\s+solidity\b/.test(m) && /\b(?:contract|library|interface)\s+\w/.test(m)) {
    const cible = /\b(contract|library|interface)\s+\w/.exec(m);
    problemes.push(creer('sol-pragma-manquant', A, cible.index, cible.index + cible[1].length));
  }
}

// ----------------------------------------------------------------------------------------------- Batch
/** Batch : « goto » et « call » vers une étiquette qui existe, étiquettes écrites une seule fois. */
export function analyserBatch(m, problemes) {
  const etiquettes = new Map();
  chaqueCorrespondance(/^[ \t]*:(?!:)([\w.\-]+)/gm, m, (r) => {
    const nom = r[1].toLowerCase();
    const d = r.index + r[0].length - r[1].length;
    if (etiquettes.has(nom)) problemes.push(creer('bat-etiquette-en-double', E, d, d + r[1].length, { nom: r[1] }));
    else etiquettes.set(nom, d);
  });
  const verifier = (re) => chaqueCorrespondance(re, m, (r) => {
    const nom = r[1].toLowerCase();
    if (nom === 'eof' || etiquettes.has(nom)) return;
    const d = r.index + r[0].length - r[1].length;
    problemes.push(creer('bat-etiquette-inconnue', E, d, d + r[1].length, { nom: r[1] }));
  });
  verifier(/\bgoto[ \t]+:?([\w.\-]+)/gi);
  verifier(/\bcall[ \t]+:([\w.\-]+)/gi);
}

// ------------------------------------------------------------------------------------------- Assembleur
const REGISTRES = new Set('eax ebx ecx edx esi edi ebp esp rax rbx rcx rdx rsi rdi rbp rsp r8 r9 r10 r11 r12 r13 r14 r15 ax bx cx dx al bl cl dl ah bh ch dh'.split(' '));
/** Assembleur x86 : les sauts (jmp, je, loop…) vont vers une étiquette définie ; chaque étiquette est définie une fois. */
export function analyserAsm(m, problemes) {
  const definies = new Map();
  const declarees = new Set();
  let ambit = '';
  chaqueCorrespondance(/\b(?:global|globl|extern|public|weak)[ \t]+([^\n;]+)/gi, m, (r) => { for (const n of r[1].split(/[\s,]+/)) if (n) declarees.add(n); });
  // Le texte est parcouru dans l'ordre : une étiquette locale (« .boucle ») appartient à la dernière étiquette ordinaire.
  const evenements = [];
  chaqueCorrespondance(/^[ \t]*([A-Za-z_.$@?][\w.$@?]*)[ \t]*:/gm, m, (r) => evenements.push({ type: 'def', nom: r[1], d: r.index + r[0].indexOf(r[1]), index: r.index }));
  chaqueCorrespondance(/^[ \t]*(?:[A-Za-z_.$@?][\w.$@?]*[ \t]*:[ \t]*)?(?:jmp|j(?:a|ae|b|be|c|e|g|ge|l|le|na|nae|nb|nbe|nc|ne|ng|nge|nl|nle|no|np|ns|nz|o|p|pe|po|s|z)|loop|loope|loopne|loopz|loopnz|jcxz|jecxz|jrcxz)[ \t]+(?:short[ \t]+|near[ \t]+|far[ \t]+)?([A-Za-z_.$@?][\w.$@?]*)[ \t]*$/gim, m, (r) => evenements.push({ type: 'saut', nom: r[1], d: r.index + r[0].lastIndexOf(r[1]), index: r.index }));
  evenements.sort((a, b) => a.index - b.index || (a.type === 'def' ? -1 : 1));
  const sauts = [];
  for (const ev of evenements) {
    const locale = ev.nom.startsWith('.') && !ev.nom.startsWith('.L'); // « .boucle » appartient à la dernière étiquette ordinaire
    const k = locale ? `${ambit}${ev.nom}` : ev.nom;
    if (ev.type === 'def') {
      if (!locale) ambit = ev.nom;
      if (definies.has(k)) problemes.push(creer('asm-etiquette-en-double', E, ev.d, ev.d + ev.nom.length, { nom: ev.nom }));
      else definies.set(k, ev.d);
    } else sauts.push({ ...ev, k });
  }
  for (const s of sauts) {
    if (REGISTRES.has(s.nom.toLowerCase()) || definies.has(s.k) || declarees.has(s.nom) || /^\d/.test(s.nom)) continue;
    problemes.push(creer('asm-etiquette-inconnue', E, s.d, s.d + s.nom.length, { nom: s.nom }));
  }
}

// ----------------------------------------------------------------------------------------------- GraphQL
/** L'indice de l'accolade fermante qui correspond à l'accolade ouvrante en `i` (texte masqué), ou -1. */
function accoladeFermante(m, i) {
  let prof = 0;
  for (let k = i; k < m.length; k++) {
    if (m[k] === '{') prof++;
    else if (m[k] === '}') { prof--; if (prof === 0) return k; }
  }
  return -1;
}
const BASE_GRAPHQL = new Set(['Int', 'Float', 'String', 'Boolean', 'ID']);
/** GraphQL : noms de types uniques, types connus (dans un fichier de schéma), variables déclarées et utilisées. */
export function analyserGraphql(m, problemes) {
  const definis = new Map(); // nom → première position
  const defs = [];
  chaqueCorrespondance(/(?:^|[\n}])[ \t]*(extend[ \t]+)?(type|interface|input|enum|union|scalar)[ \t]+(\w+)/g, m, (r) => {
    const nom = r[3];
    const d = r.index + r[0].lastIndexOf(nom);
    defs.push({ genre: r[2], nom, d, extension: Boolean(r[1]), debut: r.index + r[0].length });
    if (r[1]) return;
    if (definis.has(nom)) problemes.push(creer('graphql-nom-en-double', E, d, d + nom.length, { nom }));
    else definis.set(nom, d);
  });
  // Types utilisés dans un fichier qui définit un schéma
  if (defs.length > 0) {
    const connu = (n) => BASE_GRAPHQL.has(n) || definis.has(n);
    const verifier = (nom, d) => { if (!connu(nom)) problemes.push(creer('graphql-type-inconnu', E, d, d + nom.length, { nom })); };
    for (const def of defs) {
      if (def.genre === 'union') {
        const fin = /[\n]\s*(?:type|interface|input|enum|union|scalar|extend|directive|schema|query|mutation|subscription|fragment)\b|\n\s*\n|$/.exec(m.slice(def.debut));
        const zone = m.slice(def.debut, def.debut + (fin ? fin.index : 0));
        chaqueCorrespondance(/(?:=|\|)[ \t]*(\w+)/g, zone, (r) => verifier(r[1], def.debut + r.index + r[0].lastIndexOf(r[1])));
        continue;
      }
      if (def.genre === 'enum' || def.genre === 'scalar') continue;
      const ouvre = m.indexOf('{', def.debut);
      const entre = ouvre < 0 ? '' : m.slice(def.debut, ouvre);
      if (ouvre < 0 || /[\n}]\s*(?:type|interface|input|enum|union|scalar)\b/.test(entre)) continue;
      chaqueCorrespondance(/\bimplements[ \t]+([\w &]+)/g, entre, (r) => chaqueCorrespondance(/\w+/g, r[1], (x) => verifier(x[0], def.debut + r.index + r[0].indexOf(r[1]) + x.index)));
      const fin = accoladeFermante(m, ouvre);
      if (fin < 0) continue;
      const corps = m.slice(ouvre + 1, fin);
      chaqueCorrespondance(/:[ \t]*\[*[ \t]*(\w+)/g, corps, (r) => verifier(r[1], ouvre + 1 + r.index + r[0].lastIndexOf(r[1])));
    }
  }
  // Variables d'une opération
  chaqueCorrespondance(/\b(query|mutation|subscription)\b[ \t]*(\w*)[ \t]*(\([^)]*\))?[^{}\n]*\{/g, m, (r) => {
    const ouvre = r.index + r[0].length - 1;
    const fin = accoladeFermante(m, ouvre);
    if (fin < 0) return;
    const corps = m.slice(ouvre, fin + 1);
    const declarees = new Map();
    if (r[3]) chaqueCorrespondance(/\$(\w+)[ \t]*:/g, r[3], (v) => declarees.set(v[1], r.index + r[0].indexOf(r[3]) + v.index + 1));
    const utilisees = new Map();
    chaqueCorrespondance(/\$(\w+)/g, corps, (v) => { if (!utilisees.has(v[1])) utilisees.set(v[1], ouvre + v.index + 1); });
    for (const [nom, d] of declarees) if (!utilisees.has(nom)) problemes.push(creer('graphql-variable-non-utilisee', A, d, d + nom.length, { nom }));
    for (const [nom, d] of utilisees) if (!declarees.has(nom)) problemes.push(creer('graphql-variable-non-declaree', E, d, d + nom.length, { nom }));
  });
}

// ----------------------------------------------------------------------------------------------- Protobuf
/** Protobuf : « syntax », numéros de champs uniques et permis, première valeur d'énumération à 0 (proto3). */
export function analyserProto(t, m, problemes) {
  const proto3 = /\bsyntax\s*=\s*["']proto3["']/.test(t); // le texte masqué a perdu le contenu des chaînes : on lit le texte d'origine
  const premier = /\b(message|enum|service)\s+\w/.exec(m);
  if (premier && !/\bsyntax\s*=/.test(m)) problemes.push(creer('proto-syntax-manquante', A, premier.index, premier.index + premier[1].length));
  const pile = [];
  let debutSegment = 0;
  for (let i = 0; i <= m.length; i++) {
    const c = m[i];
    if (c !== '{' && c !== '}' && c !== ';' && i < m.length) continue;
    const segment = m.slice(debutSegment, i);
    const haut = pile.at(-1);
    if (c === '{') {
      const e = /(?:^|\s)(message|enum|oneof|service|extend|rpc)\s+([\w.]+)/.exec(segment);
      const kind = e ? e[1] : 'autre';
      // « oneof » partage la numérotation du message qui le contient
      pile.push({ kind, nom: e ? e[2] : '', numeros: kind === 'oneof' && haut ? haut.numeros : new Map(), premier: true, parent: haut });
    } else if (c === '}') { pile.pop(); }
    else if (haut && (haut.kind === 'message' || haut.kind === 'oneof')) {
      const f = /(?:^|\s)(?:(?:optional|required|repeated)\s+)?(?:map\s*<[^>]*>|[\w.]+)\s+\w+\s*=\s*(\d+)/.exec(segment);
      if (f) {
        const n = Number(f[1]);
        const d = debutSegment + f.index + f[0].lastIndexOf(f[1]);
        const racine = haut.kind === 'oneof' ? (haut.parent?.nom ?? haut.nom) : haut.nom;
        if (n < 1 || n > 536870911 || (n >= 19000 && n <= 19999)) problemes.push(creer('proto-numero-invalide', E, d, d + f[1].length, { numero: n }));
        else if (haut.numeros.has(n)) problemes.push(creer('proto-numero-en-double', E, d, d + f[1].length, { numero: n, nom: racine }));
        else haut.numeros.set(n, d);
      }
    } else if (haut && haut.kind === 'enum') {
      const v = /(?:^|\s)[A-Za-z_]\w*\s*=\s*(-?\d+)/.exec(segment);
      if (v && haut.premier) {
        haut.premier = false;
        if (Number(v[1]) !== 0 && proto3) problemes.push(creer('proto-enum-sans-zero', E, debutSegment + v.index + v[0].lastIndexOf(v[1]), debutSegment + v.index + v[0].length, { nom: haut.nom }));
      }
    }
    debutSegment = i + 1;
  }
}
// --------------------------------------------------------------------------------------------- Terraform
const SECRETS_TF = /\b(password|passwd|secret|secret_key|access_key|token|api_key|private_key)[ \t]*=[ \t]*"([^"$\n]{4,})"/gi;
/** Terraform : blocs uniques, variables déclarées, secrets en clair, accès ouvert à tout Internet, interpolations inutiles. */
export function analyserTerraform(t, m, tokens, problemes) {
  const dansCommentaire = (pos) => jetonEn(tokens, pos)?.t === 'commentaire';
  const vus = new Map();
  const declarees = new Set();
  chaqueCorrespondance(/^[ \t]*(resource|data|variable|output|module|provider)[ \t]+"([^"\n]+)"(?:[ \t]+"([^"\n]+)")?/gm, t, (r) => {
    if (m[r.index + r[0].indexOf(r[1])] !== r[1][0]) return; // dans un commentaire
    const genre = r[1];
    const nom = genre === 'resource' || genre === 'data' ? `${genre} ${r[2]}.${r[3] ?? ''}` : `${genre} ${r[2]}`;
    if (genre === 'variable') declarees.add(r[2]);
    const d = r.index + r[0].indexOf(r[1]);
    if (vus.has(nom)) problemes.push(creer('tf-bloc-en-double', E, d, d + r[0].length - r[0].indexOf(r[1]), { nom }));
    else vus.set(nom, d);
  });
  if (declarees.size > 0) {
    const signalees = new Set();
    chaqueCorrespondance(/(?<![\w.])var\.(\w+)/g, t, (r) => {
      if (declarees.has(r[1]) || dansCommentaire(r.index) || signalees.has(r[1])) return;
      signalees.add(r[1]);
      problemes.push(creer('tf-variable-non-declaree', A, r.index + 4, r.index + 4 + r[1].length, { nom: r[1] }));
    });
  }
  chaqueCorrespondance(SECRETS_TF, t, (r) => { if (!dansCommentaire(r.index)) problemes.push(creer('tf-secret-en-clair', A, r.index, r.index + r[1].length, { nom: r[1] })); });
  chaqueCorrespondance(/cidr_blocks[ \t]*=[ \t]*\[[^\]]*?("0\.0\.0\.0\/0")/g, t, (r) => { if (!dansCommentaire(r.index)) problemes.push(creer('tf-cidr-ouvert', A, r.index + r[0].indexOf(r[1]), r.index + r[0].indexOf(r[1]) + r[1].length)); });
  chaqueCorrespondance(/=[ \t]*("\$\{[^{}"\n]+\}")[ \t]*$/gm, t, (r) => { if (!dansCommentaire(r.index)) problemes.push(creer('tf-interpolation-inutile', A, r.index + r[0].indexOf(r[1]), r.index + r[0].indexOf(r[1]) + r[1].length)); });
}

// ------------------------------------------------------------------------------------------------- Nix
/** Nix : chaque « let » a son « in ». */
export function analyserNix(m, problemes) {
  const pile = [];
  chaqueCorrespondance(/(?<![\w.'\-])(let|in)(?![\w'\-])/g, m, (r) => {
    const d = r.index;
    if (r[1] === 'let') pile.push(d);
    else if (pile.length === 0) problemes.push(creer('nix-in-en-trop', E, d, d + 2));
    else pile.pop();
  });
  for (const d of pile) problemes.push(creer('nix-in-manquant', E, d, d + 3));
}

// ------------------------------------------------------------------------------------------------- Vim
const FINS_VIM = { function: 'endfunction', if: 'endif', for: 'endfor', while: 'endwhile', try: 'endtry', augroup: 'augroup END', def: 'enddef' };
/** Vim script : « function … endfunction », « if … endif », « for … endfor », « while … endwhile », « try … endtry », « augroup … augroup END ». */
export function analyserVim(m, problemes) {
  const pile = [];
  for (const l of lignes(m)) {
    if (l.texte.length > LIGNE_MAX) continue;
    const debut = /^[ \t]*(function|func|fun|def|if|for|while|try|augroup)\b!?(?![ \t]*END\b)/.exec(l.texte);
    const base = debut ? ({ func: 'function', fun: 'function' }[debut[1]] ?? debut[1]) : null;
    // « function('nom') » ou « if » sans rien après : pas un bloc
    const ouvre = debut && !(base === 'function' && /^[ \t]*fun\w*\(/.test(l.texte)) && !(base === 'augroup' && /^[ \t]*augroup[ \t]*$/.test(l.texte)) ? base : null;
    const ev = [];
    if (ouvre) ev.push({ type: 'ouvre', mot: debut[1], base: ouvre, index: debut[0].indexOf(debut[1]) });
    chaqueCorrespondance(/(?<![\w])(endfunction|endfunc|endfun|enddef|endif|endfor|endwhile|endtry|augroup[ \t]+END)(?![\w])/g, l.texte, (r) => ev.push({ type: 'ferme', mot: r[1].replace(/\s+/, ' '), index: r.index }));
    ev.sort((a, b) => a.index - b.index);
    for (const e of ev) {
      const pos = l.d + e.index;
      if (e.type === 'ouvre') { pile.push({ mot: e.mot, base: e.base, d: pos }); continue; }
      if (pile.length === 0) problemes.push(creer('vim-fin-en-trop', E, pos, pos + e.mot.length, { mot: e.mot }));
      else pile.pop();
    }
  }
  for (const b of pile) problemes.push(creer('vim-fin-manquante', E, b.d, b.d + b.mot.length, { mot: b.mot, ferme: FINS_VIM[b.base] }));
}

// ------------------------------------------------------------------------------------------------- Diff
/** Diff : les nombres des en-têtes « @@ » doivent correspondre aux lignes, pas de marque de conflit ajoutée, pas d'espaces en fin de ligne ajoutée. */
export function analyserDiff(t, problemes) {
  const ls = [];
  let d = 0;
  for (;;) {
    const fin = t.indexOf('\n', d);
    ls.push({ texte: t.slice(d, fin < 0 ? t.length : fin).replace(/\r$/, ''), d });
    if (fin < 0) break;
    d = fin + 1;
  }
  let courant = null; // { entete, annonceAnc, annonceNouv, anc, nouv }
  const clore = () => {
    if (!courant) return;
    if (courant.anc !== courant.annonceAnc || courant.nouv !== courant.annonceNouv) {
      const annonce = Math.max(courant.annonceAnc, courant.annonceNouv); const reel = Math.max(courant.anc, courant.nouv);
      problemes.push(creer('diff-compteur-incorrect', E, courant.entete.d, courant.entete.d + courant.entete.texte.length, { annonce, reel }));
    }
    courant = null;
  };
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    const h = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l.texte);
    if (h) { clore(); courant = { entete: l, annonceAnc: Number(h[1] ?? 1), annonceNouv: Number(h[2] ?? 1), anc: 0, nouv: 0 }; continue; }
    if (/^(?:diff |index |--- |\+\+\+ (?!\+))/.test(l.texte) && (!courant || (courant.anc >= courant.annonceAnc && courant.nouv >= courant.annonceNouv))) { clore(); continue; }
    if (!courant) continue;
    const c = l.texte[0];
    if (c === '+') {
      courant.nouv++;
      if (/^\+(?:<{7}|={7}|>{7})(?:\s|$)/.test(l.texte)) problemes.push(creer('diff-conflit', E, l.d, l.d + l.texte.length));
      const fin = /[ \t]+$/.exec(l.texte);
      if (fin && l.texte.length > 1 && fin.index > 0 && l.texte.slice(1).trim() !== '') problemes.push(creer('diff-espace-fin', A, l.d + fin.index, l.d + l.texte.length));
    } else if (c === '-') courant.anc++;
    else if (c === ' ' || (l.texte === '' && i < ls.length - 1)) { courant.anc++; courant.nouv++; }
    // « \ No newline… » et la ligne vide finale ne comptent pas
  }
  clore();
}

// ----------------------------------------------------------------------------------------- Fichier ignore
/** Fichier ignore (.gitignore) : motifs sans espaces ni commentaires en fin de ligne, sans doublon ni négation inutile. */
export function analyserIgnore(t, tokens, problemes) {
  const vus = new Map();
  const dossiersIgnores = [];
  let d = 0;
  for (;;) {
    const fin = t.indexOf('\n', d);
    const brut = t.slice(d, fin < 0 ? t.length : fin).replace(/\r$/, '');
    const ligne = brut.replace(/(?<!\\)[ \t]+$/, '');
    const motif = ligne.trimStart();
    const decalage = d + (ligne.length - motif.length);
    if (motif !== '' && !motif.startsWith('#') && brut.length <= LIGNE_MAX) {
      if (ligne.length < brut.length) problemes.push(creer('ignore-espace-fin', A, d + ligne.length, d + brut.length));
      const negation = motif.startsWith('!');
      const corps = negation ? motif.slice(1) : motif;
      if (negation && corps === '') problemes.push(creer('ignore-negation-vide', E, decalage, decalage + 1));
      else {
        const bs = /\\[A-Za-z0-9_]/.exec(corps);
        if (bs) problemes.push(creer('ignore-antislash', E, decalage + (negation ? 1 : 0) + bs.index, decalage + (negation ? 1 : 0) + bs.index + 1));
        const com = /(?<!\\)[ \t]#/.exec(corps);
        if (com) problemes.push(creer('ignore-commentaire-fin', A, decalage + (negation ? 1 : 0) + com.index + 1, decalage + motif.length));
        if (vus.has(motif)) problemes.push(creer('ignore-doublon', A, decalage, decalage + motif.length, { nom: motif }));
        else vus.set(motif, decalage);
        const chemin = corps.replace(/^\//, '');
        if (negation) {
          const parent = dossiersIgnores.find((p) => chemin.startsWith(p) && chemin.length > p.length);
          if (parent) problemes.push(creer('ignore-negation-inefficace', A, decalage, decalage + motif.length, { nom: parent }));
        } else if (corps.endsWith('/') && !/[*?[]/.test(corps)) dossiersIgnores.push(chemin);
      }
    }
    if (fin < 0) break;
    d = fin + 1;
  }
  void tokens;
}

// ------------------------------------------------------------------------------------------------ LaTeX
/** LaTeX (suite) : étiquettes uniques et références connues, « $ » fermés, « \documentclass » présent. */
export function analyserLatexPlus(t, m, tokens, problemes) {
  const etiquettes = new Map();
  chaqueCorrespondance(/\\label\s*\{([^{}\n]+)\}/g, m, (r) => {
    const d = r.index + r[0].indexOf(r[1]);
    if (etiquettes.has(r[1])) problemes.push(creer('tex-etiquette-en-double', A, d, d + r[1].length, { nom: r[1] }));
    else etiquettes.set(r[1], d);
  });
  if (etiquettes.size > 0 || /\\begin\s*\{document\}/.test(m)) {
    chaqueCorrespondance(/\\(?:ref|eqref|pageref|autoref|cref|Cref|vref|nameref)\s*\{([^{}\n]+)\}/g, m, (r) => {
      let decalage = r.index + r[0].indexOf(r[1]);
      for (const nom of r[1].split(',')) {
        const propre = nom.trim();
        if (propre !== '' && !etiquettes.has(propre)) problemes.push(creer('tex-reference-inconnue', A, decalage + nom.indexOf(propre), decalage + nom.indexOf(propre) + propre.length, { nom: propre }));
        decalage += nom.length + 1;
      }
    });
  }
  const document = /\\begin\s*\{document\}/.exec(m);
  if (document && !/\\documentclass\b/.test(m)) problemes.push(creer('tex-classe-manquante', A, document.index, document.index + document[0].length));
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '$') continue;
    const j = jetonEn(tokens, i);
    if (j && (j.t === 'commentaire' || j.t === 'chaine' || j.t === 'code')) { i = j.f - 1; continue; }
    let barres = 0;
    for (let k = i - 1; k >= 0 && t[k] === '\\'; k--) barres++;
    if (barres % 2 === 0) problemes.push(creer('tex-math-non-ferme', E, i, i + 1));
  }
}

// ----------------------------------------------------------------------------------------------- CMake
/** CMake (suite) : « project » vient après « cmake_minimum_required ». */
export function analyserCmakePlus(m, problemes) {
  const projet = /(?<![\w])project\s*\(/i.exec(m);
  if (projet && !/(?<![\w])cmake_minimum_required\s*\(/i.test(m)) problemes.push(creer('cmake-version-manquante', A, projet.index, projet.index + 7));
}
