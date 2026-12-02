"""Vos idées (lot 3) dans le navigateur, contre un faux Supabase : la page, le côté parent et le bureau.

Usage : python tests/idees.py [<dossier des captures>] [<adresse du site>]
  Le site doit déjà être servi (docs/ de ce dépôt), par défaut sur http://localhost:7361/.
  Navigateur muet (--mute-audio, voix du navigateur coupée). Les règles de la base sont vérifiées à part : supabase/verifier.mjs.

Ce qui est vérifié : lire sans compte (et sans base, et hors ligne), se connecter puis revenir sur la page, proposer (une tranche
d'âge, jamais de prénom), « Moi aussi » une seule fois par parent, les profils d'exemple marqués et comptés à part, le sondage,
l'anglais, l'entrée côté parent, le bureau qui accepte, marque « Sorti », ouvre et ferme un sondage. Captures téléphone et ordinateur.
"""
import base64
import json
import pathlib
import sys
import urllib.parse
import uuid

from playwright.sync_api import sync_playwright

OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "captures-idees")
SITE = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:7361/").rstrip("/") + "/"
OUT.mkdir(parents=True, exist_ok=True)
PIN = "2580"
FORMATS = {
    "telephone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "ordinateur": dict(viewport={"width": 1366, "height": 900}),
}
MUET = """(function () { try { var s = window.speechSynthesis; if (!s) return;
  ['speak', 'cancel', 'pause', 'resume'].forEach(function (k) { try { s[k] = function () {}; } catch (e) {} });
} catch (e) {} })();"""

PROFILS = [("sofia", "Sofia"), ("karim", "Karim"), ("helene", "Hélène"), ("thomas", "Thomas"), ("ines", "Inès"), ("bastien", "Bastien")]


