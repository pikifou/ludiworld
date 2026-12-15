/* Ludiworld : la barre du site, sur les pages du site. Le côté parent de l'appli a son propre et unique bandeau
   (Julien, 2026-11-18 : jamais deux bandeaux) ; il y reprend le logo (vers le site), la pastille et FR / EN (appli()).
   Sur le site : Accueil, Les jeux, Ludiworld aime bien, Vos idées (la boîte à idées et les sondages), FR / EN, le compte (« Se connecter », ou connecté, une pastille : initiale
   et début de l'adresse, qui ouvre Ouvrir l'appli / Mon compte / Se déconnecter). Sur une page du site d'un appareil préparé
   ou d'un parent connecté, le bouton de droite est « Ouvrir l'appli → » (vers app/#carnet).
   Le site est à la racine, l'appli sous app/ : la marque et « Accueil » mènent à la racine, même depuis l'appli.
   Dessous, une fine ligne : les promesses de Ludiworld, dites une seule fois ici (pas dans les fiches), qui mène à la charte.
   Elle porte aussi l'état du parent (code donné il y a peu) et l'adresse du compte, lus par l'appli et les pages.
   Explorer (l'arbre des compétences) existe mais n'est lié nulle part : il attend d'avoir bien plus de jeux. */
(function () {
  'use strict';

  var STORE = 'ludiworld.v1';
  var CLE_PARENT = 'ludiworld.parent'; // dernière activité du parent (sessionStorage), après son code
  var DUREE_PARENT = 5 * 60 * 1000;   // au-delà, le côté parent redemande le code
  var CLE_SESSION = 'ludiworld.session'; // la session du compte (site/nuage.js)
  // Le projet Supabase de Ludiworld. La clé est publique par nature : ce sont les règles de la base qui protègent les données.
  // Vide : pas de compte, le site et l'appli marchent comme avant. window.LUDI_NUAGE sert aux tests.
  var NUAGE = window.LUDI_NUAGE || { url: 'https://mtjayvylkapxblzybjrv.supabase.co', cle: 'sb_publishable_4t-dJM6WstpVtr31qgESmQ_bK0FEc9v',
    // L'identifiant public du client Google (« Se connecter avec Google »), projet Google Cloud `ludiworld`.
    google: '204172822167-c1kkt3726ds36mfeoo7qshq784pl0f00.apps.googleusercontent.com' };

  var T = {
    fr: {
      nav: 'Ludiworld', accueil: 'Accueil', monLudi: 'Mon Ludiworld', jeux: 'Les jeux', creer: 'Créer un jeu', aime: 'Ludiworld aime bien', idees: 'Vos idées',
      code: 'demande le code parent', preparer: 'Préparer Ludiworld',
      connexion: 'Se connecter', compte: 'Mon compte', compteApple: 'Compte Apple', essayer: 'Essayer',
      connecte: 'Connecté', connecteAvec: 'Connecté avec', sortir: 'Se déconnecter',
      sortirPerdu: 'Se déconnecter vide cet appareil. La copie en ligne n’est pas active : les enfants, leurs jeux, le temps de jeu et le code parent seront perdus. Se déconnecter quand même ?',
      ouvrirApp: 'Ouvrir l’appli', leSite: 'Le site Ludiworld', retourApp: 'Retour à l’appli',
      promesses: ['Sans pub', 'Rien à acheter', 'Aucun inconnu'], charte: 'La charte de Ludiworld', menu: 'Les pages du site'
    },
    en: {
      nav: 'Ludiworld', accueil: 'Home', monLudi: 'My Ludiworld', jeux: 'The games', creer: 'Make a game', aime: 'Ludiworld likes', idees: 'Your ideas',
      code: 'asks for the parent code', preparer: 'Set up Ludiworld',
      connexion: 'Sign in', compte: 'My account', compteApple: 'Apple account', essayer: 'Try it',
      connecte: 'Signed in', connecteAvec: 'Signed in as', sortir: 'Sign out',
      sortirPerdu: 'Signing out empties this device. The online copy is not on: the children, their games, play time and the parent code will be lost. Sign out anyway?',
      ouvrirApp: 'Open the app', leSite: 'The Ludiworld website', retourApp: 'Back to the app',
      promesses: ['No ads', 'Nothing to buy', 'No strangers'], charte: 'The Ludiworld charter', menu: 'The website pages'
    }
  };
  var ICO = {
    soleil: '<circle cx="12" cy="12" r="5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></g>',
    menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
    cadenas: '<rect x="4" y="10.5" width="16" height="11" rx="2.5" fill="currentColor"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" fill="none" stroke="currentColor" stroke-width="2.4"/>',
    coche: '<path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
    chevron: '<path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    maison: '<path d="M3.5 11.5L12 4l8.5 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 10.5V20h12v-9.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><rect x="10" y="14" width="4" height="6" fill="currentColor"/>',
    personne: '<circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c.6-4.4 3.8-7 8-7s7.4 2.6 8 7z" fill="currentColor"/>',
    fleche: '<path d="M4 12h15M13.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
    retour: '<path d="M20 12H5M10.5 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
    sortie: '<path d="M14 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M11 12h9.5M17 8.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
  };

  // Ludiworld est-il préparé sur cet appareil (un code parent existe) ?
  function configure() {
    try { var s = JSON.parse(localStorage.getItem(STORE)); return !!(s && s.famille && s.famille.pin); } catch (e) { return false; }
  }
  function parentOuvert() {
    try { var v = Number(sessionStorage.getItem(CLE_PARENT)); return v > 0 && Date.now() - v < DUREE_PARENT; } catch (e) { return false; }
  }
  function ouvrirParent() { try { sessionStorage.setItem(CLE_PARENT, String(Date.now())); } catch (e) { /* rien */ } }
  function fermerParent() { try { sessionStorage.removeItem(CLE_PARENT); } catch (e) { /* rien */ } }
  function nuageActif() { return !!(NUAGE.url && NUAGE.cle); }
  function connecte() { try { return nuageActif() && !!localStorage.getItem(CLE_SESSION); } catch (e) { return false; } }
  // Quelqu'un de nouveau : le bouton s'appelle « Essayer ». Il mène droit à la préparation de l'appareil
  // (sans questions ni compte : le compte se propose à la fin, facultatif).
  function nouveauVenu() { return nuageActif() && !configure() && !connecte(); }
  // L'appli vit sous app/ (le site est à la racine, Julien 2026-11-18).
  function lienApp(base) { return (base || '') + 'app/' + (configure() ? '' : '#demarrer'); }
  // Son Ludiworld : le côté parent de l'appli (derrière le code) ; un appareil pas encore préparé ouvre l'appli (la préparation).
  function lienMonLudi(base) { return (base || '') + 'app/' + (configure() ? '#carnet' : ''); }
  function sessionCompte() { try { return JSON.parse(localStorage.getItem(CLE_SESSION)) || null; } catch (e) { return null; } }
  // Le nom montré dans la pastille : le début de l'adresse, avant @ (le compte n'a pas de prénom).
  // L'adresse relais d'Apple (« Masquer mon adresse e-mail ») ne se montre jamais : « Compte Apple » à la place.
  function relaisApple(e) { return /@privaterelay\.appleid\.com$/i.test(String(e || '')); }
  function nomCompte(D) {
    var s = sessionCompte(), e = s && typeof s.email === 'string' ? s.email : '';
    if (relaisApple(e)) return (D || {}).compteApple || 'Apple';
    var i = e.indexOf('@');
    var n = i > 0 ? e.slice(0, i) : e;
    return n.length > 24 ? n.slice(0, 23) + '…' : n;
  }

  // Ce que « Se déconnecter » efface sur un appareil préparé (Julien, 2026-12-14 : l'appareil oublie tout et revient au
  // premier écran, comme « Vider cet appareil »). Restent : la langue, et ce qui n'est pas la maison (déménagements faits).
  var GARDER = ['ludiworld.lang', 'ludiworld.transfertJeux', 'ludiworld.demenagement', 'ludiworld.paquet'];
  function oublierAppareil() {
    window.LUDI_OUBLIE = true; // app.js n'écrit plus le foyer en quittant la page
    [localStorage, sessionStorage].forEach(function (st) {
      try {
        var cles = [];
        for (var i = 0; i < st.length; i++) cles.push(st.key(i));
        cles.forEach(function (k) { if (/^ludiworld\./.test(k) && GARDER.indexOf(k) < 0) st.removeItem(k); });
      } catch (e) { /* rien */ }
    });
  }
  // La copie en ligne est-elle active pour ce compte sur cet appareil ? (sinon, se déconnecter perd la maison)
  function copieActive() {
    try {
      var s = sessionCompte(), l = JSON.parse(localStorage.getItem('ludiworld.synchro'));
      return !!(s && l && l.compte === s.id && l.active !== false);
    } catch (e) { return false; }
  }
  // Avant de se déconnecter : sur un appareil préparé sans copie en ligne, on prévient que tout sera perdu.
  function oublierPermis(lang) {
    if (!configure() || copieActive()) return true;
    return window.confirm((T[lang] || T.fr).sortirPerdu);
  }
  // Aller à l'appli au premier écran, en rechargeant même si on y est déjà (côté parent ouvert).
  function versPremierEcran() {
    var u = new URL('app/', RACINE);
    if (u.pathname === location.pathname) { history.replaceState(null, '', u.pathname); location.reload(); }
    else location.href = u.href;
  }

  // « Se déconnecter » depuis la barre : le même effet que sur la page du compte. Appareil préparé : il oublie tout et
  // revient au premier écran de l'appli ; sinon, retour à l'accueil du site (à l'appli dans l'appli du store).
  function seDeconnecter(accueil, lang, bouton) {
    if (!oublierPermis(lang)) { if (bouton) bouton.disabled = false; return; }
    var s = sessionCompte(), vider = configure();
    try { localStorage.removeItem('ludiworld.envie'); } catch (e) { /* rien */ }
    function oublier() {
      try { ['ludiworld.session', 'ludiworld.synchro', 'ludiworld.liaison'].forEach(function (k) { localStorage.removeItem(k); }); } catch (e) { /* rien */ }
    }
    function fini() {
      oublier();
      if (vider) { oublierAppareil(); versPremierEcran(); return; }
      location.href = natif() ? RACINE + 'app/' : new URL(accueil, document.baseURI).href;
    }
    var fait;
    if (window.LudiNuage && window.LudiNuage.deconnecter) fait = window.LudiNuage.deconnecter();
    else if (s && s.jeton && s.expire > Date.now()) {
      // Pages qui ne chargent pas le client du compte : on ferme la session chez Supabase directement (hors ligne : on oublie quand même).
      fait = fetch(NUAGE.url.replace(/\/$/, '') + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: NUAGE.cle, Authorization: 'Bearer ' + s.jeton } });
    } else fait = Promise.resolve();
    fait.then(fini, fini);
  }

  // Le petit menu du compte (pastille) : un seul ouvert, fermé par Échap, par un toucher ailleurs, ou quand le focus en sort.
  function fermerQui(rendreFocus) {
    Array.prototype.forEach.call(document.querySelectorAll('.lw-qui-menu:not([hidden])'), function (m) {
      m.hidden = true;
      var b = m.parentNode.querySelector('.lw-pastille');
      b.setAttribute('aria-expanded', 'false');
      if (rendreFocus) b.focus();
    });
  }
  document.addEventListener('click', function (ev) { if (!(ev.target.closest && ev.target.closest('.lw-qui'))) fermerQui(false); });
  document.addEventListener('focusin', function (ev) { if (!(ev.target.closest && ev.target.closest('.lw-qui'))) fermerQui(false); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && document.querySelector('.lw-qui-menu:not([hidden])')) { ev.stopPropagation(); fermerQui(true); }
  }, true);

  function svg(nom) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'lw-ico');
    s.innerHTML = ICO[nom];
    return s;
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] === null || attrs[k] === undefined) return;
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'onclick') n.addEventListener('click', attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  var nQui = 0;
  function pastille(D, b, accueil, o) {
    var nom = nomCompte(D), s = sessionCompte();
    var email = s && s.email && !relaisApple(s.email) ? String(s.email) : '';
    var initiale = s && relaisApple(s.email) ? '' : (nom.match(/[0-9A-Za-zÀ-ÿ]/) || [''])[0].toUpperCase();
    var id = 'lw-qui-menu-' + (++nQui);
    var dansAppli = !!document.getElementById('player'); // côté parent de l'appli : on y est déjà
    var bouton = el('button', {
      type: 'button', class: 'lw-pastille', 'aria-expanded': 'false', 'aria-controls': id,
      'aria-label': D.connecte + ' : ' + (nom || D.compte), title: email || null
    }, [
      el('span', { class: 'lw-rond', 'aria-hidden': 'true' }, [initiale || svg('personne'), el('span', { class: 'lw-coche' }, [svg('coche')])]),
      el('span', { class: 'lw-qui-txt', 'aria-hidden': 'true' }, [el('span', { class: 'lw-qui-etat', text: D.connecte }), el('span', { class: 'lw-qui-nom', text: nom || D.compte })]),
      el('span', { class: 'lw-chevron', 'aria-hidden': 'true' }, [svg('chevron')])
    ]);
    function item(href, ico, texte, courant) {
      return el('li', null, [el('a', { href: href, class: 'lw-qui-item', 'aria-current': courant ? 'page' : null }, [svg(ico), texte])]);
    }
    var menu = el('div', { class: 'lw-qui-menu', id: id, hidden: '' }, [
      email ? el('p', { class: 'lw-qui-tete' }, [el('span', { text: D.connecteAvec }), el('strong', { text: email })]) : null,
      el('ul', null, [
        // Dans l'appli : le chemin vers le site ; sur le site : le chemin vers l'appli.
        // Dans l'appli du store, pas de site (Julien, 2026-12-05) : rien vers le site.
        dansAppli ? (natif() ? null : item(accueil, 'maison', D.leSite, false)) : item(lienMonLudi(b), 'fleche', D.ouvrirApp, false),
        item(b + 'compte/#espace', 'personne', D.compte, o.actif === 'compte'),
        el('li', null, [el('button', { type: 'button', class: 'lw-qui-item lw-sortir', onclick: function () { this.disabled = true; seDeconnecter(accueil, o.lang, this); } }, [svg('sortie'), D.sortir])])
      ])
    ]);
    bouton.addEventListener('click', function () {
      var ouvrir = menu.hidden;
      fermerQui(false);
      menu.hidden = !ouvrir;
      bouton.setAttribute('aria-expanded', String(ouvrir));
    });
    return el('div', { class: 'lw-qui' }, [bouton, menu]);
  }

  // o : { base: chemin vers la racine du site ('' ou '../'), actif, lang, onLang(l),
  //       action : le bouton de droite fourni par l'appli (côté parent), ou false pour n'en mettre aucun,
  //       replie : sur téléphone, les pages du site passent dans un menu (côté parent, où la place manque) }
  var menuOuvert = false;
  function rendre(hote, o) {
    if (natif()) return rendreAppli(hote, o);
    var D = T[o.lang] || T.fr;
    var b = o.base || '';
    var conf = configure(), ouvert = parentOuvert();
    function onglet(x) {
      return el('a', { href: x[1], 'aria-current': x[0] === o.actif ? 'page' : null, class: 'lw-onglet lw-' + x[0] }, [D[x[0]]]);
    }
    var accueil = b || './'; // l'accueil du site, c'est sa racine
    var onglets = [['accueil', accueil], ['jeux', b + 'les-jeux/'], ['aime', b + 'aime-bien/'], ['idees', b + 'idees/']];
    // « Créer un jeu » (creer/) n'est plus dans la barre : la page reste à son adresse, liée nulle part (Julien, 2026-11-18).
    var nav = el('nav', { class: 'lw-onglets', 'aria-label': D.nav }, onglets.map(onglet));
    var langs = el('div', { class: 'lw-langs', role: 'group', 'aria-label': 'Langue / Language' }, ['fr', 'en'].map(function (l) {
      return el('button', { type: 'button', lang: l, 'aria-pressed': String(o.lang === l), text: l.toUpperCase(), onclick: function () { o.onLang(l); } });
    }));
    // Sur une page du site d'un appareil préparé ou d'un parent connecté, un seul retour : « Mon Ludiworld »
    // (le côté parent de l'appli, avec un cadenas si le code sera demandé).
    var co = connecte();
    var action = null;
    if (o.action) action = o.action;
    else if (o.action === false) action = null;
    else if (conf || co) action = el('a', { class: 'lw-action lw-vers-parent', href: lienMonLudi(b), title: conf && !ouvert ? D.code : null }, [conf && !ouvert ? svg('cadenas') : null, D.ouvrirApp, svg('fleche')]);
    else if (nouveauVenu()) action = el('a', { class: 'lw-action', href: lienApp(b) }, [svg('soleil'), D.essayer]);
    else action = el('a', { class: 'lw-action', href: lienApp(b) }, [svg('soleil'), D.preparer]);
    var menu = null;
    if (o.replie) {
      menu = el('button', { type: 'button', class: 'lw-menu', 'aria-expanded': String(menuOuvert), 'aria-label': D.menu, title: D.menu, onclick: function () {
        menuOuvert = !menuOuvert;
        menu.setAttribute('aria-expanded', String(menuOuvert));
        menu.closest('.lw-barre').classList.toggle('lw-ouvert', menuOuvert);
      } }, [svg('menu')]);
    }
    // Le compte : « Se connecter », ou, connecté, la pastille (initiale et nom) qui ouvre un petit menu.
    var lienCompte = null;
    if (co) lienCompte = pastille(D, b, accueil, o);
    else if (nuageActif()) lienCompte = el('a', { class: 'lw-compte', href: b + 'compte/#connexion', 'aria-current': o.actif === 'compte' ? 'page' : null, text: D.connexion });
    hote.textContent = '';
    hote.appendChild(el('header', { class: 'lw-barre' + (o.replie ? ' lw-replie' : '') + (o.replie && menuOuvert ? ' lw-ouvert' : '') }, [
      el('a', { class: 'lw-marque', href: accueil, 'aria-label': 'Ludiworld' }, ['Ludi', el('span', { text: 'world' })]),
      nav,
      el('div', { class: 'lw-cote' }, [langs, lienCompte, action, menu])
    ]));
    // Les promesses de tous les jeux de Ludiworld : une fois ici, jamais dans une fiche.
    var pr = [];
    D.promesses.forEach(function (x, i) { if (i) pr.push(el('span', { class: 'lw-point', 'aria-hidden': 'true', text: '·' })); pr.push(el('span', { text: x })); });
    hote.appendChild(el('a', { class: 'lw-promesses', href: accueil + '#charte', title: D.charte }, pr));
  }

  // Dans l'appli du store (Julien, 2026-12-05 : « c'est le /app du site web uniquement ») : les seules pages hors de app/
  // sont le compte et les données. Leur barre est celle de l'appli : le retour à l'appli, FR / EN, le compte. Pas d'onglets
  // du site, pas de lien vers le site, pas la ligne des promesses (elle mène à la charte, sur le site).
  function rendreAppli(hote, o) {
    var D = T[o.lang] || T.fr, b = o.base || '';
    var langs = el('div', { class: 'lw-langs', role: 'group', 'aria-label': 'Langue / Language' }, ['fr', 'en'].map(function (l) {
      return el('button', { type: 'button', lang: l, 'aria-pressed': String(o.lang === l), text: l.toUpperCase(), onclick: function () { o.onLang(l); } });
    }));
    var co = connecte();
    var compte = co ? pastille(D, b, b || './', o) : null;
    hote.textContent = '';
    hote.appendChild(el('header', { class: 'lw-barre lw-barre-appli' }, [
      el('a', { class: 'lw-action lw-retour-app', href: lienMonLudi(b) }, [svg('retour'), D.retourApp]),
      el('span', { class: 'lw-marque', 'aria-label': 'Ludiworld' }, ['Ludi', el('span', { text: 'world' })]),
      el('div', { class: 'lw-cote' }, [langs, compte])
    ]));
  }

  // Côté parent de l'appli : un seul bandeau (Julien, 2026-11-18), pas la barre du site. L'appli y met ces pièces :
  // le logo (bouton vers l'accueil du site), la pastille « Connecté » (ou rien), FR / EN, et « Se connecter » sans compte.
  function appli(o) {
    var D = T[o.lang] || T.fr, b = o.base || '', accueil = b || './';
    return {
      // Dans l'appli du store, le logo ne mène nulle part : il n'y a pas de site (Julien, 2026-12-05).
      marque: natif() ? el('span', { class: 'lw-marque', 'aria-label': 'Ludiworld' }, ['Ludi', el('span', { text: 'world' })])
        : el('a', { class: 'lw-marque', href: accueil, title: D.leSite, 'aria-label': D.leSite }, ['Ludi', el('span', { text: 'world' })]),
      qui: connecte() ? pastille(D, b, accueil, o) : null,
      connexion: !connecte() && nuageActif() ? el('a', { class: 'lw-compte', href: b + 'compte/#connexion', text: D.connexion }) : null,
      langs: el('div', { class: 'lw-langs', role: 'group', 'aria-label': 'Langue / Language' }, ['fr', 'en'].map(function (l) {
        return el('button', { type: 'button', lang: l, 'aria-pressed': String(o.lang === l), text: l.toUpperCase(), onclick: function () { o.onLang(l); } });
      }))
    };
  }

  // Pages du site : quand une nouvelle version publiée prend la main, on recharge pour l'afficher.
  // (L'appli, elle, s'en occupe dans app.js, pour ne pas couper une partie.)
  if ('serviceWorker' in navigator && !document.getElementById('player')) {
    var dejaServi = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (dejaServi) location.reload();
      dejaServi = true;
    });
  }

  // ---------- La porte devant chaque sortie, dans l'appli du store (Julien, 2026-12-03) ----------
  // Dans l'appli du store seulement (Capacitor) : toute sortie vers un autre site ou l'e-mail (« Nous écrire », « Essayer le jeu »,
  // une sortie bloquée et signalée par la coquille, module LudiSortie) passe d'abord par le code parent. La porte est celle du
  // côté parent (openGate, dans app.js) : dans l'appli, app.js la donne (window.LudiPorteSortie) ; sur une page du site, on passe
  // par l'appli (app/#sortie=…), qui revient ensuite à la page. Après la porte seulement, l'appli ouvre l'adresse dehors.
  // Dans un navigateur, rien ne change.
  var RACINE = (function () {
    try { return new URL('../', document.currentScript.src).href; } catch (e) { return new URL('./', location.href).href; }
  })();
  function natif() {
    try { var c = window.Capacitor; return !!(c && c.isNativePlatform && c.isNativePlatform()); } catch (e) { return false; }
  }
  function moduleSortie() {
    try {
      var c = window.Capacitor;
      return natif() && c.isPluginAvailable && c.isPluginAvailable('LudiSortie') && c.Plugins && c.Plugins.LudiSortie ? c.Plugins.LudiSortie : null;
    } catch (e) { return null; }
  }
  // Une adresse qui quitte Ludiworld : un autre site, ou un autre schéma qu'une page (mailto:, tel:…).
  function sortante(adresse) {
    var u;
    try { u = new URL(adresse, document.baseURI); } catch (e) { return false; }
    if (/^(javascript|data|blob|about):$/.test(u.protocol)) return false;
    // L'appli iPhone, rangée dans l'iPhone, est servie en capacitor://localhost : ses propres pages ne sortent pas.
    if (u.protocol === location.protocol && u.host === location.host && !/^https?:$/.test(u.protocol)) return false;
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return true;
    if (u.hostname === 'ludiworld.app' || /\.ludiworld\.app$/.test(u.hostname)) return false;
    return u.href.indexOf(RACINE) !== 0; // la même adresse que le site (serveur de dev, ancienne adresse)
  }
  // Ce que l'appli accepte d'ouvrir dehors, après la porte : un site ou un e-mail (comme LudiSortie.ouvrir).
  function ouvrable(adresse) {
    try { return /^(https?|mailto):$/.test(new URL(adresse, document.baseURI).protocol) && sortante(adresse); } catch (e) { return false; }
  }
  // Après la porte : l'adresse s'ouvre hors de l'appli. Sans le module (Android 1.1.1, iPhone), Capacitor l'ouvre lui-même dehors.
  function ouvrirDehors(adresse) {
    var m = moduleSortie();
    if (m && m.ouvrir) { try { m.ouvrir({ url: adresse }).catch(function () { /* rien */ }); } catch (e) { /* rien */ } return true; }
    location.href = adresse;
    return false;
  }
  function demanderSortie(adresse) {
    var u = new URL(adresse, document.baseURI).href;
    if (!ouvrable(u)) return;
    if (typeof window.LudiPorteSortie === 'function') { window.LudiPorteSortie(u); return; }
    location.href = RACINE + 'app/#sortie=' + encodeURIComponent(u);
  }
  if (natif()) {
    // Un lien touché qui quitte Ludiworld : la porte d'abord (avant les autres écouteurs de la page).
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a || ev.defaultPrevented || !sortante(a.href)) return;
      ev.preventDefault();
      ev.stopPropagation();
      demanderSortie(a.href);
    }, true);
    // Une sortie que la coquille a bloquée (une page qui change d'adresse toute seule, window.open…).
    var m = moduleSortie();
    if (m && m.addListener) { try { m.addListener('sortie', function (d) { if (d && d.url) demanderSortie(d.url); }); } catch (e) { /* rien */ } }
  }

  // Dans l'appli du store, une page du site autre que le compte et les données renvoie à l'appli (Julien, 2026-12-05).
  if (natif()) {
    var ici = location.href.indexOf(RACINE) === 0 ? location.pathname.slice(new URL(RACINE).pathname.length) : '';
    if (!/^(app|compte|confidentialite)\//.test(ici)) location.replace(RACINE + 'app/');
  }

  window.LudiBarre = {
    rendre: rendre, appli: appli, configure: configure, lienApp: lienApp, lienMonLudi: lienMonLudi, nouveauVenu: nouveauVenu, connecte: connecte,
    nuage: function () { return NUAGE; }, libelleEssai: function (lang) { var D = T[lang] || T.fr; return D.essayer; },
    parentOuvert: parentOuvert, oublierAppareil: oublierAppareil, oublierPermis: oublierPermis, versPremierEcran: versPremierEcran, ouvrirParent: ouvrirParent, fermerParent: fermerParent
  };
  window.LudiSortie = { natif: natif, sortante: sortante, ouvrable: ouvrable, demander: demanderSortie, ouvrirDehors: ouvrirDehors };
})();
