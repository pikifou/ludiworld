"""« Se déconnecter » sur un appareil préparé (Julien, 2026-12-14) : l'appareil oublie tout et revient au premier écran.

Ce que captures.py ne couvre pas : la copie en ligne active (pas d'avertissement, rien n'est perdu) et le bouton
« Se déconnecter » de la page du compte. Lancer : python tests/deconnexion.py <sortie>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import captures as C  # noqa: E402  (lit sys.argv : <sortie>)
import inviter as I  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = C.OUT


def vide(page):
    return page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('ludiworld.') && "
                         "!['ludiworld.lang','ludiworld.transfertJeux','ludiworld.demenagement','ludiworld.paquet','ludiworld.usage','ludiworld.appareil'].includes(k))")


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        for fmt in I.FORMATS:
            for synchro in (True, False):
                nuage = I.Faux()
                nuage.compte("julien@exemple.test", synchro=synchro)
                store = C.famille()
                ctx, page, errs = I.ouvrir(browser, fmt, nuage, email="julien@exemple.test", store=store, url=I.SITE + "compte/#espace")
                # Le côté parent a été ouvert avec le code juste avant (sinon la page du compte le demande)
                page.evaluate("sessionStorage.setItem('ludiworld.parent', String(Date.now()))")
                page.reload()
                page.wait_for_selector("#e-sortir:visible")
                dialogues = []
                page.on("dialog", lambda d: (dialogues.append(d.message), d.accept()))
                page.click("#e-sortir")
                page.wait_for_selector("#v-accueil:not([hidden]) .a-texte")
                assert "/ludiworld/app/" in page.url, page.url
                assert page.evaluate("localStorage.getItem('ludiworld.v1')") is None, "l'appareil a tout oublié"
                assert page.evaluate("localStorage.getItem('ludiworld.session')") is None
                assert vide(page) == [], vide(page)
                assert any(c.startswith("/auth/v1/logout") for c in nuage.appels), "la session est fermée chez Supabase"
                if synchro:
                    assert dialogues == [], ("copie en ligne active : rien n'est perdu, pas d'avertissement", dialogues)
                else:
                    assert len(dialogues) == 1 and "perdus" in dialogues[0], dialogues
                assert not errs, errs
                page.screenshot(path=str(OUT / f"deconnexion-{fmt}-{'copie' if synchro else 'sans-copie'}.png"))
                ctx.close()
        browser.close()
    print("OK : déconnexion, captures dans", OUT)


if __name__ == "__main__":
    run()
