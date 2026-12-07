// Lecture fidèle des fichiers : le terminal lit les octets TELS QUELS comme bash (BOM et fins de ligne \r\n gardés), `\r` n'est pas un blanc
// pour le lexeur, `sed` connaît \r \f \v, `$(< fichier)` lit un fichier. Décision du propriétaire (7 décembre 2026) : « fidèle à bash ».
// tests/shell-fichiers-fideles-cas.json : { src, sortie, code } relevés avec `bash -c` en locale C.UTF-8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalFr } from '../js/textes-terminal-fr.js';
import { decoder, decoderBrut } from '../js/texte.js';

const cas = JSON.parse(readFileSync(new URL('./shell-fichiers-fideles-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalFr, racine: '/p', couleurs: false });
  return { sh, disque: d, lancer: (l) => sh.executer(l) };
}
const sortie = (r) => r.segments.filter((s) => s.flux === 'sortie').map((s) => s.texte).join('');

cas.forEach((c, i) => {
  test(`fichiers fidèles : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(sortie(r), c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('fichiers fidèles : decoderBrut garde le texte exact, decoder (éditeur) normalise toujours', () => {
  const octets = new TextEncoder().encode('﻿a\r\nb\rc\n');
  assert.equal(decoderBrut(octets).texte, '﻿a\r\nb\rc\n');
  const ed = decoder(octets);
  assert.equal(ed.texte, 'a\nb\nc\n', 'l\'éditeur n\'a pas changé : BOM retiré, fins de ligne normalisées');
  assert.equal(ed.bom, true);
  assert.equal(decoderBrut(Uint8Array.of(97, 0, 98)).binaire, true, 'un octet nul : binaire');
  assert.equal(decoderBrut(Uint8Array.of(0xff, 0xfe)).raison, 'encodage', 'UTF-8 invalide : refusé comme avant');
  assert.equal(decoderBrut(new Uint8Array(20), 10).raison, 'trop-gros');
});

test('fichiers fidèles : le terminal ne modifie jamais le fichier qu\'il lit ou auquel il ajoute', async () => {
  const m = await monde();
  await m.lancer("printf '\\xef\\xbb\\xbfa\\r\\n' > f");
  await m.lancer('cat f; wc f; grep a f; sort f; x=$(< f); cat < f > /dev/null');
  assert.deepEqual([...m.disque.lire('/p/f')], [0xef, 0xbb, 0xbf, 97, 13, 10]);
  await m.lancer('echo b >> f');
  assert.deepEqual([...m.disque.lire('/p/f')], [0xef, 0xbb, 0xbf, 97, 13, 10, 98, 10], '>> garde le BOM et le \\r\\n');
  m.sh.fermer();
});

test('fichiers fidèles : un script avec fins de ligne Windows donne « hi^M » comme bash (le \\r fait partie du mot)', async () => {
  const m = await monde();
  const r = await m.lancer("printf 'echo hi\\r\\n' > s.sh; source s.sh | cat -A");
  assert.equal(sortie(r), 'hi^M$\n');
  m.sh.fermer();
});
