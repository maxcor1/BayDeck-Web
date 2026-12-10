// Analyses propres à chaque langage (au-delà des règles par motif de diag-regles.js) : indentation de Python,
// blocs de Ruby / Lua / Shell, YAML, TOML, INI, XML, Dockerfile, Makefile, SQL, CSS, HTML, Markdown, Go.
// Fonctions pures, testées avec `node --test`. Elles travaillent sur le texte masqué (sans commentaires ni
// contenu des chaînes) et retournent leurs problèmes dans `problemes`.

import { creer, lignes, chaqueCorrespondance, LIGNE_MAX } from './diag-base.js';

const E = 'erreur';
const A = 'avertissement';

// ------------------------------------------------------------------------------------------- Python
const OUVREURS_PY = /^(if|elif|else|for|while|try|except|finally|with|def|class|async\s+def|async\s+for|async\s+with)\b/;

/** Découpe un texte masqué en lignes logiques (parenthèses et antislash de fin de ligne regroupent plusieurs lignes). */
function lignesLogiques(m) {
  const sortie = [];
  let courante = null;
  let prof = 0;
  for (const l of lignes(m)) {
    if (courante === null) courante = { d: l.d, texte: '', premiere: l.texte, fin: l.d + l.texte.length };
    courante.texte += (courante.texte === '' ? '' : ' ') + l.texte;
    courante.fin = l.d + l.texte.length;
    for (const x of l.texte) { if ('([{'.includes(x)) prof++; else if (')]}'.includes(x)) prof = Math.max(0, prof - 1); }
    const continue_ = prof > 0 || l.texte.trimEnd().endsWith('\\');
    if (!continue_) { sortie.push(courante); courante = null; prof = 0; }
  }
  if (courante) sortie.push(courante);
  return sortie;
}

/** Largeur d'une indentation (une tabulation = jusqu'au prochain multiple de 8, comme Python). */
function largeur(s) {
  let w = 0;
  for (const c of s) w = c === '\t' ? w + 8 - (w % 8) : w + 1;
  return w;
}

