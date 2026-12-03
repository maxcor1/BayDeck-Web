// Menu contextuel : une petite liste d'actions qui s'ouvre sous un bouton (cartes de projet, choix de
// la langue). Clavier : flèches, Origine/Fin, Entrée, Échap (rend le focus au bouton) ; un clic ailleurs
// ferme. Un seul menu ouvert à la fois.
import { ICONES } from './icones.js';

let ouvert = null;

export function fermerMenu() {
  if (!ouvert) return;
  const { menu, ancre, nettoyer, marquer } = ouvert;
  ouvert = null;
  nettoyer();
  menu.remove();
  if (marquer) ancre.setAttribute('aria-expanded', 'false');
}

/**
 * @param {HTMLElement} ancre  le bouton qui ouvre le menu
 * @param {Array<{ texte, action, coche?, casea?, danger? }>} elements  (`casea` : une case à cocher, pas un choix parmi d'autres)
 * @param {{ x, y, marquerAncre? }} [position]  au lieu de sous le bouton : à cet endroit (clic droit) ; `marquerAncre: false`
 *   quand l'ancre a déjà son propre aria-expanded (une ligne d'arbre)
 * @param {{ auDessus }} [options]  s'ouvre AU-DESSUS du bouton (barre d'état, en bas d'une fenêtre), comme dans l'appli native
 */
export function ouvrirMenu(ancre, elements, position = null, { auDessus = false } = {}) {
  fermerMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  const boutons = elements.map((e) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `menu-element${e.danger ? ' danger' : ''}`;
    b.setAttribute('role', e.coche === undefined ? 'menuitem' : e.casea ? 'menuitemcheckbox' : 'menuitemradio');
    if (e.coche !== undefined) b.setAttribute('aria-checked', String(e.coche));
    const texte = document.createElement('span');
    texte.textContent = e.texte;
    if (e.coche !== undefined) {
      // Menu à choix (la langue) : une coche devant l'élément actuel.
      const marque = document.createElement('span');
      marque.className = 'menu-marque';
      marque.innerHTML = e.coche ? ICONES.coche : '';
      b.append(marque);
    }
    b.append(texte);
    b.addEventListener('click', () => { fermerMenu(); ancre.focus(); e.action(); });
    menu.append(b);
    return b;
  });
  document.body.append(menu);
  const marquer = position?.marquerAncre ?? true;
  if (marquer) ancre.setAttribute('aria-expanded', 'true');

  // Sous le bouton, aligné à droite de celui-ci (reste dans la fenêtre).
  const r = ancre.getBoundingClientRect();
  const largeur = menu.offsetWidth;
  if (position) {
    menu.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - largeur - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - menu.offsetHeight - 8))}px`;
  } else {
    const gauche = Math.min(Math.max(8, r.right - largeur), window.innerWidth - largeur - 8);
    menu.style.left = `${gauche}px`;
    if (auDessus) {
      menu.style.maxHeight = `${Math.max(120, r.top - 12)}px`; // une longue liste défile au lieu de sortir de l'écran
      menu.style.top = `${Math.max(8, r.top - menu.offsetHeight - 4)}px`;
    } else menu.style.top = `${Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8)}px`;
  }

  // Menu d'un bouton : cliquer sur le bouton ne le ferme pas ici (le bouton s'en charge). Menu du clic droit : tout clic dehors le ferme,
  // même sur l'élément (arbre, ligne) qui l'a fait apparaître.
  const surClic = (e) => { if (!menu.contains(e.target) && (position || !ancre.contains(e.target))) fermerMenu(); };
  const surTouche = (e) => {
    const i = boutons.indexOf(document.activeElement);
    const aller = (n) => { boutons[(n + boutons.length) % boutons.length].focus(); e.preventDefault(); };
    if (e.key === 'Escape') { fermerMenu(); ancre.focus(); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'ArrowDown') aller(i + 1);
    else if (e.key === 'ArrowUp') aller(i < 0 ? -1 : i - 1);
    else if (e.key === 'Home') aller(0);
    else if (e.key === 'End') aller(-1);
    else if (e.key === 'Tab') fermerMenu();
  };
  document.addEventListener('pointerdown', surClic, true);
  document.addEventListener('keydown', surTouche, true);
  window.addEventListener('resize', fermerMenu);
  ouvert = {
    menu, ancre, marquer,
    nettoyer: () => {
      document.removeEventListener('pointerdown', surClic, true);
      document.removeEventListener('keydown', surTouche, true);
      window.removeEventListener('resize', fermerMenu);
    },
  };
  boutons[Math.max(0, elements.findIndex((e) => e.coche))]?.focus();
}
