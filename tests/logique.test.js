// Tests de la logique pure : `node --test tests/`
import test from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, THEME_PAR_DEFAUT, trouverTheme, contraste, mix } from '../js/themes.js';
import { DISPOSITIONS, FENETRES, etatDeDisposition, trouverDisposition } from '../js/layouts.js';
import {
  aimanterDeplacement, aimanterRedimension, garderDedans, redimensionner, TAILLE_MINI,
} from '../js/snap.js';
import { assainir, charger, enregistrer, reglagesParDefaut, CLE } from '../js/store.js';

const LIMITES = { w: 1000, h: 600 };

test('il y a trois thèmes, Menthe par défaut, un seul clair', () => {
  assert.deepEqual(THEMES.map((t) => t.id), ['menthe', 'minuit', 'clair']);
  assert.equal(THEME_PAR_DEFAUT, 'menthe');
  assert.equal(THEMES.filter((t) => !t.sombre).length, 1);
  assert.equal(trouverTheme('inconnu').id, 'menthe');
});

test('le texte reste lisible sur chaque fond (contraste WCAG AA : 4,5)', () => {
  for (const t of THEMES) {
    const c = t.couleurs;
    for (const fond of ['fond', 'panneau', 'surface', 'releve']) {
      assert.ok(contraste(c.texte, c[fond]) >= 4.5, `${t.id} : texte sur ${fond}`);
    }
    assert.ok(contraste(c.discret, c.panneau) >= 4.5, `${t.id} : texte discret sur panneau`);
    assert.ok(contraste(c.accent, c.panneau) >= 3, `${t.id} : accent sur panneau (≥ 3 : éléments d'interface)`);
  }
});

test('mix mélange deux couleurs', () => {
  assert.deepEqual(mix([0, 0, 0], [100, 200, 50], 0.5), [50, 100, 25]);
  assert.deepEqual(mix([10, 20, 30], [90, 90, 90], 0), [10, 20, 30]);
});

test('chaque disposition décrit les six fenêtres, dans [0, 1]', () => {
  assert.equal(DISPOSITIONS.length, 5);
  for (const d of DISPOSITIONS) {
    const etat = etatDeDisposition(d.id);
    assert.deepEqual(Object.keys(etat).sort(), [...FENETRES].sort(), d.id);
    for (const [nom, f] of Object.entries(etat)) {
      const [x, y, w, h] = f.rect;
      assert.ok(x >= 0 && y >= 0 && w >= 0 && h >= 0, `${d.id}/${nom} négatif`);
      assert.ok(x + w <= 1.0001 && y + h <= 1.0001, `${d.id}/${nom} déborde`);
      if (f.visible) assert.ok(w > 0.1 && h > 0.1, `${d.id}/${nom} visible mais minuscule`);
    }
  }
});

test('dans une disposition, les fenêtres visibles ne se chevauchent pas', () => {
  for (const d of DISPOSITIONS) {
    const visibles = Object.entries(etatDeDisposition(d.id)).filter(([, f]) => f.visible);
    for (let i = 0; i < visibles.length; i++) {
      for (let j = i + 1; j < visibles.length; j++) {
        const [, a] = visibles[i];
        const [, b] = visibles[j];
        const e = 1e-6;
        const separe =
          a.rect[0] + a.rect[2] <= b.rect[0] + e || b.rect[0] + b.rect[2] <= a.rect[0] + e ||
          a.rect[1] + a.rect[3] <= b.rect[1] + e || b.rect[1] + b.rect[3] <= a.rect[1] + e;
        assert.ok(separe, `${d.id} : ${visibles[i][0]} et ${visibles[j][0]} se chevauchent`);
      }
    }
  }
});

test('etatDeDisposition renvoie des copies et retombe sur « Par défaut »', () => {
  const a = etatDeDisposition('defaut');
  a.editeur.rect[0] = 0.9;
  assert.notEqual(etatDeDisposition('defaut').editeur.rect[0], 0.9);
  assert.equal(trouverDisposition('xxx').id, 'defaut');
});

