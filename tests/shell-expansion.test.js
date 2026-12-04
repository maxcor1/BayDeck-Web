// ${v@Q} et les autres transformations, ${!préfixe*}, le « & » de ${v/motif/&}, « ;& » et « ;;& » dans case, printf %q et %(…)T :
// cas relevés avec le VRAI bash 5.3 (LC_ALL=C.UTF-8, TZ=UTC) : { src, sortie, code }, plus des tests propres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Disque } from '../js/disque.js';
import { creerShell } from '../js/shell.js';
import { terminalEn } from '../js/textes-terminal-en.js';
import { formaterPrintf, citerBarre, citerSimple } from '../js/shell-texte.js';

process.env.TZ = 'UTC'; // %(…)T et date : les cas ont été relevés en temps universel
const cas = JSON.parse(readFileSync(new URL('./shell-expansion-cas.json', import.meta.url), 'utf8'));
async function monde() {
  const d = new Disque(); await d.creerDossier('/p');
  const sh = creerShell({ disque: d, textes: terminalEn, racine: '/p', couleurs: false });
  return { d, sh, lancer: (l, o) => sh.executer(l, o) };
}

cas.forEach((c, i) => {
  test(`expansions : identique à bash (${i + 1}) ${c.src.slice(0, 70).replace(/\n/g, ' ')}`, async () => {
    const m = await monde();
    const r = await m.lancer(c.src);
    m.sh.fermer();
    assert.equal(r.sortie, c.sortie);
    assert.equal(r.code, c.code);
  });
});

test('citation : %q et @Q suivent bash (barres obliques, $\'…\' pour les caractères de contrôle, vide)', () => {
  assert.equal(citerBarre('a b'), 'a\\ b');
  assert.equal(citerBarre(''), "''");
  assert.equal(citerBarre('~x'), '\\~x');
  assert.equal(citerBarre('a~'), 'a~');
  assert.equal(citerBarre('a\nb'), "$'a\\nb'");
  assert.equal(citerBarre('\u001b'), "$'\\E'");
  assert.equal(citerSimple("it's"), "'it'\\''s'");
  assert.equal(citerSimple('a\tb'), "$'a\\tb'");
  assert.equal(citerSimple(''), "''");
});

test('printf %(…)T : une date fixe, « -1 » ou rien pour maintenant', () => {
  assert.equal(formaterPrintf('%(%Y-%m-%d %H:%M:%S)T', ['86400']), '1970-01-02 00:00:00');
  assert.equal(formaterPrintf('%(%s)T', ['-1'], { maintenant: () => new Date(5000) }), '5');
  assert.equal(formaterPrintf('%(%s)T', [], { maintenant: () => new Date(7000) }), '7');
  assert.equal(formaterPrintf('[%6(%Y)T]', ['0']), '[  1970]');
});

test('${v@P} : \\u \\h \\w \\W viennent des variables USER, HOSTNAME et HOME du shell, \\$ et \\\\ comme bash', async () => {
  const m = await monde();
  const r = await m.lancer('USER=bob; HOSTNAME=pc.exemple.fr; p=\'\\u@\\h:\\w\\$ \'; echo "${p@P}"; mkdir -p d/e; cd d/e; q=\'\\w \\W\'; echo "${q@P}"; HOME=/ ; cd /; echo "${q@P}"');
  m.sh.fermer();
  assert.equal(r.sortie, 'bob@pc:~$ \n~/d/e e\n/ /\n');
});

test('BASHPID : un sous-shell a son propre numéro, « $$ » reste celui du shell principal', async () => {
  const m = await monde();
  const r = await m.lancer('a=$BASHPID; b=$(echo $BASHPID); [ "$a" = "$$" ] && echo egal; [ "$a" != "$b" ] && echo different; (echo $$) ; echo "$BASHPID" | cat');
  m.sh.fermer();
  const l = r.sortie.trim().split('\n');
  assert.deepEqual(l.slice(0, 3), ['egal', 'different', '1000']);
  assert.notEqual(l[3], '1000');
});

test('${v@X} inconnu : erreur de syntaxe claire, rien n\'est exécuté', async () => {
  const m = await monde();
  const r = await m.lancer('echo avant; echo ${v@X}');
  m.sh.fermer();
  assert.equal(r.sortie, '');
  assert.match(r.erreur, /bad substitution: \$\{v@X\}/);
});
