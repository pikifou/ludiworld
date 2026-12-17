"""L'appli rangée dans l'iPhone et sa mise à jour en direct, dans un navigateur, sans réseau :
python tests/appli_iphone.py [<dossier_de_sortie>]

Julien (2026-12-14) : l'appli iPhone porte l'appli rangée dedans (appli/outils/embarquer.py) et reçoit ses nouvelles
versions par des paquets signés publiés sur GitHub (docs/site/paquet.js, module LiveUpdate de Capawesome).
Ici, le paquet est servi comme le sert Capacitor (une adresse sans extension sert l'index.html de son dossier), avec
un faux pont de Capacitor (iPhone) et un faux module LiveUpdate qui note ce qu'on lui demande ; la liste des paquets
de GitHub est fausse elle aussi. La signature elle-même est vérifiée par le module natif : pas ici.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

ICI = pathlib.Path(__file__).resolve().parent
RACINE = ICI.parent
sortie = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ICI / "captures-appli-iphone")
sortie.mkdir(parents=True, exist_ok=True)

HOTE = "https://appli.essai"  # l'adresse du paquet servi (capacitor://localhost dans l'iPhone)
LISTE = "https://api.github.com/repos/pikifou/ludiworld/releases**"

echecs = []


def verifier(cond, message):
    print(("  ok  " if cond else "  ÉCHEC  ") + message)
    if not cond:
        echecs.append(message)


def plus_un(v, n=1):
    p = v.split(".")
    p[-1] = str(int(p[-1]) + n)
    return ".".join(p)


def release(version, min_natif=0, sha="a" * 64, signature="c2lnbmF0dXJl", nom=None, corps=None):
    tag = "paquet-" + version
    return {"tag_name": tag, "draft": False, "prerelease": True,
            "body": corps if corps is not None else json.dumps({"version": version, "sha256": sha, "signature": signature, "min_natif": min_natif}),
            "assets": [{"name": nom or (tag + ".zip"), "browser_download_url": "https://github.com/pikifou/ludiworld/releases/download/%s/%s.zip" % (tag, tag)}]}


# Le pont de Capacitor (iPhone), en faux, dans la page principale : App, et LiveUpdate qui note chaque appel
# (dans localStorage « __lu », pour les retrouver d'une page à l'autre). Ses réponses viennent de « __lu_reglages ».
FAUX = """if (window.top === window) {
  var reglages = function () { return JSON.parse(localStorage.getItem('__lu_reglages') || '{}'); };
  var noter = function (nom, arg) { var l = JSON.parse(localStorage.getItem('__lu') || '[]'); l.push([nom, arg === undefined ? null : arg]); localStorage.setItem('__lu', JSON.stringify(l)); };
  var lu = {};
  ['ready', 'getVersionCode', 'getBlockedBundles', 'getBundles', 'downloadBundle', 'setNextBundle', 'getNextBundle', 'getCurrentBundle', 'reload', 'reset'].forEach(function (m) {
    lu[m] = function (o) { noter(m, o); var R = reglages(); var r = {
      ready: { currentBundleId: null, previousBundleId: null, rollback: false },
      getVersionCode: { versionCode: String(R.natif || 12) },
      getBlockedBundles: { bundleIds: R.refuses || [] },
      getBundles: { bundleIds: R.presents || [] },
      getNextBundle: { bundleId: R.suivant || null },
      getCurrentBundle: { bundleId: R.actuel || null }
    }[m]; return Promise.resolve(r); };
  });
  window.Capacitor = { isNativePlatform: function () { return true; }, getPlatform: function () { return 'ios'; },
    isPluginAvailable: function (n) { return n === 'App' || n === 'LiveUpdate'; },
    Plugins: { LiveUpdate: lu, App: { getInfo: function () { return Promise.resolve({ version: '1.2.0' }); },
      addListener: function () { return { remove: function () {} }; } } } };
}"""


def construire():
    d = pathlib.Path(tempfile.mkdtemp(prefix="ludi-paquet-"))
    subprocess.run([sys.executable, str(RACINE / "appli/outils/embarquer.py"), "--sortie", str(d / "paquet")], check=True)
    return d / "paquet"


def servir(paquet):
    """Comme Capacitor (appli/ios/App/App/AppDelegate.swift, RouteurLudiworld) : une adresse sans extension sert
    l'index.html de son dossier, ou celui de la racine."""
    def gerer(route):
        chemin = route.request.url[len(HOTE):].split("?")[0].split("#")[0]
        f = paquet / chemin.lstrip("/")
        if not pathlib.PurePosixPath(chemin).suffix:
            f = f / "index.html" if (f / "index.html").exists() else paquet / "index.html"
        if not f.is_file():
            return route.fulfill(status=404, body="")
        types = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
                 ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json"}
        route.fulfill(status=200, body=f.read_bytes(), headers={"Content-Type": types.get(f.suffix, "application/octet-stream")})
    return gerer