class FauxIdees:
    """Un faux Supabase : la connexion, et les fonctions de Vos idées comme dans la migration 20261202120000_idees.sql."""
    URL = "https://faux.supabase.test"

    def __init__(self):
        self.comptes = {"parent@exemple.test": "u-parent", "autre@exemple.test": "u-autre", "patron@exemple.test": "u-patron"}
        self.profils = [{"id": i, "nom": n, "qui": {"fr": "Parent, profil " + n, "en": "Parent, profile " + n}} for i, n in PROFILS]
        self.idees = {}
        self.voix = set()      # (idee, "c:<compte>" ou "e:<profil>")
        self.sondages = {}
        self.reponses = {}     # (sondage, compte) -> choix
        self.recus = []        # les appels écrits, pour vérifier ce qui part
        for k, (pid, nom) in enumerate(PROFILS):
            iid = "e0000000-0000-4000-8000-00000000000%d" % (k + 1)
            self.idees[iid] = {"id": iid, "compte": None, "exemple": pid, "texte": "Idée de %s : un jeu sur le monde numéro %d" % (nom, k + 1),
                               "traduction": "%s's idea: a game about the world number %d" % (nom, k + 1), "langue": "fr", "age": "8-10" if k == 1 else None,
                               "etat": "acceptee", "jeu": None, "cree_le": "2026-11-2%dT10:00:00Z" % (k + 1)}
            self.voix.add((iid, "e:" + pid))
        self.voix.add(("e0000000-0000-4000-8000-000000000001", "e:thomas"))   # Sofia : 0 parent, 2 profils d'exemple
        # Une idée de parent déjà montrée, que 3 parents veulent ; et une avec du HTML dedans, qui doit rester du texte.
        self.ajouter("u-x1", "Un jeu sur les volcans qui grondent", "6-7", "acceptee", "2026-11-20T10:00:00Z", ["u-x2", "u-x3"])
        self.ajouter("u-x4", "<img src=x onerror=\"window.XSS=1\">Un jeu sur les abeilles", None, "acceptee", "2026-11-19T10:00:00Z", [])
        self.ajouter("u-x5", "Un jeu refusé qui ne doit jamais se voir", None, "refusee", "2026-11-18T10:00:00Z", [])
        sid = "50000000-0000-4000-8000-000000000001"
        self.sondages[sid] = {"id": sid, "question": {"fr": "Quel monde explorer ensuite ?", "en": "Which world next?"},
                              "choix": [{"id": "c1", "fr": "La mer", "en": "The sea"}, {"id": "c2", "fr": "L'espace", "en": "Space"}, {"id": "c3", "fr": "La forêt", "en": "The forest"}],
                              "ouvert": True, "cree_le": "2026-11-30T10:00:00Z", "ferme_le": None}
        self.reponses[(sid, "u-x1")] = "c2"
        self.reponses[(sid, "u-x2")] = "c1"

    def ajouter(self, compte, texte, age, etat, date, autres):
        iid = str(uuid.uuid4())
        self.idees[iid] = {"id": iid, "compte": compte, "exemple": None, "texte": texte, "traduction": None, "langue": "fr", "age": age,
                           "etat": etat, "jeu": None, "cree_le": date}
        for c in [compte] + autres:
            self.voix.add((iid, "c:" + c))
        return iid

    def parents(self, iid):
        return sum(1 for (i, q) in self.voix if i == iid and q.startswith("c:"))

    def exemples(self, iid):
        return [q[2:] for (i, q) in sorted(self.voix) if i == iid and q.startswith("e:")]

    def publiques(self):
        l = [i for i in self.idees.values() if i["etat"] in ("acceptee", "sortie")]
        l.sort(key=lambda i: i["cree_le"], reverse=True)
        l.sort(key=lambda i: (i["etat"] == "sortie", -self.parents(i["id"])))
        return {"idees": [{"id": i["id"], "texte": i["texte"], "traduction": i["traduction"], "langue": i["langue"], "age": i["age"], "etat": i["etat"],
                           "jeu": i["jeu"], "cree_le": i["cree_le"], "parents": self.parents(i["id"]), "exemples": self.exemples(i["id"]), "exemple": i["exemple"]}
                          for i in l], "profils": self.profils}

    def sondage_public(self, s):
        tot = {}
        for (sid, c), ch in self.reponses.items():
            if sid == s["id"]:
                tot[ch] = tot.get(ch, 0) + 1
        return dict(s, total=sum(tot.values()), totaux=tot)

    def jeton(self, email):
        charge = base64.urlsafe_b64encode(json.dumps({"sub": self.comptes[email], "email": email}).encode()).decode().rstrip("=")
        return "x." + charge + ".y"

    def session_stockee(self, email):
        """Ce que nuage.js garde dans localStorage (ludiworld.session), pour arriver déjà connecté."""
        return {"jeton": self.jeton(email), "renouveau": "r", "expire": 9e15, "id": self.comptes[email], "email": email}

    def qui(self, route):
        auth = route.request.headers.get("authorization", "")
        if not auth.startswith("Bearer x."):
            return None
        charge = auth.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(charge + "=" * (-len(charge) % 4)))["sub"]

    def repond(self, route, corps=None, status=200):
        route.fulfill(status=status, body="" if corps is None else json.dumps(corps), content_type="application/json",
                      headers={"access-control-allow-origin": "*"})

    def route(self, route):
        req = route.request
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        chemin = req.url[len(self.URL):]
        corps = json.loads(req.post_data) if req.post_data else {}
        compte = self.qui(route)
        if chemin.startswith("/auth/v1/token?grant_type=password"):
            e = corps.get("email")
            if e not in self.comptes or corps.get("password") != "un-bon-mot-de-passe":
                return self.repond(route, {"error_code": "invalid_credentials"}, 400)
            return self.repond(route, {"access_token": self.jeton(e), "refresh_token": "r", "expires_in": 3600, "user": {"id": self.comptes[e], "email": e}})
        if chemin.startswith("/auth/v1/logout"):
            return self.repond(route, None, 204)
        if chemin.startswith("/auth/v1/"):
            return self.repond(route, {})
        if chemin.startswith("/rest/v1/comptes"):
            return self.repond(route, [{"synchro": False, "nouvelles": False, "langue": "fr"}] if compte else [])
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(chemin).query)
        if chemin.startswith("/rest/v1/idees_voix"):
            return self.repond(route, [{"idee_id": i} for (i, c) in self.voix if c == "c:" + str(compte)])
        if chemin.startswith("/rest/v1/idees"):
            if not compte:
                return self.repond(route, {"message": "jwt"}, 401)
            if req.method == "DELETE":
                iid = q.get("id", ["eq."])[0][3:]
                if iid in self.idees and self.idees[iid]["compte"] == compte and self.idees[iid]["etat"] != "sortie":
                    del self.idees[iid]
                return self.repond(route, None, 204)
            return self.repond(route, [dict(i, cree_le=i["cree_le"]) for i in sorted(self.idees.values(), key=lambda x: x["cree_le"], reverse=True) if i["compte"] == compte])
        if chemin.startswith("/rest/v1/sondages_reponses"):
            return self.repond(route, [{"sondage_id": s, "choix": ch} for (s, c), ch in self.reponses.items() if c == compte])
        fn = chemin.replace("/rest/v1/rpc/", "")
        if fn == "idees_publiques":
            return self.repond(route, self.publiques())
        if fn == "sondages_publics":
            l = [self.sondage_public(s) for s in self.sondages.values() if s["ouvert"]] + [self.sondage_public(s) for s in self.sondages.values() if not s["ouvert"]][:3]
            return self.repond(route, l)
        if not compte:
            return self.repond(route, {"message": "connexion requise"}, 401)
        self.recus.append((fn, corps))
        if fn == "proposer_idee":
            t = " ".join(corps["p_texte"].split())
            if not 8 <= len(t) <= 200:
                return self.repond(route, {"message": "idee trop courte"}, 400)
            iid = self.ajouter(compte, t, corps.get("p_age") if corps.get("p_age") in ("4-5", "6-7", "8-10", "11-12") else None, "a-relire", "2026-12-02T10:00:00Z", [])
            self.idees[iid]["langue"] = corps.get("p_langue", "fr")
            return self.repond(route, iid)
        if fn == "moi_aussi":
            iid = corps["p_idee"]
            if iid not in self.idees or self.idees[iid]["etat"] != "acceptee":
                return self.repond(route, {"message": "idee introuvable"}, 400)
            if corps.get("p_oui", True):
                self.voix.add((iid, "c:" + compte))
            else:
                self.voix.discard((iid, "c:" + compte))
            return self.repond(route, self.parents(iid))
        if fn == "repondre_sondage":
            s = self.sondages.get(corps["p_sondage"])
            if not s or not s["ouvert"] or corps["p_choix"] not in [c["id"] for c in s["choix"]]:
                return self.repond(route, {"message": "sondage ferme"}, 400)
            self.reponses[(s["id"], compte)] = corps["p_choix"]
            return self.repond(route, None, 204)
        if fn == "est_admin":
            return self.repond(route, compte == "u-patron")
        if fn.startswith("bureau_"):
            if compte != "u-patron":
                return self.repond(route, {"message": "reserve au bureau"}, 403)
            if fn == "bureau_idees":
                l = sorted(self.idees.values(), key=lambda i: i["cree_le"], reverse=True)
                l.sort(key=lambda i: i["etat"] != "a-relire")
                return self.repond(route, [{"id": i["id"], "texte": i["texte"], "traduction": i["traduction"], "langue": i["langue"], "age": i["age"], "etat": i["etat"],
                                            "jeu": i["jeu"], "exemple": i["exemple"], "cree_le": i["cree_le"], "relue_le": None, "sortie_le": None,
                                            "parents": self.parents(i["id"]), "exemples": len(self.exemples(i["id"]))} for i in l])
            if fn == "bureau_relire_idee":
                i = self.idees.get(corps["p_idee"])
                if not i or i["etat"] == "sortie":
                    return self.repond(route, False)
                i["etat"] = "acceptee" if corps["p_accepte"] else "refusee"
                return self.repond(route, True)
            if fn == "bureau_sortie_idee":
                i = self.idees.get(corps["p_idee"])
                if not i:
                    return self.repond(route, False)
                i["etat"], i["jeu"] = ("sortie", corps["p_jeu"]) if corps["p_jeu"] else ("acceptee", None)
                return self.repond(route, True)
            if fn == "bureau_creer_sondage":
                sid = str(uuid.uuid4())
                self.sondages[sid] = {"id": sid, "question": corps["p_question"], "choix": [dict(c, id="c%d" % (k + 1)) for k, c in enumerate(corps["p_choix"])],
                                      "ouvert": True, "cree_le": "2026-12-02T11:00:00Z", "ferme_le": None}
                return self.repond(route, sid)
            if fn == "bureau_fermer_sondage":
                s = self.sondages.get(corps["p_sondage"])
                if not s or not s["ouvert"]:
                    return self.repond(route, False)
                s["ouvert"], s["ferme_le"] = False, "2026-12-02T12:00:00Z"
                return self.repond(route, True)
            if fn == "bureau_sondages":
                return self.repond(route, [self.sondage_public(s) for s in sorted(self.sondages.values(), key=lambda s: (not s["ouvert"], s["cree_le"]))])
        return self.repond(route, {"message": "inconnu : " + chemin}, 404)


