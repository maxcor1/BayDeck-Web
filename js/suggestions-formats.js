// Suggestions pour les formats qui ne sont pas des langages de programmation : LaTeX, fichiers ignore, YAML, TOML, INI et Markdown.
// Données et fonctions pures, sans IA. Chaque fonction reçoit le texte et la position du curseur et retourne null ou
// { de, a, liste } (comme `proposer` de suggestions.js) : `de` est le début du texte à remplacer.

const mots = (s) => s.split(/\s+/).filter(Boolean);
const MAX = 8;

/** Garde les candidats dont le texte commence par le préfixe (casse ignorée), sans le préfixe lui-même ni les doublons. */
function filtrer(candidats, prefixe) {
  const bas = prefixe.toLowerCase();
  const exact = []; const approx = []; const vus = new Set();
  for (const c of candidats) {
    const cle = `${c.texte}|${c.genre}`;
    if (vus.has(cle) || (c.texte === prefixe && c.genre !== 'extrait')) continue;
    if (c.texte.startsWith(prefixe)) { vus.add(cle); exact.push(c); } else if (c.texte.toLowerCase().startsWith(bas)) { vus.add(cle); approx.push(c); }
  }
  return [...exact, ...approx];
}
const liste = (tableau, genre) => tableau.map((texte) => ({ texte, genre }));
const resultat = (de, a, candidats) => (candidats.length === 0 ? null : { de, a, liste: candidats.slice(0, MAX) });
const dansCommentaire = (jetons, position) => {
  const p = position - 1;
  const j = jetons.find((x) => x.d <= p && p < x.f);
  return j?.t === 'commentaire';
};
/** Le début de la ligne qui contient la position, jusqu'à la position. */
const avantCurseur = (texte, position) => texte.slice(texte.lastIndexOf('\n', position - 1) + 1, position);

// ------------------------------------------------------------------------------------------------ LaTeX
// Un nom suivi de « {} » prend un argument : le curseur se place entre les accolades.
const COMMANDES_TEX = mots(`documentclass{} usepackage{} begin{} end{} section{} subsection{} subsubsection{} chapter{} part{} paragraph{} title{} author{} date{} maketitle
  tableofcontents listoffigures listoftables appendix label{} ref{} eqref{} pageref{} autoref{} cref{} cite{} citep{} citet{} bibliography{} bibliographystyle{} printbibliography
  textbf{} textit{} texttt{} textsc{} textrm{} textsf{} emph{} underline{} footnote{} url{} href{}{} includegraphics{} caption{} centering item newline linebreak pagebreak newpage clearpage
  noindent indent hspace{} vspace{} quad qquad hfill vfill smallskip medskip bigskip hline cline{} multicolumn{}{}{} multirow{}{}{} input{} include{} newcommand{}{} renewcommand{}{}
  newenvironment{}{}{} setlength{}{} setcounter{}{} addtocounter{}{} today LaTeX TeX ldots dots cdots vdots ddots
  frac{}{} sqrt{} sum prod int oint lim limsup liminf sup inf max min log ln exp sin cos tan arcsin arccos arctan sinh cosh tanh det dim ker deg gcd
  infty partial nabla forall exists neg land lor implies iff in notin subset subseteq supset supseteq cup cap setminus emptyset varnothing mathbb{} mathcal{} mathbf{} mathrm{} mathit{} mathsf{} mathtt{} mathfrak{}
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho sigma tau upsilon phi varphi chi psi omega
  Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
  leq geq neq approx equiv sim simeq cong propto ll gg pm mp times div cdot circ star bullet oplus otimes
  rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto to uparrow downarrow
  left right big Big bigg Bigg langle rangle lceil rceil lfloor rfloor overline{} underline{} hat{} bar{} vec{} tilde{} dot{} ddot{} widehat{} widetilde{} overbrace{} underbrace{}
  tableofcontents thanks{} abstract keywords{} fbox{} mbox{} makebox{} parbox{} raisebox{}{} colorbox{}{} textcolor{}{} color{} definecolor{}{}{} node{} draw fill path coordinate foreach
  lstinputlisting{} lstset{} verb`);
const ENVIRONNEMENTS_TEX = mots(`document itemize enumerate description equation equation* align align* gather gather* multline split cases matrix pmatrix bmatrix vmatrix figure table tabular tabular* center flushleft flushright
  verbatim abstract quote quotation verse theorem lemma proof definition corollary proposition remark example lstlisting minipage tikzpicture frame block columns column array thebibliography appendix titlepage wrapfigure`);
