const test = require('node:test');
const assert = require('node:assert');
const { creer } = require('../docs/site/nuage.js');

const URL_ = 'https://faux.supabase.test';

function memoire() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, m };
}
// Un faux serveur : une liste de réponses à servir dans l'ordre ; garde les appels pour les vérifier.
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
function client(reponses, extra) {
  const fetch = serveur(reponses), stockage = memoire();
  return Object.assign({ n: creer(Object.assign({ url: URL_, cle: 'cle-publique', fetch, stockage, maintenant: () => 1000000 }, extra)), fetch, stockage });
}
const SESSION = { access_token: 'jeton', refresh_token: 'renouveau', expires_in: 3600, user: { id: 'u1', email: 'a@exemple.test' } };

test('sans adresse configurée, le nuage est inactif et refuse sans appeler le réseau', async () => {
  const c = client([], { url: '', cle: '' });
  assert.strictEqual(c.n.actif(), false);
  await assert.rejects(c.n.connecter('a@b.c', 'motdepasse'), (e) => e.code === 'inactif');
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('connexion : la session est gardée, la clé publique et le jeton partent dans les en-têtes', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: { ok: true } }]);
  await c.n.connecter('a@exemple.test', 'motdepasse');
  assert.strictEqual(c.fetch.appels[0].url, URL_ + '/auth/v1/token?grant_type=password');
  assert.strictEqual(c.fetch.appels[0].entetes.apikey, 'cle-publique');
  assert.strictEqual(c.fetch.appels[0].entetes.Authorization, undefined, 'la clé publique ne sert pas de jeton');
  assert.strictEqual(c.n.connecte(), true);
  assert.strictEqual(c.n.email(), 'a@exemple.test');
  await c.n.rpc('est_admin');
  assert.strictEqual(c.fetch.appels[1].entetes.Authorization, 'Bearer jeton');
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/rest/v1/rpc/est_admin');
});

test('les erreurs de connexion deviennent des codes qu\'on peut traduire', async () => {
  const cas = [
    [{ status: 400, body: { error_code: 'invalid_credentials', msg: 'x' } }, 'identifiants'],
    [{ status: 400, body: { error: 'invalid_grant', error_description: 'x' } }, 'identifiants'],
    [{ status: 400, body: { error_code: 'email_not_confirmed' } }, 'non_confirme'],
    [{ status: 422, body: { error_code: 'weak_password' } }, 'mot_de_passe_faible'],
    [{ status: 429, body: { error_code: 'over_email_send_rate_limit' } }, 'trop_de_demandes'],
    [{ status: 500, body: {} }, 'inconnu'],
    [new TypeError('Failed to fetch'), 'reseau']
  ];
  for (const [rep, code] of cas) {
    const c = client([rep]);
    await assert.rejects(c.n.connecter('a@b.c', 'motdepasse'), (e) => e.code === code, code);
    assert.strictEqual(c.n.connecte(), false);
  }
});

test('inscription : préférences et réponse au questionnaire passent par les métadonnées, et le retour par redirect_to', async () => {
  const c = client([{ status: 200, body: { id: 'u1', email: 'a@exemple.test' } }]);
  const r = await c.n.inscrire({ email: 'a@exemple.test', motDePasse: 'motdepasse', langue: 'fr', nouvelles: true, envieId: 'e-1', retour: 'https://site/compte/' });
  const appel = c.fetch.appels[0];
  assert.strictEqual(appel.url, URL_ + '/auth/v1/signup?redirect_to=' + encodeURIComponent('https://site/compte/'));
  assert.deepStrictEqual(appel.corps.data, { langue: 'fr', synchro: true, nouvelles: 'true', envie_id: 'e-1' });
  assert.strictEqual(r.aConfirmer, true, 'aucune session : il faut confirmer l\'adresse');
  assert.strictEqual(c.n.connecte(), false);
});

test('inscription quand la confirmation est coupée : déjà connecté', async () => {
  const c = client([{ status: 200, body: SESSION }]);
  const r = await c.n.inscrire({ email: 'a@exemple.test', motDePasse: 'motdepasse', langue: 'fr', retour: 'x' });
  assert.strictEqual(r.aConfirmer, false);
  assert.strictEqual(c.n.connecte(), true);
});

test('jeton expiré : on le renouvelle avant l\'appel', async () => {
  let t = 1000000;
  const fetch = serveur([
    { status: 200, body: SESSION },
    { status: 200, body: Object.assign({}, SESSION, { access_token: 'jeton2', refresh_token: 'renouveau2' }) },
    { status: 200, body: true }
  ]);
  const n = creer({ url: URL_, cle: 'k', fetch, stockage: memoire(), maintenant: () => t });
  await n.connecter('a@exemple.test', 'x');
  t += 3600 * 1000;
  await n.rpc('est_admin');
  assert.strictEqual(fetch.appels[1].url, URL_ + '/auth/v1/token?grant_type=refresh_token');
  assert.strictEqual(fetch.appels[1].corps.refresh_token, 'renouveau');
  assert.strictEqual(fetch.appels[2].entetes.Authorization, 'Bearer jeton2');
});

test('renouvellement refusé : session effacée ; sans réseau : session gardée', async () => {
  let t = 1000000;
  const refuse = serveur([{ status: 200, body: SESSION }, { status: 400, body: { error_code: 'refresh_token_not_found' } }]);
  const a = creer({ url: URL_, cle: 'k', fetch: refuse, stockage: memoire(), maintenant: () => t });
  await a.connecter('a@exemple.test', 'x');
  t += 3600 * 1000;
  await assert.rejects(a.rpc('est_admin'), (e) => e.code === 'session');
  assert.strictEqual(a.connecte(), false);

  t = 1000000;
  const coupe = serveur([{ status: 200, body: SESSION }, new TypeError('Failed to fetch')]);
  const b = creer({ url: URL_, cle: 'k', fetch: coupe, stockage: memoire(), maintenant: () => t });
  await b.connecter('a@exemple.test', 'x');
  t += 3600 * 1000;
  await assert.rejects(b.rpc('est_admin'), (e) => e.code === 'reseau');
  assert.strictEqual(b.connecte(), true);
});

