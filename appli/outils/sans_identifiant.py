"""Le module de mise à jour en direct n'envoie pas l'identifiant de l'iPhone (Julien, 2026-12-14).

  python3 appli/outils/sans_identifiant.py      # après `npm ci`, avant `npx cap sync ios` (le Mac de GitHub le fait)

Le module (@capawesome/capacitor-live-update) joint à chaque téléchargement l'identifiant de l'appareil chez l'éditeur
(`X-Capawesome-Device-Id`, identifierForVendor), fait pour son service en ligne, dont Ludiworld ne se sert pas : ses
paquets sont sur GitHub. Une appli pour enfants n'envoie pas d'identifiant d'appareil à un autre site (règle 1.3 d'Apple,
spec/donnees.md) : ce script retire la ligne qui l'ajoute, dans node_modules, avant la construction.
Si la ligne n'est plus là telle quelle (le module a changé), il s'arrête en erreur : la construction aussi, et on relit.
"""
import pathlib
import sys

APPLI = pathlib.Path(__file__).resolve().parent.parent
FICHIER = APPLI / 'node_modules/@capawesome/capacitor-live-update/ios/Plugin/LiveUpdateHttpClient.swift'
LIGNE = 'request.setValue(deviceId, forHTTPHeaderField: "X-Capawesome-Device-Id")'
REMPLACEMENT = '_ = deviceId // Ludiworld : l\'identifiant de l\'appareil ne part pas (appli/outils/sans_identifiant.py)'


def main():
    if not FICHIER.exists():
        sys.exit(f'Introuvable : {FICHIER} (lancer `npm ci` dans appli/ d\'abord)')
    texte = FICHIER.read_text(encoding='utf-8')
    if 'X-Capawesome-Device-Id' not in texte and REMPLACEMENT in texte:
        print('Déjà fait : le module n\'envoie pas l\'identifiant de l\'appareil.')
        return
    if texte.count(LIGNE) != 1:
        sys.exit('La ligne qui envoie l\'identifiant a changé dans le module : relire LiveUpdateHttpClient.swift avant de construire.')
    texte = texte.replace(LIGNE, REMPLACEMENT)
    if 'X-Capawesome-Device-Id' in texte:
        sys.exit('L\'identifiant de l\'appareil est encore envoyé ailleurs dans le module : relire avant de construire.')
    FICHIER.write_text(texte, encoding='utf-8')
    print('Le module n\'envoie plus l\'identifiant de l\'appareil.')


if __name__ == '__main__':
    main()
