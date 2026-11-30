// Règles d'analyse « par motif » appliquées au texte masqué (sans commentaires ni contenu des chaînes) :
// les erreurs et avertissements classiques de chaque langage. Fonctions pures, testées avec `node --test`.
// JAMAIS de correction automatique : chaque règle produit un code, l'interface écrit message et conseil.

import { creer, chaqueCorrespondance } from './diag-base.js';

const E = 'erreur';
const A = 'avertissement';

// Un « point » devant empêche d'y voir un mot-clé : `x.var`, `a.eval(` …
const SANS_POINT = '(?<![.\\w$])';

/** Règles à motif : { code, severite, re (drapeaux g et d), groupe, params?(m), filtre?(m, masque) }. */
const JS = [
  { code: 'js-egalite-faible', severite: A, re: /(?<![=!<>+\-*/%&|^])([=!]=)(?![=>])/gd, groupe: 1,
    params: (m) => ({ op: m[1] }),
    filtre: (m, t) => !/^\s*null\b/.test(t.slice(m.index + 2, m.index + 20)) && !/\bnull\s*$/.test(t.slice(Math.max(0, m.index - 20), m.index)) },
  { code: 'js-var', severite: A, re: new RegExp(`${SANS_POINT}(var)\\s+[A-Za-z_$[{]`, 'gd'), groupe: 1 },
  { code: 'js-console', severite: A, re: new RegExp(`${SANS_POINT}(console\\s*\\.\\s*(?:log|debug|info))\\s*\\(`, 'gd'), groupe: 1 },
  { code: 'js-debugger', severite: A, re: new RegExp(`${SANS_POINT}(debugger)\\b`, 'gd'), groupe: 1 },
  { code: 'js-eval', severite: A, re: new RegExp(`${SANS_POINT}(eval)\\s*\\(`, 'gd'), groupe: 1 },
  { code: 'js-comparaison-nan', severite: A, re: /(?:[=!]==?\s*NaN\b|\bNaN\s*[=!]==?)/gd, groupe: 0 },
  { code: 'js-const-sans-valeur', severite: E, re: new RegExp(`${SANS_POINT}const\\s+([A-Za-z_$][\\w$]*)\\s*;`, 'gd'), groupe: 1, params: (m) => ({ nom: m[1] }) },
  { code: 'js-instruction-vide', severite: A, re: new RegExp(`${SANS_POINT}(?:if|while|for)\\s*\\([^()]*\\)\\s*(;)`, 'gd'), groupe: 1,
    filtre: (m, t) => t.slice(0, m.index).trimEnd().slice(-1) !== '}' },
];
// Un « catch » vide est signalé, sauf si un commentaire du texte d'origine explique pourquoi (« catch (e) { /* ignoré */ } »).
const CATCH_VIDE = { code: 'catch-vide', severite: A, re: /\bcatch\b\s{0,200}(?:\([^)]{0,200}\))?\s{0,200}\{\s{0,200}\}/gd, groupe: 0,
  filtre: (m, masque, texte) => !/\/\*|\/\/|#/.test(texte.slice(m.index, m.index + m[0].length)) };