test('retour d\'un e-mail : le jeton de l\'adresse devient une session', () => {
  const c = client([]);
  const jwt = 'x.' + Buffer.from(JSON.stringify({ sub: 'u1', email: 'a@exemple.test' })).toString('base64url') + '.y';
  const r = c.n.lireRetour('#access_token=' + jwt + '&refresh_token=rr&expires_in=3600&type=signup');
  assert.deepStrictEqual(r, { type: 'signup' });
  assert.strictEqual(c.n.connecte(), true);
  assert.strictEqual(c.n.email(), 'a@exemple.test');
  assert.deepStrictEqual(c.n.lireRetour('#type=recovery&access_token=' + jwt + '&refresh_token=rr&expires_in=3600'), { type: 'recovery' });
});

test('retour d\'un e-mail : lien périmé, ou adresse qui n\'en est pas un', () => {
  const c = client([]);
  assert.deepStrictEqual(c.n.lireRetour('#error=access_denied&error_code=otp_expired&error_description=x'), { erreur: 'otp_expired' });
  assert.strictEqual(c.n.connecte(), false);
  assert.strictEqual(c.n.lireRetour('#essayer'), null);
  assert.strictEqual(c.n.lireRetour(''), null);
});

test('un lien reçu ne remplace jamais le compte déjà ouvert', async () => {
  const c = client([{ status: 200, body: SESSION }]);
  await c.n.connecter('a@exemple.test', 'x');
  const jwtAutre = 'x.' + Buffer.from(JSON.stringify({ sub: 'attaquant', email: 'pirate@exemple.test' })).toString('base64url') + '.y';
  assert.deepStrictEqual(c.n.lireRetour('#access_token=' + jwtAutre + '&refresh_token=rr&expires_in=3600&type=signup'), { erreur: 'autre_compte' });
  assert.strictEqual(c.n.email(), 'a@exemple.test');
  const jwtMoi = 'x.' + Buffer.from(JSON.stringify({ sub: 'u1', email: 'a@exemple.test' })).toString('base64url') + '.y';
  assert.deepStrictEqual(c.n.lireRetour('#access_token=' + jwtMoi + '&refresh_token=rr&expires_in=3600&type=recovery'), { type: 'recovery' });
});

test('un lien reçu ne relie pas l\'appareil, même si le compte a une copie en ligne', () => {
  const c = client([]);
  const jwt = 'x.' + Buffer.from(JSON.stringify({ sub: 'u1', email: 'a@exemple.test' })).toString('base64url') + '.y';
  c.n.lireRetour('#access_token=' + jwt + '&refresh_token=rr&expires_in=3600&type=signup');
  assert.strictEqual(c.n.synchroLocale(), false);
});

test('serveur en panne ou en pause : la session reste', async () => {
  for (const status of [500, 503, 540, 429]) {
    let t = 1000000;
    const f = serveur([{ status: 200, body: SESSION }, { status, body: {} }]);
    const n = creer({ url: URL_, cle: 'k', fetch: f, stockage: memoire(), maintenant: () => t });
    await n.connecter('a@exemple.test', 'x');
    t += 3600 * 1000;
    await assert.rejects(n.rpc('est_admin'));
    assert.strictEqual(n.connecte(), true, String(status));
  }
});

test('déconnexion : seulement sur cet appareil', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 204 }]);
  await c.n.connecter('a@exemple.test', 'x');
  await c.n.deconnecter();
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/auth/v1/logout?scope=local');
});

test('déconnexion : la session part, même sans réseau', async () => {
  const c = client([{ status: 200, body: SESSION }, new TypeError('Failed to fetch')]);
  await c.n.connecter('a@exemple.test', 'x');
  await c.n.deconnecter();
  assert.strictEqual(c.n.connecte(), false);
});

const f = (o) => Object.assign({ pin: 'p', maj: 1, actif: 'e1', enfants: [] }, o);

test('mot de passe : la liaison automatique attend le contrôle parent, puis retrouve le foyer', async () => {
  const etat = f({ pin: 'parent' });
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [{ synchro: true }] }, { status: 200, body: [{ etat, version: 1 }] }]);
  await c.n.connecter('a@exemple.test', 'x');
  assert.strictEqual(c.n.liaisonDemandee(), true);
  assert.strictEqual(c.n.synchroLocale(), false);
  assert.strictEqual(c.fetch.appels.length, 1, 'la connexion seule ne fait partir aucun foyer');
  assert.deepStrictEqual(await c.n.lierAppareil(null), etat);
  assert.strictEqual(c.n.synchroLocale(), true);
  assert.strictEqual(c.n.liaisonDemandee(), false);
});

test('une désactivation du compte est respectée sur un nouvel appareil et sur un appareil déjà relié', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [{ synchro: false }] }, { status: 200, body: [{ synchro: false }] }]);
  await c.n.connecter('a@exemple.test', 'x');
  assert.strictEqual(await c.n.lierAppareil(f()), null);
  assert.strictEqual(c.n.synchroLocale(), false);
  c.n.poserSynchroLocale(true);
  assert.strictEqual(await c.n.lierAppareil(f()), null);
  assert.strictEqual(c.n.synchroLocale(), false);
  assert.strictEqual(c.fetch.appels.length, 3, 'aucune lecture ni écriture du foyer');
});

