// wc : options -l -w -c -m -L, noms longs, --total, caractères UTF-8, largeur des colonnes, comparés au VRAI GNU wc 9.12.
// tests/shell-wc-cas.json : { src, sortie, code } relevés avec `bash -c` (sortie standard et code de retour, locale C.UTF-8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { analyserOptionsWc, compterTexte, largeurColonnes } from '../js/shell-wc.js';
import { largeurPointDeCode, estEspaceWc } from '../js/shell-largeur.js';

const cas = JSON.parse(readFileSync(new URL('./shell-wc-cas.json', import.meta.url), 'utf8'));
async function monde(textes = terminalFr) {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes, racine: '/p', couleurs: false });
  return { sh, disque: d, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');
const erreur = (r) => r.segments.filter((s) => s.flux === 'erreur').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`wc : identique au vrai wc (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('wc : lecture des options (groupées, longues, abréviations, --total, --, -)', () => {
  assert.deepEqual(analyserOptionsWc([]).colonnes, ['l', 'w', 'c']);
  assert.deepEqual(analyserOptionsWc(['-cmlwL']).colonnes, ['l', 'w', 'm', 'c', 'L'], 'toujours dans l\'ordre de GNU wc');
  assert.deepEqual(analyserOptionsWc(['--max', '-l']).colonnes, ['l', 'L']);
  assert.deepEqual(analyserOptionsWc(['--ch']).colonnes, ['m']);
  assert.equal(analyserOptionsWc(['--m']).colonnes[0], 'L', '--m est l\'abréviation de --max-line-length');
  assert.equal(analyserOptionsWc(['--total=only']).total, 'only');
  assert.equal(analyserOptionsWc(['--total', 'never']).total, 'never');
  assert.equal(analyserOptionsWc(['--tot=always']).total, 'always');
  assert.deepEqual(analyserOptionsWc(['-l', 'a', '-', '--', '-w']).fichiers, ['a', '-', '-w']);
  assert.equal(analyserOptionsWc(['-z']).erreur, '-z');
  assert.equal(analyserOptionsWc(['--foo']).erreur, '--foo');
  assert.equal(analyserOptionsWc(['--lines=3']).erreur, '--lines=3');
  assert.equal(analyserOptionsWc(['--total=zz']).erreur, '--total=zz');
  assert.equal(analyserOptionsWc(['--total']).erreur, '--total=');
  assert.equal(analyserOptionsWc(['-5']).erreur, '-5');
});

test('wc : comptage direct (lignes, mots, caractères, octets, largeur)', () => {
  assert.deepEqual(compterTexte('a b\nc\n'), { l: 2, w: 3, m: 6, c: 6, L: 3 });
  assert.deepEqual(compterTexte(''), { l: 0, w: 0, m: 0, c: 0, L: 0 });
  assert.deepEqual(compterTexte('é€\n'), { l: 1, w: 1, m: 3, c: 6, L: 2 }, 'caractères ≠ octets');
  assert.equal(compterTexte('日本\n').L, 4, 'les idéogrammes occupent deux colonnes');
  assert.equal(compterTexte('é\n').L, 1, 'un accent combinant ne prend pas de place');
  assert.equal(compterTexte('ab\tc\n').L, 9, 'la tabulation va à la colonne multiple de 8');
  assert.equal(compterTexte('abc\rde').L, 3, 'un retour chariot repart de la colonne 0 sans perdre le maximum');
  assert.equal(compterTexte('a b').w, 2, 'l\'espace insécable sépare les mots pour wc');
  assert.equal(compterTexte('a​b').w, 1, 'l\'espace de largeur nulle ne les sépare pas');
  assert.equal(compterTexte('\x01').w, 1, 'un caractère de contrôle fait partie d\'un mot');
  assert.equal(compterTexte('x', 99).c, 99, 'octets donnés par l\'appelant');
});

test('wc : tables de largeur et d\'espaces', () => {
  assert.equal(largeurPointDeCode(0x41), 1);
  assert.equal(largeurPointDeCode(0x4e2d), 2);
  assert.equal(largeurPointDeCode(0x1f600), 2);
  assert.equal(largeurPointDeCode(0x301), 0);
  assert.equal(largeurPointDeCode(0x7f), 0);
  assert.equal(estEspaceWc(0x3000), true);
  assert.equal(estEspaceWc(0x85), false);
  assert.equal(estEspaceWc(0xfeff), false);
});

test('wc : largeur des colonnes (1, 7 pour un tube, chiffres de la taille totale)', () => {
  assert.equal(largeurColonnes(1, [{ taille: null }]), 1);
  assert.equal(largeurColonnes(3, [{ taille: null }]), 7);
  assert.equal(largeurColonnes(3, [{ taille: 6 }]), 1);
  assert.equal(largeurColonnes(3, [{ taille: 600 }, { taille: 500 }]), 4);
  assert.equal(largeurColonnes(3, [{ taille: 1234567 }, { taille: null }]), 7);
  assert.equal(largeurColonnes(3, [{ taille: 123456789 }, { taille: null }]), 9);
  assert.equal(largeurColonnes(3, [{ taille: 6 }, { taille: undefined }]), 1, 'un fichier introuvable est ignoré');
});

test('wc : option invalide → message dans la langue, code 1, rien sur la sortie', async () => {
  const fr = await monde(terminalFr);
  const r1 = await fr.lancer('printf "a\\n" | wc -z');
  assert.equal(r1.code, 1);
  assert.equal(sortie(r1), '');
  assert.match(erreur(r1), /wc : option invalide -- 'z'/);
  const en = await monde(terminalEn);
  const r2 = await en.lancer('printf "a\\n" | wc --foo');
  assert.equal(r2.code, 1);
  assert.match(erreur(r2), /wc: unrecognized option '--foo'/);
  fr.sh.fermer(); en.sh.fermer();
});

test('wc : un fichier introuvable ou un dossier n\'empêche pas les autres, code 1, total compté', async () => {
  const m = await monde();
  await m.lancer('printf "a b\\n" > f1; mkdir d');
  const r = await m.lancer('wc f1 absent d');
  assert.equal(r.code, 1);
  assert.equal(sortie(r), '      1       2       4 f1\n      0       0       0 d\n      1       2       4 total\n');
  assert.match(erreur(r), /absent/);
  assert.match(erreur(r), /d/);
  m.sh.fermer();
});

test('wc : un fichier avec BOM et des accents : les caractères sont comptés, le fichier n\'est jamais modifié', async () => {
  const m = await monde();
  await m.lancer("printf '\\xef\\xbb\\xbfcaf\\xc3\\xa9 \\xe6\\x97\\xa5\\n' > f");
  const avant = [...m.disque.lire('/p/f')];
  assert.equal(avant.length, 13);
  const r = await m.lancer('wc -mcL f');
  assert.equal(sortie(r), ' 8 13  7 f\n', 'valeurs relevées avec le vrai wc : le BOM est un caractère de largeur 0');
  assert.deepEqual([...m.disque.lire('/p/f')], avant);
  m.sh.fermer();
});

test('wc : l\'aide donne les options dans les deux langues', () => {
  assert.match(terminalFr.aide.commandes.wc, /-lwcmL/);
  assert.match(terminalEn.aide.commandes.wc, /-lwcmL/);
});
