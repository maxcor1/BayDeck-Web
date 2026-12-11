// L'adaptateur « système de fichiers » que la bibliothèque Git (isomorphic-git) attend, au-dessus du disque virtuel.
// Les dépôts Git sont de VRAIS dépôts : le dossier « .git » du projet contient les objets, l'index et les références
// habituels (exporter le projet en .zip donne un dépôt qu'un vrai Git sait lire). Aucune dépendance à la page.

import { normaliser } from './disque.js';

const MODE_FICHIER = 0o100644;
const MODE_DOSSIER = 0o040000;
const MODE_LIEN = 0o120000;

/** Une erreur comme celles de Node : la bibliothèque lit `code` (ENOENT, EEXIST…). */
function erreur(code, chemin, message) {
  const e = new Error(`${code}: ${message}, ${chemin}`);
  e.code = code;
  e.path = chemin;
  return e;
}

/** Un numéro de fichier (inode) stable pour un chemin : l'index de Git s'en sert pour repérer les changements. */
function numeroDe(chemin) {
  let h = 2166136261;
  for (let i = 0; i < chemin.length; i++) { h ^= chemin.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
}

/**
 * @param disque  le disque virtuel
 * @returns { promises } l'interface de fichiers pour isomorphic-git (`fs` dans ses options)
 */
export function creerSystemeDeFichiers(disque) {
  const norm = (chemin) => {
    try { return normaliser(chemin); } catch (e) { throw erreur('ENOENT', chemin, 'chemin invalide'); }
  };
  const type = (c) => (c === '/' ? 'dossier' : disque.type(c));
  /** Le dernier nom de ce chemin est-il un lien symbolique (même cassé) ? */
  const estLien = (c) => { try { return c !== '/' && disque.cible(c) !== null; } catch { return false; } };
  /** La cible (relative) d'un lien placé à `c` reste-t-elle dans le dossier de premier niveau (le projet) qui contient `c` ? */
  function resteDansLeProjet(c, cible) {
    if (typeof cible !== 'string' || cible === '' || cible.startsWith('/') || cible.includes('\\') || cible.includes('\0')) return false;
    const projet = c.split('/')[1];
    const morceaux = c.split('/').slice(1, -1); // les dossiers qui contiennent le lien
    for (const m of cible.split('/')) {
      if (m === '' || m === '.') continue;
      if (m === '..') { morceaux.pop(); if (morceaux.length === 0 || morceaux[0] !== projet) return false; } else morceaux.push(m);
    }
    return morceaux.length > 0 && morceaux[0] === projet;
  }

  function stat(chemin) {
    const c = norm(chemin);
    const t = type(c);
    if (t === null) throw erreur('ENOENT', chemin, 'no such file or directory');
    const info = disque.info(c);
    const dossier = t === 'dossier';
    const mtime = info.modifie || 0;
    return {
      type: dossier ? 'dir' : 'file',
      mode: dossier ? MODE_DOSSIER : MODE_FICHIER,
      size: dossier ? 0 : info.taille,
      ino: numeroDe(c),
      mtimeMs: mtime, ctimeMs: mtime, atimeMs: mtime,
      uid: 1, gid: 1, dev: 1,
      isFile: () => !dossier,
      isDirectory: () => dossier,
      isSymbolicLink: () => false,
    };
  }

  const promises = {
    async readFile(chemin, options) {
      const c = norm(chemin);
      const t = type(c);
      if (t === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (t === 'dossier') throw erreur('EISDIR', chemin, 'illegal operation on a directory');
      const octets = disque.lire(c);
      const encodage = typeof options === 'string' ? options : options?.encoding;
      return encodage ? new TextDecoder(encodage === 'utf8' ? 'utf-8' : encodage).decode(octets) : octets;
    },
    async writeFile(chemin, donnees) {
      const c = norm(chemin);
      if (type(c) === 'dossier') throw erreur('EISDIR', chemin, 'illegal operation on a directory');
      const p = c.slice(0, c.lastIndexOf('/')) || '/';
      if (type(p) === 'fichier') throw erreur('ENOTDIR', chemin, 'not a directory');
      await disque.ecrire(c, typeof donnees === 'string' ? donnees : new Uint8Array(donnees));
    },
    async unlink(chemin) {
      const c = norm(chemin);
      if (estLien(c)) { await disque.supprimer(c); return; }
      const t = type(c);
      if (t === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (t === 'dossier') throw erreur('EISDIR', chemin, 'illegal operation on a directory');
      await disque.supprimer(c);
    },
    async readdir(chemin) {
      const c = norm(chemin);
      const t = type(c);
      if (t === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (t !== 'dossier') throw erreur('ENOTDIR', chemin, 'not a directory');
      return disque.lister(c).map((e) => e.nom).sort();
    },
    async mkdir(chemin) {
      const c = norm(chemin);
      if (type(c) !== null) throw erreur('EEXIST', chemin, 'file already exists');
      const p = c.slice(0, c.lastIndexOf('/')) || '/';
      if (type(p) === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (type(p) === 'fichier') throw erreur('ENOTDIR', chemin, 'not a directory');
      await disque.creerDossier(c);
    },
    async rmdir(chemin) {
      const c = norm(chemin);
      const t = type(c);
      if (t === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (t !== 'dossier') throw erreur('ENOTDIR', chemin, 'not a directory');
      if (disque.lister(c).length > 0) throw erreur('ENOTEMPTY', chemin, 'directory not empty');
      await disque.supprimer(c);
    },
    async stat(chemin) { return stat(chemin); },
    async lstat(chemin) {
      const c = norm(chemin);
      const cible = c === '/' ? null : estLien(c) ? disque.cible(c) : null;
      if (cible === null) return stat(chemin);
      const info = disque.infoLien(c);
      const mtime = info.modifie || 0;
      return {
        type: 'symlink', mode: MODE_LIEN, size: cible.length, ino: numeroDe(c), mtimeMs: mtime, ctimeMs: mtime, atimeMs: mtime, uid: 1, gid: 1, dev: 1,
        isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true,
      };
    },
    async readlink(chemin) {
      const c = norm(chemin);
      if (type(c) === null && !estLien(c)) throw erreur('ENOENT', chemin, 'no such file or directory');
      const cible = estLien(c) ? disque.cible(c) : null;
      if (cible === null) throw erreur('EINVAL', chemin, 'not a symbolic link');
      return cible;
    },
    /**
     * Un lien symbolique du dépôt (mode 120000). Il n'est créé que s'il reste DANS le projet (cible relative, sans remonter plus haut que le
     * dossier du projet) : un dépôt piégé ne peut pas faire pointer un fichier vers un autre projet ou vers un chemin quelconque du disque.
     * Sinon, comme Git avec `core.symlinks=false` (Windows), un fichier ordinaire qui contient le texte de la cible est écrit à la place.
     */
    async symlink(cible, chemin) {
      const c = norm(chemin);
      if (type(c) !== null || estLien(c)) throw erreur('EEXIST', chemin, 'file already exists');
      const p = c.slice(0, c.lastIndexOf('/')) || '/';
      if (type(p) === null) throw erreur('ENOENT', chemin, 'no such file or directory');
      if (type(p) === 'fichier') throw erreur('ENOTDIR', chemin, 'not a directory');
      if (resteDansLeProjet(c, cible)) await disque.creerLien(cible, c);
      else await disque.ecrire(c, String(cible));
    },
    async chmod() { /* les modes ne sont pas gardés */ },
  };
  return { promises };
}