test('confirmation : seule une inscription faite ici peut autoriser la liaison du même compte', async () => {
  const c = client([{ status: 200, body: { id: 'u1' } }]);
  await c.n.inscrire({ email: 'a@exemple.test', motDePasse: 'x' });
  const jwt = id => 'x.' + Buffer.from(JSON.stringify({ sub: id })).toString('base64url') + '.y';
  c.n.lireRetour('#access_token=' + jwt('autre') + '&expires_in=3600&type=signup');
  assert.strictEqual(c.n.liaisonDemandee(), false);
  assert.strictEqual(await c.n.lierAppareil(f()), null);
  assert.strictEqual(c.fetch.appels.length, 1, 'un lien d\'un autre compte ne fait rien partir');
  c.stockage.removeItem('ludiworld.session');
  c.n.lireRetour('#access_token=' + jwt('u1') + '&expires_in=3600&type=signup');
  assert.strictEqual(c.n.liaisonDemandee(), true);
});

test('une liaison hors ligne reste en attente pour la prochaine tentative', async () => {
  const c = client([{ status: 200, body: SESSION }, new TypeError('Failed to fetch'), { status: 200, body: [{ synchro: true }] }, { status: 200, body: [] }, { status: 200, body: 1 }]);
  await c.n.connecter('a@exemple.test', 'x');
  await assert.rejects(c.n.lierAppareil(f()));
  assert.strictEqual(c.n.liaisonDemandee(), true);
  assert.strictEqual(c.n.synchroLocale(), false);
  await c.n.lierAppareil(f());
  assert.strictEqual(c.n.synchroLocale(), true);
});

test('réactiver depuis un autre appareil reprend la synchro sans refaire la liaison', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [{ synchro: false }] }, { status: 200, body: [{ synchro: true }] }, { status: 200, body: [] }, { status: 200, body: 1 }]);
  await c.n.connecter('a@exemple.test', 'x');
  await c.n.lierAppareil(f());
  assert.strictEqual(c.n.synchroLocale(), false);
  assert.strictEqual(c.n.appareilAutorise(), true, 'le choix du compte ne fait pas oublier cet appareil');
  await c.n.lierAppareil(f());
  assert.strictEqual(c.n.synchroLocale(), true);
});

test('synchro : rien en ligne, on envoie le foyer (version 0) et on retient la version', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [] }, { status: 200, body: 1 }]);
  await c.n.connecter('a@exemple.test', 'x');
  const m = await c.n.synchroniser(f({ pin: 'local' }));
  assert.strictEqual(m.pin, 'local');
  const envoi = c.fetch.appels[2];
  assert.strictEqual(envoi.url, URL_ + '/rest/v1/rpc/pousser_foyer');
  assert.strictEqual(envoi.corps.p_version, 0);
  assert.strictEqual(envoi.corps.p_etat.pin, 'local');
});

test('synchro : déjà à jour, on n\'écrit pas', async () => {
  const etat = f({ pin: 'pareil' });
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [{ etat, version: 4 }] }]);
  await c.n.connecter('a@exemple.test', 'x');
  await c.n.synchroniser(JSON.parse(JSON.stringify(etat)));
  assert.strictEqual(c.fetch.appels.length, 2);
});

test('synchro : un autre appareil a écrit entre-temps, on relit et on refusionne', async () => {
  const c = client([
    { status: 200, body: SESSION },
    { status: 200, body: [{ etat: f({ maj: 1, enfants: [{ id: 'e1', maj: 1, games: {} }] }), version: 4 }] },
    { status: 200, body: null },
    { status: 200, body: [{ etat: f({ maj: 1, enfants: [{ id: 'e1', maj: 1, games: {} }, { id: 'e2', maj: 1, games: {} }] }), version: 5 }] },
    { status: 200, body: 6 }
  ]);
  await c.n.connecter('a@exemple.test', 'x');
  const m = await c.n.synchroniser(f({ maj: 9, pin: 'neuf', enfants: [{ id: 'e1', maj: 1, games: {} }] }));
  assert.deepStrictEqual(m.enfants.map(e => e.id), ['e1', 'e2']);
  assert.strictEqual(c.fetch.appels[4].corps.p_version, 5);
  assert.strictEqual(c.fetch.appels[4].corps.p_etat.pin, 'neuf');
});

test('synchro : le lien de l\'appareil porte le nom du compte', async () => {
  const autre = Object.assign({}, SESSION, { user: { id: 'u2', email: 'b@exemple.test' } });
  const c = client([{ status: 200, body: SESSION }, new TypeError('Failed to fetch'), { status: 200, body: autre }]);
  await c.n.connecter('a@exemple.test', 'x');
  c.n.poserSynchroLocale(true);
  assert.strictEqual(c.n.synchroLocale(), true);
  await c.n.deconnecter();
  assert.strictEqual(c.n.synchroLocale(), false);
  await c.n.connecter('b@exemple.test', 'x');
  assert.strictEqual(c.n.synchroLocale(), false, 'un autre compte n\'hérite pas du lien');
});

test('code oublié : le mot de passe du compte ouvert est vérifié par l\'appel de la connexion, rien d\'autre ne change', async () => {
  const autre = Object.assign({}, SESSION, { access_token: 'jeton-verif', user: { id: 'u1', email: 'a@exemple.test' } });
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: autre }, { status: 204 }]);
  await c.n.connecter('a@exemple.test', 'x');
  const avant = JSON.stringify(c.stockage.m);
  assert.strictEqual(await c.n.verifierMotDePasse('bon'), true);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/auth/v1/token?grant_type=password');
  assert.deepStrictEqual(c.fetch.appels[1].corps, { email: 'a@exemple.test', password: 'bon' });
  assert.strictEqual(c.fetch.appels[2].url, URL_ + '/auth/v1/logout?scope=local', 'la session de la vérification est refermée');
  assert.strictEqual(c.fetch.appels[2].entetes.Authorization, 'Bearer jeton-verif');
  assert.strictEqual(JSON.stringify(c.stockage.m), avant, 'rien n\'est écrit sur l\'appareil');
  assert.ok(!JSON.stringify(c.stockage.m).includes('bon'), 'le mot de passe n\'est gardé nulle part');
});

