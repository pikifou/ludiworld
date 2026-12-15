/* Ludiworld, le site : langue FR / EN, barre et pied communs, aperçu des jeux (accueil) et fiches de « Ludiworld aime bien ».
   La page des jeux a son propre script (les-jeux/jeux.js) et le catalogue commun au site et à l'appli (site/catalogue.js).
   Le français est écrit dans chaque page (data-t) ; l'anglais vient de en.js à côté de la page (LudiSite.en).
   Seul l'accueil a besoin du catalogue (site/catalogue.js), pour l'aperçu des jeux. */
(function () {
  'use strict';

  var LANG_KEY = 'ludiworld.lang';
  // Les pages du site sont à un dossier de la racine ; l'accueil, à la racine même (data-base="").
  var BASE = document.body && document.body.hasAttribute('data-base') ? document.body.getAttribute('data-base') : '../';
  // Écrire à Ludiworld : une adresse e-mail, plus GitHub (Julien, 2026-11-24).
  var CONTACT = 'bonjour@ludiworld.app';

  // Textes communs à toutes les pages.
  var T = {
    fr: {
      foot: 'Les jeux de Julien.',
      footPrivacy: 'Ce que Ludiworld fait des données',
      footContact: 'Nous écrire', footConseils: 'Conseils aux parents',
      years: function (a, b) { return a + ' à ' + b + ' ans'; },
      langs: { fr: 'français', en: 'anglais' },
      gError: 'Les fiches n\'ont pas pu se charger. Réessayez avec du réseau.',
      gTry: 'Essayer le jeu', gSetup: 'Préparer Ludiworld',
      gAll: function (n) { return 'Voir les ' + n + ' jeux'; },
      recoType: { serie: 'Série', film: 'Film', appli: 'Appli' },
      recoBy: function (n) { return 'Recommandé par ' + n; },
      recoQueue: function (n) { return 'Proposé par ' + n + ', pas encore validé'; },
      recoMore: 'Lire la fiche',
      recoLearn: 'Ce qu\'on y apprend', recoWhy: 'Pourquoi on aime', recoWatch: 'À savoir', recoWhere: 'Où regarder', recoLang: 'Langues',
      recoWhereApp: 'Où la trouver',
      recoMissing: 'À compléter',
      recoNone: 'Rien ici pour l\'instant.',
      copied: 'Copié', copy: 'Copier'
    },
    en: {
      foot: 'Julien\'s games.',
      footPrivacy: 'What Ludiworld does with data',
      footContact: 'Write to us', footConseils: 'Advice for parents',
      years: function (a, b) { return 'ages ' + a + ' to ' + b; },
      langs: { fr: 'French', en: 'English' },
      gError: 'The cards could not load. Try again with a connection.',
      gTry: 'Try the game', gSetup: 'Set up Ludiworld',
      gAll: function (n) { return 'See all ' + n + ' games'; },
      recoType: { serie: 'Series', film: 'Film', appli: 'App' },
      recoBy: function (n) { return 'Recommended by ' + n; },
      recoQueue: function (n) { return 'Suggested by ' + n + ', not validated yet'; },
      recoMore: 'Read the card',
      recoLearn: 'What it teaches', recoWhy: 'Why we like it', recoWatch: 'Worth knowing', recoWhere: 'Where to watch', recoLang: 'Languages',
      recoWhereApp: 'Where to get it',
      recoMissing: 'To be completed',
      recoNone: 'Nothing here yet.',
      copied: 'Copied', copy: 'Copy'
    }
  };
  var FR = {}; // textes de la page, relevés au chargement
  var EN = {}; // textes de la page en anglais (en.js)
  var surLangue = []; // ce qu'une page veut refaire quand la langue change

  var lang = (function () {
    try { var l = localStorage.getItem(LANG_KEY); if (l === 'fr' || l === 'en') return l; } catch (e) { /* rien */ }
    return /^fr/i.test(navigator.language || '') ? 'fr' : 'en';
  })();
  function D(k) { var v = (lang === 'en' ? EN : FR)[k]; return v !== undefined ? v : T[lang][k]; }
  function C() { return T[lang]; }

  // ---------- Petits outils ----------
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  // Textes des fiches : en français, espace insécable avant « ? ! : ; » pour qu'ils ne partent pas seuls à la ligne.
  function pick(bi) {
    var s = bi ? (bi[lang] || bi.fr || bi.en || '') : '';
    return lang === 'fr' ? s.replace(/ ([?!:;»])/g, ' $1').replace(/« /g, '« ') : s;
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(inner, cls) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = inner;
    return s;
  }
  var ICO = {
    serie: '<rect x="3" y="6.5" width="18" height="12.5" rx="2.5"/><path d="M8.5 2.5l3.5 4 3.5-4M9 22h6"/>',
    film: '<rect x="3" y="9.5" width="18" height="11" rx="1.5"/><path d="M3.4 9.5l1.4-5 15.8-1.2.4 3.6zM8.5 4.2l1.6 4.6M14.2 3.8l1.6 4.6"/>',
    appli: '<rect x="5.5" y="2.5" width="13" height="19" rx="2.5"/><path d="M10.5 18h3"/>',
    soleil: '<circle cx="12" cy="12" r="4.5" class="fill"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    attente: '<path d="M6 2h12M6 22h12M7 2c0 5 5 6 5 10s-5 5-5 10M17 2c0 5-5 6-5 10s5 5 5 10"/>'
  };

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }

  // ---------- Langue ----------
  function applyLang() {
    document.documentElement.lang = lang;
    var meta = document.querySelector('meta[name="description"]');
    if (meta && D('metaDesc')) meta.setAttribute('content', D('metaDesc'));
    if (D('docTitle')) document.title = D('docTitle');
    document.querySelectorAll('[data-t]').forEach(function (n) {
      var v = D(n.getAttribute('data-t'));
      if (typeof v === 'string') n.innerHTML = v; // textes écrits ici, jamais venus du réseau
    });
    document.querySelectorAll('[data-t-alt]').forEach(function (n) { var v = D(n.getAttribute('data-t-alt')); if (v) n.setAttribute('alt', v); });
    document.querySelectorAll('[data-t-aria]').forEach(function (n) { var v = D(n.getAttribute('data-t-aria')); if (v) n.setAttribute('aria-label', v); });
    barre();
    pied();
    renderAll();
    surLangue.forEach(function (f) { f(); });
  }
  function setLang(l) {
    lang = l;
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* rien */ }
    // Connecté : les e-mails du compte suivront cette langue.
    if (window.LudiNuage && window.LudiNuage.retenirLangue) window.LudiNuage.retenirLangue(lang).catch(function () { /* rien */ });
    applyLang();
  }

  function barre() {
    var hote = document.getElementById('lw-barre');
    if (hote && window.LudiBarre) LudiBarre.rendre(hote, { base: BASE, actif: document.body.getAttribute('data-page'), lang: lang, onLang: setLang });
    document.querySelectorAll('[data-app]').forEach(function (a) {
      a.setAttribute('href', LudiBarre.lienApp(BASE));
      if (LudiBarre.nouveauVenu()) a.textContent = LudiBarre.libelleEssai(lang);
    });
    // Sur un téléphone ou une tablette, le bouton du haut de l'accueil mène au store (Julien, 2026-12-15) ;
    // sur ordinateur, dans l'appli du store ou sur un appareil déjà préparé, il ouvre l'appli comme avant.
    var store = lienStore();
    if (store) document.querySelectorAll('[data-store]').forEach(function (a) {
      a.setAttribute('href', store);
      a.removeAttribute('data-app');
      a.textContent = lang === 'en' ? 'Install Ludiworld' : 'Installer Ludiworld';
    });
  }
  function lienStore() {
    if (window.LudiSortie && LudiSortie.natif()) return null;
    if (LudiBarre.configure && LudiBarre.configure()) return null;
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'https://play.google.com/store/apps/details?id=app.ludiworld';
    // L'App Store viendra ; d'ici là, l'iPhone et l'iPad vont à l'invitation TestFlight de la page des testeurs.
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return BASE + 'testeurs/#installer';
    return null;
  }
  function pied() {
    var f = document.getElementById('lw-pied');
    if (!f) return;
    f.textContent = '';
    f.appendChild(el('p', null, [
      el('span', { text: C().foot }), ' ',
      el('a', { href: 'mailto:' + CONTACT, text: C().footContact }), ' ',
      // Les conseils sont une page du site : pas dans l'appli du store (Julien, 2026-12-05).
      window.LudiSortie && LudiSortie.natif() ? null : el('a', { href: BASE + (lang === 'en' ? 'en/advice/' : 'conseils/'), text: C().footConseils }), ' ',
      el('a', { href: BASE + 'confidentialite/', text: C().footPrivacy })
    ]));
  }

  // ---------- Jeux (accueil) ----------
  // Les premiers jeux en mini-fiches, avec leurs images (site/catalogue.js), et leur fiche au toucher, sur place.
  // La page « Les jeux » les montre tous ; le lien en dessous dit combien il y en a.
  var games = null, gamesFailed = false, APERCU = 4;
  function gameActions(g) {
    var out = [];
    function lien(cls, href, texte, onglet) {
      var a = el('a', { class: cls, href: href, text: texte });
      if (onglet) { a.target = '_blank'; a.rel = 'noopener'; }
      return a;
    }
    if (/^https?:\/\//i.test(g.url || '')) out.push(lien('cat-bouton', g.url, C().gTry, true));
    if (!(window.LudiBarre && LudiBarre.configure())) out.push(lien('cat-bouton creux', LudiBarre.lienApp(BASE), C().gSetup));
    return out;
  }
  function openGame(g) { LudiCatalogue.ouvrir(g, { lang: lang, actions: gameActions(g) }); }
  function renderGames() {
    var list = document.getElementById('jeux-list');
    if (!list) return;
    if (gamesFailed) { list.replaceChildren(el('p', { class: 'jeux-wait', text: C().gError })); return; }
    if (!games) return;
    list.replaceChildren.apply(list, games.slice(0, APERCU).map(function (g) { return LudiCatalogue.miniFiche(g, { lang: lang, onOuvrir: openGame }); }));
    var plus = document.getElementById('jeux-tous');
    if (plus) plus.textContent = C().gAll(games.length);
    var ouverte = LudiCatalogue.ouverte();
    if (ouverte) openGame(ouverte); // la langue a changé : la fiche ouverte se redessine
  }
  function loadGames() {
    if (!document.getElementById('jeux-list') || !window.LudiCatalogue) return;
    LudiCatalogue.charger(BASE).then(function (list) {
      games = list;
      if (!games.length) gamesFailed = true;
      renderGames();
    }).catch(function () { gamesFailed = true; renderGames(); });
  }

  // ---------- Ludiworld aime bien ----------
  var recos = null, recosFailed = false, filtre = 'tout';
  function recoType(r) {
    return el('p', { class: 'reco-type' }, [svg(ICO[r.type] || ICO.serie), el('span', { text: C().recoType[r.type] || r.type })]);
  }
  function manque(v) { return v ? el('dd', { text: pick(v) }) : el('dd', { class: 'manque', text: C().recoMissing }); }
  function recoCard(r) {
    var c = C(), valide = r.status === 'valide';
    var meta = [r.age ? c.years(r.age.min, r.age.max) : null, r.format ? pick(r.format) : null].filter(Boolean).join(' · ');
    var a = el('article', { class: 'reco reco-' + r.type + (valide ? '' : ' en-attente'), id: r.id }, [
      recoType(r),
      el('h3', { text: pick(r.title) }),
      meta ? el('p', { class: 'reco-meta', text: meta }) : null,
      el('p', { class: 'reco-pitch', text: pick(r.pitch) }),
      el('p', { class: 'reco-par' }, [svg(valide ? ICO.soleil : ICO.attente), el('span', { text: valide ? c.recoBy(r.by) : c.recoQueue(r.by) })]),
      el('details', { class: 'reco-plus' }, [
        el('summary', { text: c.recoMore }),
        el('dl', { class: 'reco-fiche' }, [
          el('dt', { text: c.recoLearn }), manque(r.learn),
          el('dt', { text: c.recoWhy }), manque(r.why),
          el('dt', { text: c.recoWatch }), manque(r.watch_out),
          el('dt', { text: r.type === 'appli' ? c.recoWhereApp : c.recoWhere }), manque(r.where),
          r.languages ? el('dt', { text: c.recoLang }) : null,
          r.languages ? el('dd', { text: r.languages.map(function (l) { return c.langs[l] || l; }).join(', ') }) : null
        ])
      ])
    ]);
    return a;
  }
  function renderRecos() {
    // Aperçu (accueil) : quelques recommandations validées, en carnet ligné.
    var apercu = document.getElementById('aime-apercu');
    if (apercu) {
      if (recosFailed) apercu.replaceChildren(el('p', { text: C().gError }));
      else if (recos) apercu.replaceChildren.apply(apercu, recos.filter(function (r) { return r.status === 'valide'; }).slice(0, 8).map(function (r) {
        return el('div', null, [
          el('dt', null, [el('a', { href: BASE + 'aime-bien/#' + r.id, text: pick(r.title) }), el('span', { class: 'carnet-type', text: ' · ' + (C().recoType[r.type] || '') })]),
          el('dd', { text: pick(r.pitch) })
        ]);
      }));
    }
    // Page complète : filtres par type. La sélection de Ludiworld, sans file de propositions (Julien, 2026-11-26).
    var val = document.getElementById('ab-valides');
    if (!val) return;
    if (recosFailed) { val.replaceChildren(el('p', { class: 'jeux-wait', text: C().gError })); return; }
    if (!recos) return;
    var v = recos.filter(function (r) { return r.status === 'valide' && (filtre === 'tout' || r.type === filtre); });
    val.replaceChildren.apply(val, v.length ? v.map(recoCard) : [el('p', { class: 'ab-vide', text: C().recoNone })]);
    document.querySelectorAll('[data-filtre]').forEach(function (b) {
      var k = b.getAttribute('data-filtre');
      b.setAttribute('aria-pressed', String(k === filtre));
      var n = recos.filter(function (r) { return r.status === 'valide' && (k === 'tout' || r.type === k); }).length;
      var compte = b.querySelector('.compte');
      if (compte) compte.textContent = String(n);
    });
  }
  function loadRecos() {
    if (!document.getElementById('aime-apercu') && !document.getElementById('ab-valides')) return;
    document.querySelectorAll('[data-filtre]').forEach(function (b) {
      b.addEventListener('click', function () { filtre = b.getAttribute('data-filtre'); renderRecos(); });
    });
    getJSON(BASE + 'aime-bien/fiches.json').then(function (f) {
      recos = (f && f.items) || [];
      renderRecos();
      var cible = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (cible && cible.classList.contains('reco')) { var d = cible.querySelector('details'); if (d) d.open = true; cible.scrollIntoView(); }
    }).catch(function () { recosFailed = true; renderRecos(); });
  }

  function renderAll() { renderGames(); renderRecos(); }

  // Le parent qui lit le site reste « dans le carnet » tant qu'il est actif (sinon le code sera redemandé).
  ['pointerdown', 'keydown', 'scroll'].forEach(function (ev) {
    document.addEventListener(ev, function () { if (window.LudiBarre && LudiBarre.parentOuvert()) LudiBarre.ouvrirParent(); }, { passive: true, capture: true });
  });

  window.LudiSite = {
    en: function (dict) { Object.keys(dict).forEach(function (k) { EN[k] = dict[k]; }); },
    texte: D, langue: function () { return lang; }, rafraichir: barre, surLangue: function (f) { surLangue.push(f); }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var meta = document.querySelector('meta[name="description"]');
    if (meta) FR.metaDesc = meta.getAttribute('content');
    FR.docTitle = document.title;
    document.querySelectorAll('[data-t]').forEach(function (n) { FR[n.getAttribute('data-t')] = n.innerHTML; });
    document.querySelectorAll('[data-t-alt]').forEach(function (n) { FR[n.getAttribute('data-t-alt')] = n.getAttribute('alt'); });
    document.querySelectorAll('[data-t-aria]').forEach(function (n) { FR[n.getAttribute('data-t-aria')] = n.getAttribute('aria-label'); });
    loadGames();
    loadRecos();
    applyLang();
  });
})();
