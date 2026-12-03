// Le retour du parent (docs/retours.js) : les dernières parties, le pouce donné à un endroit ou à l'autre, la question à 7 jours.
const test = require('node:test');
const assert = require('node:assert');
const R = require('../docs/retours.js');

const MIN = 60000;
function jeu(jours) {
  const days = {}; let ms = 0;
  Object.keys(jours).forEach((k) => { days[k] = jours[k] * MIN; ms += jours[k] * MIN; });
  return { ms, days };
}

test('premier passage sans photo : les jeux joués aujourd\'hui, rien en dessous de 30 secondes', () => {
  const games = { pluie: jeu({ '2026-12-2': 20, '2026-12-3': 12 }), tour: jeu({ '2026-12-2': 6 }), bref: { ms: 20000, days: { '2026-12-3': 20000 } } };
  const r = R.visiter({}, games, '2026-12-3', 1);
  assert.deepStrictEqual(r.attente, [{ jeu: 'pluie', jour: '2026-12-3', ms: 12 * MIN }]);
  assert.deepStrictEqual(r.visite, { quand: 1, ms: { pluie: 32 * MIN, tour: 6 * MIN, bref: 20000 } });
});

test('ensuite : ce qui a été joué depuis la dernière visite, avec le jour et les minutes de la partie', () => {
  const games = { pluie: jeu({ '2026-12-3': 12 }), tour: jeu({ '2026-12-1': 6 }) };
  const r = R.visiter({}, games, '2026-12-3', 1);
  R.fermer(r);
  assert.deepStrictEqual(R.aDemander(r), []);
  // Le lendemain : Pluie de Cochons rejouée 8 min, la Tour 5 min.
  games.pluie.days['2026-12-4'] = 8 * MIN; games.pluie.ms += 8 * MIN;
  games.tour.days['2026-12-4'] = 5 * MIN; games.tour.ms += 5 * MIN;
  R.visiter(r, games, '2026-12-4', 2);
  assert.deepStrictEqual(R.aDemander(r), [{ jeu: 'pluie', jour: '2026-12-4', ms: 8 * MIN }, { jeu: 'tour', jour: '2026-12-4', ms: 5 * MIN }]);
});

test('une ligne sans réponse reste d\'une visite à l\'autre ; un jeu rejoué remplace sa ligne', () => {
  const games = { pluie: jeu({ '2026-12-3': 12 }), tour: jeu({ '2026-12-3': 6 }) };
  const r = R.visiter({}, games, '2026-12-3', 1);
  R.visiter(r, games, '2026-12-3', 2);
  assert.strictEqual(R.aDemander(r).length, 2, 'rien de neuf : les deux lignes attendent toujours');
  games.pluie.days['2026-12-4'] = 3 * MIN; games.pluie.ms += 3 * MIN;
  R.visiter(r, games, '2026-12-4', 3);
  assert.deepStrictEqual(R.aDemander(r), [{ jeu: 'pluie', jour: '2026-12-4', ms: 3 * MIN }, { jeu: 'tour', jour: '2026-12-3', ms: 6 * MIN }]);
});

test('une réponse fait partir la ligne, et ne se redemande pas pour la même partie', () => {
  const games = { pluie: jeu({ '2026-12-3': 12 }), tour: jeu({ '2026-12-3': 6 }) };
  const r = R.visiter({}, games, '2026-12-3', 1);
  R.repondre(r, 'pluie', '2026-12-3');
  assert.deepStrictEqual(R.aDemander(r).map((x) => x.jeu), ['tour']);
  // Le pouce donné sur l'écran du soir pour la Tour : la ligne côté parent s'en va aussi.
  r.pouces.tour = '2026-12-3';
  assert.deepStrictEqual(R.aDemander(r), []);
  assert.ok(R.aRepondu(r.pouces, 'tour', '2026-12-3'));
  assert.ok(!R.aRepondu(r.pouces, 'tour', '2026-12-4'), 'une partie d\'un autre jour se demande de nouveau');
});

test('répondu le soir avant la visite : la partie ne revient pas côté parent', () => {
  const games = { pluie: jeu({ '2026-12-3': 12 }) };
  const r = { pouces: { pluie: '2026-12-3' } };
  R.visiter(r, games, '2026-12-3', 1);
  assert.deepStrictEqual(R.aDemander(r), []);
});

test('les jours sans zéro devant se comparent par leur valeur (le 10 vient après le 9)', () => {
  const games = { pluie: jeu({ '2026-12-9': 4, '2026-12-10': 7 }) };
  assert.strictEqual(R.dernierJour(games.pluie), '2026-12-10');
  const r = R.visiter({ pouces: { pluie: '2026-12-9' } }, games, '2026-12-10', 1);
  assert.deepStrictEqual(R.aDemander(r), [{ jeu: 'pluie', jour: '2026-12-10', ms: 7 * MIN }], 'répondu le 9 : la partie du 10 se demande');
  R.repondre(r, 'pluie', '2026-12-10');
  assert.ok(R.aRepondu(r.pouces, 'pluie', '2026-12-9') && R.aRepondu(r.pouces, 'pluie', '2026-12-10'));
  assert.strictEqual(R.date('2026-12-9').getDate(), 9);
});

test('la question à 7 jours : à partir du 7e jour après la préparation pour cet enfant, jusqu\'à la réponse', () => {
  const prep = new Date(2026, 11, 1, 18, 0).getTime();
  const foyer = { cree: prep, enfants: [{ id: 'e1', enfant: { nom: 'Malo' } }] };
  const e = foyer.enfants[0];
  assert.strictEqual(R.creeLe(e, foyer), prep, 'le premier enfant : la date de la préparation');
  assert.ok(!R.questionSemaine(e, foyer, new Date(2026, 11, 7, 23, 0).getTime()), 'le 6e jour : pas encore');
  assert.ok(R.questionSemaine(e, foyer, new Date(2026, 11, 8, 7, 0).getTime()), 'le 7e jour : oui');
  e.j7 = '2026-12-8';
  assert.ok(!R.questionSemaine(e, foyer, new Date(2026, 11, 20).getTime()), 'répondue : plus jamais');
});

test('un enfant ajouté plus tard compte depuis son arrivée', () => {
  const ajout = new Date(2026, 11, 5, 10).getTime();
  const foyer = { cree: new Date(2026, 10, 1).getTime(), enfants: [{ id: 'e1' }, { id: 'e' + ajout.toString(36) }] };
  const e2 = foyer.enfants[1];
  assert.strictEqual(R.creeLe(e2, foyer, ajout + 1), ajout, 'l\'heure tirée de son id');
  assert.ok(R.questionSemaine(foyer.enfants[0], foyer, new Date(2026, 11, 8).getTime()));
  assert.ok(!R.questionSemaine(e2, foyer, new Date(2026, 11, 8).getTime()));
  assert.strictEqual(R.creeLe({ id: 'e9', cree: 1234 }, foyer), 1234, 'enfant.cree d\'abord');
  assert.strictEqual(R.creeLe({ id: 'x' }, { cree: 0, enfants: [] }), null, 'sans date connue : on ne demande pas');
});
