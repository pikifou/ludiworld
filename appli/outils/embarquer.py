"""Ranger le code de l'appli dans l'appli iPhone (Julien, 2026-12-14 : la relecture d'Apple, règle 4.2).

  python3 appli/outils/embarquer.py                          # remplit appli/www/ (avant `npx cap sync ios`)
  python3 appli/outils/embarquer.py --sortie build/paquet --zip build/paquet.zip   # le paquet de la mise à jour en direct

L'appli iPhone n'affiche plus https://ludiworld.app/app/ : elle contient une copie de ce dont l'appli a besoin
(l'appli, le compte, la page des données, leurs scripts, images, polices et le catalogue des jeux), servie par
Capacitor sous capacitor://localhost. Les jeux, eux, restent chargés d'internet.
Le même contenu, zippé, est le paquet de la mise à jour en direct (.github/workflows/paquet-iphone.yml) :
l'appli le télécharge, vérifie sa signature et l'utilise à l'ouverture suivante (docs/site/paquet.js).

Android ne s'en sert pas : il garde `server.url` (appli/capacitor.config.json) et son www/ de toujours.
Ne lancer ce script dans appli/www/ que pour construire l'iPhone (le Mac de GitHub le fait) : il remplace www/.

Le zip est reproductible (fichiers triés, date fixe) : le même contenu donne le même paquet, octet pour octet.
"""
import argparse
import json
import pathlib
import re
import shutil
import sys
import zipfile

ICI = pathlib.Path(__file__).resolve().parent
APPLI = ICI.parent
DOCS = APPLI.parent / 'docs'

# Ce que l'appli du store ouvre : app/, compte/, confidentialite/ (les autres pages du site renvoient à app/, site/barre.js).
DOSSIERS = ['app', 'compte', 'confidentialite', 'site', 'kit', 'fonts', 'img', 'jeux']
# À la racine de docs/ : les scripts et la feuille de style de l'appli, sw.js pour le numéro de version (app.js le lit).
FICHIERS_RACINE = ['app.js', 'textes.js', 'temps.js', 'synchro.js', 'usage.js', 'retours.js', 'style.css', 'sw.js',
                   'manifest.webmanifest']
# Les icônes de Ludiworld seulement (pas celles de la marmotte, ni les grandes de la web app).
ICONES = re.compile(r'^ludiworld-(64|180|192)\.png$')
# Rien de ce qui ne sert qu'au site en ligne, ni les fichiers cachés.
IGNORES = re.compile(r'(^|/)(\.|__pycache__|.*\.md$)')
# Les jeux qui ne vont pas dans l'appli iPhone (Julien, 2026-12-16 : l'appli est classée 4+ et rangée chez Apple
# dans le rayon Enfants 6 à 8 ans ; un jeu qui la ferait passer en 9+ reste sur le site et sur Android).
# Ni sa fiche, ni ses images, ni sa ligne dans jeux/index.json : l'appli ne le montre pas.
HORS_IPHONE = {
    'chasseur-dragons': 'un dragon reçoit des flèches : violence de dessin animé, 9+ chez Apple',
}

# La page de la racine : aussi celle de toute adresse sans page dans le paquet (une page du site), d'où « /app/ »
# depuis la racine (« app/ » partirait du dossier demandé, sans fin).
ACCUEIL = """<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ludiworld</title>
<script>location.replace('/app/' + location.search + location.hash);</script>
</head><body style="background:#7cc6f2"></body></html>
"""


def version():
    m = re.search(r"VERSION\s*=\s*'ludiworld-([^']+)'", (DOCS / 'sw.js').read_text(encoding='utf-8'))
    if not m:
        sys.exit('Pas de VERSION dans docs/sw.js')
    return m.group(1)


def hors_iphone(rel):
    """Vrai pour la fiche ou une image d'un jeu de HORS_IPHONE (jeux/<id>.json, jeux/img/<id>-1.webp…)."""
    m = re.match(r'^jeux/(?:img/)?(.+?)(?:-\d+)?\.(?:json|webp|png|jpg)$', rel)
    return bool(m) and m.group(1) in HORS_IPHONE


def index_des_jeux():
    """jeux/index.json sans les jeux de HORS_IPHONE."""
    idx = json.loads((DOCS / 'jeux' / 'index.json').read_text(encoding='utf-8'))
    idx['games'] = [g for g in idx['games'] if g.rsplit('.', 1)[0] not in HORS_IPHONE]
    return json.dumps(idx, ensure_ascii=False, indent=2) + '\n'


def fichiers():
    """(chemin dans le paquet, fichier de docs/) pour tout ce qui est rangé, trié."""
    liste = []
    for nom in FICHIERS_RACINE:
        liste.append((nom, DOCS / nom))
    for d in DOSSIERS:
        for f in sorted((DOCS / d).rglob('*')):
            rel = f.relative_to(DOCS).as_posix()
            if f.is_file() and not IGNORES.search(rel) and not hors_iphone(rel):
                liste.append((rel, f))
    for f in sorted((DOCS / 'icons').iterdir()):
        if ICONES.match(f.name):
            liste.append(('icons/' + f.name, f))
    return sorted(liste)


def ranger(sortie):
    """Remplit `sortie` : la copie, l'accueil qui mène à app/, et paquet.json (la version de ce paquet)."""
    if sortie.exists():
        shutil.rmtree(sortie)
    sortie.mkdir(parents=True)
    v = version()
    contenu = fichiers()
    for rel, f in contenu:
        cible = sortie / rel
        cible.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, cible)
    (sortie / 'jeux' / 'index.json').write_text(index_des_jeux(), encoding='utf-8', newline='\n')
    (sortie / 'index.html').write_text(ACCUEIL, encoding='utf-8', newline='\n')
    (sortie / 'paquet.json').write_text(json.dumps({'version': v}) + '\n', encoding='utf-8', newline='\n')
    return v, len(contenu) + 2


def zipper(dossier, zip_fichier):
    zip_fichier.parent.mkdir(parents=True, exist_ok=True)
    tous = sorted(p for p in dossier.rglob('*') if p.is_file())
    with zipfile.ZipFile(zip_fichier, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in tous:
            info = zipfile.ZipInfo(p.relative_to(dossier).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, p.read_bytes())


def main():
    a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    a.add_argument('--sortie', default=str(APPLI / 'www'), help='le dossier à remplir (par défaut appli/www)')
    a.add_argument('--zip', help='en plus, le paquet zippé de la mise à jour en direct')
    o = a.parse_args()
    sortie = pathlib.Path(o.sortie).resolve()
    v, n = ranger(sortie)
    taille = sum(p.stat().st_size for p in sortie.rglob('*') if p.is_file())
    print(f'Ludiworld {v} rangé dans {sortie} : {n} fichiers, {taille / 1e6:.1f} Mo')
    if o.zip:
        z = pathlib.Path(o.zip).resolve()
        zipper(sortie, z)
        print(f'Paquet : {z} ({z.stat().st_size / 1e6:.1f} Mo)')


if __name__ == '__main__':
    main()