test('code oublié : mauvais mot de passe, hors ligne, sans compte', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 400, body: { error_code: 'invalid_credentials' } }, new TypeError('Failed to fetch')]);
  await c.n.connecter('a@exemple.test', 'x');
  const avant = JSON.stringify(c.stockage.m);
  await assert.rejects(c.n.verifierMotDePasse('faux'), (e) => e.code === 'identifiants');
  await assert.rejects(c.n.verifierMotDePasse('bon'), (e) => e.code === 'reseau');
  assert.strictEqual(JSON.stringify(c.stockage.m), avant);
  assert.strictEqual(c.n.connecte(), true, 'la session de l\'appareil reste');
  const d = client([]);
  await assert.rejects(d.n.verifierMotDePasse('x'), (e) => e.code === 'session');
  assert.strictEqual(d.fetch.appels.length, 0);
});

test('code oublié par e-mail : envoi à l\'adresse du compte ouvert, sans créer de compte', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: {} }]);
  await c.n.connecter('a@exemple.test', 'x');
  const avant = JSON.stringify(c.stockage.m);
  assert.strictEqual(await c.n.envoyerCodeEmail(), true);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/auth/v1/otp');
  assert.strictEqual(c.fetch.appels[1].methode, 'POST');
  assert.deepStrictEqual(c.fetch.appels[1].corps, { email: 'a@exemple.test', create_user: false });
  assert.strictEqual(c.fetch.appels[1].entetes.Authorization, undefined);
  assert.strictEqual(JSON.stringify(c.stockage.m), avant, 'rien n\'est écrit sur l\'appareil');
  assert.strictEqual(c.n.emailMasque(), 'a•••@exemple.test');
});

test('la langue du compte suit celle du parent (les e-mails partent dans sa langue), une fois par langue', async () => {
  const fr = Object.assign({}, SESSION, { user: { id: 'u1', email: 'a@exemple.test', user_metadata: { langue: 'fr' } } });
  const c = client([{ status: 200, body: fr }, { status: 200, body: {} }, { status: 200, body: {} }, { status: 200, body: {} }, new Error('hors ligne'), { status: 200, body: {} }]);
  await c.n.connecter('a@exemple.test', 'x');
  assert.strictEqual(await c.n.retenirLangue('fr'), false, 'déjà en français : rien ne part');
  assert.strictEqual(c.fetch.appels.length, 1);
  // Le code oublié demandé depuis un écran en anglais : la langue du compte change d'abord, puis l'e-mail part
  assert.strictEqual(await c.n.envoyerCodeEmail('en'), true);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/auth/v1/user');
  assert.strictEqual(c.fetch.appels[1].methode, 'PUT');
  assert.deepStrictEqual(c.fetch.appels[1].corps, { data: { langue: 'en' } });
  assert.strictEqual(c.fetch.appels[1].entetes.Authorization, 'Bearer jeton');
  assert.strictEqual(c.fetch.appels[2].url, URL_ + '/auth/v1/otp');
  // Une deuxième fois en anglais : seulement l'e-mail
  await c.n.envoyerCodeEmail('en');
  assert.strictEqual(c.fetch.appels[3].url, URL_ + '/auth/v1/otp');
  // Hors ligne au moment de changer la langue : l'e-mail part quand même (dans l'ancienne langue)
  assert.strictEqual(await c.n.envoyerCodeEmail('fr'), true);
  assert.strictEqual(c.fetch.appels[4].url, URL_ + '/auth/v1/user');
  assert.strictEqual(c.fetch.appels[5].url, URL_ + '/auth/v1/otp');
  // Une langue inconnue ou sans compte : rien
  assert.strictEqual(await c.n.retenirLangue('de'), false);
  assert.strictEqual(await client([]).n.retenirLangue('en'), false);
});

test('code oublié par e-mail : bon code, la session de la vérification est refermée, rien d\'autre ne change', async () => {
  const verif = Object.assign({}, SESSION, { access_token: 'jeton-otp', user: { id: 'u1', email: 'a@exemple.test' } });
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: verif }, { status: 204 }]);
  await c.n.connecter('a@exemple.test', 'x');
  const avant = JSON.stringify(c.stockage.m);
  assert.strictEqual(await c.n.verifierCodeEmail(' 123 456 '), true);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/auth/v1/verify');
  assert.deepStrictEqual(c.fetch.appels[1].corps, { type: 'email', email: 'a@exemple.test', token: '123456' });
  assert.strictEqual(c.fetch.appels[2].url, URL_ + '/auth/v1/logout?scope=local');
  assert.strictEqual(c.fetch.appels[2].entetes.Authorization, 'Bearer jeton-otp');
  assert.strictEqual(JSON.stringify(c.stockage.m), avant, 'la session de l\'appareil ne change pas');
  assert.ok(!JSON.stringify(c.stockage.m).includes('123456'), 'le code n\'est gardé nulle part');
  assert.strictEqual(c.n.connecte(), true);
});

