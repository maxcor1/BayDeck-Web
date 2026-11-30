// Assemble vendor/buffer.js à partir des trois paquets npm d'origine (copiés tels quels dans vendor/sources-buffer/) :
// `buffer` 6.0.3 (MIT), `base64-js` 1.5.1 (MIT), `ieee754` 1.2.1 (BSD-3-Clause). Rien n'est modifié dans leur code : chaque
// fichier est simplement enveloppé comme un module CommonJS, et le résultat définit `globalThis.Buffer` s'il n'existe pas.
// Usage : node vendor/assembler-buffer.mjs   (un test vérifie que vendor/buffer.js correspond à ce que ce script produit)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dossier = path.dirname(fileURLToPath(import.meta.url));
const lire = (f) => fs.readFileSync(path.join(dossier, 'sources-buffer', f), 'utf8');

export function assembler() {
  const modules = { 'base64-js': lire('base64-js.index.js'), ieee754: lire('ieee754.index.js'), buffer: lire('buffer.index.js') };
  const definitions = Object.entries(modules)
    .map(([nom, code]) => `    ${JSON.stringify(nom)}: function (module, exports, require) {\n${code}\n    }`)
    .join(',\n');
  return `/*! Polyfill de Buffer : paquets npm buffer 6.0.3 (MIT), base64-js 1.5.1 (MIT), ieee754 1.2.1 (BSD-3-Clause), non modifiés.
   Licences dans vendor/sources-buffer/. Assemblé par vendor/assembler-buffer.mjs. */
(function () {
  'use strict';
  var definitions = {
${definitions}
  };
  var cache = {};
  function exiger(nom) {
    if (cache[nom]) return cache[nom].exports;
    if (!Object.prototype.hasOwnProperty.call(definitions, nom)) throw new Error('module introuvable : ' + nom);
    var m = cache[nom] = { exports: {} };
    definitions[nom](m, m.exports, exiger);
    return m.exports;
  }
  if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = exiger('buffer').Buffer;
})();
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(dossier, 'buffer.js'), assembler());
  console.log('vendor/buffer.js écrit');
}
