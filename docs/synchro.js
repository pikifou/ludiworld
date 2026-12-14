/* Ludiworld : fusionner le foyer de deux appareils, sans rien d'autre (testé dans tests/synchro.test.js).
   Réglages : le plus récent gagne, enfant par enfant. Statistiques : on garde le plus grand, jamais de somme,
   pour pouvoir refusionner autant de fois qu'on veut sans compter deux fois. */
(function (root) {
  'use strict';

  function copie(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function maxNombres(a, b) { return Math.max(Number(a) || 0, Number(b) || 0); }

  // Un objet { clé: valeur } fusionné clé par clé.
  function parCle(a, b, f) {
    var out = {};
    Object.keys(a || {}).forEach(function (k) { out[k] = a[k]; });
    Object.keys(b || {}).forEach(function (k) { out[k] = k in out ? f(out[k], b[k]) : b[k]; });
    return out;
  }
  function meilleurScore(a, b) {
    var bas = (a.better || b.better) === 'lower';
    return (bas ? b.value < a.value : b.value > a.value) ? b : a;
  }
  function plusGrandProgres(a, b) { return typeof a === 'number' && typeof b === 'number' ? Math.max(a, b) : a; }
  function notion(a, b) {
    var plusB = (b.ok || 0) + (b.ko || 0), plusA = (a.ok || 0) + (a.ko || 0);
    var serie = plusB > plusA ? b.streak : plusA > plusB ? a.streak : Math.max(a.streak || 0, b.streak || 0);
    return { ok: maxNombres(a.ok, b.ok), ko: maxNombres(a.ko, b.ko), streak: serie || 0 };
  }
  function notionDuJour(a, b) { return { ok: maxNombres(a.ok, b.ok), ko: maxNombres(a.ko, b.ko) }; }

  // La sauvegarde du jeu : la plus récente gagne, d'un bloc (jamais mélangée).
  function sauvegarde(a, b) {
    if (!a || a.at === undefined) return b; if (!b || b.at === undefined) return a;
    return Number(b.at) > Number(a.at) ? b : a;
  }
  // « Fini » ne s'enlève jamais, « complet » ne redescend jamais.
  function etat(a, b) {
    if (!a && !b) return null;
    a = a || {}; b = b || {};
    var out = { fini: !!(a.fini || b.fini) };
    if (a.complet != null || b.complet != null) out.complet = maxNombres(a.complet, b.complet);
    return out;
  }
  function fusionnerJeu(a, b) {
    var sv = sauvegarde(a.save, b.save);
    var out = Object.assign({}, a, b, {
      ms: maxNombres(a.ms, b.ms),
      sessions: maxNombres(a.sessions, b.sessions),
      kit: !!(a.kit || b.kit),
      days: parCle(a.days, b.days, maxNombres),
      scores: parCle(a.scores, b.scores, meilleurScore),
      progress: parCle(a.progress, b.progress, plusGrandProgres),
      skills: parCle(a.skills, b.skills, notion),
      skillDays: parCle(a.skillDays, b.skillDays, notionDuJour)
    });
    if (sv) out.save = sv; else delete out.save;
    var et = etat(a.etat, b.etat);
    if (et) out.etat = et; else delete out.etat;
    return out;
  }
  function plusRecent(a, b) { return (b.t || 0) > (a.t || 0) ? b : a; }
  function fusionnerEnfant(a, b) {
    var recent = (b.maj || 0) > (a.maj || 0) ? b : a;
    var out = Object.assign({}, recent, { maj: maxNombres(a.maj, b.maj), games: parCle(a.games, b.games, fusionnerJeu) });
    // Ce que dit l'enfant et les envies (Explorer) se fusionnent case par case : ce ne sont pas des réglages.
    ['avis', 'envies'].forEach(function (k) { if (a[k] || b[k]) out[k] = parCle(a[k], b[k], plusRecent); });
    // Les demandes de l'enfant ({ id: date }) se font côté enfant, sans toucher aux réglages : elles se fusionnent jeu par jeu.
    // Une demande traitée par un parent (installée ou « Pas maintenant ») est notée dans demandesVues ({ id: date de la demande }) :
    // elle ne revient pas d'un autre appareil. Une nouvelle demande, plus récente, revient.
    var vues = parCle(a.demandesVues, b.demandesVues, maxNombres);
    var demandes = parCle(a.demandes, b.demandes, maxNombres);
    Object.keys(demandes).forEach(function (id) { if (vues[id] >= demandes[id]) delete demandes[id]; });
    if (Object.keys(vues).length) out.demandesVues = vues; else delete out.demandesVues;
    if (Object.keys(demandes).length) out.demandes = demandes; else delete out.demandes;
    // La question à 7 jours (le jour de la réponse) : répondue sur un appareil, elle ne revient pas d'un autre.
    var j7 = [a.j7, b.j7].filter(function (x) { return typeof x === 'string'; }).sort().pop();
    if (j7) out.j7 = j7; else delete out.j7;
    return out;
  }

  function premiersPas(a, b) {
    if (!a && !b) return null;
    if (!a || !b) return copie(a || b);
    var out = {};
    var depuis = [a.depuis, b.depuis].filter(function (x) { return Number(x) > 0; });
    if (depuis.length) out.depuis = Math.min.apply(null, depuis);
    ['masque', 'parent'].forEach(function (k) { var v = maxNombres(a[k], b[k]); if (v) out[k] = v; });
    ['non', 'notes'].forEach(function (k) { var v = parCle(a[k], b[k], maxNombres); if (Object.keys(v).length) out[k] = v; });
    return out;
  }

  function fusionner(local, distant) {
    if (!local) return distant ? copie(distant) : null;
    if (!distant) return copie(local);
    var recent = (distant.maj || 0) > (local.maj || 0) ? distant : local;
    var out = Object.assign({}, copie(recent), { maj: maxNombres(local.maj, distant.maj) });

    var retires = parCle(local.retires, distant.retires, maxNombres);
    if (Object.keys(retires).length) out.retires = retires; else delete out.retires;

    // Deux maisons réunies (reunir) : un enfant de l'autre maison est devenu un enfant de celle-ci. Un appareil resté
    // sur l'ancien numéro le rapporte sous le nouveau, au lieu de faire revenir un deuxième enfant.
    var reunis = parCle(local.reunis, distant.reunis, function (a) { return a; });
    if (Object.keys(reunis).length) out.reunis = reunis; else delete out.reunis;
    function renumeroter(e) { return reunis[e.id] ? Object.assign({}, e, { id: reunis[e.id] }) : e; }

    // Les appareils reliés au compte ({ numéro tiré au hasard : première synchro }) : on les réunit, jamais de perte.
    var appareils = parCle(local.appareils, distant.appareils, function (a, b) { return Math.min(Number(a) || 0, Number(b) || 0) || maxNombres(a, b); });
    if (Object.keys(appareils).length) out.appareils = appareils; else delete out.appareils;
    // Les premiers pas : le départ le plus ancien, « Masquer » et « Pas pour moi » gardés d'où qu'ils viennent.
    var pp = premiersPas(local.premiersPas, distant.premiersPas);
    if (pp) out.premiersPas = pp; else delete out.premiersPas;

    var parId = {}, ordre = [];
    [(local.enfants || []).map(renumeroter), (distant.enfants || []).map(renumeroter)].forEach(function (liste) {
      liste.forEach(function (e) {
        if (parId[e.id]) parId[e.id] = fusionnerEnfant(parId[e.id], e);
        else { parId[e.id] = e; ordre.push(e.id); }
      });
    });
    out.enfants = ordre
      .filter(function (id) { return !(retires[id] >= (parId[id].maj || 0)); })
      .map(function (id) { return copie(parId[id]); });

    // Deux appareils ont retiré chacun un enfant différent : on ne laisse jamais un foyer vide, le plus récent reste.
    if (!out.enfants.length && ordre.length) {
      var dernier = ordre.reduce(function (a, b) { return (parId[b].maj || 0) > (parId[a].maj || 0) ? b : a; });
      out.enfants = [copie(parId[dernier])];
      if (out.retires) { delete out.retires[dernier]; if (!Object.keys(out.retires).length) delete out.retires; }
    }

    // Qui joue sur cet appareil ne regarde que cet appareil.
    var ici = reunis[local.actif] || local.actif;
    var actif = out.enfants.filter(function (e) { return e.id === ici; })[0];
    out.actif = actif ? actif.id : (out.enfants[0] ? out.enfants[0].id : null);
    return out;
  }

  // Un parent rejoint la maison d'un autre (Julien, 2026-12-06). « maison » : celle qui invite ; « mien » : ce que celui qui
  // rejoint avait déjà (son appareil et sa copie en ligne), ou null. « memes » : { numéro chez lui : numéro dans la maison }
  // pour les enfants qu'il a dits être les mêmes. La maison garde ses réglages, son code et les règles de ses enfants ;
  // un même enfant réunit ses parties, ses jeux finis, ce qu'il a dit et demandé, et les jeux installés des deux côtés ;
  // ses autres enfants arrivent tels quels. « maintenant » date la réunion pour qu'elle gagne sur les deux anciennes maisons.
  function reunir(maison, mien, memes, maintenant) {
    if (!maison) return mien ? copie(mien) : null;
    var out = copie(maison);
    if (!mien || !(mien.enfants || []).length) return out;
    memes = memes || {};
    var t = Math.max(Number(maintenant) || 0, (maison.maj || 0) + 1, (mien.maj || 0) + 1);
    var parId = {};
    out.enfants = out.enfants || [];
    out.enfants.forEach(function (e) { parId[e.id] = e; });
    var reunis = Object.assign({}, out.reunis || {});
    var retiresMien = mien.retires || {};
    (mien.enfants || []).forEach(function (c) {
      if (retiresMien[c.id] >= (c.maj || 0)) return;
      var cible = memes[c.id] && parId[memes[c.id]] ? parId[memes[c.id]] : null;
      if (cible) {
        // Les règles de la maison qui invite : son enfant passe pour le plus récent, le reste se réunit.
        var m = fusionnerEnfant(Object.assign({}, cible, { maj: Infinity }), Object.assign({}, c, { maj: 0 }));
        m.jeux = Object.assign({}, c.jeux || {}, cible.jeux || {});
        Object.keys(m.jeux).forEach(function (id) { if (m.jeuxRetires && m.jeuxRetires[id] && !(cible.jeux || {})[id]) delete m.jeux[id]; });
        m.maj = t;
        out.enfants[out.enfants.indexOf(cible)] = m;
        parId[cible.id] = m;
        if (c.id !== cible.id) reunis[c.id] = cible.id;
        return;
      }
      // Un autre enfant : il arrive. Deux maisons de l'ancien format ont chacune un « e1 » : le sien change de numéro.
      var n = c;
      if (parId[c.id]) {
        var id = c.id + 'r' + t.toString(36);
        n = Object.assign({}, c, { id: id });
      }
      n = copie(n); n.maj = t;
      out.enfants.push(n);
      parId[n.id] = n;
    });
    if (Object.keys(reunis).length) out.reunis = reunis;
    var retires = Object.assign({}, maison.retires || {});
    Object.keys(retiresMien).forEach(function (id) { if (!parId[id]) retires[id] = Math.max(retires[id] || 0, retiresMien[id]); });
    if (Object.keys(retires).length) out.retires = retires;
    out.maj = t;
    var ici = reunis[mien.actif] || mien.actif;
    out.actif = parId[ici] ? ici : (out.enfants[0] ? out.enfants[0].id : null);
    return out;
  }

  var api = { fusionner: fusionner, reunir: reunir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LudiSynchro = api;
})(this);