def contexte(browser, nuage, fmt="telephone", session=None, store=None, sans_base=False):
    ctx = browser.new_context(service_workers="block", locale="fr-FR", **FORMATS[fmt])
    ctx.add_init_script(MUET)
    ctx.add_init_script("window.LUDI_NUAGE = %s;" % json.dumps({"url": "", "cle": ""} if sans_base else {"url": nuage.URL, "cle": "cle-publique"}))
    ctx.add_init_script("try { if (!localStorage.getItem('ludiworld.lang')) localStorage.setItem('ludiworld.lang', 'fr'); } catch (e) {}")
    if session:
        ctx.add_init_script("if (!sessionStorage.getItem('seedS')) { localStorage.setItem('ludiworld.session', %s); sessionStorage.setItem('seedS', '1'); }" % json.dumps(json.dumps(nuage.session_stockee(session))))
    if store:
        ctx.add_init_script("if (!sessionStorage.getItem('seed')) { localStorage.setItem('ludiworld.v1', %s); sessionStorage.setItem('seed', '1'); }" % json.dumps(json.dumps(store)))
    ctx.route(nuage.URL + "/**", nuage.route)
    ctx.route("https://api.github.com/**", lambda r: r.fulfill(body="[]", content_type="application/json", headers={"access-control-allow-origin": "*"}))
    return ctx


