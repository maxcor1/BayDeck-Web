// Découpeur « générique » : colorie les langages à commentaires, chaînes et mots-clés (Python, Rust, Go, C, Java,
// PHP, Ruby, Lua, Shell, SQL…) d'après leur lexique (voir lexiques.js), plus trois découpeurs dédiés : YAML, TOML, INI.
// Fonctions pures. Même format de jetons que coloration.js : { d, f, t, x? } (x: 'non-termine' pour ce qui n'est pas fermé).

import { DEFINITIONS } from './lexiques.js';

const estChiffre = (c) => c >= 48 && c <= 57;
const estIdentDebut = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c > 127;
const estIdent = (c) => estIdentDebut(c) || estChiffre(c);
const estEspace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;

function ajouter(sortie, d, f, t, x) {
  if (f > d) sortie.push(x ? { d, f, t, x } : { d, f, t });
}

/** Fin d'une chaîne simple commençant en i : { fin, ferme }. `dbl` : le guillemet doublé est un guillemet littéral (SQL). */
function lireChaine(t, i, f0, q, { multi = false, esc = true, dbl = false } = {}) {
  const guillemet = t[i];
  let j = i + 1;
  while (j < f0) {
    const c = t[j];
    if (esc && c === '\\') { j += 2; continue; }
    if (c === guillemet) {
      if (dbl && t[j + 1] === guillemet) { j += 2; continue; }
      return { fin: j + 1, ferme: true };
    }
    if (c === '\n' && !multi) return { fin: j, ferme: false };
    j++;
  }
  return { fin: Math.min(j, f0), ferme: false };
}

/** Découpe un texte d'après une définition de lexique. */
export function colorerGenerique(t, def, d0 = 0, f0 = t.length, sortie = []) {
  if (def.php) return colorerPhp(t, def, d0, f0, sortie);
  return lexer(t, def, d0, f0, sortie);
}

