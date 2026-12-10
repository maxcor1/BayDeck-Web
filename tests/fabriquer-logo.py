# Fabrique icones/logo.png (192 x 143, fond transparent) à partir du logo de la maquette n° 3 (branding/logo.png du dépôt principal).
# L'opacité est « raidie » : les bords flous et le nuage violet dessinés dans l'image (l'effet néon d'origine) disparaissent,
# il ne reste que les dégradés de couleur. Ensuite : node tests/generer-logo.mjs
# Usage : python3 -I tests/fabriquer-logo.py <branding/logo.png> <icones/logo.png>     (nécessite Pillow et numpy)
import sys
import numpy as np
from PIL import Image

SEUIL, LARGEUR, LARGEUR_SORTIE = 0.45, 0.35, 192

source, sortie = sys.argv[1], sys.argv[2]
a = np.asarray(Image.open(source).convert('RGBA')).astype(float)
a[..., 3] = np.clip((a[..., 3] / 255 - SEUIL) / LARGEUR, 0, 1) * 255
image = Image.fromarray(a.astype('uint8'), 'RGBA')
image = image.resize((LARGEUR_SORTIE, round(LARGEUR_SORTIE * image.height / image.width)), Image.LANCZOS)
image.save(sortie, optimize=True)
print(sortie, image.size)
