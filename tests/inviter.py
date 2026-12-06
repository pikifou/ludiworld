"""Inviter un autre parent (Julien, 6 décembre 2026, factory/audits/parents/plan3/inviter-un-parent.md) dans le navigateur.

Usage : python tests/inviter.py <sortie>
  Comme tests/captures.py : sans réseau (le site est servi depuis le disque), navigateur muet, un faux Supabase qui garde
  une maison par compte (comme la migration 20261206120000_inviter_parent.sql ; les vraies règles d'accès sont vérifiées
  à part dans supabase/verifier.mjs). Captures téléphone (390 x 844) et tablette (1024 x 768) de chaque écran dans <sortie>.

Les cas :
  1. Julien invite depuis Réglages : un code court et un lien.
  2. Ava a déjà un compte et sa maison (Josh, le même enfant, et Lina) sur un appareil préparé : « Rejoindre un autre parent »
     dans Réglages, le code tapé en minuscules, « Ce qui va se passer », le même enfant réuni, Lina qui arrive, les règles
     et le code de Julien, sa copie en ligne effacée après la réunion. Julien voit « Avec vous : Ava ».
  3. Un compte neuf sur un appareil vide : le premier écran propose de rejoindre ; après la connexion, la question
     « Un autre parent… ? » ; un code faux, puis le bon ; rien à apparier ; aucune préparation.
  4. Le lien sans compte : il faut un compte d'abord, le code attend.
  5. Une maison déjà partagée ne se réunit pas : on dit pourquoi et quoi faire.
"""
import datetime
import json
import sys

import captures as C  # noqa: E402  (lit sys.argv : <sortie>)
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = C.OUT
FORMATS = {
    "telephone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "tablette": dict(viewport={"width": 1024, "height": 768}, device_scale_factor=2, has_touch=True),
}
SITE = C.BASE + "/ludiworld/"
LETTRES = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def hache(pin):
    h = 2166136261
    for c in "ludiworld:" + pin:
        h = ((h ^ ord(c)) * 16777619) & 0xFFFFFFFF
    return format(h, "x")


def enfant(id_, nom, age, ecole, jeux, games=None, maj=1000):
    return {"id": id_, "maj": maj, "cree": maj, "enfant": {"nom": nom, "age": age}, "jeux": {j: {"max": None} for j in jeux},
            "regles": {"ecole": ecole, "libre": ecole, "joursLibres": [0, 3, 6], "fin": "douce", "grace": 10, "bonus": None, "fini": None},
            "games": games or {}}


def foyer(pin, enfants, maj=1000):
    return {"v": 2, "cree": maj, "maj": maj, "pin": hache(pin), "protege": True, "enfants": enfants, "actif": enfants[0]["id"] if enfants else None}


