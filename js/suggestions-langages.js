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

// --- Langages ajoutés pour être au niveau de la version native : noms courants et extraits ------------------------
Object.assign(GLOBAUX, {
  objc: mots('NSLog NSString NSArray NSMutableArray NSDictionary NSMutableDictionary NSNumber NSObject NSInteger NSUInteger alloc init dealloc retain release autorelease description UIView UIViewController UILabel UIButton'),
  scala: mots('println print Seq List Map Set Vector Option Some None Either Left Right Try Success Failure Future map flatMap filter foldLeft foldRight foreach mkString getOrElse require assert args'),
  groovy: mots('println print each collect find findAll inject any every sort unique join split size length contains toString sleep System args'),
  zig: mots('std debug print allocator ArrayList HashMap mem fmt os fs testing expect assert panic main'),
  nim: mots('echo add len high low inc dec newSeq newString readLine open close split join strip parseInt parseFloat contains sort reversed strutils sequtils tables os'),
  hs: mots('putStrLn print show read map filter foldl foldr zip zipWith length head tail last init reverse take drop concat concatMap sum product maximum minimum lines unlines words unwords fst snd return pure fmap mapM_ forM_ getLine Just Nothing'),
  ml: mots('print_string print_endline print_int Printf Printf.printf List Array String Hashtbl Option Result ref incr decr fst snd not failwith invalid_arg raise ignore map filter fold_left fold_right iter length rev'),
  fs: mots('printfn printf sprintf failwith List Seq Array Map Set Option Result String async task seq map filter fold iter length rev sum max min ignore id fst snd'),
  ex: mots('IO puts inspect Enum map filter reduce each Map Keyword List String Integer Float Agent Task GenServer Supervisor Process spawn send receive Kernel length hd tl elem'),
  erl: mots('io format lists map filter foldl foldr reverse length hd tl element spawn self send receive ok error true false atom_to_list list_to_atom proplists maps gen_server'),
  clj: mots('println str map filter reduce first rest cons conj assoc dissoc get keys vals count range take drop apply partial comp inc dec nth into doall swap! reset! atom deref'),
  jl: mots('println print length push! pop! append! map filter reduce sum prod maximum minimum zeros ones rand collect range enumerate zip join split replace string parse typeof isa Dict Array'),
  r: mots('print cat paste paste0 length c list vector matrix data.frame nrow ncol head tail names str summary mean median sd sum min max round seq rep sapply lapply apply ifelse is.na read.csv write.csv library plot'),
  pl: mots('print printf say die warn push pop shift unshift splice join split sort reverse keys values each exists delete defined scalar length substr index sprintf open close chomp lc uc'),
  sol: mots('msg sender value block timestamp number require assert revert emit address balance transfer send call keccak256 abi mapping uint256 string bytes public private external internal view pure payable'),
  ps1: mots('Write-Host Write-Output Write-Error Get-ChildItem Get-Content Set-Content Get-Item Remove-Item Copy-Item Move-Item New-Item Get-Process Get-Service Select-Object Where-Object ForEach-Object Sort-Object Out-File Invoke-WebRequest Test-Path Set-Location'),
  bat: mots('echo set setlocal endlocal if else for goto call exit pause cd dir copy move del mkdir rmdir type cls start title %1 %2 %~dp0 errorlevel'),
  asm: mots('eax ebx ecx edx esi edi ebp esp rax rbx rcx rdx rsi rdi rbp rsp mov push pop call ret syscall int'),
  graphql: mots('query mutation subscription fragment Int Float String Boolean ID type input enum interface union scalar directive'),
  proto: mots('syntax proto3 message enum service rpc returns repeated optional oneof map package import option string int32 int64 bool bytes double float'),
  tf: mots('resource variable output module provider data locals terraform required_providers required_version count for_each depends_on lifecycle var local each aws_instance aws_s3_bucket'),
  nix: mots('pkgs lib builtins mkDerivation mkShell buildInputs nativeBuildInputs fetchFromGitHub stdenv callPackage import inherit rec with let in'),
  cmake: mots('cmake_minimum_required project add_executable add_library target_link_libraries target_include_directories find_package set option message include add_subdirectory install configure_file CMAKE_CXX_STANDARD CMAKE_BUILD_TYPE'),
  vim: mots('set let nnoremap inoremap vnoremap nmap imap map noremap autocmd augroup syntax highlight colorscheme function endfunction if endif for endfor echo execute call mapleader'),
});

