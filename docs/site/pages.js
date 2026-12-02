/* Ludiworld : les pages statiques (une page par jeu, par fiche de « Ludiworld aime bien », les conseils), écrites par tools/pages.js.
   Chacune existe en français et en anglais, à deux adresses. Ce petit script se charge AVANT site/site.js :
   - la barre et le pied prennent la langue de la page (site.js lit la langue au chargement), sans changer pour de bon
     la langue choisie sur cet appareil (elle est remise juste après) ;
   - FR / EN dans la barre mène à la même page dans l'autre langue (data-autre sur le body).
   Sans JavaScript, la page se lit telle quelle : sa barre et son pied sont écrits dans le HTML. */
(function () {
  'use strict';
  var CLE = 'ludiworld.lang';
  var page = document.documentElement.lang === 'en' ? 'en' : 'fr';
  var avant = null, change = false;
  try {
    avant = localStorage.getItem(CLE);
    if (avant !== page) { localStorage.setItem(CLE, page); change = true; }
  } catch (e) { /* stockage fermé : site.js suivra la langue du navigateur */ }

  document.addEventListener('DOMContentLoaded', function () {
    var autre = document.body.getAttribute('data-autre');
    if (window.LudiSite && autre) {
      LudiSite.surLangue(function () {
        if (LudiSite.langue() !== page) location.href = autre;
      });
    }
    // site.js a lu la langue : on remet celle de l'appareil (un clic sur FR / EN, lui, l'enregistre comme d'habitude).
    setTimeout(function () {
      if (!change) return;
      try {
        if (localStorage.getItem(CLE) !== page) return;
        if (avant === null) localStorage.removeItem(CLE); else localStorage.setItem(CLE, avant);
      } catch (e) { /* rien */ }
    }, 0);
  });
})();
