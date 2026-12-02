"""Fabrique les icônes et l'écran de démarrage de l'appli Android à partir des icônes du site.

  python appli/outils/images.py <dossier des icônes du site>

Le dossier doit contenir marmotte-512.png et marmotte-maskable-512.png (ceux de docs/icons/ publiés).
Icône adaptative d'Android : la marmotte « maskable » occupe 90 dp sur 108, pour que sa zone sûre (80 %)
tombe dans le rond visible (72 dp) ; le fond est l'orange de la barre. Écran de démarrage : bleu ciel, la marmotte au centre.
"""
import pathlib
import sys

from PIL import Image, ImageDraw

ICI = pathlib.Path(__file__).resolve().parent.parent
RES = ICI / 'android' / 'app' / 'src' / 'main' / 'res'
ORANGE = (169, 79, 36, 255)
CIEL = (124, 198, 242, 255)
DENSITES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

source = pathlib.Path(sys.argv[1])
carree = Image.open(source / 'marmotte-512.png').convert('RGBA')
masquable = Image.open(source / 'marmotte-maskable-512.png').convert('RGBA')

for nom, f in DENSITES.items():
    dossier = RES / f'mipmap-{nom}'
    dossier.mkdir(parents=True, exist_ok=True)
    cote = round(48 * f)
    carree.resize((cote, cote), Image.LANCZOS).save(dossier / 'ic_launcher.png')
    rond = masquable.resize((cote, cote), Image.LANCZOS)
    masque = Image.new('L', (cote, cote), 0)
    ImageDraw.Draw(masque).ellipse((0, 0, cote - 1, cote - 1), fill=255)
    vide = Image.new('RGBA', (cote, cote), (0, 0, 0, 0))
    vide.paste(rond, (0, 0), masque)
    vide.save(dossier / 'ic_launcher_round.png')
    plein = round(108 * f)
    interieur = round(90 * f)
    avant = Image.new('RGBA', (plein, plein), (0, 0, 0, 0))
    m = (plein - interieur) // 2
    avant.paste(masquable.resize((interieur, interieur), Image.LANCZOS), (m, m))
    avant.save(dossier / 'ic_launcher_foreground.png')

(RES / 'values' / 'ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#A94F24</color>\n</resources>\n',
    encoding='utf-8')

# L'écran de démarrage, à toutes les tailles que Capacitor a créées.
for png in RES.glob('drawable*/splash.png'):
    larg, haut = Image.open(png).size
    fond = Image.new('RGBA', (larg, haut), CIEL)
    cote = round(min(larg, haut) * 0.32)
    icone = carree.resize((cote, cote), Image.LANCZOS)
    masque = Image.new('L', (cote, cote), 0)
    ImageDraw.Draw(masque).rounded_rectangle((0, 0, cote - 1, cote - 1), radius=cote // 5, fill=255)
    fond.paste(icone, ((larg - cote) // 2, (haut - cote) // 2), masque)
    fond.convert('RGB').save(png)
print('icônes et écrans de démarrage faits')
