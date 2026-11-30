// Suggestions pour les langages du découpeur générique (Python, Rust, Go, C, Java, PHP, Shell, SQL…) et les extraits
// de code (« snippets ») : données et fonctions pures, sans IA. Voir suggestions.js pour le point d'entrée.
//
// Un candidat : { texte, genre, insertion?, affichage? } — `texte` sert à filtrer ce que l'utilisateur a tapé ;
// `insertion` (avec « $0 » pour la position du curseur) est ce qui est réellement écrit s'il choisit ce candidat.

import { DEFINITIONS, MOTS_CLES_TS, TYPES_TS } from './lexiques.js';

const mots = (s) => s.split(/\s+/).filter(Boolean);

/** Fonctions et noms courants de chaque langage (en plus des mots-clés du lexique). */
export const GLOBAUX = {
  py: mots('print len range enumerate zip map filter sorted reversed sum min max abs round open input isinstance issubclass hasattr getattr setattr callable super type id dir vars iter next any all format repr str int float bool list dict set tuple bytes object Exception ValueError TypeError KeyError IndexError RuntimeError StopIteration NotImplementedError __init__ __name__ __main__ __str__ __repr__'),
  rs: mots('println! print! eprintln! format! vec! panic! assert! assert_eq! assert_ne! write! writeln! todo! unimplemented! unreachable! matches! Some None Ok Err Vec String Option Result Box HashMap HashSet BTreeMap Rc Arc RefCell Mutex Default Clone Debug PartialEq Iterator From Into'),
  go: mots('fmt len cap make new append copy delete panic recover close print println string int error bool nil errors os io strings strconv sort time sync context http json log bufio bytes math rand filepath regexp'),
  c: mots('printf scanf fprintf sprintf snprintf fgets fputs puts getchar putchar malloc calloc realloc free memcpy memset memcmp strlen strcmp strncmp strncpy strcat strchr strstr atoi atof exit abort fopen fclose fread fwrite fseek ftell rewind assert main stdin stdout stderr NULL EOF'),
  cpp: mots('std cout cin cerr endl string vector map set unordered_map unordered_set list deque pair make_pair make_shared make_unique shared_ptr unique_ptr sort find begin end size push_back emplace_back printf main nullptr'),
  cs: mots('Console WriteLine ReadLine Write String Math List Dictionary Task Exception ArgumentException InvalidOperationException DateTime Guid File Directory Path LINQ Select Where ToList ToArray Linq System Main'),
  java: mots('System out println print printf String Integer Double Boolean Long Math List ArrayList Map HashMap Set HashSet Optional Arrays Collections Objects Exception RuntimeException IOException StringBuilder Thread Override main length equals hashCode toString'),
  kt: mots('println print readLine listOf mutableListOf mapOf mutableMapOf setOf arrayOf require check error lazy repeat let also apply run with takeIf String Int List Map Set Pair Result main'),
  swift: mots('print debugPrint String Int Double Bool Array Dictionary Set Optional Result Error DispatchQueue Foundation UIKit SwiftUI View State Binding ObservableObject Published'),
  dart: mots('print main runApp String int double bool List Map Set Future Stream Duration DateTime Widget StatelessWidget StatefulWidget BuildContext Scaffold Text Container Column Row Padding State setState'),
  php: mots('echo print isset empty unset count strlen strpos str_replace substr explode implode trim array_map array_filter array_merge array_keys array_values in_array json_encode json_decode file_get_contents file_put_contents htmlspecialchars date time sprintf printf intval floatval is_array is_string is_null define require_once include_once $this $_GET $_POST $_SERVER $_SESSION'),
  rb: mots('puts print p require require_relative attr_accessor attr_reader attr_writer include extend raise each map select reject reduce times upto downto length size first last push pop shift join split strip to_s to_i to_a nil? empty? Struct Hash Array String Integer Float Symbol Comparable Enumerable'),
  lua: mots('print pairs ipairs type tostring tonumber require pcall error assert select setmetatable getmetatable rawget rawset table string math os io coroutine insert remove concat sort format sub gsub find match len upper lower floor ceil random'),
  sh: mots('echo printf read cd ls pwd mkdir rm cp mv cat grep sed awk find sort uniq head tail wc cut tr xargs chmod chown curl wget tar gzip ssh scp git export source alias set unset exit return test true false trap sleep date env which kill ps'),
  sql: mots('COUNT SUM AVG MIN MAX COALESCE NULLIF CAST CONVERT NOW CURRENT_DATE CURRENT_TIMESTAMP UPPER LOWER TRIM SUBSTRING LENGTH CONCAT REPLACE ROUND ABS DATE EXTRACT ROW_NUMBER RANK DENSE_RANK LAG LEAD'),
  dockerfile: mots('latest alpine slim bookworm bullseye ubuntu debian node python golang rust nginx postgres redis'),
  make: mots('$(CC) $(CFLAGS) $(LDFLAGS) $(MAKE) $(RM) $@ $< $^ .PHONY all clean install test wildcard patsubst shell foreach filter subst notdir dir basename'),
};