def famille():
    """Une famille déjà préparée (code 2580), comme dans tests/captures.py."""
    h = 2166136261
    for c in "ludiworld:" + PIN:
        h = ((h ^ ord(c)) * 16777619) & 0xFFFFFFFF
    return {"games": {}, "famille": {"v": 1, "cree": 0, "pin": format(h, "x"), "enfant": {"nom": "Petit Loup", "age": 8},
                                    "jeux": {"pluie-de-cochons": {"max": None}},
                                    "regles": {"ecole": 30, "libre": 30, "joursLibres": [0, 3, 6], "fin": "douce", "grace": 10, "bonus": None, "fini": None}}}


def carte(page, texte):
    return page.locator(".id-idee", has_text=texte)


def run():
    erreurs = []
    nuage = FauxIdees()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])

        def page_de(ctx):
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: erreurs.append(str(e)))
            return pg

        # 1. Lire sans compte, sur téléphone et sur ordinateur.
        for fmt in FORMATS:
            ctx = contexte(browser, nuage, fmt)
            page = page_de(ctx)
            page.goto(SITE + "idees/")
            page.wait_for_selector(".id-idee")
            page.wait_for_timeout(1600)   # les billets se posent
            assert page.locator("#id-idees .id-idee").count() == 8, page.locator("#id-idees .id-idee").count()
            assert "refusé" not in page.inner_text("#id-idees"), "une idée refusée ne se montre jamais"
            premier = page.locator("#id-idees .id-idee").first
            assert "volcans" in premier.inner_text() and premier.locator(".id-n").inner_text() == "3", "classée par le nombre de parents"
            assert "l'idée de son enfant, 6 à 7 ans" in premier.inner_text()
            sofia = carte(page, "Idée de Sofia")
            assert sofia.locator(".id-n").inner_text() == "0", "les profils d'exemple ne comptent pas parmi les parents"
            assert sofia.locator(".id-qui .id-badge").inner_text().lower() == "profil d'exemple", "marqué sur son nom"
            ex = sofia.locator(".id-exemples").inner_text()
            assert "+ 1 profil d'exemple" in ex and "Thomas" in ex, ex
            assert sofia.locator(".id-exemples .id-badge").count() == 1, "marqué sur ses « Moi aussi »"
            assert "id-de-exemple" in sofia.get_attribute("class")
            assert page.evaluate("window.XSS") is None, "un texte de parent reste du texte"
            assert "<img" in carte(page, "abeilles").locator(".id-texte").inner_text()
            assert page.locator("#id-form").is_hidden() and page.locator("#id-connexion").is_visible()
            assert page.get_attribute(".id-idee .id-moi", "href").endswith("compte/#connexion"), "« Moi aussi » sans compte mène à la connexion"
            sd = page.locator(".id-sondage").first
            assert "Quel monde explorer ensuite ?" in sd.inner_text() and "2 parents ont répondu" in sd.inner_text()
            assert sd.locator(".id-resultats li").count() == 3 and sd.locator(".id-choix-b").count() == 0, "sans compte : les résultats, pas de bouton"
            assert "Connectez-vous pour répondre" in sd.inner_text()
            assert page.locator(".lw-onglet[aria-current=page]").inner_text() == "Vos idées", "l'onglet de la barre"
            box = page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            assert box, "pas de défilement de côté"
            page.screenshot(path=str(OUT / f"{fmt}-1-sans-compte.png"), full_page=True)
            # Trier par les plus récentes
            page.click("[data-tri=recentes]")
            assert "Bastien" in page.locator("#id-idees .id-idee").first.inner_text()
            # En anglais : l'interface et la traduction des idées d'exemple.
            page.click(".lw-langs button[lang=en]")
            page.wait_for_timeout(200)
            assert page.locator(".lw-onglet[aria-current=page]").inner_text() == "Your ideas"
            assert "Families’ ideas" in page.inner_text("#id-liste-t")
            assert "Sofia's idea" in carte(page, "Sofia").inner_text() and "sample profile" in carte(page, "Sofia").inner_text().lower()
            assert "Which world next?" in page.inner_text("#id-sondages") and "2 parents answered" in page.inner_text("#id-sondages")
            page.screenshot(path=str(OUT / f"{fmt}-2-anglais.png"), full_page=False)
            ctx.close()

        # 2. Sans base configurée, puis hors ligne : la page le dit simplement.
        ctx = contexte(browser, nuage, "telephone", sans_base=True)
        page = page_de(ctx)
        page.goto(SITE + "idees/")
        page.wait_for_selector("#id-sans-base:not([hidden])")
        assert "arrivent bientôt" in page.inner_text("#id-idees") and page.locator("a[href='mailto:bonjour@ludiworld.app']").first.is_visible()
        ctx.close()
        ctx = contexte(browser, nuage, "telephone")
        ctx.unroute(nuage.URL + "/**")
        ctx.route(nuage.URL + "/**", lambda r: r.abort())
        page = page_de(ctx)
        page.goto(SITE + "idees/")
        page.wait_for_selector(".id-erreur")
        assert "Réessayez avec du réseau" in page.inner_text(".id-erreur")
        page.screenshot(path=str(OUT / "telephone-3-hors-ligne.png"))
        ctx.close()

        # 3. Se connecter depuis la page, et y revenir.
        ctx = contexte(browser, nuage, "telephone")
        page = page_de(ctx)
        page.goto(SITE + "idees/")
        page.wait_for_selector("#id-connexion:not([hidden])")
        page.click("#id-connexion a.btn")
        page.wait_for_selector("#f-connexion")
        page.fill("#s-email", "parent@exemple.test")
        page.fill("#s-mdp", "un-bon-mot-de-passe")
        page.click("#f-connexion button[type=submit]")
        page.wait_for_url("**/idees/")
        page.wait_for_selector("#id-form:not([hidden])")
        ctx.close()

        # 4. Connecté : proposer, « Moi aussi » une seule fois, répondre au sondage.
        for fmt in FORMATS:
            ctx = contexte(browser, nuage, fmt, session="parent@exemple.test")
            page = page_de(ctx)
            page.goto(SITE + "idees/")
            page.wait_for_selector("#id-form:not([hidden])")
            page.wait_for_selector(".id-idee")
            if fmt == "telephone":
                page.fill("#id-texte", "Un jeu")
                page.click("#id-envoyer")
                assert "quelques mots" in page.inner_text("#id-msg"), "trop court : rien ne part"
                page.fill("#id-texte", "Un jeu pour comprendre   les marées, avec la Lune qui tire la mer")
                assert page.inner_text("#id-compteur").startswith("65"), page.inner_text("#id-compteur")
                assert page.locator("#id-age").is_hidden(), "l'âge ne se montre que pour l'idée d'un enfant"
                page.check("#id-enfant")
                page.select_option("#id-age", "6-7")
                page.click("#id-envoyer")
                page.wait_for_selector("#id-miennes:not([hidden])")
                assert "en relecture" in page.inner_text("#id-msg").lower()
                envoi = [c for f, c in nuage.recus if f == "proposer_idee"][-1]
                assert envoi == {"p_texte": "Un jeu pour comprendre les marées, avec la Lune qui tire la mer", "p_age": "6-7", "p_langue": "fr"}, envoi
                assert "en relecture" in page.inner_text("#id-miennes").lower()
                assert "marées" not in page.inner_text("#id-idees"), "pas montrée avant la relecture"
                page.screenshot(path=str(OUT / "telephone-4-idee-envoyee.png"))
            # « Moi aussi » sur l'idée de Sofia : 0 parent -> 1, les profils d'exemple restent à part.
            sofia = carte(page, "Idée de Sofia")
            bouton = sofia.locator("button.id-moi")
            if bouton.get_attribute("aria-pressed") == "true":   # déjà fait (format précédent) : on le retire d'abord
                bouton.click()
                page.wait_for_function("() => document.querySelector('.id-de-exemple [data-moi=\"e0000000-0000-4000-8000-000000000001\"]').getAttribute('aria-pressed') === 'false'")
            assert carte(page, "Idée de Sofia").locator(".id-n").inner_text() == "0"
            carte(page, "Idée de Sofia").locator("button.id-moi").click()
            page.wait_for_function("() => document.querySelector('[data-moi=\"e0000000-0000-4000-8000-000000000001\"]').getAttribute('aria-pressed') === 'true'")
            sofia = carte(page, "Idée de Sofia")
            assert sofia.locator(".id-n").inner_text() == "1" and "+ 1 profil d'exemple" in sofia.inner_text()
            page.reload()
            page.wait_for_selector(".id-idee")
            sofia = carte(page, "Idée de Sofia")
            assert sofia.locator("button.id-moi").get_attribute("aria-pressed") == "true", "on retrouve son « Moi aussi »"
            n_voix = sum(1 for (i, c) in nuage.voix if i == "e0000000-0000-4000-8000-000000000001" and c == "c:u-parent")
            assert n_voix == 1, "une seule fois par parent"
            # Le sondage : répondre, voir sa réponse marquée.
            sd = page.locator(".id-sondage").first
            if sd.locator(".id-choix-b").count() == 0:
                sd.locator("button.id-lien-clair").click()
            page.locator(".id-sondage .id-choix-b", has_text="La forêt").click()
            page.wait_for_selector(".id-sondage .id-moi-choix")
            assert "La forêt" in page.inner_text(".id-sondage .id-moi-choix") and "Votre réponse" in page.inner_text(".id-sondage .id-moi-choix")
            assert "3 parents ont répondu" in page.inner_text(".id-sondage")
            assert nuage.reponses[("50000000-0000-4000-8000-000000000001", "u-parent")] == "c3"
            page.wait_for_timeout(1800)   # la page rechargée a fini de se poser
            page.screenshot(path=str(OUT / f"{fmt}-5-connecte.png"), full_page=True)
            ctx.close()

        # 5. Le bureau : relire, accepter, « Sorti », ouvrir puis fermer un sondage.
        ctx = contexte(browser, nuage, "ordinateur", session="patron@exemple.test")
        page = page_de(ctx)
        page.goto(SITE + "bureau/#idees")
        page.wait_for_selector("#id-relire article")
        assert "Idées à relire (1)" in page.inner_text("#id-relire-t")
        art = page.locator("#id-relire article").first
        assert "marées" in art.inner_text() and "6 à 7 ans" in art.inner_text()
        ligne_sofia = page.locator("#id-table tr", has_text="Idée de Sofia")
        assert "Sofia (profil d'exemple)" in ligne_sofia.inner_text()
        assert ligne_sofia.locator("[data-parents]").inner_text() == "1" and ligne_sofia.locator("[data-exemples]").inner_text() == "2", "parents et profils d'exemple à part"
        page.screenshot(path=str(OUT / "ordinateur-6-bureau.png"), full_page=True)
        art.locator(".b-accepter").click()
        page.wait_for_function("() => document.getElementById('id-relire-t').textContent === 'Idées à relire (0)'")
        ligne = page.locator("#id-table tr", has_text="volcans")
        ligne.locator("select").select_option("chasseur-dragons")
        ligne.locator("[data-sortie]").click()
        page.wait_for_function("() => [...document.querySelectorAll('#id-table tr')].some(t => t.textContent.includes('volcans') && t.textContent.includes('sortie'))")
        page.fill("#sd-q", "Un jeu à deux ou tout seul ?")
        page.fill("#sd-q-en", "A game for two or alone?")
        page.fill("#sd-choix", "À deux | For two\nTout seul | Alone")
        page.click("#sd-form button[type=submit]")
        page.wait_for_selector(".b-sondage h3:has-text('Un jeu à deux')")
        page.locator(".b-sondage", has_text="Quel monde explorer").locator("button").click()
        page.wait_for_function("() => [...document.querySelectorAll('.b-sondage')].some(s => s.textContent.includes('Quel monde') && s.textContent.includes('Fermé'))")
        page.screenshot(path=str(OUT / "ordinateur-7-bureau-apres.png"), full_page=True)
        page.goto(SITE + "bureau/#apercu")
        page.wait_for_selector("#ap-attente a[href='#idees']")
        ctx.close()
        # Un parent ne passe pas le bureau.
        ctx = contexte(browser, nuage, "ordinateur", session="parent@exemple.test")
        page = page_de(ctx)
        page.goto(SITE + "bureau/#idees")
        page.wait_for_function("() => document.getElementById('b-garde-p').textContent.includes('réservée')")
        ctx.close()

        # 6. Ce que voit ensuite un visiteur : l'idée acceptée, « Sorti » avec le lien vers le jeu, les deux sondages.
        ctx = contexte(browser, nuage, "telephone")
        page = page_de(ctx)
        page.goto(SITE + "idees/")
        page.wait_for_selector("#id-sorties:not([hidden]) .id-idee")
        assert "marées" in page.inner_text("#id-idees"), "acceptée : montrée"
        so = page.locator("#id-sorties .id-idee").first
        assert "sorti" in so.locator(".id-tampon").inner_text().lower() and so.locator("button.id-moi, a.id-moi").count() == 0
        page.wait_for_function("() => document.querySelector('#id-sorties .id-jeu').textContent.includes('Chasseur')")
        assert so.locator(".id-jeu").get_attribute("href") == "../les-jeux/#chasseur-dragons"
        assert page.locator(".id-sondage").count() == 2 and page.locator(".id-sondage.id-ferme").count() == 1
        assert "sondage fermé" in page.inner_text(".id-sondage.id-ferme").lower()
        so.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "telephone-8-sorti.png"), full_page=True)
        ctx.close()

        # 7. Côté parent de l'appli : « Tous les jeux » mène à Vos idées.
        ctx = contexte(browser, nuage, "telephone", store=famille())
        page = page_de(ctx)
        page.goto(SITE + "app/#carnet")
        page.wait_for_selector("#gate[open]")
        for k in PIN:
            page.locator("#gate .pin-keys button", has_text=k).first.click()
        page.wait_for_selector("#v-parent:not([hidden])")
        page.locator("#pa-onglets [data-onglet=catalogue]").click()
        lien = page.locator("a[data-lien=idees]")
        lien.wait_for()
        assert lien.inner_text() == "Vos idées pour les prochains jeux"
        lien.scroll_into_view_if_needed()
        page.screenshot(path=str(OUT / "telephone-9-cote-parent.png"))
        lien.click()
        page.wait_for_url("**/idees/")
        ctx.close()

        browser.close()
    assert not erreurs, erreurs
    print("Vos idées : tout est passé. Captures dans", OUT)


if __name__ == "__main__":
    run()