test('code oublié par e-mail : mauvais code ou périmé, trop d\'envois, hors ligne, sans compte', async () => {
  const c = client([
    { status: 200, body: SESSION },
    { status: 403, body: { error_code: 'otp_expired', msg: 'Token has expired or is invalid' } },
    { status: 400, body: { error_code: 'validation_failed' } },
    { status: 429, body: { error_code: 'over_email_send_rate_limit' } },
    new TypeError('Failed to fetch'),
    new TypeError('Failed to fetch'),
    { status: 429, body: { error_code: 'over_request_rate_limit' } }
  ]);
  await c.n.connecter('a@exemple.test', 'x');
  const avant = JSON.stringify(c.stockage.m);
  await assert.rejects(c.n.verifierCodeEmail('111111'), (e) => e.code === 'code');
  await assert.rejects(c.n.verifierCodeEmail('222222'), (e) => e.code === 'code');
  await assert.rejects(c.n.envoyerCodeEmail(), (e) => e.code === 'trop_de_demandes');
  await assert.rejects(c.n.envoyerCodeEmail(), (e) => e.code === 'reseau');
  await assert.rejects(c.n.verifierCodeEmail('333333'), (e) => e.code === 'reseau');
  await assert.rejects(c.n.verifierCodeEmail('444444'), (e) => e.code === 'trop_de_demandes');
  const n = c.fetch.appels.length;
  await assert.rejects(c.n.verifierCodeEmail('12a456'), (e) => e.code === 'code');
  await assert.rejects(c.n.verifierCodeEmail('12345'), (e) => e.code === 'code');
  assert.strictEqual(c.fetch.appels.length, n, 'un code qui n\'a pas 6 chiffres ne part pas');
  assert.ok(!c.fetch.appels.some((a) => a.url.includes('logout')), 'aucune session ouverte, rien à refermer');
  assert.strictEqual(JSON.stringify(c.stockage.m), avant);
  assert.strictEqual(c.n.connecte(), true, 'la session de l\'appareil reste');
  const d = client([]);
  await assert.rejects(d.n.envoyerCodeEmail(), (e) => e.code === 'session');
  await assert.rejects(d.n.verifierCodeEmail('123456'), (e) => e.code === 'session');
  assert.strictEqual(d.n.emailMasque(), null);
  assert.strictEqual(d.fetch.appels.length, 0);
});

test('code oublié par e-mail : une session d\'un autre compte est refermée et refusée', async () => {
  const autre = Object.assign({}, SESSION, { access_token: 'jeton-autre', user: { id: 'u2', email: 'a@exemple.test' } });
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: autre }, { status: 204 }]);
  await c.n.connecter('a@exemple.test', 'x');
  await assert.rejects(c.n.verifierCodeEmail('123456'), (e) => e.code === 'code');
  assert.strictEqual(c.fetch.appels[2].entetes.Authorization, 'Bearer jeton-autre');
});

test('avis publics : lus sans compte ni jeton, rien sous 5 avis', async () => {
  const pub = { total: 12, etoiles: { 5: 7, 4: 3, 1: 2 }, moyenne: 4.2, marche: { oui: 10, non: 2 }, moyenne_marche_bien: 4.6, mots: ['Bien.'] };
  const c = client([{ status: 200, body: pub }, { status: 200, body: null }, { status: 200, body: { total: 3 } }]);
  assert.deepStrictEqual(await c.n.avisPublics('pluie-de-cochons', 'en'), pub);
  const a = c.fetch.appels[0];
  assert.strictEqual(a.url, URL_ + '/rest/v1/rpc/avis_publics');
  assert.strictEqual(a.methode, 'POST');
  assert.deepStrictEqual(a.corps, { p_jeu: 'pluie-de-cochons', p_langue: 'en' });
  assert.strictEqual(a.entetes.Authorization, undefined, 'lecture publique : pas de jeton');
  assert.strictEqual(await c.n.avisPublics('pluie-de-cochons', 'fr'), null, 'la base ne rend rien sous 5 avis');
  assert.strictEqual(await c.n.avisPublics('pluie-de-cochons', 'xx'), null, 'et le client ne montre rien sous 5, quoi qu\'il reçoive');
  assert.strictEqual(c.fetch.appels[2].corps.p_langue, 'fr');
});

test('avis publics : même connecté, sans jeton, sans renouveler la session', async () => {
  const c = client([{ status: 200, body: Object.assign({}, SESSION, { expires_in: 1 }) }, { status: 200, body: null }]);
  await c.n.connecter('a@exemple.test', 'x');
  assert.strictEqual(await c.n.avisPublics('tour-aimants'), null);
  assert.strictEqual(c.fetch.appels.length, 2, 'aucun renouvellement de jeton pour une lecture publique');
  assert.strictEqual(c.fetch.appels[1].entetes.Authorization, undefined);
});

