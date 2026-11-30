// Réglages enregistrés dans le navigateur (localStorage). Tout accès est protégé : le stockage peut
// être absent, plein ou refusé (navigation privée) ; l'application doit alors marcher sans lui.

import { THEME_PAR_DEFAUT, THEMES } from './themes.js';
import { DISPOSITION_PAR_DEFAUT, DISPOSITIONS, FENETRES, etatDeDisposition } from './layouts.js';

export const CLE = 'devstation-web:reglages:v1';

export function reglagesParDefaut() {
  return {
    theme: THEME_PAR_DEFAUT,
    disposition: DISPOSITION_PAR_DEFAUT,
    aimantation: true,
    bordures: true,
    fenetres: etatDeDisposition(DISPOSITION_PAR_DEFAUT),
  };
}

const nombreOk = (v) => typeof v === 'number' && Number.isFinite(v);

function rectOk(rect) {
  return (
    Array.isArray(rect) && rect.length === 4 && rect.every(nombreOk) &&
    rect[0] >= 0 && rect[1] >= 0 && rect[2] >= 0 && rect[3] >= 0 &&
    rect[0] + rect[2] <= 1.0001 && rect[1] + rect[3] <= 1.0001
  );
}

/** Reprend ce qui est valable dans des données lues (jamais confiance : elles viennent du disque). */
export function assainir(brut) {
  const base = reglagesParDefaut();
  if (typeof brut !== 'object' || brut === null) return base;
  if (THEMES.some((t) => t.id === brut.theme)) base.theme = brut.theme;
  if (DISPOSITIONS.some((d) => d.id === brut.disposition)) base.disposition = brut.disposition;
  if (typeof brut.aimantation === 'boolean') base.aimantation = brut.aimantation;
  if (typeof brut.bordures === 'boolean') base.bordures = brut.bordures;
  if (typeof brut.fenetres === 'object' && brut.fenetres !== null) {
    for (const nom of FENETRES) {
      const f = brut.fenetres[nom];
      if (f && rectOk(f.rect) && typeof f.visible === 'boolean') {
        base.fenetres[nom] = { rect: [...f.rect], visible: f.visible };
      }
    }
  }
  return base;
}

export function charger(stockage = globalThis.localStorage) {
  try {
    const texte = stockage?.getItem(CLE);
    return assainir(texte ? JSON.parse(texte) : null);
  } catch {
    return reglagesParDefaut();
  }
}

/** Enregistre ; retourne false si le navigateur refuse (l'appli continue sans enregistrer). */
export function enregistrer(reglages, stockage = globalThis.localStorage) {
  try {
    stockage.setItem(CLE, JSON.stringify(reglages));
    return true;
  } catch {
    return false;
  }
}
