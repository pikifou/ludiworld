"""Le retour du parent (décision 23 de Julien, 3 décembre 2026) dans le navigateur : le pouce côté parent (« Dernières parties »)
et sur l'écran du soir, la question à 7 jours, « Un avis ? » dans le bandeau et son formulaire, la lecture dans le bureau.

Usage : python tests/retours.py <sortie> [<dossier des clones des jeux>]
  Comme tests/captures.py : sans réseau (le site est servi depuis le disque), navigateur muet, un faux Supabase.
  Captures téléphone (390 x 844) et tablette (1024 x 768) de chaque élément dans <sortie>.
"""
import datetime
import json
import sys

import captures as C  # noqa: E402  (lit sys.argv : <sortie> [<jeux>])
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = C.OUT
MIN = 60000
FORMATS = {
    "telephone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "tablette": dict(viewport={"width": 1024, "height": 768}, device_scale_factor=2, has_touch=True),
}
SESSION_EMAIL = "julien.parent@exemple.test"


def cle(d):
    return f"{d.year}-{d.month}-{d.day}"


def pin():
    h = 2166136261
    for c in "ludiworld:" + C.PIN:
        h = ((h ^ ord(c)) * 16777619) & 0xFFFFFFFF
    return format(h, "x")


def stats(parties):
    """parties : { jeu: { jour (date): minutes } } -> les statistiques d'un enfant, comme l'appli les garde."""
    out = {}
    for jeu, jours in parties.items():
        days = {cle(j): m * MIN for j, m in jours.items()}
        out[jeu] = {"ms": sum(days.values()), "sessions": len(days), "days": days, "scores": {}, "progress": {}, "kit": False}
    return out


def foyer(prepare_il_y_a=8, parties=None, limite=120, mesures=True, deux=False):
    """Un foyer déjà préparé (code 2580) : Malo, 7 ans ; avec deux=True, aussi Inès, 9 ans, arrivée il y a 2 jours."""
    maintenant = datetime.datetime.now()
    cree = int((maintenant - datetime.timedelta(days=prepare_il_y_a)).timestamp() * 1000)
    regles = {"ecole": limite, "libre": limite, "joursLibres": [0, 3, 6], "fin": "douce", "grace": 10, "bonus": None, "fini": None}
    jeux = {"pluie-de-cochons": {"max": None}, "tour-aimants": {"max": None}, "chemin-du-roi": {"max": None}, "monde-a-la-craie": {"max": None}}
    enfants = [{"id": "e1", "enfant": {"nom": "Malo", "age": 7}, "jeux": jeux, "regles": regles, "games": stats(parties or {}), "maj": cree}]
    if deux:
        ajout = int((maintenant - datetime.timedelta(days=2)).timestamp() * 1000)
        enfants.append({"id": "e2", "cree": ajout, "enfant": {"nom": "Inès", "age": 9}, "jeux": {"chemin-du-roi": {"max": None}},
                        "regles": regles, "games": stats({"chemin-du-roi": {datetime.date.today(): 9}}), "maj": ajout})
    f = {"v": 2, "cree": cree, "maj": cree, "pin": pin(), "protege": True, "enfants": enfants, "actif": "e1"}
    if not mesures:
        f["mesures"] = False
    return {"games": {}, "famille": f}


AUJ = datetime.date.today()
HIER = AUJ - datetime.timedelta(days=1)
PARTIES = {"pluie-de-cochons": {AUJ: 12}, "tour-aimants": {AUJ: 6}}