function lexer(t, def, d0, f0, sortie) {
  let i = d0;
  let debutLigne = true; // seuls des espaces avant, sur cette ligne
  let avantPoint = false; // le dernier signe significatif est un « . » (membre)
  const motCle = (m) => (def.insensible ? def.motsCles.has(m.toLowerCase()) : def.motsCles.has(m));
  const constante = (m) => def.constantes.has(m);
  const lignes = def.lignes ?? [];
  const blocs = def.blocs ?? [];

  const pendants = []; // corps de here-docs à sauter à la fin de la ligne courante : { debut, fin, ferme }
  /** Le dernier signe significatif avant la position i (sur la même ligne), et le mot qui le précède s'il y en a un. */
  const avantExpression = (pos) => {
    let k = pos - 1;
    while (k >= d0 && (t[k] === ' ' || t[k] === '\t')) k--;
    if (k < d0 || t[k] === '\n') return true;
    if ('([{,=~!|&;:?<>+-*%^'.includes(t[k])) return true;
    let m = k; while (m >= d0 && estIdent(t.charCodeAt(m))) m--;
    return ['when', 'if', 'unless', 'elsif', 'while', 'until', 'and', 'or', 'not', 'return', 'puts', 'print', 'p', 'split', 'scan', 'match', 'gsub', 'sub', 'grep', 'then', 'do', 'in', 'case'].includes(t.slice(m + 1, k + 1));
  };

  while (i < f0) {
    const c = t.charCodeAt(i);
    if (c === 10) {
      debutLigne = true;
      if (pendants.length > 0) { const p = pendants.shift(); ajouter(sortie, i + 1, p.fin, 'chaine', p.ferme ? undefined : 'non-termine'); i = Math.max(p.fin, i + 1); continue; }
      i++; continue;
    }
    if (estEspace(c)) { i++; continue; }
    const wasDebut = debutLigne;
    debutLigne = false;

    // Un antislash protège le caractère suivant, même hors d'une chaîne (« echo it\'s » en shell, « \) » en Ruby)
    if (def.echapSuite && c === 92 && i + 1 < f0 && t.charCodeAt(i + 1) !== 10) { i += 2; continue; }

    // Here-docs : « <<EOF », « <<-EOF », « <<~EOF », « <<<EOF » (PHP) : le texte jusqu'à la ligne « EOF » n'est pas du code
    if (def.heredoc && c === 60 && t.charCodeAt(i + 1) === 60) {
      const m = (def.php ? /^<<<(["']?)([A-Za-z_]\w*)\1/ : def.ruby ? /^<<([~-]?)(["']?)([A-Za-z_]\w*)\2/ : /^<<(?!<)(-?)\s*(["']?)([A-Za-z_]\w*)\2/).exec(t.slice(i, i + 80));
      const ident = m ? (def.php ? m[2] : m[3]) : null;
      const tiret = m && !def.php ? m[1] : '';
      const valide = ident !== null && (!def.ruby || tiret !== '' || /^[A-Z_][A-Z0-9_]*$/.test(ident)) && (def.php || avantExpression(i) || def.shell);
      if (valide) {
        const finLigne = t.indexOf('\n', i); const debutCorps = finLigne < 0 ? f0 : finLigne + 1;
        let pos = debutCorps; let fin = f0; let ferme = false;
        while (pos < f0) {
          let e = t.indexOf('\n', pos); if (e < 0 || e > f0) e = f0;
          const ligne = t.slice(pos, e).replace(/\r$/, '');
          const comparee = (tiret !== '' || def.php) ? ligne.trim() : ligne;
          if (comparee === ident || (def.php && /^\s*[A-Za-z_]\w*\s*[;,)]/.test(ligne) && ligne.trim().startsWith(ident))) { fin = e; ferme = true; break; }
          pos = e + 1;
        }
        pendants.push({ fin: Math.min(fin, f0), ferme });
        i += m[0].length; continue;
      }
    }
    // Ruby : « / » d'une expression régulière, « %r{…} », « %w(…) »
    if (def.ruby && c === 47 && avantExpression(i)) {
      let j = i + 1; let classe = false; let ferme = false;
      while (j < f0) {
        const x = t.charCodeAt(j);
        if (x === 92) { j += 2; continue; }
        if (x === 10) break;
        if (x === 91) classe = true; else if (x === 93) classe = false;
        else if (x === 47 && !classe) { ferme = true; j++; break; }
        j++;
      }
      j = Math.min(j, f0);
      if (ferme) { while (j < f0 && estIdent(t.charCodeAt(j))) j++; ajouter(sortie, i, j, 'regex'); i = j; continue; }
    }
    if (def.ruby && c === 37 && avantExpression(i)) {
      const m = /^%([wWiIqQrsx]?)([(\[{<|!/])/.exec(t.slice(i, i + 3));
      if (m) {
        const ouvre = m[2]; const ferme = { '(': ')', '[': ']', '{': '}', '<': '>' }[ouvre] ?? ouvre;
        let j = i + m[0].length; let prof = 1;
        while (j < f0 && prof > 0) { const x = t[j]; if (x === '\\') { j += 2; continue; } if (x === ferme) prof--; else if (x === ouvre && ferme !== ouvre) prof++; j++; }
        const ok = prof === 0;
        ajouter(sortie, i, Math.min(j, f0), m[1] === 'r' ? 'regex' : 'chaine', ok ? undefined : 'non-termine');
        i = Math.max(Math.min(j, f0), i + 1); continue;
      }
    }

    // Ruby : =begin … =end ; Lua : --[[ … ]] et [[ … ]]
    if (def.ruby && wasDebut && t.startsWith('=begin', i)) {
      let k = t.indexOf('\n=end', i); k = k < 0 || k >= f0 ? -1 : k;
      let fin = k < 0 ? f0 : t.indexOf('\n', k + 1);
      if (fin < 0 || fin > f0) fin = f0;
      ajouter(sortie, i, fin, 'commentaire', k < 0 ? 'non-termine' : undefined);
      i = Math.max(fin, i + 1); continue;
    }
    if (def.lua) {
      const m = /^(--)?\[(=*)\[/.exec(t.slice(i, i + 12));
      if (m) {
        const fermeture = `]${m[2]}]`;
        let k = t.indexOf(fermeture, i + m[0].length);
        const ok = k >= 0 && k + fermeture.length <= f0;
        const fin = ok ? k + fermeture.length : f0;
        ajouter(sortie, i, fin, m[1] ? 'commentaire' : 'chaine', ok ? undefined : 'non-termine');
        i = Math.max(fin, i + 1); continue;
      }
    }
    // Commentaires : d'abord les commentaires de bloc (« #[ … ]# » avant « # »), puis ceux de ligne.
    let consomme = false;
    const bloc = (ouv, fer, imbrique) => {
      let profondeur = 1; let j = i + ouv.length;
      while (j < f0 && profondeur > 0) {
        if (imbrique && t.startsWith(ouv, j)) { profondeur++; j += ouv.length; }
        else if (t.startsWith(fer, j)) { profondeur--; j += fer.length; }
        else j++;
      }
      const ok = profondeur === 0 && j <= f0;
      ajouter(sortie, i, Math.min(j, f0), 'commentaire', ok ? undefined : 'non-termine');
      i = Math.max(Math.min(j, f0), i + 1);
    };
    for (const [ouv, fer, imbrique] of blocs) {
      if (!t.startsWith(ouv, i)) continue;
      bloc(ouv, fer, imbrique); consomme = true; break;
    }
    if (consomme) continue;
    if (wasDebut) {
      // Blocs qui ne commencent qu'en début de ligne (« =pod … =cut » en Perl).
      for (const [ouv, fer] of def.blocsDebut ?? []) {
        if (!t.startsWith(ouv, i)) continue;
        bloc(ouv, fer, false); consomme = true; break;
      }
      if (consomme) continue;
      // Mots-marqueurs de commentaire de ligne en début de ligne (« rem » en Batch, « " » en Vim).
      for (const l of def.lignesDebut ?? []) {
        const n = l.length;
        const pareil = def.insensible ? t.slice(i, i + n).toLowerCase() === l.toLowerCase() : t.startsWith(l, i);
        if (!pareil || (estIdent(l.charCodeAt(n - 1)) && estIdent(t.charCodeAt(i + n)))) continue; // « remove » n'est pas « rem »
        let k = t.indexOf('\n', i); if (k < 0 || k > f0) k = f0;
        ajouter(sortie, i, k, 'commentaire');
        i = Math.max(k, i + 1); consomme = true; break;
      }
      if (consomme) continue;
    }
    for (const l of lignes) {
      if (!t.startsWith(l, i)) continue;
      if (def.shell && l === '#' && i > d0 && !estEspace(t.charCodeAt(i - 1)) && t[i - 1] !== ';') continue; // « # » au milieu d'un mot
      if (def.shell && l === '#' && (t[i - 1] === '$')) continue;
      let k = t.indexOf('\n', i); if (k < 0 || k > f0) k = f0;
      if (def.php) { const fp = t.indexOf('?>', i); if (fp >= 0 && fp < k) k = fp; }
      ajouter(sortie, i, k, 'commentaire');
      i = Math.max(k, i + 1); consomme = true; break;
    }
    if (consomme) continue;

    // Directives du préprocesseur (C, C++, C#) : « #include <x> », « #define … »
    if (def.directive && wasDebut && t[i] === def.directive) {
      let j = i + 1; while (j < f0 && (t[j] === ' ' || t[j] === '\t')) j++;
      let m = j; while (m < f0 && estIdent(t.charCodeAt(m))) m++;
      ajouter(sortie, i, m, 'motcle');
      const mot = t.slice(j, m);
      if (mot === 'include' || mot === 'import') {
        let k = m; while (k < f0 && (t[k] === ' ' || t[k] === '\t')) k++;
        if (t[k] === '<') { const e = t.indexOf('>', k); const f = e >= 0 && e < f0 && t.indexOf('\n', k) > e ? e + 1 : -1; if (f > 0) { ajouter(sortie, k, f, 'chaine'); m = f; } }
      }
      i = Math.max(m, i + 1); continue;
    }
    // Rust : attributs #[…] et #![…] (qui peuvent s'étendre sur plusieurs lignes), chaînes brutes r"…", r#"…"#, br"…"
    if (def.rust && t[i] === '#' && (t[i + 1] === '[' || (t[i + 1] === '!' && t[i + 2] === '['))) {
      let k = t.indexOf('[', i); let prof = 0;
      const limite = Math.min(f0, i + 4000);
      while (k < limite) {
        const x = t[k];
        if (x === '"') { const f = lireChaine(t, k, limite, '"', {}); k = Math.max(f.fin, k + 1); continue; }
        if (x === '[') prof++; else if (x === ']') { prof--; if (prof === 0) { k++; break; } }
        k++;
      }
      ajouter(sortie, i, Math.min(k, f0), 'attribut');
      i = Math.max(Math.min(k, f0), i + 1); continue;
    }
    if (def.rust && (t[i] === 'r' || (t[i] === 'b' && t[i + 1] === 'r')) && (i === d0 || !estIdent(t.charCodeAt(i - 1)))) {
      const m = /^b?r(#*)"/.exec(t.slice(i, i + 12));
      if (m) {
        const fermeture = `"${m[1]}`;
        const k = t.indexOf(fermeture, i + m[0].length);
        const ok = k >= 0 && k + fermeture.length <= f0;
        const fin = ok ? k + fermeture.length : f0;
        ajouter(sortie, i, fin, 'chaine', ok ? undefined : 'non-termine');
        i = Math.max(fin, i + 1); continue;
      }
    }
    // C# : chaînes verbatim @"…" (sur plusieurs lignes, « "" » = un guillemet) et $@"…"
    if (def.verbatim && (t[i] === '@' || t[i] === '$') && /^(\$@|@\$|@)"/.test(t.slice(i, i + 3))) {
      let j = t.indexOf('"', i) + 1;
      while (j < f0) { if (t[j] === '"') { if (t[j + 1] === '"') { j += 2; continue; } break; } j++; }
      const ok = j < f0;
      ajouter(sortie, i, ok ? j + 1 : f0, 'chaine', ok ? undefined : 'non-termine');
      i = Math.max(ok ? j + 1 : f0, i + 1); continue;
    }
    // Chaînes entre triples guillemets
    let triple = null;
    for (const tr of def.triples ?? []) if (t.startsWith(tr, i)) { triple = tr; break; }
    if (triple) {
      const n = triple.length;
      let k = i + n;
      for (;;) {
        k = t.indexOf(triple, k);
        if (k < 0 || k + n > f0) { k = -1; break; }
        if (t[k - 1] === '\\' && t[k - 2] !== '\\') { k++; continue; }
        break;
      }
      const ok = k >= 0;
      const fin = ok ? k + n : f0;
      ajouter(sortie, i, fin, 'chaine', ok ? undefined : 'non-termine');
      avantPoint = false; i = Math.max(fin, i + 1); continue;
    }
    // Rust : « ' » = caractère ou durée de vie
    if (def.rust && t[i] === "'") {
      if (t[i + 1] === '\\') {
        const k = t.indexOf("'", i + 3);
        const fin = k >= 0 && k < f0 && k - i <= 12 ? k + 1 : i + 2;
        ajouter(sortie, i, fin, 'chaine'); i = fin; continue;
      }
      if (t[i + 2] === "'") { ajouter(sortie, i, i + 3, 'chaine'); i += 3; continue; }
      let j = i + 1; while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      ajouter(sortie, i, j, 'type'); i = Math.max(j, i + 1); continue; // durée de vie : 'a
    }
    // Chaînes
    const ch = (def.chaines ?? []).find((x) => t[i] === x.q);
    if (ch) {
      // Ruby : « ? » et symboles ne passent pas ici ; Rust/Go : chaînes brutes simples
      const { fin, ferme } = lireChaine(t, i, f0, ch.q, ch);
      ajouter(sortie, i, fin, ch.ident ? 'propriete' : 'chaine', ferme ? undefined : 'non-termine');
      avantPoint = false; i = Math.max(fin, i + 1); continue;
    }
    // Nombres
    if (estChiffre(c) || (c === 46 && estChiffre(t.charCodeAt(i + 1)))) {
      let j = i + 1;
      while (j < f0) {
        const x = t.charCodeAt(j);
        if (estIdent(x)) { if ((x === 101 || x === 69 || x === 112 || x === 80) && (t[j + 1] === '+' || t[j + 1] === '-') && estChiffre(t.charCodeAt(j + 2)) && !/^0[xX]/.test(t.slice(i, j))) { j += 2; continue; } j++; continue; }
        if (x === 46 && estChiffre(t.charCodeAt(j + 1))) { j++; continue; }
        break;
      }
      ajouter(sortie, i, j, 'nombre'); avantPoint = false; i = j; continue;
    }
    // Variables : $nom, ${…}, $1, @nom (Ruby)
    if (def.variables && t[i] === def.variables) {
      let j = i + 1;
      if (t[j] === '{') { const k = t.indexOf('}', j); j = k >= 0 && k < f0 && t.indexOf('\n', j) > k ? k + 1 : j + 1; }
      else if (t[j] === '(' ) { j = i + 1; ajouter(sortie, i, i + 1, 'propriete'); i = j; continue; }
      else if (t[j] === '$' && def.variables) { j++; }
      else if (estIdentDebut(t.charCodeAt(j))) { while (j < f0 && estIdent(t.charCodeAt(j))) j++; }
      else if (estChiffre(t.charCodeAt(j)) || '@*#?!-'.includes(t[j] ?? '') || (def.ruby && '\'"`~&+;,./\\<>_'.includes(t[j] ?? ''))) j++;
      if (j > i + 1) { ajouter(sortie, i, j, 'propriete'); i = j; continue; }
    }
    if (def.ruby && t[i] === '@') {
      let j = i + 1; if (t[j] === '@') j++;
      while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      if (j > i + 1) { ajouter(sortie, i, j, 'propriete'); i = j; continue; }
    }
    if (def.ruby && t[i] === ':' && estIdentDebut(t.charCodeAt(i + 1)) && (i === d0 || ' \t\n([{,=|'.includes(t[i - 1]))) {
      let j = i + 1; while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      ajouter(sortie, i, j, 'constante'); i = j; continue;
    }
    // Décorateurs et annotations : @nom
    if (def.decorateur && t[i] === def.decorateur && estIdentDebut(t.charCodeAt(i + 1))) {
      let j = i + 1; while (j < f0 && (estIdent(t.charCodeAt(j)) || t[j] === '.')) j++;
      ajouter(sortie, i, j, 'attribut'); i = j; continue;
    }
    // Identifiants
    if (estIdentDebut(c)) {
      let j = i + 1;
      while (j < f0 && estIdent(t.charCodeAt(j))) j++;
      if (def.ruby && (t[j] === '?' || t[j] === '!') && t[j + 1] !== '=') j++;
      let mot = t.slice(i, j);
      let k = j; while (k < f0 && (t[k] === ' ' || t[k] === '\t')) k++;
      const suiteParenthese = t[k] === '(';
      let type = null;
      if (avantPoint) type = suiteParenthese ? 'fonction' : 'propriete';
      else if (constante(mot)) type = 'constante';
      else if (motCle(mot)) type = 'motcle';
      else if (def.types.has(mot)) type = 'type';
      else if (def.rust && t[j] === '!' && t[j + 1] !== '=') { type = 'fonction'; j++; mot = t.slice(i, j); }
      else if (suiteParenthese) type = 'fonction';
      else if (def.majusculeType && /^[A-Z]/.test(mot) && /[a-z]/.test(mot)) type = 'type';
      if (type !== null) ajouter(sortie, i, j, type);
      avantPoint = false; i = j; continue;
    }
    const fleche = t[i] === '-' && t[i + 1] === '>';
    avantPoint = t[i] === '.' || (t[i] === ':' && t[i + 1] === ':' && !def.shell && !def.ruby && !def.sql) || (fleche && (def.acces === '->'));
    if (t[i] === ':' && t[i + 1] === ':') { i += 2; continue; }
    if (t[i] === '-' && t[i + 1] === '>') { i += 2; continue; }
    i++;
  }
  return sortie;
}

/** PHP : seul ce qui est entre « <?php » et « ?> » est du code ; le reste est du texte (souvent du HTML). */
function colorerPhp(t, def, d0, f0, sortie) {
  let i = d0;
  while (i < f0) {
    const debut = t.indexOf('<?', i);
    if (debut < 0 || debut >= f0) break;
    let finTag = debut + 2;
    if (t.startsWith('php', finTag)) finTag += 3; else if (t[finTag] === '=') finTag += 1;
    ajouter(sortie, debut, finTag, 'motcle');
    let fin = t.indexOf('?>', finTag);
    if (fin < 0 || fin > f0) fin = f0;
    lexer(t, def, finTag, fin, sortie);
    if (fin < f0) { ajouter(sortie, fin, fin + 2, 'motcle'); i = fin + 2; } else i = f0;
  }
  return sortie;
}

// ----------------------------------------------------------------------------------------- YAML
const RE_CLE_YAML = /^(\s*(?:-\s+)*)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s#'"\-?:,[\]{}&*!|>%@`][^#]*?|-[^\s#:][^#]*?)(\s*):(?=\s|$)/;

/** YAML : commentaires, clés, chaînes, nombres, booléens, ancres, étiquettes, blocs « | » et « > ». */
export function colorerYaml(t, d0 = 0, f0 = t.length, sortie = []) {
  let ls = d0;
  let blocIndent = -1; // indentation de l'en-tête d'un bloc « | » ou « > » en cours
  while (ls < f0) {
    let le = t.indexOf('\n', ls); if (le < 0 || le > f0) le = f0;
    const ligne = t.slice(ls, le);
    const indent = ligne.length - ligne.trimStart().length;
    const vide = ligne.trim() === '';
    if (blocIndent >= 0) {
      if (vide || indent > blocIndent) { if (!vide) ajouter(sortie, ls + indent, le, 'bloc'); ls = le + 1; continue; }
      blocIndent = -1;
    }
    if (vide) { ls = le + 1; continue; }
    if (ligne[indent] === '#') { ajouter(sortie, ls + indent, le, 'commentaire'); ls = le + 1; continue; }
    if (indent === 0 && (ligne.startsWith('---') || ligne.startsWith('...')) && (ligne.length === 3 || /\s/.test(ligne[3]))) {
      ajouter(sortie, ls, ls + 3, 'motcle'); valeursYaml(t, ls + 3, le, sortie); ls = le + 1; continue;
    }
    let pos = ls;
    const m = RE_CLE_YAML.exec(ligne);
    if (m) {
      const prefixe = m[1]; const cle = m[2];
      ajouter(sortie, pos + prefixe.length, pos + prefixe.length + cle.length, 'propriete');
      pos = ls + prefixe.length + cle.length + m[3].length + 1; // après « : »
    } else {
      const tiret = /^(\s*(?:-\s+)+)/.exec(ligne);
      if (tiret) pos = ls + tiret[1].length;
      else pos = ls + indent;
    }
    const reste = valeursYaml(t, pos, le, sortie);
    if (reste === 'bloc') blocIndent = indent;
    ls = le + 1;
  }
  return sortie;
}

/** Les valeurs d'une ligne YAML [a, b). Retourne « bloc » si la ligne ouvre un bloc « | » ou « > ». */
function valeursYaml(t, a, b, sortie) {
  let i = a;
  let derniere = 'rien';
  while (i < b) {
    const c = t[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '#' && (i === a || /\s/.test(t[i - 1]))) { ajouter(sortie, i, b, 'commentaire'); return derniere; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < b) { if (c === '"' && t[j] === '\\') { j += 2; continue; } if (t[j] === c) { if (c === "'" && t[j + 1] === "'") { j += 2; continue; } break; } j++; }
      ajouter(sortie, i, Math.min(j + 1, b), 'chaine');
      // une clé entre guillemets dans un mapping de flux : « "a": 1 »
      i = Math.min(j + 1, b); derniere = 'valeur'; continue;
    }
    if ((c === '|' || c === '>') && /^[|>][+-]?\d?\s*(#.*)?$/.test(t.slice(i, b))) { ajouter(sortie, i, i + 1, 'operateur'); return 'bloc'; }
    if (c === '&' || c === '*') { let j = i + 1; while (j < b && !/[\s,\]}]/.test(t[j])) j++; ajouter(sortie, i, j, 'constante'); i = j; continue; }
    if (c === '!') { let j = i + 1; while (j < b && !/\s/.test(t[j])) j++; ajouter(sortie, i, j, 'attribut'); i = j; continue; }
    if ('[]{},:'.includes(c)) { i++; continue; }
    let j = i;
    while (j < b && !/[,\]}]/.test(t[j]) && !(t[j] === '#' && /\s/.test(t[j - 1] ?? ' ')) && !(t[j] === ':' && (j + 1 >= b || /\s/.test(t[j + 1])))) j++;
    if (j === i) { i++; continue; }
    const mot = t.slice(i, j).trim();
    if (/^(true|false|yes|no|on|off|null|~)$/i.test(mot)) ajouter(sortie, i, i + t.slice(i, j).trimEnd().length, 'constante');
    else if (/^[-+]?(\d[\d_]*)(\.\d+)?([eE][-+]?\d+)?$|^0x[0-9a-fA-F]+$|^0o[0-7]+$|^[-+]?\.(inf|nan)$/i.test(mot)) ajouter(sortie, i, i + t.slice(i, j).trimEnd().length, 'nombre');
    i = Math.max(j, i + 1);
    derniere = 'valeur';
  }
  return derniere;
}

// ----------------------------------------------------------------------------------------- TOML
/** TOML : commentaires, tables, clés, chaînes (dont celles sur plusieurs lignes), nombres, booléens, dates. */
export function colorerToml(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  const fin = f0;
  function valeur(a, b) {
    let j = a;
    while (j < b) {
      const c = t[j];
      if (c === ' ' || c === '\t' || c === ',' || c === '[' || c === ']' || c === '{' || c === '}' || c === '=') { j++; continue; }
      if (c === '#') { ajouter(sortie, j, b, 'commentaire'); return b; }
      if (c === '"' || c === "'") {
        const tr = c.repeat(3);
        if (t.startsWith(tr, j)) {
          let k = t.indexOf(tr, j + 3);
          while (k >= 0 && c === '"' && t[k - 1] === '\\') k = t.indexOf(tr, k + 1);
          const ok = k >= 0 && k < fin;
          const e = ok ? k + 3 + (t[k + 3] === c ? (t[k + 4] === c ? 2 : 1) : 0) : fin;
          ajouter(sortie, j, e, 'chaine', ok ? undefined : 'non-termine');
          return { suite: e };
        }
        let k = j + 1;
        while (k < b) { if (c === '"' && t[k] === '\\') { k += 2; continue; } if (t[k] === c) break; k++; }
        const ok = k < b;
        ajouter(sortie, j, Math.min(k + 1, b), 'chaine', ok ? undefined : 'non-termine');
        j = Math.min(k + 1, b); continue;
      }
      let k = j; while (k < b && !/[\s,\]}#]/.test(t[k])) k++;
      const mot = t.slice(j, k);
      if (/^(true|false)$/.test(mot)) ajouter(sortie, j, k, 'constante');
      else if (/^[-+]?(inf|nan)$/.test(mot) || /^[-+]?\d/.test(mot) || /^\d{4}-\d\d-\d\d/.test(mot)) ajouter(sortie, j, k, 'nombre');
      j = Math.max(k, j + 1);
    }
    return b;
  }
  while (i < fin) {
    let le = t.indexOf('\n', i); if (le < 0 || le > fin) le = fin;
    const ligne = t.slice(i, le);
    const sp = ligne.length - ligne.trimStart().length;
    const premier = ligne[sp];
    if (premier === undefined) { i = le + 1; continue; }
    if (premier === '#') { ajouter(sortie, i + sp, le, 'commentaire'); i = le + 1; continue; }
    if (premier === '[') {
      const m = /^(\s*)(\[\[?[^\]#]*\]\]?)/.exec(ligne);
      if (m) { ajouter(sortie, i + m[1].length, i + m[0].length, 'type'); const reste = i + m[0].length; const suite = /^\s*#.*/.exec(t.slice(reste, le)); if (suite) ajouter(sortie, reste + suite[0].length - suite[0].trimStart().length, le, 'commentaire'); i = le + 1; continue; }
    }
    const eq = (() => { let q = null; for (let k = sp; k < ligne.length; k++) { const c = ligne[k]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '=') return k; else if (c === '#') return -1; } return -1; })();
    if (eq >= 0) {
      const cle = ligne.slice(sp, eq).trimEnd();
      ajouter(sortie, i + sp, i + sp + cle.length, 'propriete');
      const r = valeur(i + eq + 1, le);
      if (typeof r === 'object') { const nl = t.indexOf('\n', r.suite); i = nl < 0 || nl > fin ? fin : nl + 1; continue; }
    }
    i = le + 1;
  }
  return sortie;
}

// ------------------------------------------------------------------------------------------ INI
/** INI, .env, .conf : commentaires « ; » et « # », sections, clés, valeurs. */
export function colorerIni(t, d0 = 0, f0 = t.length, sortie = []) {
  let i = d0;
  while (i < f0) {
    let le = t.indexOf('\n', i); if (le < 0 || le > f0) le = f0;
    const ligne = t.slice(i, le);
    const sp = ligne.length - ligne.trimStart().length;
    const premier = ligne[sp];
    if (premier === undefined) { i = le + 1; continue; }
    if (premier === ';' || premier === '#') { ajouter(sortie, i + sp, le, 'commentaire'); i = le + 1; continue; }
    if (premier === '[') {
      const k = ligne.indexOf(']');
      const ok = k >= 0;
      ajouter(sortie, i + sp, i + (ok ? k + 1 : ligne.trimEnd().length), 'type', ok ? undefined : 'non-termine');
      i = le + 1; continue;
    }
    const m = /^(\s*(?:export\s+)?)([^=:#;\s][^=:]*?)(\s*)([=:])/.exec(ligne);
    if (m) {
      const debutCle = i + m[1].length;
      ajouter(sortie, debutCle, debutCle + m[2].length, 'propriete');
      let j = i + m[0].length;
      while (j < le && (t[j] === ' ' || t[j] === '\t')) j++;
      if (t[j] === '"' || t[j] === "'") {
        const q = t[j]; const k = t.indexOf(q, j + 1);
        const ok = k >= 0 && k < le;
        ajouter(sortie, j, ok ? k + 1 : le, 'chaine', ok ? undefined : 'non-termine');
      } else {
        const mot = t.slice(j, le).trim();
        if (/^(true|false|yes|no|on|off)$/i.test(mot)) ajouter(sortie, j, j + mot.length, 'constante');
        else if (/^[-+]?\d+(\.\d+)?$/.test(mot)) ajouter(sortie, j, j + mot.length, 'nombre');
      }
    }
    i = le + 1;
  }
  return sortie;
}

