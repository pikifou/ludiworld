/* Le retour du parent (décision 23 de Julien, 3 décembre 2026) : ce qui se calcule sans DOM. Testé par tests/retours.test.js.
   - Les dernières parties d'un enfant : les jeux joués depuis la dernière visite du parent côté parent. On garde, à chaque
     visite, une photo des minutes de chaque jeu ; ce qui a grandi depuis est une partie à montrer. Une ligne reste jusqu'à
     sa réponse ou jusqu'à la croix ; un jeu rejoué remplace sa ligne (le jour et les minutes de la nouvelle partie).
   - Le pouce : une réponse par jeu et par jour joué, qu'elle vienne du côté parent ou de l'écran du soir : une partie
     déjà répondue à un endroit ne se redemande pas à l'autre.
   - La question à 7 jours : à partir du 7e jour après la préparation de l'appareil pour cet enfant, une seule fois. */
(function (root) {
  'use strict';

  var SEUIL = 30000; // moins de 30 secondes : ce n'est pas une partie (comme la liste des jeux du jour, le soir)

  // Les jours sont les clés de LudiTemps.cleJour : 'AAAA-M-J', sans zéro devant (« 2026-12-9 ») : on les compare par leur
  // valeur, jamais comme du texte (« 2026-12-10 » vient après « 2026-12-9 »).
  function ordre(k) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(typeof k === 'string' ? k : '');
    return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
  }
  // Le jour en date (à midi, heure locale).
  function date(k) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(k || '');
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
  }

  // { jeu: minutes jouées en tout, en ms } pour les jeux de l'enfant.
  function photo(games) {
    var o = {};
    Object.keys(games || {}).forEach(function (id) {
      var ms = Number(games[id] && games[id].ms) || 0;
      if (ms > 0) o[id] = ms;
    });
    return o;
  }
  // Le dernier jour où le jeu a été joué ('AAAA-MM-JJ'), ou null.
  function dernierJour(g) {
    var j = null;
    Object.keys((g && g.days) || {}).forEach(function (k) { if (g.days[k] > 0 && ordre(k) && (!j || ordre(k) > ordre(j))) j = k; });
    return j;
  }
  function aRepondu(pouces, jeu, jour) { return !!(pouces && typeof pouces[jeu] === 'string' && ordre(pouces[jeu]) >= ordre(jour)); }

  // Les parties jouées depuis la photo `visite` ({ quand, ms }). Sans photo (premier passage de cet appareil) :
  // les jeux joués aujourd'hui. Rend [{ jeu, jour, ms }], le plus récent d'abord.
  function depuis(games, visite, aujourdhui) {
    var out = [];
    Object.keys(games || {}).forEach(function (id) {
      var g = games[id], jour = dernierJour(g);
      if (!jour) return;
      var ms = visite && visite.ms ? (Number(g.ms) || 0) - (Number(visite.ms[id]) || 0)
        : jour === aujourdhui ? Number(g.days[jour]) || 0 : 0;
      if (ms >= SEUIL) out.push({ jeu: id, jour: jour, ms: ms });
    });
    return out;
  }
  function trier(l) {
    return l.sort(function (a, b) { return ordre(b.jour) - ordre(a.jour) || b.ms - a.ms; });
  }

  // Une visite du côté parent commence. r : ce que l'appareil garde pour cet enfant ({ visite, attente, pouces }), modifié ici.
  // Les lignes en attente restent ; les nouvelles parties s'y ajoutent (un jeu rejoué remplace sa ligne) ; la photo est refaite.
  function visiter(r, games, aujourdhui, maintenant) {
    var nouvelles = depuis(games, r.visite, aujourdhui);
    var attente = (Array.isArray(r.attente) ? r.attente : []).filter(function (x) {
      return x && typeof x.jeu === 'string' && !nouvelles.some(function (n) { return n.jeu === x.jeu; });
    });
    r.attente = trier(attente.concat(nouvelles)).filter(function (x) { return !aRepondu(r.pouces, x.jeu, x.jour); });
    r.visite = { quand: maintenant, ms: photo(games) };
    return r;
  }
  // Ce qui reste à demander : les lignes en attente sans réponse (une réponse a pu venir de l'écran du soir).
  function aDemander(r) {
    return (r && Array.isArray(r.attente) ? r.attente : []).filter(function (x) { return !aRepondu(r.pouces, x.jeu, x.jour); });
  }
  // Le pouce donné pour ce jeu, ce jour-là : la ligne s'en va.
  function repondre(r, jeu, jour) {
    if (!r.pouces || typeof r.pouces !== 'object') r.pouces = {};
    if (!aRepondu(r.pouces, jeu, jour)) r.pouces[jeu] = jour;
    r.attente = aDemander(r);
    return r;
  }
  // La croix : le bloc se ferme, ses lignes ne reviennent pas (seule une nouvelle partie en ramène une).
  function fermer(r) { r.attente = []; return r; }

  // Le jour où l'appareil a été préparé pour cet enfant (ms), ou null si on ne le sait pas.
  // enfant.cree d'abord ; sinon l'id d'un enfant ajouté plus tard ('e' + l'heure en base 36) ; sinon, pour le premier
  // enfant du foyer, la date de la préparation (foyer.cree).
  function creeLe(enfant, foyer, maintenant) {
    if (!enfant) return null;
    var c = Number(enfant.cree);
    if (c > 0) return c;
    var m = /^e([0-9a-z]{7,9})$/.exec(enfant.id || '');
    if (m) {
      var t = parseInt(m[1], 36);
      if (t > Date.UTC(2026, 0, 1) && t <= (maintenant || Date.now())) return t;
    }
    if (foyer && foyer.enfants && foyer.enfants[0] === enfant && Number(foyer.cree) > 0) return Number(foyer.cree);
    return null;
  }
  // Nombre de jours (du calendrier local) entre deux instants.
  function joursEntre(a, b) {
    var da = new Date(a), db = new Date(b);
    da.setHours(12, 0, 0, 0); db.setHours(12, 0, 0, 0);
    return Math.round((db - da) / 864e5);
  }
  // La question à 7 jours se pose-t-elle ? À partir du 7e jour après la préparation, tant qu'elle n'a pas de réponse.
  function questionSemaine(enfant, foyer, maintenant) {
    if (!enfant || enfant.j7) return false;
    var c = creeLe(enfant, foyer, maintenant);
    return c !== null && joursEntre(c, maintenant) >= 7;
  }

  var api = { SEUIL: SEUIL, ordre: ordre, date: date, photo: photo, dernierJour: dernierJour, aRepondu: aRepondu, depuis: depuis, visiter: visiter,
    aDemander: aDemander, repondre: repondre, fermer: fermer, creeLe: creeLe, joursEntre: joursEntre, questionSemaine: questionSemaine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LudiRetours = api;
})(this);