/** Membres après un point (ou « :: »), selon l'objet qui précède ; `*` = membres courants de n'importe quel objet. */
export const MEMBRES = {
  py: {
    '*': mots('append extend insert pop remove sort reverse index count clear copy keys values items get update setdefault join split strip lstrip rstrip replace format lower upper title startswith endswith find encode decode isdigit isalpha read write close readline readlines seek'),
    os: mots('path getcwd listdir mkdir makedirs remove rename environ getenv system walk sep name'),
    sys: mots('argv exit path stdin stdout stderr version platform modules'),
    math: mots('pi e sqrt pow floor ceil sin cos tan log log2 log10 exp fabs factorial gcd inf nan isnan'),
    json: mots('loads dumps load dump'),
    random: mots('random randint choice choices shuffle sample uniform seed'),
    time: mots('time sleep strftime localtime gmtime perf_counter monotonic'),
    datetime: mots('datetime date time timedelta now today strftime strptime isoformat'),
    re: mots('match search findall finditer sub split compile fullmatch escape IGNORECASE MULTILINE'),
    path: mots('join exists isfile isdir basename dirname abspath splitext getsize'),
  },
  go: {
    fmt: mots('Println Printf Print Sprintf Sprint Sprintln Errorf Fprintf Fprintln Sscanf Scan Scanln'),
    strings: mots('Contains HasPrefix HasSuffix Split Join Replace ReplaceAll ToUpper ToLower TrimSpace Trim Index Fields Repeat Builder NewReader'),
    os: mots('Args Exit Getenv Setenv Open Create ReadFile WriteFile Stdin Stdout Stderr MkdirAll Remove'),
    errors: mots('New Is As Unwrap Join'),
    strconv: mots('Itoa Atoi ParseInt ParseFloat ParseBool FormatInt Quote'),
    time: mots('Now Since Sleep Duration Second Millisecond Minute Hour Date Parse Format After Tick NewTimer'),
    sort: mots('Slice Strings Ints Sort Search'),
    http: mots('Get Post ListenAndServe HandleFunc Handle NewRequest StatusOK StatusNotFound Client ResponseWriter Request'),
    json: mots('Marshal Unmarshal NewEncoder NewDecoder Indent'),
    sync: mots('WaitGroup Mutex RWMutex Once Pool Map'),
    log: mots('Println Printf Fatal Fatalf Panic'),
    math: mots('Sqrt Pow Abs Floor Ceil Max Min Pi MaxInt64 Inf'),
  },
  rs: {
    '*': mots('iter map filter collect unwrap unwrap_or expect len push pop clone to_string to_owned as_str into is_some is_none is_ok is_err ok_or and_then or_else get insert remove contains sort join split trim lines chars parse enumerate zip rev take skip fold any all sum min max'),
    'std': mots('collections fs io env process thread time sync fmt'),
  },
  java: {
    out: mots('println print printf'),
    '*': mots('length charAt substring indexOf contains equals equalsIgnoreCase startsWith endsWith toLowerCase toUpperCase trim split replace isEmpty size get put add remove stream map filter collect forEach toString hashCode getClass'),
    System: mots('out err in currentTimeMillis nanoTime exit getenv lineSeparator'),
    Math: mots('abs max min pow sqrt floor ceil round random PI'),
  },
  c: { '*': mots('length') },
  sh: {},
  php: { '*': mots('format modify getMessage getCode getTrace') },
  rb: { '*': mots('each map select reject reduce length size first last push pop shift join split strip to_s to_i to_a nil? empty? include? sort uniq flatten compact keys values merge') },
  lua: { string: mots('format sub gsub find match len upper lower rep reverse byte char gmatch'), table: mots('insert remove concat sort unpack'), math: mots('floor ceil sqrt random abs max min pi huge sin cos'), os: mots('time date clock getenv exit'), io: mots('write read open lines') },
  kt: { '*': mots('size length isEmpty isNotEmpty map filter forEach first last toList toString let also apply joinToString sorted sum') },
  swift: { '*': mots('count isEmpty append map filter reduce forEach sorted first last contains joined') },
  dart: { '*': mots('length isEmpty isNotEmpty map where forEach toList add remove contains join toString') },
  cs: { Console: mots('WriteLine Write ReadLine ReadKey Clear'), '*': mots('Length Count ToString Equals Add Remove Contains Select Where ToList First Any') },
  cpp: { std: mots('cout cin cerr endl string vector map set unordered_map sort find move make_shared make_unique'), '*': mots('size push_back begin end empty clear at insert erase find c_str') },
};