test('avis : un nom de jeu qui n\'en est pas un ne part pas', async () => {
  const c = client([]);
  for (const f of ['avisPublics', 'lireAvis', 'retirerAvis']) await assert.rejects(c.n[f]('x&select=*'), (e) => e.code === 'jeu', f);
  await assert.rejects(c.n.donnerAvis('../comptes', { etoiles: 4, marche: 'oui' }), (e) => e.code === 'jeu');
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('avis : sans étoiles, ou hors de 1 à 5, rien ne part', async () => {
  const c = client([]);
  for (const e of [undefined, 0, 6, 2.5, 'beaucoup']) await assert.rejects(c.n.donnerAvis('pluie-de-cochons', { etoiles: e, marche: 'oui' }), (x) => x.code === 'etoiles', String(e));
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('mon avis : je le relis, je le donne, je le retire, avec mon jeton', async () => {
  const mien = { etoiles: 4, marche: 'oui', mot: 'Bien.', mot_etat: 'a-relire' };
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [] }, { status: 200, body: [mien] }, { status: 204 }, { status: 204 }, { status: 204 }]);
  await c.n.connecter('a@exemple.test', 'x');
  assert.strictEqual(await c.n.lireAvis('pluie-de-cochons'), null);
  assert.deepStrictEqual(await c.n.lireAvis('pluie-de-cochons'), mien);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/rest/v1/avis?select=etoiles,marche,mot,mot_etat,maj_le&jeu=eq.pluie-de-cochons');
  assert.strictEqual(c.fetch.appels[1].entetes.Authorization, 'Bearer jeton');
  await c.n.donnerAvis('pluie-de-cochons', { etoiles: 1, marche: 'non', mot: 'Le jeu plante', langue: 'en', fiche: 'oui', retourne: 'oui' });
  assert.strictEqual(c.fetch.appels[3].url, URL_ + '/rest/v1/rpc/donner_avis');
  assert.deepStrictEqual(c.fetch.appels[3].corps, { p_jeu: 'pluie-de-cochons', p_etoiles: 1, p_marche: 'non', p_mot: 'Le jeu plante', p_langue: 'en' },
    'seulement les étoiles, « marche », le mot et la langue');
  await c.n.donnerAvis('pluie-de-cochons', { etoiles: '5', marche: 'oui' });
  assert.deepStrictEqual(c.fetch.appels[4].corps, { p_jeu: 'pluie-de-cochons', p_etoiles: 5, p_marche: 'oui', p_mot: null, p_langue: 'fr' });
  assert.ok(!('compte_id' in c.fetch.appels[4].corps), 'le compte vient du jeton, jamais du navigateur');
  await c.n.retirerAvis('pluie-de-cochons');
  assert.strictEqual(c.fetch.appels[5].url, URL_ + '/rest/v1/avis?jeu=eq.pluie-de-cochons');
  assert.strictEqual(c.fetch.appels[5].methode, 'DELETE');
});

const crypto_ = require('node:crypto');
const GOOGLE = '123-abc.apps.googleusercontent.com';
const jwtDe = (o) => 'x.' + Buffer.from(JSON.stringify(o)).toString('base64url') + '.y';

test('Google : le départ va droit chez Google, revient sur la page donnée, et envoie le nonce haché', async () => {
  const c = client([], { google: GOOGLE });
  const d = await c.n.departGoogle('https://ludiworld.app/compte/');
  const u = new URL(d.url);
  assert.strictEqual(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.strictEqual(u.searchParams.get('client_id'), GOOGLE);
  assert.strictEqual(u.searchParams.get('redirect_uri'), 'https://ludiworld.app/compte/');
  assert.strictEqual(u.searchParams.get('response_type'), 'id_token');
  assert.strictEqual(u.searchParams.get('scope'), 'openid email profile');
  assert.strictEqual(u.searchParams.get('prompt'), 'select_account');
  assert.strictEqual(u.searchParams.get('state'), d.etat);
  assert.strictEqual(u.searchParams.get('nonce'), crypto_.createHash('sha256').update(d.nonce).digest('hex'));
  assert.notStrictEqual(d.nonce, d.etat);
  assert.strictEqual(c.fetch.appels.length, 0);
  assert.strictEqual(await client([]).n.departGoogle('x'), null); // pas de client Google configuré
});

test('Google : le retour est échangé chez Supabase, ouvre la session et relie l\'appareil', async () => {
  const c = client([{ status: 200, body: { access_token: jwtDe({ sub: 'u3', email: 'c@gmail.test' }), refresh_token: 'rr', expires_in: 3600, user: { id: 'u3', email: 'c@gmail.test' } } }], { google: GOOGLE });
  const r = await c.n.retourGoogle('#state=E1&id_token=JETON&authuser=0', { nonce: 'N1', etat: 'E1' });
  assert.deepStrictEqual(r, { type: 'google' });
  assert.strictEqual(c.fetch.appels[0].url, URL_ + '/auth/v1/token?grant_type=id_token');
  assert.deepStrictEqual(c.fetch.appels[0].corps, { provider: 'google', id_token: 'JETON', nonce: 'N1' });
  assert.strictEqual(c.n.email(), 'c@gmail.test');
  assert.strictEqual(c.n.liaisonDemandee(), true);
});

test('Google : retour annulé, d\'un autre départ, ou d\'un autre compte que celui ouvert ici : rien ne s\'ouvre', async () => {
  const c = client([], { google: GOOGLE });
  assert.deepStrictEqual(await c.n.retourGoogle('#error=access_denied&state=E1', { nonce: 'N1', etat: 'E1' }), { erreur: 'access_denied' });
  assert.deepStrictEqual(await c.n.retourGoogle('#state=AUTRE&id_token=J', { nonce: 'N1', etat: 'E1' }), { erreur: 'etat' });
  assert.deepStrictEqual(await c.n.retourGoogle('#state=E1&id_token=J', null), { erreur: 'etat' });
  assert.strictEqual(await c.n.retourGoogle('#connexion', { nonce: 'N1', etat: 'E1' }), null);
  assert.strictEqual(c.fetch.appels.length, 0);
  assert.strictEqual(c.n.connecte(), false);
  const d = client([{ status: 200, body: SESSION }, { status: 200, body: { access_token: jwtDe({ sub: 'u9' }), refresh_token: 'r9', expires_in: 3600, user: { id: 'u9' } } }, { status: 204 }], { google: GOOGLE });
  await d.n.connecter('a@exemple.test', 'secret');
  assert.deepStrictEqual(await d.n.retourGoogle('#state=E1&id_token=J', { nonce: 'N1', etat: 'E1' }), { erreur: 'autre_compte' });
  assert.strictEqual(d.n.email(), 'a@exemple.test');
  assert.match(d.fetch.appels[2].url, /logout/);
});

test('Apple (appli iPhone) : nonce haché pour Apple, preuve échangée chez Supabase avec le nonce brut', async () => {
  const c = client([{ status: 200, body: { access_token: jwtDe({ sub: 'u4', email: 'x@privaterelay.appleid.com' }), refresh_token: 'ra', expires_in: 3600, user: { id: 'u4', email: 'x@privaterelay.appleid.com' } } }]);
  const d = await c.n.departApple();
  assert.strictEqual(d.hache, crypto_.createHash('sha256').update(d.nonce).digest('hex'));
  assert.strictEqual(c.fetch.appels.length, 0);
  assert.deepStrictEqual(await c.n.retourApple('JA', { nonce: d.nonce }), { type: 'apple' });
  assert.deepStrictEqual(c.fetch.appels[0].corps, { provider: 'apple', id_token: 'JA', nonce: d.nonce });
  assert.strictEqual(c.n.liaisonDemandee(), true);
  assert.strictEqual(await c.n.retourApple('', { nonce: 'N' }), null);
  assert.deepStrictEqual(await c.n.retourApple('J', null), { erreur: 'etat' });
  const e = client([{ status: 200, body: SESSION }, { status: 200, body: { access_token: jwtDe({ sub: 'u9' }), refresh_token: 'r9', expires_in: 3600, user: { id: 'u9' } } }, { status: 204 }]);
  await e.n.connecter('a@exemple.test', 'secret');
  assert.deepStrictEqual(await e.n.retourApple('J', { nonce: 'N' }), { erreur: 'autre_compte' });
  assert.strictEqual(e.n.email(), 'a@exemple.test');
});

test('Les adultes de la maison : inviter, voir le lien sans compte, rejoindre, quitter, retirer, lister', async () => {
  const CODE = '0123456789abcdef0123456789abcdef';
  const sans = client([{ status: 200, body: { valable: true, maison: 'p•••@exemple.test' } }]);
  assert.deepStrictEqual(await sans.n.voirInvitation(CODE), { valable: true, maison: 'p•••@exemple.test' });
  assert.strictEqual(sans.fetch.appels[0].url, URL_ + '/rest/v1/rpc/voir_invitation');
  assert.deepStrictEqual(sans.fetch.appels[0].corps, { p_code: CODE });
  assert.deepStrictEqual(await sans.n.voirInvitation('pas-un-code'), { valable: false });
  assert.strictEqual(sans.fetch.appels.length, 1); // un code mal formé ne part pas
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: CODE }, { status: 204 }, { status: 204 }, { status: 204 },
    { status: 200, body: [{ compte_id: 'u1', email: 'a@exemple.test', createur: true, moi: true }] },
    { status: 400, body: { code: 'P0001', message: 'adultes' } }, { status: 400, body: { code: 'P0002', message: 'lien perime' } },
    { status: 400, body: { code: '54000', message: 'trop de liens' } }]);
  await c.n.connecter('a@exemple.test', 'secret');
  assert.strictEqual(await c.n.inviterAdulte(), CODE);
  assert.strictEqual(c.fetch.appels[1].url, URL_ + '/rest/v1/rpc/inviter_adulte');
  assert.strictEqual(await c.n.rejoindreMaison(CODE), true);
  assert.deepStrictEqual(c.fetch.appels[2].corps, { p_code: CODE });
  assert.strictEqual(await c.n.quitterMaison(), true);
  assert.strictEqual(await c.n.retirerAdulte('u2'), true);
  assert.deepStrictEqual(c.fetch.appels[4].corps, { p_compte: 'u2' });
  assert.strictEqual((await c.n.adultesMaison())[0].createur, true);
  await assert.rejects(c.n.rejoindreMaison(CODE), (e) => e.code === 'adultes');
  await assert.rejects(c.n.rejoindreMaison(CODE), (e) => e.code === 'perime');
  await assert.rejects(c.n.inviterAdulte(), (e) => e.code === 'trop');
});

