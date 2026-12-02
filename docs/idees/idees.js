/* Ludiworld, Vos idées (lot 3, spec/idees.md) : la boîte à idées et les sondages.
   Lire est ouvert à tous (idees_publiques, sondages_publics, sans jeton) ; proposer, dire « Moi aussi » et répondre demandent un compte
   de parent connecté. Les profils d'exemple sont marqués partout, leurs « Moi aussi » comptés à part (jamais dans le nombre de parents).
   Les textes des familles passent toujours par textContent, jamais innerHTML. Le français dynamique est ici, l'anglais dans en.js. */
(function () {
  'use strict';

  var N = window.LudiNuage;
  var FR = {
    parents: function (n) { return n > 1 ? 'parents' : 'parent'; },
    moiAussi: 'Moi aussi',
    moiAussiFait: 'Moi aussi',
    moiAussiAria: function (n) { return 'Moi aussi. ' + n + ' ' + (n > 1 ? 'parents veulent' : 'parent veut') + ' cette idée.'; },
    unParent: 'Un parent',
    deSonEnfant: function (a) { return 'l\'idée de son enfant, ' + a; },
    ages: { '4-5': '4 à 5 ans', '6-7': '6 à 7 ans', '8-10': '8 à 10 ans', '11-12': '11 à 12 ans' },
    badge: 'Profil d\'exemple',
    badgeTitre: 'Un parent imaginé par Ludiworld : il ne compte pas parmi les parents.',
    plusExemples: function (n) { return '+ ' + n + (n > 1 ? ' profils d\'exemple' : ' profil d\'exemple'); },
    votreIdee: 'Votre idée',
    sorti: 'Sorti',
    voirJeu: function (t) { return 'Voir le jeu : ' + t; },
    vide: 'Pas encore d\'idée ici.',
    erreur: 'Les idées n\'ont pas pu se charger. Réessayez avec du réseau.',
    sansBase: 'Les idées des familles arrivent bientôt ici.',
    etats: { 'a-relire': 'En relecture', acceptee: 'Montrée', refusee: 'Pas montrée', sortie: 'Sortie' },
    retirer: 'Retirer',
    retirerSur: 'Retirer cette idée ?',
    merci: 'Merci ! Votre idée est en relecture.',
    tropCourt: 'Écrivez au moins quelques mots.',
    reseau: 'Pas de réseau : rien n\'est parti. Réessayez.',
    trop: 'Vous avez déjà plusieurs idées en relecture. Attendez qu\'elles soient lues.',
    confirmer: 'Confirmez d\'abord votre adresse, avec le lien reçu par e-mail.',
    session: 'Reconnectez-vous pour continuer.',
    rate: 'Ça n\'a pas marché. Réessayez dans un moment.',
    sondage: 'Sondage',
    sondageFerme: 'Sondage fermé',
    reponses: function (n) { return n > 1 ? n + ' parents ont répondu' : n === 1 ? '1 parent a répondu' : 'Pas encore de réponse'; },
    votreReponse: 'Votre réponse',
    changer: 'Changer ma réponse',
    sondageConnexion: 'Connectez-vous pour répondre.',
    compteur: function (n) { return n + ' / 200'; },
    placeholder: 'Un jeu où l\'on…'
  };
  function tx(k) {
    var v = LudiSite.langue() === 'en' ? LudiSite.texte(k) : undefined;
    if (v === undefined) v = FR[k];
    if (typeof v === 'function') return v.apply(null, Array.prototype.slice.call(arguments, 1));
    return v;
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'onclick') n.addEventListener('click', v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); });
    return n;
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  var ICO = {
    main: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V13c0 4.5-2.5 8-6.5 8-3 0-4.5-1.8-6-4.5L3 13.6a1.5 1.5 0 0 1 2.5-1.6L8 15"/>',
    coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    etoile: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
    fleche: '<path d="M4 12h15M13.5 6l6 6-6 6"/>'
  };
  function svg(nom) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'id-ico');
    s.innerHTML = ICO[nom];
    return s;
  }

  var etat = { idees: null, profils: {}, sondages: [], mes: { idees: [], voix: [], reponses: {} }, erreur: false, tri: 'partagees', jeux: {}, changer: {} };
  function connecte() { return !!(N && N.actif() && N.connecte()); }
  function nomProfil(id) { var p = etat.profils[id]; return p ? p.nom : id; }
  function quiProfil(id) { var p = etat.profils[id]; return p && p.qui ? (p.qui[LudiSite.langue()] || p.qui.fr || '') : ''; }
  // Après « Se connecter », revenir ici (compte/compte.js lit ludiworld.retourCompte).
  function retenirRetour() { try { sessionStorage.setItem('ludiworld.retourCompte', '../idees/'); } catch (e) { /* rien */ } }

  // ---------- Une idée ----------
  function badge() { return el('span', { class: 'id-badge', title: tx('badgeTitre'), text: tx('badge') }); }
  function texteIdee(i) {
    // Dans l'autre langue, la traduction si quelqu'un l'a écrite ; sinon le texte tel que le parent l'a écrit.
    var l = LudiSite.langue();
    if (i.langue !== l && i.traduction) return el('p', { class: 'id-texte', lang: l, text: i.traduction });
    return el('p', { class: 'id-texte', lang: i.langue, text: i.texte });
  }
  function boutonMoi(i) {
    var mienne = etat.mes.voix.indexOf(i.id) !== -1;
    if (i.etat === 'sortie') return null;
    if (!connecte()) {
      return el('a', { class: 'id-moi', href: '../compte/#connexion', onclick: retenirRetour, 'aria-label': tx('moiAussiAria', i.parents) }, [svg('main'), tx('moiAussi')]);
    }
    return el('button', {
      type: 'button', class: 'id-moi', 'aria-pressed': String(mienne), 'data-moi': i.id, 'aria-label': tx('moiAussiAria', i.parents),
      onclick: function () { moiAussi(i, !mienne, this); }
    }, [svg(mienne ? 'coche' : 'main'), mienne ? tx('moiAussiFait') : tx('moiAussi')]);
  }
  function carte(i) {
    var ex = i.exemple, sortie = i.etat === 'sortie';
    var qui;
    if (ex) qui = el('p', { class: 'id-qui' }, [el('b', { text: nomProfil(ex) }), ' ', badge(), quiProfil(ex) ? el('span', { class: 'id-qui-ligne', text: quiProfil(ex) }) : null]);
    else qui = el('p', { class: 'id-qui' }, [el('b', { text: tx('unParent') }), i.age ? ' · ' + tx('deSonEnfant', tx('ages')[i.age] || i.age) : null]);
    // Les autres profils d'exemple qui disent « Moi aussi » (l'auteur, s'il en est un, est déjà marqué sur son nom).
    var exs = (i.exemples || []).filter(function (x) { return x !== ex; });
    var lienJeu = null;
    if (sortie && i.jeu) {
      var titre = etat.jeux[i.jeu] ? (etat.jeux[i.jeu][LudiSite.langue()] || etat.jeux[i.jeu].fr) : i.jeu;
      lienJeu = el('a', { class: 'id-jeu', href: '../les-jeux/#' + encodeURIComponent(i.jeu) }, [tx('voirJeu', titre), svg('fleche')]);
    }
    return el('li', { class: 'id-idee' + (ex ? ' id-de-exemple' : '') + (sortie ? ' id-sortie' : ''), 'data-idee': i.id }, [
      el('div', { class: 'id-voix' }, [el('b', { class: 'id-n', text: i.parents }), el('span', { text: tx('parents', i.parents) })]),
      el('div', { class: 'id-corps' }, [
        sortie ? el('p', { class: 'id-tampon' }, [svg('etoile'), tx('sorti')]) : null,
        texteIdee(i),
        qui,
        el('div', { class: 'id-bas' }, [
          boutonMoi(i),
          exs.length ? el('p', { class: 'id-exemples', title: exs.map(nomProfil).join(', ') }, [badge(), ' ', tx('plusExemples', exs.length), el('span', { class: 'id-noms', text: ' : ' + exs.map(nomProfil).join(', ') })]) : null,
          lienJeu
        ])
      ])
    ]);
  }

  function rendreIdees() {
    var hote = $('id-idees');
    if (!N || !N.actif()) { hote.replaceChildren(el('li', { class: 'id-attente', text: tx('sansBase') })); return; }
    if (etat.erreur) { hote.replaceChildren(el('li', { class: 'id-attente id-erreur', role: 'alert', text: tx('erreur') })); return; }
    if (!etat.idees) return;
    var ouvertes = etat.idees.filter(function (i) { return i.etat !== 'sortie'; });
    if (etat.tri === 'recentes') ouvertes = ouvertes.slice().sort(function (a, b) { return a.cree_le < b.cree_le ? 1 : a.cree_le > b.cree_le ? -1 : 0; });
    // Sinon l'ordre de la base : les parents d'abord (jamais les profils d'exemple), puis les plus récentes.
    hote.replaceChildren.apply(hote, ouvertes.length ? ouvertes.map(carte) : [el('li', { class: 'id-attente', text: tx('vide') })]);
    var sorties = etat.idees.filter(function (i) { return i.etat === 'sortie'; });
    $('id-sorties').hidden = !sorties.length;
    $('id-sorties-l').replaceChildren.apply($('id-sorties-l'), sorties.map(carte));
    document.querySelectorAll('[data-tri]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tri') === etat.tri)); });
  }

  function moiAussi(i, oui, bouton) {
    bouton.disabled = true;
    N.moiAussi(i.id, oui).then(function (n) {
      if (oui) { if (etat.mes.voix.indexOf(i.id) === -1) etat.mes.voix.push(i.id); }
      else etat.mes.voix = etat.mes.voix.filter(function (x) { return x !== i.id; });
      if (typeof n === 'number') i.parents = n;
      rendreIdees();
      var b = document.querySelector('[data-moi="' + i.id + '"]');
      if (b) b.focus();
    }).catch(function (e) {
      bouton.disabled = false;
      bouton.parentNode.appendChild(el('p', { class: 'id-msg-court', role: 'alert', text: messageErreur(e) }));
    });
  }
  function messageErreur(e) {
    var m = String((e && e.message) || '');
    if (e && e.code === 'reseau') return tx('reseau');
    if (/confirmer/.test(m)) return tx('confirmer');
    if (/trop/.test(m)) return tx('trop');
    if (e && e.code === 'session') return tx('session');
    if (e && e.code === 'texte') return tx('tropCourt');
    return tx('rate');
  }

  // ---------- Proposer ----------
  function rendreProposer() {
    var actif = !!(N && N.actif()), co = connecte();
    $('id-form').hidden = !co;
    $('id-connexion').hidden = !actif || co;
    $('id-sans-base').hidden = actif;
    $('id-texte').setAttribute('placeholder', tx('placeholder'));
    $('id-compteur').textContent = tx('compteur', $('id-texte').value.length);
    var miennes = etat.mes.idees;
    $('id-miennes').hidden = !co || !miennes.length;
    $('id-miennes-l').replaceChildren.apply($('id-miennes-l'), miennes.map(function (i) {
      return el('li', { 'data-mienne': i.id, class: 'id-mienne id-etat-' + i.etat }, [
        el('span', { class: 'id-mienne-etat', text: tx('etats')[i.etat] || i.etat }),
        el('span', { class: 'id-mienne-texte', lang: i.langue, text: i.texte }),
        i.etat !== 'sortie' ? el('button', { type: 'button', class: 'id-lien', text: tx('retirer'), onclick: function () {
          if (!window.confirm(tx('retirerSur'))) return;
          N.retirerIdee(i.id).then(charger).catch(function (e) { $('id-msg').textContent = messageErreur(e); });
        } }) : null
      ]);
    }));
  }
  function envoyer(ev) {
    ev.preventDefault();
    var msg = $('id-msg'), b = $('id-envoyer');
    var texte = $('id-texte').value.replace(/\s+/g, ' ').trim();
    if (texte.length < 8) { msg.textContent = tx('tropCourt'); $('id-texte').focus(); return; }
    b.disabled = true; msg.textContent = '';
    N.proposerIdee({ texte: texte, age: $('id-enfant').checked ? $('id-age').value : null, langue: LudiSite.langue() }).then(function () {
      $('id-texte').value = ''; $('id-enfant').checked = false; $('id-age-l').hidden = true;
      return charger().then(function () { msg.textContent = tx('merci'); });
    }).catch(function (e) { msg.textContent = messageErreur(e); }).then(function () { b.disabled = false; });
  }

  // ---------- Les sondages ----------
  function choixTexte(c) { var l = LudiSite.langue(); return c[l] || c.fr || c.en || ''; }
  function sondage(s) {
    var mienne = etat.mes.reponses[s.id], co = connecte();
    var peutRepondre = s.ouvert && co && (!mienne || etat.changer[s.id]);
    var total = Number(s.total) || 0, totaux = s.totaux || {};
    var corps;
    if (peutRepondre) {
      corps = el('div', { class: 'id-choix', role: 'group', 'aria-label': choixTexte(s.question) }, s.choix.map(function (c) {
        return el('button', { type: 'button', class: 'id-choix-b', 'data-choix': c.id, 'aria-pressed': String(mienne === c.id), onclick: function () {
          var b = this;
          b.disabled = true;
          N.repondreSondage(s.id, c.id).then(function () {
            etat.changer[s.id] = false;
            return charger();
          }).catch(function (e) { b.disabled = false; b.parentNode.appendChild(el('p', { class: 'id-msg-court', role: 'alert', text: messageErreur(e) })); });
        } }, [choixTexte(c)]);
      }));
    } else {
      corps = el('ul', { class: 'id-resultats' }, s.choix.map(function (c) {
        var n = Number(totaux[c.id]) || 0, pc = total ? Math.round(100 * n / total) : 0, moi = mienne === c.id;
        return el('li', { class: moi ? 'id-moi-choix' : null }, [
          el('span', { class: 'id-r-nom' }, [moi ? svg('coche') : null, choixTexte(c), moi ? el('span', { class: 'id-r-moi', text: ' · ' + tx('votreReponse') }) : null]),
          el('span', { class: 'id-r-piste', 'aria-hidden': 'true' }, [el('i', { style: 'width:' + pc + '%' })]),
          el('b', { class: 'id-r-n', text: pc + ' %' })
        ]);
      }));
    }
    return el('section', { class: 'id-sondage' + (s.ouvert ? '' : ' id-ferme'), 'data-sondage': s.id }, [
      el('p', { class: 'id-sondage-k', text: s.ouvert ? tx('sondage') : tx('sondageFerme') }),
      el('h3', { text: choixTexte(s.question) }),
      corps,
      el('p', { class: 'id-sondage-total', text: tx('reponses', total) }),
      s.ouvert && !co && N && N.actif() ? el('p', null, [el('a', { class: 'id-lien-clair', href: '../compte/#connexion', onclick: retenirRetour, text: tx('sondageConnexion') })]) : null,
      s.ouvert && co && mienne && !etat.changer[s.id] ? el('button', { type: 'button', class: 'id-lien-clair', text: tx('changer'), onclick: function () { etat.changer[s.id] = true; rendreSondages(); } }) : null
    ]);
  }
  function rendreSondages() {
    var hote = $('id-sondages');
    hote.replaceChildren.apply(hote, (etat.sondages || []).filter(function (s) { return Array.isArray(s.choix) && s.question; }).map(sondage));
  }

  // ---------- Le nom des jeux sortis ----------
  function nommerJeux() {
    var ids = (etat.idees || []).filter(function (i) { return i.etat === 'sortie' && i.jeu && !etat.jeux[i.jeu]; }).map(function (i) { return i.jeu; });
    if (!ids.length) return Promise.resolve();
    return Promise.all(ids.map(function (id) {
      if (!/^[a-z0-9-]{1,60}$/.test(id)) return null;
      return fetch('../jeux/' + id + '.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (g) {
        if (g && g.title) etat.jeux[id] = g.title;
      }).catch(function () { /* le nom reste l'identifiant */ });
    })).then(rendreIdees);
  }

  function rendre() { rendreProposer(); rendreSondages(); rendreIdees(); }
  function charger() {
    if (!N || !N.actif()) { rendre(); return Promise.resolve(); }
    return Promise.all([
      N.ideesPubliques(),
      N.sondagesPublics().catch(function () { return []; }),
      N.mesIdees().catch(function () { return { idees: [], voix: [], reponses: {} }; })
    ]).then(function (r) {
      etat.erreur = false;
      etat.idees = r[0].idees;
      etat.profils = {};
      r[0].profils.forEach(function (p) { etat.profils[p.id] = p; });
      etat.sondages = r[1];
      etat.mes = r[2];
      rendre();
      nommerJeux();
      // Les billets se posent une fois, au chargement ; ensuite (un « Moi aussi », une réponse), la page se met à jour sans rejouer.
      setTimeout(function () { document.body.classList.add('id-calme'); }, 1500);
    }).catch(function () { etat.erreur = true; rendre(); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('id-form').addEventListener('submit', envoyer);
    $('id-texte').addEventListener('input', function () { $('id-compteur').textContent = tx('compteur', this.value.length); });
    $('id-enfant').addEventListener('change', function () { $('id-age-l').hidden = !this.checked; });
    document.querySelectorAll('[data-tri]').forEach(function (b) {
      b.addEventListener('click', function () { etat.tri = b.getAttribute('data-tri'); rendreIdees(); });
    });
    document.querySelectorAll('[data-retour]').forEach(function (a) { a.addEventListener('click', retenirRetour); });
    LudiSite.surLangue(rendre);
    rendre();
    charger();
  });
})();
