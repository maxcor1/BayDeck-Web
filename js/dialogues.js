// Petites boîtes de dialogue (saisie d'un nom, confirmation) construites sur <dialog> : le navigateur
// gère le focus, Échap et le blocage de l'arrière-plan. Pas de window.prompt / confirm (peu accessibles,
// bloquants, et non testables).

import { T } from './textes.js';

function creer(titre, corps, boutons) {
  const dialogue = document.createElement('dialog');
  dialogue.className = 'petite';
  dialogue.setAttribute('aria-labelledby', 'petite-titre');
  const form = document.createElement('form');
  form.method = 'dialog';
  const h = document.createElement('h2');
  h.id = 'petite-titre';
  h.textContent = titre;
  const pied = document.createElement('div');
  pied.className = 'petite-boutons';
  for (const b of boutons) pied.append(b);
  form.append(h, ...corps, pied);
  dialogue.append(form);
  document.body.append(dialogue);
  return { dialogue, form };
}

const bouton = (texte, classe, type = 'button') => {
  const b = document.createElement('button');
  b.type = type;
  b.className = `bouton ${classe}`;
  b.textContent = texte;
  return b;
};

/**
 * Demande un nom. `valider(nom)` retourne un message d'erreur (le dialogue reste ouvert) ou null.
 * Retourne le nom saisi, ou null si annulé.
 */
export function demanderNom({ titre, etiquette, valeur = '', bouton: texteBouton = T.dialogues.valider, valider }) {
  return new Promise((fini) => {
    const champ = document.createElement('input');
    champ.type = 'text';
    champ.id = 'petite-champ';
    champ.value = valeur;
    champ.autocomplete = 'off';
    champ.spellcheck = false;
    champ.setAttribute('aria-describedby', 'petite-erreur');
    const label = document.createElement('label');
    label.htmlFor = 'petite-champ';
    label.textContent = etiquette;
    const erreur = document.createElement('p');
    erreur.id = 'petite-erreur';
    erreur.className = 'petite-erreur';
    erreur.setAttribute('role', 'alert');
    const annuler = bouton(T.dialogues.annuler, 'secondaire');
    const ok = bouton(texteBouton, 'principal', 'submit');
    const { dialogue, form } = creer(titre, [label, champ, erreur], [annuler, ok]);
    let resultat = null;
    let fini_ = false;
    // L'événement « close » peut tarder (ou manquer) quand le dialogue est ouvert depuis le clavier : on termine aussi directement.
    const terminer = () => { if (fini_) return; fini_ = true; dialogue.remove(); fini(resultat); };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const message = valider ? valider(champ.value) : null;
      if (message) {
        erreur.textContent = message;
        champ.setAttribute('aria-invalid', 'true');
        champ.focus();
        return;
      }
      resultat = champ.value;
      dialogue.close();
      terminer();
    });
    champ.addEventListener('input', () => { erreur.textContent = ''; champ.removeAttribute('aria-invalid'); });
    annuler.addEventListener('click', () => { dialogue.close(); terminer(); });
    dialogue.addEventListener('close', terminer);
    dialogue.addEventListener('cancel', () => setTimeout(terminer, 0)); // Échap : on attend la fermeture native (elle rend le focus)
    dialogue.showModal();
    champ.focus();
    // Sélectionne le nom sans l'extension, comme un gestionnaire de fichiers.
    const point = valeur.lastIndexOf('.');
    champ.setSelectionRange(0, point > 0 ? point : valeur.length);
  });
}

/** Demande une confirmation. Retourne true si l'utilisateur confirme. */
export function confirmer({ titre, message, bouton: texteBouton, danger = false }) {
  return new Promise((fini) => {
    const p = document.createElement('p');
    p.textContent = message;
    const annuler = bouton(T.dialogues.annuler, 'secondaire');
    const ok = bouton(texteBouton, danger ? 'danger' : 'principal', 'submit');
    const { dialogue, form } = creer(titre, [p], [annuler, ok]);
    let resultat = false;
    let fait = false;
    const terminer = () => { if (fait) return; fait = true; dialogue.remove(); fini(resultat); };
    form.addEventListener('submit', (e) => { e.preventDefault(); resultat = true; dialogue.close(); terminer(); });
    annuler.addEventListener('click', () => { dialogue.close(); terminer(); });
    dialogue.addEventListener('close', terminer);
    dialogue.addEventListener('cancel', () => setTimeout(terminer, 0)); // Échap : on attend la fermeture native (elle rend le focus)
    dialogue.showModal();
    annuler.focus(); // action destructrice : le focus part sur « Annuler »
  });
}

/**
 * Une question à plusieurs réponses. `boutons` : [{ texte, valeur, classe? }] (le dernier bouton de
 * `defaut` reçoit le focus). Retourne la `valeur` choisie, ou `null` si on ferme (Échap).
 */
export function choisir({ titre, message, boutons, defaut = 0 }) {
  return new Promise((fini) => {
    const p = document.createElement('p');
    p.textContent = message;
    const elements = boutons.map((b) => bouton(b.texte, b.classe ?? 'secondaire', 'button'));
    const { dialogue } = creer(titre, [p], elements);
    let resultat = null;
    let fait = false;
    const terminer = () => { if (fait) return; fait = true; dialogue.remove(); fini(resultat); };
    elements.forEach((e, i) => e.addEventListener('click', () => { resultat = boutons[i].valeur; dialogue.close(); terminer(); }));
    dialogue.addEventListener('close', terminer);
    dialogue.addEventListener('cancel', () => setTimeout(terminer, 0)); // Échap : on attend la fermeture native (elle rend le focus)
    dialogue.showModal();
    elements[defaut].focus();
  });
}