export function analyserPython(t, m, problemes) {
  const logiques = lignesLogiques(m);
  const pile = [{ w: 0, type: 'module' }];
  let precedente = null; // dernière ligne logique non vide : { texte, w, ouvreur }
  let decorateurStatique = false;
  for (const l of logiques) {
    const texte = l.texte;
    if (texte.trim() === '') continue;
    const lead = /^[ \t]*/.exec(l.premiere)[0];
    const w = largeur(lead);
    const debutCode = l.d + lead.length;
    if (lead.includes(' ') && lead.includes('\t')) problemes.push(creer('py-indentation-melangee', E, l.d, debutCode));
    const corps = texte.trim();
    const sansComm = corps.replace(/\s+$/, '');
    // Indentation
    if (precedente?.ouvreur && w <= precedente.w) {
      problemes.push(creer('py-indentation-manquante', E, debutCode, debutCode + Math.max(1, corps.split(/\s/)[0].length)));
    } else if (w > pile.at(-1).w) {
      if (!precedente?.ouvreur) problemes.push(creer('py-indentation-inattendue', E, l.d, Math.max(debutCode, l.d + 1)));
      pile.push({ w, type: precedente?.type ?? 'autre' });
    } else if (w < pile.at(-1).w) {
      while (pile.length > 1 && pile.at(-1).w > w) pile.pop();
      if (pile.at(-1).w !== w) { problemes.push(creer('py-indentation-incoherente', E, l.d, Math.max(debutCode, l.d + 1))); pile.push({ w, type: 'autre' }); }
    }
    // Ligne qui ouvre un bloc : se termine par « : »
    let ouvreur = false;
    let type = 'autre';
    const mot = OUVREURS_PY.exec(corps) ?? (/^(match|case)\s+[^=\s][^=]*:\s*$/.test(corps) || /^(match|case)\s+[^=\s].*\bif\b.*:\s*$/.test(corps) ? [corps] : null);
    if (mot) {
      ouvreur = true;
      type = /^(async\s+)?def\b/.test(corps) ? 'def' : /^class\b/.test(corps) ? 'class' : 'autre';
      // Un « : » au niveau 0 de parenthèses ?
      let prof = 0; let deuxPoints = -1;
      for (let i = 0; i < corps.length; i++) {
        const x = corps[i];
        if ('([{'.includes(x)) prof++; else if (')]}'.includes(x)) prof--;
        else if (x === ':' && prof === 0 && corps[i + 1] !== '=') { deuxPoints = i; break; }
      }
      if (deuxPoints < 0) {
        const fin = l.fin;
        problemes.push(creer('py-deux-points-manquants', E, Math.max(l.d, fin - 1), Math.max(fin, l.d + 1)));
        ouvreur = false;
      } else if (deuxPoints < sansComm.length - 1 && corps.slice(deuxPoints + 1).trim() !== '') ouvreur = false; // « if x: return » sur une ligne
      // Affectation à la place d'une comparaison (if / elif / while)
      if (/^(if|elif|while)\b/.test(corps)) {
        let p = 0;
        for (let i = 0; i < (deuxPoints < 0 ? corps.length : deuxPoints); i++) {
          const x = corps[i];
          if ('([{'.includes(x)) p++; else if (')]}'.includes(x)) p--;
          else if (p === 0 && x === '=' && !'=!<>:+-*/%&|^@'.includes(corps[i - 1]) && corps[i + 1] !== '=') {
            const pos = debutCode + i; // approximation : la ligne logique commence à debutCode
            problemes.push(creer('py-affectation-condition', E, pos, pos + 1));
            break;
          }
        }
      }
      // « self » absent d'une méthode
      if (type === 'def' && pile.at(-1).type === 'class' && !decorateurStatique) {
        const p = /^(?:async\s+)?def\s+(\w+)\s*\(\s*([^),=]*)/.exec(corps);
        if (p && !/^(self|cls|mcs|metacls)\b/.test(p[2].replace(/^\*+/, '').trim()) ) {
          const nom = p[1];
          const d = debutCode + corps.indexOf(nom, 3);
          problemes.push(creer('py-self-manquant', A, d, d + nom.length, { nom }));
        }
      }
    }
    // Python 2 : print sans parenthèses
    if (/^print\s+[^\s(=]/.test(corps) && !/^print\s*[=,.)]/.test(corps)) problemes.push(creer('py-print-python2', E, debutCode, debutCode + 5));
    decorateurStatique = /^@(staticmethod|classmethod)\b/.test(corps) || (corps.startsWith('@') && decorateurStatique);
    precedente = { texte, w, ouvreur, type };
  }
  // Imports jamais utilisés
  const importes = [];
  chaqueCorrespondance(/^[ \t]*(?:from\s+([\w.]+)\s+import\s+([^\n(]+)|import\s+([^\n]+))$/gmd, m, (r) => {
    if (r[1] === '__future__') return;
    if (r[2] !== undefined) {
      if (r[2].trim() === '*') return;
      const base = r.indices[2][0];
      let pos = 0;
      for (const morceau of r[2].split(',')) {
        const x = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(morceau);
        if (x) importes.push({ nom: x[2] ?? x[1], d: base + pos + morceau.indexOf(x[1]), long: (x[2] ?? x[1]).length, ligne: r.index });
        pos += morceau.length + 1;
      }
    } else {
      const base = r.indices[3][0];
      let pos = 0;
      for (const morceau of r[3].split(',')) {
        const x = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(morceau);
        if (x) importes.push({ nom: x[2] ?? x[1].split('.')[0], d: base + pos + morceau.indexOf(x[1]), long: x[1].length, ligne: r.index });
        pos += morceau.length + 1;
      }
    }
  });
  for (const imp of importes) {
    // On cherche le nom dans le texte d'origine (f-strings, annotations « "Bar" », commentaires de type) : mieux vaut rater un import
    // inutilisé que signaler à tort un import utilisé.
    const re = new RegExp(`(?<![\\w.])${imp.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'g');
    let n = 0;
    chaqueCorrespondance(re, t, () => { n++; });
    if (n <= 1 && !/__all__/.test(m)) problemes.push(creer('py-import-inutilise', A, imp.d, imp.d + imp.long, { nom: imp.nom }));
  }
}

// -------------------------------------------------------------------------------------------------- Go
const GO_STD_NOMS = (chemin) => chemin.split('/').at(-1);

export function analyserGo(t, m, problemes) {
  if (m.trim() === '') return; // un fichier vide n'est pas signalé
  if (!/^[ \t]*package\s+\w+/m.test(m)) problemes.push(creer('go-package-manquant', E, 0, Math.min(1, t.length || 1)));
  // Imports de la bibliothèque standard jamais utilisés (Go refuse de compiler)
  const imports = [];
  chaqueCorrespondance(/\bimport\s*\(([\s\S]*?)\)/gd, m, (r) => {
    const base = r.indices[1][0];
    const bloc = r[1];
    chaqueCorrespondance(/^[ \t]*(?:([\w.]+)[ \t]+)?"([^"\n]*)"/gmd, bloc, (x) => {
      const chemin = t.slice(base + x.indices[2][0], base + x.indices[2][1]);
      imports.push({ alias: x[1], chemin, d: base + x.indices[2][0] - 1, f: base + x.indices[2][1] + 1 });
    });
  });
  chaqueCorrespondance(/\bimport\s+(?:([\w.]+)\s+)?"([^"\n]*)"/gd, m, (r) => {
    imports.push({ alias: r[1], chemin: t.slice(r.indices[2][0], r.indices[2][1]), d: r.indices[2][0] - 1, f: r.indices[2][1] + 1 });
  });
  for (const imp of imports) {
    if (imp.alias === '_' || imp.alias === '.' || imp.chemin === 'C') continue; // import vide, import de noms, cgo
    const premier = imp.chemin.split('/')[0];
    if (premier.includes('.')) continue; // hors bibliothèque standard : le nom du paquet peut différer du chemin
    const segments = imp.chemin.split('/');
    const nom = imp.alias ?? (/^v\d+$/.test(segments.at(-1)) && segments.length > 1 ? segments.at(-2) : GO_STD_NOMS(imp.chemin)); // « math/rand/v2 » : rand
    const re = new RegExp(`(?<![\\w.])${nom}\\s*\\.`, 'g');
    let n = 0;
    chaqueCorrespondance(re, m, () => { n++; });
    if (n === 0) problemes.push(creer('go-import-inutilise', E, imp.d, imp.f, { chemin: imp.chemin }));
  }
}

// ----------------------------------------------------------------------- blocs fermés par « end », « fi »…
/** Ruby : def / class / module / if / unless / while / until / case / for / begin / do … end. */
export function analyserRuby(m, problemes) {
  const pile = [];
  for (const l of lignes(m)) {
    const texte = l.texte;
    const re = /(?<![\w.:@$])(def|class|module|if|unless|while|until|case|for|begin|do|end)(?![\w?!:])/g;
    const debutLigne = /^\s*/.exec(texte)[0].length;
    const premier = /^\s*(\w+)/.exec(texte)?.[1];
    if (/^\s*def\s+[\w.?!]+\s*(\([^)]*\))?\s*=[^=~>]/.test(texte)) continue; // « def carre(x) = x * x » (Ruby 3) : pas de « end »
    chaqueCorrespondance(re, texte, (r) => {
      const mot = r[1];
      const pos = l.d + r.index;
      if (mot === 'end') {
        if (pile.length === 0) problemes.push(creer('rb-end-en-trop', E, pos, pos + 3));
        else pile.pop();
        return;
      }
      if (mot === 'do') {
        if (['while', 'until', 'for'].includes(premier) && pile.at(-1)?.ligne === l.d) return; // « while x do » : un seul end
        pile.push({ mot, d: pos, ligne: l.d }); return;
      }
      if (['if', 'unless', 'while', 'until'].includes(mot)) {
        // modificateur (« x if y ») : ne ferme pas de bloc ; bloc seulement en début de ligne ou après « = »
        // (on ne regarde que les derniers caractères avant le mot : relire toute la ligne à chaque mot coûtait un temps quadratique sur une longue ligne)
        const finAvant = texte.slice(Math.max(0, r.index - 40), r.index);
        const motEnTete = r.index <= debutLigne + 7 && /^(return|puts|print)$/.test(texte.slice(0, r.index).trim());
        if (!(r.index === debutLigne || /[=(,]$/.test(finAvant.trim()) || motEnTete)) return;
        if (r.index !== debutLigne && !/[=]\s*$/.test(finAvant)) return;
      }
      pile.push({ mot, d: pos, ligne: l.d });
    });
    // « def f; end » ou « def f() = expr » : bloc ouvert et fermé sur la même ligne géré par le compte des « end »
  }
  for (const b of pile) problemes.push(creer('rb-end-manquant', E, b.d, b.d + b.mot.length, { mot: b.mot }));
}

/** Lua : function / if / for / while / do … end ; repeat … until. */
export function analyserLua(m, problemes) {
  const pile = [];
  for (const l of lignes(m)) {
    const texte = l.texte;
    chaqueCorrespondance(/(?<![\w.])(function|if|for|while|do|repeat|end|until|then|elseif)(?!\w)/g, texte, (r) => {
      const mot = r[1];
      const pos = l.d + r.index;
      if (mot === 'function' || mot === 'if' || mot === 'repeat') pile.push({ mot, d: pos, ligne: l.d });
      else if (mot === 'for' || mot === 'while') pile.push({ mot, d: pos, ligne: l.d, enAttenteDo: true });
      else if (mot === 'do') {
        const haut = pile.at(-1);
        if (haut?.enAttenteDo) haut.enAttenteDo = false; // le « do » du for / while
        else pile.push({ mot, d: pos, ligne: l.d });
      } else if (mot === 'end') {
        if (pile.length === 0 || pile.at(-1).mot === 'repeat') problemes.push(creer('lua-end-en-trop', E, pos, pos + 3));
        else pile.pop();
      } else if (mot === 'until') {
        if (pile.at(-1)?.mot === 'repeat') pile.pop(); else problemes.push(creer('lua-end-en-trop', E, pos, pos + 5));
      }
    });
  }
  for (const b of pile) problemes.push(creer('lua-end-manquant', E, b.d, b.d + b.mot.length, { mot: b.mot }));
}

/** Shell : if … fi ; for / while / until … done ; case … esac. */
export function analyserShell(m, problemes) {
  const pile = [];
  const FERME = { fi: 'if', done: 'do', esac: 'case' };
  for (const l of lignes(m)) {
    const texte = l.texte;
    // On ne regarde que les mots en début de commande : début de ligne ou après ; & | ( { then do else
    const re = /(?:^|[;&|({)]|\bthen\b|\bdo\b|\belse\b|\bin\b)\s*(if|fi|for|while|until|select|do|done|case|esac)(?![\w-])/g; // « ) » : début d'une commande après un motif de case
    chaqueCorrespondance(re, texte, (r) => {
      const mot = r[1];
      const pos = l.d + r.index + r[0].lastIndexOf(mot);
      if (mot === 'if' || mot === 'case') pile.push({ mot, d: pos });
      else if (['for', 'while', 'until', 'select'].includes(mot)) pile.push({ mot: 'boucle', nom: mot, d: pos, attendDo: true });
      else if (mot === 'do') { const h = pile.at(-1); if (h?.attendDo) h.attendDo = false; }
      else {
        const attendu = FERME[mot];
        const haut = pile.at(-1);
        const ok = haut && ((attendu === 'if' && haut.mot === 'if') || (attendu === 'case' && haut.mot === 'case') || (attendu === 'do' && haut.mot === 'boucle'));
        if (ok) pile.pop(); else problemes.push(creer('sh-fermeture-inattendue', E, pos, pos + mot.length, { mot }));
      }
    });
  }
  for (const b of pile) {
    const ferme = b.mot === 'if' ? 'fi' : b.mot === 'case' ? 'esac' : 'done';
    problemes.push(creer('sh-bloc-non-ferme', E, b.d, b.d + (b.nom ?? b.mot).length, { mot: b.nom ?? b.mot, ferme }));
  }
}

// ------------------------------------------------------------------------------------------------ SQL
export function analyserSql(m, problemes) {
  let d = 0;
  for (const morceau of m.split(';')) {
    const debut = d + (/^\s*/.exec(morceau)[0].length);
    const texte = morceau.trim();
    d += morceau.length + 1;
    if (/^delete\s+from\b/i.test(texte) && !/\bwhere\b/i.test(texte)) problemes.push(creer('sql-delete-sans-where', A, debut, debut + 6));
    else if (/^update\b/i.test(texte) && !/\bwhere\b/i.test(texte)) problemes.push(creer('sql-update-sans-where', A, debut, debut + 6));
  }
}

// ------------------------------------------------------------------------------------------------ YAML
export function analyserYaml(t, m, problemes) {
  let scopes = [];
  for (const l of lignes(m)) {
    const texte = l.texte;
    if (texte.trim() === '' || texte.length > LIGNE_MAX) continue;
    if (/^(---|\.\.\.)(\s|$)/.test(texte)) { scopes = []; continue; } // un nouveau document : les clés repartent de zéro
    const lead = /^[ \t]*/.exec(texte)[0];
    if (lead.includes('\t')) problemes.push(creer('yaml-tabulation', E, l.d, l.d + lead.length));
    const tiret = /^(\s*(?:-\s+)+)/.exec(texte);
    const apresTirets = tiret ? tiret[1].length : lead.length;
    const cle = /^("[^"\n]*"|'[^'\n]*'|[^\s#'"\-?:,[\]{}&*!|>%@`][^:#]*?|-[^\s:#][^:#]*?)\s*:(?=\s|$)/.exec(texte.slice(apresTirets));
    if (!cle) {
      const mauvais = /^\s*([\w.\-"']+):([^\s/:\\])/.exec(texte);
      if (mauvais && !/^\s*-/.test(texte)) {
        const pos = l.d + texte.indexOf(':', mauvais.index) + 1;
        problemes.push(creer('yaml-espace-apres-deux-points', A, pos - 1, pos + 1));
      }
      continue;
    }
    const col = apresTirets;
    // le nom de la clé est lu dans le texte d'origine (le texte masqué a effacé l'intérieur des clés entre guillemets)
    const nom = t.slice(l.d + col, l.d + col + cle[1].length).replace(/^["']|["']$/g, '');
    while (scopes.length > 0 && scopes.at(-1).col > col) scopes.pop();
    if (tiret) {
      // nouvel élément d'une liste : nouvelle « fiche » de clés
      if (scopes.length > 0 && scopes.at(-1).col === col) scopes.pop();
      scopes.push({ col, cles: new Set() });
    } else if (scopes.length === 0 || scopes.at(-1).col < col) scopes.push({ col, cles: new Set() });
    const s = scopes.at(-1);
    if (s.cles.has(nom)) problemes.push(creer('yaml-cle-en-double', E, l.d + col, l.d + col + cle[1].length, { cle: nom }));
    else s.cles.add(nom);
  }
}

// ------------------------------------------------------------------------------------------------ TOML
export function analyserToml(t, m, problemes) {
  let profondeur = 0;
  let tables = new Set();
  let cles = new Set();
  let table = '';
  for (const l of lignes(m)) {
    const texte = l.texte;
    if (texte.length > LIGNE_MAX) continue;
    if (profondeur > 0) {
      for (const x of texte) { if (x === '[' || x === '{') profondeur++; else if (x === ']' || x === '}') profondeur = Math.max(0, profondeur - 1); }
      continue;
    }
    const sp = /^\s*/.exec(texte)[0].length;
    const corps = texte.slice(sp).replace(/\s+$/, '');
    if (corps === '') continue;
    const d = l.d + sp;
    const entete = /^\[(\[?)\s*([^\]]+?)\s*\]\]?\s*$/.exec(corps);
    if (entete) {
      table = entete[2].replace(/\s+/g, '');
      cles = new Set();
      if (!entete[1]) {
        if (tables.has(table)) problemes.push(creer('toml-table-en-double', E, d, d + corps.length, { nom: table }));
        tables.add(table);
      } else tables = new Set([...tables].filter((x) => !x.startsWith(`${table}.`)));
      continue;
    }
    const eq = corps.indexOf('=');
    if (eq < 0) { problemes.push(creer('toml-ligne-invalide', E, d, d + corps.length)); continue; }
    const cle = t.slice(l.d + sp, l.d + sp + corps.slice(0, eq).trimEnd().length).replace(/^["']|["']$/g, ''); // texte d'origine
    if (cles.has(cle)) problemes.push(creer('toml-cle-en-double', E, d, d + cle.length, { cle }));
    cles.add(cle);
    const valeur = corps.slice(eq + 1).trim();
    if (valeur === '') { problemes.push(creer('toml-valeur-manquante', E, d + eq, d + eq + 1)); continue; }
    const c = valeur[0];
    const ok = c === '"' || c === "'" || /[\d+-]/.test(c) || c === '[' || c === '{' || /^(true|false|inf|nan)\b/.test(valeur);
    if (!ok) problemes.push(creer('toml-valeur-invalide', E, d + corps.indexOf(valeur, eq + 1), d + corps.indexOf(valeur, eq + 1) + Math.min(valeur.length, 20), { valeur: valeur.slice(0, 20) }));
    for (const x of valeur) { if (x === '[' || x === '{') profondeur++; else if (x === ']' || x === '}') profondeur = Math.max(0, profondeur - 1); }
  }
}

// ------------------------------------------------------------------------------------------------- INI
export function analyserIni(t, tokens, problemes) {
  for (const j of tokens) if (j.t === 'type' && j.x === 'non-termine') problemes.push(creer('ini-section-non-fermee', E, j.d, Math.min(j.d + 1, j.f)));
  let section = '';
  let cles = new Set();
  // Des clés répétées sont normales dans un fichier à sections (php.ini : extension=, .gitconfig : fetch=, systemd : ExecStart=) :
  // on ne les signale que dans un fichier SANS section (un .env, où la dernière valeur écrase silencieusement les autres).
  const aDesSections = /^\s*\[[^\]\n]*\]?\s*$/m.test(t);
  for (const l of lignes(t)) {
    if (l.texte.length > LIGNE_MAX) continue;
    const corps = l.texte.trim();
    if (corps === '' || corps[0] === ';' || corps[0] === '#') continue;
    if (corps[0] === '[') { section = corps; cles = new Set(); continue; }
    const m = /^(?:export\s+)?([^=:\s][^=:]*?)\s*[=:]/.exec(corps);
    if (!m) continue;
    const cle = m[1];
    if (cles.has(cle) && !aDesSections) problemes.push(creer('ini-cle-en-double', A, l.d + l.texte.indexOf(cle), l.d + l.texte.indexOf(cle) + cle.length, { cle, section }));
    cles.add(cle);
  }
}

// ------------------------------------------------------------------------------------------- Dockerfile
const INSTRUCTIONS_DOCKER = new Set(['FROM', 'RUN', 'CMD', 'LABEL', 'MAINTAINER', 'EXPOSE', 'ENV', 'ADD', 'COPY', 'ENTRYPOINT', 'VOLUME', 'USER', 'WORKDIR', 'ARG', 'ONBUILD', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL']);

export function analyserDockerfile(m, problemes) {
  const logiques = [];
  let courante = null;
  let finHeredoc = null;
  for (const l of lignes(m)) {
    const corps = l.texte.trimEnd();
    if (finHeredoc !== null) { if (corps.trim() === finHeredoc) finHeredoc = null; continue; } // « RUN <<EOF … EOF » : texte de script
    if (courante === null) { if (corps.trim() === '') continue; courante = { d: l.d, texte: '' }; } else if (corps.trim() === '') continue; // ligne vide ou commentaire au milieu d'une continuation
    courante.texte += corps.replace(/\\$/, ' ');
    if (!corps.endsWith('\\')) {
      const h = /<<-?\s*["']?(\w+)["']?/.exec(courante.texte);
      if (h) finHeredoc = h[1];
      logiques.push(courante); courante = null;
    }
  }
  if (courante) logiques.push(courante);
  let premiere = true;
  let cmds = 0;
  const etapes = new Set(); // noms des étapes « FROM … AS nom » : une étape précédente n'est pas une image à versionner
  for (const l of logiques) {
    const mot = /^\s*(\S+)/.exec(l.texte);
    if (!mot) continue;
    const nom = mot[1].toUpperCase();
    const d = l.d + l.texte.indexOf(mot[1]);
    if (!INSTRUCTIONS_DOCKER.has(nom)) { problemes.push(creer('docker-instruction-inconnue', E, d, d + mot[1].length, { mot: mot[1] })); continue; }
    if (premiere && nom !== 'FROM' && nom !== 'ARG') problemes.push(creer('docker-from-manquant', E, d, d + mot[1].length));
    premiere = false;
    const reste = l.texte.slice(l.texte.indexOf(mot[1]) + mot[1].length).trim();
    if (nom === 'FROM') {
      cmds = 0;
      const image = reste.replace(/^--\S+\s+/, '').split(/\s+/)[0];
      const etape = /\sAS\s+(\S+)/i.exec(reste);
      if (image && image !== 'scratch' && !etapes.has(image.toLowerCase()) && !image.includes('$') && !image.includes('@') && (!image.includes(':') || image.endsWith(':latest'))) {
        const pos = l.d + l.texte.indexOf(image, l.texte.indexOf(mot[1]) + 4);
        problemes.push(creer('docker-latest', A, pos, pos + image.length, { image }));
      }
      if (etape) etapes.add(etape[1].toLowerCase());
    } else if (nom === 'ADD' && !/^(--\S+\s+)*(https?:|\S+\.(tar|tgz|gz|bz2|xz|zip)\b)/i.test(reste)) {
      problemes.push(creer('docker-add', A, d, d + 3));
    } else if (nom === 'CMD') {
      cmds++;
      if (cmds > 1) problemes.push(creer('docker-cmd-multiple', A, d, d + 3));
    }
  }
}

// ---------------------------------------------------------------------------------------------- Makefile
export function analyserMakefile(m, problemes) {
  // Lignes logiques : une ligne qui se termine par « \\ » continue sur la suivante (même avec des espaces au début).
  const logiques = [];
  let courante = null;
  for (const l of lignes(m)) {
    const suite = l.texte.trimEnd().endsWith('\\');
    if (courante) {
      courante.texte += ` ${l.texte.trim().replace(/\\$/, '')}`;
      if (!suite) { logiques.push(courante); courante = null; }
      continue;
    }
    if (suite) courante = { d: l.d, texte: l.texte.replace(/\\\s*$/, '') };
    else logiques.push({ d: l.d, texte: l.texte });
  }
  if (courante) logiques.push(courante);
  let regle = false;
  for (const l of logiques) {
    const texte = l.texte;
    if (texte.trim() === '' || texte.length > LIGNE_MAX) continue;
    if (texte[0] === '\t') continue;
    const debutEspaces = /^ +/.exec(texte);
    if (debutEspaces && regle && !/^\s+(ifn?eq|ifn?def|else|endif|include|define|endef|-?include)\b/.test(texte) && !/^\s+[\w.]+\s*[:+?!]?=/.test(texte)) {
      problemes.push(creer('make-tabulation-manquante', E, l.d, l.d + debutEspaces[0].length));
      continue;
    }
    regle = /^[^\s#=:][^=]*:(?!=)/.test(texte) && !/^(ifn?eq|ifn?def|else|endif|include|define|endef|export|override|vpath)\b/.test(texte);
    // $( ou ${ jamais fermé sur la ligne
    const pile = [];
    for (let k = 0; k < texte.length; k++) {
      if (texte[k] === '$' && (texte[k + 1] === '(' || texte[k + 1] === '{')) { pile.push({ c: texte[k + 1] === '(' ? ')' : '}', d: l.d + k }); k++; }
      else if (pile.length > 0 && texte[k] === pile.at(-1).c) pile.pop();
    }
    for (const p of pile) problemes.push(creer('make-variable-non-fermee', E, p.d, p.d + 2));
  }
}

// ------------------------------------------------------------------------------------------------- XML
export function analyserXml(t, m, balises, problemes) {
  if (/<\?xml/.test(t) && t.indexOf('<?xml') !== 0) {
    const d = t.indexOf('<?xml');
    if (d > 0) problemes.push(creer('xml-declaration-tardive', E, d, d + 5)); // même un simple espace avant est interdit
  }
  const pile = [];
  let racines = 0;
  for (const b of balises) {
    if (b.type === 'ouvre') {
      if (pile.length === 0) { racines++; if (racines === 2) problemes.push(creer('xml-plusieurs-racines', E, b.d, b.f)); }
      const vus = new Set();
      for (const a of b.attrs) {
        if (vus.has(a.nom)) problemes.push(creer('attribut-en-double', A, a.d, a.f, { nom: a.nom }));
        vus.add(a.nom);
        if (a.sansGuillemets) problemes.push(creer('xml-attribut-sans-guillemets', E, a.d, a.f, { nom: a.nom }));
      }
      if (!b.auto && b.ferme) pile.push(b);
    } else {
      const k = pile.map((p) => p.nom).lastIndexOf(b.nom);
      if (k < 0) { problemes.push(creer('balise-fermante-orpheline', E, b.d, b.f, { nom: b.nom })); continue; }
      if (k < pile.length - 1) {
        const intrus = pile[pile.length - 1];
        problemes.push(creer('balise-mal-fermee', E, b.d, b.f, { attendu: intrus.nom, trouve: b.nom, ouvre: intrus.d }));
      }
      pile.length = k;
    }
  }
  for (const p of pile) problemes.push(creer('balise-non-fermee', E, p.d, p.f, { nom: p.nom }));
  chaqueCorrespondance(/&(?!(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z_][\w.-]*);)/g, m, (r) => problemes.push(creer('xml-entite-invalide', E, r.index, r.index + 1)));
}

// ------------------------------------------------------------------------------------------------- CSS
const PROPRIETES_CSS = new Set(`align-content align-items align-self all animation animation-composition animation-delay animation-direction animation-duration
  animation-fill-mode animation-iteration-count animation-name animation-play-state animation-timeline animation-timing-function appearance aspect-ratio backdrop-filter backface-visibility
  background background-attachment background-blend-mode background-clip background-color background-image background-origin background-position background-position-x background-position-y background-repeat background-size
  block-size border border-block border-block-color border-block-end border-block-start border-block-style border-block-width border-bottom border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style border-bottom-width
  border-collapse border-color border-end-end-radius border-end-start-radius border-image border-image-outset border-image-repeat border-image-slice border-image-source border-image-width border-inline border-inline-color border-inline-end border-inline-start border-inline-style border-inline-width
  border-left border-left-color border-left-style border-left-width border-radius border-right border-right-color border-right-style border-right-width border-spacing border-start-end-radius border-start-start-radius border-style border-top border-top-color
  border-top-left-radius border-top-right-radius border-top-style border-top-width border-width bottom box-decoration-break box-shadow box-sizing break-after break-before break-inside caption-side caret-color clear clip clip-path color color-scheme column-count column-fill column-gap column-rule column-rule-color column-rule-style column-rule-width column-span column-width columns
  contain contain-intrinsic-size container container-name container-type content content-visibility counter-increment counter-reset counter-set cursor direction display empty-cells fill fill-opacity fill-rule filter flex flex-basis flex-direction flex-flow flex-grow flex-shrink flex-wrap float
  font font-display font-family font-feature-settings font-kerning font-language-override font-optical-sizing font-size font-size-adjust font-stretch font-style font-synthesis font-variant font-variant-caps font-variant-east-asian font-variant-ligatures font-variant-numeric font-variant-position font-variation-settings font-weight
  gap grid grid-area grid-auto-columns grid-auto-flow grid-auto-rows grid-column grid-column-end grid-column-gap grid-column-start grid-gap grid-row grid-row-end grid-row-gap grid-row-start grid-template grid-template-areas grid-template-columns grid-template-rows
  hanging-punctuation height hyphens image-rendering inline-size inset inset-block inset-block-end inset-block-start inset-inline inset-inline-end inset-inline-start isolation justify-content justify-items justify-self left letter-spacing line-break line-height list-style list-style-image list-style-position list-style-type
  margin margin-block margin-block-end margin-block-start margin-bottom margin-inline margin-inline-end margin-inline-start margin-left margin-right margin-top mask mask-clip mask-composite mask-image mask-mode mask-origin mask-position mask-repeat mask-size mask-type
  max-block-size max-height max-inline-size max-width min-block-size min-height min-inline-size min-width mix-blend-mode object-fit object-position offset opacity order orphans outline outline-color outline-offset outline-style outline-width overflow overflow-anchor overflow-wrap overflow-x overflow-y overscroll-behavior overscroll-behavior-x overscroll-behavior-y
  padding padding-block padding-block-end padding-block-start padding-bottom padding-inline padding-inline-end padding-inline-start padding-left padding-right padding-top page-break-after page-break-before page-break-inside paint-order perspective perspective-origin place-content place-items place-self pointer-events position quotes resize right rotate row-gap
  ruby-position scale scroll-behavior scroll-margin scroll-margin-block scroll-margin-bottom scroll-margin-inline scroll-margin-left scroll-margin-right scroll-margin-top scroll-padding scroll-padding-block scroll-padding-bottom scroll-padding-inline scroll-padding-left scroll-padding-right scroll-padding-top scroll-snap-align scroll-snap-stop scroll-snap-type scrollbar-color scrollbar-gutter scrollbar-width
  shape-image-threshold shape-margin shape-outside stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width tab-size table-layout text-align text-align-last text-combine-upright text-decoration text-decoration-color text-decoration-line text-decoration-style text-decoration-thickness text-emphasis text-indent text-justify text-orientation text-overflow text-shadow text-transform text-underline-offset text-underline-position text-wrap
  top touch-action transform transform-box transform-origin transform-style transition transition-behavior transition-delay transition-duration transition-property transition-timing-function translate unicode-bidi user-select vertical-align view-transition-name visibility white-space widows width will-change word-break word-spacing word-wrap writing-mode z-index zoom
  text-rendering accent-color text-size-adjust text-decoration-skip-ink print-color-adjust caret offset-path offset-distance offset-rotate offset-anchor offset-position overflow-clip-margin
  text-emphasis-style text-emphasis-color text-emphasis-position text-wrap-mode text-wrap-style text-box text-box-trim text-box-edge stop-color stop-opacity text-anchor dominant-baseline alignment-baseline
  baseline-shift shape-rendering marker marker-start marker-mid marker-end clip-rule color-interpolation color-interpolation-filters color-rendering flood-color flood-opacity lighting-color vector-effect
  mask-border font-smooth view-timeline view-timeline-name scroll-timeline scroll-timeline-name timeline-scope animation-range hyphenate-character initial-letter
  src font-named-instance unicode-range descent-override ascent-override line-gap-override size-adjust syntax inherits initial-value speak-as system symbols additive-symbols fallback negative pad prefix range suffix margin-trim math-style interpolate-size field-sizing anchor-name position-anchor position-area inset-area`.split(/\s+/).filter(Boolean));
const AT_REGLES_CSS = new Set(['media', 'import', 'charset', 'font-face', 'keyframes', 'supports', 'layer', 'container', 'namespace', 'page', 'property', 'counter-style', 'font-feature-values', 'viewport', 'document', 'scope', 'starting-style', 'position-try', 'view-transition', 'tailwind', 'apply', 'theme', 'utility', 'variant', 'custom-variant', 'config', 'plugin', 'source', 'reference']);
const PROPRIETES_LONGUEUR = new Set(['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'top', 'right', 'bottom', 'left', 'gap', 'row-gap', 'column-gap', 'font-size', 'border-width', 'border-radius', 'letter-spacing']);

export function analyserCss(t, m, problemes) {
  // url(…) non guillemetée : son contenu peut contenir « ; » et « : »
  const sans = m.replace(/url\(([^)"'\n]*)\)/gi, (x, c) => x.replace(c, ' '.repeat(c.length)));
  const pile = []; // chaque bloc : { prelude, at, declarations: Map, nb, d }
  let debut = 0;
  const analyserDeclaration = (a, b) => {
    const texte = sans.slice(a, b);
    const bloc = pile.at(-1);
    if (!bloc) return;
    const c = texte.indexOf(':');
    if (c < 0) return;
    const nomBrut = texte.slice(0, c).trim();
    if (nomBrut === '' || /[\s&>+~[\]()*,.#]/.test(nomBrut)) return; // un sélecteur, pas une déclaration
    const nom = nomBrut.toLowerCase();
    const posNom = a + texte.indexOf(nomBrut);
    bloc.nb++;
    const valeur = texte.slice(c + 1);
    const vBrut = valeur.trim();
    const personnalisee = nom.startsWith('--'); // une variable CSS peut avoir une valeur vide (« --x: ; ») : technique courante
    const decl = !personnalisee;
    if (decl && !nom.startsWith('-') && !nom.startsWith('$') && !nom.startsWith('@') && !PROPRIETES_CSS.has(nom) && !bloc.at && !(nom === 'size' && /^@page/i.test(bloc.prelude))) problemes.push(creer('css-propriete-inconnue', A, posNom, posNom + nomBrut.length, { nom: nomBrut }));
    if (vBrut === '') { if (!personnalisee) problemes.push(creer('css-valeur-manquante', E, posNom, posNom + nomBrut.length + 1, { nom: nomBrut })); return; }
    // Point-virgule oublié : une autre déclaration commence sur la ligne suivante
    const suite = /\n[ \t]*([a-zA-Z-]+)[ \t]*:/.exec(valeur);
    if (suite && PROPRIETES_CSS.has(suite[1].toLowerCase()) && !/[;{}]/.test(valeur.slice(0, suite.index))) {
      const pos = a + c + 1 + valeur.slice(0, suite.index).trimEnd().length;
      problemes.push(creer('css-point-virgule-manquant', E, pos - 1, pos));
    }
    // Couleurs # mal formées
    chaqueCorrespondance(/#([0-9A-Za-z_-]+)/g, valeur, (r) => {
      const hex = r[1];
      if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{4}$|^[0-9a-fA-F]{6}$|^[0-9a-fA-F]{8}$/.test(hex)) {
        const p = a + c + 1 + r.index;
        problemes.push(creer('css-couleur-invalide', E, p, p + r[0].length, { couleur: r[0] }));
      }
    });
    // Nombre sans unité
    if (PROPRIETES_LONGUEUR.has(nom) && /^[-+]?\d*\.?\d+(\s+[-+]?\d*\.?\d+)*\s*(!important)?$/.test(vBrut) && /[1-9]/.test(vBrut.replace(/!important/, ''))) {
      problemes.push(creer('css-unite-manquante', A, a + c + 1 + valeur.indexOf(vBrut), a + c + 1 + valeur.indexOf(vBrut) + vBrut.length, { nom }));
    }
    const cle = `${nom}:${t.slice(a + c + 1, b).trim().replace(/\s+/g, ' ')}`; // valeur lue dans le texte d'origine (les chaînes y sont intactes)
    if (bloc.vues.has(cle)) problemes.push(creer('css-declaration-en-double', A, posNom, posNom + nomBrut.length, { nom: nomBrut }));
    bloc.vues.add(cle);
  };
  for (let i = 0; i < sans.length; i++) {
    const c = sans[i];
    if (c === '{') {
      const prelude = sans.slice(debut, i).trim();
      const at = prelude.startsWith('@');
      if (at) {
        const nom = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase();
        if (nom && !AT_REGLES_CSS.has(nom) && !nom.startsWith('-')) { const p = debut + sans.slice(debut, i).indexOf('@'); problemes.push(creer('css-regle-inconnue', A, p, p + nom.length + 1, { nom })); }
      }
      // Les blocs d'un @media, @supports, @layer… contiennent des règles ; ceux de @font-face, @page, @property des déclarations.
      pile.push({ at: at && /^@(media|supports|layer|container|document|scope|starting-style)\b/i.test(prelude), prelude, nb: 0, vues: new Set(), d: debut + Math.max(0, sans.slice(debut, i).search(/\S/)), f: i });
      debut = i + 1;
    } else if (c === '}') {
      analyserDeclaration(debut, i);
      const b = pile.pop();
      if (b && b.nb === 0 && !b.at && !b.hasEnfants && b.prelude !== '' && !b.prelude.startsWith('@')) problemes.push(creer('css-regle-vide', A, b.d, b.f + 1, { selecteur: b.prelude.slice(0, 40) }));
      if (pile.length > 0) pile.at(-1).hasEnfants = true;
      debut = i + 1;
    } else if (c === ';') {
      if (pile.length > 0) analyserDeclaration(debut, i);
      debut = i + 1;
    }
  }
}

// ------------------------------------------------------------------------------------------------ HTML
const BALISES_HTML = new Set(`a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select slot small source span strong style sub summary sup table tbody td template textarea tfoot th thead time title tr track u ul var video wbr
  svg path circle rect g defs use line polyline polygon ellipse text tspan lineargradient radialgradient stop clippath mask pattern filter symbol marker image foreignobject desc metadata switch animate animatetransform animatemotion set textpath view style script a
  fegaussianblur feoffset feblend fecolormatrix fecomposite feflood femerge femergenode feturbulence fedisplacementmap fedropshadow femorphology fetile feimage fediffuselighting fespecularlighting fepointlight fespotlight fedistantlight fecomponenttransfer fefunca fefuncb fefuncg fefuncr feconvolvematrix
  math mi mo mn mrow msup msub mfrac msqrt mroot mtext mspace mtable mtr mtd semantics annotation`.split(/\s+/).filter(Boolean));
const BALISES_OBSOLETES = new Set(['acronym', 'applet', 'basefont', 'big', 'blink', 'center', 'dir', 'font', 'frame', 'frameset', 'isindex', 'keygen', 'listing', 'marquee', 'menuitem', 'nobr', 'noembed', 'noframes', 'plaintext', 'rb', 'rtc', 'strike', 'tt', 'xmp', 'bgsound', 'spacer']);
const TYPES_INPUT = new Set(['button', 'checkbox', 'color', 'date', 'datetime-local', 'email', 'file', 'hidden', 'image', 'month', 'number', 'password', 'radio', 'range', 'reset', 'search', 'submit', 'tel', 'text', 'time', 'url', 'week']);

export function analyserHtmlPlus(t, balises, problemes) {
  const ids = new Set();
  const attendus = [];
  let niveau = 0;
  let nbH1 = 0;
  let aHead = null;
  let aTitre = false;
  let aCharset = false;
  for (const b of balises) {
    if (b.type !== 'ouvre') continue;
    const attr = (nom) => b.attrs.find((a) => a.nom === nom);
    if (BALISES_OBSOLETES.has(b.nom)) problemes.push(creer('html-balise-obsolete', A, b.d, b.d + 1 + b.nom.length, { nom: b.nom }));
    else if (!BALISES_HTML.has(b.nom) && !b.nom.includes('-') && !b.nom.includes(':') && !b.nom.includes('.')) problemes.push(creer('html-balise-inconnue', A, b.d, b.d + 1 + b.nom.length, { nom: b.nom }));
    if (b.nom === 'img') {
      if (!attr('alt')) problemes.push(creer('html-img-sans-alt', A, b.d, b.f));
    }
    if (b.nom === 'html' && !attr('lang')) problemes.push(creer('html-lang-manquant', A, b.d, b.d + 5));
    if (b.nom === 'head') aHead = b;
    if (b.nom === 'title') aTitre = true;
    if (b.nom === 'meta' && (attr('charset') || (attr('http-equiv')?.valeur ?? '').toLowerCase() === 'content-type')) aCharset = true;
    if (b.nom === 'a') {
      const nomAncre = attr('name');
      if (nomAncre?.valeur) ids.add(nomAncre.valeur); // <a name="x"> : ancienne façon, toujours valable, de poser une ancre
      const cible = attr('target');
      if (cible?.valeur === '_blank') {
        const rel = (attr('rel')?.valeur ?? '').toLowerCase();
        if (!/noopener|noreferrer/.test(rel)) problemes.push(creer('html-target-blank', A, cible.d, cible.f));
      }
      const href = attr('href');
      if (href?.valeur && href.valeur.length > 1 && href.valeur[0] === '#') attendus.push({ id: href.valeur.slice(1), d: href.d, f: href.f, genre: 'ancre' });
    }
    if (b.nom === 'label') { const pour = attr('for'); if (pour?.valeur) attendus.push({ id: pour.valeur, d: pour.d, f: pour.f, genre: 'label' }); }
    if (b.nom === 'input') {
      const type = attr('type');
      if (type?.valeur && !TYPES_INPUT.has(type.valeur.toLowerCase())) problemes.push(creer('html-input-type-invalide', A, type.d, type.f, { type: type.valeur }));
    }
    const ti = attr('tabindex');
    if (ti?.valeur && /^\d+$/.test(ti.valeur) && Number(ti.valeur) > 0) problemes.push(creer('html-tabindex-positif', A, ti.d, ti.f));
    const id = attr('id');
    if (id?.valeur !== undefined && id.valeur !== null) {
      if (/\s/.test(id.valeur)) problemes.push(creer('html-id-espace', A, id.d, id.f));
      else ids.add(id.valeur);
    }
    const h = /^h([1-6])$/.exec(b.nom);
    if (h) {
      const n = Number(h[1]);
      if (n === 1) { nbH1++; if (nbH1 === 2) problemes.push(creer('html-plusieurs-h1', A, b.d, b.d + 3)); }
      if (niveau > 0 && n > niveau + 1) problemes.push(creer('html-titre-saute', A, b.d, b.d + 3, { de: niveau, vers: n }));
      niveau = n;
    }
  }
  for (const a of attendus) {
    if (!ids.has(a.id) && a.id !== 'top') problemes.push(creer(a.genre === 'ancre' ? 'html-ancre-inconnue' : 'html-label-cible-inconnue', A, a.d, a.f, { id: a.id }));
  }
  if (aHead) {
    if (!aTitre) problemes.push(creer('html-title-manquant', A, aHead.d, aHead.d + 5));
    if (!aCharset) problemes.push(creer('html-charset-manquant', A, aHead.d, aHead.d + 5));
  }
}

// -------------------------------------------------------------------------------------------- Markdown
export function analyserMarkdownPlus(t, m, problemes) {
  let niveau = 0;
  const titres = new Map();
  const parents = []; // les titres parents (un même intitulé, comme « Added » dans un journal des changements, est normal sous des parents différents)
  const definitions = new Set();
  const lignesMd = lignes(m);
  for (const l of lignesMd) {
    const x = /^ {0,3}\[([^\]]+)\]:/.exec(l.texte);
    if (x) definitions.add(x[1].toLowerCase());
  }
  let tableau = null;
  for (const l of lignesMd) {
    const texte = l.texte;
    const titre = /^ {0,3}(#{1,6})([^#\s].*)?$/.exec(texte);
    if (titre && titre[2] !== undefined) problemes.push(creer('md-titre-sans-espace', A, l.d, l.d + titre[1].length));
    const bon = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(texte);
    if (bon) {
      const n = bon[1].length;
      if (niveau > 0 && n > niveau + 1) problemes.push(creer('md-titre-saute', A, l.d, l.d + n, { de: niveau, vers: n }));
      niveau = n;
      parents.length = n - 1;
      const nom = `${parents.slice(0, n - 1).join('/')}|${n}|${bon[2].toLowerCase()}`;
      parents[n - 1] = bon[2].toLowerCase();
      if (titres.has(nom)) problemes.push(creer('md-titre-en-double', A, l.d + texte.indexOf(bon[2]), l.d + texte.indexOf(bon[2]) + bon[2].length, { titre: bon[2] }));
      else titres.set(nom, l.d);
    }
    // Liens : [texte](adresse non fermée), [texte] (adresse), image sans texte, lien vide
    if (texte.length > LIGNE_MAX) continue;
    chaqueCorrespondance(/\[[^\]\n]{0,300}\]\([^)\n]{0,500}$/g, texte, (r) => problemes.push(creer('md-lien-non-ferme', E, l.d + r.index, l.d + r.index + r[0].length)));
    chaqueCorrespondance(/\]( +)\(/g, texte, (r) => { if (/\[[^\]]+\]\s+\([^)\s]+\)/.test(texte)) problemes.push(creer('md-lien-espace', A, l.d + r.index + 1, l.d + r.index + 1 + r[1].length)); });
    chaqueCorrespondance(/!\[\]\(/g, texte, (r) => problemes.push(creer('md-image-sans-texte', A, l.d + r.index, l.d + r.index + 3)));
    chaqueCorrespondance(/\[[^\]\n]+\]\(\s*\)/g, texte, (r) => problemes.push(creer('md-lien-vide', A, l.d + r.index, l.d + r.index + r[0].length)));
    chaqueCorrespondance(/(?<![\w\])])\[([^\]\n]{2,200})\]\[([^\]\n]{1,100})\]/g, texte, (r) => { if (!/^\d+$/.test(r[2]) && !definitions.has(r[2].toLowerCase())) problemes.push(creer('md-reference-inconnue', A, l.d + r.index, l.d + r.index + r[0].length, { nom: r[2] })); });
    // Tableaux : même nombre de colonnes sur toutes les lignes
    if (/^\s*\|.*\|\s*$/.test(texte)) {
      const n = texte.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).length; // « \\| » est une barre dans une cellule
      if (tableau === null) tableau = n;
      else if (n > tableau) problemes.push(creer('md-tableau-colonnes', A, l.d, l.d + texte.length, { attendu: tableau, trouve: n }));
    } else tableau = null;
  }
}


// ------------------------------------------------------------------------------------------ LaTeX
/** LaTeX : chaque « \begin{x} » doit être fermé par « \end{x} » (dans le bon ordre) et les accolades doivent s'équilibrer. */
export function analyserLatex(t, tokens, problemes) {
  // Environnements : une commande « \begin » ou « \end » suivie du nom (jeton « type »).
  const pile = [];
  for (let k = 0; k + 1 < tokens.length; k++) {
    const j = tokens[k];
    if (j.t !== 'motcle' || tokens[k + 1].t !== 'type') continue;
    const mot = t.slice(j.d, j.f);
    if (mot !== '\\begin' && mot !== '\\end') continue;
    const nom = t.slice(tokens[k + 1].d, tokens[k + 1].f);
    if (mot === '\\begin') { pile.push({ nom, d: j.d, f: tokens[k + 1].f }); continue; }
    const dessus = pile.at(-1);
    if (dessus && dessus.nom === nom) { pile.pop(); continue; }
    const rang = pile.map((x) => x.nom).lastIndexOf(nom);
    if (rang < 0) problemes.push(creer('tex-fin-sans-debut', E, j.d, tokens[k + 1].f, { nom }));
    else {
      problemes.push(creer('tex-environnement-croise', E, j.d, tokens[k + 1].f, { attendu: dessus.nom, trouve: nom }));
      pile.length = rang; // on repart de l'environnement qui correspond
    }
  }
  for (const p of pile) problemes.push(creer('tex-environnement-non-ferme', E, p.d, p.f, { nom: p.nom }));
  // Accolades : hors commentaires et textes bruts ; « \{ » et « \\ » protègent le signe suivant.
  const ouvertes = [];
  let ti = 0;
  for (let i = 0; i < t.length; i++) {
    while (ti < tokens.length && tokens[ti].f <= i) ti++;
    const tok = tokens[ti];
    if (tok && tok.d <= i && (tok.t === 'commentaire' || tok.t === 'code')) { i = tok.f - 1; continue; }
    const c = t[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') ouvertes.push(i);
    else if (c === '}') { if (ouvertes.length > 0) ouvertes.pop(); else problemes.push(creer('ferme-sans-ouvrir', E, i, i + 1, { c: '}' })); }
  }
  for (const d of ouvertes) problemes.push(creer('ouvert-non-ferme', E, d, d + 1, { c: '{' }));
}

// ------------------------------------------------------------------------------------------ CMake
const BLOCS_CMAKE = ['if', 'foreach', 'while', 'function', 'macro', 'block'];

/** CMake : chaque « if( », « foreach( », « function( »… doit être fermé par son « endif( », « endforeach( »… */
export function analyserCmake(m, problemes) {
  const pile = [];
  for (const l of lignes(m)) {
    if (l.texte.length > LIGNE_MAX) continue;
    const mot = /^\s*([A-Za-z_]+)\s*\(/.exec(l.texte);
    if (!mot) continue;
    const nom = mot[1].toLowerCase();
    const d = l.d + mot[0].indexOf(mot[1]);
    const f = d + mot[1].length;
    if (BLOCS_CMAKE.includes(nom)) { pile.push({ nom, d, f }); continue; }
    if (!nom.startsWith('end') || !BLOCS_CMAKE.includes(nom.slice(3))) continue;
    const ouvre = nom.slice(3);
    const rang = pile.map((x) => x.nom).lastIndexOf(ouvre);
    if (rang < 0) { problemes.push(creer('cmake-fin-en-trop', E, d, f, { mot: mot[1] })); continue; }
    for (const p of pile.slice(rang + 1)) problemes.push(creer('cmake-bloc-non-ferme', E, p.d, p.f, { mot: p.nom, ferme: `end${p.nom}` }));
    pile.length = rang;
  }
  for (const p of pile) problemes.push(creer('cmake-bloc-non-ferme', E, p.d, p.f, { mot: p.nom, ferme: `end${p.nom}` }));
}