const PAQUETS_TEX = mots(`amsmath amssymb amsthm mathtools graphicx hyperref geometry babel inputenc fontenc xcolor listings tikz pgfplots booktabs fancyhdr setspace natbib biblatex cleveref siunitx caption subcaption float enumitem parskip lmodern microtype csquotes multirow array longtable url algorithm algpseudocode algorithmicx todonotes titlesec tocloft appendix minted fontspec polyglossia lipsum standalone`);
const CLASSES_TEX = mots('article report book beamer letter memoir scrartcl scrreprt scrbook standalone amsart IEEEtran');

function propositionsTex(texte, position, jetons) {
  if (dansCommentaire(jetons, position)) return null;
  const ligne = avantCurseur(texte, position);
  const debutLigne = position - ligne.length;
  let m = /\\begin\{([A-Za-z*]*)$/.exec(ligne);
  if (m) {
    const de = position - m[1].length;
    return resultat(de, position, filtrer(ENVIRONNEMENTS_TEX.map((nom) => ({ texte: nom, genre: 'environnement', insertion: `${nom}}\n\t$0\n\\end{${nom}}` })), m[1]));
  }
  m = /\\end\{([A-Za-z*]*)$/.exec(ligne);
  if (m) {
    // L'environnement à fermer : le dernier « \begin » qui n'a pas de « \end ».
    const pile = [];
    for (const r of texte.slice(Math.max(0, position - 200000), debutLigne + m.index).matchAll(/\\(begin|end)\{([A-Za-z*]+)\}/g)) {
      if (r[1] === 'begin') pile.push(r[2]); else { const k = pile.lastIndexOf(r[2]); if (k >= 0) pile.length = k; }
    }
    const de = position - m[1].length;
    return pile.length === 0 ? null : resultat(de, position, filtrer([{ texte: pile.at(-1), genre: 'environnement', insertion: `${pile.at(-1)}}` }], m[1]));
  }
  m = /\\usepackage(?:\[[^\]]*\])?\{([A-Za-z0-9,\- ]*)$/.exec(ligne);
  if (m) {
    const dernier = m[1].slice(m[1].lastIndexOf(',') + 1).trimStart();
    return resultat(position - dernier.length, position, filtrer(liste(PAQUETS_TEX, 'paquet'), dernier));
  }
  m = /\\documentclass(?:\[[^\]]*\])?\{([A-Za-z]*)$/.exec(ligne);
  if (m) return resultat(position - m[1].length, position, filtrer(liste(CLASSES_TEX, 'paquet'), m[1]));
  m = /\\(?:ref|eqref|autoref|cref|Cref|pageref|nameref)\{([^}]*)$/.exec(ligne);
  if (m) {
    const dernier = m[1].slice(m[1].lastIndexOf(',') + 1).trimStart();
    const noms = new Set(); for (const r of texte.matchAll(/\\label\{([^{}\n]+)\}/g)) noms.add(r[1]);
    return resultat(position - dernier.length, position, filtrer(liste([...noms], 'mot'), dernier));
  }
  m = /\\cite[tp]?\{([^}]*)$/.exec(ligne);
  if (m) {
    const dernier = m[1].slice(m[1].lastIndexOf(',') + 1).trimStart();
    const noms = new Set(); for (const r of texte.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^{}\n]+)\}/g)) noms.add(r[1]);
    return resultat(position - dernier.length, position, filtrer(liste([...noms], 'mot'), dernier));
  }
  m = /(?<!\\)\\([A-Za-z]*)$/.exec(ligne);
  if (m && m[1].length >= 1) {
    const candidats = COMMANDES_TEX.map((c) => {
      const nom = c.replace(/\{\}/g, '');
      const accolades = (c.match(/\{\}/g) ?? []).length;
      return accolades === 0 ? { texte: nom, genre: 'commande' } : { texte: nom, genre: 'commande', insertion: `${nom}${'{}'.repeat(accolades).replace('{}', '{$0}')}` };
    });
    return resultat(position - m[1].length, position, filtrer(candidats, m[1]));
  }
  return null;
}

// ------------------------------------------------------------------------------------------- Fichier ignore
const MOTIFS_IGNORE = mots(`node_modules/ dist/ build/ out/ target/ bin/ obj/ vendor/ coverage/ .cache/ .next/ .nuxt/ .svelte-kit/ .gradle/ .idea/ .vscode/ .venv/ venv/ __pycache__/ .pytest_cache/ .mypy_cache/ .tox/ .terraform/
  .env .env.local .env.*.local .DS_Store Thumbs.db *.log *.tmp *.temp *.swp *.swo *~ *.bak *.orig *.rej *.pyc *.pyo *.class *.o *.obj *.a *.so *.dll *.exe *.jar *.war *.zip *.tar.gz
  npm-debug.log* yarn-debug.log* yarn-error.log* pnpm-debug.log* .eslintcache *.tsbuildinfo *.min.js *.map package-lock.json yarn.lock Cargo.lock`);

