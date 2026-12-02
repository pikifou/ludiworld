// La voix du navigateur (speechSynthesis), branchée sur le moteur vocal d'Android.
// L'appli Android l'injecte au début de chaque page de ludiworld.app et des jeux (cadres compris) :
// le moteur web embarqué dans une appli Android ne sait pas parler tout seul. Les jeux n'ont rien à changer.
// Le pont natif s'appelle LudiVoixNatif (VoixPlugin.java). Sur iPhone, rien de tout ça : la voix existe déjà.
(function () {
  var natif = window.LudiVoixNatif;
  if (!natif || window.__ludiVoix) return;
  window.__ludiVoix = true;

  var attente = {};
  var voix = [];
  var compteur = 0;
  var prefixe = Math.random().toString(36).slice(2, 8);

  function envoyer(objet) {
    try { natif.postMessage(JSON.stringify(objet)); } catch (e) { /* le pont a disparu : on se tait */ }
  }
  function evenement(type, cible, extra) {
    var e = { type: type, target: cible, utterance: cible, charIndex: 0, elapsedTime: 0 };
    if (extra) for (var k in extra) e[k] = extra[k];
    return e;
  }
  function lancer(cible, type, e) {
    var f = cible['on' + type];
    if (typeof f === 'function') { try { f.call(cible, e); } catch (x) { setTimeout(function () { throw x; }); } }
    (cible._ecoute[type] || []).slice().forEach(function (g) {
      try { g.call(cible, e); } catch (x) { setTimeout(function () { throw x; }); }
    });
  }
  function ecouter(type, f) { (this._ecoute[type] = this._ecoute[type] || []).push(f); }
  function nePlusEcouter(type, f) {
    var l = this._ecoute[type] || [];
    var i = l.indexOf(f);
    if (i >= 0) l.splice(i, 1);
  }

  function Phrase(texte) {
    this.text = texte == null ? '' : String(texte);
    this.lang = '';
    this.rate = 1;
    this.pitch = 1;
    this.volume = 1;
    this.voice = null;
    this.onstart = this.onend = this.onerror = this.onpause = this.onresume = this.onboundary = this.onmark = null;
    this._ecoute = {};
  }
  Phrase.prototype.addEventListener = ecouter;
  Phrase.prototype.removeEventListener = nePlusEcouter;

  var synthese = {
    speaking: false,
    pending: false,
    paused: false,
    onvoiceschanged: null,
    _ecoute: {},
    addEventListener: ecouter,
    removeEventListener: nePlusEcouter,
    getVoices: function () { return voix.slice(); },
    speak: function (phrase) {
      if (!phrase) return;
      var id = prefixe + '-' + (++compteur);
      attente[id] = phrase;
      synthese.pending = true;
      envoyer({
        t: 'parler',
        id: id,
        texte: String(phrase.text || ''),
        lang: (phrase.voice && phrase.voice.lang) || phrase.lang || document.documentElement.lang || navigator.language || '',
        voix: (phrase.voice && phrase.voice.voiceURI) || '',
        rate: +phrase.rate || 1,
        pitch: +phrase.pitch || 1,
        volume: phrase.volume == null ? 1 : +phrase.volume
      });
    },
    cancel: function () {
      var ids = Object.keys(attente);
      if (!ids.length) return;
      envoyer({ t: 'taire', ids: ids });
      ids.forEach(function (id) {
        var p = attente[id];
        delete attente[id];
        lancer(p, 'error', evenement('error', p, { error: 'interrupted' }));
      });
      synthese.speaking = false;
      synthese.pending = false;
    },
    pause: function () {},
    resume: function () {}
  };

  natif.onmessage = function (message) {
    var m;
    try { m = JSON.parse(message.data); } catch (e) { return; }
    if (m.t === 'voix') {
      voix = (m.liste || []).map(function (v) {
        return { name: v.nom, lang: v.lang, voiceURI: v.nom, localService: true, 'default': !!v.defaut };
      });
      lancer(synthese, 'voiceschanged', { type: 'voiceschanged', target: synthese });
      return;
    }
    var p = attente[m.id];
    if (!p) return;
    if (m.t === 'debut') {
      synthese.speaking = true;
      synthese.pending = Object.keys(attente).length > 1;
      lancer(p, 'start', evenement('start', p));
      return;
    }
    delete attente[m.id];
    synthese.speaking = Object.keys(attente).length > 0;
    synthese.pending = Object.keys(attente).length > 1;
    if (m.t === 'fin') lancer(p, 'end', evenement('end', p));
    else lancer(p, 'error', evenement('error', p, { error: 'synthesis-failed' }));
  };

  try {
    Object.defineProperty(window, 'speechSynthesis', { value: synthese, configurable: true, writable: true });
  } catch (e) {
    window.speechSynthesis = synthese;
  }
  window.SpeechSynthesisUtterance = Phrase;
  envoyer({ t: 'voix' });
})();
