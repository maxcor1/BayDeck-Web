// Le texte d'une fonction comme bash l'écrit (« declare -f f », « type f », « set ») : on reconstruit la forme normalisée de bash (print_cmd.c) à partir de
// l'arbre : retraits de 4 espaces, « ; » entre les commandes, « elif » devenu « else if », « for … ; do » sur deux lignes… Les mots gardent leur écriture d'origine.

import { decoderAnsiC } from './shell-analyse.js';

const RETRAIT = 4;
const blancs = (n) => ' '.repeat(n);

/** Les « $'…' » hors guillemets sont réécrits par leur valeur entre apostrophes (« $'a\tb' » → 'a<tabulation>b') ; le reste est gardé tel quel. */
function mot(texte) {
  let sortie = ''; let i = 0; let q = '';
  while (i < texte.length) {
    const c = texte[i];
    if (q === '' && c === '\\') { sortie += texte.slice(i, i + 2); i += 2; continue; }
    if (q === '"' && c === '\\') { sortie += texte.slice(i, i + 2); i += 2; continue; }
    if (q === '' && c === '$' && texte[i + 1] === "'") {
      let j = i + 2; while (j < texte.length && texte[j] !== "'") j += texte[j] === '\\' ? 2 : 1;
      sortie += `'${decoderAnsiC(texte.slice(i + 2, j)).replace(/'/g, "'\\''")}'`; i = j + 1; continue;
    }
    if (q === '' && (c === "'" || c === '"')) q = c; else if (q === c) q = '';
    sortie += c; i++;
  }
  return sortie;
}