test("l'aimantation colle un bord proche d'un bord de l'espace", () => {
  const r = aimanterDeplacement({ x: 6, y: 4, w: 200, h: 100 }, LIMITES, []);
  assert.deepEqual(r, { x: 0, y: 0, w: 200, h: 100 });
  const droite = aimanterDeplacement({ x: 795, y: 300, w: 200, h: 100 }, LIMITES, []);
  assert.equal(droite.x, 800); // bord droit (995) collé à 1000
});

test("l'aimantation colle sur une autre fenêtre mais pas au-delà du seuil", () => {
  const autre = { x: 300, y: 100, w: 200, h: 200 };
  assert.equal(aimanterDeplacement({ x: 505, y: 50, w: 100, h: 50 }, LIMITES, [autre]).x, 500);
  assert.equal(aimanterDeplacement({ x: 530, y: 50, w: 100, h: 50 }, LIMITES, [autre]).x, 530);
});

test('le redimensionnement colle seulement les bords qui bougent', () => {
  const r = { x: 100, y: 100, w: 300, h: 200 };
  const sortie = aimanterRedimension(
    { x: 100, y: 100, w: 395, h: 200 }, { droite: true }, LIMITES, [{ x: 500, y: 0, w: 100, h: 100 }],
  );
  assert.equal(sortie.x + sortie.w, 500);
  assert.equal(sortie.x, r.x);
  assert.equal(sortie.y, r.y);
});

test('garderDedans ramène une fenêtre dans l’espace', () => {
  assert.deepEqual(garderDedans({ x: -50, y: 900, w: 300, h: 200 }, LIMITES), { x: 0, y: 400, w: 300, h: 200 });
  assert.equal(garderDedans({ x: 0, y: 0, w: 5000, h: 5000 }, LIMITES).w, 1000);
});

test('redimensionner respecte la taille minimale et les limites', () => {
  const d = { x: 100, y: 100, w: 300, h: 200 };
  const petit = redimensionner(d, { droite: true, bas: true }, -1000, -1000, LIMITES);
  assert.equal(petit.w, TAILLE_MINI.w);
  assert.equal(petit.h, TAILLE_MINI.h);
  const gauche = redimensionner(d, { gauche: true }, 1000, 0, LIMITES);
  assert.equal(gauche.x + gauche.w, 400, 'le bord opposé ne bouge pas');
  assert.equal(gauche.w, TAILLE_MINI.w);
  const grand = redimensionner(d, { droite: true, bas: true }, 5000, 5000, LIMITES);
  assert.deepEqual([grand.x + grand.w, grand.y + grand.h], [1000, 600]);
  const hautGauche = redimensionner(d, { gauche: true, haut: true }, -5000, -5000, LIMITES);
  assert.deepEqual([hautGauche.x, hautGauche.y], [0, 0]);
});

test('assainir écarte les valeurs invalides et garde les valables', () => {
  assert.deepEqual(assainir(null), reglagesParDefaut());
  assert.deepEqual(assainir('texte'), reglagesParDefaut());
  const s = assainir({
    theme: 'minuit', disposition: 'nexiste-pas', aimantation: 'oui', bordures: false,
    fenetres: {
      editeur: { rect: [0.1, 0.1, 0.5, 0.5], visible: false },
      terminal: { rect: [0.5, 0.5, 0.9, 0.9], visible: true }, // déborde : refusé
      apercu: { rect: ['a', 0, 0, 0], visible: true },
    },
  });
  assert.equal(s.theme, 'minuit');
  assert.equal(s.disposition, 'defaut');
  assert.equal(s.aimantation, true);
  assert.equal(s.bordures, false);
  assert.deepEqual(s.fenetres.editeur, { rect: [0.1, 0.1, 0.5, 0.5], visible: false });
  assert.deepEqual(s.fenetres.terminal, reglagesParDefaut().fenetres.terminal);
  assert.deepEqual(s.fenetres.apercu, reglagesParDefaut().fenetres.apercu);
});

