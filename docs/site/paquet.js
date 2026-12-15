/* Ludiworld : la mise à jour en direct de l'appli iPhone (Julien, 2026-12-14).
   L'appli iPhone porte l'appli rangée dans l'iPhone (appli/outils/embarquer.py) au lieu d'afficher ludiworld.app.
   Une nouvelle version de l'appli arrive quand même sans repasser par l'App Store : un paquet signé, publié par GitHub
   (.github/workflows/paquet-iphone.yml, une « release » paquet-<version> par publication du site), est téléchargé en
   arrière-plan par le module natif (Capawesome Live Update), qui vérifie l'empreinte et la signature avant de le garder.
   Il sert au prochain démarrage, ou au retour dans l'appli après 30 min dehors, jamais pendant une partie.
   Si la nouvelle version ne dit pas « prête » dans les 10 s (LudiPaquet.pret, appelé par app.js quand l'écran est là),
   le module revient tout seul à la version d'avant et ne la reprend plus.
   Une nouvelle version de l'appli elle-même (App Store) repart de la version rangée dedans (Capacitor le fait).
   Partout ailleurs (site, navigateur, Android), ce fichier ne fait rien. */
(function () {
  'use strict';
  var LISTE = 'https://api.github.com/repos/pikifou/ludiworld/releases?per_page=30';
  var PREFIXE = 'paquet-';
  var CLE = 'ludiworld.paquet';                 // { verifie: date de la dernière vérification }
  var DEHORS_AVANT_POSE = 30 * 60 * 1000;       // au retour dans l'appli, le paquet attendu se pose après 30 min dehors
  var ENTRE_DEUX = 6 * 3600 * 1000;             // au retour dans l'appli, une vérification au plus toutes les 6 h

  function module() {
    try {
      var c = window.Capacitor;
      if (!c || !c.isNativePlatform || !c.isNativePlatform()) return null;
      if (!c.getPlatform || c.getPlatform() !== 'ios') return null;
      if (!c.isPluginAvailable || !c.isPluginAvailable('LiveUpdate') || !c.Plugins) return null;
      return c.Plugins.LiveUpdate || null;
    } catch (e) { return null; }
  }
  function lire() { try { return JSON.parse(localStorage.getItem(CLE)) || {}; } catch (e) { return {}; } }
  function ecrire(o) { try { localStorage.setItem(CLE, JSON.stringify(o)); } catch (e) { /* rien */ } }

  // « 0.12.41 » contre « 0.12.40 » : 1, -1 ou 0.
  function comparer(a, b) {
    var x = String(a).split('.'), y = String(b).split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var p = parseInt(x[i], 10) || 0, q = parseInt(y[i], 10) || 0;
      if (p !== q) return p > q ? 1 : -1;
    }
    return 0;
  }
  // Une release de paquet : son corps est le JSON écrit par le workflow { version, sha256, signature, min_natif }.
  function lirePaquet(r) {
    if (!r || r.draft || typeof r.tag_name !== 'string' || r.tag_name.indexOf(PREFIXE) !== 0) return null;
    var d;
    try { d = JSON.parse(r.body); } catch (e) { return null; }
    if (!d || !/^\d+(\.\d+)*$/.test(String(d.version)) || PREFIXE + d.version !== r.tag_name) return null;
    if (!/^[0-9a-f]{64}$/.test(String(d.sha256)) || typeof d.signature !== 'string' || !d.signature) return null;
    var nom = PREFIXE + d.version + '.zip';
    var zip = (r.assets || []).filter(function (a) { return a && a.name === nom && a.browser_download_url; })[0];
    if (!zip) return null;
    return { id: r.tag_name, version: String(d.version), sha256: d.sha256, signature: d.signature, minNatif: parseInt(d.min_natif, 10) || 0, url: zip.browser_download_url };
  }
  // Le meilleur paquet pour cet iPhone : le plus récent, plus récent que la version en service, que l'appli sait faire
  // tourner (min_natif) et qui n'a pas déjà été refusé (revenu en arrière).
  function choisir(liste, enService, natif, refuses) {
    var bons = liste.map(lirePaquet).filter(function (p) {
      return p && comparer(p.version, enService) > 0 && p.minNatif <= natif && refuses.indexOf(p.id) < 0;
    });
    bons.sort(function (a, b) { return comparer(b.version, a.version); });
    return bons[0] || null;
  }

  var LU = module();
  var etat = { pret: false, verification: null, parti: 0, dernier: '' };
  var api = {
    actif: !!LU,
    // app.js dit ici si l'enfant est en train de jouer : on ne change jamais l'appli sous ses doigts.
    occupe: function () { return false; },
    pret: pret,
    verifier: verifier,
    dernier: function () { return etat.dernier; },   // ce qu'a donné la dernière vérification (banc d'essai)
    _comparer: comparer, _choisir: choisir
  };
  window.LudiPaquet = api;
  if (!LU) return;

  // Ce fichier est dans site/ : la racine du paquet est au-dessus.
  var RACINE = (function () {
    try { return new URL('../', document.currentScript.src).href; } catch (e) { return new URL('./', document.baseURI).href; }
  })();
  // La version en service : celle du paquet lu par cette page (paquet.json, écrit par embarquer.py).
  var versionIci = null;
  function maVersion() {
    if (versionIci) return Promise.resolve(versionIci);
    return fetch(new URL('paquet.json', RACINE).href, { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (d) { versionIci = String(d.version || '0'); return versionIci; });
  }

  // La page marche : on le dit au module (sinon il revient à la version d'avant au bout de 30 s), puis on regarde
  // s'il y a plus récent. Une fois par page.
  function pret() {
    if (!LU || etat.pret) return Promise.resolve();
    etat.pret = true;
    return LU.ready().catch(function () { /* rien */ }).then(function () {
      setTimeout(verifier, 3000);
    });
  }

  function verifier() {
    if (!LU) return Promise.resolve(null);
    if (etat.verification) return etat.verification;
    var natif = 0, enService = '0', refuses = [], presents = [];
    etat.verification = Promise.all([
      maVersion(),
      LU.getVersionCode().then(function (r) { natif = parseInt(r.versionCode, 10) || 0; }),
      LU.getBlockedBundles().then(function (r) { refuses = r.bundleIds || []; }, function () { /* rien */ }),
      LU.getBundles().then(function (r) { presents = r.bundleIds || []; }, function () { /* rien */ })
    ]).then(function (r) {
      enService = r[0];
      var o = lire(); o.verifie = Date.now(); ecrire(o);
      return fetch(LISTE, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    }).then(function (rep) {
      if (!rep.ok) throw new Error('liste ' + rep.status);
      return rep.json();
    }).then(function (liste) {
      var p = choisir(Array.isArray(liste) ? liste : [], enService, natif, refuses);
      if (!p) { etat.dernier = 'rien de plus récent que ' + enService; return null; }
      var deja = presents.indexOf(p.id) >= 0;
      return (deja ? Promise.resolve() : LU.downloadBundle({ url: p.url, bundleId: p.id, checksum: p.sha256, signature: p.signature }))
        .then(function () { return LU.setNextBundle({ bundleId: p.id }); })
        .then(function () { etat.dernier = 'posé pour le prochain démarrage : ' + p.id; return p.id; });
    }).catch(function (e) { etat.dernier = 'échec : ' + ((e && e.message) || e); return null; }).then(function (id) {
      etat.verification = null;
      return id;
    });
    return etat.verification;
  }

  // Au retour dans l'appli : après 30 min dehors et hors d'une partie, le paquet attendu se pose ; sinon il attend
  // le prochain démarrage. Une vérification au plus toutes les 6 h.
  function auRetour() {
    var dehors = etat.parti ? Date.now() - etat.parti : 0;
    etat.parti = 0;
    var revoir = function () { if (Date.now() - (lire().verifie || 0) >= ENTRE_DEUX) verifier(); };
    if (dehors < DEHORS_AVANT_POSE || api.occupe()) return revoir();
    // Un paquet attend (posé par cette page ou une autre avant elle) : on le pose maintenant.
    Promise.all([LU.getNextBundle(), LU.getCurrentBundle()]).then(function (r) {
      var suivant = r[0] && r[0].bundleId, actuel = r[1] && r[1].bundleId;
      if (suivant && suivant !== actuel && !api.occupe()) return LU.reload();
      revoir();
    }).catch(revoir);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) etat.parti = Date.now();
    else if (etat.parti) auRetour();
  });

  // Les pages du compte et des données peuvent ouvrir l'appli (un lien d'invitation) : elles disent « prête » elles-mêmes,
  // une fois chargées. Dans l'appli (app/), c'est app.js qui le dit, quand son premier écran est là.
  if (!/\/app\/(index\.html)?$/.test(location.pathname)) {
    if (document.readyState === 'complete') pret();
    else window.addEventListener('load', function () { pret(); });
  }
})();