class Faux(C.FauxSupabase):
    """Le faux Supabase de captures.py, plus « Un avis ? » et la lecture du bureau (comme la migration 20261203120000_retours.sql)."""

    def __init__(self):
        super().__init__()
        self.messages = []
        self.panne = False   # True : le réseau ne passe pas

    def route(self, route):
        req = route.request
        fn = req.url[len(self.URL):].replace("/rest/v1/rpc/", "")
        if req.method == "POST" and fn == "envoyer_message":
            if self.panne:
                return route.abort("internetdisconnected")
            corps = json.loads(req.post_data)
            email = self.qui(route)
            if corps.get("p_repondre") and not email:
                return self.repond(route, {"message": "connexion requise"}, 401)
            self.messages.append({"corps": corps, "compte": email})
            return self.repond(route, "30000000-0000-4000-8000-000000000009")
        if req.method == "POST" and fn in ("bureau_messages", "bureau_retours", "bureau_message_lu"):
            if self.qui(route) != "patron@exemple.test":
                return self.repond(route, {"message": "reserve au bureau"}, 403)
            if fn == "bureau_messages":
                return self.repond(route, [
                    {"id": "m1", "cree_le": "2026-12-03T18:00:00Z", "texte": "<img src=x onerror=\"window.XSS=1\">La Tour plante sur ma vieille tablette.",
                     "langue": "fr", "format": "tablette", "version": "0.12.26", "email": "parent@exemple.test", "lu_le": None},
                    {"id": "m2", "cree_le": "2026-12-03T09:00:00Z", "texte": "Mon fils adore le soleil qui descend.", "langue": "fr",
                     "format": "telephone", "version": "0.12.26", "email": None, "lu_le": None},
                    {"id": "m3", "cree_le": "2026-12-01T09:00:00Z", "texte": "Already read.", "langue": "en", "format": None, "version": None,
                     "email": None, "lu_le": "2026-12-02T09:00:00Z"}])
            if fn == "bureau_message_lu":
                return self.repond(route, True)
            return self.repond(route, {"depuis": "2026-09-04",
                                       "pouces": [{"jeu": "pluie-de-cochons", "oui": 14, "non": 3, "total": 17, "parent": 9, "soir": 8, "enfants": 11},
                                                  {"jeu": "tour-aimants", "oui": 4, "non": 5, "total": 9, "parent": 6, "soir": 3, "enfants": 7}],
                                       "j7": {"oui": 6, "non": 2, "nsp": 1}})
        return super().route(route)


def ouvrir(browser, fmt, store, nuage=None, session=False, lang="fr"):
    ctx = C.contexte(browser, store, nuage=nuage, **FORMATS[fmt])
    if session:
        nuage.comptes[SESSION_EMAIL] = {"id": "u-1", "mdp": "x", "confirme": True, "synchro": False, "nouvelles": False, "data": {}}
        sess = {"jeton": nuage.jeton(SESSION_EMAIL), "renouveau": "r", "expire": 4102444800000, "id": "u-1", "email": SESSION_EMAIL}
        ctx.add_init_script("if (!sessionStorage.getItem('seedSession')) { localStorage.setItem('ludiworld.session', %s); sessionStorage.setItem('seedSession', '1'); }" % json.dumps(json.dumps(sess)))
    ctx.add_init_script("localStorage.setItem('ludiworld.lang', %s);" % json.dumps(lang))
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(C.APP)
    page.wait_for_selector("#v-enfant:not([hidden])")
    page.wait_for_timeout(300)
    return ctx, page, errs


def cote_parent(page):
    page.focus("#e-parents")
    page.keyboard.press("Enter")
    page.wait_for_selector("#gate[open]")
    C.code(page, C.PIN)
    C.parent(page)
    page.wait_for_timeout(600)


def file_usage(page):
    return page.evaluate("JSON.parse(localStorage.getItem('ludiworld.usage') || '[]')")


