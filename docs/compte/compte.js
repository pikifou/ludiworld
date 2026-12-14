/* Ludiworld : essayer (quelques questions), créer son compte, se connecter, son espace.
   Les textes sont dans index.html (français) et en.js (anglais). */
(function () {
  'use strict';

  var STORE = 'ludiworld.v1';
  var CLE_ENVIE = 'ludiworld.envie';
  var N = window.LudiNuage;
  var scene = document.getElementById('scene');
  var espace = document.getElementById('espace');
  var VUES = ['ferme', 'essayer', 'creer', 'verifier', 'connexion', 'oublie', 'nouveau', 'rejoindre', 'autre-parent'];
  var CIEL = { essayer: 'aube', ferme: 'jour', creer: 'jour', verifier: 'jour', connexion: 'nuit', oublie: 'nuit', nouveau: 'nuit', rejoindre: 'aube', 'autre-parent': 'aube' };
  // Un lien pour rejoindre la maison d'un autre adulte, gardé le temps de créer son compte ou de se connecter (7 jours).
  var CLE_REJOINDRE = 'ludiworld.rejoindre';
  // Où revient un lien des e-mails du compte (confirmation, mot de passe oublié) : cette page. Dans l'appli iPhone, rangée
  // dans l'iPhone (capacitor://localhost), la même page du site : un lien d'e-mail s'ouvre dans le navigateur.
  var retourUrl = /^https?:$/.test(location.protocol) ? location.href.split('#')[0] : 'https://ludiworld.app' + location.pathname;

  function $(id) { return document.getElementById(id); }
  function tx(k, vars) {
    var s = LudiSite.texte(k) || k;
    Object.keys(vars || {}).forEach(function (c) { s = s.split('{' + c + '}').join(vars[c]); });
    return s;
  }
  // Le même texte, pour textContent : les espaces insécables de la page, sans « &nbsp; » écrit en toutes lettres.
  function txt(k, vars) { return tx(k, vars).replace(/&nbsp;/g, ' '); }
  // Les textes viennent de cette page (jamais du réseau) : ils peuvent contenir &nbsp; et des liens.
  function dire(n, k, vars) { n.innerHTML = tx(k, vars); n.hidden = false; }
  function alerte(form, k) { var a = form.querySelector('.alerte'); if (a) dire(a, k); }
  function sansAlerte(form) { form.querySelectorAll('.alerte').forEach(function (a) { a.hidden = true; }); }
  var ERREURS = {
    identifiants: 'erreurIdentifiants', non_confirme: 'erreurNonConfirme', mot_de_passe_faible: 'erreurFaible',
    meme_mot_de_passe: 'erreurMeme', adresse: 'erreurAdresse', trop_de_demandes: 'erreurTrop', reseau: 'erreurReseau',
    ferme: 'erreurFerme', session: 'erreurSession', adultes: 'erreurAdultes', trop: 'erreurTropLiens', sans_maison: 'eAdSans',
    perime: 'rPerime', essais: 'rEssais'
  };
  function cleErreur(e) { return ERREURS[e && e.code] || 'erreurAutre'; }
  function adresseValide(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
  function occupe(form, oui) { form.querySelectorAll('button[type=submit]').forEach(function (b) { b.disabled = oui; }); }

  // ---------- Ce qui est sur l'appareil ----------
  function lireStore() { try { return JSON.parse(localStorage.getItem(STORE)) || { games: {} }; } catch (e) { return { games: {} }; } }
  function foyerLocal() { var s = lireStore(); return s.famille && s.famille.enfants ? s.famille : null; }
  // Un appareil pas rouvert depuis l'ancien format attend que l'appli le range : on n'y touche pas d'ici.
  function ancienFormat() { var s = lireStore(); return !!(s.famille && !s.famille.enfants); }
  function ecrireFoyer(f) {
    if (!f) return;
    var s = lireStore();
    s.famille = f;
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* rien */ }
  }

  // Une tablette préparée reste du côté de l'enfant : le compte du parent y demande le code.
  function verrouille() { return LudiBarre.configure() && !LudiBarre.parentOuvert(); }
  var enRecuperation = false;

  // ---------- Vues ----------
  function voir(v) {
    var estEspace = v === 'espace';
    scene.hidden = estEspace;
    espace.hidden = !estEspace;
    document.querySelectorAll('[data-vue]').forEach(function (s) { s.hidden = s.getAttribute('data-vue') !== v; });
    if (!estEspace) scene.setAttribute('data-ciel', CIEL[v] || 'jour');
    if (v !== 'essayer') scene.style.setProperty('--avance', CIEL[v] === 'nuit' ? '0' : '1');
    window.scrollTo(0, 0);
    if (v === 'essayer') ouvrirQuestions();
    if (estEspace) chargerEspace();
    if (v === 'autre-parent') LudiSite.rafraichir(); // la barre dit « Connecté »
    if (v === 'rejoindre') afficherRejoindre();
    else focaliser(document.querySelector('[data-vue="' + v + '"] h1'));
  }
  function focaliser(n) { if (n) { try { n.focus({ preventScroll: true }); } catch (e) { /* rien */ } } }
  function route() {
    if (!N.actif()) return voir('ferme');
    var v = location.hash.replace('#', '');
    var lien = /^rejoindre=(.+)$/.exec(v);
    if (lien) {
      // Le code ne reste pas dans l'adresse (historique, capture d'écran) : il attend ici.
      var c = N.codeInvitation(decodeURIComponent(lien[1]));
      if (c) garderRejoindre(c);
      history.replaceState(null, '', '#rejoindre');
      v = 'rejoindre';
    }
    if (v === 'adultes') v = 'espace'; // depuis les Réglages de l'appli : « Ajouter un adulte »
    if (v === 'espace' || v === '') return voir(N.connecte() ? 'espace' : (v ? 'connexion' : 'essayer'));
    if (v === 'nouveau' && !N.connecte()) return voir('oublie');
    // Sur une tablette préparée, changer le mot de passe demande le code parent, sauf en arrivant du lien reçu par e-mail.
    if (v === 'nouveau' && !enRecuperation && verrouille()) return voir('espace');
    voir(VUES.indexOf(v) !== -1 ? v : 'essayer');
  }
  function aller(v) { if (location.hash === '#' + v) route(); else location.hash = v; }

  // ---------- Le questionnaire ----------
  function nouvelId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  var rep = (function () {
    var vide = { envie: [], profils: [], ages: [], priorites: [], experience: null, message: '' };
    try { Object.assign(vide, JSON.parse(localStorage.getItem(CLE_ENVIE))); } catch (e) { /* rien */ }
    // Des réponses gardées d'avant le 2 décembre 2026 : les choix retirés ne partent plus.
    vide.envie = (vide.envie || []).filter(function (v) { return v !== 'creer'; });
    vide.profils = (vide.profils || []).filter(function (v) { return v !== 'createur'; });
    vide.experience = null;
    return vide;
  })();
  function garderRep() { try { localStorage.setItem(CLE_ENVIE, JSON.stringify(rep)); } catch (e) { /* rien */ } }
  var rangQ = 0;

  // Plus de question sur l'IA ni sur faire un jeu (Julien, 2026-11-24 : Ludiworld est un catalogue de ses jeux).
  function etapes() { return ['envie', 'profils', 'ages', 'priorites', 'message']; }
  function repondu(q) { var v = rep[q]; return Array.isArray(v) ? v.length > 0 : !!v; }

  function ouvrirQuestions() {
    $('q-intro').hidden = false;
    $('q-corps').hidden = true;
    scene.style.setProperty('--avance', '0');
    focaliser(document.querySelector('[data-vue="essayer"] h1'));
  }
  function montrerQuestion() {
    var e = etapes();
    if (rangQ >= e.length) rangQ = e.length - 1;
    var q = e[rangQ];
    document.querySelectorAll('.q').forEach(function (f) { f.hidden = f.getAttribute('data-q') !== q; });
    $('q-rang').textContent = tx('rang', { i: rangQ + 1, n: e.length });
    $('q-avant').hidden = rangQ === 0;
    majBouton();
    document.querySelectorAll('.q[data-q="' + q + '"] .opt').forEach(function (b) {
      var v = b.getAttribute('data-val'), r = rep[q];
      b.setAttribute('aria-pressed', String(Array.isArray(r) ? r.indexOf(v) !== -1 : r === v));
    });
    $('q-message').value = rep.message || '';
    // Le soleil monte à chaque question : 1 quand le dernier écran est passé.
    scene.style.setProperty('--avance', String(rangQ / e.length));
    focaliser(document.querySelector('.q[data-q="' + q + '"] legend'));
  }
  function majBouton() {
    var e = etapes();
    var dernier = rangQ === e.length - 1;
    $('q-suite').textContent = dernier ? tx('finir') : (repondu(e[rangQ]) ? tx('suivant') : tx('passer'));
  }
  // Un seul envoi à la fois, et toujours les réponses les plus récentes : sur un réseau lent, un envoi en retard écraserait les suivants.
  var envoiEnCours = false, envoiTermine = null;
  function envoyerRep(termine) {
    if (!rep.id) rep.id = nouvelId();
    garderRep();
    envoiTermine = !!termine;
    if (!envoiEnCours) partirRep();
  }
  function partirRep() {
    var termine = envoiTermine;
    envoiTermine = null;
    envoiEnCours = true;
    // Pas de nouvelle question à poser si ça ne part pas : le parcours continue, le questionnaire n'est jamais un obstacle.
    N.rpc('enregistrer_envie', {
      p_id: rep.id, p_langue: document.documentElement.lang === 'en' ? 'en' : 'fr', p_envie: rep.envie, p_profils: rep.profils, p_ages: rep.ages,
      p_priorites: rep.priorites, p_experience: rep.experience, p_message: rep.message || null, p_termine: termine
    }).catch(function () { /* rien */ }).then(function () {
      envoiEnCours = false;
      if (envoiTermine !== null) partirRep();
    });
  }
  function brancherQuestions() {
    $('q-go').addEventListener('click', function () {
      $('q-intro').hidden = true; $('q-corps').hidden = false;
      rangQ = 0; montrerQuestion();
    });
    document.querySelectorAll('.q').forEach(function (f) {
      var q = f.getAttribute('data-q'), multi = f.hasAttribute('data-multi');
      f.querySelectorAll('.opt').forEach(function (b) {
        b.addEventListener('click', function () {
          var v = b.getAttribute('data-val');
          if (multi) {
            var i = rep[q].indexOf(v);
            if (i !== -1) rep[q].splice(i, 1);
            else rep[q].push(v);
          } else rep[q] = rep[q] === v ? null : v;
          f.querySelectorAll('.opt').forEach(function (o) {
            var w = o.getAttribute('data-val');
            o.setAttribute('aria-pressed', String(multi ? rep[q].indexOf(w) !== -1 : rep[q] === w));
          });
          majBouton();
          garderRep();
        });
      });
    });
    $('q-message').addEventListener('input', function () { rep.message = this.value; garderRep(); });
    $('q-suite').addEventListener('click', function () {
      var e = etapes(), dernier = rangQ === e.length - 1;
      envoyerRep(dernier);
      if (dernier) {
        if (N.connecte()) aller('espace'); else aller('creer');
        return;
      }
      rangQ++; montrerQuestion();
    });
    $('q-avant').addEventListener('click', function () { rangQ = Math.max(0, rangQ - 1); montrerQuestion(); });
  }

  // ---------- Après la connexion ----------
  // Le mot de passe autorise la liaison ; sur une tablette préparée, le code parent la précède.
  function apresMotDePasse() {
    if (codeRejoindre()) { aller('rejoindre'); return Promise.resolve(); }
    var msg = '';
    return Promise.resolve().then(function () {
      if (rep.id) return N.rpc('rattacher_envie', { p_id: rep.id }).catch(function () { /* rien */ });
    }).then(function () {
      if (verrouille() || ancienFormat()) return;
      return N.lierAppareil(foyerLocal()).then(function (m) {
        if (m) { ecrireFoyer(m); msg = 'synchroPrete'; }
      });
    }).catch(function () { /* hors ligne : on entre quand même, l'appli dira ce qui manque */ }).then(function () {
      // Un compte sans maison, sur un appareil vide : avant de préparer, un autre parent a peut-être déjà tout (Julien, 2026-12-06).
      if (!foyerLocal() && !LudiBarre.configure() && !retourReglagesPrevu()) { aller('autre-parent'); return; }
      entrer(msg, true);
    });
  }
  function retourReglagesPrevu() {
    try { return !!sessionStorage.getItem('ludiworld.retourCompte'); } catch (e) { return false; }
  }
  // Venu des Réglages du côté parent : on y retourne une fois connecté (l'état du compte s'y lit).
  function retourReglages() {
    var r = null;
    try { r = sessionStorage.getItem('ludiworld.retourCompte'); sessionStorage.removeItem('ludiworld.retourCompte'); } catch (e) { /* rien */ }
    // Venu de Vos idées (« Se connecter » pour proposer ou dire « Moi aussi ») : on y retourne.
    if (r === '../idees/') return r;
    return r === '../app/#reglages' && LudiBarre.configure() && LudiBarre.parentOuvert() ? r : null;
  }
  // Après « Se connecter » (versAppli), on entre dans l'appli, comme sur les sites des applis (Julien, 2026-11-18) :
  // le côté parent sur un appareil préparé, ou que la copie en ligne vient de préparer (le code de la famille d'abord, s'il le faut),
  // sinon la préparation. Après un lien reçu par e-mail ou une création de compte : l'espace du compte.
  function entrer(msg, versAppli) {
    var r = retourReglages();
    if (r) { location.href = r; return; }
    if (versAppli) {
      location.href = !LudiBarre.configure() ? '../app/#demarrer' : LudiBarre.parentOuvert() ? '../app/#reglages' : '../app/#carnet';
      return;
    }
    sessionStorage.setItem('ludiworld.message', msg || '');
    LudiSite.rafraichir();
    aller('espace');
  }

  // ---------- Formulaires ----------
  function brancherFormulaires() {
    $('f-creer').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = this; sansAlerte(f);
      var email = $('c-email').value.trim(), mdp = $('c-mdp').value;
      if (!adresseValide(email)) return alerte(f, 'erreurAdresse');
      if (mdp.length < 8) return alerte(f, 'erreurMdp');
      if (!$('c-adulte').checked) return alerte(f, 'erreurAdulte');
      occupe(f, true);
      N.inscrire({ email: email, motDePasse: mdp, langue: document.documentElement.lang, nouvelles: $('c-nouvelles').checked, envieId: rep.id, retour: retourUrl }).then(function (r) {
        $('c-mdp').value = '';
        if (r.aConfirmer) { $('v-email').textContent = email; aller('verifier'); return; }
        entrer('eBienvenue');
      }).catch(function (e) { alerte(f, cleErreur(e)); }).then(function () { occupe(f, false); });
    });

    // Continuer avec Google : on part chez Google, on revient ici avec la session (voir « Retour d'un lien »).
    // À la création, la case « Je suis un adulte » compte comme pour le mot de passe ; « Écrivez-moi » est gardée pour le retour.
    // Revenu par le bouton « retour » du navigateur sans être allé au bout : le bouton resservira.
    window.addEventListener('pageshow', function () { document.querySelectorAll('.btn-google').forEach(function (b) { b.disabled = false; }); });
    document.querySelectorAll('.btn-google').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = b.closest('form'), creation = f.id === 'f-creer';
        sansAlerte(f);
        if (creation && !$('c-adulte').checked) {
          // La case est sous le bouton, parfois hors de l'écran : on y descend.
          alerte(f, 'erreurAdulte');
          $('c-adulte').scrollIntoView({ block: 'center', behavior: 'smooth' });
          return focaliser($('c-adulte'));
        }
        b.disabled = true;
        // Google revient sur cette page même, sans « # » ni « ? » : c'est l'adresse inscrite dans le client Google.
        N.departGoogle(location.origin + location.pathname).then(function (d) {
          if (!d) { b.disabled = false; return alerte(f, 'erreurFerme'); }
          var natif = googleNatif();
          if (natif) {
            // Dans l'appli Android, Google refuse sa page de connexion : le choix du compte d'Android rend la même
            // preuve d'identité, que l'on échange comme au retour de Google (Julien, 2026-12-01).
            var attendu = { nouvelles: creation && $('c-nouvelles').checked, vue: creation ? 'creer' : 'connexion', nonce: d.nonce, etat: d.etat };
            return natif.connecter({ client: d.client, nonce: d.hache }).then(function (r) {
              return N.retourGoogle('#id_token=' + encodeURIComponent(r.jeton) + '&state=' + encodeURIComponent(d.etat), attendu)
                .catch(function () { return { erreur: 'google' }; })
                .then(function (x) { b.disabled = false; apresGoogle(x || { erreur: 'google' }, attendu); });
            }, function (e) {
              b.disabled = false;
              if (!(e && e.code === 'annule')) alerte(f, 'erreurGoogle');
            });
          }
          sessionStorage.setItem('ludiworld.google', JSON.stringify({
            nouvelles: creation && $('c-nouvelles').checked, vue: creation ? 'creer' : 'connexion', nonce: d.nonce, etat: d.etat
          }));
          location.href = d.url;
        }).catch(function () { b.disabled = false; alerte(f, 'erreurGoogle'); });
      });
    });

    // Continuer avec Apple : seulement dans l'appli iPhone (règle 4.8 d'Apple), par la fenêtre du système
    // (appli/ios/…/AppDelegate.swift, ApplePlugin). Ailleurs, les boutons restent cachés.
    var apple = appleNatif();
    document.querySelectorAll('.btn-apple').forEach(function (b) {
      if (!apple) return;
      b.hidden = false;
      b.addEventListener('click', function () {
        var f = b.closest('form'), creation = f.id === 'f-creer';
        sansAlerte(f);
        if (creation && !$('c-adulte').checked) {
          alerte(f, 'erreurAdulte');
          $('c-adulte').scrollIntoView({ block: 'center', behavior: 'smooth' });
          return focaliser($('c-adulte'));
        }
        b.disabled = true;
        N.departApple().then(function (d) {
          if (!d) { b.disabled = false; return alerte(f, 'erreurFerme'); }
          var attendu = { nouvelles: creation && $('c-nouvelles').checked, vue: creation ? 'creer' : 'connexion', nonce: d.nonce };
          return apple.connecter({ nonce: d.hache }).then(function (r) {
            return N.retourApple(r && r.jeton, attendu)
              .catch(function () { return { erreur: 'apple' }; })
              .then(function (x) { b.disabled = false; apresGoogle(x || { erreur: 'apple' }, attendu, 'erreurApple'); });
          }, function (e) {
            b.disabled = false;
            if (!(e && e.code === 'annule')) alerte(f, 'erreurApple');
          });
        }).catch(function () { b.disabled = false; alerte(f, 'erreurApple'); });
      });
    });

    $('f-connexion').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = this; sansAlerte(f);
      $('s-renvoyer').hidden = true;
      var email = $('s-email').value.trim(), mdp = $('s-mdp').value;
      if (!adresseValide(email)) return alerte(f, 'erreurAdresse');
      occupe(f, true);
      N.connecter(email, mdp).then(function () {
        $('s-mdp').value = '';
        // Les e-mails du compte partent dans la langue que le parent utilise ici.
        if (N.retenirLangue) N.retenirLangue(LudiSite.langue()).catch(function () { /* rien */ });
        return apresMotDePasse();
      }).catch(function (e) {
        alerte(f, cleErreur(e));
        if (e.code === 'non_confirme') $('s-renvoyer').hidden = false;
      }).then(function () { occupe(f, false); });
    });
    $('s-renvoyer').addEventListener('click', function () {
      var f = $('f-connexion');
      N.renvoyer($('s-email').value.trim(), retourUrl).then(function () { alerte(f, 'reRenvoye'); }).catch(function (e) { alerte(f, cleErreur(e)); });
    });
    $('v-renvoyer').addEventListener('click', function () {
      var s = document.querySelector('[data-vue="verifier"]');
      N.renvoyer($('v-email').textContent, retourUrl).then(function () { alerte(s, 'reRenvoye'); }).catch(function (e) { alerte(s, cleErreur(e)); });
    });

    $('f-oublie').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = this; sansAlerte(f);
      var ok = f.querySelector('.bien'); ok.hidden = true;
      var email = $('o-email').value.trim();
      if (!adresseValide(email)) return alerte(f, 'erreurAdresse');
      occupe(f, true);
      N.oublie(email, retourUrl).then(function () { ok.hidden = false; }).catch(function (e) { alerte(f, cleErreur(e)); }).then(function () { occupe(f, false); });
    });

    $('f-nouveau').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = this; sansAlerte(f);
      var mdp = $('n-mdp').value;
      if (mdp.length < 8) return alerte(f, 'erreurMdp');
      occupe(f, true);
      N.changerMotDePasse(mdp).then(function () {
        $('n-mdp').value = '';
        enRecuperation = false;
        sessionStorage.setItem('ludiworld.message', 'mdpChange');
        aller('espace');
      }).catch(function (e) { alerte(f, cleErreur(e)); }).then(function () { occupe(f, false); });
    });
  }

  // ---------- Mon espace ----------
  function erreurEspace(e) {
    if (e && e.code === 'session') { aller('connexion'); return; }
    dire($('e-alerte'), cleErreur(e));
  }
  // Le mot qui va pour l'appareil qu'on tient (le même calcul que l'appli).
  function appareil() {
    var tactile = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
    if (!tactile) return 'aOrdi';
    return Math.min(screen.width, screen.height) < 600 ? 'aTelephone' : 'aTablette';
  }
  // ---------- Rejoindre un autre parent, les parents de la maison (Julien, 2026-12-04, puis 2026-12-06) ----------
  function garderRejoindre(code) { try { localStorage.setItem(CLE_REJOINDRE, JSON.stringify({ code: code, le: Date.now() })); } catch (e) { /* rien */ } }
  function codeRejoindre() {
    var r = null;
    try { r = JSON.parse(localStorage.getItem(CLE_REJOINDRE)); } catch (e) { /* rien */ }
    if (r && r.code && Date.now() - r.le < 7 * 864e5) return N.codeInvitation(r.code);
    oublierRejoindre();
    return null;
  }
  function oublierRejoindre() { try { localStorage.removeItem(CLE_REJOINDRE); } catch (e) { /* rien */ } }
  function etapeRejoindre(id) {
    document.querySelectorAll('[data-vue="rejoindre"] .r-etape').forEach(function (n) { n.hidden = n.id !== id; });
  }
  function ans(a) { return typeof a === 'number' || /^\d+$/.test(a || '') ? ' (' + txt('rAns', { n: a }) + ')' : ''; }
  function sansAccent(x) { return String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); }
  function nomsEnLigne(l) { return l.length > 1 ? l.slice(0, -1).join(', ') + ' ' + tx('et') + ' ' + l[l.length - 1] : l[0] || ''; }
  var avantRejoindre = null; // { code, invitation, mien }
  function afficherRejoindre(alerteCode) {
    var code = codeRejoindre();
    $('r-alerte').hidden = true;
    $('r-code-alerte').hidden = true;
    if (!code) {
      etapeRejoindre('r-code');
      $('r-code-champ').value = '';
      if (alerteCode) dire($('r-code-alerte'), alerteCode);
      focaliser($('r-code-champ'));
      return;
    }
    // Une tablette préparée pour un enfant : le côté parent d'abord ; le code attend.
    if (verrouille()) { etapeRejoindre('r-verrou'); return; }
    var co = N.connecte();
    if (co) LudiSite.rafraichir(); // la barre dit « Connecté » dès l'arrivée ici
    N.voirInvitation(code).then(function (v) {
      if (v && v.connexion) { $('r-qui').hidden = true; etapeRejoindre('r-compte'); return; }
      if (!v || !v.valable) { oublierRejoindre(); afficherRejoindre('rPerime'); return; }
      if (v.deja) { oublierRejoindre(); aller('espace'); return; }
      if (!co) { dire($('r-qui'), 'rQui', { m: v.maison }); etapeRejoindre('r-compte'); return; }
      if (v.partagee) { etapeRejoindre('r-partagee'); return; }
      // Ce qu'il a déjà : cet appareil et sa propre copie en ligne.
      return N.lireFoyer().catch(function () { return { etat: null }; }).then(function (d) {
        var mien = LudiSynchro.fusionner(foyerLocal(), d && d.etat || null);
        montrerAvant(code, v, mien);
      });
    }).catch(function (e) {
      if (e && e.code === 'essais') { oublierRejoindre(); afficherRejoindre('rEssais'); return; }
      etapeRejoindre('r-avant'); dire($('r-alerte'), cleErreur(e));
    });
  }
  function montrerAvant(code, v, mien) {
    avantRejoindre = { code: code, v: v, mien: mien, memes: {} };
    var enfantsMaison = v.enfants || [];
    dire($('r-maison'), enfantsMaison.length ? 'rMaison' : 'rMaisonVide', { m: v.maison });
    var ul = $('r-enfants-maison');
    ul.textContent = '';
    enfantsMaison.forEach(function (e) { ul.appendChild(document.createElement('li')).textContent = (e.nom || '?') + ans(e.age); });
    ul.hidden = !enfantsMaison.length;
    // Ses enfants : le même enfant (choisi), ou un autre qui arrive. Le même prénom est proposé d'office.
    var miens = (mien && mien.enfants || []).filter(function (e) { return !(mien.retires && mien.retires[e.id] >= (e.maj || 0)); });
    $('r-miens').hidden = !miens.length;
    var liste = $('r-miens-liste');
    liste.textContent = '';
    if (miens.length) dire($('r-miens-p'), miens.length > 1 ? 'rMiensPlus' : 'rMiensUn');
    miens.forEach(function (c, i) {
      var nom = (c.enfant && c.enfant.nom) || '?';
      var fs = liste.appendChild(document.createElement('fieldset'));
      fs.className = 'r-mien';
      fs.appendChild(document.createElement('legend')).textContent = nom + ans(c.enfant && c.enfant.age);
      var pareil = enfantsMaison.filter(function (e) { return sansAccent(e.nom) === sansAccent(nom); })[0];
      function choix(val, texte) {
        var l = fs.appendChild(document.createElement('label'));
        l.className = 'case';
        var r = l.appendChild(document.createElement('input'));
        r.type = 'radio'; r.name = 'r-mien-' + i; r.value = val;
        if (pareil && val === pareil.id) { r.checked = true; avantRejoindre.memes[c.id] = val; }
        r.addEventListener('change', function () { avantRejoindre.memes[c.id] = val; $('r-alerte').hidden = true; });
        l.appendChild(document.createTextNode(' ' + texte));
      }
      enfantsMaison.forEach(function (e) { choix(e.id, txt('rMeme', { n: e.nom || '?' })); });
      choix('', txt('rAutre'));
    });
    avantRejoindre.miens = miens;
    $('r-code-pin').hidden = !(foyerLocal() && foyerLocal().pin);
    etapeRejoindre('r-avant');
    focaliser(document.querySelector('[data-vue="rejoindre"] h1'));
  }
  function brancherRejoindre() {
    $('r-code').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var c = N.codeInvitation($('r-code-champ').value);
      if (!c) { dire($('r-code-alerte'), 'rCodeVide'); return; }
      garderRejoindre(c);
      afficherRejoindre();
    });
    $('r-go').addEventListener('click', function () {
      var b = this, a = avantRejoindre;
      if (!a || a.code !== codeRejoindre()) return afficherRejoindre();
      var memes = {}, pris = {}, manque = false, double = false;
      (a.miens || []).forEach(function (c) {
        var m = a.memes[c.id];
        if (m === undefined) { manque = true; return; }
        if (m) { if (pris[m]) double = true; pris[m] = true; memes[c.id] = m; }
      });
      if (manque) { dire($('r-alerte'), 'rChoisir'); return; }
      if (double) { dire($('r-alerte'), 'rMemeDeux'); return; }
      b.disabled = true; $('r-alerte').hidden = true;
      N.rejoindreEtReunir(a.code, memes, $('r-nom').value.trim(), foyerLocal()).then(function (m) {
        oublierRejoindre();
        if (m) ecrireFoyer(m);
        // Il vient de prouver son compte : le côté parent s'ouvre sans le code de la maison, le temps de s'y retrouver.
        if (m && LudiBarre.configure()) LudiBarre.ouvrirParent();
        var noms = (m && m.enfants || []).map(function (e) { return e.enfant && e.enfant.nom; }).filter(Boolean);
        $('r-fait-enfants').hidden = !noms.length;
        if (noms.length) dire($('r-fait-enfants'), 'rFaitUn', { l: nomsEnLigne(noms) });
        $('r-entrer').href = !LudiBarre.configure() ? '../app/#demarrer' : LudiBarre.parentOuvert() ? '../app/#reglages' : '../app/#carnet';
        etapeRejoindre('r-fait');
        window.scrollTo(0, 0);
        b.disabled = false;
        // La façon dont il s'est connecté, à refaire sur ses autres appareils (sinon : un deuxième compte, une autre maison).
        N.adultesMaison().then(function (l) {
          var moi = l.filter(function (x) { return x.moi; })[0];
          var cle = moi && ({ apple: 'mApple', google: 'mGoogle', email: 'mEmail' })[moi.methode];
          if (cle) dire($('r-fait-methode'), 'rMethode', { m: tx(cle) });
        }).catch(function () { /* rien */ });
      }).catch(function (e) {
        b.disabled = false;
        if (e && (e.code === 'perime' || e.code === 'essais')) { oublierRejoindre(); afficherRejoindre(e.code === 'perime' ? 'rPerime' : 'rEssais'); return; }
        if (e && e.code === 'adultes') { etapeRejoindre('r-partagee'); return; }
        dire($('r-alerte'), cleErreur(e));
      });
    });
    $('r-non').addEventListener('click', function () { oublierRejoindre(); aller(N.connecte() ? 'espace' : 'essayer'); });
    $('r-code-non').addEventListener('click', function () { oublierRejoindre(); });
    // Après une connexion, un compte sans maison.
    $('ap-oui').addEventListener('click', function () { oublierRejoindre(); });
    $('ap-non').addEventListener('click', function () { entrer('', true); });
  }
  function dateCourte(d) {
    try { return new Date(d).toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long' }); } catch (e) { return ''; }
  }
  function chargerAdultes(synchro) {
    var bloc = $('e-adultes'), liste = $('e-adultes-liste');
    bloc.hidden = false;
    $('e-adultes-alerte').hidden = true;
    $('e-adultes-sans').hidden = synchro;
    $('e-adultes-ajout').hidden = !synchro;
    $('e-quitter').hidden = true;
    liste.hidden = true;
    if (!synchro) return;
    N.adultesMaison().then(function (l) {
      liste.textContent = '';
      var moiCreateur = l.some(function (a) { return a.moi && a.createur; });
      l.forEach(function (a) {
        var li = document.createElement('li');
        var nom = li.appendChild(document.createElement('span'));
        nom.className = 'e-adulte-email';
        // Le nom qu'il s'est donné ; sinon l'adresse (celle d'Apple peut être cachée : la façon de se connecter aide).
        var cache = N.relais && N.relais(a.email);
        nom.textContent = a.nom || (cache ? txt('compteApple') : a.email);
        var mots = [];
        if (a.nom && !cache) mots.push(a.email);
        var m = ({ apple: 'mApple', google: 'mGoogle' })[a.methode];
        if (m) mots.push(txt(m));
        if (a.depuis) mots.push(txt('adDepuis', { d: dateCourte(a.depuis) }));
        if (a.moi) mots.push(txt('adVous'));
        if (a.createur) mots.push(txt('adCreateur'));
        if (mots.length) li.appendChild(document.createElement('span')).textContent = ' (' + mots.join(', ') + ')';
        if (moiCreateur && !a.moi) {
          var r = li.appendChild(document.createElement('button'));
          r.type = 'button'; r.className = 'lien-doux e-retirer'; r.textContent = tx('adRetirer');
          r.addEventListener('click', function () {
            if (!window.confirm(txt('adRetirerQ', { e: a.nom || a.email }))) return;
            r.disabled = true;
            N.retirerAdulte(a.compte_id).then(function () { chargerAdultes(true); }, function (e) { r.disabled = false; dire($('e-adultes-alerte'), cleErreur(e)); });
          });
        }
        liste.appendChild(li);
      });
      liste.hidden = !l.length;
      $('e-quitter').hidden = !l.length || moiCreateur;
    }).catch(function (e) { dire($('e-adultes-alerte'), cleErreur(e)); });
  }
  function lienInvitation(court) { return 'https://ludiworld.app/rejoindre/#' + court; }
  function brancherAdultes() {
    var partage = null;
    $('e-inviter').addEventListener('click', function () {
      var b = this;
      b.disabled = true; $('e-adultes-alerte').hidden = true; $('e-lien-copie').hidden = true;
      N.inviterParent().then(function (inv) {
        var lien = lienInvitation(inv.court);
        $('e-code-court').textContent = inv.court.slice(0, 3) + ' ' + inv.court.slice(3);
        dire($('e-code-quand'), 'eAdQuand', { d: dateCourte(inv.expire_le) });
        $('e-lien-adresse').value = lien;
        $('e-lien-mail').href = 'mailto:?subject=' + encodeURIComponent(tx('adMailSujet')) + '&body=' + encodeURIComponent(tx('adMailCorps', { l: lien, c: inv.court }));
        partage = { title: 'Ludiworld', text: txt('adPartage', { c: inv.court }), url: lien };
        $('e-lien-partager').hidden = !navigator.share;
        $('e-lien').hidden = false;
      }).catch(function (e) { dire($('e-adultes-alerte'), cleErreur(e)); }).then(function () { b.disabled = false; });
    });
    $('e-lien-partager').addEventListener('click', function () { if (partage && navigator.share) navigator.share(partage).catch(function () { /* fermé */ }); });
    $('e-lien-copier').addEventListener('click', function () {
      var champ = $('e-lien-adresse');
      var fait = function () { $('e-lien-copie').hidden = false; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(champ.value).then(fait, function () { champ.select(); });
      else { champ.select(); try { if (document.execCommand('copy')) fait(); } catch (e) { /* rien */ } }
    });
    $('e-annuler-codes').addEventListener('click', function () {
      if (!window.confirm(txt('adAnnulerQ'))) return;
      N.annulerInvitations().then(function () { $('e-lien').hidden = true; dire($('e-adultes-alerte'), 'adAnnules'); }, function (e) { dire($('e-adultes-alerte'), cleErreur(e)); });
    });
    $('e-rejoindre').addEventListener('click', function () { oublierRejoindre(); });
    $('e-quitter').addEventListener('click', function () {
      if (!window.confirm(txt('adQuitterQ'))) return;
      var b = this; b.disabled = true;
      N.quitterMaison().then(function () { chargerAdultes(true); }, function (e) { dire($('e-adultes-alerte'), cleErreur(e)); }).then(function () { b.disabled = false; });
    });
  }

  function chargerEspace() {
    if (codeRejoindre() && N.connecte()) { aller('rejoindre'); return; }
    var verrou = verrouille();
    $('e-code').hidden = !verrou;
    $('e-corps').hidden = verrou;
    var msg = sessionStorage.getItem('ludiworld.message');
    sessionStorage.removeItem('ludiworld.message');
    var pret = LudiBarre.configure(), ici = foyerLocal();
    var liste = ici ? ici.enfants.map(function (e) { return e.enfant && e.enfant.nom; }).filter(Boolean) : [];
    var noms = liste.join(', ');
    // Reconnecté sur un appareil vidé : on dit que les enfants sont revenus (le prénom vient de l'appareil : du texte, jamais du HTML).
    var retour = $('e-code-retour');
    retour.hidden = !(verrou && msg === 'synchroPrete' && liste.length);
    if (!retour.hidden) {
      var et = liste.length > 1 ? liste.slice(0, -1).join(', ') + ' ' + tx('et') + ' ' + liste[liste.length - 1] : liste[0];
      retour.textContent = tx(liste.length > 1 ? 'retourPlusieurs' : 'retourUn', { n: et, a: tx(appareil()) });
    }
    if (verrou) return focaliser($('e-code').querySelector('h1'));
    focaliser($('e-corps').querySelector('h1'));
    // L'adresse relais d'Apple ne se montre pas : « Connecté avec Apple » à la place (Julien, 2026-12-14).
    $('e-email').textContent = N.relais && N.relais() ? txt('eApple') : N.email() || '';
    $('e-alerte').hidden = true;
    var b = $('e-bienvenue');
    if (msg) dire(b, msg); else b.hidden = true;
    // Le prénom vient de l'appareil : écrit comme du texte, jamais comme du HTML.
    if (pret) { $('e-appareil').textContent = tx('appPret', { n: noms }); $('e-appareil').hidden = false; } else dire($('e-appareil'), 'appVide');
    var reglages = pret && LudiBarre.parentOuvert();
    $('e-ouvrir').textContent = tx(reglages ? 'appReglages' : pret ? 'appOuvrir' : 'appPreparer');
    $('e-ouvrir').setAttribute('href', reglages ? '../app/#reglages' : pret ? '../app/' : '../app/#demarrer');
    $('e-synchro').disabled = true;
    $('e-formule').innerHTML = tx('formuleLibre');
    Promise.all([N.lireTable('comptes?select=synchro,nouvelles'), N.rpc('mes_droits'), N.rpc('est_admin')]).then(function (r) {
      var c = r[0] && r[0][0];
      if (!c) { N.oublier(); LudiSite.rafraichir(); aller('connexion'); return; }
      // La case représente le choix du compte, partagé entre tous les appareils.
      if (!c.synchro) N.poserSynchroLocale(false);
      $('e-synchro').checked = !!c.synchro;
      $('e-synchro-aide').hidden = !c.synchro; // « Si vous la désactivez… » : seulement quand elle est active
      $('e-synchro-etat').classList.toggle('neutre', !c.synchro);
      if (!c.synchro) dire($('e-synchro-etat'), 'syOff');
      else if (!N.appareilAutorise() && !N.liaisonDemandee()) dire($('e-synchro-etat'), 'syAutre');
      else $('e-synchro-etat').hidden = true;
      $('e-nouvelles').checked = !!c.nouvelles;
      var nom = r[1] && r[1].nom && (r[1].nom[document.documentElement.lang] || r[1].nom.fr);
      if (nom) {
        $('e-formule').textContent = nom + '. ';
        $('e-formule').appendChild(document.createElement('span')).innerHTML = tx('formuleLibre');
      }
      $('e-bureau-p').hidden = r[2] !== true;
      chargerAdultes(!!c.synchro);
      if (location.hash === '#adultes') $('e-adultes').scrollIntoView({ block: 'start' });
      if (c.synchro && !ancienFormat()) return N.lierAppareil(foyerLocal()).then(ecrireFoyer);
    }).catch(erreurEspace).then(function () { $('e-synchro').disabled = false; });
  }
  function brancherEspace() {
    $('e-synchro').addEventListener('change', function () {
      var on = this.checked, boite = this, etat = $('e-synchro-etat');
      boite.disabled = true; etat.hidden = true;
      N.rpc('poser_synchro', { p_active: on }).then(function () {
        if (!on) return N.poserSynchroLocale(false);
        // L'appareil n'est relié qu'une fois la première synchro réussie : la case ne ment jamais.
        return (ancienFormat() ? Promise.resolve() : N.synchroniser(foyerLocal()).then(ecrireFoyer)).then(function () { N.poserSynchroLocale(true); });
      }).then(function () { etat.classList.toggle('neutre', !on); dire(etat, on ? 'syOn' : 'syOff'); $('e-synchro-aide').hidden = !on; })
        .catch(function (e) {
          boite.checked = !on;
          if (/adultes/.test((e && e.message) || '')) { dire($('e-alerte'), 'erreurAdultesSynchro'); return; }
          erreurEspace(e);
        })
        .then(function () { boite.disabled = false; chargerAdultes(boite.checked); });
    });
    $('e-nouvelles').addEventListener('change', function () {
      var on = this.checked, boite = this;
      N.ecrireTable('comptes?id=not.is.null', { nouvelles: on }).catch(function (e) { boite.checked = !on; erreurEspace(e); });
    });
    $('e-sortir').addEventListener('click', function () {
      // Pour que le côté parent dise vrai ensuite : la copie en ligne reste gardée si elle était active.
      try { localStorage.setItem('ludiworld.copieVue', $('e-synchro').checked ? '1' : '0'); } catch (e) { /* rien */ }
      N.deconnecter().then(function () {
        try { localStorage.removeItem(CLE_ENVIE); } catch (e) { /* rien */ }
        // Un appareil préparé : on revient à Ludiworld (aux Réglages si le côté parent est ouvert), avec une phrase qui confirme.
        if (LudiBarre.configure()) {
          try { sessionStorage.setItem('ludiworld.toast', 'signedOut'); } catch (e) { /* rien */ }
          location.href = LudiBarre.parentOuvert() ? '../app/#reglages' : '../app/';
        } else location.href = '../';
      });
    });
    $('e-exporter').addEventListener('click', function () {
      Promise.all([
        N.lireTable('comptes?select=*'), N.rpc('mes_droits'), N.lireTable('envies?select=*'), N.lireTable('foyers?select=etat,version,maj_le'),
        N.lireTable('avis?select=jeu,etoiles,marche,mot,mot_etat,langue,cree_le,maj_le').catch(function () { return []; }),
        // La boîte à idées : ses idées, ses « Moi aussi », ses réponses aux sondages.
        N.lireTable('idees?select=texte,langue,age,etat,jeu,cree_le').catch(function () { return []; }),
        N.lireTable('idees_voix?select=idee_id,cree_le').catch(function () { return []; }),
        N.lireTable('sondages_reponses?select=sondage_id,choix,maj_le').catch(function () { return []; }),
        // « Un avis ? » : ses messages envoyés avec « Me répondre » (les autres ne sont rattachés à rien).
        N.lireTable('messages_parents?select=texte,langue,cree_le').catch(function () { return []; })
      ]).then(function (r) {
        var data = { adresse: N.email(), compte: r[0] && r[0][0], formule: r[1], reponses: r[2], copie_en_ligne: r[3] && r[3][0] || null, avis: r[4] || [],
          idees: r[5] || [], moi_aussi: r[6] || [], reponses_sondages: r[7] || [], messages: r[8] || [] };
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        a.download = 'ludiworld-mes-donnees.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      }).catch(erreurEspace);
    });
    $('f-effacer').addEventListener('submit', function (ev) {
      ev.preventDefault();
      if ($('e-mot').value.trim().toUpperCase() !== tx('motEffacer')) return dire($('e-alerte'), 'erreurMot');
      N.rpc('effacer_mon_compte').then(function () {
        try { localStorage.removeItem(CLE_ENVIE); } catch (e) { /* rien */ }
        rep = { envie: [], profils: [], ages: [], priorites: [], experience: null, message: '' };
        N.oublier();
        location.href = '../';
      }).catch(erreurEspace);
    });
  }

  function autreCompte() {
    sessionStorage.setItem('ludiworld.message', '');
    location.hash = 'espace';
    setTimeout(function () { dire($('e-alerte'), 'erreurAutreCompte'); }, 300);
  }
  // L'appli Android du Play Store (Capacitor) sait se connecter à Google elle-même (appli/…/GooglePlugin.java).
  function googleNatif() {
    try {
      var c = window.Capacitor;
      if (c && c.isNativePlatform && c.isNativePlatform() && c.isPluginAvailable && c.isPluginAvailable('LudiGoogle')) return c.Plugins.LudiGoogle;
    } catch (e) { /* rien */ }
    return null;
  }
  // L'appli iPhone sait se connecter avec Apple (ApplePlugin) ; nulle part ailleurs.
  function appleNatif() {
    try {
      var c = window.Capacitor;
      if (c && c.isNativePlatform && c.isNativePlatform() && c.isPluginAvailable && c.isPluginAvailable('LudiApple')) return c.Plugins.LudiApple;
    } catch (e) { /* rien */ }
    return null;
  }
  // Après Google ou Apple (`message` : l'erreur à montrer, celle de Google par défaut).
  function apresGoogle(r, google, message) {
    if (r.erreur === 'autre_compte') return autreCompte();
    if (r.erreur) {
      // Annulé chez Google, ou refusé : on revient au formulaire d'où l'on est parti.
      var vue = google.vue === 'creer' ? 'creer' : 'connexion';
      if (location.hash === '#' + vue) route(); else location.hash = vue;
      setTimeout(function () { alerte($('f-' + vue), message || 'erreurGoogle'); }, 0);
      return;
    }
    // Connecté par Google : comme après le mot de passe (questions rattachées, appareil relié, on entre dans l'appli).
    if (google.nouvelles) N.ecrireTable('comptes?id=not.is.null', { nouvelles: true }).catch(function () { /* rien */ });
    if (N.retenirLangue) N.retenirLangue(LudiSite.langue()).catch(function () { /* rien */ });
    apresMotDePasse();
  }
  // Revenir d'un lien reçu par e-mail, ou de Google : l'adresse contient le jeton, on l'en retire aussitôt.
  function arriver() {
    var google = null;
    try { google = JSON.parse(sessionStorage.getItem('ludiworld.google')); sessionStorage.removeItem('ludiworld.google'); } catch (e) { /* rien */ }
    if (google && /(^#|&)(id_token|error)=/.test(location.hash)) {
      var h = location.hash;
      history.replaceState(history.state, '', location.pathname + location.search);
      return N.retourGoogle(h, google).catch(function () { return { erreur: 'google' }; }).then(function (r) { apresGoogle(r || { erreur: 'google' }, google); });
    }
    var retour = N.lireRetour(location.hash);
    if (!retour) return route();
    history.replaceState(history.state, '', location.pathname + location.search);
    if (retour.erreur === 'autre_compte') autreCompte();
    else if (retour.erreur) {
      location.hash = 'connexion';
      setTimeout(function () { alerte($('f-connexion'), 'erreurLien'); }, 0);
    } else if (retour.type === 'recovery') {
      enRecuperation = true;
      LudiSite.rafraichir();
      location.hash = 'nouveau';
    } else entrer('eBienvenue'); // le compte s'ouvre, et c'est tout : un lien ne relie rien et ne rattache rien
  }

  // ---------- Démarrage ----------
  document.addEventListener('DOMContentLoaded', function () {
    brancherQuestions();
    brancherFormulaires();
    brancherEspace();
    brancherRejoindre();
    brancherAdultes();
    LudiSite.surLangue(function () {
      if (!$('q-corps').hidden) { $('q-rang').textContent = tx('rang', { i: rangQ + 1, n: etapes().length }); majBouton(); }
      if (!espace.hidden && !$('e-corps').hidden) chargerEspace();
    });
    window.addEventListener('hashchange', arriver);
    arriver();
  });
})();