test('« Un avis ? » : sans « Me répondre », le message part sans le compte, même connecté ; avec, il porte le jeton', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: 'm1' }, { status: 200, body: 'm2' }]);
  await c.n.connecter('a@exemple.test', 'motdepasse');
  await c.n.envoyerMessage({ texte: '  Le jeu plante  ', repondre: false, langue: 'fr', format: 'tablette', version: '0.12.26' });
  const sans = c.fetch.appels[1];
  assert.strictEqual(sans.url, URL_ + '/rest/v1/rpc/envoyer_message');
  assert.strictEqual(sans.entetes.Authorization, undefined, 'pas de jeton : rien ne relie le message au compte');
  assert.deepStrictEqual(sans.corps, { p_texte: 'Le jeu plante', p_repondre: false, p_langue: 'fr', p_format: 'tablette', p_version: '0.12.26' });
  await c.n.envoyerMessage({ texte: 'Répondez-moi', repondre: true, langue: 'en', format: 'montre' });
  const avec = c.fetch.appels[2];
  assert.strictEqual(avec.entetes.Authorization, 'Bearer jeton');
  assert.strictEqual(avec.corps.p_repondre, true);
  assert.strictEqual(avec.corps.p_format, null, 'un type d\'appareil inconnu ne part pas');
  await assert.rejects(c.n.envoyerMessage({ texte: '   ' }), (e) => e.code === 'longueur');
  assert.strictEqual(c.fetch.appels.length, 3, 'un message vide ne part pas');
});

test('« Un avis ? » sans compte : « Me répondre » ne peut pas rattacher le message', async () => {
  const c = client([{ status: 200, body: 'm1' }]);
  await c.n.envoyerMessage({ texte: 'Bonjour', repondre: true });
  assert.strictEqual(c.fetch.appels[0].entetes.Authorization, undefined);
  assert.strictEqual(c.fetch.appels[0].corps.p_repondre, false);
});

