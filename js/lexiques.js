// Les « lexiques » des langages pris en charge par le découpeur générique (coloration) : commentaires,
// chaînes, mots-clés, types. Servent aussi aux suggestions. Données pures.

const mots = (s) => new Set(s.split(/\s+/).filter(Boolean));

/** Noms affichés des langages (noms propres : identiques en français et en anglais). */
export const NOMS_LANGUES = {
  js: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', tsx: 'TSX', json: 'JSON', css: 'CSS', scss: 'SCSS', less: 'Less',
  html: 'HTML', xml: 'XML', md: 'Markdown', py: 'Python', rs: 'Rust', go: 'Go', c: 'C', cpp: 'C++', cs: 'C#',
  java: 'Java', kt: 'Kotlin', swift: 'Swift', dart: 'Dart', php: 'PHP', rb: 'Ruby', lua: 'Lua', sh: 'Shell',
  sql: 'SQL', yaml: 'YAML', toml: 'TOML', ini: 'INI', dockerfile: 'Dockerfile', make: 'Makefile',
  jsonc: 'JSONC', tex: 'LaTeX', objc: 'Objective-C', scala: 'Scala', groovy: 'Groovy', zig: 'Zig', nim: 'Nim', hs: 'Haskell',
  ml: 'OCaml', fs: 'F#', ex: 'Elixir', erl: 'Erlang', clj: 'Clojure', jl: 'Julia', r: 'R', pl: 'Perl', sol: 'Solidity',
  ps1: 'PowerShell', bat: 'Batch', asm: 'Assembly', graphql: 'GraphQL', proto: 'Protobuf', tf: 'HCL (Terraform)', nix: 'Nix',
  cmake: 'CMake', vim: 'Vim script', diff: 'Diff', ignore: 'Ignore (.gitignore…)',
};

/** Extensions de fichier → langage. */
export const EXTENSIONS = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx',
  json: 'json', webmanifest: 'json', css: 'css', scss: 'scss', less: 'less', html: 'html', htm: 'html',
  xml: 'xml', svg: 'xml', xsl: 'xml', xsd: 'xml', rss: 'xml', atom: 'xml', plist: 'xml', md: 'md', markdown: 'md',
  py: 'py', pyw: 'py', rs: 'rs', go: 'go', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp',
  cs: 'cs', java: 'java', kt: 'kt', kts: 'kt', swift: 'swift', dart: 'dart', php: 'php', rb: 'rb', rake: 'rb', gemspec: 'rb',
  lua: 'lua', sh: 'sh', bash: 'sh', zsh: 'sh', sql: 'sql', yaml: 'yaml', yml: 'yaml', toml: 'toml',
  ini: 'ini', cfg: 'ini', conf: 'ini', dockerfile: 'dockerfile', mk: 'make',
  vue: 'html', svelte: 'html', mdx: 'md', xslt: 'xml', csproj: 'xml', phtml: 'php', properties: 'ini', env: 'ini',
  jsonc: 'jsonc', tex: 'tex', sty: 'tex', cls: 'tex', m: 'objc', mm: 'objc', mh: 'objc',
  scala: 'scala', sc: 'scala', sbt: 'scala', groovy: 'groovy', gradle: 'groovy', gvy: 'groovy', zig: 'zig', nim: 'nim', nims: 'nim',
  hs: 'hs', lhs: 'hs', ml: 'ml', mli: 'ml', fs: 'fs', fsx: 'fs', fsi: 'fs', ex: 'ex', exs: 'ex', heex: 'ex', erl: 'erl', hrl: 'erl',
  clj: 'clj', cljs: 'clj', cljc: 'clj', edn: 'clj', jl: 'jl', r: 'r', pl: 'pl', pm: 'pl', sol: 'sol',
  ps1: 'ps1', psm1: 'ps1', psd1: 'ps1', bat: 'bat', cmd: 'bat', asm: 'asm', s: 'asm', nasm: 'asm',
  graphql: 'graphql', gql: 'graphql', proto: 'proto', tf: 'tf', tfvars: 'tf', hcl: 'tf', nix: 'nix', cmake: 'cmake', vim: 'vim',
  diff: 'diff', patch: 'diff', ignore: 'ignore',
};

