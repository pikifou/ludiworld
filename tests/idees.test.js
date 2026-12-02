// Vos idées (lot 3) : les appels du client Supabase (docs/site/nuage.js). Les règles de la base sont vérifiées par supabase/verifier.mjs.
const test = require('node:test');
const assert = require('node:assert');
const { creer } = require('../docs/site/nuage.js');

const URL_ = 'https://faux.supabase.test';
const ID = '20000000-0000-4000-8000-000000000001';

function memoire() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
}
function serveur(reponses) {
  const appels = [];
  const f = async (url, o) => {
    appels.push({ url, methode: (o && o.method) || 'GET', corps: o && o.body ? JSON.parse(o.body) : null, entetes: (o && o.headers) || {} });
    const r = reponses.shift();
    if (r instanceof Error) throw r;
    if (!r) throw new Error('appel inattendu : ' + url);
    return { ok: r.status < 300, status: r.status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) };
  };
  f.appels = appels;
  return f;
}
function client(reponses, connecte) {
  const fetch = serveur(reponses), stockage = memoire();
  if (connecte) stockage.setItem('ludiworld.session', JSON.stringify({ jeton: 'jeton', renouveau: 'r', expire: 9e15, id: 'u1', email: 'a@exemple.test' }));
  return { n: creer({ url: URL_, cle: 'cle-publique', fetch, stockage, maintenant: () => 1000000 }), fetch };
}

test('les idées et les sondages se lisent sans jeton, même connecté', async () => {
  const c = client([{ status: 200, body: { idees: [{ id: ID, parents: 2, exemples: ['sofia'] }], profils: [{ id: 'sofia' }] } }, { status: 200, body: [{ id: ID }] }], true);
  const r = await c.n.ideesPubliques();
  assert.strictEqual(r.idees[0].parents, 2);
  assert.strictEqual(r.profils[0].id, 'sofia');
  await c.n.sondagesPublics();
  assert.strictEqual(c.fetch.appels[0].url, URL_ + '/rest/v1/rpc/idees_publiques');
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/rest/v1/rpc/sondages_publics');
  assert.ok(c.fetch.appels.every((a) => !a.entetes.Authorization), 'aucun jeton : la lecture publique ne dit pas qui lit');
});

test('une réponse vide ou étrange donne des listes vides', async () => {
  const c = client([{ status: 200, body: null }, { status: 200, body: { x: 1 } }]);
  assert.deepStrictEqual(await c.n.ideesPubliques(), { idees: [], profils: [] });
  assert.deepStrictEqual(await c.n.sondagesPublics(), []);
});

test('sans base configurée ou hors ligne : un code qu\'on peut dire', async () => {
  const sans = creer({ url: '', cle: '', fetch: serveur([]), stockage: memoire() });
  await assert.rejects(sans.ideesPubliques(), (e) => e.code === 'inactif');
  const c = client([new TypeError('Failed to fetch')]);
  await assert.rejects(c.n.ideesPubliques(), (e) => e.code === 'reseau');
});

test('proposer : une phrase nettoyée, une tranche d\'âge ou rien, la langue', async () => {
  const c = client([{ status: 200, body: ID }, { status: 200, body: ID }], true);
  assert.strictEqual(await c.n.proposerIdee({ texte: '  Un jeu sur   les volcans ', age: '6-7', langue: 'fr' }), ID);
  assert.deepStrictEqual(c.fetch.appels[0].corps, { p_texte: 'Un jeu sur les volcans', p_age: '6-7', p_langue: 'fr' });
  assert.strictEqual(c.fetch.appels[0].entetes.Authorization, 'Bearer jeton');
  await c.n.proposerIdee({ texte: 'Un jeu sur les marées', age: 'Léo, 7 ans', langue: 'de' });
  assert.deepStrictEqual(c.fetch.appels[1].corps, { p_texte: 'Un jeu sur les marées', p_age: null, p_langue: 'fr' }, 'jamais autre chose qu\'une tranche');
});

test('proposer : trop court ou trop long, refusé sans appel', async () => {
  const c = client([], true);
  await assert.rejects(c.n.proposerIdee({ texte: 'Volcan' }), (e) => e.code === 'texte');
  await assert.rejects(c.n.proposerIdee({ texte: 'a'.repeat(201) }), (e) => e.code === 'texte');
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('« Moi aussi », le retirer, répondre à un sondage', async () => {
  const c = client([{ status: 200, body: 3 }, { status: 200, body: 2 }, { status: 204 }, { status: 204 }], true);
  assert.strictEqual(await c.n.moiAussi(ID), 3);
  assert.strictEqual(await c.n.moiAussi(ID, false), 2);
  assert.deepStrictEqual(c.fetch.appels.map((a) => a.corps), [{ p_idee: ID, p_oui: true }, { p_idee: ID, p_oui: false }]);
  await c.n.repondreSondage(ID, 'c2');
  assert.deepStrictEqual(c.fetch.appels[2].corps, { p_sondage: ID, p_choix: 'c2' });
  await c.n.retirerIdee(ID);
  assert.strictEqual(c.fetch.appels[3].url, URL_ + '/rest/v1/idees?id=eq.' + ID);
  assert.strictEqual(c.fetch.appels[3].methode, 'DELETE');
});

test('un identifiant qui n\'en est pas un ne part pas dans l\'adresse', async () => {
  const c = client([], true);
  await assert.rejects(c.n.moiAussi('1 or 1=1'), (e) => e.code === 'idee');
  await assert.rejects(c.n.retirerIdee('x&compte_id=neq.0'), (e) => e.code === 'idee');
  await assert.rejects(c.n.repondreSondage(ID, 'c1;drop'), (e) => e.code === 'choix');
  await assert.rejects(c.n.repondreSondage('pas-un-id', 'c1'), (e) => e.code === 'sondage');
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('ce que j\'ai fait ici : mes idées, mes « Moi aussi », mes réponses ; sans compte, rien et aucun appel', async () => {
  const c = client([
    { status: 200, body: [{ id: ID, etat: 'a-relire' }] },
    { status: 200, body: [{ idee_id: ID }] },
    { status: 200, body: [{ sondage_id: 's1', choix: 'c1' }] }
  ], true);
  const m = await c.n.mesIdees();
  assert.strictEqual(m.idees[0].etat, 'a-relire');
  assert.deepStrictEqual(m.voix, [ID]);
  assert.deepStrictEqual(m.reponses, { s1: 'c1' });
  assert.ok(c.fetch.appels[0].url.startsWith(URL_ + '/rest/v1/idees?select='));
  const sans = client([]);
  assert.deepStrictEqual(await sans.n.mesIdees(), { idees: [], voix: [], reponses: {} });
  assert.strictEqual(sans.fetch.appels.length, 0);
});