def appels(page, nom=None):
    l = page.evaluate("JSON.parse(localStorage.getItem('__lu') || '[]')")
    return [a for a in l if nom is None or a[0] == nom]


def contexte(browser, paquet, liste, reglages):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.route("**/*", lambda r: r.abort())  # sans réseau
    ctx.route(HOTE + "/**", servir(paquet))
    vus = []

    def github(route):
        vus.append(route.request.url)
        route.fulfill(status=200, body=json.dumps(liste), headers={"Content-Type": "application/json", "Access-Control-Allow-Origin": "*"})
    ctx.route(LISTE, github)
    ctx.add_init_script("localStorage.setItem('__lu_reglages', %s);" % json.dumps(json.dumps(reglages)))
    ctx.add_init_script(FAUX)
    return ctx, vus


def attendre_calme(page, ms=5000):
    page.wait_for_timeout(ms)


def main():
    paquet = construire()
    v = json.loads((paquet / "paquet.json").read_text(encoding="utf-8"))["version"]
    print("paquet", v)
    jeux = json.loads((paquet / "jeux/index.json").read_text(encoding="utf-8"))["games"]
    verifier("chasseur-dragons.json" not in jeux and "tour-aimants.json" in jeux,
             "Chasseur de Dragons n'est pas dans l'appli iPhone (classée 4+), les autres jeux oui")
    verifier(not list(paquet.glob("jeux/chasseur-dragons*")) and not list(paquet.glob("jeux/img/chasseur-dragons*")),
             "ni sa fiche ni ses images dans le paquet")
    neuf, tres_neuf, vieux = plus_un(v), plus_un(v, 2), plus_un(v, -1)
    liste = [
        release(tres_neuf, min_natif=999),                      # trop neuf pour cet iPhone (min_natif)
        release(neuf, sha="b" * 64, signature="U0lH"),           # le bon
        release(vieux),                                          # plus vieux que la version en service
        release(plus_un(v, 3), corps="pas du JSON"),             # illisible
        release(plus_un(v, 4), nom="autre.zip"),                 # sans son zip
        {"tag_name": "v9.9.9", "body": "{}", "assets": []},     # pas un paquet
    ]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--mute-audio"])

        print("1. Un paquet plus récent : téléchargé, puis posé pour le prochain démarrage")
        ctx, vus = contexte(browser, paquet, liste, {"natif": 12})
        page = ctx.new_page()
        erreurs = []
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.goto(HOTE + "/")
        page.wait_for_url("**/app/**")
        page.wait_for_selector("#v-accueil:not([hidden])")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('__lu') || '[]').some(a => a[0] === 'setNextBundle')", timeout=15000)
        page.screenshot(path=str(sortie / "premier-ecran.png"))
        verifier(page.url.startswith(HOTE + "/app/"), "la racine du paquet mène à app/")
        verifier(len(appels(page, "ready")) == 1, "l'appli dit « prête » une fois, quand son premier écran est là")
        d = appels(page, "downloadBundle")
        verifier(len(d) == 1 and d[0][1] == {"url": "https://github.com/pikifou/ludiworld/releases/download/paquet-%s/paquet-%s.zip" % (neuf, neuf),
                                             "bundleId": "paquet-" + neuf, "checksum": "b" * 64, "signature": "U0lH"},
                 "elle télécharge le paquet " + neuf + " (ni le trop neuf, ni le vieux, ni les illisibles), avec empreinte et signature")
        verifier(appels(page, "setNextBundle") == [["setNextBundle", {"bundleId": "paquet-" + neuf}]], "et le pose pour le prochain démarrage")
        verifier(len(vus) == 1, "une seule lecture de la liste de GitHub")
        verifier(not appels(page, "reload"), "rien ne recharge l'appli tout de suite")

        print("2. Au retour dans l'appli : après 30 min dehors, le paquet attendu se pose ; pas pendant une partie")
        ctx.add_init_script("localStorage.setItem('__lu_reglages', %s);" % json.dumps(json.dumps({"natif": 12, "suivant": "paquet-" + neuf})))

        def dehors(page, minutes, occupe=False):
            page.evaluate("""([min, occupe]) => {
              if (occupe) window.LudiPaquet.occupe = () => true;
              Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
              document.dispatchEvent(new Event('visibilitychange'));
              const avant = Date.now; Date.now = () => avant() + min * 60000;
              Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
              document.dispatchEvent(new Event('visibilitychange'));
            }""", [minutes, occupe])
            page.wait_for_timeout(500)

        page2 = ctx.new_page()
        page2.on("pageerror", lambda e: erreurs.append(str(e)))
        page2.goto(HOTE + "/app/")
        page2.wait_for_selector("#v-accueil:not([hidden])")
        page2.evaluate("localStorage.setItem('__lu', '[]')")
        dehors(page2, 5)
        verifier(not appels(page2, "reload"), "5 min dehors : rien ne change")
        dehors(page2, 31, occupe=True)
        verifier(not appels(page2, "reload"), "31 min dehors, en pleine partie : rien ne change")
        page2.evaluate("window.LudiPaquet.occupe = () => false")
        dehors(page2, 31)
        verifier(len(appels(page2, "reload")) == 1, "31 min dehors, hors d'une partie : le paquet attendu se pose")
        page2.close()
        ctx.close()

        print("3. Un paquet déjà là, un paquet refusé, rien de plus récent")
        for nom, reglages, attendu in (
            ("déjà téléchargé : posé sans le retélécharger", {"natif": 12, "presents": ["paquet-" + neuf]}, ([], ["paquet-" + neuf])),
            ("refusé (revenu en arrière) : laissé de côté", {"natif": 12, "refuses": ["paquet-" + neuf]}, ([], [])),
            ("l'iPhone sait faire tourner le plus récent : c'est lui", {"natif": 1000}, (["paquet-" + tres_neuf], ["paquet-" + tres_neuf])),
        ):
            ctx, vus = contexte(browser, paquet, liste, reglages)
            page = ctx.new_page()
            page.on("pageerror", lambda e: erreurs.append(str(e)))
            page.goto(HOTE + "/app/")
            page.wait_for_selector("#v-accueil:not([hidden])")
            attendre_calme(page)
            telecharges = [a[1]["bundleId"] for a in appels(page, "downloadBundle")]
            poses = [a[1]["bundleId"] for a in appels(page, "setNextBundle")]
            verifier((telecharges, poses) == attendu, nom)
            ctx.close()

        ctx, vus = contexte(browser, paquet, [release(v), release(vieux)], {"natif": 12})
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.goto(HOTE + "/app/")
        page.wait_for_selector("#v-accueil:not([hidden])")
        attendre_calme(page)
        verifier(not appels(page, "downloadBundle") and not appels(page, "setNextBundle"), "rien de plus récent : rien ne bouge")
        ctx.close()

        print("4. Les pages du compte et des données disent « prête » elles-mêmes (un lien d'invitation peut ouvrir l'appli là)")
        ctx, vus = contexte(browser, paquet, [], {"natif": 12})
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.goto(HOTE + "/compte/#rejoindre=K7P2QM")
        page.wait_for_load_state("load")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('__lu') || '[]').some(a => a[0] === 'ready')", timeout=5000)
        verifier(page.url.startswith(HOTE + "/compte/"), "compte/ sert la page du compte (pas l'accueil)")
        verifier(page.locator("#espace").count() == 1, "c'est bien la page du compte")
        page.goto(HOTE + "/les-jeux/", wait_until="commit")
        page.wait_for_url("**/app/**")
        verifier(True, "une page du site absente du paquet mène à l'appli")
        ctx.close()

        print("5. Dans un navigateur (pas l'appli iPhone) : rien")
        ctx = browser.new_context()
        ctx.route("**/*", lambda r: r.abort())
        ctx.route(HOTE + "/**", servir(paquet))
        lus = []
        ctx.route(LISTE, lambda r: (lus.append(1), r.abort()))
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(str(e)))
        page.goto(HOTE + "/app/")
        page.wait_for_selector("#v-accueil:not([hidden])")
        page.goto(HOTE + "/compte/")
        page.wait_for_load_state("load")
        page.goto(HOTE + "/app/")
        page.wait_for_selector("#v-accueil:not([hidden])")
        attendre_calme(page)
        verifier(page.evaluate("window.LudiPaquet && window.LudiPaquet.actif") is False, "le module ne s'allume pas")
        verifier(not lus, "aucune lecture de GitHub")
        ctx.close()

        verifier(not erreurs, "aucune erreur dans les pages" + (" : " + " | ".join(erreurs[:3]) if erreurs else ""))
        browser.close()
    print()
    print("ÉCHECS : %d" % len(echecs) if echecs else "Tout est bon.")
    sys.exit(1 if echecs else 0)


if __name__ == "__main__":
    main()
