"""Les premiers pas (Julien, 11 décembre 2026, factory/pret-testeurs/premiers-pas/cahier-des-charges.md) dans le navigateur.

Usage : python tests/premiers_pas.py <sortie>
  Comme tests/inviter.py : sans réseau, navigateur muet, un faux Supabase (une maison par compte, les adultes).
  Captures téléphone (390 x 844) et tablette (1024 x 768) dans <sortie>.

Les cas :
  1. Un parent neuf, sans compte : la préparation, puis « C'est prêt » avec les trois cartes (« Il faut d'abord un compte »
     sous les deux dernières) ; « Ajouter un enfant » : prénom, jeux, temps de ce nouvel enfant, puis retour à « C'est prêt »,
     la carte cochée. « Inviter un parent » : création du compte, puis on arrive tout seul sur l'invitation.
  2. Côté parent, une maison déjà préparée (connectée avec Apple) : « Pour bien commencer » en haut de Mes jeux ; « Jouer sur
     un autre appareil » dit « avec Apple » ; « Ajouter un enfant » ouvre le formulaire ; « Pas pour moi » ; un deuxième
     appareil arrivé par la copie en ligne coche sa ligne ; « Masquer » retire le bloc, et le retire sur l'autre appareil.
  3. Le parent qui a été invité ne voit que « Jouer sur un autre appareil » ; celui qui a invité voit « Inviter un parent » coché.
  4. Après 14 jours, plus de bloc. Rien côté enfant.
"""
import json
import time

import captures as C  # noqa: E402  (lit sys.argv : <sortie>)
import inviter as I  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = C.OUT
JOUR = 24 * 3600 * 1000


class Faux(I.Faux):
    """Le jeton dit comment on s'est connecté (app_metadata.provider, comme Supabase) ; une inscription est confirmée tout de suite."""

    def jeton(self, email):
        charge = C.base64.urlsafe_b64encode(json.dumps({"sub": self.comptes[email]["id"], "email": email,
                                                        "app_metadata": {"provider": self.methodes.get(email, "email")}}).encode()).decode().rstrip("=")
        return "x." + charge + ".y"

    def route(self, route):
        req = route.request
        chemin = req.url[len(self.URL):]
        if req.method == "POST" and chemin.startswith("/auth/v1/signup"):
            corps = json.loads(req.post_data)
            self.compte(corps["email"])
            self.comptes[corps["email"]]["data"] = corps["data"]
            return self.repond(route, self.session(corps["email"]))
        return super().route(route)


def ouvrir(browser, fmt, nuage, email=None, store=None, url=None):
    ctx = C.contexte(browser, store, nuage=nuage, **I.FORMATS[fmt])
    ctx.add_init_script("window.LUDI_PREMIERS_PAS = true;")
    if email:
        c = nuage.comptes[email]
        sess = {"jeton": nuage.jeton(email), "renouveau": "r", "expire": 4102444800000, "id": c["id"], "email": email}
        lien = {"compte": c["id"], "active": True} if c["synchro"] else None
        ctx.add_init_script("if (!sessionStorage.getItem('seedSession')) { localStorage.setItem('ludiworld.session', %s); %s sessionStorage.setItem('seedSession', '1'); }" % (
            json.dumps(json.dumps(sess)), "localStorage.setItem('ludiworld.synchro', %s);" % json.dumps(json.dumps(lien)) if lien else ""))
    ctx.add_init_script("localStorage.setItem('ludiworld.lang', 'fr');")
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(url or C.APP)
    page.wait_for_timeout(500)
    return ctx, page, errs


def bloc(page):
    return page.locator("#v-parent .pa-pas")


def lignes(page):
    return [page.locator(".pa-pas-ligne").nth(i).get_attribute("data-pas") for i in range(page.locator(".pa-pas-ligne").count())]