/** Fichiers reconnus par leur nom entier (sans extension). */
export const NOMS_DE_FICHIERS = {
  dockerfile: 'dockerfile', makefile: 'make', gnumakefile: 'make', '.env': 'ini', '.editorconfig': 'ini', '.gitconfig': 'ini',
  gemfile: 'rb', rakefile: 'rb', '.bashrc': 'sh', '.zshrc': 'sh', '.profile': 'sh',
  '.npmrc': 'ini', '.gitattributes': 'ini', '.bash_profile': 'sh', '.bash_aliases': 'sh', guardfile: 'rb', podfile: 'rb',
  jenkinsfile: 'groovy', 'cmakelists.txt': 'cmake', '.vimrc': 'vim', vimrc: 'vim', pipfile: 'toml', 'cargo.lock': 'toml',
  'poetry.lock': 'toml', justfile: 'make',
  'tsconfig.json': 'jsonc', 'jsconfig.json': 'jsonc', '.eslintrc': 'jsonc', '.eslintrc.json': 'jsonc', 'devcontainer.json': 'jsonc', '.devcontainer.json': 'jsonc',
  '.gitignore': 'ignore', '.dockerignore': 'ignore', '.npmignore': 'ignore', '.prettierignore': 'ignore', '.eslintignore': 'ignore', '.ignore': 'ignore',
};

const C_MOTS = 'if else for while do switch case default break continue return goto sizeof typedef struct union enum static extern const volatile register inline auto';
const C_TYPES = 'int char short long float double void signed unsigned size_t bool FILE uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t';

/**
 * Chaque définition : lignes (commentaires de ligne), blocs ([ouvre, ferme, imbriqué?]), chaines ({ q, multi?, esc?, dbl? }),
 * triples (chaînes sur plusieurs lignes), motsCles, constantes, types, majusculeType, decorateur, directive, variables,
 * insensible (mots-clés sans tenir compte de la casse), signes (vérifier parenthèses, crochets, accolades).
 */