test("le stockage absent ou qui refuse n'empêche rien", () => {
  assert.deepEqual(charger(undefined), reglagesParDefaut());
  const casse = { getItem() { throw new Error('refusé'); }, setItem() { throw new Error('plein'); } };
  assert.deepEqual(charger(casse), reglagesParDefaut());
  assert.equal(enregistrer(reglagesParDefaut(), casse), false);
  const illisible = { getItem: () => '{pas du json' };
  assert.deepEqual(charger(illisible), reglagesParDefaut());
});

test('enregistrer puis charger redonne les mêmes réglages', () => {
  const memoire = new Map();
  const stockage = { getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v) };
  const r = reglagesParDefaut();
  r.theme = 'clair';
  r.fenetres.editeur.rect = [0.2, 0.1, 0.4, 0.5];
  assert.equal(enregistrer(r, stockage), true);
  assert.ok(memoire.has(CLE));
  assert.deepEqual(charger(stockage), r);
});

test('les couleurs de la coloration syntaxique restent lisibles sur le fond de l’éditeur (contraste WCAG ≥ 3)', () => {
  // Les mêmes couleurs que css/style.css (.t-…) : { jeton: couleur du thème }.
  const usages = { commentaire: 'discret', chaine: 'jaune', nombre: 'accent', motcle: 'attribut', fonction: 'fonction', type: 'type', constante: 'bleu', propriete: 'bleu', balise: 'danger', attribut: 'fonction', interpolation: 'attribut', regex: 'fonction', titre: 'accent', code: 'jaune', lien: 'bleu', citation: 'discret' };
  for (const t of THEMES) {
    for (const [jeton, couleur] of Object.entries(usages)) {
      for (const fond of ['panneau', 'fond']) {
        assert.ok(contraste(t.couleurs[couleur], t.couleurs[fond]) >= 3, `${t.id} : « ${jeton} » (${couleur}) sur ${fond} : ${contraste(t.couleurs[couleur], t.couleurs[fond]).toFixed(2)}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------- réglages de l'éditeur
import {
  diagnosticsDe, aDiagnosticsProjet, definirDiagnosticsProjet, definirProjet, renommerProjetReglages,
} from '../js/store.js';

test('réglages de l’éditeur : manuel par défaut ; indicateurs : soulignement coupé, marge et liste allumées', () => {
  const r = reglagesParDefaut();
  assert.equal(r.editeur.enregistrement, 'manuel');
  assert.deepEqual(r.diagnostics, { soulignement: false, marge: true, liste: true, avertissements: true });
});

test('assainir : enregistrement et indicateurs invalides sont écartés', () => {
  assert.equal(assainir({ editeur: { enregistrement: 'auto' } }).editeur.enregistrement, 'auto');
  assert.equal(assainir({ editeur: { enregistrement: 'focus' } }).editeur.enregistrement, 'focus');
  assert.equal(assainir({ editeur: { enregistrement: 'tout-le-temps' } }).editeur.enregistrement, 'manuel');
  assert.equal(assainir({ editeur: 'auto' }).editeur.enregistrement, 'manuel');
  const d = assainir({ diagnostics: { marge: false, liste: 'oui', soulignement: true, inconnu: true } }).diagnostics;
  assert.deepEqual(d, { soulignement: true, marge: false, liste: true, avertissements: true });
});

test('indicateurs par projet : le projet a les siens ou suit ceux de l’application', () => {
  const r = reglagesParDefaut();
  definirProjet(r, 'a', 10);
  assert.equal(aDiagnosticsProjet(r, 'a'), false);
  assert.equal(diagnosticsDe(r, 'a'), r.diagnostics);
  definirDiagnosticsProjet(r, 'a', { ...r.diagnostics, soulignement: true });
  assert.equal(aDiagnosticsProjet(r, 'a'), true);
  assert.equal(diagnosticsDe(r, 'a').soulignement, true);
  assert.equal(r.diagnostics.soulignement, false, 'l’application n’est pas touchée');
  assert.equal(diagnosticsDe(r, 'inconnu'), r.diagnostics);
  assert.equal(diagnosticsDe(r, null), r.diagnostics);
  definirProjet(r, 'a', 99); // rouvrir le projet change la date, pas ses réglages
  assert.equal(r.projets.a.ouvert, 99);
  assert.equal(diagnosticsDe(r, 'a').soulignement, true);
  renommerProjetReglages(r, 'a', 'b');
  assert.equal(diagnosticsDe(r, 'b').soulignement, true);
  assert.equal(Object.hasOwn(r.projets, 'a'), false);
  definirDiagnosticsProjet(r, 'b', null);
  assert.equal(aDiagnosticsProjet(r, 'b'), false);
});

test('indicateurs par projet : survivent à l’enregistrement et au chargement, même pour __proto__', () => {
  const r = reglagesParDefaut();
  definirProjet(r, '__proto__', 5);
  definirDiagnosticsProjet(r, '__proto__', { ...r.diagnostics, marge: false });
  const relu = assainir(JSON.parse(JSON.stringify(r)));
  assert.equal(diagnosticsDe(relu, '__proto__').marge, false);
  assert.equal(Object.getPrototypeOf(relu.projets) === Object.prototype, true);
  assert.equal(relu.diagnostics.marge, true);
});

test('explorateur : fichiers cachés et dossiers dépliés (réglages assainis, gardés au renommage et à la réouverture)', async () => {
  const { definirProjet, definirDeplies, renommerProjetReglages } = await import('../js/store.js');
  const r = reglagesParDefaut();
  assert.equal(r.explorateur.caches, true);
  assert.equal(assainir({ explorateur: { caches: false } }).explorateur.caches, false);
  assert.equal(assainir({ explorateur: { caches: 'non' } }).explorateur.caches, true);
  definirDeplies(r, 'site', ['src', 'src/js', 'src', '', 42, 'x'.repeat(2000)]);
  assert.deepEqual(r.projets.site.deplies, ['src', 'src/js']);
  definirProjet(r, 'site', 123); // la date change, pas les dossiers dépliés
  assert.deepEqual(r.projets.site.deplies, ['src', 'src/js']);
  renommerProjetReglages(r, 'site', 'blog');
  assert.deepEqual(r.projets.blog.deplies, ['src', 'src/js']);
  assert.equal(Object.hasOwn(r.projets, 'site'), false);
  definirDeplies(r, 'blog', []);
  assert.equal(Object.hasOwn(r.projets.blog, 'deplies'), false);
  const relu = assainir(JSON.parse(JSON.stringify({ projets: { a: { ouvert: 1, deplies: ['d', 5, 'd/e'] }, b: { ouvert: 2, deplies: 'non' } } })));
  assert.deepEqual(relu.projets.a.deplies, ['d', 'd/e']);
  assert.equal(Object.hasOwn(relu.projets.b, 'deplies'), false);
  // un projet appelé __proto__ ne casse rien
  definirDeplies(r, '__proto__', ['x']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(r.projets, '__proto__').value.deplies, ['x']);
});

test('icônes de fichier : un genre par extension, un dessin par genre', async () => {
  const { iconeFichier } = await import('../js/icones.js');
  const genres = { 'index.html': 'html', 'a.HTM': 'html', 'style.css': 'css', 'app.js': 'js', 'main.ts': 'js', 'p.json': 'json', 'README.md': 'md', 'logo.png': 'image', 'notes.txt': 'texte', 'run.py': 'python', 'go.sh': 'shell', 'Makefile': 'autre', '.gitignore': 'autre', 'x.inconnu': 'autre' };
  for (const [nom, genre] of Object.entries(genres)) assert.equal(iconeFichier(nom).genre, genre, nom);
  assert.notEqual(iconeFichier('a.html').svg, iconeFichier('a.css').svg);
  assert.match(iconeFichier('a.html').svg, /^<svg /);
  assert.equal(iconeFichier('Makefile').svg, iconeFichier('x.inconnu').svg);
});