Object.assign(EXTRAITS, {
  jsonc: [{ declencheur: 'objet', nom: '{ "clé": valeur }', code: '{\n\t"$0": \n}' }],
  objc: [
    { declencheur: 'interface', nom: '@interface … @end', code: '@interface $0 : NSObject\n@end' },
    { declencheur: 'log', nom: 'NSLog(@"…")', code: 'NSLog(@"$0");' },
    { declencheur: 'main', nom: 'int main', code: 'int main(int argc, const char * argv[]) {\n\t@autoreleasepool {\n\t\t$0\n\t}\n\treturn 0;\n}' },
  ],
  scala: [
    { declencheur: 'def', nom: 'def nom(…): Type = …', code: 'def $0(): Unit = {\n\t\n}' },
    { declencheur: 'class', nom: 'case class', code: 'case class $0()' },
    { declencheur: 'main', nom: 'object Main', code: 'object Main {\n\tdef main(args: Array[String]): Unit = {\n\t\t$0\n\t}\n}' },
    { declencheur: 'match', nom: 'x match { … }', code: '$0 match {\n\tcase _ =>\n}' },
  ],
  groovy: [
    { declencheur: 'def', nom: 'def nom() { … }', code: 'def $0() {\n\t\n}' },
    { declencheur: 'class', nom: 'class Nom { … }', code: 'class $0 {\n\t\n}' },
    { declencheur: 'each', nom: '….each { … }', code: '$0.each { it ->\n\t\n}' },
  ],
  zig: [
    { declencheur: 'main', nom: 'pub fn main()', code: 'const std = @imp' + 'ort("std");\n\npub fn main() !void {\n\t$0\n}' }, // le mot est coupé en deux : le fichier unique prendrait ce texte pour un import dynamique
    { declencheur: 'fn', nom: 'fn nom() void', code: 'fn $0() void {\n\t\n}' },
    { declencheur: 'test', nom: 'test "…" { … }', code: 'test "$0" {\n\t\n}' },
  ],
  nim: [
    { declencheur: 'proc', nom: 'proc nom(…): Type =', code: 'proc $0() =\n\t' },
    { declencheur: 'for', nom: 'for … in …:', code: 'for $0 in :\n\t' },
    { declencheur: 'if', nom: 'if … :', code: 'if $0:\n\t' },
  ],
  hs: [
    { declencheur: 'main', nom: 'main :: IO ()', code: 'main :: IO ()\nmain = do\n\t$0' },
    { declencheur: 'module', nom: 'module Main where', code: 'module Main where\n\n$0' },
    { declencheur: 'data', nom: 'data Type = …', code: 'data $0 = ' },
    { declencheur: 'case', nom: 'case … of', code: 'case $0 of\n\t_ -> ' },
  ],
  ml: [
    { declencheur: 'let', nom: 'let nom = …', code: 'let $0 = ' },
    { declencheur: 'match', nom: 'match … with', code: 'match $0 with\n| _ -> ' },
    { declencheur: 'type', nom: 'type nom = …', code: 'type $0 = ' },
  ],
  fs: [
    { declencheur: 'let', nom: 'let nom = …', code: 'let $0 = ' },
    { declencheur: 'match', nom: 'match … with', code: 'match $0 with\n| _ -> ' },
    { declencheur: 'main', nom: '[<EntryPoint>] main', code: '[<EntryPoint>]\nlet main argv =\n\t$0\n\t0' },
  ],
  ex: [
    { declencheur: 'defmodule', nom: 'defmodule Nom do … end', code: 'defmodule $0 do\n\t\nend' },
    { declencheur: 'def', nom: 'def nom(…) do … end', code: 'def $0() do\n\t\nend' },
    { declencheur: 'case', nom: 'case … do … end', code: 'case $0 do\n\t_ -> \nend' },
    { declencheur: 'fn', nom: 'fn … -> … end', code: 'fn $0 -> end' },
  ],
  erl: [
    { declencheur: 'module', nom: '-module(…).', code: '-module($0).\n-export([]).' },
    { declencheur: 'case', nom: 'case … of … end', code: 'case $0 of\n\t_ -> ok\nend' },
  ],
  clj: [
    { declencheur: 'defn', nom: '(defn nom [...] …)', code: '(defn $0 []\n\t)' },
    { declencheur: 'let', nom: '(let [...] …)', code: '(let [$0]\n\t)' },
    { declencheur: 'ns', nom: '(ns …)', code: '(ns $0)' },
  ],
  jl: [
    { declencheur: 'function', nom: 'function nom(…) … end', code: 'function $0()\n\t\nend' },
    { declencheur: 'for', nom: 'for … in … end', code: 'for $0 in \n\t\nend' },
    { declencheur: 'if', nom: 'if … end', code: 'if $0\n\t\nend' },
    { declencheur: 'struct', nom: 'struct Nom … end', code: 'struct $0\n\t\nend' },
  ],
  r: [
    { declencheur: 'function', nom: 'nom <- function(…) { … }', code: '$0 <- function() {\n\t\n}' },
    { declencheur: 'for', nom: 'for (… in …)', code: 'for ($0 in ) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'lib', nom: 'library(…)', code: 'library($0)' },
  ],
  pl: [
    { declencheur: 'sub', nom: 'sub nom { … }', code: 'sub $0 {\n\tmy ($self) = @_;\n\t\n}' },
    { declencheur: 'for', nom: 'foreach my … (…)', code: 'foreach my $item (@$0) {\n\t\n}' },
    { declencheur: 'shebang', nom: 'Début de script', code: '#!/usr/bin/perl\nuse strict;\nuse warnings;\n\n$0' },
  ],
  sol: [
    { declencheur: 'contract', nom: 'contract Nom { … }', code: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;\n\ncontract $0 {\n\t\n}' },
    { declencheur: 'function', nom: 'function nom() public', code: 'function $0() public {\n\t\n}' },
    { declencheur: 'event', nom: 'event Nom(…)', code: 'event $0();' },
  ],
  ps1: [
    { declencheur: 'function', nom: 'function Nom { … }', code: 'function $0 {\n\tparam()\n\t\n}' },
    { declencheur: 'foreach', nom: 'foreach ($x in …)', code: 'foreach ($item in $0) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'try', nom: 'try { … } catch', code: 'try {\n\t$0\n} catch {\n\tWrite-Error $_\n}' },
  ],
  bat: [
    { declencheur: 'echo', nom: '@echo off', code: '@echo off\n$0' },
    { declencheur: 'if', nom: 'if exist … goto', code: 'if exist "$0" goto fin\n:fin' },
    { declencheur: 'for', nom: 'for %%i in (…) do', code: 'for %%i in ($0) do (\n\techo %%i\n)' },
  ],
  asm: [
    { declencheur: 'start', nom: 'section .text / _start', code: 'section .text\nglobal _start\n\n_start:\n\t$0' },
    { declencheur: 'exit', nom: 'sortie Linux (syscall)', code: 'mov eax, 1\nxor ebx, ebx\nint 0x80' },
  ],
  graphql: [
    { declencheur: 'query', nom: 'query Nom { … }', code: 'query $0 {\n\t\n}' },
    { declencheur: 'type', nom: 'type Nom { … }', code: 'type $0 {\n\t\n}' },
    { declencheur: 'mutation', nom: 'mutation Nom { … }', code: 'mutation $0 {\n\t\n}' },
  ],
  proto: [
    { declencheur: 'message', nom: 'message Nom { … }', code: 'message $0 {\n\t\n}' },
    { declencheur: 'syntax', nom: 'syntax = "proto3";', code: 'syntax = "proto3";\n\npackage $0;' },
    { declencheur: 'service', nom: 'service Nom { rpc … }', code: 'service $0 {\n\trpc ();\n}' },
  ],
  tf: [
    { declencheur: 'resource', nom: 'resource "type" "nom" { … }', code: 'resource "$0" "" {\n\t\n}' },
    { declencheur: 'variable', nom: 'variable "nom" { … }', code: 'variable "$0" {\n\ttype    = string\n\tdefault = ""\n}' },
    { declencheur: 'output', nom: 'output "nom" { … }', code: 'output "$0" {\n\tvalue = \n}' },
  ],
  nix: [
    { declencheur: 'let', nom: 'let … in …', code: 'let\n\t$0 = ;\nin ' },
    { declencheur: 'shell', nom: 'pkgs.mkShell', code: '{ pkgs ? import <nixpkgs> {} }:\npkgs.mkShell {\n\tbuildInputs = [ $0 ];\n}' },
  ],
  cmake: [
    { declencheur: 'project', nom: 'Projet de base', code: 'cmake_minimum_required(VERSION 3.20)\nproject($0)\n' },
    { declencheur: 'exe', nom: 'add_executable(…)', code: 'add_executable($0 main.cpp)' },
    { declencheur: 'if', nom: 'if(…) … endif()', code: 'if($0)\n\t\nendif()' },
    { declencheur: 'foreach', nom: 'foreach(…) … endforeach()', code: 'foreach($0)\n\t\nendforeach()' },
  ],
  vim: [
    { declencheur: 'function', nom: 'function! Nom() … endfunction', code: 'function! $0()\n\t\nendfunction' },
    { declencheur: 'map', nom: 'nnoremap …', code: 'nnoremap <leader>$0 :<CR>' },
    { declencheur: 'if', nom: 'if … endif', code: 'if $0\n\t\nendif' },
  ],
});

// --- Membres (après « . », « :: », « : » ou « / ») des langages ajoutés, et des langages d'origine qui en avaient peu ------
const fusionner = (langue, table) => { MEMBRES[langue] = { ...(MEMBRES[langue] ?? {}), ...table }; };
fusionner('objc', {
  '*': mots('length count string array dictionary firstObject lastObject description UTF8String intValue integerValue floatValue doubleValue boolValue uppercaseString lowercaseString isEmpty hash class superclass'),
  NSString: mots('stringWithFormat stringWithString stringWithContentsOfFile'),
  NSArray: mots('arrayWithObjects arrayWithArray array'),
  NSDictionary: mots('dictionaryWithObjectsAndKeys dictionary dictionaryWithDictionary'),
});
fusionner('scala', {
  '*': mots('map flatMap filter filterNot foldLeft foldRight reduce foreach mkString toList toSet toMap toArray head headOption tail last init isEmpty nonEmpty length size zip zipWithIndex take drop takeWhile dropWhile sum max min sorted sortBy reverse contains exists forall find getOrElse get isDefined collect groupBy partition distinct flatten indexOf slice'),
  Math: mots('abs max min pow sqrt floor ceil round random PI E'),
  Future: mots('successful failed apply sequence traverse'),
  Option: mots('apply empty'),
  List: mots('apply empty fill range tabulate concat'),
});
fusionner('groovy', {
  '*': mots('each eachWithIndex collect find findAll inject any every sort unique join split size length contains toString trim toUpperCase toLowerCase isEmpty first last flatten sum max min take drop reverse count groupBy'),
  System: mots('out err in currentTimeMillis nanoTime exit getenv lineSeparator'),
  out: mots('println print printf'),
  Math: mots('abs max min pow sqrt floor ceil round random PI'),
});
fusionner('zig', {
  std: mots('debug mem fmt heap ArrayList HashMap AutoHashMap io fs os testing math Thread time meta process log json sort ascii unicode'),
  debug: mots('print assert panic'),
  mem: mots('eql copy indexOf split tokenize trim startsWith endsWith Allocator sort span'),
  testing: mots('expect expectEqual expectError expectEqualStrings allocator'),
  heap: mots('page_allocator GeneralPurposeAllocator ArenaAllocator FixedBufferAllocator c_allocator'),
  fmt: mots('allocPrint bufPrint parseInt parseFloat format'),
  math: mots('pow sqrt floor ceil min max maxInt minInt abs pi e'),
  io: mots('getStdOut getStdIn getStdErr Writer Reader'),
  log: mots('info warn err debug'),
});
fusionner('nim', {
  '*': mots('add len high low contains find sort reversed join split strip toUpperAscii toLowerAscii startsWith endsWith replace parseInt parseFloat insert delete pop del items pairs keys values hasKey getOrDefault'),
  strutils: mots('split join strip replace contains startsWith endsWith toUpperAscii toLowerAscii parseInt parseFloat repeat align'),
  os: mots('getEnv putEnv fileExists dirExists createDir removeFile joinPath splitFile walkFiles getCurrentDir'),
  math: mots('sqrt pow floor ceil round abs sin cos tan ln exp PI'),
});
for (const alias of ['Map', 'M']) fusionner('hs', { [alias]: mots('insert lookup fromList toList member delete adjust alter findWithDefault empty singleton size keys elems union unionWith filter map foldr foldrWithKey insertWith notMember null') });
for (const alias of ['Set', 'S']) fusionner('hs', { [alias]: mots('insert member notMember delete empty singleton fromList toList size union difference intersection filter map null') });
for (const alias of ['List', 'L']) fusionner('hs', { [alias]: mots('sort sortBy sortOn nub group groupBy partition intercalate isPrefixOf isSuffixOf isInfixOf foldl\' transpose zip3 unfoldr find findIndex elemIndex splitAt span insert delete') });
for (const alias of ['Char', 'C']) fusionner('hs', { [alias]: mots('isDigit isAlpha isAlphaNum isSpace isUpper isLower toUpper toLower ord chr digitToInt intToDigit') });
for (const alias of ['Text', 'T']) fusionner('hs', { [alias]: mots('pack unpack length append concat words unwords lines unlines strip toUpper toLower splitOn replace isPrefixOf isInfixOf null empty') });
fusionner('hs', { IO: mots('putStrLn putStr print getLine readFile writeFile appendFile interact'), Maybe: mots('fromMaybe maybe isJust isNothing fromJust catMaybes mapMaybe listToMaybe') });
fusionner('ml', {
  List: mots('map filter fold_left fold_right iter iteri length rev nth hd tl mem assoc sort concat flatten exists for_all find partition init mapi append'),
  Array: mots('make init length get set map iter iteri fold_left sub append to_list of_list sort blit copy fill'),
  String: mots('length sub concat split_on_char trim uppercase_ascii lowercase_ascii contains index get make init equal compare starts_with ends_with'),
  Hashtbl: mots('create add replace find find_opt mem remove iter fold length reset'),
  Printf: mots('printf sprintf eprintf fprintf'),
  Option: mots('map bind value get is_some is_none some none'),
  Map: mots('Make empty add find find_opt mem remove iter fold bindings'),
  Buffer: mots('create add_string add_char contents length clear'),
  Sys: mots('argv getenv time command file_exists readdir'),
  Char: mots('code chr uppercase_ascii lowercase_ascii escaped'),
});
fusionner('fs', {
  List: mots('map filter fold iter length rev sum max min sort sortBy head tail isEmpty exists forall find tryFind zip collect distinct groupBy partition take skip'),
  Seq: mots('map filter fold iter length sum toList toArray take skip head isEmpty exists forall find collect distinct groupBy'),
  Array: mots('map filter fold iter length sum sort sortBy zeroCreate init rev append exists forall find'),
  Map: mots('add remove find tryFind containsKey ofList toList empty count'),
  String: mots('concat join length replace split'),
  Option: mots('map bind defaultValue isSome isNone get'),
  Console: mots('WriteLine Write ReadLine ReadKey Clear'),
  Async: mots('RunSynchronously Parallel Sleep AwaitTask Start'),
});
fusionner('ex', {
  Enum: mots('map filter reduce each find any? all? count member? sort sort_by reverse take drop zip into to_list at join flat_map group_by uniq min max sum with_index'),
  Map: mots('get put delete has_key? keys values merge new to_list update fetch take drop filter'),
  List: mots('first last flatten foldl foldr delete insert_at duplicate wrap zip keyfind'),
  String: mots('upcase downcase length split trim replace contains? starts_with? ends_with? to_integer to_float slice reverse capitalize graphemes'),
  IO: mots('puts inspect gets write read binwrite'),
  Kernel: mots('inspect is_nil is_list is_map is_atom is_binary length hd tl elem put_in get_in max min'),
  Keyword: mots('get put delete keys values merge fetch has_key?'),
  Integer: mots('parse to_string digits pow'),
  Float: mots('parse round floor ceil to_string'),
  Process: mots('sleep send spawn register whereis alive? exit monitor'),
  Task: mots('async await async_stream start start_link'),
  Agent: mots('start start_link get update get_and_update stop'),
  GenServer: mots('start start_link call cast reply stop'),
  File: mots('read write exists? mkdir mkdir_p rm rm_rf ls stat cp'),
  Path: mots('join basename dirname extname expand'),
  Regex: mots('match? run scan replace split named_captures compile'),
  Stream: mots('map filter take drop cycle iterate repeatedly unfold run'),
  DateTime: mots('utc_now now to_iso8601 diff add'),
  System: mots('get_env put_env cmd halt monotonic_time'),
  Logger: mots('info warning error debug'),
});
fusionner('erl', {
  lists: mots('map filter foldl foldr reverse sort usort member nth seq sum max min zip unzip flatten append delete keyfind keysort'),
  maps: mots('new get put find remove keys values to_list from_list merge fold map filter is_key size update'),
  io: mots('format fwrite put_chars get_line read'),
  string: mots('concat length tokens split trim to_upper to_lower join substr str'),
  erlang: mots('length hd tl element setelement tuple_size list_to_binary binary_to_list integer_to_list list_to_integer atom_to_list spawn self send is_list is_atom is_integer now monotonic_time halt'),
  proplists: mots('get_value get_all_values lookup delete'),
  ets: mots('new insert lookup delete tab2list select foldl info'),
  gen_server: mots('start_link start call cast reply stop'),
  file: mots('read_file write_file open close list_dir make_dir delete'),
  timer: mots('sleep send_after tc'),
  os: mots('getenv putenv cmd timestamp'),
});
fusionner('clj', {
  str: mots('join split replace trim upper-case lower-case capitalize includes? starts-with? ends-with? blank? reverse'),
  string: mots('join split replace trim upper-case lower-case capitalize includes? starts-with? ends-with? blank? reverse'),
  s: mots('join split replace trim upper-case lower-case capitalize includes? starts-with? ends-with? blank? reverse'),
  set: mots('union intersection difference subset? superset? select project rename'),
  io: mots('file reader writer resource input-stream output-stream copy'),
  walk: mots('postwalk prewalk keywordize-keys stringify-keys'),
  edn: mots('read-string read'),
  math: mots('sqrt pow abs floor ceil round sin cos tan log exp PI E'),
  pprint: mots('pprint print-table cl-format'),
  test: mots('is deftest testing run-tests are use-fixtures'),
});
fusionner('jl', {
  Dates: mots('now today Date DateTime Day Month Year Hour Minute Second format year month day dayofweek'),
  Random: mots('rand randn seed! shuffle randperm randstring MersenneTwister'),
  LinearAlgebra: mots('norm dot cross det inv eigen svd qr lu diag I transpose tr'),
  Statistics: mots('mean median std var quantile cor cov'),
  Printf: mots('printf sprintf'),
  Base: mots('println print show length push! pop! map filter reduce sum prod sort collect range zip enumerate'),
  Iterators: mots('product partition take drop cycle repeated flatten zip enumerate'),
  Threads: mots('@spawn @threads nthreads threadid'),
});
fusionner('r', {
  dplyr: mots('filter select mutate arrange group_by summarise summarize left_join inner_join right_join full_join count n distinct rename pull slice bind_rows bind_cols across case_when if_else'),
  ggplot2: mots('ggplot aes geom_point geom_line geom_bar geom_histogram geom_boxplot geom_col theme labs facet_wrap scale_x_continuous ggsave'),
  stats: mots('sd var median quantile lm cor rnorm runif rbinom dnorm pnorm qnorm t.test'),
  utils: mots('head tail str read.csv write.csv install.packages data'),
  base: mots('paste paste0 print cat length sum mean sort order unique rev seq rep nchar substr gsub sub grepl'),
  purrr: mots('map map_dbl map_chr map_lgl map_int map_dfr walk reduce keep discard pluck'),
  tidyr: mots('pivot_longer pivot_wider separate unite drop_na replace_na fill unnest'),
  stringr: mots('str_detect str_replace str_replace_all str_sub str_split str_length str_to_upper str_to_lower str_trim str_c'),
  readr: mots('read_csv write_csv read_tsv read_delim read_lines'),
  tibble: mots('tibble as_tibble tribble add_row'),
  read: mots('csv table delim fwf'),
  write: mots('csv table'),
  is: mots('na null numeric character function logical data.frame element'),
  as: mots('numeric character integer factor Date data.frame list vector logical matrix'),
  Sys: mots('time Date getenv setenv sleep'),
  file: mots('path exists remove copy rename create'),
  data: mots('frame'),
});
fusionner('pl', {
  '*': mots('new isa can DOES VERSION import'),
  Util: mots('sum sum0 max min first reduce shuffle uniq any all none maxstr minstr'),
  POSIX: mots('floor ceil strftime fmod INT_MAX DBL_MAX'),
  Spec: mots('catfile catdir tmpdir rel2abs abs2rel splitdir'),
  Basename: mots('basename dirname fileparse'),
  Carp: mots('croak confess carp cluck'),
  Dumper: mots('Dumper'),
});
fusionner('sol', {
  msg: mots('sender value data sig gas'),
  block: mots('timestamp number difficulty gaslimit coinbase chainid basefee prevrandao'),
  tx: mots('origin gasprice'),
  abi: mots('encode encodePacked encodeWithSelector encodeWithSignature decode'),
  '*': mots('balance transfer send call delegatecall staticcall code codehash push pop length'),
});
fusionner('ps1', {
  '*': mots('Length Count Name FullName Trim Split Replace ToString ToUpper ToLower Contains StartsWith EndsWith Substring IndexOf Add Remove Keys Values ContainsKey PadLeft PadRight Insert'),
  env: mots('PATH HOME USERPROFILE TEMP TMP COMPUTERNAME USERNAME APPDATA LOCALAPPDATA PATHEXT OS PROCESSOR_ARCHITECTURE SystemRoot ProgramFiles'),
  Math: mots('Abs Max Min Round Floor Ceiling Pow Sqrt PI Sin Cos Tan Log Truncate'),
  Convert: mots('ToInt32 ToInt64 ToDouble ToString ToBoolean FromBase64String ToBase64String'),
  DateTime: mots('Now Today UtcNow Parse ParseExact'),
  String: mots('Join Format IsNullOrEmpty IsNullOrWhiteSpace Concat'),
  Environment: mots('GetEnvironmentVariable SetEnvironmentVariable NewLine OSVersion UserName MachineName'),
  Path: mots('Combine GetFileName GetExtension GetDirectoryName GetFileNameWithoutExtension GetTempPath'),
  File: mots('ReadAllText WriteAllText Exists Delete Copy Move AppendAllText ReadAllLines'),
  Directory: mots('Exists CreateDirectory Delete GetFiles GetDirectories GetCurrentDirectory'),
});
fusionner('tf', {
  each: mots('key value'),
  path: mots('module root cwd'),
  count: mots('index'),
  terraform: mots('workspace'),
  self: mots('id arn name'),
});
fusionner('nix', {
  pkgs: mots('git curl wget jq ripgrep fd bat htop tree vim neovim emacs tmux zsh fish python3 nodejs go rustc cargo gcc gnumake cmake pkg-config openssl zlib sqlite docker kubectl terraform mkShell mkDerivation stdenv lib fetchFromGitHub fetchurl callPackage writeShellScriptBin buildEnv'),
  lib: mots('mkOption mkIf mkDefault mkForce mkMerge mkEnableOption optional optionals optionalString concatStringsSep concatMap mapAttrs filterAttrs attrNames attrValues hasAttr getAttr types foldl\' flatten unique elem head tail length'),
  builtins: mots('map filter fetchurl fetchGit fetchTarball readFile readDir toString length head tail elem hasAttr getAttr attrNames attrValues genList stringLength substring currentSystem toJSON fromJSON trace throw abort pathExists import'),
  stdenv: mots('mkDerivation lib isLinux isDarwin hostPlatform'),
  types: mots('str int bool path listOf attrsOf nullOr enum package lines either'),
});
fusionner('proto', { protobuf: mots('Timestamp Duration Any Empty Struct Value ListValue FieldMask Int32Value StringValue BoolValue') });
fusionner('vim', { g: mots('mapleader maplocalleader loaded_netrw'), v: mots('true false null version count errmsg') });
// Langages d'origine : plus de membres
fusionner('rs', {
  String: mots('new from from_utf8 with_capacity'), Vec: mots('new with_capacity from'), HashMap: mots('new with_capacity from'), HashSet: mots('new with_capacity from'),
  Box: mots('new from'), Rc: mots('new clone strong_count'), Arc: mots('new clone strong_count'), RefCell: mots('new'), Mutex: mots('new'),
  Duration: mots('from_secs from_millis from_micros'), Instant: mots('now'), Option: mots('Some None'), Result: mots('Ok Err'),
  fs: mots('read_to_string write read create_dir_all remove_file copy rename metadata File'), io: mots('stdin stdout stderr Read Write BufRead BufReader Result Error'),
  env: mots('args var vars current_dir'), process: mots('exit Command'), thread: mots('spawn sleep'), time: mots('Duration Instant SystemTime'),
  fmt: mots('Display Debug Formatter Result'),
});
fusionner('rb', {
  Math: mots('sqrt sin cos tan log exp PI E hypot cbrt'), File: mots('read write exist? open join basename dirname extname delete readlines'),
  Time: mots('now at mktime parse'), Dir: mots('glob pwd entries mkdir exist?'), Array: mots('new'), Hash: mots('new'),
  Integer: mots('sqrt'), Kernel: mots('puts print p gets require sleep rand format sprintf'), JSON: mots('parse generate pretty_generate'),
});
fusionner('lua', {
  io: mots('open read write lines close stdout stderr stdin'), os: mots('time date clock getenv exit remove rename execute tmpname'),
  coroutine: mots('create resume yield status wrap isyieldable running'),
});
fusionner('kt', {
  String: mots('format valueOf'), Math: mots('abs max min pow sqrt floor ceil'), System: mots('currentTimeMillis nanoTime exit getenv'),
  Int: mots('MAX_VALUE MIN_VALUE parseInt'), List: mots('of'), Map: mots('of'),
});
fusionner('swift', {
  String: mots('init count isEmpty uppercased lowercased hasPrefix hasSuffix contains split joined trimmingCharacters replacingOccurrences'),
  Array: mots('init count isEmpty append insert remove removeAll sort sorted map filter reduce first last contains'), Int: mots('max min'), Date: mots('init'),
  DispatchQueue: mots('main global async sync'), JSONDecoder: mots('init decode'), URLSession: mots('shared dataTask data'), FileManager: mots('default fileExists contentsOfDirectory createDirectory'),
});
fusionner('dart', {
  List: mots('filled generate from of unmodifiable'), Map: mots('from of fromIterable'), String: mots('fromCharCode'), Duration: mots('seconds milliseconds minutes hours days'),
  DateTime: mots('now parse utc'), Future: mots('delayed value wait error microtask'), Stream: mots('periodic fromIterable value'), Platform: mots('isAndroid isIOS isWindows isLinux isMacOS environment'),
});
fusionner('java', {
  List: mots('of copyOf'), Map: mots('of entry copyOf'), Arrays: mots('asList sort fill toString copyOf stream equals'), Collections: mots('sort reverse shuffle unmodifiableList emptyList max min'),
  Objects: mots('equals hash requireNonNull isNull toString'), Integer: mots('parseInt valueOf toString MAX_VALUE MIN_VALUE compare'), String: mots('valueOf format join'),
  Files: mots('readAllLines readString write writeString exists lines list'), Paths: mots('get'), LocalDate: mots('now of parse'), Optional: mots('of ofNullable empty'),
});
fusionner('cs', {
  String: mots('Join Format IsNullOrEmpty IsNullOrWhiteSpace Concat Empty'), Math: mots('Abs Max Min Pow Sqrt Floor Ceiling Round PI'), File: mots('ReadAllText WriteAllText Exists Delete ReadAllLines AppendAllText'),
  Path: mots('Combine GetFileName GetExtension GetDirectoryName'), DateTime: mots('Now Today UtcNow Parse'), Convert: mots('ToInt32 ToString ToDouble ToBoolean'),
  Task: mots('Run Delay WhenAll WhenAny FromResult'), Environment: mots('GetEnvironmentVariable NewLine Exit CurrentDirectory'), Guid: mots('NewGuid Parse'),
});
fusionner('php', {
  '*': mots('format modify getMessage getCode getTrace prepare execute fetch fetchAll query bindParam'),
  DateTime: mots('createFromFormat'), PDO: mots('FETCH_ASSOC FETCH_OBJ ATTR_ERRMODE ERRMODE_EXCEPTION'), Carbon: mots('now today parse'),
});

// --- Noms courants supplémentaires et extraits des langages qui en manquaient -------------------------------------
Object.assign(GLOBAUX, {
  cmake: [...GLOBAUX.cmake, ...mots('CMAKE_SOURCE_DIR CMAKE_BINARY_DIR CMAKE_CURRENT_SOURCE_DIR CMAKE_CURRENT_BINARY_DIR CMAKE_BUILD_TYPE CMAKE_CXX_STANDARD CMAKE_CXX_STANDARD_REQUIRED CMAKE_C_STANDARD CMAKE_CXX_FLAGS CMAKE_C_FLAGS CMAKE_INSTALL_PREFIX CMAKE_MODULE_PATH CMAKE_PREFIX_PATH CMAKE_EXPORT_COMPILE_COMMANDS CMAKE_RUNTIME_OUTPUT_DIRECTORY CMAKE_SYSTEM_NAME CMAKE_COMMAND CMAKE_VERSION PROJECT_NAME PROJECT_SOURCE_DIR PROJECT_BINARY_DIR PROJECT_VERSION WIN32 UNIX APPLE MSVC PRIVATE PUBLIC INTERFACE STATIC SHARED REQUIRED COMPONENTS QUIET CONFIG STATUS FATAL_ERROR WARNING SEND_ERROR GLOB GLOB_RECURSE TARGETS DESTINATION RUNTIME LIBRARY ARCHIVE')],
  vim: [...GLOBAUX.vim, ...mots('number relativenumber expandtab tabstop shiftwidth softtabstop smartindent autoindent hlsearch incsearch ignorecase smartcase wrap cursorline laststatus mouse clipboard termguicolors background hidden updatetime scrolloff signcolumn splitright splitbelow undofile has exists expand getline setline line col search substitute split join len map filter add remove printf system input confirm matchstr stridx strpart tolower toupper trim')],
  ps1: [...GLOBAUX.ps1, ...mots('ForEach-Object Where-Object Select-String Measure-Object Group-Object Format-Table Format-List ConvertTo-Json ConvertFrom-Json Invoke-RestMethod Start-Process Stop-Process Start-Sleep Read-Host Get-Date Get-Random Test-Connection Import-Module Export-Csv Import-Csv New-Object Add-Type Set-Variable Get-Command Get-Help Get-Member Out-String Out-Null')],
});

Object.assign(EXTRAITS, {
  swift: [
    { declencheur: 'func', nom: 'func nom(…) { … }', code: 'func $0() {\n\t\n}' },
    { declencheur: 'struct', nom: 'struct Nom { … }', code: 'struct $0 {\n\t\n}' },
    { declencheur: 'class', nom: 'class Nom { … }', code: 'class $0 {\n\tinit() {\n\t\t\n\t}\n}' },
    { declencheur: 'enum', nom: 'enum Nom { … }', code: 'enum $0 {\n\tcase \n}' },
    { declencheur: 'iflet', nom: 'if let … = …', code: 'if let $0 = {\n\t\n}' },
    { declencheur: 'guard', nom: 'guard let … else', code: 'guard let $0 = else {\n\treturn\n}' },
    { declencheur: 'for', nom: 'for … in …', code: 'for $0 in  {\n\t\n}' },
    { declencheur: 'switch', nom: 'switch … { case … }', code: 'switch $0 {\ncase :\n\tbreak\ndefault:\n\tbreak\n}' },
    { declencheur: 'view', nom: 'Vue SwiftUI', code: 'struct $0: View {\n\tvar body: some View {\n\t\tText("")\n\t}\n}' },
  ],
  dart: [
    { declencheur: 'main', nom: 'void main()', code: 'void main() {\n\t$0\n}' },
    { declencheur: 'class', nom: 'class Nom { … }', code: 'class $0 {\n\t\n}' },
    { declencheur: 'stateless', nom: 'StatelessWidget', code: 'class MonWidget extends StatelessWidget {\n\tconst MonWidget({super.key});\n\n\t@override\n\tWidget build(BuildContext context) {\n\t\treturn $0Container();\n\t}\n}' },
    { declencheur: 'stateful', nom: 'StatefulWidget', code: 'class MonWidget extends StatefulWidget {\n\tconst MonWidget({super.key});\n\n\t@override\n\tState<MonWidget> createState() => _MonWidgetState();\n}\n\nclass _MonWidgetState extends State<MonWidget> {\n\t@override\n\tWidget build(BuildContext context) {\n\t\treturn $0Container();\n\t}\n}' },
    { declencheur: 'for', nom: 'for (var i…)', code: 'for (var i = 0; i < $0; i++) {\n\t\n}' },
    { declencheur: 'if', nom: 'if (…) { … }', code: 'if ($0) {\n\t\n}' },
    { declencheur: 'async', nom: 'Future<…> async', code: 'Future<void> $0() async {\n\t\n}' },
    { declencheur: 'try', nom: 'try { … } catch', code: 'try {\n\t$0\n} catch (e) {\n\t\n}' },
  ],
  rb: [
    { declencheur: 'def', nom: 'def nom … end', code: 'def $0\n\t\nend' },
    { declencheur: 'class', nom: 'class Nom … end', code: 'class $0\n\tdef initialize\n\t\t\n\tend\nend' },
    { declencheur: 'module', nom: 'module Nom … end', code: 'module $0\n\t\nend' },
    { declencheur: 'each', nom: '….each do |x|', code: '$0.each do |item|\n\t\nend' },
    { declencheur: 'if', nom: 'if … end', code: 'if $0\n\t\nend' },
    { declencheur: 'case', nom: 'case … when … end', code: 'case $0\nwhen \n\t\nelse\n\t\nend' },
    { declencheur: 'begin', nom: 'begin … rescue … end', code: 'begin\n\t$0\nrescue StandardError => e\n\t\nend' },
    { declencheur: 'attr', nom: 'attr_accessor', code: 'attr_accessor :$0' },
  ],
  lua: [
    { declencheur: 'function', nom: 'function nom() … end', code: 'function $0()\n\t\nend' },
    { declencheur: 'local', nom: 'local function', code: 'local function $0()\n\t\nend' },
    { declencheur: 'for', nom: 'for i = 1, n do', code: 'for i = 1, $0 do\n\t\nend' },
    { declencheur: 'ipairs', nom: 'for … in ipairs(…)', code: 'for i, v in ipairs($0) do\n\t\nend' },
    { declencheur: 'pairs', nom: 'for … in pairs(…)', code: 'for k, v in pairs($0) do\n\t\nend' },
    { declencheur: 'if', nom: 'if … then … end', code: 'if $0 then\n\t\nend' },
    { declencheur: 'while', nom: 'while … do … end', code: 'while $0 do\n\t\nend' },
    { declencheur: 'require', nom: 'local x = require("…")', code: 'local $0 = require("")' },
  ],
  dockerfile: [
    { declencheur: 'node', nom: 'Application Node.js', code: 'FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nEXPOSE 3000\nCMD ["node", "$0"]' },
    { declencheur: 'python', nom: 'Application Python', code: 'FROM python:3.12-slim\nWORKDIR /app\nCOPY requirements.txt .\nRUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\nCMD ["python", "$0"]' },
    { declencheur: 'multistage', nom: 'Build en deux étapes', code: 'FROM golang:1.22 AS build\nWORKDIR /src\nCOPY . .\nRUN go build -o /app $0\n\nFROM gcr.io/distroless/base\nCOPY --from=build /app /app\nENTRYPOINT ["/app"]' },
    { declencheur: 'healthcheck', nom: 'HEALTHCHECK', code: 'HEALTHCHECK --interval=30s --timeout=3s CMD curl -f localhost:$0/ || exit 1' },
  ],
  make: [
    { declencheur: 'phony', nom: 'Cibles all et clean', code: '.PHONY: all clean\n\nall: $0\n\nclean:\n\trm -f ' },
    { declencheur: 'rule', nom: 'Règle de compilation', code: '$0: \n\t$(CC) $(CFLAGS) -o $@ $^' },
    { declencheur: 'pattern', nom: 'Règle générique %.o', code: '%.o: %.c\n\t$(CC) $(CFLAGS) -c $< -o $@' },
    { declencheur: 'var', nom: 'Variables CC et CFLAGS', code: 'CC = gcc\nCFLAGS = -Wall -Wextra -O2\n$0' },
  ],
  yaml: [
    { declencheur: 'compose', nom: 'Service docker-compose', code: 'services:\n\t$0:\n\t\timage: \n\t\tports:\n\t\t\t- "8080:80"' },
    { declencheur: 'workflow', nom: 'Workflow GitHub Actions', code: 'name: $0\non: [push]\njobs:\n\tbuild:\n\t\truns-on: ubuntu-latest\n\t\tsteps:\n\t\t\t- uses: actions/checkout@v4\n\t\t\t- run: echo ok' },
    { declencheur: 'deployment', nom: 'Deployment Kubernetes', code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n\tname: $0\nspec:\n\treplicas: 1\n\tselector:\n\t\tmatchLabels:\n\t\t\tapp: \n\ttemplate:\n\t\tmetadata:\n\t\t\tlabels:\n\t\t\t\tapp: \n\t\tspec:\n\t\t\tcontainers:\n\t\t\t\t- name: \n\t\t\t\t\timage: ' },
    { declencheur: 'literal', nom: 'Texte sur plusieurs lignes (|)', code: '$0: |\n\t' },
  ],
  toml: [
    { declencheur: 'package', nom: 'Section [package] (Cargo)', code: '[package]\nname = "$0"\nversion = "0.1.0"\nedition = "2021"' },
    { declencheur: 'dependencies', nom: 'Section [dependencies]', code: '[dependencies]\n$0 = ""' },
    { declencheur: 'project', nom: 'Section [project] (pyproject)', code: '[project]\nname = "$0"\nversion = "0.1.0"\nrequires-python = ">=3.10"' },
  ],
  ini: [
    { declencheur: 'section', nom: 'Section avec clés', code: '[$0]\nname = \nvalue = ' },
    { declencheur: 'database', nom: 'Section [database]', code: '[database]\nhost = $0\nport = 5432\nuser = \npassword = ' },
  ],
  jsonc: [
    { declencheur: 'objet', nom: '{ "clé": valeur }', code: '{\n\t"$0": \n}' },
    { declencheur: 'tsconfig', nom: 'tsconfig minimal', code: '{\n\t"compilerOptions": {\n\t\t"target": "ES2022",\n\t\t"module": "ESNext",\n\t\t"strict": true\n\t},\n\t"include": ["$0"]\n}' },
    { declencheur: 'commentaire', nom: '// commentaire', code: '// $0' },
  ],
  erl: [
    { declencheur: 'module', nom: '-module(…).', code: '-module($0).\n-export([]).' },
    { declencheur: 'case', nom: 'case … of … end', code: 'case $0 of\n\t_ -> ok\nend' },
    { declencheur: 'receive', nom: 'receive … end', code: 'receive\n\t$0 -> ok\nafter 1000 ->\n\ttimeout\nend' },
    { declencheur: 'genserver', nom: 'Squelette gen_server', code: '-module($0).\n-behaviour(gen_server).\n-export([start_link/0, init/1, handle_call/3, handle_cast/2]).\n\nstart_link() -> gen_server:start_link({local, ?MODULE}, ?MODULE, [], []).\ninit([]) -> {ok, #{}}.\nhandle_call(_Req, _From, State) -> {reply, ok, State}.\nhandle_cast(_Msg, State) -> {noreply, State}.' },
    { declencheur: 'lc', nom: '[X || X <- L]', code: '[X || X <- $0]' },
  ],
  asm: [
    { declencheur: 'start', nom: 'section .text / _start', code: 'section .text\nglobal _start\n\n_start:\n\t$0' },
    { declencheur: 'exit', nom: 'sortie Linux (syscall)', code: 'mov eax, 1\nxor ebx, ebx\nint 0x80' },
    { declencheur: 'hello', nom: 'Hello world (Linux x86)', code: 'section .data\nmsg db "Bonjour", 10\nlen equ $ - msg\n\nsection .text\nglobal _start\n_start:\n\tmov eax, 4\n\tmov ebx, 1\n\tmov ecx, msg\n\tmov edx, len\n\tint 0x80\n\tmov eax, 1\n\txor ebx, ebx\n\tint 0x80' },
    { declencheur: 'prologue', nom: 'Début et fin de fonction', code: '$0:\n\tpush ebp\n\tmov ebp, esp\n\t\n\tpop ebp\n\tret' },
  ],
  nix: [
    { declencheur: 'let', nom: 'let … in …', code: 'let\n\t$0 = ;\nin ' },
    { declencheur: 'shell', nom: 'pkgs.mkShell', code: '{ pkgs ? import <nixpkgs> {} }:\npkgs.mkShell {\n\tbuildInputs = [ $0 ];\n}' },
    { declencheur: 'derivation', nom: 'stdenv.mkDerivation', code: 'stdenv.mkDerivation {\n\tname = "$0";\n\tsrc = ./.;\n\tbuildInputs = [ ];\n}' },
    { declencheur: 'flake', nom: 'flake.nix minimal', code: '{\n\tdescription = "$0";\n\tinputs.nixpkgs.url = "nixpkgs/nixos-unstable";\n\toutputs = { self, nixpkgs }: {\n\t};\n}' },
  ],
});

/** Les membres qui dépendent du fichier (Terraform : « var. », « local. », « module. », « <type>. » après « resource "type" "nom" »). */
export function membresDynamiques(langue, nom, texte) {
  if (langue !== 'tf') return [];
  const noms = new Set();
  if (nom === 'var') for (const r of texte.matchAll(/^[ \t]*variable[ \t]+"([^"\n]+)"/gm)) noms.add(r[1]);
  else if (nom === 'module') for (const r of texte.matchAll(/^[ \t]*module[ \t]+"([^"\n]+)"/gm)) noms.add(r[1]);
  else if (nom === 'local') {
    for (const r of texte.matchAll(/^[ \t]*locals[ \t]*\{/gm)) {
      let prof = 0; let k = r.index + r[0].length - 1; let ligne = '';
      for (; k < texte.length; k++) {
        const c = texte[k];
        if (c === '{') prof++; else if (c === '}') { prof--; if (prof === 0) break; }
        if (c === '\n') { const m = /^\s*([A-Za-z_][\w-]*)\s*=/.exec(ligne); if (m && prof === 1) noms.add(m[1]); ligne = ''; } else ligne += c;
      }
    }
  } else {
    // « aws_instance. » : les noms des ressources (et sources de données) de ce type écrits dans le fichier
    for (const r of texte.matchAll(/^[ \t]*(?:resource|data)[ \t]+"([^"\n]+)"[ \t]+"([^"\n]+)"/gm)) if (r[1] === nom) noms.add(r[2]);
  }
  return [...noms].map((texte2) => ({ texte: texte2, genre: 'membre' }));
}

/** Les candidats propres à un langage du découpeur générique : mots-clés, constantes, types, noms courants. */
export function candidatsLangage(langue) {
  const def = DEFINITIONS[langue];
  const sortie = [];
  if (def) {
    for (const m of def.motsCles) sortie.push({ texte: def.insensible && !def.minuscules ? m.toUpperCase() : m, genre: 'motcle' });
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
