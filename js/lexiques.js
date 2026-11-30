// Les « lexiques » des langages pris en charge par le découpeur générique (coloration) : commentaires,
// chaînes, mots-clés, types. Servent aussi aux suggestions. Données pures.

const mots = (s) => new Set(s.split(/\s+/).filter(Boolean));

/** Noms affichés des langages (noms propres : identiques en français et en anglais). */
export const NOMS_LANGUES = {
  js: 'JavaScript', jsx: 'JSX', ts: 'TypeScript', tsx: 'TSX', json: 'JSON', css: 'CSS', scss: 'SCSS', less: 'Less',
  html: 'HTML', xml: 'XML', md: 'Markdown', py: 'Python', rs: 'Rust', go: 'Go', c: 'C', cpp: 'C++', cs: 'C#',
  java: 'Java', kt: 'Kotlin', swift: 'Swift', dart: 'Dart', php: 'PHP', rb: 'Ruby', lua: 'Lua', sh: 'Shell',
  sql: 'SQL', yaml: 'YAML', toml: 'TOML', ini: 'INI', dockerfile: 'Dockerfile', make: 'Makefile',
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
};

/** Fichiers reconnus par leur nom entier (sans extension). */
export const NOMS_DE_FICHIERS = {
  dockerfile: 'dockerfile', makefile: 'make', gnumakefile: 'make', '.env': 'ini', '.editorconfig': 'ini', '.gitconfig': 'ini',
  gemfile: 'rb', rakefile: 'rb', '.bashrc': 'sh', '.zshrc': 'sh', '.profile': 'sh',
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
};

/** Les mots-clés TypeScript en plus de ceux de JavaScript. */
export const MOTS_CLES_TS = mots('abstract as asserts declare enum implements infer interface is keyof module namespace override private protected public readonly satisfies type unique');
export const TYPES_TS = mots('any unknown never string number boolean object symbol bigint void');

/** Langages dont la coloration passe par le découpeur générique ou un découpeur dédié (tous sauf texte brut). */
export const LANGUES_COLOREES = new Set(Object.keys(NOMS_LANGUES));