// ---------- Inviter un autre parent (Julien, 2026-12-06) ----------
test('le code d\'invitation : court tapé à la main, ou long', () => {
  const c = client([]);
  assert.strictEqual(c.n.codeInvitation(' k7p 2qm '), 'K7P2QM');
  assert.strictEqual(c.n.codeInvitation('K7P-2QM'), 'K7P2QM');
  assert.strictEqual(c.n.codeInvitation('K0P2QM'), null, 'pas de zéro');
  assert.strictEqual(c.n.codeInvitation('0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
  assert.strictEqual(c.n.codeInvitation(''), null);
});

test('un code court ne se lit pas sans compte, et n\'appelle pas le réseau', async () => {
  const c = client([]);
  assert.deepStrictEqual(await c.n.voirInvitation('K7P2QM'), { valable: null, connexion: true });
  assert.strictEqual(c.fetch.appels.length, 0);
});

test('rejoindre : sa maison lue avant, réunie à celle qui invite, écrite, puis sa copie effacée', async () => {
  const maison = { pin: 'j', maj: 100, actif: 'j1', enfants: [{ id: 'j1', maj: 100, enfant: { nom: 'Joshua' }, regles: { ecole: 30 }, games: {} }] };
  const sienne = { pin: 'a', maj: 200, actif: 'a1', enfants: [{ id: 'a1', maj: 200, enfant: { nom: 'Josh' }, regles: { ecole: 45 }, games: { tour: { ms: 9, sessions: 1 } } },
    { id: 'a2', maj: 200, enfant: { nom: 'Lina' }, regles: {}, games: {} }] };
  const c = client([
    { status: 200, body: SESSION },
    { status: 200, body: [{ etat: sienne, version: 3 }] },  // sa maison, avant
    { status: 200, body: 'ok' },                             // rejoindre_maison
    { status: 200, body: [{ etat: maison, version: 7 }] },  // la maison, après
    { status: 200, body: [{ etat: maison, version: 7 }] },  // synchroniser la relit
    { status: 200, body: 8 },                                // pousser_foyer
    { status: 200, body: null }                              // finir_rejoindre
  ]);
  await c.n.connecter('a@exemple.test', 'motdepasse');
  const m = await c.n.rejoindreEtReunir('k7p2qm', { a1: 'j1' }, 'Ava', null);
  const a = c.fetch.appels;
  assert.ok(a[2].url.endsWith('/rpc/rejoindre_maison'));
  assert.deepStrictEqual(a[2].corps, { p_code: 'K7P2QM', p_nom: 'Ava', p_garder: true });
  assert.ok(a[5].url.endsWith('/rpc/pousser_foyer'));
  assert.strictEqual(a[5].corps.p_version, 7);
  assert.ok(a[6].url.endsWith('/rpc/finir_rejoindre'));
  assert.strictEqual(m.pin, 'j');
  assert.deepStrictEqual(m.enfants.map(e => e.enfant.nom), ['Joshua', 'Lina']);
  assert.strictEqual(m.enfants[0].regles.ecole, 30);
  assert.strictEqual(m.enfants[0].games.tour.ms, 9);
  assert.strictEqual(c.stockage.getItem('ludiworld.reunion'), null, 'plus rien en attente');
  assert.strictEqual(c.n.synchroLocale(), true);
});

test('rejoindre avec un code faux : « perime », rien n\'attend', async () => {
  const c = client([{ status: 200, body: SESSION }, { status: 200, body: [] }, { status: 200, body: 'perime' }]);
  await c.n.connecter('a@exemple.test', 'motdepasse');
  await assert.rejects(c.n.rejoindreEtReunir('ZZZZZZ', {}, null, null), (e) => e.code === 'perime');
  assert.strictEqual(c.stockage.getItem('ludiworld.reunion'), null);
});

test('une réunion coupée en route se finit au retour, avec les choix gardés', async () => {
  const maison = { pin: 'j', maj: 100, enfants: [{ id: 'j1', maj: 100, enfant: { nom: 'Joshua' }, regles: { ecole: 30 }, games: {} }] };
  const sienne = { pin: 'a', maj: 200, actif: 'a1', enfants: [{ id: 'a1', maj: 200, enfant: { nom: 'Josh' }, regles: {}, games: {} }] };
  const c = client([
    { status: 200, body: SESSION },
    { status: 200, body: sienne },                           // ancienne_maison
    { status: 200, body: [{ etat: maison, version: 2 }] }, { status: 200, body: [{ etat: maison, version: 2 }] },
    { status: 200, body: 3 }, { status: 200, body: null }
  ]);
  await c.n.connecter('a@exemple.test', 'motdepasse');
  c.stockage.setItem('ludiworld.reunion', JSON.stringify({ compte: 'u1', memes: { a1: 'j1' }, mien: sienne }));
  const m = await c.n.reprendreReunion(null);
  assert.deepStrictEqual(m.enfants.map(e => e.id), ['j1']);
  assert.ok(c.fetch.appels[5].url.endsWith('/rpc/finir_rejoindre'));
});

test("l'adresse relais d'Apple (« Masquer mon adresse e-mail ») est reconnue, pour ne jamais la montrer", () => {
  const { n, stockage } = client([]);
  assert.strictEqual(n.relais('jfd5bbf66h@privaterelay.appleid.com'), true);
  assert.strictEqual(n.relais('JFD5@PrivateRelay.AppleID.com'), true);
  assert.strictEqual(n.relais('a@exemple.test'), false);
  assert.strictEqual(n.relais(null), false);
  assert.strictEqual(n.relais(), false); // aucun compte ici
  stockage.setItem('ludiworld.session', JSON.stringify({ id: 'u1', email: 'jfd5bbf66h@privaterelay.appleid.com' }));
  assert.strictEqual(n.relais(), true);
});