export const DEFINITIONS = {
  py: {
    lignes: ['#'], triples: ['"""', "'''"], chaines: [{ q: '"' }, { q: "'" }], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'),
    constantes: mots('True False None self cls __name__ __main__'),
    types: mots('int str float bool list dict set tuple bytes object type complex frozenset bytearray range'),
  },
  rs: {
    lignes: ['//'], blocs: [['/*', '*/', true]], chaines: [{ q: '"', multi: true }], signes: true, majusculeType: true, rust: true,
    motsCles: mots('as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return static struct super trait type unsafe use where while'),
    constantes: mots('true false self Self None Some Ok Err'),
    types: mots('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box Rc Arc'),
  },
  go: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }, { q: '`', multi: true, esc: false }], signes: true,
    motsCles: mots('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'),
    constantes: mots('true false nil iota'),
    types: mots('int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64 complex64 complex128 string bool byte rune error any'),
  },
  c: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], directive: '#', signes: true, acces: '->',
    motsCles: mots(C_MOTS), constantes: mots('NULL true false EOF'), types: mots(C_TYPES),
  },
  cpp: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], directive: '#', signes: true, majusculeType: false, acces: '->',
    motsCles: mots(`${C_MOTS} class namespace template typename using new delete this public private protected virtual override final explicit friend operator try catch throw noexcept constexpr nullptr static_cast dynamic_cast reinterpret_cast const_cast mutable decltype concept requires co_await co_return co_yield`),
    constantes: mots('NULL true false nullptr'), types: mots(`${C_TYPES} string vector map set unordered_map wchar_t char8_t char16_t char32_t`),
  },
  cs: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], triples: ['"""'], verbatim: true, directive: '#', signes: true, majusculeType: true,
    motsCles: mots('abstract as async await base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual volatile while var record init get set yield when where'),
    constantes: mots('true false null'), types: mots('int uint long ulong short ushort byte sbyte float double decimal char bool string object void dynamic'),
  },
  java: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], triples: ['"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try var volatile while record sealed permits yield'),
    constantes: mots('true false null'), types: mots('int long short byte float double char boolean void String Object Integer Long Double Boolean List Map Set'),
  },
  kt: {
    lignes: ['//'], blocs: [['/*', '*/', true]], chaines: [{ q: '"' }, { q: "'" }], triples: ['"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('as break class continue do else for fun if in interface is object package return super this throw try typealias typeof val var when while by catch constructor delegate dynamic field file finally get import init param property receiver set setparam value where abstract actual annotation companion const crossinline data enum expect external final infix inline inner internal lateinit noinline open operator out override private protected public reified sealed suspend tailrec vararg'),
    constantes: mots('true false null'), types: mots('Int Long Short Byte Float Double Char Boolean String Unit Any Nothing List Map Set Array'),
  },
  swift: {
    lignes: ['//'], blocs: [['/*', '*/', true]], chaines: [{ q: '"' }], triples: ['"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private precedencegroup protocol public rethrows static struct subscript typealias var break case catch continue default defer do else fallthrough for guard if in repeat return throw switch where while Any as await catch is nil rethrows super self throws try async actor some'),
    constantes: mots('true false nil self Self'), types: mots('Int Int8 Int16 Int32 Int64 UInt Float Double Bool String Character Array Dictionary Set Optional Void'),
  },
  dart: {
    lignes: ['//'], blocs: [['/*', '*/', true]], chaines: [{ q: '"' }, { q: "'" }], triples: ['"""', "'''"], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory final finally for Function get hide if implements import in interface is late library mixin new on operator part required rethrow return set show static super switch sync this throw try typedef var void while with yield'),
    constantes: mots('true false null this super'), types: mots('int double num bool String List Map Set Future Stream dynamic Object void Iterable'),
  },
  php: {
    lignes: ['//', '#'], blocs: [['/*', '*/']], chaines: [{ q: '"', multi: true }, { q: "'", multi: true }], variables: '$', php: true, acces: '->', signes: true, majusculeType: true, heredoc: true,
    motsCles: mots('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield'),
    constantes: mots('true false null TRUE FALSE NULL __FILE__ __LINE__ __DIR__ __CLASS__ __FUNCTION__ __METHOD__'), types: mots('int float string bool array object iterable mixed void never callable self parent'),
  },
  rb: {
    lignes: ['#'], chaines: [{ q: '"', multi: true }, { q: "'", multi: true }, { q: '`', multi: true }], variables: '$', ruby: true, signes: false, majusculeType: true, echapSuite: false, heredoc: true,
    motsCles: mots('alias and begin BEGIN break case class def defined? do else elsif end END ensure for if in module next not or redo rescue retry return super then undef unless until when while yield require require_relative include extend attr_accessor attr_reader attr_writer private public protected puts print raise lambda proc loop'),
    constantes: mots('true false nil self __FILE__ __LINE__'), types: mots('String Integer Float Array Hash Symbol Object Class Module Proc Range'),
  },
  lua: {
    lignes: ['--'], chaines: [{ q: '"' }, { q: "'" }], lua: true, signes: true,
    motsCles: mots('and break do else elseif end for function goto if in local not or repeat return then until while'),
    constantes: mots('true false nil self _G _VERSION'), types: mots('string number boolean table thread userdata'),
  },
  sh: {
    lignes: ['#'], chaines: [{ q: '"', multi: true }, { q: "'", esc: false, multi: true }, { q: '`', multi: true }], variables: '$', shell: true, signes: false, echapSuite: true, heredoc: true,
    motsCles: mots('if then else elif fi for while until do done case esac in function select time return exit break continue local export readonly declare unset source alias eval exec set shift trap wait cd echo printf read test'),
    constantes: mots('true false'), types: new Set(),
  },
  sql: {
    lignes: ['--'], blocs: [['/*', '*/']], chaines: [{ q: "'", dbl: true, esc: false }, { q: '"', dbl: true, esc: false, ident: true }, { q: '`', ident: true }], insensible: true, signes: true,
    motsCles: mots('select from where and or not in is null like between exists distinct insert into values update set delete create alter drop table index view database schema primary key foreign references unique default check constraint join inner left right full outer cross on group by having order asc desc limit offset union all intersect except as case when then else end begin commit rollback transaction grant revoke with recursive over partition returning truncate if cascade add column rename to using natural explain analyze'),
    constantes: mots('true false null'), types: mots('int integer bigint smallint tinyint serial varchar char text boolean bool date time timestamp datetime decimal numeric float double real blob json uuid'),
  },
  dockerfile: {
    lignes: ['#'], chaines: [{ q: '"' }, { q: "'", esc: false }], variables: '$', insensible: true, signes: false,
    motsCles: mots('from run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell as'),
    constantes: new Set(), types: new Set(),
  },
  make: {
    lignes: ['#'], chaines: [{ q: '"' }, { q: "'", esc: false }], variables: '$', signes: false,
    motsCles: mots('ifeq ifneq ifdef ifndef else endif include sinclude define endef export unexport override vpath .PHONY .DEFAULT .SUFFIXES .PRECIOUS'),
    constantes: new Set(), types: new Set(),
  },
  // --- Langages ajoutés pour être au niveau de la version native -----------------------------------------------
  // `tolerant` : le langage a des guillemets ou des signes ambigus (apostrophes, here-docs…) : un texte « non terminé » n'est pas signalé.
  // `minuscules` : les mots-clés sont proposés en minuscules même si la casse est indifférente.
  jsonc: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }], signes: true,
    motsCles: new Set(), constantes: mots('true false null'), types: new Set(),
  },
  objc: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], directive: '#', decorateur: '@', signes: true, majusculeType: true, acces: '->',
    motsCles: mots(`${C_MOTS} in out inout bycopy byref oneway nonatomic atomic strong weak assign copy retain readonly readwrite nullable nonnull instancetype class`),
    constantes: mots('YES NO nil Nil NULL self super true false'),
    types: mots(`${C_TYPES} id BOOL SEL IMP NSString NSArray NSDictionary NSNumber NSObject NSInteger NSUInteger CGFloat`),
  },
  scala: {
    lignes: ['//'], blocs: [['/*', '*/', true]], chaines: [{ q: '"' }], triples: ['"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('abstract case catch class def do else enum export extends final finally for forSome given if implicit import lazy match new object override package private protected return sealed super this throw trait try type val var while with yield then using opaque inline transparent open'),
    constantes: mots('true false null this super'),
    types: mots('Int Long Short Byte Float Double Char Boolean String Unit Any AnyRef AnyVal Nothing Null Option Some None List Map Set Seq Vector Array Either'),
  },
  groovy: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], triples: ["'''", '"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('abstract as assert boolean break byte case catch char class const continue def default do double else enum extends final finally float for goto if implements import in instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws trait transient try void volatile while'),
    constantes: mots('true false null this super'),
    types: mots('String List Map Set Object Integer Long Double Boolean BigDecimal Closure Date'),
  },
  zig: {
    lignes: ['//'], chaines: [{ q: '"' }, { q: "'" }], decorateur: '@', signes: true,
    motsCles: mots('addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while'),
    constantes: mots('true false null undefined'),
    types: mots('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f16 f32 f64 f128 bool void type anyerror noreturn comptime_int comptime_float c_int c_uint c_long c_char'),
  },
  nim: {
    lignes: ['#'], blocs: [['#[', ']#', true]], chaines: [{ q: '"' }, { q: "'" }], triples: ['"""'], signes: true, majusculeType: true, tolerant: true, // 10'i32 : l'apostrophe d'un suffixe numérique
    motsCles: mots('addr and as asm bind block break case cast concept const continue converter defer discard distinct div do elif else end enum except export finally for from func if import in include interface is isnot iterator let macro method mixin mod nil not notin object of or out proc ptr raise ref return shl shr static template try tuple type using var when while xor yield'),
    constantes: mots('true false nil'),
    types: mots('int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float float32 float64 bool char string seq array set openArray cstring auto void any'),
  },
  hs: {
    lignes: ['--'], blocs: [['{-', '-}', true]], chaines: [{ q: '"' }], signes: true, majusculeType: true,
    motsCles: mots('case class data default deriving do else foreign if import in infix infixl infixr instance let module newtype of then type where forall qualified as hiding'),
    constantes: mots('True False Nothing Left Right LT EQ GT'),
    types: mots('Int Integer Float Double Bool Char String Maybe Either IO Ordering Word Rational'),
  },
  ml: {
    blocs: [['(*', '*)', true]], chaines: [{ q: '"' }], signes: true, majusculeType: true,
    motsCles: mots('and as assert asr begin class constraint do done downto else end exception external for fun function functor if in include inherit initializer land lazy let lor lsl lsr lxor match method mod module mutable new nonrec object of open or private rec sig struct then to try type val virtual when while with'),
    constantes: mots('true false'),
    types: mots('int float bool char string unit list array option ref exn bytes int32 int64 nativeint'),
  },
  fs: {
    lignes: ['//'], blocs: [['(*', '*)', true]], chaines: [{ q: '"' }], triples: ['"""'], signes: true, majusculeType: true,
    motsCles: mots('abstract and as assert base begin class default delegate do done downcast downto elif else end exception extern finally fixed for fun function global if in inherit inline interface internal lazy let match member module mutable namespace new not of open or override private public rec return sig static struct then to try type upcast use val void when while with yield'),
    constantes: mots('true false null'),
    types: mots('int float double bool char string unit list array option byte sbyte int16 int64 uint32 uint64 decimal obj'),
  },
  ex: {
    lignes: ['#'], chaines: [{ q: '"', multi: true }, { q: "'", multi: true }], triples: ['"""', "'''"], signes: true, majusculeType: true,
    motsCles: mots('after alias and case catch cond def defdelegate defexception defguard defimpl defmacro defmacrop defmodule defoverridable defp defprotocol defstruct do else end fn for if import in not or quote raise receive require rescue try unless unquote use when with'),
    constantes: mots('true false nil'), types: new Set(),
  },
  erl: {
    lignes: ['%'], chaines: [{ q: '"', multi: true }, { q: "'" }], directive: '-', signes: true, tolerant: true, // « $" » (un caractère) ressemble à un début de chaîne
    motsCles: mots('after and andalso band begin bnot bor bsl bsr bxor case catch cond div end fun if let not of or orelse receive rem try when xor'),
    constantes: mots('true false ok error undefined'), types: new Set(),
  },
  clj: {
    lignes: [';'], chaines: [{ q: '"', multi: true }], signes: true,
    motsCles: mots('def defn defmacro defmulti defmethod defprotocol defrecord deftype defonce ns let letfn fn if when cond condp case do loop recur for doseq dotimes while try catch finally throw quote var require import use refer binding and or not comment declare'),
    constantes: mots('true false nil'), types: new Set(),
  },
  jl: {
    lignes: ['#'], blocs: [['#=', '=#', true]], chaines: [{ q: '"', multi: true }], triples: ['"""'], decorateur: '@', signes: true, majusculeType: true,
    motsCles: mots('abstract baremodule begin break catch const continue do else elseif end export finally for function global if import in isa let local macro module mutable primitive quote return struct try using where while'),
    constantes: mots('true false nothing missing Inf NaN pi'),
    types: mots('Int Int8 Int16 Int32 Int64 Int128 UInt UInt8 UInt16 UInt32 UInt64 Float16 Float32 Float64 Bool Char String Symbol Any Nothing Number Real Complex Rational Array Vector Matrix Dict Set Tuple Function Type'),
  },
  r: {
    lignes: ['#'], chaines: [{ q: '"', multi: true }, { q: "'", multi: true }, { q: '`', multi: true, ident: true }], signes: true,
    motsCles: mots('if else repeat while function for next break in return switch library require source'),
    constantes: mots('TRUE FALSE NULL NA Inf NaN NA_integer_ NA_real_ NA_character_'),
    types: mots('numeric character logical integer double complex list vector matrix factor'),
  },
  pl: {
    lignes: ['#'], blocsDebut: [['=pod', '=cut'], ['=head1', '=cut'], ['=head2', '=cut'], ['=begin', '=cut'], ['=over', '=cut'], ['=item', '=cut']],
    chaines: [{ q: '"', multi: true }, { q: "'", multi: true }, { q: '`', multi: true }], variables: '$', heredoc: true, signes: false, tolerant: true, // m/…/, s/…/…/, y/…/…/ : trop ambigus pour être sûrs
    motsCles: mots('if elsif else unless while until for foreach do last next redo return sub my our local use no package require BEGIN END and or not xor eq ne lt gt le ge cmp x print printf say die warn defined undef exists delete scalar ref bless wantarray eval goto'),
    constantes: mots('__FILE__ __LINE__ __PACKAGE__ __DATA__ __END__ STDIN STDOUT STDERR'), types: new Set(),
  },
  sol: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], signes: true, majusculeType: true,
    motsCles: mots('abstract anonymous as assembly break calldata catch constant constructor continue contract delete do else emit enum error event external fallback for function if immutable import indexed interface internal is library mapping memory modifier new override payable pragma private public pure receive return returns revert require assert storage struct super this throw try type unchecked using view virtual while'),
    constantes: mots('true false'),
    types: mots('address bool string bytes byte int uint int8 uint8 int16 uint16 int32 uint32 int64 uint64 int128 uint128 int256 uint256 bytes1 bytes4 bytes8 bytes16 bytes32 fixed ufixed wei gwei ether'),
  },
  ps1: {
    lignes: ['#'], blocs: [['<#', '#>']], chaines: [{ q: '"', esc: false, multi: true }, { q: "'", esc: false, dbl: true, multi: true }], variables: '$', insensible: true, minuscules: true, signes: true,
    motsCles: mots('begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using var while workflow'),
    constantes: new Set(), types: mots('string int long double bool array hashtable object datetime switch char byte decimal xml'),
  },
  bat: {
    lignes: ['::'], lignesDebut: ['rem', '@rem'], chaines: [{ q: '"', esc: false }], insensible: true, minuscules: true, signes: false, tolerant: true,
    motsCles: mots('if else not exist defined errorlevel goto call for in do set setlocal endlocal enabledelayedexpansion echo off on pause exit start title cd dir copy move del type cls shift equ neq lss leq gtr geq'),
    constantes: mots('nul'), types: new Set(),
  },
  asm: {
    lignes: [';', '//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], insensible: true, minuscules: true, signes: false, tolerant: true,
    motsCles: mots('mov push pop add sub mul imul div idiv inc dec and or xor not neg shl shr sar sal rol ror cmp test jmp je jne jz jnz jg jge jl jle ja jae jb jbe call ret lea nop int syscall cmovz loop rep movsb movsw stosb leave enter xchg cdq cqo hlt section global extern db dw dd dq resb resw resd resq equ times'),
    constantes: mots('eax ebx ecx edx esi edi ebp esp rax rbx rcx rdx rsi rdi rbp rsp r8 r9 r10 r11 r12 r13 r14 r15 ax bx cx dx al bl cl dl ah bh ch dh'),
    types: mots('byte word dword qword ptr'),
  },
  graphql: {
    lignes: ['#'], chaines: [{ q: '"' }], triples: ['"""'], variables: '$', decorateur: '@', signes: true,
    motsCles: mots('query mutation subscription fragment on type interface union enum input scalar schema extend directive implements repeatable'),
    constantes: mots('true false null'), types: mots('Int Float String Boolean ID'),
  },
  proto: {
    lignes: ['//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }, { q: "'" }], signes: true, majusculeType: true,
    motsCles: mots('syntax package import option message enum service rpc returns stream extend extensions reserved oneof map repeated optional required default to max public weak'),
    constantes: mots('true false'),
    types: mots('double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool string bytes'),
  },
  tf: {
    lignes: ['#', '//'], blocs: [['/*', '*/']], chaines: [{ q: '"' }], heredoc: true, signes: true,
    motsCles: mots('resource data variable output locals module provider terraform for in if else dynamic content provisioner connection lifecycle moved import check'),
    constantes: mots('true false null'), types: mots('string number bool list map set object tuple any'),
  },
  nix: {
    lignes: ['#'], blocs: [['/*', '*/']], chaines: [{ q: '"', multi: true }], triples: ["''"], signes: true,
    motsCles: mots('let in if then else with assert inherit rec import or'),
    constantes: mots('true false null builtins'), types: new Set(),
  },
  cmake: {
    lignes: ['#'], blocs: [['#[[', ']]']], chaines: [{ q: '"', multi: true }], variables: '$', insensible: true, minuscules: true, signes: true,
    motsCles: mots('if elseif else endif foreach endforeach while endwhile function endfunction macro endmacro return break continue set unset option include project add_executable add_library target_link_libraries find_package message cmake_minimum_required add_subdirectory install target_include_directories add_definitions configure_file file string list math'),
    constantes: mots('ON OFF TRUE FALSE NOTFOUND AND OR NOT STREQUAL MATCHES EXISTS DEFINED'), types: new Set(),
  },
  vim: {
    lignesDebut: ['"'], chaines: [{ q: "'", esc: false, dbl: true }, { q: '"' }], signes: false, tolerant: true, // un commentaire en fin de ligne commence aussi par « " »
    motsCles: mots('let if else elseif endif for endfor in while endwhile function endfunction return call echo echom execute set setlocal syntax autocmd augroup nnoremap inoremap vnoremap nmap imap map noremap command highlight source finish break continue try catch finally endtry unlet normal silent'),
    constantes: mots('v:true v:false v:null'), types: new Set(),
  },
};

/** Les mots-clés TypeScript en plus de ceux de JavaScript. */
export const MOTS_CLES_TS = mots('abstract as asserts declare enum implements infer interface is keyof module namespace override private protected public readonly satisfies type unique');
export const TYPES_TS = mots('any unknown never string number boolean object symbol bigint void');

/** Langages dont la coloration passe par le découpeur générique ou un découpeur dédié (tous sauf texte brut). */
export const LANGUES_COLOREES = new Set(Object.keys(NOMS_LANGUES));