const REGLES = {
  js: [...JS, CATCH_VIDE],
  ts: [...JS, CATCH_VIDE],
  rs: [
    { code: 'rs-unwrap', severite: A, re: /\.(unwrap)\s*\(\s*\)/gd, groupe: 1 },
    { code: 'rs-dbg', severite: A, re: /(?<![\w])(dbg!)\s*[([{]/gd, groupe: 1 },
    { code: 'rs-todo-macro', severite: A, re: /(?<![\w])((?:todo|unimplemented)!)\s*[([{]/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  c: [
    { code: 'c-fonction-dangereuse', severite: A, re: /(?<![.\w>])(gets|strcpy|strcat|sprintf|vsprintf)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  cpp: [
    { code: 'c-fonction-dangereuse', severite: A, re: /(?<![.\w>])(gets|strcpy|strcat|sprintf|vsprintf)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    CATCH_VIDE,
  ],
  java: [
    { code: 'java-egalite-chaine', severite: A, re: /(?:[=!]=\s*"|"\s*[=!]=)/gd, groupe: 0 },
    { code: 'java-printstacktrace', severite: A, re: /\.(printStackTrace)\s*\(\s*\)/gd, groupe: 1 },
    CATCH_VIDE,
  ],
  cs: [{ code: 'cs-async-void', severite: A, re: /\b(async\s+void)\b(?!\s+\w+\s*\(\s*object\b)/gd, groupe: 1 }, CATCH_VIDE], // un gestionnaire d'événement (object sender, …) est le seul cas légitime
  kt: [{ code: 'kt-double-bang', severite: A, re: /(?<![!=])(!!)(?!=)/gd, groupe: 1 }, CATCH_VIDE],
  swift: [{ code: 'swift-force', severite: A, re: /\b(?:try|as)(!)/gd, groupe: 1 }, CATCH_VIDE],
  dart: [CATCH_VIDE],
  php: [
    { code: 'php-egalite-faible', severite: A, re: /(?<![=!<>])([=!]=)(?!=)/gd, groupe: 1 },
    { code: 'php-debug', severite: A, re: /(?<![\w$>:])(var_dump|print_r|var_export)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'php-eval', severite: A, re: /(?<![\w$>:])(eval)\s*\(/gd, groupe: 1 },
    { code: 'php-mysql-obsolete', severite: A, re: /(?<![\w$>:])(mysql_[a-z_]+)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    CATCH_VIDE,
  ],
  sql: [
    { code: 'sql-select-etoile', severite: A, re: /(?<!\bexists\s*\(\s*)\bselect\s+(?:distinct\s+)?(\*)/gid, groupe: 1 }, // « EXISTS (SELECT * …) » est idiomatique
    { code: 'sql-egal-null', severite: A, re: /(=|<>|!=)\s*null\b/gid, groupe: 0, params: (m) => ({ op: m[1] }) },
  ],
  lua: [
    { code: 'lua-different-invalide', severite: E, re: /(!=)/gd, groupe: 1 },
    { code: 'lua-operateur-invalide', severite: E, re: /(?<![=~<>])([+\-*/%]=)(?!=)/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
  ],
  sh: [
    { code: 'sh-affectation-espaces', severite: E, re: /^[ \t]*([A-Za-z_]\w*)[ \t]+=[ \t]*\S/gmd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  go: [
    { code: 'go-else-ligne', severite: E, re: /\}[ \t]*\n[ \t]*(else)\b/gd, groupe: 1 },
  ],
  py: [
    { code: 'py-comparaison-none', severite: A, re: /([=!]=)\s*None\b/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
    { code: 'py-except-nu', severite: A, re: /^[ \t]*(except)\s*:/gmd, groupe: 1 },
    { code: 'py-import-etoile', severite: A, re: /^[ \t]*from\s+[\w.]+\s+import\s+(\*)/gmd, groupe: 1 },
    { code: 'py-defaut-mutable', severite: A, re: /\bdef\s+\w+\s*\([^)]*?=\s*(\[\s*\]|\{\s*\}|set\(\s*\))/gd, groupe: 1 },
  ],
};

/** Appelle les règles d'une langue sur le texte masqué. */
export function appliquerRegles(langue, masque, problemes, texte = masque) {
  for (const r of REGLES[langue] ?? []) {
    chaqueCorrespondance(r.re, masque, (m) => {
      if (r.filtre && !r.filtre(m, masque, texte)) return;
      const [d, f] = m.indices[r.groupe ?? 0];
      problemes.push(creer(r.code, r.severite, d, Math.max(f, d + 1), r.params ? r.params(m) : {}));
    });
  }
}

/** Les langues qui ont des règles par motif (pour les tests). */
export const LANGUES_AVEC_REGLES = Object.keys(REGLES);

// ------------------------------------------------------------------------------ affectation dans une condition
const AVEC_PARENTHESES = new Set(['js', 'ts', 'c', 'cpp', 'cs', 'java', 'php', 'kt', 'dart']);

/** `if (a = b)` : une affectation à la place d'une comparaison (un seul « = » au premier niveau de la parenthèse). */
export function affectationCondition(langue, m, problemes) {
  if (!AVEC_PARENTHESES.has(langue)) return;
  const re = /(?<![.\w$])(?:if|while)\s*\(/g;
  chaqueCorrespondance(re, m, (c) => {
    let prof = 1;
    let i = c.index + c[0].length;
    const debut = i;
    while (i < m.length && prof > 0) {
      const x = m[i];
      if (x === '(' || x === '[' || x === '{') prof++;
      else if (x === ')' || x === ']' || x === '}') prof--;
      else if (prof === 1 && x === '=') {
        const avant = m[i - 1]; const apres = m[i + 1];
        const gauche = m.slice(debut, i);
        const declaration = /(?:^|[;(,])\s*(?:const\s+|static\s+|volatile\s+)*[A-Za-z_][\w:<>,]*(?:\s*[*&]+\s*|\s+)[A-Za-z_]\w*\s*$/.test(gauche) || /\bauto\b/.test(gauche) || gauche.includes(';');
        if (!'=!<>+-*/%&|^?:'.includes(avant) && apres !== '=' && apres !== '>' && i > debut && !declaration) {
          problemes.push(creer('affectation-condition', A, i, i + 1));
          return;
        }
        if (apres === '=') i++; // « == » ou « === » : on saute la suite
      }
      if (i - debut > 2000) return;
      i++;
    }
  });
}

// ----------------------------------------------------------------------------------- commentaires à faire
export function commentairesAFaire(t, tokens, problemes) {
  for (const j of tokens) {
    if (j.t !== 'commentaire') continue;
    const texte = t.slice(j.d, j.f);
    const re = /\b(TODO|FIXME|HACK|XXX)\b/g;
    for (let r = re.exec(texte); r !== null; r = re.exec(texte)) {
      problemes.push(creer('commentaire-a-faire', A, j.d + r.index, j.d + r.index + r[1].length, { mot: r[1] }));
      break; // un signalement par commentaire
    }
  }
}

// ------------------------------------------------------------------------------------------ JavaScript
const TYPEOF_VALIDES = new Set(['undefined', 'object', 'boolean', 'number', 'bigint', 'string', 'symbol', 'function']);

/** Analyses de JavaScript / TypeScript qui demandent un peu de contexte : typeof, déclarations en double, code après return. */
export function analyserJsPlus(t, m, problemes) {
  // typeof x === "strng"
  chaqueCorrespondance(/typeof\s+[\w$.]+\s*[=!]==?\s*(["'`])/g, m, (r) => {
    const q = r.index + r[0].length - 1;
    const fin = m.indexOf(m[q], q + 1);
    if (fin < 0) return;
    const valeur = t.slice(q + 1, fin);
    if (!TYPEOF_VALIDES.has(valeur)) problemes.push(creer('js-typeof-invalide', A, q, fin + 1, { valeur }));
  });
  // typeof "x" === ... dans l'autre sens
  chaqueCorrespondance(/(["'`])[^"'`\n]*\1\s*[=!]==?\s*typeof\b/g, m, (r) => {
    const fin = r.index + r[0].indexOf(r[1], 1);
    const valeur = t.slice(r.index + 1, fin);
    if (/^[a-z]+$/.test(valeur) && !TYPEOF_VALIDES.has(valeur)) problemes.push(creer('js-typeof-invalide', A, r.index, fin + 1, { valeur }));
  });

  // let / const / class déclarés deux fois dans le même bloc
  const re = /[{}()]|(?<![.\w$])(?:let|const|class)\s+([A-Za-z_$][\w$]*)/g;
  const portees = [new Set()];
  let paren = 0;
  chaqueCorrespondance(re, m, (r) => {
    const x = r[0];
    if (x === '{') portees.push(new Set());
    else if (x === '}') { if (portees.length > 1) portees.pop(); }
    else if (x === '(') paren++;
    else if (x === ')') paren = Math.max(0, paren - 1);
    else if (paren === 0) {
      const nom = r[1];
      const dessus = portees.at(-1);
      if (dessus.has(nom)) {
        const d = r.index + r[0].lastIndexOf(nom);
        problemes.push(creer('js-declaration-en-double', 'erreur', d, d + nom.length, { nom }));
      } else dessus.add(nom);
    }
  });

  // Code après return / throw / break / continue dans le même bloc
  chaqueCorrespondance(new RegExp(`${'(?<![.\\w$])'}(return|throw|break|continue)\\b([^;{}]*);\\s*([^\\s}])`, 'gd'), m, (r) => {
    const avant = m.slice(0, r.index).trimEnd();
    const dernier = avant.slice(-1);
    if (dernier === ')' || dernier === ':' || /(?:\belse|\bdo)$/.test(avant) || (dernier !== '' && !'{};'.includes(dernier))) return; // corps d'un if/else/for sans accolades
    const suite = m.slice(r.indices[3][0], r.indices[3][0] + 12);
    if (/^(?:case\b|default\b|function\b|\}|else\b|catch\b|finally\b)/.test(suite)) return;
    const d = r.indices[3][0];
    const mot = /^[\w$]+|^./.exec(m.slice(d))[0];
    problemes.push(creer('js-code-inatteignable', A, d, d + mot.length, { apres: r[1] }));
  });
}
