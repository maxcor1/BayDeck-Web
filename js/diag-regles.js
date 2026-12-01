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

// --- Langages ajoutés pour être au niveau de la version native -----------------------------------------------
const DANGEREUSE_C = { code: 'c-fonction-dangereuse', severite: A, re: /(?<![.\w>])(gets|strcpy|strcat|sprintf|vsprintf)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) };
Object.assign(REGLES, {
  objc: [
    { code: 'objc-nslog', severite: A, re: /(?<![\w])(NSLog)\s*\(/gd, groupe: 1 },
    { code: 'objc-egalite-chaine', severite: A, re: /@"[^"\n]*"\s*[=!]=(?!=)|(?<![=!<>])[=!]=\s*@"/gd, groupe: 0 },
    DANGEREUSE_C,
  ],
  scala: [
    { code: 'scala-null', severite: A, re: /(?<![\w.])(null)\b/gd, groupe: 1 },
    { code: 'scala-var', severite: A, re: /(?<![\w.])(var)\s+[\w`]/gd, groupe: 1 },
    { code: 'scala-return', severite: A, re: /(?<![\w.])(return)\b/gd, groupe: 1 },
    { code: 'scala-get-option', severite: A, re: /\.(get)(?![\w(])/gd, groupe: 1 },
  ],
  groovy: [
    { code: 'groovy-eval', severite: A, re: /(?<![\w.])(Eval\.\w+|evaluate)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'groovy-catch-throwable', severite: A, re: /\bcatch\s*\(\s*(?:final\s+)?(Throwable)\b/gd, groupe: 1 },
    { code: 'groovy-systeme-exit', severite: A, re: /\b(System\.exit)\s*\(/gd, groupe: 1 },
    CATCH_VIDE,
  ],
  zig: [
    { code: 'zig-catch-unreachable', severite: A, re: /\b(catch\s+unreachable)\b/gd, groupe: 1 },
    { code: 'zig-debug-print', severite: A, re: /\b(std\.debug\.print)\s*\(/gd, groupe: 1 },
    { code: 'zig-egalite-chaine', severite: A, re: /"[^"\n]*"\s*(?:==|!=)(?!=)|(?<![=!<>])(?:==|!=)\s*"/gd, groupe: 0 },
  ],
  nim: [
    { code: 'nim-cast', severite: A, re: /(?<![\w.])(cast)\s*\[/gd, groupe: 1 },
  ],
  hs: [
    { code: 'hs-fonction-partielle', severite: A, re: /(?<![\w'.])(head|tail|init|last|fromJust)(?![\w':])(?!\s*::)/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'hs-trace', severite: A, re: /(?<![\w'.])(trace(?:Show|ShowId|M|Id)?)(?![\w'])(?!\s*::)/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'hs-undefined', severite: A, re: /(?<![\w'.])(undefined)(?![\w'])/gd, groupe: 1 },
  ],
  ml: [
    { code: 'ml-egalite-physique', severite: A, re: /(?<![=!<>:|&$%@^+\-*/.~?])(==|!=)(?![=>])/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
    { code: 'ml-obj-magic', severite: A, re: /\b(Obj\.magic)\b/gd, groupe: 1 },
  ],
  fs: [
    { code: 'fs-egalite-invalide', severite: E, re: /(?<![=!<>:|&$%@^+\-*/.~?])(==|!=)(?![=>])/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
    { code: 'fs-null', severite: A, re: /(?<![\w.'])(null)\b/gd, groupe: 1 },
    { code: 'fs-mutable', severite: A, re: /(?<![\w.'])(mutable)\b/gd, groupe: 1 },
  ],
  ex: [
    { code: 'ex-io-inspect', severite: A, re: /\b(IO\.inspect)\b/gd, groupe: 1 },
    { code: 'ex-dbg', severite: A, re: /(?<![\w.:])(dbg)\s*\(/gd, groupe: 1 },
    { code: 'ex-concatenation-plus', severite: E, re: /"[^"\n]*"\s*\+(?!\+)|(?<!\+)\+\s*"[^"\n]*"/gd, groupe: 0 },
  ],
  erl: [
    { code: 'erl-operateur-invalide', severite: E, re: /(?<![=!<>/:])(!==|===|!=|&&)(?![=])/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
  ],
  clj: [
    { code: 'clj-prn', severite: A, re: /\(\s*(prn|pprint|tap>)(?=[\s)])/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  jl: [
    { code: 'jl-at-show', severite: A, re: /(@show)\b/gd, groupe: 1 },
    { code: 'jl-eval', severite: A, re: /(?<![\w.!])(eval)\s*\(/gd, groupe: 1 },
  ],
  r: [
    { code: 'r-t-f', severite: A, re: /(?<![\w.$@`])([TF])(?![\w.(`])(?!\s*(?:<-|=(?!=)|->))/gd, groupe: 1, params: (m) => ({ nom: m[1], vrai: m[1] === 'T' ? 'TRUE' : 'FALSE' }) },
    { code: 'r-egalite-na', severite: A, re: /[=!]=\s*NA\b|\bNA\s*[=!]=/gd, groupe: 0 },
    { code: 'r-setwd', severite: A, re: /(?<![\w.])(setwd)\s*\(/gd, groupe: 1 },
    { code: 'r-attach', severite: A, re: /(?<![\w.])(attach)\s*\(/gd, groupe: 1 },
    { code: 'r-seq-length', severite: A, re: /(?<![\w.])(1:(?:length|nrow|ncol))\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'r-rm-list', severite: A, re: /(?<![\w.])rm\s*\(\s*list\s*=\s*ls\s*\(\s*\)\s*\)/gd, groupe: 0 },
  ],
  pl: [
    { code: 'pl-egalite-chaine', severite: A, re: /(==|!=)\s*(?:"[^"\n]*"|'[^'\n]*')|(?:"[^"\n]*"|'[^'\n]*')\s*(==|!=)/gd, groupe: 0, params: (m) => ({ op: m[1] ?? m[2] }) },
    { code: 'pl-open-deux-arguments', severite: A, re: /(?<![\w$@%>])(open)\s*\(?\s*[\w$]+\s*,\s*(?:"|')/gd, groupe: 1,
      // « open(FH, "<", $nom) » (trois arguments) est la bonne forme : le deuxième argument est alors seulement un mode.
      filtre: (m, masque, texte) => !/^open\s*\(?\s*[\w$]+\s*,\s*["']\s*(?:\+?[<>]{1,2}|\|-?|-\|)\s*(?::[\w=()]+\s*)?["']\s*,/.test(texte.slice(m.index, m.index + 120)) },
  ],
  sol: [
    { code: 'sol-tx-origin', severite: A, re: /\b(tx\.origin)\b/gd, groupe: 1 },
    { code: 'sol-selfdestruct', severite: A, re: /(?<![\w.])(selfdestruct|suicide)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'sol-timestamp', severite: A, re: /\b(block\.timestamp)\b/gd, groupe: 1 },
    { code: 'sol-call-non-verifie', severite: A, re: /\.(call)\s*(?:\{[^}\n]*\})?\s*\(/gd, groupe: 1,
      filtre: (m, masque) => { const debut = masque.lastIndexOf('\n', m.index) + 1; const ligne = masque.slice(debut, masque.indexOf('\n', m.index) < 0 ? masque.length : masque.indexOf('\n', m.index)); return !/\bbool\b|\brequire\s*\(|\bif\s*\(|\bassert\s*\(|\(\s*,|=\s*\w/.test(ligne.slice(0, m.index - debut + 20)); } },
    { code: 'sol-var-obsolete', severite: E, re: /(?<![\w.])(var)\s+\w+\s*=/gd, groupe: 1 },
    { code: 'sol-throw-obsolete', severite: E, re: /(?<![\w.])(throw)\s*;/gd, groupe: 1 },
    { code: 'sol-now-obsolete', severite: E, re: /(?<![\w.$])(now)(?![\w(:])/gd, groupe: 1 },
  ],
  ps1: [
    { code: 'ps1-operateur-invalide', severite: E, re: /(?<![=!<>\-+*/%])(==|!=)(?!=)/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
    { code: 'ps1-comparaison-redirection', severite: A, re: /(?<![\w-])(?:if|elseif|while)\s*\([^()\n]*?\s(>=?|<=?)\s/gid, groupe: 1, params: (m) => ({ op: m[1] }) },
    { code: 'ps1-invoke-expression', severite: A, re: /(?<![\w-])(Invoke-Expression|iex)(?![\w-])/gid, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'ps1-write-host', severite: A, re: /(?<![\w-])(Write-Host)(?![\w-])/gid, groupe: 1 },
    { code: 'ps1-alias', severite: A, re: /(?:^|[|;{(][ \t]*)(gci|ls|dir|cat|gc|cp|copy|mv|move|rm|del|ri|ps|kill|sls)(?![\w-])/gimd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'ps1-motdepasse-clair', severite: A, re: /(?<![\w])-(AsPlainText)\b/gid, groupe: 1 },
    { code: 'ps1-cmdlet-obsolete', severite: A, re: /(?<![\w-])(Get-WmiObject|Set-WmiInstance|Invoke-WmiMethod|Remove-WmiObject)(?![\w-])/gid, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  bat: [
    { code: 'bat-set-espaces', severite: A, re: /^[ \t]*@?set[ \t]+(?!\/)[\w.]+[ \t]+=/gimd, groupe: 0 },
    { code: 'bat-pourcent-for', severite: E, re: /\bfor[ \t]+(?:\/\w[ \t]+)*(%[A-Za-z])[ \t]+in\b/gid, groupe: 1 },
    { code: 'bat-egalite-simple', severite: E, re: /\bif[ \t]+(?:\/i[ \t]+)?(?:not[ \t]+)?(?:"[^"\n]*"|%[^%\s]+%|[^\s="]+)[ \t]*=(?!=)/gid, groupe: 0 },
  ],
  asm: [
    { code: 'asm-memoire-deux-operandes', severite: E, re: /^[ \t]*(?:mov|add|sub|cmp|and|or|xor)[ \t]+\[[^\]\n]*\][ \t]*,[ \t]*\[/gimd, groupe: 0 },
    { code: 'asm-taille-manquante', severite: A, re: /^[ \t]*(?:mov|add|sub|cmp)[ \t]+\[[^\]\n]*\][ \t]*,[ \t]*(?:-?\d|0x)/gimd, groupe: 0 },
  ],
  proto: [
    { code: 'proto-point-virgule', severite: E, re: /^[ \t]*(?:(?:optional|required|repeated)[ \t]+)?[\w.]+[ \t]+\w+[ \t]*=[ \t]*\d+(?:[ \t]*\[[^\]\n]*\])?[ \t]*$/gmd, groupe: 0 },
  ],
  tf: [],
  nix: [
    { code: 'nix-url-litterale', severite: A, re: /(?<![\w"'/<:.\-$])((?:https?|ftp):\/\/[^\s;)\]}"']+)/gd, groupe: 1 },
  ],
  cmake: [
    { code: 'cmake-glob', severite: A, re: /\bfile\s*\(\s*(GLOB(?:_RECURSE)?)\b/gid, groupe: 1 },
    { code: 'cmake-include-global', severite: A, re: /(?<![\w])(include_directories|link_directories|link_libraries|add_definitions)\s*\(/gid, groupe: 1, params: (m) => ({ nom: m[1] }) },
  ],
  vim: [
    { code: 'vim-mapping-recursif', severite: A, re: /^[ \t]*(map|nmap|vmap|xmap|smap|omap|imap|lmap|cmap|tmap)!?(?=[ \t])/gimd, groupe: 1, params: (m) => ({ nom: m[1] }) },
    { code: 'vim-egalite-casse', severite: A, re: /[ \t](==|!=|=~|!~)(?![#?])(?=[ \t])/gd, groupe: 1, params: (m) => ({ op: m[1] }) },
  ],
});

// --- Règles ajoutées aux langages d'origine les plus minces -----------------------------------------------------
const ajouterRegles = (langue, ...regles) => { REGLES[langue] = [...(REGLES[langue] ?? []), ...regles]; };
const VOID_MAIN = { code: 'c-void-main', severite: A, re: /(?<![\w.])void[ \t]+(main)\s*\(/gd, groupe: 1 };
const SCANF_CHAINE = { code: 'c-scanf-chaine', severite: A, re: /(?<![\w.>])(scanf|fscanf|sscanf)\s*\(/gd, groupe: 1,
  filtre: (m, masque, texte) => /"[^"\n]*%s/.test(texte.slice(m.index, m.index + 120)) }; // « %s » sans largeur : le texte d'origine est nécessaire (le masque a vidé la chaîne)
ajouterRegles('c', VOID_MAIN, SCANF_CHAINE);
ajouterRegles('cpp', VOID_MAIN, SCANF_CHAINE, { code: 'cpp-using-namespace', severite: A, re: /\b(using[ \t]+namespace[ \t]+std)\b/gd, groupe: 1 });
ajouterRegles('cs',
  { code: 'cs-non-implemente', severite: A, re: /\bthrow[ \t]+new[ \t]+(NotImplementedException)\b/gd, groupe: 1 },
  { code: 'cs-gc-collect', severite: A, re: /\b(GC\.Collect)\s*\(/gd, groupe: 1 });
ajouterRegles('dart',
  { code: 'dart-print', severite: A, re: /(?<![\w.])(print)\s*\(/gd, groupe: 1 },
  { code: 'dart-dynamic', severite: A, re: /(?<![\w.])(dynamic)\b/gd, groupe: 1 });
ajouterRegles('swift',
  { code: 'swift-print', severite: A, re: /(?<![\w.])(print|debugPrint|dump)\s*\(/gd, groupe: 1 },
  { code: 'swift-deballage-force', severite: A, re: /(?<!\b(?:try|as))(?<=[\w)\]])(!)(?=[.\s,)\]?])/gd, groupe: 1 });
ajouterRegles('kt', { code: 'kt-println', severite: A, re: /(?<![\w.])(println|print)\s*\(/gd, groupe: 1 });
ajouterRegles('rb',
  { code: 'rb-debugger', severite: A, re: /(?<![\w.:@$])(binding\.pry|binding\.irb|byebug|debugger)(?![\w?!])/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  { code: 'rb-egalite-nil', severite: A, re: /(==|!=)\s*nil\b/gd, groupe: 0, params: (m) => ({ op: m[1] }) },
  { code: 'rb-rescue-exception', severite: A, re: /\brescue\s+(Exception)\b/gd, groupe: 1 },
  { code: 'rb-eval', severite: A, re: /(?<![\w.:@$])(eval)(?=[\s("'])/gd, groupe: 1 });
ajouterRegles('lua',
  { code: 'lua-obsolete', severite: A, re: /(?<![\w.])(?:(loadstring|setfenv|getfenv|unpack)\s*\(|(table\.getn|math\.(?:pow|ldexp|cosh|sinh|tanh|frexp))(?![\w]))/gd, groupe: 0, params: (m) => ({ nom: m[1] ?? m[2] }) });
ajouterRegles('go',
  { code: 'go-println', severite: A, re: /(?<![\w.])(println|print)\s*\(/gd, groupe: 1, params: (m) => ({ nom: m[1] }) },
  { code: 'go-panic', severite: A, re: /(?<![\w.])(panic)\s*\(/gd, groupe: 1 });
ajouterRegles('sh',
  { code: 'sh-backticks', severite: A, re: /`[^`\n]+`/gd, groupe: 0 },
  { code: 'sh-test-egal-double', severite: A, re: /(?<![\w[])\[[ \t]+[^[\]\n]*?[ \t](==)[ \t][^\]\n]*\]/gd, groupe: 1 },
  { code: 'sh-rm-rf-variable', severite: A, re: /(?<![\w-])(rm)[ \t]+-\w*[rR]\w*/gd, groupe: 1,
    filtre: (m, masque, texte) => { const debut = m.index; const fin = texte.indexOf('\n', debut); const ligne = texte.slice(debut, fin < 0 ? texte.length : fin); return /\$\{?\w+/.test(ligne) && !/:\?/.test(ligne); } });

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
const AVEC_PARENTHESES = new Set(['js', 'ts', 'c', 'cpp', 'cs', 'java', 'php', 'kt', 'dart', 'objc', 'groovy', 'scala', 'sol', 'r', 'pl', 'ps1']);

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
