"""Construire l'appli Android signée (le .aab pour le Play Store et un .apk pour essayer).

  python appli/outils/construire.py                 # bundleRelease + assembleRelease
  python appli/outils/construire.py clean bundleRelease

Il faut Java 21 (Capacitor 8) et le SDK Android. La clé d'envoi n'est jamais dans le dépôt :
son chemin et son mot de passe viennent de l'environnement (LUDIWORLD_CLE_ANDROID_FICHIER, LUDIWORLD_CLE_ANDROID),
ou, à défaut, de D:/Nostromo/Ludiworld/.env et D:/Nostromo/Ludiworld/cle-android/ludiworld-envoi.keystore.
Le mot de passe n'est jamais affiché : il est masqué dans ce que Gradle écrit.
Les paquets sortent dans appli/android/app/build/outputs/ (bundle/release/ et apk/release/).
"""
import os
import pathlib
import re
import subprocess
import sys

ICI = pathlib.Path(__file__).resolve().parent
ANDROID = ICI.parent / 'android'
ENV = pathlib.Path(r'D:\Nostromo\Ludiworld\.env')
CLE = pathlib.Path(r'D:\Nostromo\Ludiworld\cle-android\ludiworld-envoi.keystore')


def mot_de_passe():
    if os.environ.get('LUDIWORLD_CLE_ANDROID'):
        return os.environ['LUDIWORLD_CLE_ANDROID']
    if ENV.exists():
        m = re.search(r'^\s*LUDIWORLD_CLE_ANDROID\s*=\s*(.*)$', ENV.read_text(encoding='utf-8-sig'), re.M)
        if m:
            return m.group(1).strip().strip('"\'')
    return ''


def main():
    taches = sys.argv[1:] or ['bundleRelease', 'assembleRelease']
    mdp = mot_de_passe()
    env = dict(os.environ)
    env.setdefault('LUDIWORLD_CLE_ANDROID_FICHIER', str(CLE))
    env.setdefault('JAVA_HOME', os.path.expandvars(r'%LOCALAPPDATA%\Programs\Eclipse Adoptium\jdk-21.0.5.11-hotspot'))
    env.setdefault('ANDROID_HOME', os.path.expandvars(r'%LOCALAPPDATA%\Android\Sdk'))
    if mdp:
        env['LUDIWORLD_CLE_ANDROID'] = mdp
    else:
        print('Pas de mot de passe de la clé : les paquets ne seront pas signés.')
    gradle = str(ANDROID / ('gradlew.bat' if os.name == 'nt' else 'gradlew'))
    r = subprocess.run([gradle] + taches, cwd=ANDROID, env=env, capture_output=True,
                       text=True, encoding='utf-8', errors='replace')
    sortie = r.stdout + r.stderr
    if mdp:
        sortie = sortie.replace(mdp, '***')
    sys.stdout.reconfigure(encoding='utf-8')
    print(sortie[-5000:])
    sys.exit(r.returncode)


if __name__ == '__main__':
    main()
