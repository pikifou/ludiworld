/* Ludiworld : le bureau de Julien. Tout ce qui s'affiche ici vient de fonctions de la base réservées aux adresses du bureau,
   et les réponses libres des visiteurs ne passent jamais par innerHTML. Écran interne : en français seulement. */
(function () {
  'use strict';

  var N = window.LudiNuage;
  var GH_API = 'https://api.github.com/repos/pikifou/ludiworld/issues?state=open&per_page=50';
  var GH = 'https://github.com/pikifou/ludiworld/issues';

  var LIBELLES = {
    envie: { jouer: 'Trouver de bons jeux', aider: 'Aider, tester, donner son avis', creer: 'Faire un jeu', curieux: 'Regarde, par curiosité' },
    profils: { parent: 'Parent', famille: 'Famille', enseignant: 'Enseignant, animateur', createur: 'Créateur de jeux', autre: 'Autre' },
    ages: { moins6: 'Moins de 6 ans', '6-8': '6 à 8 ans', '9-10': '9 à 10 ans', '11plus': '11 ans et plus' },
    priorites: { apprendre: 'Apprendre', temps: 'Temps cadré', sain: 'Sans pub ni pièges', plaisir: 'S\'amuser', ensemble: 'Jouer ensemble' },
    experience: { jamais: 'Jamais', 'un-peu': 'Un peu', souvent: 'Souvent' }
  };
  var TITRES = { envie: 'Ce qui les amène', profils: 'Qui ils sont', ages: 'Âge des enfants', priorites: 'Ce qui compte', experience: 'A déjà fabriqué avec une IA' };

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] === null || attrs[k] === undefined) return;
      if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined) n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); });
    return n;
  }
  function vider(n) { n.textContent = ''; return n; }
  function pct(a, b) { return b ? Math.round(100 * a / b) + ' %' : ''; }
  function date(d) { return d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' }) : ''; }
  function libelle(champ, v) { return (LIBELLES[champ] && LIBELLES[champ][v]) || v; }
  function liste(champ, v) { return (v || []).map(function (x) { return libelle(champ, x); }).join(', '); }
  function erreur(hote, e) {
    vider(hote).appendChild(el('p', { class: 'alerte', role: 'alert', text: e && e.code === 'reseau' ? 'Pas de réseau. Rechargez la page quand la connexion revient.' : 'La base n\'a pas répondu. Rechargez la page.' }));
  }

  // Une barre par valeur, classées : la longueur porte la quantité, le nombre est écrit à côté.
  function barres(hote, lignes, opts) {
    opts = opts || {};
    var max = Math.max.apply(null, lignes.map(function (l) { return l.n; }).concat([1]));
    vider(hote).classList.add('b-barres');
    if (!lignes.length) { hote.appendChild(el('p', { class: 'b-vide', text: opts.vide || 'Personne n\'a encore répondu.' })); return; }
    lignes.forEach(function (l) {
      hote.appendChild(el('div', { class: 'b-barre', title: l.nom + ' : ' + l.n + (l.note ? ' (' + l.note + ')' : '') }, [
        el('span', { class: 'b-nom', text: l.nom }),
        el('span', { class: 'b-piste' }, [el('i', { style: 'width:' + (100 * l.n / max) + '%' })]),
        el('b', { text: l.n }),
        el('span', { class: 'b-pct', text: l.note || '' })
      ]));
    });
  }
  function repartition(ap, champ) {
    var d = (ap.reponses && ap.reponses[champ]) || {};
    var tot = ap.parcours.commences;
    return Object.keys(LIBELLES[champ]).map(function (k) { return { nom: LIBELLES[champ][k], n: d[k] || 0, note: pct(d[k] || 0, tot) }; })
      .sort(function (a, b) { return b.n - a.n; });
  }

  // Petites colonnes : une série par graphique, jamais deux échelles sur le même.
  // sansTotal : pour une série qui ne s'additionne pas d'une semaine à l'autre (les mêmes appareils reviennent)
  // parJour : des jours (champ jour) au lieu de semaines (champ semaine).
  function colonnes(titre, semaines, cle, sansTotal, parJour) {
    var quand = function (s) { return parJour ? s.jour : s.semaine; };
    var max = Math.max.apply(null, semaines.map(function (s) { return s[cle]; }).concat([1]));
    var total = semaines.reduce(function (a, s) { return a + s[cle]; }, 0);
    return el('figure', { class: 'b-colonnes' }, [
      el('figcaption', null, sansTotal ? [titre] : [titre + ' : ', el('b', { text: total })]),
      el('div', { class: 'b-cols', role: 'img', 'aria-label': titre + ', ' + semaines.map(function (s) { return date(quand(s)) + ' ' + s[cle]; }).join(', ') }, semaines.map(function (s) {
        return el('span', { class: 'b-col', title: (parJour ? 'Le ' : 'Semaine du ') + date(quand(s)) + ' : ' + s[cle] }, [el('i', { style: 'height:' + Math.max(s[cle] ? 6 : 1, 100 * s[cle] / max) + '%' })]);
      }))
    ]);
  }

  // ---------- Aperçu ----------
  var apercu = null;
  function chargerApercu() {
    return N.rpc('bureau_apercu').then(function (a) { apercu = a; return a; });
  }
  function rendreApercu() {
    chargerApercu().then(function (a) {
      var p = a.parcours;
      barres($('ap-parcours'), [
        { nom: 'Ont commencé les questions', n: p.commences },
        { nom: 'Sont allés au bout', n: p.termines, note: pct(p.termines, p.commences) },
        { nom: 'Ont créé un compte', n: p.comptes },
        { nom: 'Ont confirmé leur adresse', n: p.confirmes, note: pct(p.confirmes, p.comptes) }
      ]);
      var dl = vider($('ap-chiffres'));
      [['Connectés sur 7 jours', p.actifs_7j], ['Copie en ligne activée', p.synchro], ['Acceptent nos messages', p.nouvelles], ['Réponses rattachées à un compte', p.rattaches]].forEach(function (c) {
        dl.appendChild(el('div', null, [el('dt', { text: c[0] }), el('dd', { text: c[1] })]));
      });
      barres($('ap-envie'), repartition(a, 'envie'));
      var s = vider($('ap-semaines'));
      s.appendChild(colonnes('Réponses aux questions', a.semaines, 'envies'));
      s.appendChild(colonnes('Comptes créés', a.semaines, 'comptes'));
    }).catch(function (e) { erreur($('ap-parcours'), e); });
    rendreAttente();
  }
  // Ce qui attend le jugement de Julien, à un seul endroit.
  function rendreAttente() {
    var hote = vider($('ap-attente'));
    Promise.all([catalogue(), github().catch(function () { return null; }), N.rpc('bureau_envies', { p_limite: 1000 }).catch(function () { return []; }),
      N.rpc('bureau_avis', { p_limite: 1000 }).catch(function () { return null; }),
      N.rpc('bureau_idees', { p_limite: 2000 }).catch(function () { return null; }),
      N.rpc('bureau_messages', { p_limite: 2000 }).catch(function () { return null; })]).then(function (r) {
      var c = r[0], gh = r[1];
      var messages = r[2].filter(function (e) { return e.message; }).length;
      var items = [
        [r[3] === null ? '?' : r[3].filter(function (a) { return a.mot_etat === 'a-relire'; }).length, 'mots de parents à relire', '#avis'],
        [r[4] === null ? '?' : r[4].filter(function (i) { return i.etat === 'a-relire'; }).length, 'idées à relire', '#idees'],
        [r[5] === null ? '?' : r[5].filter(function (m) { return !m.lu_le; }).length, 'messages « Un avis ? » à lire', '#retours'],
        [gh === null ? '?' : gh.length, 'demandes ouvertes sur GitHub', '#catalogue'],
        [c.jeux.filter(function (g) { return g.status !== 'published'; }).length, 'fiches de jeux à relire', '#catalogue'],
        [c.recos.filter(function (x) { return x.status !== 'valide'; }).length, 'recommandations proposées', '#catalogue'],
        [messages, 'messages laissés dans les questions', '#envies']
      ];
      items.forEach(function (it) {
        hote.appendChild(el('a', { href: it[2] }, [el('b', { text: it[0] }), el('span', { text: it[1] })]));
      });
    });
  }

  // ---------- Les envies ----------
  var envies = [];
  function rendreEnvies() {
    chargerApercu().then(function (a) {
      var hote = vider($('en-totaux'));
      Object.keys(TITRES).forEach(function (champ) {
        var b = el('div');
        hote.appendChild(el('div', null, [el('h2', { text: TITRES[champ] }), b]));
        barres(b, repartition(a, champ));
      });
    }).catch(function (e) { erreur($('en-totaux'), e); });
    N.rpc('bureau_envies', { p_limite: 1000 }).then(function (l) { envies = l || []; rendreTableEnvies(); }).catch(function (e) { erreur($('en-table'), e); });
  }
  function enviesVisibles() {
    var f = $('en-filtre').value;
    return envies.filter(function (e) { return !f || (f === 'message' ? !!e.message : (e.envie || []).indexOf(f) !== -1); });
  }
  function rendreTableEnvies() {
    var t = vider($('en-table')), l = enviesVisibles();
    t.appendChild(el('thead', null, [el('tr', null, ['Date', 'Vient pour', 'Qui', 'Âges', 'Ce qui compte', 'IA', 'Message', 'Compte'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
    var b = el('tbody');
    l.forEach(function (e) {
      b.appendChild(el('tr', null, [
        el('td', { class: 'nowrap', text: date(e.cree_le) }), el('td', { text: liste('envie', e.envie) }), el('td', { text: liste('profils', e.profils) }),
        el('td', { text: liste('ages', e.ages) }), el('td', { text: liste('priorites', e.priorites) }), el('td', { text: e.experience ? libelle('experience', e.experience) : '' }),
        el('td', { class: 'b-message', text: e.message || '' }), el('td', { text: e.email || (e.termine ? 'sans compte' : 'pas fini') })
      ]));
    });
    t.appendChild(b);
    if (!l.length) t.appendChild(el('caption', { class: 'b-vide', text: 'Rien à montrer ici pour l\'instant.' }));
  }

  // ---------- Les comptes ----------
  var comptes = [], minuteur = null;
  function rendreComptes() {
    var q = $('co-cherche').value.trim();
    N.rpc('bureau_comptes', { p_recherche: q || null, p_limite: 1000 }).then(function (l) {
      comptes = l || [];
      var t = vider($('co-table'));
      t.appendChild(el('thead', null, [el('tr', null, ['Adresse', 'Créé le', 'Adresse confirmée', 'Dernière connexion', 'Formule', 'Vient pour', 'Copie en ligne', 'Messages'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var b = el('tbody');
      comptes.forEach(function (c) {
        b.appendChild(el('tr', null, [
          el('td', { class: 'b-adresse', text: c.email }), el('td', { class: 'nowrap', text: date(c.cree_le) }),
          el('td', { class: 'nowrap', text: c.confirme_le ? '✓ ' + date(c.confirme_le) : 'en attente' }), el('td', { class: 'nowrap', text: date(c.derniere_connexion) }),
          el('td', { text: c.formule || '' }), el('td', { text: liste('envie', c.envie) }), el('td', { text: c.synchro ? '✓ oui' : 'non' }), el('td', { text: c.nouvelles ? '✓ oui' : 'non' })
        ]));
      });
      t.appendChild(b);
      if (!comptes.length) t.appendChild(el('caption', { class: 'b-vide', text: q ? 'Aucune adresse ne contient ces lettres.' : 'Pas encore de compte.' }));
    }).catch(function (e) { erreur($('co-table'), e); });
  }

  // ---------- Les avis de parents ----------
  // Les mots libres passent ici avant d'être montrés. Tout s'affiche en textContent : ce sont des textes de parents.
  var MARCHE = { oui: 'marche bien', 'pas-toujours': 'marche pas toujours', non: 'ne marche pas' };
  var ETAT_MOT = { 'a-relire': 'à relire', accepte: '✓ montré', refuse: '✗ pas montré' };
  var SEUIL_AVIS = 5;
  function nomJeu(c, id) {
    var g = c.jeux.filter(function (x) { return x.id === id; })[0];
    return g ? fr(g.title) : id;
  }
  // « ★★★☆☆ 3 » : les étoiles pleines et vides, et le chiffre écrit.
  function etoiles(n) {
    n = Math.max(0, Math.min(5, Number(n) || 0));
    return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n) + ' ' + n;
  }
  function virgule(x) { return x.toFixed(1).replace('.', ','); }
  function rendreAvis() {
    Promise.all([N.rpc('bureau_avis', { p_limite: 1000 }), catalogue().catch(function () { return { jeux: [] }; })]).then(function (r) {
      var l = r[0] || [], c = r[1];
      // Les mots à relire, le plus ancien en dernier : accepter ou refuser, un par un.
      var aRelire = l.filter(function (a) { return a.mot_etat === 'a-relire'; });
      $('av-relire-t').textContent = 'Mots à relire (' + aRelire.length + ')';
      var hote = vider($('av-relire'));
      if (!aRelire.length) hote.appendChild(el('p', { class: 'b-vide', text: 'Aucun mot à relire.' }));
      aRelire.forEach(function (a) {
        var msg = el('div', { class: 'b-avis-msg', role: 'status' });
        function relire(oui) {
          return function () {
            N.rpc('bureau_relire_mot', { p_compte: a.compte_id, p_jeu: a.jeu, p_mot: a.mot, p_accepte: oui }).then(function (fait) {
              if (fait === true) return rendreAvis();
              vider(msg).appendChild(el('p', { class: 'alerte', text: 'Le parent a changé son mot entre-temps. Rechargez la page pour lire la nouvelle version.' }));
            }).catch(function (e) { erreur(msg, e); });
          };
        }
        hote.appendChild(el('article', { class: 'b-avis', 'data-avis': a.jeu }, [
          el('p', { class: 'b-avis-tete' }, [el('b', { text: nomJeu(c, a.jeu) }), ' · ' + date(a.maj_le) + ' · ' + (a.langue === 'en' ? 'en anglais' : 'en français')]),
          el('p', { class: 'b-avis-note' }, [el('span', { class: 'b-etoiles', text: etoiles(a.etoiles) }), ' · ' + (MARCHE[a.marche] || a.marche)]),
          el('blockquote', { class: 'b-avis-mot', lang: a.langue, text: a.mot }),
          el('div', { class: 'b-avis-boutons' }, [
            el('button', { type: 'button', class: 'btn-ligne b-accepter', text: 'Accepter : le montrer' }),
            el('button', { type: 'button', class: 'btn-ligne b-refuser', text: 'Refuser : ne pas le montrer' })
          ]),
          msg
        ]));
        var b = hote.lastChild.querySelectorAll('button');
        b[0].addEventListener('click', relire(true));
        b[1].addEventListener('click', relire(false));
      });
      // Par jeu : comme les familles le liront (rien sur la fiche sous 5 avis).
      var parJeu = {};
      l.forEach(function (a) {
        var j = parJeu[a.jeu] || (parJeu[a.jeu] = { n: 0, somme: 0, marche: {}, nBien: 0, sommeBien: 0 });
        j.n++; j.somme += Number(a.etoiles) || 0;
        j.marche[a.marche] = (j.marche[a.marche] || 0) + 1;
        if (a.marche === 'oui') { j.nBien++; j.sommeBien += Number(a.etoiles) || 0; }
      });
      function compte(o) { return Object.keys(MARCHE).filter(function (k) { return o[k]; }).map(function (k) { return o[k] + ' ' + MARCHE[k]; }).join(', '); }
      var tj = vider($('av-jeux'));
      tj.appendChild(el('thead', null, [el('tr', null, ['Jeu', 'Avis', 'Étoiles (moyenne)', 'Le jeu marche chez eux', 'Moyenne là où il marche bien', 'Sur la fiche'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var bj = el('tbody');
      Object.keys(parJeu).sort(function (x, y) { return parJeu[y].n - parJeu[x].n; }).forEach(function (id) {
        var j = parJeu[id];
        bj.appendChild(el('tr', null, [el('td', { text: nomJeu(c, id) }), el('td', { text: j.n }), el('td', { class: 'nowrap', text: virgule(j.somme / j.n) }),
          el('td', { text: compte(j.marche) }), el('td', { text: j.nBien ? virgule(j.sommeBien / j.nBien) : '' }),
          el('td', { text: j.n >= SEUIL_AVIS ? '✓ montré' : 'pas encore (' + j.n + ' sur ' + SEUIL_AVIS + ')' })]));
      });
      tj.appendChild(bj);
      if (!l.length) tj.appendChild(el('caption', { class: 'b-vide', text: 'Pas encore d\'avis.' }));
      var t = vider($('av-table'));
      t.appendChild(el('thead', null, [el('tr', null, ['Date', 'Jeu', 'Étoiles', 'Le jeu chez eux', 'Mot', 'Mot sur la fiche'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var b = el('tbody');
      l.forEach(function (a) {
        b.appendChild(el('tr', null, [el('td', { class: 'nowrap', text: date(a.maj_le) }), el('td', { text: nomJeu(c, a.jeu) }),
          el('td', { class: 'nowrap b-etoiles', text: etoiles(a.etoiles) }), el('td', { text: MARCHE[a.marche] || a.marche }),
          el('td', { class: 'b-message', text: a.mot || '' }), el('td', { class: 'nowrap', text: a.mot ? ETAT_MOT[a.mot_etat] || '' : '' })]));
      });
      t.appendChild(b);
    }).catch(function (e) { erreur($('av-relire'), e); });
  }

  // ---------- Les idées et les sondages (Vos idées, lot 3) ----------
  // Les idées passent ici avant d'être montrées. Parents et profils d'exemple sont comptés à part. Tout en textContent.
  var ETAT_IDEE = { 'a-relire': 'à relire', acceptee: '✓ montrée', refusee: '✗ pas montrée', sortie: '★ sortie' };
  var AGES_IDEE = { '4-5': '4 à 5 ans', '6-7': '6 à 7 ans', '8-10': '8 à 10 ans', '11-12': '11 à 12 ans' };
  function rendreIdeesBureau() {
    Promise.all([
      N.rpc('bureau_idees', { p_limite: 2000 }),
      catalogue().catch(function () { return { jeux: [] }; }),
      N.ideesPubliques().catch(function () { return { profils: [] }; })
    ]).then(function (r) {
      var l = r[0] || [], c = r[1], profils = {};
      (r[2].profils || []).forEach(function (p) { profils[p.id] = p.nom; });
      function auteur(i) { return i.exemple ? (profils[i.exemple] || i.exemple) + ' (profil d\'exemple)' : 'un parent'; }
      function agir(fn, args, msg) {
        return function () {
          var b = this; b.disabled = true;
          N.rpc(fn, args).then(function (ok) {
            if (ok === false) { b.disabled = false; vider(msg).appendChild(el('p', { class: 'alerte', text: 'Rien n\'a changé : rechargez la page.' })); return; }
            rendreIdeesBureau();
          }).catch(function (e) { b.disabled = false; erreur(msg, e); });
        };
      }
      // À relire : le texte en grand, accepter ou refuser, une par une.
      var aRelire = l.filter(function (i) { return i.etat === 'a-relire'; });
      $('id-relire-t').textContent = 'Idées à relire (' + aRelire.length + ')';
      var hote = vider($('id-relire'));
      if (!aRelire.length) hote.appendChild(el('p', { class: 'b-vide', text: 'Aucune idée à relire.' }));
      aRelire.forEach(function (i) {
        var msg = el('div', { class: 'b-avis-msg', role: 'status' });
        hote.appendChild(el('article', { class: 'b-avis', 'data-idee': i.id }, [
          el('p', { class: 'b-avis-tete' }, [el('b', { text: auteur(i) }), ' · ' + date(i.cree_le) + ' · ' + (i.langue === 'en' ? 'en anglais' : 'en français') + (i.age ? ' · l\'idée de son enfant, ' + AGES_IDEE[i.age] : '')]),
          el('blockquote', { class: 'b-avis-mot', lang: i.langue, text: i.texte }),
          el('div', { class: 'b-avis-boutons' }, [
            el('button', { type: 'button', class: 'btn-ligne b-accepter', text: 'Accepter : la montrer' }),
            el('button', { type: 'button', class: 'btn-ligne b-refuser', text: 'Refuser : ne pas la montrer' })
          ]),
          msg
        ]));
        var b = hote.lastChild.querySelectorAll('button');
        b[0].addEventListener('click', agir('bureau_relire_idee', { p_idee: i.id, p_accepte: true }, msg));
        b[1].addEventListener('click', agir('bureau_relire_idee', { p_idee: i.id, p_accepte: false }, msg));
      });
      // Toutes les idées : les totaux, et ce qu'on peut en faire.
      var t = vider($('id-table'));
      t.appendChild(el('thead', null, [el('tr', null, ['Date', 'Idée', 'De', 'Âge', 'État', 'Parents', 'Profils d\'exemple', ''].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var tb = el('tbody');
      l.forEach(function (i) {
        var msg = el('div', { class: 'b-avis-msg', role: 'status' }), actions = [];
        if (i.etat === 'acceptee') {
          var choix = el('select', { 'aria-label': 'Le jeu qu\'elle est devenue' }, [el('option', { value: '', text: 'Devenue le jeu…' })].concat(c.jeux.map(function (g) {
            return el('option', { value: g.id, text: fr(g.title) });
          })));
          var sortie = el('button', { type: 'button', class: 'btn-ligne', text: 'Sorti', 'data-sortie': i.id });
          sortie.addEventListener('click', function () {
            if (!choix.value) { choix.focus(); return; }
            agir('bureau_sortie_idee', { p_idee: i.id, p_jeu: choix.value }, msg).call(this);
          });
          var cacher = el('button', { type: 'button', class: 'btn-ligne', text: 'Ne plus la montrer' });
          cacher.addEventListener('click', agir('bureau_relire_idee', { p_idee: i.id, p_accepte: false }, msg));
          actions = [choix, sortie, cacher];
        } else if (i.etat === 'sortie') {
          var defaire = el('button', { type: 'button', class: 'btn-ligne', text: 'Défaire « Sorti »' });
          defaire.addEventListener('click', agir('bureau_sortie_idee', { p_idee: i.id, p_jeu: null }, msg));
          actions = [el('span', { text: nomJeu(c, i.jeu) + ' ' }), defaire];
        } else if (i.etat === 'refusee') {
          var montrer = el('button', { type: 'button', class: 'btn-ligne', text: 'La montrer' });
          montrer.addEventListener('click', agir('bureau_relire_idee', { p_idee: i.id, p_accepte: true }, msg));
          actions = [montrer];
        }
        tb.appendChild(el('tr', { 'data-idee': i.id }, [
          el('td', { class: 'nowrap', text: date(i.cree_le) }), el('td', { class: 'b-message', lang: i.langue, text: i.texte }),
          el('td', { text: auteur(i) }), el('td', { class: 'nowrap', text: i.age ? AGES_IDEE[i.age] || i.age : '' }),
          el('td', { class: 'nowrap', text: ETAT_IDEE[i.etat] || i.etat }),
          el('td', { class: 'nowrap', 'data-parents': '', text: i.parents }), el('td', { class: 'nowrap', 'data-exemples': '', text: i.exemples }),
          el('td', null, [el('div', { class: 'b-idee-actions' }, actions), msg])
        ]));
      });
      t.appendChild(tb);
      if (!l.length) t.appendChild(el('caption', { class: 'b-vide', text: 'Pas encore d\'idée.' }));
    }).catch(function (e) { erreur($('id-relire'), e); });
    rendreSondagesBureau();
  }
  function rendreSondagesBureau() {
    N.rpc('bureau_sondages').then(function (l) {
      var hote = vider($('sd-liste'));
      if (!(l || []).length) { hote.appendChild(el('p', { class: 'b-vide', text: 'Pas encore de sondage.' })); return; }
      l.forEach(function (s) {
        var msg = el('div', { class: 'b-avis-msg', role: 'status' });
        var tot = Number(s.total) || 0, b = el('div');
        var art = el('article', { class: 'b-sondage', 'data-sondage': s.id }, [
          el('p', { class: 'b-avis-tete' }, [el('b', { text: s.ouvert ? 'Ouvert' : 'Fermé' }), ' · depuis le ' + date(s.cree_le) + (s.ferme_le ? ', fermé le ' + date(s.ferme_le) : '') + ' · ' + tot + ' réponse' + (tot > 1 ? 's' : '') + ' de parents']),
          el('h3', { text: fr(s.question) + (s.question.en ? ' / ' + s.question.en : '') }),
          b,
          s.ouvert ? el('button', { type: 'button', class: 'btn-ligne', text: 'Fermer ce sondage' }) : null,
          msg
        ]);
        barres(b, s.choix.map(function (ch) { var n = (s.totaux || {})[ch.id] || 0; return { nom: ch.fr + (ch.en ? ' / ' + ch.en : ''), n: n, note: pct(n, tot) }; }), { vide: 'Pas de choix.' });
        if (s.ouvert) art.querySelector('button').addEventListener('click', function () {
          var bt = this; bt.disabled = true;
          N.rpc('bureau_fermer_sondage', { p_sondage: s.id }).then(rendreSondagesBureau).catch(function (e) { bt.disabled = false; erreur(msg, e); });
        });
        hote.appendChild(art);
      });
    }).catch(function (e) { erreur($('sd-liste'), e); });
  }
  function creerSondage(ev) {
    ev.preventDefault();
    var msg = $('sd-msg');
    var q = $('sd-q').value.trim(), qen = $('sd-q-en').value.trim();
    var choix = $('sd-choix').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) {
      var p = x.split('|'); return { fr: p[0].trim(), en: (p[1] || '').trim() || null };
    });
    if (q.length < 3) { msg.textContent = 'Écrivez la question.'; return; }
    if (choix.length < 2 || choix.length > 6) { msg.textContent = 'Il faut de 2 à 6 choix, un par ligne.'; return; }
    N.rpc('bureau_creer_sondage', { p_question: { fr: q, en: qen || null }, p_choix: choix }).then(function () {
      $('sd-form').reset();
      msg.textContent = 'Sondage ouvert : il est sur la page Vos idées.';
      rendreSondagesBureau();
    }).catch(function (e) { msg.textContent = e && e.code === 'reseau' ? 'Pas de réseau.' : 'La base a refusé ce sondage.'; });
  }

  // ---------- Les retours des parents (décision 23, 3 décembre 2026) ----------
  // Les messages « Un avis ? » (à lire, puis lus), la question à 7 jours et les pouces par jeu.
  var FORMATS_M = { telephone: 'téléphone', tablette: 'tablette', ordi: 'ordinateur' };
  function rendreRetours() {
    N.rpc('bureau_messages', { p_limite: 1000 }).then(function (l) {
      l = l || [];
      var aLire = l.filter(function (m) { return !m.lu_le; }), lus = l.filter(function (m) { return m.lu_le; });
      $('re-messages-t').textContent = 'Messages à lire (' + aLire.length + ')';
      $('re-lus-t').textContent = 'Messages déjà lus (' + lus.length + ')';
      [[$('re-messages'), aLire, 'Aucun message à lire.'], [$('re-lus'), lus, 'Aucun.']].forEach(function (x) {
        var hote = vider(x[0]);
        if (!x[1].length) hote.appendChild(el('p', { class: 'b-vide', text: x[2] }));
        x[1].forEach(function (m) {
          var msg = el('div', { class: 'b-avis-msg', role: 'status' });
          var b = el('button', { type: 'button', class: 'btn-ligne', text: m.lu_le ? 'Remettre à lire' : 'Lu' });
          b.addEventListener('click', function () {
            b.disabled = true;
            N.rpc('bureau_message_lu', { p_message: m.id, p_lu: !m.lu_le }).then(rendreRetours).catch(function (e) { b.disabled = false; erreur(msg, e); });
          });
          var tete = [date(m.cree_le), m.langue === 'en' ? 'en anglais' : 'en français', FORMATS_M[m.format] || null, m.version ? 'version ' + m.version : null].filter(Boolean).join(' · ');
          hote.appendChild(el('article', { class: 'b-avis b-message', 'data-message': m.id }, [
            el('p', { class: 'b-avis-tete' }, [m.email ? el('a', { href: 'mailto:' + m.email, text: 'Répondre à ' + m.email }) : el('b', { text: 'Sans réponse demandée' }), ' · ' + tete]),
            el('blockquote', { class: 'b-avis-mot', lang: m.langue, text: m.texte }),
            el('div', { class: 'b-avis-boutons' }, [b]),
            msg
          ]));
        });
      });
    }).catch(function (e) { erreur($('re-messages'), e); });
    var jours = Number($('re-periode').value) || 90;
    Promise.all([N.rpc('bureau_retours', { p_jours: jours }), catalogue().catch(function () { return { jeux: [] }; })]).then(function (r) {
      var u = r[0] || {}, c = r[1], j = u.j7 || {};
      var tot = (j.oui || 0) + (j.non || 0) + (j.nsp || 0);
      var dl = vider($('re-j7'));
      [['Oui, a demandé à rejouer', (j.oui || 0) + (tot ? ' (' + pct(j.oui || 0, tot) + ')' : '')],
        ['Non', (j.non || 0) + (tot ? ' (' + pct(j.non || 0, tot) + ')' : '')],
        ['Je ne sais pas', (j.nsp || 0) + (tot ? ' (' + pct(j.nsp || 0, tot) + ')' : '')],
        ['Enfants qui ont une réponse', tot]].forEach(function (x) {
        dl.appendChild(el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]));
      });
      tableau($('re-pouces'), ['Jeu', 'Oui', 'Pas trop', 'Part de oui', 'Enfants', 'Côté parent', 'Écran du soir'],
        (u.pouces || []).map(function (p) {
          return [nomJeu(c, p.jeu), p.oui, p.non, pct(p.oui, p.total), p.enfants, p.parent, p.soir];
        }), 'Pas encore de pouce.');
    }).catch(function (e) { erreur($('re-j7'), e); });
  }

  // ---------- L'usage de l'appli (statistiques sans nom, décision de Julien du 2026-11-23) ----------
  var RAISONS = { sortie: 'L\'enfant est sorti du jeu', total: 'Le temps du jour était fini', heure: 'L\'heure de fin', jeu: 'La limite de ce jeu' };
  var COTES = { enfant: 'Côté enfant', parent: 'Côté parent', accueil: 'La préparation' };
  var FORMATS = { telephone: 'Téléphone', tablette: 'Tablette', ordi: 'Ordinateur' };
  function entier(x) { return Math.round(Number(x) || 0); }
  function enBarres(hote, objet, libelles) {
    var o = objet || {}, tot = Object.keys(o).reduce(function (a, k) { return a + o[k]; }, 0);
    barres(hote, Object.keys(o).map(function (k) { return { nom: (libelles && libelles[k]) || (k === '?' ? 'Pas dit' : k), n: o[k], note: pct(o[k], tot) }; })
      .sort(function (a, b) { return b.n - a.n; }), { vide: 'Rien encore.' });
  }
  function tableau(hote, entetes, lignes, vide) {
    var t = vider(hote);
    t.appendChild(el('thead', null, [el('tr', null, entetes.map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
    var b = el('tbody');
    lignes.forEach(function (l) { b.appendChild(el('tr', null, l.map(function (c, i) { return el('td', { class: i ? 'nowrap' : null, text: c }); }))); });
    t.appendChild(b);
    if (!lignes.length) t.appendChild(el('caption', { class: 'b-vide', text: vide }));
  }
  function rendreUsage() {
    var jours = Number($('us-periode').value) || 90;
    Promise.all([N.rpc('bureau_usage', { p_jours: jours }), catalogue().catch(function () { return { jeux: [] }; })]).then(function (r) {
      var u = r[0] || {}, c = r[1];
      var dl = vider($('us-chiffres'));
      var ins = u.inscriptions || {}, act = u.activation || {}, s2 = u.semaine2 || {};
      [['Appareils', u.appareils], ['Revenus au moins un autre jour', (u.revenus || 0) + (u.appareils ? ' (' + pct(u.revenus, u.appareils) + ')' : '')],
        ['Enfants vus (un numéro par enfant et par appareil)', u.profils || 0],
        ['Comptes créés', (ins.comptes || 0) + (ins.comptes ? ', dont ' + (ins.confirmes || 0) + ' confirmés' : '')],
        ['Profils d\'enfant créés', act.profils || 0],
        ['Qui ont lancé un jeu ensuite (activation)', (act.actives || 0) + (act.profils ? ' (' + pct(act.actives, act.profils) + ')' : '')],
        ['Dont dans les 7 premiers jours', (act.actives_7j || 0) + (act.profils ? ' (' + pct(act.actives_7j, act.profils) + ')' : '')],
        ['Revenus en semaine 2 (du 8e au 14e jour)', s2.appareils ? (s2.revenus || 0) + ' sur ' + s2.appareils + ' (' + pct(s2.revenus, s2.appareils) + ')' : 'pas encore de recul'],
        ['Événements notés', u.evenements], ['Depuis le', date(u.depuis)]].forEach(function (x) {
        dl.appendChild(el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] === undefined || x[1] === null ? 0 : x[1] })]));
      });
      var sem = (u.semaines || []).map(function (s) { return { semaine: s.semaine, appareils: s.appareils, lancements: s.lancements, minutes: entier(s.minutes) }; });
      var s = vider($('us-semaines'));
      s.appendChild(colonnes('Appareils actifs chaque semaine', sem, 'appareils', true));
      s.appendChild(colonnes('Jeux lancés', sem, 'lancements'));
      s.appendChild(colonnes('Minutes jouées', sem, 'minutes'));
      // Parties par enfant : seulement les enfants qui ont un numéro (les appareils d'avant n'en envoyaient pas)
      s.appendChild(colonnes('Parties par enfant (moyenne)', (u.semaines || []).map(function (x) {
        return { semaine: x.semaine, n: x.profils ? Math.round(10 * x.parties_profils / x.profils) / 10 : 0 };
      }), 'n', true));
      var jrs = u.jours || [], dj = vider($('us-jours'));
      dj.appendChild(colonnes('Appareils actifs', jrs, 'appareils', true, true));
      dj.appendChild(colonnes('Nouveaux appareils', jrs, 'nouveaux', false, true));
      dj.appendChild(colonnes('Revenus (déjà vus un autre jour)', jrs, 'revenus', true, true));
      dj.appendChild(colonnes('Profils d\'enfant créés', jrs, 'profils_crees', false, true));
      dj.appendChild(colonnes('Comptes créés', jrs, 'inscriptions', false, true));
      var jeux = u.jeux || [];
      // Fin ou abandon : seulement pour un jeu qui a le kit et dit ses fins de manche.
      function finOuAbandon(j, n) {
        if (!j.parties_kit) return 'sans kit';
        if (!j.manches) return 'ne dit pas ses manches';
        return n + ' (' + pct(n, j.parties_kit) + ')';
      }
      tableau($('us-jeux'), ['Jeu', 'Lancés', 'Appareils', 'Minutes', 'Min. par partie', 'Au moins une manche finie', 'Abandons', 'Fiches ouvertes', 'Demandés par l\'enfant', 'Installés', 'Rangés', 'Retirés'],
        jeux.map(function (j) {
          return [nomJeu(c, j.jeu), j.lancements, j.appareils, entier(j.minutes), j.parties ? virgule(j.minutes / j.parties) : '',
            finOuAbandon(j, j.avec_manche || 0), finOuAbandon(j, j.abandons || 0), j.fiches, j.demandes, j.installes, j.ranges || 0, j.retires];
        }), 'Rien encore : aucun appareil n\'a envoyé de statistiques.');
      var avecActivite = jeux.filter(function (j) { return j.idees || j.activites; });
      tableau($('us-activites'), ['Jeu', 'Idée montrée', 'Activité ouverte', 'Ouverte / montrée', 'Appareils', 'Allés au bout', '« J\'ai fini »', 'Étape la plus loin'],
        avecActivite.map(function (j) {
          var et = j.etapes || {}, plusLoin = Object.keys(et).sort(function (a, b) { return a - b; }).map(function (k) { return (k === '0' ? 'ce qu\'il faut' : 'étape ' + k) + ' : ' + et[k]; }).join(', ');
          return [nomJeu(c, j.jeu), j.idees, j.activites, pct(j.activites, j.idees), j.activites_appareils, j.activites_finies, pct(j.activites_finies, j.activites), plusLoin];
        }), 'Rien encore.');
      var ch = u.choix || {}, net = Math.max(0, (ch.refus || 0) - (ch.reprises || 0));
      var dr = vider($('us-refus'));
      [['Ont refusé', ch.refus || 0], ['Ont recoché ensuite', ch.reprises || 0],
        ['Part des appareils qui refusent (approchée)', (u.appareils || net) ? pct(net, (u.appareils || 0) + net) : '0 %']].forEach(function (x) {
        dr.appendChild(el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]));
      });
      var AGES_U = { '4-5': '4 à 5 ans', '6-7': '6 à 7 ans', '8-10': '8 à 10 ans', '11-12': '11 à 12 ans' };
      enBarres($('us-refus-age'), ch.age, AGES_U);
      enBarres($('us-refus-format'), ch.format, FORMATS);
      enBarres($('us-fins'), u.fins, RAISONS);
      enBarres($('us-vues'), u.vues, COTES);
      var rep = u.repartition || {};
      enBarres($('us-age'), rep.age, AGES_U);
      enBarres($('us-format'), rep.format, FORMATS);
      enBarres($('us-langue'), rep.langue, { fr: 'Français', en: 'Anglais' });
    }).catch(function (e) { erreur($('us-chiffres'), e); });
    // Les premiers pas : une fonction à part (migration 20261214120000_usage_premiers_pas.sql)
    N.rpc('bureau_premiers_pas', { p_jours: jours }).then(function (p) {
      p = p || {};
      var dp = vider($('us-pas-chiffres'));
      [["Ont vu les cartes sur « C'est prêt »", p.vu_pret || 0], ['Ont vu « Pour bien commencer »', p.vu_carnet || 0], ["L'ont masqué", p.masque || 0]].forEach(function (x) {
        dp.appendChild(el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]));
      });
      var NOMS = { enfant: 'Ajouter un enfant', appareil: 'Jouer sur un autre appareil', parent: 'Inviter un autre parent' };
      tableau($('us-pas'), ['Premier pas', "Touché sur « C'est prêt »", 'Touché dans le bloc', 'Repris après le compte', 'Fait', '« Pas pour moi »'],
        (p.pas || []).map(function (x) { return [NOMS[x.pas] || x.pas, x.action_pret, x.action_carnet, x.action_compte, x.faits, x.pas_pour_moi]; }), 'Rien encore.');
    }).catch(function (e) { erreur($('us-pas-chiffres'), e); });
  }

  // ---------- Le catalogue : les fichiers du site et les demandes GitHub ----------
  var cat = null, gh = null;
  function catalogue() {
    if (cat) return cat;
    cat = Promise.all([
      fetch('../jeux/index.json').then(function (r) { return r.json(); }).then(function (i) {
        return Promise.all(i.games.map(function (f) { return fetch('../jeux/' + f).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }));
      }),
      fetch('../aime-bien/fiches.json').then(function (r) { return r.json(); })
    ]).then(function (r) { return { jeux: r[0].filter(Boolean), recos: r[1].items || [] }; });
    return cat;
  }
  function github() {
    if (gh) return gh;
    gh = fetch(GH_API, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
    return gh;
  }
  function fr(bi) { return bi && (bi.fr || bi.en) || ''; }
  function rendreCatalogue() {
    catalogue().then(function (c) {
      var t = vider($('ca-jeux'));
      t.appendChild(el('thead', null, [el('tr', null, ['Jeu', 'État', 'Âge', 'But', 'Kit', 'Autres sites contactés'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var b = el('tbody');
      c.jeux.forEach(function (g) {
        b.appendChild(el('tr', null, [
          el('td', null, [el('a', { href: '../les-jeux/#' + g.id, text: fr(g.title) })]),
          el('td', { text: g.status === 'published' ? '✓ publiée' : 'à relire' }),
          el('td', { class: 'nowrap', text: g.age ? g.age.min + ' à ' + g.age.max + ' ans' : '' }),
          el('td', { text: g.learning ? ({ core: 'Apprendre', side: 'En passant', none: 'Plaisir' })[g.learning.level] || '' : '' }),
          el('td', { text: g.kit ? '✓ oui' : 'non' }),
          el('td', { text: (g.third_parties || []).map(function (x) { return typeof x === 'string' ? x : x.name || x.domain || ''; }).join(', ') || 'aucun' })
        ]));
      });
      t.appendChild(b);
      var r = vider($('ca-recos'));
      r.appendChild(el('thead', null, [el('tr', null, ['Titre', 'Type', 'État', 'Fiche'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var rb = el('tbody');
      c.recos.forEach(function (x) {
        rb.appendChild(el('tr', null, [
          el('td', null, [el('a', { href: '../aime-bien/#' + x.id, text: fr(x.title) })]),
          el('td', { text: x.type || '' }), el('td', { text: x.status === 'valide' ? '✓ recommandée' : 'proposée' }), el('td', { text: x.incomplete ? 'à compléter' : 'complète' })
        ]));
      });
      r.appendChild(rb);
    }).catch(function (e) { erreur($('ca-jeux'), e); });
    var hote = vider($('ca-github'));
    github().then(function (l) {
      if (!l.length) { hote.appendChild(el('p', { class: 'b-vide', text: 'Rien d\'ouvert. Les jeux proposés et les recommandations arriveront ici.' })); return; }
      hote.appendChild(el('ul', { class: 'b-liste' }, l.map(function (i) {
        return el('li', null, [el('a', { href: i.html_url, text: i.title }), el('span', { text: ' ' + date(i.created_at) + ((i.labels || []).length ? ', ' + i.labels.map(function (x) { return x.name; }).join(', ') : '') })]);
      })));
    }).catch(function () {
      hote.appendChild(el('p', null, ['GitHub ne répond pas pour l\'instant. ', el('a', { href: GH, text: 'Voir les demandes sur GitHub' })]));
    });
  }

  // ---------- Les formules ----------
  function rendreFormules() {
    chargerApercu().then(function (a) {
      var t = vider($('fo-table'));
      t.appendChild(el('thead', null, [el('tr', null, ['Formule', 'Nom affiché', 'Droits', 'Ouverte', 'Comptes'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
      var b = el('tbody');
      a.formules.forEach(function (f) {
        var droits = Object.keys(f.droits || {}).filter(function (k) { return f.droits[k]; }).join(', ') || 'aucun';
        b.appendChild(el('tr', null, [el('td', { text: f.id }), el('td', { text: fr(f.nom) }), el('td', { text: droits }), el('td', { text: f.ouverte ? '✓ oui' : 'non' }), el('td', { text: f.comptes })]));
      });
      t.appendChild(b);
    }).catch(function (e) { erreur($('fo-table'), e); });
  }

  // ---------- Exports ----------
  // Une cellule qui commence par = + - @ serait une formule dans un tableur : c'est du texte venu de visiteurs.
  function cellule(v) {
    var s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(' + ') : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function csv(nom, entetes, lignes) {
    var txt = [entetes.map(cellule).join(';')].concat(lignes.map(function (l) { return l.map(cellule).join(';'); })).join('\r\n');
    var a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' })), download: nom });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  // ---------- Navigation ----------
  var RUBRIQUES = { apercu: rendreApercu, usage: rendreUsage, envies: rendreEnvies, comptes: rendreComptes, avis: rendreAvis, retours: rendreRetours, idees: rendreIdeesBureau, catalogue: rendreCatalogue, formules: rendreFormules };
  function route() {
    var r = location.hash.replace('#', '');
    if (!RUBRIQUES[r]) r = 'apercu';
    document.querySelectorAll('[data-rub]').forEach(function (s) { s.hidden = s.getAttribute('data-rub') !== r; });
    document.querySelectorAll('#b-nav a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    RUBRIQUES[r]();
  }

  function refuser(texte, connexion) {
    $('b-garde-p').textContent = texte;
    $('b-garde-a').hidden = !connexion;
  }
  function demarrer() {
    if (!N.actif()) return refuser('Le bureau attend que les comptes soient ouverts.');
    if (!N.connecte()) return refuser('Connectez-vous pour entrer.', true);
    N.rpc('est_admin').then(function (oui) {
      if (oui !== true) return refuser('Cette page est réservée à l\'équipe de Ludiworld.');
      $('b-garde').hidden = true;
      $('bureau').hidden = false;
      $('b-qui').textContent = N.email() || '';
      $('en-filtre').addEventListener('change', rendreTableEnvies);
      $('us-periode').addEventListener('change', rendreUsage);
      $('re-periode').addEventListener('change', rendreRetours);
      $('sd-form').addEventListener('submit', creerSondage);
      $('co-cherche').addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(rendreComptes, 250); });
      $('en-csv').addEventListener('click', function () {
        csv('ludiworld-envies.csv', ['date', 'langue', 'vient pour', 'qui', 'ages', 'ce qui compte', 'ia', 'message', 'fini', 'adresse'],
          enviesVisibles().map(function (e) { return [e.cree_le, e.langue, e.envie, e.profils, e.ages, e.priorites, e.experience, e.message, e.termine ? 'oui' : 'non', e.email]; }));
      });
      $('co-csv').addEventListener('click', function () {
        csv('ludiworld-contacts.csv', ['adresse', 'vient pour'],
          comptes.filter(function (c) { return c.nouvelles && c.confirme_le; }).map(function (c) { return [c.email, c.envie]; }));
      });
      window.addEventListener('hashchange', route);
      route();
    }).catch(function (e) {
      if (e.code === 'session') return refuser('Votre session a expiré.', true);
      refuser(e.code === 'reseau' ? 'Pas de réseau pour l\'instant.' : 'La base n\'a pas répondu.');
    });
  }
  demarrer();
})();