export function deparserFonction(nom, corps, { imbriquee = false } = {}) {
  let tampon = ''; let apresHeredoc = false; let avecDocument = false; let retrait = 0; let sauterRetrait = 0; let dansFonction = true;
  const ecrire = (s) => { tampon += s; };
  const indenter = () => { tampon += blancs(retrait); };
  const nouvelleLigne = (s = '') => { tampon += `\n${blancs(retrait)}${s}`; };
  const pointVirgule = () => { if (tampon.endsWith('&') || tampon.endsWith('\n')) return; tampon += ';'; };

  /** Une commande simple. Avec un « << » : le texte contient déjà le corps du document, qui suit la ligne (bash omet alors le « ; » suivant). */
  function simple(n) {
    const texte = mot(n.texte);
    ecrire(texte);
    if (texte.endsWith('\n')) apresHeredoc = true;
  }

  function commande(n) {
    if (n.t !== 'seq') { if (sauterRetrait > 0) sauterRetrait--; else indenter(); } // une liste ne retire rien elle-même : c'est sa première commande
    switch (n.t) {
      case 'simple': simple(n); break;
      case 'seq': sequence(n); break;
      case 'fond': commandeSansRetrait(n.cmd); ecrire(' &'); break;
      case 'coproc': ecrire(n.nom === null ? 'coproc ' : `coproc ${n.nom} `); commandeSansRetrait(n.cmd); break;
      case 'et': case 'ou': commandeSansRetrait(n.g); ecrire(n.t === 'et' ? ' && ' : ' || '); commandeSansRetrait(n.d); break;
      case 'pipe': {
        if (n.temps) ecrire(n.temps.posix ? 'time -p ' : 'time ');
        if (n.nie) ecrire('! ');
        n.cmds.forEach((c, k) => {
          if (k > 0) ecrire(avecDocument ? '  ' : ' | ');
          avecDocument = false;
          const debut = tampon.length; commandeSansRetrait(c);
          if (k + 1 < n.cmds.length && tampon.endsWith('\n')) { // un document ici : le « | » se place avant son corps
            const m = /<<-?\s*\S+\n/.exec(tampon.slice(debut));
            if (m) { const fin = debut + m.index + m[0].length - 1; tampon = `${tampon.slice(0, fin)} |${tampon.slice(fin)}`; avecDocument = true; }
          }
        });
        break;
      }
      case 'arith': ecrire(n.texte); break;
      case 'cond': ecrire(n.texte); break;
      case 'groupe': groupe(n); break;
      case 'sous': ecrire('( '); sauterRetrait++; commande(n.corps); ecrire(' )'); break;
      case 'si': si(n); break;
      case 'tantque': tantque(n); break;
      case 'pour': case 'select': pour(n); break;
      case 'pourArith': pourArith(n); break;
      case 'cas': cas(n); break;
      case 'fonction': fonction(n); break;
      default: throw new Error(`deparse : ${n.t}`);
    }
    if (n.redirs && n.redirs.length > 0 && !['simple', 'seq', 'fond', 'et', 'ou', 'pipe', 'fonction'].includes(n.t)) ecrire(` ${n.redirs.map((r) => r.texte).join(' ')}`);
  }
  const commandeSansRetrait = (n) => { sauterRetrait++; commande(n); };
  /** Les commandes d'une liste, séparées par « ; » + retour à la ligne (dans une fonction) ; « & » garde la ligne. */
  function sequence(s) {
    s.cmds.forEach((c, k) => {
      if (k > 0) {
        const precedent = s.cmds[k - 1];
        if (precedent.t === 'fond') ecrire(' ');
        else {
          if (tampon.endsWith('\n')) { /* le « ; » est omis après un document ici */ } else if (apresHeredoc) apresHeredoc = false; else ecrire(';');
          ecrire('\n');
        }
        if (precedent.t === 'fond') sauterRetrait++;
      }
      commande(c);
    });
  }
  function groupe(n) {
    ecrire('{ '); if (!dansFonction) sauterRetrait++; else { ecrire('\n'); retrait += RETRAIT; }
    commande(n.corps);
    if (dansFonction) { ecrire('\n'); retrait -= RETRAIT; indenter(); } else { pointVirgule(); ecrire(' '); }
    ecrire('}');
  }
  function si(n) {
    // « elif » est lu comme un « if » dans le « else » : bash le réécrit ainsi
    const ecrireBranche = (k) => {
      ecrire('if '); sauterRetrait++; commande(n.branches[k].cond); pointVirgule(); ecrire(' then\n');
      retrait += RETRAIT; commande(n.branches[k].corps); retrait -= RETRAIT;
      if (k + 1 < n.branches.length || n.sinon) {
        pointVirgule(); nouvelleLigne('else\n'); retrait += RETRAIT;
        if (k + 1 < n.branches.length) { indenter(); ecrireBranche(k + 1); } else commande(n.sinon);
        retrait -= RETRAIT;
      }
      pointVirgule(); nouvelleLigne('fi');
    };
    ecrireBranche(0);
  }
  function tantque(n) {
    ecrire(n.jusqua ? 'until ' : 'while '); sauterRetrait++; commande(n.cond); pointVirgule(); ecrire(' do\n');
    retrait += RETRAIT; commande(n.corps); retrait -= RETRAIT; pointVirgule(); nouvelleLigne('done');
  }
  function pour(n) {
    ecrire(mot(n.mots !== null && n.mots.length === 0 ? `${n.texte.trimEnd()} ` : n.texte)); ecrire(';\n'); indenter(); ecrire('do\n');
    retrait += RETRAIT; commande(n.corps); retrait -= RETRAIT; pointVirgule(); nouvelleLigne('done');
  }
  function pourArith(n) {
    const part = (x) => (x.trim() === '' ? '1' : x.trim()); // une partie vide vaut 1
    ecrire(`for ((${n.init.trim() === '' ? '1' : n.init.trim()}; ${part(n.cond)}; ${part(n.pas)}))\n`); indenter(); ecrire('do\n');
    retrait += RETRAIT; commande(n.corps); retrait -= RETRAIT; pointVirgule(); nouvelleLigne('done');
  }
  function cas(n) {
    ecrire(n.texte); retrait += RETRAIT;
    for (const b of n.branches) {
      nouvelleLigne(`${b.motifsBruts.join(' | ')})\n`);
      retrait += RETRAIT; if (b.corps.cmds.length > 0) commande(b.corps); retrait -= RETRAIT;
      nouvelleLigne(b.fin);
    }
    retrait -= RETRAIT; nouvelleLigne('esac');
  }
  function fonction(n) {
    ecrire(`function ${n.nom} () \n`); indenter();
    corpsDeFonction(n.corps);
  }
  function corpsDeFonction(c) {
    if (c.t === 'groupe') { groupe({ ...c, redirs: [] }); if (c.redirs.length > 0) ecrire(` ${c.redirs.map((r) => r.texte).join(' ')}`); } else groupe({ t: 'groupe', corps: { t: 'seq', cmds: [c] }, redirs: [] });
  }

  if (imbriquee) { fonction({ nom, corps }); return tampon; }
  ecrire(`${nom} () \n`); corpsDeFonction(corps);
  return tampon;
}