class Faux(C.FauxSupabase):
    """Une maison par compte, les adultes, les invitations (code court et long), les essais comptés."""

    def __init__(self):
        super().__init__()
        self.maisons = {}      # email du créateur -> {"etat", "version"}
        self.membres = {}      # email -> {"maison": email du créateur, "nom", "depuis"}
        self.invitations = {}  # court -> {"code", "maison"}
        self.essais = {}
        self.methodes = {}
        self.n = 0

    def compte(self, email, synchro=True, methode="email"):
        self.comptes[email] = {"id": "u-" + email.split("@")[0], "mdp": "motdepasse", "confirme": True, "synchro": synchro, "nouvelles": False, "data": {}}
        self.methodes[email] = methode

    def ma_maison(self, email):
        m = self.membres.get(email)
        return m["maison"] if m else email

    def route(self, route):
        req = route.request
        chemin = req.url[len(self.URL):]
        email = self.qui(route)
        corps = json.loads(req.post_data) if req.post_data else {}
        fn = chemin.replace("/rest/v1/rpc/", "")
        if chemin.startswith("/rest/v1/foyers"):
            m = self.maisons.get(self.ma_maison(email)) if email else None
            return self.repond(route, [{"etat": m["etat"], "version": m["version"]}] if m else [])
        if req.method != "POST" or not chemin.startswith("/rest/v1/rpc/"):
            return super().route(route)
        if fn == "pousser_foyer":
            ici = self.ma_maison(email)
            m = self.maisons.get(ici)
            if corps["p_version"] == 0:
                if m or ici != email:
                    return self.repond(route, None)
                self.maisons[email] = {"etat": corps["p_etat"], "version": 1}
                return self.repond(route, 1)
            if not m or m["version"] != corps["p_version"]:
                return self.repond(route, None)
            m["etat"], m["version"] = corps["p_etat"], m["version"] + 1
            return self.repond(route, m["version"])
        if fn == "inviter_parent":
            if self.ma_maison(email) not in self.maisons:
                return self.repond(route, {"message": "pas de maison en ligne"}, 400)
            self.n += 1
            court = "".join(LETTRES[(7 * self.n + 3 * i) % 32] for i in range(6))
            self.invitations[court] = {"code": "%032x" % self.n, "maison": self.ma_maison(email)}
            fin = (datetime.datetime.now() + datetime.timedelta(days=7)).isoformat()
            return self.repond(route, {"code": "%032x" % self.n, "court": court, "expire_le": fin})
        if fn in ("voir_invitation", "rejoindre_maison"):
            c = corps["p_code"]
            inv = self.invitations.get(c) or next((i for i in self.invitations.values() if i["code"] == c), None)
            if not inv and email:
                self.essais[email] = self.essais.get(email, 0) + 1
            if fn == "voir_invitation":
                if not inv:
                    return self.repond(route, {"valable": False})
                v = {"valable": True, "maison": inv["maison"][0] + "•••@" + inv["maison"].split("@")[1], "deja": self.ma_maison(email) == inv["maison"]}
                if email:
                    etat = self.maisons[inv["maison"]]["etat"]
                    v["enfants"] = [{"id": e["id"], "nom": e["enfant"]["nom"], "age": e["enfant"]["age"]} for e in etat["enfants"]]
                    v["partagee"] = any(m["maison"] == email for m in self.membres.values())
                return self.repond(route, v)
            if not inv:
                return self.repond(route, "perime")
            if any(m["maison"] == email for m in self.membres.values()):
                return self.repond(route, {"message": "adultes"}, 400)
            assert corps.get("p_garder") is True, "l'appli garde sa copie jusqu'à la réunion"
            self.membres[email] = {"maison": inv["maison"], "nom": corps.get("p_nom"), "depuis": datetime.datetime.now().isoformat()}
            self.comptes[email]["synchro"] = True
            del self.invitations[next(k for k, i in self.invitations.items() if i is inv)]
            return self.repond(route, "ok")
        if fn == "ancienne_maison":
            m = self.maisons.get(email)
            return self.repond(route, m["etat"] if m and self.ma_maison(email) != email else None)
        if fn == "finir_rejoindre":
            if self.ma_maison(email) != email:
                self.maisons.pop(email, None)
            return self.repond(route, None, 204)
        if fn == "adultes_maison":
            ici = self.ma_maison(email)
            autres = [(e, m) for e, m in self.membres.items() if m["maison"] == ici]
            if not autres:
                return self.repond(route, [])
            l = [{"compte_id": self.comptes[ici]["id"], "email": ici, "createur": True, "moi": ici == email, "nom": None, "methode": self.methodes[ici], "depuis": None}]
            l += [{"compte_id": self.comptes[e]["id"], "email": e, "createur": False, "moi": e == email, "nom": m["nom"], "methode": self.methodes[e], "depuis": m["depuis"]}
                  for e, m in autres]
            return self.repond(route, l)
        if fn == "annuler_invitations":
            for k in [k for k, i in self.invitations.items() if i["maison"] == self.ma_maison(email)]:
                del self.invitations[k]
            return self.repond(route, None, 204)
        return super().route(route)


def ouvrir(browser, fmt, nuage, email=None, store=None, url=None):
    ctx = C.contexte(browser, store, nuage=nuage, **FORMATS[fmt])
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


def cote_parent(page, pin):
    page.focus("#e-parents")
    page.keyboard.press("Enter")
    page.wait_for_selector("#gate[open]")
    C.code(page, pin)
    C.parent(page)
    page.wait_for_timeout(400)


def reglages(page):
    C.onglet(page, "reglages")
    page.wait_for_timeout(300)
    return page.locator(".pa-parents-rang")