function propositionsIgnore(texte, position, jetons) {
  if (dansCommentaire(jetons, position)) return null;
  const ligne = avantCurseur(texte, position);
  if (/^\s*#/.test(ligne)) return null;
  const m = /^(\s*!?)(\S*)$/.exec(ligne);
  if (!m || m[2].length < 1) return null;
  const dejaLa = new Set(texte.split('\n').map((l) => l.trim()));
  const candidats = MOTIFS_IGNORE.filter((p) => !dejaLa.has(p)).map((p) => ({ texte: p, genre: 'motif' }));
  return resultat(position - m[2].length, position, filtrer(candidats, m[2]));
}

// ----------------------------------------------------------------------------------------------- YAML
const CLES_YAML = mots(`services image build ports volumes environment depends_on command entrypoint restart networks container_name healthcheck working_dir env_file expose
  name on push pull_request workflow_dispatch schedule jobs runs-on steps uses with run env needs if strategy matrix timeout-minutes permissions concurrency branches tags paths
  apiVersion kind metadata spec containers replicas selector labels template namespace data stringData resources limits requests livenessProbe readinessProbe
  version description author license dependencies scripts include exclude default title`);
const VALEURS_YAML = {
  restart: mots('no always on-failure unless-stopped'),
  'runs-on': mots('ubuntu-latest ubuntu-22.04 windows-latest macos-latest'),
  kind: mots('Deployment Service Pod ConfigMap Secret Ingress Namespace StatefulSet DaemonSet Job CronJob PersistentVolumeClaim ServiceAccount'),
  apiVersion: mots('v1 apps/v1 batch/v1 networking.k8s.io/v1 rbac.authorization.k8s.io/v1'),
  uses: mots('actions/checkout@v4 actions/setup-node@v4 actions/setup-python@v5 actions/setup-go@v5 actions/cache@v4 actions/upload-artifact@v4 actions/download-artifact@v4'),
  on: mots('push pull_request workflow_dispatch schedule release'),
  imagePullPolicy: mots('Always IfNotPresent Never'),
  type: mots('ClusterIP NodePort LoadBalancer Opaque'),
};
const VALEURS_YAML_COMMUNES = mots('true false null yes no on off ~');

function propositionsYaml(texte, position, jetons, extraits) {
  if (dansCommentaire(jetons, position)) return null;
  const ligne = avantCurseur(texte, position);
  let m = /^(\s*(?:-\s+)*)([A-Za-z][\w-]*)$/.exec(ligne);
  if (m && m[2].length >= 2) {
    const dejaUtilisees = new Set(); for (const r of texte.matchAll(/^\s*(?:-\s+)*([A-Za-z_][\w-]*):/gm)) dejaUtilisees.add(r[1]);
    const cles = [...new Set([...dejaUtilisees, ...CLES_YAML])].map((k) => ({ texte: k, genre: 'cle', insertion: `${k}: ` }));
    return resultat(position - m[2].length, position, filtrer([...cles, ...extraits], m[2]));
  }
  m = /^\s*(?:-\s+)*([A-Za-z_][\w.-]*):\s+([^\s#]*)$/.exec(ligne);
  if (m) {
    const specifiques = Object.hasOwn(VALEURS_YAML, m[1]) ? VALEURS_YAML[m[1]] : [];
    return resultat(position - m[2].length, position, filtrer(liste([...specifiques, ...VALEURS_YAML_COMMUNES], 'valeur'), m[2]));
  }
  return null;
}

// ----------------------------------------------------------------------------------------------- TOML
const SECTIONS_TOML = mots('package dependencies dev-dependencies build-dependencies features workspace lib bin profile.release profile.dev target tool.poetry tool.ruff tool.black tool.pytest.ini_options project build-system project.optional-dependencies project.scripts');
const CLES_TOML = mots(`name version edition authors description license license-file repository homepage documentation readme keywords categories rust-version publish default-features optional features path git branch tag
  requires-python dependencies optional-dependencies scripts build-backend requires opt-level lto codegen-units debug panic members resolver`);

function propositionsToml(texte, position, jetons, extraits) {
  if (dansCommentaire(jetons, position)) return null;
  const ligne = avantCurseur(texte, position);
  let m = /^\s*\[\[?([A-Za-z0-9_.-]*)$/.exec(ligne);
  if (m) {
    const utilisees = new Set(); for (const r of texte.matchAll(/^\s*\[\[?([^\]\n]+)\]\]?/gm)) utilisees.add(r[1].trim());
    const noms = [...new Set([...utilisees, ...SECTIONS_TOML])];
    return resultat(position - m[1].length, position, filtrer(noms.map((n) => ({ texte: n, genre: 'section', insertion: `${n}]` })), m[1]));
  }
  m = /^(\s*)([A-Za-z][\w-]*)$/.exec(ligne);
  if (m && m[2].length >= 2) {
    const dejaUtilisees = new Set(); for (const r of texte.matchAll(/^\s*([A-Za-z_][\w-]*)\s*=/gm)) dejaUtilisees.add(r[1]);
    const cles = [...new Set([...dejaUtilisees, ...CLES_TOML])].map((k) => ({ texte: k, genre: 'cle', insertion: `${k} = ` }));
    return resultat(position - m[2].length, position, filtrer([...cles, ...extraits], m[2]));
  }
  m = /^\s*[\w.-]+\s*=\s*([A-Za-z]*)$/.exec(ligne);
  if (m && m[1].length >= 1) return resultat(position - m[1].length, position, filtrer(liste(['true', 'false'], 'valeur'), m[1]));
  return null;
}

// ------------------------------------------------------------------------------------------------- INI
const SECTIONS_INI = mots('DEFAULT main general user server client database paths logging options settings core alias branch remote');
const CLES_INI = mots('name path port host user username password debug enabled timeout level file format version mode type url key value default encoding language theme size');

function propositionsIni(texte, position, jetons, extraits) {
  if (dansCommentaire(jetons, position)) return null;
  const ligne = avantCurseur(texte, position);
  let m = /^\s*\[([A-Za-z0-9_.\- "]*)$/.exec(ligne);
  if (m) {
    const utilisees = new Set(); for (const r of texte.matchAll(/^\s*\[([^\]\n]+)\]/gm)) utilisees.add(r[1].trim());
    return resultat(position - m[1].length, position, filtrer([...new Set([...utilisees, ...SECTIONS_INI])].map((n) => ({ texte: n, genre: 'section', insertion: `${n}]` })), m[1]));
  }
  m = /^(\s*)([A-Za-z][\w.-]*)$/.exec(ligne);
  if (m && m[2].length >= 2) {
    const dejaUtilisees = new Set(); for (const r of texte.matchAll(/^\s*([A-Za-z_][\w.-]*)\s*[=:]/gm)) dejaUtilisees.add(r[1]);
    const cles = [...new Set([...dejaUtilisees, ...CLES_INI])].map((k) => ({ texte: k, genre: 'cle', insertion: `${k} = ` }));
    return resultat(position - m[2].length, position, filtrer([...cles, ...extraits], m[2]));
  }
  m = /^\s*[\w.-]+\s*[=:]\s*([A-Za-z]*)$/.exec(ligne);
  if (m && m[1].length >= 1) return resultat(position - m[1].length, position, filtrer(liste(['true', 'false', 'yes', 'no', 'on', 'off'], 'valeur'), m[1]));
  return null;
}

// -------------------------------------------------------------------------------------------- Markdown
const LANGAGES_MD = mots('bash sh shell zsh python js javascript ts typescript jsx tsx json yaml toml html css scss c cpp csharp java kotlin swift go rust ruby php lua sql diff text markdown xml dockerfile makefile powershell r haskell elixir scala dart latex graphql proto mermaid');

function propositionsMd(texte, position) {
  const ligne = avantCurseur(texte, position);
  const m = /^\s*(?:`{3,}|~{3,})([A-Za-z0-9+#-]*)$/.exec(ligne);
  if (!m) return null;
  // Après la fermante d'un bloc déjà ouvert, on ne propose rien : on compte les barrières avant cette ligne.
  const avant = texte.slice(0, position - ligne.length);
  const barrieres = (avant.match(/^\s*(?:`{3,}|~{3,})/gm) ?? []).length;
  if (barrieres % 2 === 1) return null;
  return resultat(position - m[1].length, position, filtrer(liste(LANGAGES_MD, 'valeur'), m[1]));
}

// --------------------------------------------------------------------------------------------------- API
const FORMATS = {
  tex: (t, p, j) => propositionsTex(t, p, j),
  ignore: (t, p, j) => propositionsIgnore(t, p, j),
  yaml: (t, p, j, e) => propositionsYaml(t, p, j, e),
  toml: (t, p, j, e) => propositionsToml(t, p, j, e),
  ini: (t, p, j, e) => propositionsIni(t, p, j, e),
  md: (t, p) => propositionsMd(t, p),
};
/** Les langages traités ici (tous sauf ceux du découpeur générique). */
export const LANGUES_FORMATS = new Set(Object.keys(FORMATS));

/** @param extraits  les extraits de code du langage (candidats « extrait ») */
export function proposerFormat(langue, texte, position, jetons = [], extraits = []) {
  if (!Object.hasOwn(FORMATS, langue) || position < 0 || position > texte.length) return null;
  return FORMATS[langue](texte, position, jetons, extraits);
}
