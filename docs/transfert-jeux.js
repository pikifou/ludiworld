// Le transfert des sauvegardes des jeux (Julien, 2026-12-14) : les jeux passent de pikifou.github.io à jeux.ludiworld.app,
// et le navigateur range la mémoire d'un jeu par adresse. L'appli charge cette page cachée deux fois :
//  - #lire, sur l'ancienne adresse : elle envoie à l'appli ce que les jeux y ont gardé (localStorage) ;
//  - #ecrire, sur la nouvelle : elle reçoit ces données et les range, sans jamais écraser ce qui y est déjà.
// Seule l'appli de Ludiworld peut lui parler : l'origine de la page qui la contient est vérifiée dans les deux sens.
(function () {
  'use strict';
  var PERMISES = ['https://ludiworld.app', 'https://pikifou.github.io'];
  var LOCALE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  if (window.parent === window) return;
  var parent = null;
  try { var ao = location.ancestorOrigins; if (ao && ao.length) parent = ao[0]; } catch (e) { /* rien */ }
  if (!parent && document.referrer) { try { parent = new URL(document.referrer).origin; } catch (e) { /* rien */ } }
  if (!parent || (PERMISES.indexOf(parent) < 0 && !LOCALE.test(parent))) return;
  // Ce qui appartient à l'appli elle-même (l'ancienne adresse de Ludiworld) ne part pas : seulement la mémoire des jeux.
  function aLAppli(cle) { return /^ludiworld\./.test(cle); }

  if (location.hash === '#lire') {
    var cles = {}, n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && !aLAppli(k)) { cles[k] = localStorage.getItem(k); n++; }
      }
    } catch (e) { /* stockage refusé : rien à envoyer */ }
    window.parent.postMessage({ type: 'ludi:transfert-lu', cles: cles, n: n }, parent);
  } else if (location.hash === '#ecrire') {
    window.addEventListener('message', function (e) {
      if (e.source !== window.parent || e.origin !== parent || !e.data || e.data.type !== 'ludi:transfert-ecrire') return;
      var cles = e.data.cles || {}, ranges = 0, gardes = 0;
      Object.keys(cles).forEach(function (k) {
        if (aLAppli(k) || typeof cles[k] !== 'string') return;
        try {
          if (localStorage.getItem(k) === null) { localStorage.setItem(k, cles[k]); ranges++; } else gardes++;
        } catch (err) { /* plein : tant pis pour cette clé */ }
      });
      window.parent.postMessage({ type: 'ludi:transfert-ecrit', ranges: ranges, gardes: gardes }, parent);
    });
    window.parent.postMessage({ type: 'ludi:transfert-pret' }, parent);
  }
})();
