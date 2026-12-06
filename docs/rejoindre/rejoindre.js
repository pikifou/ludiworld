/* Ludiworld, le lien d'invitation d'un autre parent (Julien, 2026-12-06).
   Le code est après le # : il ne part jamais vers le serveur. Dans l'appli du store, on va tout de suite à la page du
   compte ; dans un navigateur, on montre le code pour le taper dans l'appli, ou on continue ici. */
(function () {
  'use strict';
  var brut = decodeURIComponent(location.hash.replace(/^#/, '')).trim();
  var long = /^[0-9a-f]{32}$/.test(brut);
  var court = brut.toUpperCase().replace(/[\s-]/g, '');
  var code = long ? brut : (/^[A-HJ-NP-Z2-9]{6}$/.test(court) ? court : null);
  var vers = '../compte/#rejoindre' + (code ? '=' + code : '');
  var c = window.Capacitor;
  if (c && c.isNativePlatform && c.isNativePlatform()) { location.replace(vers); return; }
  document.getElementById('inv-ici').href = vers;
  var montre = document.getElementById('inv-code');
  if (!code) { document.getElementById('inv-sans').hidden = false; montre.hidden = true; return; }
  montre.textContent = long ? '' : code.slice(0, 3) + ' ' + code.slice(3);
  montre.hidden = long;
})();
