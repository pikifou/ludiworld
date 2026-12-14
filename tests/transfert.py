"""Le transfert des sauvegardes des jeux, de pikifou.github.io vers jeux.ludiworld.app (Julien, 2026-12-14).

Usage : python tests/transfert.py
Sans réseau : ludiworld.app, pikifou.github.io/ludiworld/ et jeux.ludiworld.app/transfert-jeux.* sont servis depuis docs/.
Vérifie : les clés des jeux passent, celles de l'appli non, rien n'est écrasé, une seule fois par appareil,
rien depuis une autre adresse que ludiworld.app, et une page étrangère ne reçoit rien.
"""
import json
import mimetypes
import pathlib

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
MUET = "window.speechSynthesis && (window.speechSynthesis.speak = function () {});"


def fichier(route, chemin):
    chemin = chemin.split("?")[0].split("#")[0]
    if chemin.endswith("/"):
        chemin += "index.html"
    f = DOCS / chemin.lstrip("/")
    if not f.is_file():
        return route.fulfill(status=404, body="")
    return route.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")


def contexte(browser):
    ctx = browser.new_context(service_workers="block")
    ctx.route("https://ludiworld.app/**", lambda r: fichier(r, r.request.url[len("https://ludiworld.app"):]))
    ctx.route("https://pikifou.github.io/ludiworld/**", lambda r: fichier(r, r.request.url[len("https://pikifou.github.io/ludiworld"):]))
    ctx.route("https://jeux.ludiworld.app/**", lambda r: fichier(r, r.request.url[len("https://jeux.ludiworld.app"):]))
    ctx.route("https://etranger.example/**", lambda r: r.fulfill(body="""<!doctype html><script>
      window.recu = null; addEventListener('message', function (e) { window.recu = e.data; });
    </script><iframe src="https://pikifou.github.io/ludiworld/transfert-jeux.html#lire"></iframe>""", content_type="text/html"))
    ctx.add_init_script(MUET + "window.LUDI_DEMENAGER = false;")
    return ctx


def stockage(ctx, adresse):
    p = ctx.new_page()
    p.goto(adresse)
    d = p.evaluate("() => Object.assign({}, localStorage)")
    p.close()
    return d


def semer(ctx, adresse, cles):
    p = ctx.new_page()
    p.goto(adresse)
    p.evaluate("c => { for (var k in c) localStorage.setItem(k, c[k]); }", cles)
    p.close()


ANCIEN = "https://pikifou.github.io/ludiworld/transfert-jeux.html"
NOUVEAU = "https://jeux.ludiworld.app/transfert-jeux.html"

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--mute-audio"])

    # 1. Le transfert depuis l'appli sur ludiworld.app
    ctx = contexte(browser)
    semer(ctx, ANCIEN, {"pluie-de-cochons.sauvegarde": json.dumps({"niveau": 7}), "feu.partie": "abc",
                        "deja-la": "ancien", "ludiworld.v1": "{\"foyer\":\"ancien\"}"})
    semer(ctx, NOUVEAU, {"deja-la": "nouveau"})
    page = ctx.new_page()
    page.goto("https://ludiworld.app/app/")
    page.wait_for_function("() => !!localStorage.getItem('ludiworld.transfertJeux')", timeout=15000)
    assert page.locator("iframe[src*='transfert-jeux']").count() == 0, "les cadres cachés restent"
    nouveau = stockage(ctx, NOUVEAU)
    assert nouveau.get("pluie-de-cochons.sauvegarde") == json.dumps({"niveau": 7}), nouveau
    assert nouveau.get("feu.partie") == "abc", nouveau
    assert nouveau.get("deja-la") == "nouveau", "une clé déjà là a été écrasée"
    assert "ludiworld.v1" not in nouveau, "la mémoire de l'appli est partie avec les jeux"
    print("ok  transfert : clés des jeux copiées, rien d'écrasé, l'appli reste")

    # 2. Une seule fois : une nouvelle partie à l'ancienne adresse ne repart pas
    semer(ctx, ANCIEN, {"chemin-du-roi.partie": "x"})
    page.reload()
    page.wait_for_timeout(6000)
    assert "chemin-du-roi.partie" not in stockage(ctx, NOUVEAU), "le transfert a recommencé"
    print("ok  une seule fois par appareil")
    ctx.close()

    # 3. Rien d'écrit sur l'appareil quand l'ancienne adresse est vide, mais le transfert est noté fait
    ctx = contexte(browser)
    page = ctx.new_page()
    page.goto("https://ludiworld.app/app/")
    page.wait_for_function("() => !!localStorage.getItem('ludiworld.transfertJeux')", timeout=15000)
    assert stockage(ctx, NOUVEAU) == {}
    print("ok  rien à transférer : noté fait, rien écrit")
    ctx.close()

    # 4. Depuis une autre adresse (l'ancienne appli), rien ne part
    ctx = contexte(browser)
    semer(ctx, ANCIEN, {"pluie-de-cochons.sauvegarde": "7"})
    page = ctx.new_page()
    page.goto("https://pikifou.github.io/ludiworld/app/")
    page.wait_for_timeout(6000)
    assert page.locator("iframe[src*='transfert-jeux']").count() == 0
    assert not page.evaluate("() => localStorage.getItem('ludiworld.transfertJeux')")
    print("ok  rien depuis une autre adresse que ludiworld.app")

    # 5. Une page étrangère qui charge le cadre ne reçoit rien
    page = ctx.new_page()
    page.goto("https://etranger.example/")
    page.wait_for_timeout(1500)
    assert page.evaluate("() => window.recu") is None, "une page étrangère a lu les sauvegardes"
    print("ok  une page étrangère ne reçoit rien")
    ctx.close()
    browser.close()
print("transfert : tout est bon")
