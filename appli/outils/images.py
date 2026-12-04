"""Fabrique les icônes et l'écran de démarrage des applis Android et iPhone à partir des icônes du site.

  python appli/outils/images.py <dossier des icônes du site>

Le dossier doit contenir ludiworld-512.png et ludiworld-maskable-512.png (ceux de docs/icons/ publiés),
et si possible ludiworld-1024.png pour l'iPhone (l'icône choisie le 4 décembre 2026, tour 82, proposition 16 :
factory/direction-artistique/tour82-icone-appli/bruts/16-kit-rendu.png réduite) ; sinon la 512 est agrandie.
iPhone : une seule icône de 1024, opaque (l'iPhone arrondit les coins lui-même) ; écran de démarrage comme Android.
Icône adaptative d'Android : la marmotte « maskable » occupe 90 dp sur 108, pour que sa zone sûre (80 %)
tombe dans le rond visible (72 dp) ; le fond est le bleu d'encre de l'icône. Écran de démarrage : bleu ciel, la marmotte au centre.
"""
import pathlib
import sys

from PIL import Image, ImageDraw

ICI = pathlib.Path(__file__).resolve().parent.parent
RES = ICI / 'android' / 'app' / 'src' / 'main' / 'res'
XCA = ICI / 'ios' / 'App' / 'App' / 'Assets.xcassets'
FOND = (12, 28, 54, 255)    # le bleu d'encre du bord de l'icône (tour 82)
CIEL = (124, 198, 242, 255)
DENSITES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

source = pathlib.Path(sys.argv[1])
carree = Image.open(source / 'ludiworld-512.png').convert('RGBA')
masquable = Image.open(source / 'ludiworld-maskable-512.png').convert('RGBA')
grande = Image.open(source / 'ludiworld-1024.png').convert('RGBA') if (source / 'ludiworld-1024.png').exists() else carree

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
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0C1C36</color>\n</resources>\n',
    encoding='utf-8')


def demarrage(png):
    larg, haut = Image.open(png).size
    fond = Image.new('RGBA', (larg, haut), CIEL)
    cote = round(min(larg, haut) * 0.32)
    icone = (grande if cote > 512 else carree).resize((cote, cote), Image.LANCZOS)
    masque = Image.new('L', (cote, cote), 0)
    ImageDraw.Draw(masque).rounded_rectangle((0, 0, cote - 1, cote - 1), radius=cote // 5, fill=255)
    fond.paste(icone, ((larg - cote) // 2, (haut - cote) // 2), masque)
    fond.convert('RGB').save(png)


# L'écran de démarrage, à toutes les tailles que Capacitor a créées (Android, puis iPhone).
for png in list(RES.glob('drawable*/splash.png')) + list(XCA.glob('Splash.imageset/*.png')):
    demarrage(png)

# L'icône de l'iPhone.
grande.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(XCA / 'AppIcon.appiconset' / 'AppIcon-512@2x.png')
print('icônes et écrans de démarrage faits')