def preparer(page, nom="Petit Loup"):
    page.click(".a-bienvenue .btn-sun")
    page.fill("#a-nom", nom)
    page.click(".a-nav .btn-sun")
    page.locator(".a-choisir").nth(0).click()
    page.click(".a-pied .btn-sun")
    page.click(".a-nav .btn-sun")
    for _ in range(2):
        for k in "1234":
            page.locator(".pin-keys button", has_text=k).first.click()
        page.wait_for_timeout(250)
    page.wait_for_selector(".a-fin")
    page.wait_for_timeout(900)  # les cartes montent


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        for fmt in I.FORMATS:
            # 1. Un parent neuf, sans compte.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, nuage)
            preparer(page)
            cartes = page.locator(".a-pas-carte")
            assert [cartes.nth(i).get_attribute("data-pas") for i in range(cartes.count())] == ["enfant", "appareil", "parent"]
            assert page.locator(".a-pas-carte .a-pas-note").count() == 2 and "Il faut d’abord un compte" in page.inner_text(".a-pas-parent")
            assert page.locator(".a-fin .btn-sun.big").bounding_box()["y"] < cartes.nth(0).bounding_box()["y"], "« Passer côté enfant » reste en haut"
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "rien ne dépasse en largeur"
            page.screenshot(path=str(OUT / f"pas-{fmt}-1-c-est-pret.png"), full_page=True)
            page.click("[data-pas-action=enfant]")
            assert "Nouvel enfant, étape 1 sur 3" in page.text_content(".a-etape")
            page.screenshot(path=str(OUT / f"pas-{fmt}-2-nouvel-enfant.png"))
            page.fill("#a-nom", "Lina")
            page.locator(".ages button", has_text="6").click()
            page.click(".a-nav .btn-sun")
            page.locator(".a-choisir").nth(1).click()
            page.click(".a-pied .btn-sun")
            assert "Ajouter Lina" in page.inner_text(".a-nav .btn-sun")
            page.click(".a-nav .btn-sun")
            page.wait_for_selector(".a-pas-enfant.fait")
            page.wait_for_timeout(1200)  # l'écran remonte
            f = C.stocke(page)
            assert [e["enfant"]["nom"] for e in f["enfants"]] == ["Petit Loup", "Lina"] and f["enfants"][1]["enfant"]["age"] == 6
            assert len(f["enfants"][1]["jeux"]) == 1 and f["actif"] == f["enfants"][0]["id"], "Lina a son jeu ; l'appareil reste à Petit Loup"
            assert "Fait" in page.inner_text(".a-pas-enfant") and page.locator(".a-pas-enfant s").count() == 1, "une coche, le mot barré et « Fait »"
            assert f["premiersPas"]["depuis"] > 0
            page.screenshot(path=str(OUT / f"pas-{fmt}-3-enfant-ajoute.png"), full_page=True)
            evts = [(e["evt"], e.get("details")) for e in page.evaluate("JSON.parse(localStorage.getItem('ludiworld.usage') || '[]')")]
            assert ("premiers_pas_vu", {"ou": "pret"}) in evts and ("premiers_pas_action", {"pas": "enfant", "ou": "pret"}) in evts, evts
            assert ("premiers_pas_fait", {"pas": "enfant"}) in evts and ("profil_cree", {"premier": False}) in evts, evts
            # « Inviter un parent » sans compte : on crée le compte, puis on arrive sur l'invitation, sans rien chercher.
            page.click("[data-pas-action=parent]")
            page.wait_for_selector("#f-creer:visible")
            page.fill("#c-email", "neuf@exemple.test")
            page.fill("#c-mdp", "motdepasse")
            page.check("#c-adulte")
            page.click("#f-creer button[type=submit]")
            page.wait_for_url("**/compte/#adultes", timeout=15000)
            page.wait_for_selector("#e-adultes:not([hidden])")
            page.wait_for_timeout(400)
            page.screenshot(path=str(OUT / f"pas-{fmt}-4-invitation-apres-compte.png"))
            assert not errs, errs
            ctx.close()

            # 2. Côté parent : une maison préparée, connectée avec Apple.
            nuage = Faux()
            J = "julien@privaterelay.appleid.com"
            nuage.compte(J, methode="apple")
            maison = I.foyer("2580", [I.enfant("j1", "Joshua", 8, 30, ["pluie-de-cochons"])], maj=2000)
            nuage.maisons[J] = {"etat": json.loads(json.dumps(maison)), "version": 3}
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, {"games": {}, "famille": maison})
            page.wait_for_selector("#v-enfant:not([hidden])")
            assert page.locator("#v-enfant .pa-pas, #v-enfant .a-pas").count() == 0, "rien côté enfant"
            I.cote_parent(page, "2580")
            assert bloc(page).count() == 1 and lignes(page) == ["enfant", "appareil", "parent"], lignes(page)
            assert bloc(page).bounding_box()["y"] < page.locator(".pa-carte-temps, .pa-ses-jeux").first.bounding_box()["y"], "en haut de Mes jeux"
            page.screenshot(path=str(OUT / f"pas-{fmt}-5-pour-bien-commencer.png"))
            page.click("[data-pas-action=appareil]")
            page.wait_for_selector("#autre-appareil[open]")
            page.wait_for_timeout(700)
            assert page.get_attribute("#autre-appareil [data-methode]", "data-methode") == "apple"
            assert "connectez-vous avec Apple" in page.inner_text("#autre-appareil").replace("\n", " "), page.inner_text("#autre-appareil")
            page.screenshot(path=str(OUT / f"pas-{fmt}-6-autre-appareil.png"))
            page.click("#autre-appareil .pa-retour-fermer")
            page.click("[data-pas-action=enfant]")
            page.wait_for_selector("#s-nouveau")
            assert page.locator("[data-onglet=reglages][aria-selected=true]").count() == 1
            page.screenshot(path=str(OUT / f"pas-{fmt}-7-ajouter-un-enfant.png"))
            C.onglet(page, "jeux")
            page.click("[data-pas-non=parent]")
            page.wait_for_timeout(300)
            assert lignes(page) == ["enfant", "appareil"], lignes(page)
            # Un deuxième appareil s'est connecté au même compte : sa ligne se coche après la synchro.
            nuage.maisons[J]["etat"]["appareils"] = {"aautre": int(time.time() * 1000)}
            nuage.maisons[J]["version"] += 1
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_selector(".pa-pas-ligne.fait[data-pas=appareil]", timeout=8000)
            assert len(C.stocke(page)["appareils"]) == 2
            page.screenshot(path=str(OUT / f"pas-{fmt}-8-appareil-coche.png"))
            page.click("[data-pas-masquer]")
            page.wait_for_timeout(300)
            assert bloc(page).count() == 0 and C.stocke(page)["premiersPas"]["masque"] > 0
            page.wait_for_timeout(2500)  # la synchro part
            assert nuage.maisons[J]["etat"]["premiersPas"].get("masque"), "« Masquer » part avec la copie en ligne"
            assert not errs, errs
            ctx.close()
            # L'autre appareil reçoit « Masquer » : pas de bloc chez lui non plus.
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, {"games": {}, "famille": maison})
            page.wait_for_timeout(1500)
            I.cote_parent(page, "2580")
            page.wait_for_timeout(800)
            assert bloc(page).count() == 0, "masqué pour toute la maison"
            ctx.close()

            # 3. Deux parents : celui qui a invité, celui qui a été invité.
            nuage = Faux()
            A = "ava@exemple.test"
            nuage.compte(J, methode="google")
            nuage.compte(A, methode="email")
            maison = I.foyer("2580", [I.enfant("j1", "Joshua", 8, 30, ["pluie-de-cochons"])], maj=2000)
            nuage.maisons[J] = {"etat": json.loads(json.dumps(maison)), "version": 3}
            nuage.membres[A] = {"maison": J, "nom": "Ava", "depuis": "2026-12-14T10:00:00"}
            ctx, page, errs = ouvrir(browser, fmt, nuage, A, {"games": {}, "famille": maison})
            I.cote_parent(page, "2580")
            page.wait_for_selector(".pa-pas-ligne[data-pas=appareil]")
            page.wait_for_function("document.querySelectorAll('.pa-pas-ligne').length === 1", timeout=5000)
            page.screenshot(path=str(OUT / f"pas-{fmt}-9-parent-invite.png"))
            ctx.close()
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, {"games": {}, "famille": maison})
            I.cote_parent(page, "2580")
            page.wait_for_selector(".pa-pas-ligne.fait[data-pas=parent]", timeout=5000)
            assert "Fait" in page.inner_text(".pa-pas-ligne[data-pas=parent]")
            page.screenshot(path=str(OUT / f"pas-{fmt}-10-parent-a-rejoint.png"))
            assert not errs, errs
            ctx.close()

            # 4. Quinze jours après : plus de bloc.
            vieux = json.loads(json.dumps(maison))
            vieux["premiersPas"] = {"depuis": int(time.time() * 1000) - 15 * JOUR}
            ctx, page, errs = ouvrir(browser, fmt, None, None, {"games": {}, "famille": vieux})
            I.cote_parent(page, "2580")
            assert bloc(page).count() == 0, "le bloc part seul après 14 jours"
            assert not errs, errs
            ctx.close()
        browser.close()
    print("OK : premiers pas, captures dans", OUT)


if __name__ == "__main__":
    run()
