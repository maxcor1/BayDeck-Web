# Fabrique polices/MarqueTitre-latin.woff2 : la police Audiowide (SIL OFL 1.1) réduite aux caractères latins et RENOMMÉE
# (la licence réserve le nom « Audiowide » aux versions non modifiées). Copyright et licence restent dans le fichier.
# Nécessite fonttools et brotli (à installer dans un environnement virtuel, pas sur le système) :
#   python3 -m venv /tmp/venv && /tmp/venv/bin/pip install fonttools brotli
#   /tmp/venv/bin/python tests/fabriquer-police.py Audiowide-Regular.ttf polices/MarqueTitre-latin.woff2
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

NOM = 'Marque Titre'
CARACTERES = list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2026]

source, sortie = sys.argv[1], sys.argv[2]
options = subset.Options()
options.layout_features = ['kern', 'liga']
options.flavor = 'woff2'
police = subset.load_font(source, options)
sous = subset.Subsetter(options)
sous.populate(unicodes=CARACTERES)
sous.subset(police)
for r in police['name'].names:
    if r.nameID in (1, 16, 4):
        r.string = NOM
    elif r.nameID in (2, 17):
        r.string = 'Regular'
    elif r.nameID == 6:
        r.string = 'MarqueTitre-Regular'
    elif r.nameID == 3:
        r.string = 'MarqueTitre-Regular;subset'
subset.save_font(police, sortie, options)
print(sortie, len(TTFont(sortie).getGlyphOrder()), 'glyphes')