def retours(page):
    return page.evaluate("JSON.parse(localStorage.getItem('ludiworld.v1')).retours || {}")


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        for fmt in FORMATS:
            # 1. Côté parent, sans compte : la question à 7 jours et « Dernières parties » en haut de Mes jeux, « Un avis ? » dans le bandeau.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties=PARTIES), nuage=nuage)
            cote_parent(page)
            semaine = page.locator(".pa-rejouer")
            assert semaine.count() == 1 and "Cette semaine, Malo vous a demandé de rejouer" in semaine.inner_text(), "la question à 7 jours, au 8e jour"
            assert [b.inner_text() for b in semaine.locator("button").all()] == ["Oui", "Non", "Je ne sais pas"]
            bloc = page.locator(".pa-dernieres")
            assert bloc.count() == 1, "« Dernières parties » au premier passage : les jeux joués aujourd'hui"
            assert "Dernières parties" in bloc.inner_text() and "Ces jeux vous plaisent, pour Malo" in bloc.inner_text()
            lignes = bloc.locator(".pa-partie")
            assert lignes.count() == 2, lignes.count()
            assert "aujourd’hui · 12 min" in lignes.nth(0).inner_text(), lignes.nth(0).inner_text()
            # L'ordre en haut de Mes jeux : la question, les dernières parties, puis la carte du jour.
            ys = [page.locator(s).bounding_box()["y"] for s in (".pa-rejouer", ".pa-dernieres", ".pa-jour")]
            assert ys == sorted(ys), ys
            # Les deux pouces : même couleur, la forme (le pouce tourné) et le mot (lu à voix haute partout, écrit quand il y a la place).
            oui, non = lignes.nth(0).locator("[data-pouce=oui]"), lignes.nth(0).locator("[data-pouce=non]")
            assert oui.evaluate("e => getComputedStyle(e).color") == non.evaluate("e => getComputedStyle(e).color")
            assert oui.evaluate("e => getComputedStyle(e).backgroundColor") == non.evaluate("e => getComputedStyle(e).backgroundColor")
            assert non.locator(".pouce-bas").count() == 1 and oui.locator(".pouce-bas").count() == 0
            assert oui.get_attribute("aria-label") == "Oui, Pluie de Cochons lui plaît"
            mot_visible = oui.locator(".pouce-mot").bounding_box()["width"] > 2
            assert mot_visible == (fmt == "tablette"), (fmt, "les mots à côté des pouces sur tablette seulement")
            # « Un avis ? » dans le bandeau, à côté de « Se connecter », sans pousser les onglets sur une deuxième ligne.
            avis = page.locator("#pa-un-avis")
            assert avis.is_visible() and avis.get_attribute("title") == "Un avis ?"
            barre = page.get_attribute(".pa-barre", "class")
            assert "pa-deux-lignes" not in barre, ("les onglets restent sur la ligne du logo", fmt, barre)
            page.screenshot(path=str(OUT / f"retours-{fmt}-1-mes-jeux.png"))
            # Pouce levé pour Pluie de Cochons : la ligne s'en va, le fait part sans nom.
            oui.click()
            page.wait_for_timeout(150)
            assert bloc.locator(".pa-partie").count() == 1 and bloc.locator("[data-jeu=pluie-de-cochons]").count() == 0
            f = [e for e in file_usage(page) if e["evt"] == "avis_pouce"]
            assert len(f) == 1 and f[0]["jeu"] == "pluie-de-cochons" and f[0]["details"] == {"oui": True, "ou": "parent"} and f[0].get("profil"), f
            assert "Malo" not in json.dumps(file_usage(page)), "jamais le prénom"
            # La question à 7 jours : « Oui ». La carte s'en va, la réponse est notée dans le foyer et part sans nom.
            semaine.locator("[data-rejouer=oui]").click()
            page.wait_for_timeout(200)
            assert page.locator(".pa-rejouer").count() == 0
            j7 = [e for e in file_usage(page) if e["evt"] == "rejouer_semaine"]
            assert len(j7) == 1 and j7[0]["details"] == {"reponse": "oui"} and "jeu" not in j7[0], j7
            assert C.stocke(page)["enfants"][0]["j7"] == cle(AUJ)
            page.screenshot(path=str(OUT / f"retours-{fmt}-2-apres-reponses.png"))
            # Le côté parent rouvert : la Tour attend toujours ; la question à 7 jours ne revient pas.
            page.click("#pa-rendre")
            page.wait_for_selector("#v-enfant:not([hidden])")
            cote_parent(page)
            assert page.locator(".pa-rejouer").count() == 0, "une seule fois par enfant"
            assert page.locator(".pa-dernieres .pa-partie").count() == 1 and page.locator(".pa-dernieres [data-jeu=tour-aimants]").count() == 1
            # La croix ferme le bloc ; il ne revient pas sans nouvelle partie.
            page.click(".pa-dernieres .pa-retour-fermer")
            assert page.locator(".pa-dernieres").count() == 0
            page.click("#pa-rendre")
            page.wait_for_selector("#v-enfant:not([hidden])")
            page.evaluate("ludiDemo.ajouter('chemin-du-roi', 4)")
            cote_parent(page)
            assert page.locator(".pa-dernieres .pa-partie").count() == 1 and page.locator(".pa-dernieres [data-jeu=chemin-du-roi]").count() == 1, "une nouvelle partie : une nouvelle ligne"
            assert "Ce jeu vous plaît, pour Malo" in page.inner_text(".pa-dernieres")

            # 2. Le formulaire « Un avis ? » sans compte : un champ, « Envoyer » ; pas de « Me répondre ». Ne part pas vide.
            page.click("#pa-un-avis")
            page.wait_for_selector("#avis[open]")
            page.wait_for_timeout(450)   # la fenêtre monte
            assert page.locator("#avis-repondre").count() == 0, "sans compte : pas de « Me répondre »"
            assert page.get_attribute("#avis-texte", "placeholder") == "Ce qui marche, ce qui coince, une idée…"
            assert "Julien lit chaque message" not in page.inner_text("#avis")
            assert page.locator(".avis-envoyer").is_disabled(), "rien à envoyer"
            page.fill("#avis-texte", "Le soleil qui descend, c'est parfait pour nous.")
            page.screenshot(path=str(OUT / f"retours-{fmt}-3-avis-sans-compte.png"))
            page.click(".avis-envoyer")
            page.wait_for_selector(".avis-merci")
            m = nuage.messages[-1]
            assert m["compte"] is None and m["corps"]["p_repondre"] is False and m["corps"]["p_texte"].startswith("Le soleil"), m
            assert m["corps"]["p_format"] == ("telephone" if fmt == "telephone" else "tablette"), m
            page.screenshot(path=str(OUT / f"retours-{fmt}-4-avis-envoye.png"))
            page.click(".avis-merci ~ .avis-envoyer")
            assert page.locator("#avis[open]").count() == 0
            # « Un avis ? » sur les quatre onglets.
            for o in ("catalogue", "temps", "reglages"):
                C.onglet(page, o)
                assert page.locator("#pa-un-avis").is_visible(), o
            ctx.close()
            assert not errs, errs

            # 3. Connecté (pastille « Connecté », plus large) : en 1024 de large, la bulle seule, les onglets toujours sur une ligne.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties=PARTIES), nuage=nuage, session=True)
            cote_parent(page)
            barre = page.get_attribute(".pa-barre", "class")
            assert "pa-deux-lignes" not in barre, ("connecté : toujours une seule ligne", fmt, barre)
            if fmt == "tablette":
                assert "pa-un-avis-court" in barre, "la place manque : la bulle sans les mots"
                assert page.locator("#pa-un-avis .pa-un-avis-mot").bounding_box()["width"] <= 2
            ba, bq = page.locator("#pa-un-avis").bounding_box(), page.locator("#pa-qui .lw-qui").bounding_box()
            assert not C.croise(ba, bq) and ba["x"] + ba["width"] <= FORMATS[fmt]["viewport"]["width"], (ba, bq)
            page.screenshot(path=str(OUT / f"retours-{fmt}-5-connecte.png"))
            page.click("#pa-un-avis")
            page.wait_for_selector("#avis[open]")
            page.wait_for_timeout(450)   # la fenêtre monte
            rep = page.locator("label.avis-repondre")
            assert rep.count() == 1 and not page.is_checked("#avis-repondre") and "Me répondre à " in rep.inner_text(), "connecté : « Me répondre à … », décoché au départ"
            assert SESSION_EMAIL not in rep.inner_text(), "l'adresse est masquée"
            page.fill("#avis-texte", "La Tour plante sur ma vieille tablette.")
            page.screenshot(path=str(OUT / f"retours-{fmt}-6-avis-connecte.png"))
            page.check("#avis-repondre")
            page.click(".avis-envoyer")
            page.wait_for_selector(".avis-merci")
            m = nuage.messages[-1]
            assert m["compte"] == SESSION_EMAIL and m["corps"]["p_repondre"] is True, m
            page.click(".avis-inner .pa-retour-fermer")
            # Laissé décoché (comme au départ) : le message part sans le compte.
            page.click("#pa-un-avis")
            page.fill("#avis-texte", "Sans réponse, merci.")
            assert not page.is_checked("#avis-repondre"), "la case revient décochée"
            page.click(".avis-envoyer")
            page.wait_for_selector(".avis-merci")
            assert nuage.messages[-1]["compte"] is None and nuage.messages[-1]["corps"]["p_repondre"] is False, nuage.messages[-1]
            page.click(".avis-inner .pa-retour-fermer")
            # Hors ligne : rien ne part, le message reste dans le champ.
            nuage.panne = True
            page.click("#pa-un-avis")
            page.fill("#avis-texte", "Un message écrit dans le train.")
            page.click(".avis-envoyer")
            page.wait_for_selector(".avis-msg:not(:empty)")
            assert "pas de réseau" in page.inner_text(".avis-msg") and page.input_value("#avis-texte") == "Un message écrit dans le train."
            nuage.panne = False
            ctx.close()
            assert not errs, errs

            # 4. L'écran du soir : le temps du jour est fini. Sous la liste des jeux du jour, « Pour les parents » et un pouce par jeu.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties={"pluie-de-cochons": {AUJ: 38}, "tour-aimants": {AUJ: 24}}, limite=60), nuage=nuage)
            page.wait_for_selector("#e-dodo:not([hidden]) .dodo-parents")
            page.wait_for_timeout(2500)   # l'écran du soir tombe en place
            soir = page.locator(".dodo-parents")
            assert "Pour les parents" in soir.inner_text() and "Ces jeux vous plaisent, pour Malo" in soir.inner_text()
            assert soir.locator("li").count() == 2
            assert page.locator(".dodo-liste").bounding_box()["y"] < soir.bounding_box()["y"], "sous la liste des jeux du jour"
            soir.scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / f"retours-{fmt}-7-soir.png"))
            soir.locator("[data-jeu=tour-aimants] [data-pouce=non]").click()
            assert soir.locator("li").count() == 1
            f = [e for e in file_usage(page) if e["evt"] == "avis_pouce"]
            assert len(f) == 1 and f[0]["jeu"] == "tour-aimants" and f[0]["details"] == {"oui": False, "ou": "soir"}, f
            soir.locator("[data-pouce=oui]").click()
            assert page.locator(".dodo-parents").count() == 0, "tout répondu : la partie des parents s'en va"
            # Côté parent ensuite : les parties répondues le soir ne se redemandent pas.
            cote_parent(page)
            assert page.locator(".pa-dernieres").count() == 0, "déjà répondu sur l'écran du soir"
            ctx.close()
            assert not errs, errs

            # 5. Statistiques refusées : ni pouce ni question, nulle part. « Un avis ? » reste (c'est un message, pas une mesure).
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties={"pluie-de-cochons": {AUJ: 70}}, limite=60, mesures=False), nuage=nuage)
            page.wait_for_selector("#e-dodo:not([hidden])")
            assert page.locator(".dodo-parents").count() == 0, "refusé : pas de pouce le soir"
            cote_parent(page)
            assert page.locator(".pa-rejouer").count() == 0 and page.locator(".pa-dernieres").count() == 0, "refusé : ni question ni pouce"
            assert page.locator("#pa-un-avis").is_visible()
            ctx.close()
            assert not errs, errs

            # 6. Deux enfants : le bloc est celui de l'enfant regardé, avec son prénom. Inès est arrivée il y a 2 jours : pas de question.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties={"pluie-de-cochons": {AUJ: 12}}, deux=True), nuage=nuage)
            cote_parent(page)
            assert page.locator(".pa-dernieres [data-jeu=pluie-de-cochons]").count() == 1 and "pour Malo" in page.inner_text(".pa-dernieres")
            page.locator("#pa-enfants button", has_text="Inès").click()
            page.wait_for_timeout(200)
            assert page.locator(".pa-rejouer").count() == 0, "Inès : pas encore 7 jours"
            assert "Ce jeu vous plaît, pour Inès" in page.inner_text(".pa-dernieres") and page.locator(".pa-dernieres [data-jeu=chemin-du-roi]").count() == 1
            page.locator(".pa-dernieres [data-pouce=oui]").click()
            ev = [e for e in file_usage(page) if e["evt"] == "avis_pouce"][-1]
            profils = page.evaluate("JSON.parse(localStorage.getItem('ludiworld.appareil')).profils")
            assert ev["profil"] == profils["e2"] and ev["jeu"] == "chemin-du-roi", (ev, profils)
            page.locator("#pa-enfants button", has_text="Malo").click()
            page.wait_for_timeout(200)
            assert page.locator(".pa-rejouer").count() == 1 and page.locator(".pa-dernieres [data-jeu=pluie-de-cochons]").count() == 1
            page.screenshot(path=str(OUT / f"retours-{fmt}-8-deux-enfants.png"))
            ctx.close()
            assert not errs, errs

            # 7. En anglais, connecté : « Feedback? » ; la question et les pouces.
            nuage = Faux()
            ctx, page, errs = ouvrir(browser, fmt, foyer(parties={"pluie-de-cochons": {HIER: 15}, "tour-aimants": {AUJ: 5}}), nuage=nuage, session=True, lang="en")
            # Pas de photo d'une visite : seulement les jeux d'aujourd'hui. Hier compte à partir d'une visite (ici, après la première).
            cote_parent(page)
            assert "This week, did Malo ask you to play again?" in page.inner_text(".pa-rejouer")
            assert "Do you like this game for Malo?" in page.inner_text(".pa-dernieres")
            assert page.get_attribute("#pa-un-avis", "title") == "Feedback?"
            assert "pa-deux-lignes" not in page.get_attribute(".pa-barre", "class")
            page.screenshot(path=str(OUT / f"retours-{fmt}-9-anglais.png"))
            ctx.close()
            assert not errs, errs

        # 8. Le bureau : les messages à lire (le texte reste du texte), la question à 7 jours, les pouces par jeu.
        nuage = Faux()
        nuage.comptes["patron@exemple.test"] = {"id": "u-patron", "mdp": "x", "confirme": True, "synchro": False, "nouvelles": False, "data": {}}
        ctx = C.contexte(browser, nuage=nuage, viewport={"width": 1366, "height": 900})
        sess = {"jeton": nuage.jeton("patron@exemple.test"), "renouveau": "r", "expire": 4102444800000, "id": "u-patron", "email": "patron@exemple.test"}
        ctx.add_init_script("localStorage.setItem('ludiworld.session', %s);" % json.dumps(json.dumps(sess)))
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(C.BASE + "/ludiworld/bureau/#retours")
        page.wait_for_selector("#re-pouces tbody tr")
        page.wait_for_selector(".b-message")
        assert page.inner_text("#re-messages-t") == "Messages à lire (2)" and page.inner_text("#re-lus-t") == "Messages déjà lus (1)"
        assert page.evaluate("window.XSS") is None and "<img" in page.inner_text("#re-messages"), "le message reste du texte"
        assert page.locator("#re-messages a[href='mailto:parent@exemple.test']").count() == 1, "l'adresse seulement pour « Me répondre »"
        assert "Oui, a demandé à rejouer" in page.inner_text("#re-j7") and "6 (67 %)" in page.inner_text("#re-j7")
        assert "Pluie de Cochons" in page.inner_text("#re-pouces") and "82 %" in page.inner_text("#re-pouces")
        page.screenshot(path=str(OUT / "retours-bureau.png"), full_page=True)
        page.goto(C.BASE + "/ludiworld/bureau/#apercu")
        page.wait_for_selector("#ap-attente a[href='#retours']")
        assert page.inner_text("#ap-attente a[href='#retours']").startswith("2")
        ctx.close()
        assert not errs, errs
        browser.close()
    print("OK : le retour du parent (pouce côté parent et le soir, question à 7 jours, « Un avis ? », bureau)")


if __name__ == "__main__":
    run()