/** Les extraits de code : { declencheur, nom, code } ; « $0 » = position du curseur. */
export const EXTRAITS = {
  js: [
    { declencheur: 'for', nom: 'for (let i…)', code: 'for (let i = 0; i < $0; i++) {\n\t\n}' },
    { declencheur: 'forof', nom: 'for (const … of …)', code: 'for (const $0 of ) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'ifelse', nom: 'if … else …', code: 'if ($0) {\n\t\n} else {\n\t\n}' },
    { declencheur: 'function', nom: 'function nom() { … }', code: 'function $0() {\n\t\n}' },
    { declencheur: 'arrow', nom: '(…) => { … }', code: 'const $0 = () => {\n\t\n};' },
    { declencheur: 'try', nom: 'try { … } catch', code: 'try {\n\t$0\n} catch (erreur) {\n\t\n}' },
    { declencheur: 'class', nom: 'class Nom { … }', code: 'class $0 {\n\tconstructor() {\n\t\t\n\t}\n}' },
    { declencheur: 'log', nom: 'console.log(…)', code: 'console.log($0);' },
    { declencheur: 'switch', nom: 'switch (…) { … }', code: 'switch ($0) {\n\tcase :\n\t\tbreak;\n\tdefault:\n\t\tbreak;\n}' },
    { declencheur: 'async', nom: 'async function', code: 'async function $0() {\n\t\n}' },
    { declencheur: 'import', nom: 'import … from …', code: "import $0 from '';" },
  ],
  py: [
    { declencheur: 'def', nom: 'def nom(…):', code: 'def $0():\n\t' },
    { declencheur: 'class', nom: 'class Nom:', code: 'class $0:\n\tdef __init__(self):\n\t\t' },
    { declencheur: 'if', nom: 'if …:', code: 'if $0:\n\t' },
    { declencheur: 'ifelse', nom: 'if … else', code: 'if $0:\n\t\nelse:\n\t' },
    { declencheur: 'for', nom: 'for … in …:', code: 'for $0 in :\n\t' },
    { declencheur: 'while', nom: 'while …:', code: 'while $0:\n\t' },
    { declencheur: 'try', nom: 'try / except', code: 'try:\n\t$0\nexcept Exception as e:\n\t' },
    { declencheur: 'with', nom: 'with … as …:', code: 'with $0 as f:\n\t' },
    { declencheur: 'main', nom: 'if __name__ == "__main__"', code: 'if __name__ == "__main__":\n\t$0' },
  ],
  rs: [
    { declencheur: 'fn', nom: 'fn nom() { … }', code: 'fn $0() {\n\t\n}' },
    { declencheur: 'main', nom: 'fn main()', code: 'fn main() {\n\t$0\n}' },
    { declencheur: 'struct', nom: 'struct Nom { … }', code: 'struct $0 {\n\t\n}' },
    { declencheur: 'impl', nom: 'impl Nom { … }', code: 'impl $0 {\n\t\n}' },
    { declencheur: 'match', nom: 'match … { … }', code: 'match $0 {\n\t_ => {}\n}' },
    { declencheur: 'for', nom: 'for … in …', code: 'for $0 in  {\n\t\n}' },
    { declencheur: 'test', nom: '#[test] fn', code: '#[test]\nfn $0() {\n\t\n}' },
  ],
  go: [
    { declencheur: 'func', nom: 'func nom() { … }', code: 'func $0() {\n\t\n}' },
    { declencheur: 'main', nom: 'func main()', code: 'func main() {\n\t$0\n}' },
    { declencheur: 'for', nom: 'for … { … }', code: 'for $0 {\n\t\n}' },
    { declencheur: 'forr', nom: 'for … := range …', code: 'for _, $0 := range  {\n\t\n}' },
    { declencheur: 'if', nom: 'if … { … }', code: 'if $0 {\n\t\n}' },
    { declencheur: 'iferr', nom: 'if err != nil', code: 'if err != nil {\n\t$0\n}' },
    { declencheur: 'struct', nom: 'type Nom struct', code: 'type $0 struct {\n\t\n}' },
  ],
  c: [
    { declencheur: 'main', nom: 'int main(…)', code: 'int main(void) {\n\t$0\n\treturn 0;\n}' },
    { declencheur: 'for', nom: 'for (int i…)', code: 'for (int i = 0; i < $0; i++) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'include', nom: '#include <…>', code: '#include <$0>' },
    { declencheur: 'struct', nom: 'struct Nom { … }', code: 'struct $0 {\n\t\n};' },
  ],
  java: [
    { declencheur: 'main', nom: 'public static void main', code: 'public static void main(String[] args) {\n\t$0\n}' },
    { declencheur: 'class', nom: 'public class Nom', code: 'public class $0 {\n\t\n}' },
    { declencheur: 'for', nom: 'for (int i…)', code: 'for (int i = 0; i < $0; i++) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'try', nom: 'try / catch', code: 'try {\n\t$0\n} catch (Exception e) {\n\t\n}' },
    { declencheur: 'sout', nom: 'System.out.println', code: 'System.out.println($0);' },
  ],
  sh: [
    { declencheur: 'if', nom: 'if … then … fi', code: 'if [ $0 ]; then\n\t\nfi' },
    { declencheur: 'for', nom: 'for … in … do … done', code: 'for $0 in ; do\n\t\ndone' },
    { declencheur: 'while', nom: 'while … do … done', code: 'while $0; do\n\t\ndone' },
    { declencheur: 'case', nom: 'case … esac', code: 'case $0 in\n\t*)\n\t\t;;\nesac' },
    { declencheur: 'function', nom: 'nom() { … }', code: '$0() {\n\t\n}' },
  ],
  sql: [
    { declencheur: 'select', nom: 'SELECT … FROM … WHERE', code: 'SELECT $0\nFROM \nWHERE ;' },
    { declencheur: 'insert', nom: 'INSERT INTO … VALUES', code: 'INSERT INTO $0 ()\nVALUES ();' },
    { declencheur: 'update', nom: 'UPDATE … SET … WHERE', code: 'UPDATE $0\nSET \nWHERE ;' },
    { declencheur: 'delete', nom: 'DELETE FROM … WHERE', code: 'DELETE FROM $0\nWHERE ;' },
    { declencheur: 'create', nom: 'CREATE TABLE', code: 'CREATE TABLE $0 (\n\tid INTEGER PRIMARY KEY,\n\t\n);' },
  ],
  php: [
    { declencheur: 'php', nom: '<?php ?>', code: '<?php\n$0\n?>' },
    { declencheur: 'function', nom: 'function nom() { … }', code: 'function $0() {\n\t\n}' },
    { declencheur: 'foreach', nom: 'foreach (… as …)', code: 'foreach ($0 as $valeur) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'class', nom: 'class Nom { … }', code: 'class $0 {\n\t\n}' },
  ],
  html: [
    { declencheur: 'html5', nom: 'Page HTML complète', code: '<!doctype html>\n<html lang="fr">\n<head>\n\t<meta charset="utf-8">\n\t<meta name="viewport" content="width=device-width, initial-scale=1">\n\t<title>$0</title>\n</head>\n<body>\n\t\n</body>\n</html>' },
    { declencheur: 'link', nom: '<link rel="stylesheet">', code: '<link rel="stylesheet" href="$0">' },
    { declencheur: 'script', nom: '<script src="…">', code: '<script src="$0"></script>' },
    { declencheur: 'form', nom: '<form> avec champ', code: '<form action="$0" method="post">\n\t<label for="nom">Nom</label>\n\t<input id="nom" name="nom" type="text">\n\t<button type="submit">Envoyer</button>\n</form>' },
    { declencheur: 'table', nom: '<table> simple', code: '<table>\n\t<thead>\n\t\t<tr><th>$0</th></tr>\n\t</thead>\n\t<tbody>\n\t\t<tr><td></td></tr>\n\t</tbody>\n</table>' },
  ],
  css: [
    { declencheur: 'flex', nom: 'display: flex centré', code: 'display: flex;\nalign-items: center;\njustify-content: center;$0' },
    { declencheur: 'grid', nom: 'display: grid', code: 'display: grid;\ngrid-template-columns: repeat(auto-fit, minmax($0, 1fr));\ngap: 1rem;' },
    { declencheur: 'media', nom: '@media (min-width…)', code: '@media (min-width: $0) {\n\t\n}' },
    { declencheur: 'keyframes', nom: '@keyframes', code: '@keyframes $0 {\n\tfrom { }\n\tto { }\n}' },
  ],
  md: [],
};
EXTRAITS.ts = EXTRAITS.js;
EXTRAITS.jsx = EXTRAITS.js;
EXTRAITS.tsx = EXTRAITS.js;
EXTRAITS.cpp = EXTRAITS.c;
EXTRAITS.cs = [
  { declencheur: 'class', nom: 'class Nom { … }', code: 'public class $0\n{\n\t\n}' },
  { declencheur: 'for', nom: 'for (int i…)', code: 'for (int i = 0; i < $0; i++)\n{\n\t\n}' },
  { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0)\n{\n\t\n}' },
  { declencheur: 'cw', nom: 'Console.WriteLine', code: 'Console.WriteLine($0);' },
];
EXTRAITS.kt = [
  { declencheur: 'fun', nom: 'fun nom() { … }', code: 'fun $0() {\n\t\n}' },
  { declencheur: 'main', nom: 'fun main()', code: 'fun main() {\n\t$0\n}' },
  { declencheur: 'when', nom: 'when (…) { … }', code: 'when ($0) {\n\telse -> {}\n}' },
];
EXTRAITS.scss = EXTRAITS.css;
EXTRAITS.less = EXTRAITS.css;

/** Les candidats propres à un langage du découpeur générique : mots-clés, constantes, types, noms courants. */
export function candidatsLangage(langue) {
  const def = DEFINITIONS[langue];
  const sortie = [];
  if (def) {
    for (const m of def.motsCles) sortie.push({ texte: def.insensible ? m.toUpperCase() : m, genre: 'motcle' });
    for (const m of def.constantes) sortie.push({ texte: m, genre: 'constante' });
    for (const m of def.types) sortie.push({ texte: m, genre: 'type' });
  }
  if (langue === 'ts' || langue === 'tsx') {
    for (const m of MOTS_CLES_TS) sortie.push({ texte: m, genre: 'motcle' });
    for (const m of TYPES_TS) sortie.push({ texte: m, genre: 'type' });
  }
  for (const m of GLOBAUX[langue] ?? []) sortie.push({ texte: m, genre: 'fonction' });
  return sortie;
}

/** Les candidats « membre » après un point, pour l'objet `objet` (ou les noms courants). */
export function candidatsMembres(langue, objet) {
  const table = MEMBRES[langue];
  if (!table) return [];
  const liste = Object.hasOwn(table, objet) ? table[objet] : (table['*'] ?? []);
  return liste.map((texte) => ({ texte, genre: 'membre' }));
}

/** Les extraits d'un langage, sous forme de candidats. */
export function candidatsExtraits(langue) {
  return (EXTRAITS[langue] ?? []).map((e) => ({ texte: e.declencheur, genre: 'extrait', affichage: e.nom, insertion: e.code }));
}

/**
 * Prépare l'écriture d'un extrait : « $0 » devient la position du curseur, les tabulations deviennent l'indentation
 * du fichier, et les lignes suivantes reprennent l'indentation de la ligne courante.
 * @returns { par, curseur } — `curseur` est le décalage dans `par` (ou la fin du texte s'il n'y a pas de « $0 »)
 */
export function appliquerExtrait(code, { indentLigne = '', unite = '  ' } = {}) {
  const lignes = code.split('\n').map((l, i) => {
    const corps = l.replace(/^\t+/, (t) => unite.repeat(t.length));
    return i === 0 ? corps : indentLigne + corps;
  });
  const texte = lignes.join('\n');
  const i = texte.indexOf('$0');
  if (i < 0) return { par: texte, curseur: texte.length };
  return { par: texte.slice(0, i) + texte.slice(i + 2), curseur: i };
}