def vue(page, nom):
    page.wait_for_selector(f'[data-vue="{nom}"]:not([hidden])')


def etape(page, id_):
    page.wait_for_selector(f"#{id_}:not([hidden])")
    page.wait_for_timeout(200)


def run():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        for fmt in FORMATS:
            nuage = Faux()
            J, A, V, P = "julien@exemple.test", "ava@privaterelay.appleid.com", "vide@exemple.test", "paul@exemple.test"
            nuage.compte(J, methode="google")
            nuage.compte(A, methode="email")
            nuage.compte(V, synchro=False)
            joshua = enfant("j1", "Joshua", 8, 30, ["pluie-de-cochons", "tour-aimants"],
                            games={"pluie-de-cochons": {"ms": 600000, "sessions": 3, "days": {}, "scores": {}, "progress": {}, "kit": False, "etat": {"fini": True}}})
            maison_j = foyer("2580", [joshua], maj=2000)
            nuage.maisons[J] = {"etat": maison_j, "version": 4}
            # Ava : sa maison en ligne et son appareil préparé, avec « Josh » (le même enfant) et Lina.
            josh = enfant("a1", "Josh", 8, 45, ["chemin-du-roi"], games={"chemin-du-roi": {"ms": 300000, "sessions": 2, "days": {}, "scores": {}, "progress": {}, "kit": False}}, maj=5000)
            lina = enfant("a2", "Lina", 6, 20, ["pluie-de-cochons"], maj=5000)
            maison_a = foyer("1111", [josh, lina], maj=5000)
            nuage.maisons[A] = {"etat": maison_a, "version": 2}

            # 1. Julien invite, depuis Réglages, puis Mon compte.
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, {"games": {}, "famille": maison_j})
            page.wait_for_selector("#v-enfant:not([hidden])")
            cote_parent(page, "2580")
            rang = reglages(page)
            assert rang.count() == 1 and "Les parents de la maison" in rang.inner_text(), "Réglages : « Les parents de la maison »"
            assert "Inviter un parent" in rang.inner_text() and "Rejoindre un autre parent" in rang.inner_text()
            rang.scroll_into_view_if_needed()
            page.screenshot(path=str(OUT / f"inviter-{fmt}-1-reglages.png"))
            rang.locator("a", has_text="Inviter un parent").click()
            page.wait_for_selector("#e-adultes:not([hidden])")
            page.click("#e-inviter")
            page.wait_for_selector("#e-lien:not([hidden])")
            court = page.inner_text("#e-code-court").replace(" ", "")
            assert len(court) == 6 and all(c in LETTRES for c in court), court
            assert page.input_value("#e-lien-adresse") == "https://ludiworld.app/rejoindre/#" + court
            assert "Valable jusqu'au" in page.inner_text("#e-code-quand")
            assert court in page.get_attribute("#e-lien-mail", "href").replace("%20", " ")
            page.locator("#e-adultes").scroll_into_view_if_needed()
            page.screenshot(path=str(OUT / f"inviter-{fmt}-2-code.png"))
            assert not errs, errs
            ctx.close()

            # 2. Ava, sur son appareil préparé, connectée : Réglages, « Rejoindre un autre parent ».
            ctx, page, errs = ouvrir(browser, fmt, nuage, A, {"games": {}, "famille": maison_a})
            page.wait_for_selector("#v-enfant:not([hidden])")
            cote_parent(page, "1111")
            reglages(page).locator("a", has_text="Rejoindre un autre parent").click()
            vue(page, "rejoindre")
            etape(page, "r-code")
            page.screenshot(path=str(OUT / f"inviter-{fmt}-3-taper-le-code.png"))
            page.fill("#r-code-champ", court[:3].lower() + " " + court[3:].lower())
            page.click("#r-code button[type=submit]")
            etape(page, "r-avant")
            texte = page.inner_text("#r-avant")
            assert "Ce qui va se passer" in texte and "Joshua (8 ans)" in texte, texte
            assert "Josh (8 ans)" in texte and "Lina (6 ans)" in texte, texte
            assert page.is_visible("#r-code-pin"), "l'appareil d'Ava avait un code : on dit qu'il change"
            page.screenshot(path=str(OUT / f"inviter-{fmt}-4-ce-qui-va-se-passer.png"), full_page=True)
            # Rien de choisi : on le dit, rien ne part.
            page.click("#r-go")
            assert "pour chaque enfant" in page.inner_text("#r-alerte")
            assert nuage.membres.get(A) is None
            # Les deux comme Joshua : refusé.
            page.locator(".r-mien").nth(0).locator("label", has_text="C'est Joshua").click()
            page.locator(".r-mien").nth(1).locator("label", has_text="C'est Joshua").click()
            page.click("#r-go")
            assert "Deux enfants" in page.inner_text("#r-alerte")
            page.locator(".r-mien").nth(1).locator("label", has_text="Un autre enfant").click()
            page.fill("#r-nom", "Ava")
            page.click("#r-go")
            etape(page, "r-fait")
            page.wait_for_timeout(400)
            fait = page.inner_text("#r-fait")
            assert "Joshua et Lina" in fait, fait
            assert "avec votre adresse e-mail et votre mot de passe" in fait, fait
            page.screenshot(path=str(OUT / f"inviter-{fmt}-5-fait.png"))
            # Ce qui est en ligne : la maison de Julien, réunie ; celle d'Ava, effacée après la réunion.
            m = nuage.maisons[J]["etat"]
            assert A not in nuage.maisons, "sa copie en ligne s'efface après la réunion"
            assert [e["enfant"]["nom"] for e in m["enfants"]] == ["Joshua", "Lina"], m["enfants"]
            j = m["enfants"][0]
            assert j["id"] == "j1" and j["regles"]["ecole"] == 30, "les règles de la maison qui invite"
            assert set(j["jeux"]) == {"pluie-de-cochons", "tour-aimants", "chemin-du-roi"}, "les jeux installés des deux côtés"
            assert j["games"]["pluie-de-cochons"]["etat"]["fini"] and j["games"]["chemin-du-roi"]["ms"] == 300000, "ses parties réunies"
            assert m["pin"] == hache("2580") and m["reunis"] == {"a1": "j1"}
            # Sur l'appareil d'Ava : la même maison ; « Ouvrir Ludiworld » mène au côté parent sans redemander de code.
            local = C.stocke(page)
            assert local["pin"] == hache("2580") and len(local["enfants"]) == 2
            assert nuage.membres[A]["nom"] == "Ava"
            page.click("#r-entrer")
            page.wait_for_selector("#v-parent:not([hidden])")
            assert not errs, errs
            ctx.close()

            # Julien voit Ava dans ses Réglages.
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, {"games": {}, "famille": nuage.maisons[J]["etat"]})
            page.wait_for_selector("#v-enfant:not([hidden])")
            cote_parent(page, "2580")
            rang = reglages(page)
            page.wait_for_selector(".pa-parents:not([hidden])")
            assert "Avec vous : Ava." in rang.inner_text(), rang.inner_text()
            rang.scroll_into_view_if_needed()
            page.screenshot(path=str(OUT / f"inviter-{fmt}-6-julien-voit-ava.png"))
            rang.locator("a", has_text="Inviter un parent").click()
            page.wait_for_selector("#e-adultes-liste:not([hidden])")
            liste = page.inner_text("#e-adultes-liste")
            assert "Ava" in liste and "depuis le" in liste and "Retirer" in liste, liste
            assert not errs, errs
            ctx.close()

            # 3. Un compte neuf, sur un appareil vide : le premier écran, la connexion, la question, un code faux puis le bon.
            # (Julien a créé un deuxième code : sur une tablette préparée, Mon compte demande d'abord le code parent.)
            court2 = "Q8RS4T"
            nuage.invitations[court2] = {"code": "e" * 32, "maison": J}
            nuage.comptes[V]["synchro"] = False
            ctx, page, errs = ouvrir(browser, fmt, nuage)
            page.wait_for_selector("#v-accueil:not([hidden])")
            lien = page.locator(".a-rejoindre a")
            assert lien.count() == 1 and "Un autre parent a déjà Ludiworld pour mon enfant" in lien.inner_text()
            page.screenshot(path=str(OUT / f"inviter-{fmt}-7-premier-ecran.png"))
            page.click(".a-deja a")  # « J'ai déjà un compte »
            vue(page, "connexion")
            page.fill('[data-vue="connexion"] input[type=email]', V)
            page.fill('[data-vue="connexion"] input[type=password]', "motdepasse")
            page.click('[data-vue="connexion"] button[type=submit]')
            vue(page, "autre-parent")
            page.screenshot(path=str(OUT / f"inviter-{fmt}-8-question.png"))
            page.click("#ap-oui")
            etape(page, "r-code")
            page.fill("#r-code-champ", "abc")
            page.click("#r-code button[type=submit]")
            assert "6 signes" in page.inner_text("#r-code-alerte")
            page.fill("#r-code-champ", "ZZZ ZZZ")
            page.click("#r-code button[type=submit]")
            page.wait_for_selector("#r-code-alerte:not([hidden])")
            page.wait_for_timeout(200)
            assert "Ce code ne marche pas" in page.inner_text("#r-code-alerte")
            page.fill("#r-code-champ", court2)
            page.click("#r-code button[type=submit]")
            etape(page, "r-avant")
            assert not page.is_visible("#r-miens") and not page.is_visible("#r-code-pin"), "rien à apparier, pas de code sur cet appareil"
            assert "Joshua" in page.inner_text("#r-enfants-maison") and "Lina" in page.inner_text("#r-enfants-maison")
            page.click("#r-go")
            etape(page, "r-fait")
            assert V in nuage.membres and [e["enfant"]["nom"] for e in nuage.maisons[J]["etat"]["enfants"]] == ["Joshua", "Lina"]
            assert len(C.stocke(page)["enfants"]) == 2, "l'appareil a la maison, sans préparation"
            page.click("#r-entrer")
            page.wait_for_timeout(800)
            assert "#demarrer" not in page.url and page.locator("#v-accueil:not([hidden])").count() == 0, page.url
            assert not errs, errs
            ctx.close()

            # 4. Le lien, sans compte : il faut un compte d'abord ; le code attend.
            ctx, page, errs = ouvrir(browser, fmt, nuage, url=SITE + "compte/#rejoindre=K7P2QM")
            vue(page, "rejoindre")
            etape(page, "r-compte")
            assert "#rejoindre" in page.url and "K7P2QM" not in page.url, "le code ne reste pas dans l'adresse"
            assert json.loads(page.evaluate("localStorage.getItem('ludiworld.rejoindre')"))["code"] == "K7P2QM"
            page.screenshot(path=str(OUT / f"inviter-{fmt}-9-sans-compte.png"))
            assert not errs, errs
            ctx.close()

            # 5. Une maison déjà partagée (Julien a Ava et le compte neuf) ne rejoint pas celle de Paul : on dit quoi faire.
            nuage.compte(P)
            nuage.maisons[P] = {"etat": foyer("3333", [enfant("p1", "Noé", 7, 30, [])]), "version": 1}
            nuage.invitations["PAULPA"] = {"code": "f" * 32, "maison": P}
            ctx, page, errs = ouvrir(browser, fmt, nuage, J, url=SITE + "compte/#rejoindre=paulpa")
            etape(page, "r-partagee")
            assert "déjà partagée" in page.inner_text("#r-partagee")
            page.screenshot(path=str(OUT / f"inviter-{fmt}-10-maison-partagee.png"))
            assert J not in nuage.membres
            assert not errs, errs
            ctx.close()
            # 6. La page du lien, ouverte dans un navigateur (sans l'appli) : le code, et « Continuer ici ».
            ctx, page, errs = ouvrir(browser, fmt, nuage, url=SITE + "rejoindre/#k7p-2qm")
            page.wait_for_selector("#inv-code:not([hidden])")
            assert page.inner_text("#inv-code") == "K7P 2QM"
            assert page.get_attribute("#inv-ici", "href") == "../compte/#rejoindre=K7P2QM"
            page.screenshot(path=str(OUT / f"inviter-{fmt}-11-page-du-lien.png"))
            page.click("#inv-ici")
            vue(page, "rejoindre")
            etape(page, "r-compte")
            assert not errs, errs
            ctx.close()
            print(f"{fmt} : ok")
        browser.close()


if __name__ == "__main__":
    run()
