// Vérifie les migrations et les droits d'accès sur un vrai Postgres, sans serveur ni compte (PGlite).
//   npm i --prefix <dossier> @electric-sql/pglite
//   node supabase/verifier.mjs <dossier>
// PGlite reste hors du dépôt : Ludiworld n'a pas de dépendance. Un petit schéma `auth` imite celui de Supabase.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

process.on('uncaughtException', (e) => { console.error('ERREUR : ' + e.message); process.exit(1); });
const dossier = process.argv[2];
if (!dossier) { console.error('Usage : node supabase/verifier.mjs <dossier où PGlite est installé>'); process.exit(2); }
const entree = createRequire(path.join(path.resolve(dossier), 'x.js')).resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(entree).href);

const ICI = path.dirname(fileURLToPath(import.meta.url));
const db = new PGlite();

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz,
    last_sign_in_at timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  -- Comme Supabase : par défaut, les rôles publics ont tous les droits sur ce qui est créé dans public.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`);
for (const f of readdirSync(path.join(ICI, 'migrations')).sort()) await db.exec(readFileSync(path.join(ICI, 'migrations', f), 'utf8'));

// Exécute une requête sous un rôle et une identité, sans garder le rôle ensuite.
async function en(role, uid, sql, params) {
  await db.exec(`set role ${role}; select set_config('request.uid', '${uid || ''}', false);`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role;'); }
}
let ok = 0, ko = 0;
function check(nom, cond, detail) {
  if (cond) { ok++; console.log('  ok  ' + nom); } else { ko++; console.log('  KO  ' + nom + (detail ? ' : ' + JSON.stringify(detail) : '')); }
}
async function refuse(nom, role, uid, sql, params) {
  try { const r = await en(role, uid, sql, params); check(nom, false, r); }
  catch (e) { check(nom, true); }
}
async function vide(nom, role, uid, sql, params) { const r = await en(role, uid, sql, params); check(nom, r.length === 0, r); }

const ID = { a: '00000000-0000-4000-8000-00000000000a', b: '00000000-0000-4000-8000-00000000000b', adm: '00000000-0000-4000-8000-00000000000c', faux: '00000000-0000-4000-8000-00000000000d' };
const ENV = { a: '10000000-0000-4000-8000-00000000000a', b: '10000000-0000-4000-8000-00000000000b', l: '10000000-0000-4000-8000-00000000000c' };

console.log('Questionnaire, sans compte');
await en('anon', null, `select public.enregistrer_envie($1, 'fr', array['aider','jouer'], array['parent','enseignant'], array['6-8'], array['apprendre'], 'jamais', 'Un jeu sur les volcans', true)`, [ENV.a]);
await en('anon', null, `select public.enregistrer_envie($1, 'en', array['creer'])`, [ENV.b]);
await en('anon', null, `select public.enregistrer_envie($1, 'fr', array['curieux'])`, [ENV.l]);
check('la réponse est enregistrée', (await db.query('select count(*)::int n from public.envies')).rows[0].n === 3);
await refuse('une valeur inconnue est refusée', 'anon', null, `select public.enregistrer_envie(gen_random_uuid(), 'fr', array['pirater'])`);
await refuse('un profil inconnu est refusé', 'anon', null, `select public.enregistrer_envie(gen_random_uuid(), 'fr', '{}', array['parent','pirate'])`);
await refuse('un message trop long est refusé', 'anon', null, `select public.enregistrer_envie(gen_random_uuid(), 'fr', '{}', '{}', '{}', '{}', null, repeat('x', 501))`);
await refuse('anon n\'appelle pas le bureau', 'anon', null, 'select * from public.bureau_envies()');
await refuse('anon ne lit pas les réponses', 'anon', null, 'select * from public.envies');
await refuse('anon n\'écrit pas la table directement', 'anon', null, `insert into public.envies (id) values (gen_random_uuid())`);

console.log('Création de comptes');
await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('${ID.a}', 'a@exemple.test', now(), '{"langue": "en", "nouvelles": "true", "envie_id": "${ENV.a}", "formule": "royale", "est_admin": true}'),
  ('${ID.b}', 'b@exemple.test', now(), '{"envie_id": "pas-un-uuid", "nouvelles": "oui"}'),
  ('${ID.adm}', 'patron@exemple.test', now(), '{"synchro": true}')`);
const compteA = (await db.query('select * from public.comptes where id = $1', [ID.a])).rows[0];
check('compte créé avec langue et nouvelles', compteA.langue === 'en' && compteA.nouvelles === true, compteA);
check('une inscription qui annonce la synchro l\'active', (await db.query('select synchro from public.comptes where id = $1', [ID.adm])).rows[0].synchro === true);
check('sans ce choix à l\'inscription, la synchro reste coupée', compteA.synchro === false);
const compteB = (await db.query('select * from public.comptes where id = $1', [ID.b])).rows[0];
check('des métadonnées invalides ne cassent pas l\'inscription', compteB && compteB.nouvelles === false && compteB.langue === 'fr', compteB);
check('toujours gratuit à la création, quoi qu\'on envoie', (await db.query('select formule_id f from public.abonnements where compte_id = $1', [ID.a])).rows[0].f === 'gratuit');
check('la réponse est rattachée au compte', (await db.query('select compte_id c from public.envies where id = $1', [ENV.a])).rows[0].c === ID.a);

console.log('Une réponse rattachée reste à son compte');
await en('anon', null, `select public.enregistrer_envie($1, 'fr', array['curieux'])`, [ENV.a]);
check('anon ne peut plus la modifier', (await db.query('select envie from public.envies where id = $1', [ENV.a])).rows[0].envie.includes('aider'));
await en('authenticated', ID.b, `select public.enregistrer_envie($1, 'fr', array['curieux'])`, [ENV.a]);
check('un autre compte non plus', (await db.query('select envie from public.envies where id = $1', [ENV.a])).rows[0].envie.includes('aider'));
await en('authenticated', ID.b, 'select public.rattacher_envie($1)', [ENV.a]);
check('un autre compte ne peut pas se la rattacher', (await db.query('select compte_id c from public.envies where id = $1', [ENV.a])).rows[0].c === ID.a);
await en('authenticated', ID.b, 'select public.rattacher_envie($1)', [ENV.b]);
check('connexion après le questionnaire : rattachée', (await db.query('select compte_id c from public.envies where id = $1', [ENV.b])).rows[0].c === ID.b);
await en('anon', null, 'select public.rattacher_envie($1)', [ENV.l]).catch(() => {});
check('anon ne rattache rien', (await db.query('select compte_id c from public.envies where id = $1', [ENV.l])).rows[0].c === null);

const ENV_CO = '10000000-0000-4000-8000-00000000000d';
await en('authenticated', ID.b, `select public.enregistrer_envie($1, 'fr', array['aider'])`, [ENV_CO]);
check('quelqu\'un de connecté répond en son nom', (await db.query('select compte_id c from public.envies where id = $1', [ENV_CO])).rows[0].c === ID.b);

console.log('Chacun chez soi');
check('je lis mon compte', (await en('authenticated', ID.a, 'select * from public.comptes')).length === 1);
check('je ne lis que mes réponses', (await en('authenticated', ID.b, 'select * from public.envies')).every(r => r.compte_id === ID.b));
await en('authenticated', ID.a, `update public.comptes set langue = 'fr', nouvelles = false where id = $1`, [ID.a]);
check('je change mes préférences', (await db.query('select nouvelles from public.comptes where id = $1', [ID.a])).rows[0].nouvelles === false);
await en('authenticated', ID.b, `update public.comptes set langue = 'en' where id = $1`, [ID.a]);
check('je ne change pas celles d\'un autre', (await db.query('select langue from public.comptes where id = $1', [ID.a])).rows[0].langue === 'fr');

console.log('Personne ne se donne une formule ni le bureau');
await refuse('écrire sa formule', 'authenticated', ID.a, `update public.abonnements set formule_id = 'gratuit', fin_le = null where compte_id = $1`, [ID.a]);
await refuse('activer la synchro sans passer par la fonction', 'authenticated', ID.a, `update public.comptes set synchro = true where id = $1`, [ID.a]);
await refuse('créer une formule', 'authenticated', ID.a, `insert into public.formules (id, nom) values ('moi', '{}')`);
await refuse('s\'ajouter au bureau', 'authenticated', ID.a, `insert into public.admins values ('a@exemple.test')`);
await refuse('lire le bureau', 'authenticated', ID.a, 'select * from public.admins');

console.log('Droits des formules');
check('droits lus', (await en('authenticated', ID.a, 'select public.mes_droits() d'))[0].d.droits.synchro === true);
await db.query(`insert into public.formules (id, nom, droits) values ('soutien', '{"fr":"Soutien","en":"Support"}', '{"synchro": true, "extra": true}')`);
await db.query(`update public.abonnements set formule_id = 'soutien', source = 'paiement', fin_le = now() + interval '1 day' where compte_id = $1`, [ID.a]);
check('une formule payante donne ses droits', (await en('authenticated', ID.a, `select public.a_droit('extra') x`))[0].x === true);
await db.query(`update public.abonnements set fin_le = now() - interval '1 day' where compte_id = $1`, [ID.a]);
check('échue : retour au gratuit', (await en('authenticated', ID.a, 'select public.mes_droits() d'))[0].d.formule === 'gratuit');
check('échue : le droit payant disparaît', (await en('authenticated', ID.a, `select public.a_droit('extra') x`))[0].x === false);
await db.query(`update public.abonnements set formule_id = 'gratuit', source = 'offert', fin_le = null where compte_id = $1`, [ID.a]);
check('sans compte : aucun droit', (await en('authenticated', ID.faux, `select public.a_droit('synchro') x`))[0].x === false);

console.log('Le foyer synchronisé');
await refuse('synchro coupée : on n\'écrit pas', 'authenticated', ID.a, `select public.pousser_foyer('{"pin":"x"}', 0)`);
await en('authenticated', ID.a, 'select public.poser_synchro(true)');
const v1 = (await en('authenticated', ID.a, `select public.pousser_foyer('{"pin":"x","enfants":[{"id":"e1"}]}', 0) v`))[0].v;
check('première écriture : version 1', Number(v1) === 1, v1);
check('deuxième écriture depuis une version périmée : refusée', (await en('authenticated', ID.a, `select public.pousser_foyer('{"pin":"y"}', 0) v`))[0].v === null);
check('écriture à jour : version 2', Number((await en('authenticated', ID.a, `select public.pousser_foyer('{"pin":"z"}', 1) v`))[0].v) === 2);
check('conflit de version : rien n\'est écrit', (await en('authenticated', ID.a, `select public.pousser_foyer('{"pin":"w"}', 1) v`))[0].v === null);
check('je relis mon foyer', (await en('authenticated', ID.a, 'select etat from public.foyers'))[0].etat.pin === 'z');
await vide('un autre parent ne le voit pas', 'authenticated', ID.b, 'select * from public.foyers');
await refuse('anon ne le voit pas', 'anon', null, 'select * from public.foyers');
await en('authenticated', ID.b, 'select public.poser_synchro(true)');
await refuse('écrire pour un autre compte', 'authenticated', ID.b, `insert into public.foyers (compte_id, etat) values ($1, '{}')`, [ID.a]);
await en('authenticated', ID.b, `update public.foyers set etat = '{"pin":"pirate"}' where compte_id = $1`, [ID.a]);
check('modifier le foyer d\'un autre : sans effet', (await db.query('select etat from public.foyers where compte_id = $1', [ID.a])).rows[0].etat.pin === 'z');
await en('authenticated', ID.b, `delete from public.foyers where compte_id = $1`, [ID.a]);
check('effacer le foyer d\'un autre : sans effet', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [ID.a])).rows[0].n === 1);
await db.query(`update public.formules set droits = '{}' where id = 'gratuit'`);
await refuse('droit retiré à la formule : on n\'écrit plus', 'authenticated', ID.a, `select public.pousser_foyer('{"pin":"q"}', 2)`);
check('droit retiré : le parent relit toujours ses données', (await en('authenticated', ID.a, 'select etat from public.foyers'))[0].etat.pin === 'z');
await db.query(`update public.formules set droits = '{"synchro": true}' where id = 'gratuit'`);
await en('authenticated', ID.a, 'select public.poser_synchro(false)');
check('couper la synchro efface la copie en ligne', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [ID.a])).rows[0].n === 0);

console.log('Le bureau');
await db.exec(`insert into public.admins values ('patron@exemple.test')`);
check('un parent n\'est pas admin', (await en('authenticated', ID.a, 'select public.est_admin() x'))[0].x === false);
await refuse('un parent n\'ouvre pas les chiffres', 'authenticated', ID.a, 'select public.bureau_apercu()');
await refuse('un parent ne liste pas les comptes', 'authenticated', ID.a, 'select * from public.bureau_comptes()');
await refuse('un parent ne liste pas les réponses', 'authenticated', ID.a, 'select * from public.bureau_envies()');
await refuse('anon n\'ouvre pas les chiffres', 'anon', null, 'select public.bureau_apercu()');
await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${ID.faux}', 'imposteur@exemple.test', null); insert into public.admins values ('imposteur@exemple.test');`);
check('adresse d\'admin non confirmée : pas admin', (await en('authenticated', ID.faux, 'select public.est_admin() x'))[0].x === false);
check('adresse confirmée : admin', (await en('authenticated', ID.adm, 'select public.est_admin() x'))[0].x === true);
const ap = (await en('authenticated', ID.adm, 'select public.bureau_apercu() a'))[0].a;
check('aperçu : le parcours', ap.parcours.commences === 4 && ap.parcours.comptes === 4 && ap.parcours.rattaches === 3, ap.parcours);
check('aperçu : les réponses', ap.reponses.envie.creer === 1 && ap.reponses.envie.aider === 2 && ap.reponses.profils.parent === 1 && ap.reponses.profils.enseignant === 1, ap.reponses);
check('aperçu : 12 semaines', ap.semaines.length === 12);
check('aperçu : les formules', ap.formules.some(f => f.id === 'gratuit' && f.comptes === 4), ap.formules);
await en('authenticated', ID.b, 'select public.pousser_foyer($1, 0)', [JSON.stringify({ enfants: [{ enfant: { nom: 'SECRET-PSEUDO' } }] })]);
await vide('le bureau ne voit aucun foyer', 'authenticated', ID.adm, 'select * from public.foyers');
const toutBureau = JSON.stringify([ap, await en('authenticated', ID.adm, 'select * from public.bureau_comptes()'), await en('authenticated', ID.adm, 'select * from public.bureau_envies()')]);
check('rien du foyer dans ce que le bureau reçoit', !toutBureau.includes('SECRET-PSEUDO'));
const cherche = await en('authenticated', ID.adm, `select email from public.bureau_comptes('b@ex')`);
check('recherche par adresse', cherche.length === 1 && cherche[0].email === 'b@exemple.test', cherche);
check('la recherche prend % au pied de la lettre', (await en('authenticated', ID.adm, `select email from public.bureau_comptes('%')`)).length === 0);

console.log('Les avis de parents (deux migrations à la suite : la première, puis les étoiles)');
const colonnes = (await db.query(`select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'avis'`)).rows.map(r => r.c);
check('les colonnes retirées n\'existent plus', !colonnes.some(c => ['fiche', 'fiche_quoi', 'retourne'].includes(c)), colonnes);
check('la colonne des étoiles existe', colonnes.includes('etoiles'), colonnes);
const signatures = (await db.query(`select p.oid::regprocedure::text s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('donner_avis', 'avis_publics', 'bureau_avis', 'bureau_relire_mot') order by 1`)).rows.map(r => r.s);
check('l\'ancienne donner_avis est supprimée, une seule version de chaque', JSON.stringify(signatures) === JSON.stringify([
  'avis_publics(text,text)', 'bureau_avis(integer,integer)', 'bureau_relire_mot(uuid,text,text,boolean)', 'donner_avis(text,integer,text,text,text)']), signatures);
const reglages = (await db.query(`select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('donner_avis', 'avis_publics', 'bureau_avis')`)).rows;
check('security definer et search_path vide', reglages.length === 3 && reglages.every(r => r.prosecdef && (r.proconfig || []).length === 1 && /^search_path=(""|)$/.test(r.proconfig[0])), reglages);
const droit = async (role, f) => (await db.query(`select has_function_privilege($1, $2, 'execute') x`, [role, f])).rows[0].x;
check('anon : avis_publics oui, donner_avis et bureau_avis non',
  await droit('anon', 'public.avis_publics(text,text)') && !(await droit('anon', 'public.donner_avis(text,int,text,text,text)')) && !(await droit('anon', 'public.bureau_avis(int,int)')));
check('authenticated : les trois', await droit('authenticated', 'public.avis_publics(text,text)') && await droit('authenticated', 'public.donner_avis(text,int,text,text,text)') && await droit('authenticated', 'public.bureau_avis(int,int)'));
check('aucun droit d\'exécuter pour tout le monde (public)', !(await db.query(`select coalesce(bool_or(a.grantee = 0), false) x from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
  aclexplode(p.proacl) a where n.nspname = 'public' and p.proname in ('donner_avis', 'avis_publics', 'bureau_avis')`)).rows[0].x);

const P = [0, 1, 2, 3, 4, 5, 6].map(i => '20000000-0000-4000-8000-00000000000' + i);
await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ${P.map((id, i) => `('${id}', 'p${i}@exemple.test', now())`).join(', ')}`);
const avisDe = async (uid, jeu, etoiles, m, mot, langue) =>
  en('authenticated', uid, 'select public.donner_avis($1, $2, $3, $4, $5)', [jeu, etoiles, m, mot ?? null, langue ?? 'fr']);
const publics = async (jeu, langue, role = 'anon', uid = null) => (await en(role, uid, 'select public.avis_publics($1, $2) p', [jeu, langue || 'fr']))[0].p;
const ligneAvis = async (uid, jeu) => (await db.query('select * from public.avis where compte_id = $1 and jeu = $2', [uid, jeu])).rows[0];

await refuse('anon ne lit pas la table des avis', 'anon', null, 'select * from public.avis');
await refuse('anon ne donne pas d\'avis', 'anon', null, `select public.donner_avis('pluie', 4, 'oui')`);
await refuse('adresse non confirmée : pas d\'avis', 'authenticated', ID.faux, `select public.donner_avis('pluie', 4, 'oui')`);
await refuse('l\'ancienne forme (trois réponses) ne passe plus', 'authenticated', ID.a, `select public.donner_avis('pluie', 'oui', 'oui', 'oui')`);
await refuse('une réponse inconnue est refusée', 'authenticated', ID.a, `select public.donner_avis('pluie', 4, 'super')`);
await refuse('0 étoile est refusé', 'authenticated', ID.a, `select public.donner_avis('pluie', 0, 'oui')`);
await refuse('6 étoiles est refusé', 'authenticated', ID.a, `select public.donner_avis('pluie', 6, 'oui')`);
await refuse('sans étoiles : refusé', 'authenticated', ID.a, `select public.donner_avis('pluie', null, 'oui')`);
await refuse('un nom de jeu qui n\'en est pas un est refusé', 'authenticated', ID.a, `select public.donner_avis('../x', 4, 'oui')`);
await refuse('un mot trop long est refusé', 'authenticated', ID.a, `select public.donner_avis('pluie', 4, 'oui', repeat('x', 401))`);

await avisDe(ID.a, 'pluie', 5, 'oui', '  Mes deux enfants y jouent ensemble.  ');
let la = await ligneAvis(ID.a, 'pluie');
check('l\'avis est enregistré, le mot à relire', la && la.etoiles === 5 && la.marche === 'oui' && la.mot === 'Mes deux enfants y jouent ensemble.' && la.mot_etat === 'a-relire', la);
check('je relis le mien', (await en('authenticated', ID.a, 'select jeu, etoiles, mot_etat from public.avis')).length === 1);
await vide('un compte ne lit pas l\'avis d\'un autre', 'authenticated', ID.b, 'select * from public.avis');
await refuse('écrire dans la table sans passer par la fonction', 'authenticated', ID.a, `insert into public.avis (compte_id, jeu, etoiles, marche, mot, mot_etat) values ($1, 'autre', 5, 'oui', 'x', 'accepte')`, [ID.a]);
await refuse('écrire un avis pour un autre compte', 'authenticated', ID.b, `insert into public.avis (compte_id, jeu, etoiles, marche) values ($1, 'autre', 1, 'non')`, [ID.a]);
await refuse('accepter soi-même son mot', 'authenticated', ID.a, `update public.avis set mot_etat = 'accepte' where compte_id = $1`, [ID.a]);
await refuse('changer ses étoiles sans passer par la fonction', 'authenticated', ID.a, `update public.avis set etoiles = 1 where compte_id = $1`, [ID.a]);
await en('authenticated', ID.b, 'delete from public.avis where compte_id = $1', [ID.a]);
check('retirer l\'avis d\'un autre : sans effet', !!(await ligneAvis(ID.a, 'pluie')));
await refuse('un parent ne lit pas tous les avis', 'authenticated', ID.a, 'select * from public.bureau_avis()');
await refuse('anon ne lit pas tous les avis', 'anon', null, 'select * from public.bureau_avis()');
await refuse('un parent n\'accepte pas un mot', 'authenticated', ID.a, 'select public.bureau_relire_mot($1, $2, $3, true)', [ID.a, 'pluie', la.mot]);
await refuse('anon n\'accepte pas un mot', 'anon', null, 'select public.bureau_relire_mot($1, $2, $3, true)', [ID.a, 'pluie', la.mot]);

// Pluie : A 5 oui, B 1 non (« le jeu crashe »), P0 4 oui, P1 4 pas-toujours, P2 3 oui (en anglais).
await avisDe(ID.b, 'pluie', 1, 'non', 'Avis de B');
await avisDe(P[0], 'pluie', 4, 'oui');
await avisDe(P[1], 'pluie', 4, 'pas-toujours');
check('4 avis : le public ne lit rien, pas même le nombre', (await publics('pluie')) === null);
check('4 avis : un parent connecté non plus', (await publics('pluie', 'fr', 'authenticated', ID.a)) === null);
await avisDe(P[2], 'pluie', 3, 'oui', 'A thoughtful game.', 'en');
let pub = await publics('pluie');
check('5 avis : le total et la répartition des étoiles', pub && pub.total === 5 && JSON.stringify(pub.etoiles) === JSON.stringify({ 1: 1, 3: 1, 4: 2, 5: 1 }), pub);
check('5 avis : la moyenne, un chiffre après la virgule (17 / 5 = 3,4)', Number(pub.moyenne) === 3.4, pub.moyenne);
check('5 avis : la répartition de « marche »', pub.marche.oui === 3 && pub.marche['pas-toujours'] === 1 && pub.marche.non === 1, pub.marche);
check('la moyenne chez ceux pour qui le jeu marche bien (5, 4, 3 : 4,0)', Number(pub.moyenne_marche_bien) === 4, pub.moyenne_marche_bien);
check('plus rien de l\'ancien avis', !('fiche' in pub) && !('retourne' in pub), Object.keys(pub));
check('aucun mot avant la relecture', pub.mots.length === 0, pub.mots);
check('rien qui désigne un compte', !JSON.stringify(pub).includes(ID.a) && !JSON.stringify(pub).includes('@'));
check('un autre jeu reste sous le seuil', (await publics('tour')) === null);

const tous = await en('authenticated', ID.adm, 'select * from public.bureau_avis()');
check('le bureau lit tous les avis, le mot à relire d\'abord', tous.length === 5 && tous[0].mot_etat === 'a-relire', tous.map(x => x.mot_etat));
check('le bureau lit les étoiles et « marche »', tous.some(x => x.etoiles === 1 && x.marche === 'non') && tous.every(x => x.etoiles >= 1), tous.map(x => [x.etoiles, x.marche]));
check('le bureau ne reçoit pas d\'adresse e-mail', !JSON.stringify(tous).includes('@exemple.test'));
check('un texte qui a changé depuis la lecture : rien n\'est accepté', (await en('authenticated', ID.adm, 'select public.bureau_relire_mot($1, $2, $3, true) x', [ID.a, 'pluie', 'un autre texte']))[0].x === false);
check('accepter le mot de A', (await en('authenticated', ID.adm, 'select public.bureau_relire_mot($1, $2, $3, true) x', [ID.a, 'pluie', la.mot]))[0].x === true);
check('refuser le mot de B', (await en('authenticated', ID.adm, 'select public.bureau_relire_mot($1, $2, $3, false) x', [ID.b, 'pluie', 'Avis de B']))[0].x === true);
await en('authenticated', ID.adm, 'select public.bureau_relire_mot($1, $2, $3, true)', [P[2], 'pluie', 'A thoughtful game.']);
pub = await publics('pluie');
check('le mot accepté est public, le refusé non', pub.mots.length === 1 && pub.mots[0] === 'Mes deux enfants y jouent ensemble.', pub.mots);
check('les mots dans la langue de la fiche', (await publics('pluie', 'en')).mots.join() === 'A thoughtful game.');
await avisDe(ID.a, 'pluie', 2, 'pas-toujours', 'Mes deux enfants y jouent ensemble.');
la = await ligneAvis(ID.a, 'pluie');
check('changer ses étoiles garde la relecture d\'un mot inchangé', la.mot_etat === 'accepte' && la.etoiles === 2 && la.marche === 'pas-toujours', la);
pub = await publics('pluie');
check('un avis par compte et par jeu, les calculs suivent (2,8 ; sans souci 3,5)', pub.total === 5 && pub.marche.oui === 2 && Number(pub.moyenne) === 2.8 && Number(pub.moyenne_marche_bien) === 3.5, pub);
await avisDe(ID.a, 'pluie', 2, 'pas-toujours', 'Un mot changé après la relecture');
la = await ligneAvis(ID.a, 'pluie');
check('un mot changé repart à relire', la.mot_etat === 'a-relire' && la.mot_relu_le === null, la);
check('et quitte la fiche publique', (await publics('pluie')).mots.length === 0);
await avisDe(ID.a, 'pluie', 2, 'pas-toujours', '   ');
la = await ligneAvis(ID.a, 'pluie');
check('un mot vidé : plus de mot, plus d\'état', la.mot === null && la.mot_etat === null, la);

// Personne pour qui le jeu marche bien : pas de moyenne « sans eux ».
for (let i = 0; i < 5; i++) await avisDe(P[i], 'crash', 1, i % 2 ? 'non' : 'pas-toujours');
pub = await publics('crash');
check('personne pour qui le jeu marche bien : pas de moyenne à part', pub.total === 5 && Number(pub.moyenne) === 1 && pub.moyenne_marche_bien === null && !pub.marche.oui, pub);

await en('authenticated', P[1], 'delete from public.avis where jeu = $1', ['pluie']);
check('retirer son avis', !(await ligneAvis(P[1], 'pluie')) && (await publics('pluie')) === null);
await db.exec(`insert into public.avis (compte_id, jeu, etoiles, marche) select '${P[6]}', 'jeu-' || i, 5, 'oui' from generate_series(1, 50) i`);
await refuse('garde-fou : pas plus de 50 jeux par compte', 'authenticated', P[6], `select public.donner_avis('jeu-51', 5, 'oui')`);
await avisDe(P[6], 'jeu-1', 3, 'non');
la = await ligneAvis(P[6], 'jeu-1');
check('changer un avis existant reste possible', la.marche === 'non' && la.etoiles === 3, la);
await db.exec(`delete from auth.users where id in (${P.map(id => `'${id}'`).join(', ')})`);
check('un compte effacé emporte ses avis', (await db.query('select count(*)::int n from public.avis where compte_id = any($1)', [P])).rows[0].n === 0);

console.log('Tout effacer');
await refuse('anon n\'efface rien', 'anon', null, 'select public.effacer_mon_compte()');
await en('authenticated', ID.b, 'select public.effacer_mon_compte()');
const reste = (await db.query(`select
  (select count(*)::int from auth.users where id = $1) u, (select count(*)::int from public.comptes where id = $1) c,
  (select count(*)::int from public.abonnements where compte_id = $1) a, (select count(*)::int from public.foyers where compte_id = $1) f,
  (select count(*)::int from public.envies where compte_id = $1) e`, [ID.b])).rows[0];
check('le compte, le foyer, l\'abonnement et les réponses disparaissent', Object.values(reste).every(n => n === 0), reste);
check('ses avis partent aussi', (await db.query('select count(*)::int n from public.avis where compte_id = $1', [ID.b])).rows[0].n === 0);
check('les réponses données une fois connecté partent aussi',(await db.query('select count(*)::int n from public.envies where id = $1', [ENV_CO])).rows[0].n === 0);
check('les autres comptes restent', (await db.query('select count(*)::int n from public.comptes')).rows[0].n === 3);

console.log('Garde-fou');
await db.exec(`insert into public.envies (id, cree_le) select gen_random_uuid(), now() from generate_series(1, 60)`);
await refuse('trop de nouvelles réponses d\'un coup : refusé', 'anon', null, `select public.enregistrer_envie(gen_random_uuid())`);
await en('anon', null, `select public.enregistrer_envie($1, 'fr', array['jouer'])`, [ENV.l]);
check('une réponse en cours continue quand même', (await db.query('select envie from public.envies where id = $1', [ENV.l])).rows[0].envie[0] === 'jouer');

console.log('Statistiques d\'usage');
{
  const app = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
  const jour = new Date().toISOString().slice(0, 10);
  const lot = [
    { jour, appareil: app, evt: 'jeu_lance', jeu: 'chasseur-dragons', age: '6-7', format: 'tablette', langue: 'fr', version: '0.10.0' },
    { jour, appareil: app, evt: 'jeu_fini', jeu: 'chasseur-dragons', details: { minutes: 12.5, raison: 'total' } },
    { jour, appareil: app, evt: 'idee_montree', jeu: 'chasseur-dragons', details: { activite: true } },
    { jour, appareil: app, evt: 'activite_ouverte', jeu: 'chasseur-dragons' },
    { jour, appareil: app, evt: 'activite_fermee', jeu: 'chasseur-dragons', details: { etape: 6, etapes: 6, finie: true } },
    { jour, appareil: 'pas-un-numero', evt: 'jeu_lance' },
    { jour: '1999-01-01', appareil: app, evt: 'jeu_lance' },
    { jour, appareil: app, evt: 'Pas Bon' },
    { jour, appareil: app, evt: 'vue', age: '35' }
    ,{ jour, appareil: app, evt: 'jeu_fini', jeu: 'autre-jeu', details: { minutes: 'beaucoup', finie: 'peut-etre' } }
    ,{ jour, appareil: app, evt: 'jeu_fini', jeu: 'autre-jeu', details: { minutes: 99999 } }
  ];
  const n = (await en('anon', null, 'select public.noter_usage($1::jsonb) n', [JSON.stringify(lot)]))[0].n;
  check('sans compte, un lot s\'écrit ; les événements mal formés sont laissés de côté', n === 7, n);
  await refuse('personne ne relit la table, même sans compte', 'anon', null, 'select * from public.usage_evenements');
  await refuse('un parent connecté ne la relit pas non plus', 'authenticated', ID.a, 'select * from public.usage_evenements');
  await refuse('ni ne l\'efface', 'authenticated', ID.a, 'delete from public.usage_evenements');
  await refuse('un lot de plus de 200 est refusé', 'anon', null, `select public.noter_usage((select jsonb_agg(jsonb_build_object('jour', current_date, 'appareil', '${app}', 'evt', 'vue')) from generate_series(1, 201)))`);
  await refuse('le bureau d\'usage est réservé au bureau', 'authenticated', ID.a, 'select public.bureau_usage(90)');
  await refuse('anon n\'y a pas accès', 'anon', null, 'select public.bureau_usage(90)');
  const stats = (await en('authenticated', ID.adm, 'select public.bureau_usage(90) r'))[0].r;
  const dragons = stats.jeux.find(j => j.jeu === 'chasseur-dragons');
  check('le bureau lit des totaux par jeu', stats.appareils === 1 && dragons.lancements === 1 && Number(dragons.minutes) === 12.5 && dragons.activites === 1 && dragons.activites_finies === 1 && dragons.etapes['6'] === 1, stats);
  check('une valeur étrange ne casse pas la lecture, une partie compte 600 minutes au plus', Number(stats.jeux.find(j => j.jeu === 'autre-jeu').minutes) === 600, stats.jeux);
  check('et les répartitions par tranche d\'âge et appareil', stats.repartition.age['6-7'] === 1 && stats.repartition.format.tablette === 1, stats.repartition);
  await en('anon', null, 'select public.noter_usage($1::jsonb)', [JSON.stringify([
    { jour, appareil: '1a2b3c4d-0000-4000-8000-000000000001', evt: 'statistiques_refusees', age: '8-10', format: 'telephone' },
    { jour, appareil: '1a2b3c4d-0000-4000-8000-000000000002', evt: 'statistiques_refusees', age: '8-10', format: 'tablette' },
    { jour, appareil: '1a2b3c4d-0000-4000-8000-000000000003', evt: 'statistiques_reprises', age: '6-7', format: 'tablette' }])]);
  const st2 = (await en('authenticated', ID.adm, 'select public.bureau_usage(90) r'))[0].r;
  check('les refus se comptent à part, avec leur tranche d\'âge et leur appareil', st2.choix.refus === 2 && st2.choix.reprises === 1 && st2.choix.age['8-10'] === 2 && st2.choix.format.telephone === 1, st2.choix);
  check('ils ne gonflent ni les appareils ni les répartitions', st2.appareils === 1 && st2.repartition.age['8-10'] === undefined, { appareils: st2.appareils, age: st2.repartition.age });

  // Le jalon 1 : profils d'enfant, activation, abandons, retours par jour, semaine 2, inscriptions.
  const il_y_a = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const app2 = '6f1c2a3b-4d5e-4f60-8a7b-000000000002', app3 = '6f1c2a3b-4d5e-4f60-8a7b-000000000003';
  const P1 = '7a000000-0000-4000-8000-000000000001', P2 = '7a000000-0000-4000-8000-000000000002';
  const n3 = (await en('anon', null, 'select public.noter_usage($1::jsonb) n', [JSON.stringify([
    { jour: il_y_a(20), appareil: app2, profil: P1, evt: 'profil_cree', details: { premier: true } },
    { jour: il_y_a(20), appareil: app2, profil: P1, evt: 'jeu_lance', jeu: 'tour-aimants' },
    { jour: il_y_a(12), appareil: app2, profil: P1, evt: 'vue', details: { cote: 'enfant' } },
    { jour: il_y_a(20), appareil: app3, evt: 'vue', details: { cote: 'accueil' } },
    { jour, appareil: app, profil: P2, evt: 'profil_cree', details: { premier: false } },
    { jour, appareil: app, profil: P2, evt: 'jeu_lance', jeu: 'tour-aimants', details: { essai: true } },
    { jour, appareil: app, profil: P1, evt: 'jeu_fini', jeu: 'tour-aimants', details: { minutes: 2, raison: 'sortie', kit: true, manches: 0 } },
    { jour, appareil: app, profil: P1, evt: 'jeu_fini', jeu: 'tour-aimants', details: { minutes: 9, raison: 'sortie', kit: true, manches: 3 } },
    { jour, appareil: app, profil: P1, evt: 'jeu_fini', jeu: 'tour-aimants', details: { minutes: 15, raison: 'total', kit: true, manches: 0 } },
    { jour, appareil: app, profil: P2, evt: 'jeu_fini', jeu: 'tour-aimants', details: { minutes: 1, raison: 'sortie', kit: true, manches: 0, essai: true } },
    { jour, appareil: app, profil: 'pas-un-numero', evt: 'vue' }
  ])]))[0].n;
  check('un numéro d\'enfant mal formé fait laisser l\'événement de côté', n3 === 10, n3);
  check('le numéro de l\'enfant est gardé', (await db.query(`select count(*)::int n from public.usage_evenements where profil = $1`, [P1])).rows[0].n === 6);
  const st3 = (await en('authenticated', ID.adm, 'select public.bureau_usage(90) r'))[0].r;
  const tour = st3.jeux.find(j => j.jeu === 'tour-aimants');
  check('les abandons : sorti avant la première fin de manche, sans l\'essai du parent', tour.parties_kit === 3 && tour.abandons === 1 && tour.avec_manche === 1 && tour.manches === 3, tour);
  check('l\'activation : deux profils créés, un seul a lancé un jeu (l\'essai ne compte pas)', st3.activation.profils === 2 && st3.activation.actives === 1 && st3.activation.actives_7j === 1, st3.activation);
  check('les parties par enfant chaque semaine, sans l\'essai', st3.semaines.reduce((a, s) => a + s.parties_profils, 0) === 1 && st3.profils === 2, st3.semaines);
  check('le retour en semaine 2 : deux appareils arrivés il y a 20 jours, un revenu le 8e jour', st3.semaine2.appareils === 2 && st3.semaine2.revenus === 1, st3.semaine2);
  const jx = (d) => st3.jours.find(j => j.jour === d) || {};
  check('chaque jour : actifs, nouveaux, revenus', jx(il_y_a(20)).nouveaux === 2 && jx(il_y_a(12)).revenus === 1 && jx(il_y_a(12)).nouveaux === 0 && jx(jour).appareils === 1, [jx(il_y_a(20)), jx(il_y_a(12)), jx(jour)]);
  const comptesPeriode = (await db.query(`select count(*)::int n from public.comptes`)).rows[0].n;
  check('les inscriptions viennent de la table des comptes', st3.inscriptions.comptes === comptesPeriode && st3.jours.reduce((a, j) => a + j.inscriptions, 0) === comptesPeriode, st3.inscriptions);
  await refuse('le compte des manches n\'est pas appelable de dehors', 'anon', null, `select public.usage_manches('{}'::jsonb)`);
}

console.log('Vos idées : la boîte à idées et les sondages');
{
  const I = { p1: '20000000-0000-4000-8000-000000000001', p2: '20000000-0000-4000-8000-000000000002', p3: '20000000-0000-4000-8000-000000000003', nc: '20000000-0000-4000-8000-000000000004' };
  await db.exec(`insert into auth.users (id, email, email_confirmed_at) values
    ('${I.p1}', 'i1@exemple.test', now()), ('${I.p2}', 'i2@exemple.test', now()), ('${I.p3}', 'i3@exemple.test', now()), ('${I.nc}', 'inc@exemple.test', null)`);
  const pub = async (role = 'anon', uid = null) => (await en(role, uid, 'select public.idees_publiques() r'))[0].r;
  let p = await pub();
  check('six profils d\'exemple, chacun décrit', p.profils.length === 6 && p.profils.every(x => x.nom && x.qui.fr && x.qui.en), p.profils);
  check('leurs six idées se lisent sans compte', p.idees.length === 6 && p.idees.every(i => i.exemple && i.parents === 0), p.idees.map(i => [i.exemple, i.parents]));
  check('leurs « Moi aussi » sont à part, jamais dans le nombre de parents', p.idees.find(i => i.exemple === 'sofia').exemples.length === 2, p.idees.find(i => i.exemple === 'sofia'));
  await refuse('anon ne lit pas la table des idées', 'anon', null, 'select * from public.idees');
  await refuse('anon ne lit pas les « Moi aussi »', 'anon', null, 'select * from public.idees_voix');
  await refuse('anon ne lit pas les profils d\'exemple directement', 'anon', null, 'select * from public.profils_exemple');
  await refuse('anon ne propose rien', 'anon', null, `select public.proposer_idee('Un jeu sur les volcans qui grondent')`);
  await refuse('une adresse pas confirmée ne propose rien', 'authenticated', I.nc, `select public.proposer_idee('Un jeu sur les volcans qui grondent')`);
  await refuse('une idée trop courte est refusée', 'authenticated', I.p1, `select public.proposer_idee('Volcan')`);
  await refuse('une idée trop longue aussi', 'authenticated', I.p1, `select public.proposer_idee(repeat('a', 201))`);
  const id1 = (await en('authenticated', I.p1, `select public.proposer_idee('  Un jeu sur les   volcans qui grondent ', '6-7', 'fr') id`))[0].id;
  const id2 = (await en('authenticated', I.p1, `select public.proposer_idee('Un jeu pour apprendre à planter un potager', 'Léo, 7 ans', 'en') id`))[0].id;
  const l1 = (await db.query('select * from public.idees where id = $1', [id1])).rows[0];
  check('l\'idée attend la relecture, espaces nettoyés, tranche d\'âge gardée', l1.etat === 'a-relire' && l1.texte === 'Un jeu sur les volcans qui grondent' && l1.age === '6-7', l1);
  check('un âge qui n\'est pas une tranche (un prénom…) n\'est pas gardé', (await db.query('select age from public.idees where id = $1', [id2])).rows[0].age === null);
  check('pas encore montrée au public', !(await pub()).idees.some(i => i.id === id1));
  check('l\'auteur relit les siennes', (await en('authenticated', I.p1, 'select id from public.idees')).length === 2);
  await vide('un autre parent ne les voit pas', 'authenticated', I.p2, 'select * from public.idees');
  await refuse('écrire une idée sans passer par la fonction', 'authenticated', I.p1, `insert into public.idees (compte_id, texte, etat) values ($1, 'Un jeu déjà accepté tout seul', 'acceptee')`, [I.p1]);
  await en('authenticated', I.p1, `update public.idees set etat = 'acceptee' where id = $1`, [id1]).catch(() => {});
  check('ni s\'accepter soi-même', (await db.query('select etat from public.idees where id = $1', [id1])).rows[0].etat === 'a-relire');
  await refuse('« Moi aussi » sur une idée pas encore relue : refusé', 'authenticated', I.p2, 'select public.moi_aussi($1)', [id1]);
  await refuse('un parent ne relit pas les idées', 'authenticated', I.p1, 'select public.bureau_relire_idee($1, true)', [id1]);
  await refuse('ni ne liste celles du bureau', 'authenticated', I.p1, 'select * from public.bureau_idees()');
  check('le bureau relit : acceptée', (await en('authenticated', ID.adm, 'select public.bureau_relire_idee($1, true) r', [id1]))[0].r === true);
  await en('authenticated', ID.adm, 'select public.bureau_relire_idee($1, false)', [id2]);
  p = await pub();
  const v1 = p.idees.find(i => i.id === id1);
  check('acceptée : montrée, l\'auteur compte pour un parent, sans nom ni compte', v1 && v1.parents === 1 && v1.exemple === null && !('compte_id' in v1), v1);
  check('refusée : jamais montrée', !p.idees.some(i => i.id === id2));
  check('rien de l\'auteur dans ce que lit le public', !JSON.stringify(p).includes(I.p1) && !JSON.stringify(p).includes('i1@'));
  check('« Moi aussi » rend le nombre de parents', (await en('authenticated', I.p2, 'select public.moi_aussi($1) n', [id1]))[0].n === 2);
  check('une seule fois par parent', (await en('authenticated', I.p2, 'select public.moi_aussi($1) n', [id1]))[0].n === 2);
  await refuse('pas de « Moi aussi » écrit à la main', 'authenticated', I.p3, 'insert into public.idees_voix (idee_id, compte_id) values ($1, $2)', [id1, I.p3]);
  await refuse('ni au nom d\'un profil d\'exemple', 'authenticated', I.p3, `insert into public.idees_voix (idee_id, exemple) values ($1, 'sofia')`, [id1]);
  check('je relis mes « Moi aussi », pas ceux des autres', (await en('authenticated', I.p2, 'select * from public.idees_voix')).every(v => v.compte_id === I.p2));
  await en('authenticated', I.p3, 'select public.moi_aussi($1)', [id1]);
  const sofia = 'e0000000-0000-4000-8000-000000000001';
  await en('authenticated', I.p3, 'select public.moi_aussi($1)', [sofia]);
  p = await pub();
  check('le classement suit les parents seulement : 3 parents devant 2 profils d\'exemple', p.idees[0].id === id1 && p.idees[0].parents === 3, p.idees.slice(0, 2).map(i => [i.texte, i.parents, i.exemples.length]));
  const s1 = p.idees.find(i => i.id === sofia);
  check('l\'idée de Sofia : 1 parent, et 2 profils d\'exemple à part', s1.parents === 1 && s1.exemples.length === 2, s1);
  check('retirer son « Moi aussi »', (await en('authenticated', I.p3, 'select public.moi_aussi($1, false) n', [sofia]))[0].n === 0);
  const bi = await en('authenticated', ID.adm, 'select * from public.bureau_idees()');
  const b1 = bi.find(i => i.id === id1);
  check('le bureau voit tout, parents et profils d\'exemple séparés, sans adresse', bi.length === 8 && b1.parents === 3 && b1.exemples === 0 && bi.find(i => i.id === sofia).exemples === 2 && !JSON.stringify(bi).includes('@'), b1);
  await refuse('un parent ne marque pas « Sorti »', 'authenticated', I.p1, `select public.bureau_sortie_idee($1, 'chasseur-dragons')`, [id1]);
  await refuse('un nom de jeu étrange est refusé', 'authenticated', ID.adm, `select public.bureau_sortie_idee($1, '../x')`, [id1]);
  await en('authenticated', ID.adm, `select public.bureau_sortie_idee($1, 'chasseur-dragons')`, [id1]);
  p = await pub();
  const so = p.idees.find(i => i.id === id1);
  check('« Sorti » avec le jeu, rangée après les autres', so.etat === 'sortie' && so.jeu === 'chasseur-dragons' && p.idees[p.idees.length - 1].id === id1, so);
  await refuse('plus de « Moi aussi » sur une idée sortie', 'authenticated', I.p1, 'select public.moi_aussi($1)', [id1]);
  await en('authenticated', I.p1, 'delete from public.idees where id = $1', [id1]);
  check('une idée sortie ne se retire pas', (await db.query('select count(*)::int n from public.idees where id = $1', [id1])).rows[0].n === 1);
  await en('authenticated', I.p2, 'delete from public.idees where id = $1', [id2]);
  check('ni par un autre parent', (await db.query('select count(*)::int n from public.idees where id = $1', [id2])).rows[0].n === 1);
  await en('authenticated', I.p1, 'delete from public.idees where id = $1', [id2]);
  check('l\'auteur retire la sienne', (await db.query('select count(*)::int n from public.idees where id = $1', [id2])).rows[0].n === 0);
  for (let k = 0; k < 5; k++) await en('authenticated', I.p3, `select public.proposer_idee('Une idée de jeu numéro ${k}')`);
  await refuse('garde-fou : pas plus de 5 idées en attente', 'authenticated', I.p3, `select public.proposer_idee('Une idée de jeu de trop')`);
  await db.query(`update public.profils_exemple set actif = false where id = 'sofia'`);
  p = await pub();
  check('un profil d\'exemple retiré disparaît avec son idée et ses « Moi aussi »', !p.idees.some(i => i.exemple === 'sofia' || i.exemples.includes('sofia')) && p.profils.length === 5, p.idees.map(i => i.exemples));
  await db.query(`update public.profils_exemple set actif = true where id = 'sofia'`);

  console.log('Les sondages');
  await refuse('un parent n\'ouvre pas de sondage', 'authenticated', I.p1, `select public.bureau_creer_sondage('{"fr":"Quel jeu ?"}', '[{"fr":"a"},{"fr":"b"}]')`);
  await refuse('un seul choix : refusé', 'authenticated', ID.adm, `select public.bureau_creer_sondage('{"fr":"Quel jeu ?"}', '[{"fr":"a"}]')`);
  const sd = (await en('authenticated', ID.adm, `select public.bureau_creer_sondage('{"fr":"Quel monde explorer ensuite ?","en":"Which world next?"}', '[{"fr":"La mer","en":"The sea"},{"fr":"L''espace","en":"Space"},{"fr":"La forêt"}]') id`))[0].id;
  let sp = (await en('anon', null, 'select public.sondages_publics() r'))[0].r;
  check('le sondage ouvert se lit sans compte, ses choix numérotés', sp.length === 1 && sp[0].ouvert && sp[0].choix.map(c => c.id).join() === 'c1,c2,c3' && sp[0].choix[2].en === null && sp[0].total === 0, sp);
  await refuse('anon ne répond pas', 'anon', null, `select public.repondre_sondage($1, 'c1')`, [sd]);
  await refuse('un choix inconnu est refusé', 'authenticated', I.p1, `select public.repondre_sondage($1, 'c9')`, [sd]);
  await en('authenticated', I.p1, `select public.repondre_sondage($1, 'c1')`, [sd]);
  await en('authenticated', I.p1, `select public.repondre_sondage($1, 'c2')`, [sd]);
  await en('authenticated', I.p2, `select public.repondre_sondage($1, 'c2')`, [sd]);
  sp = (await en('anon', null, 'select public.sondages_publics() r'))[0].r;
  check('une réponse par parent, modifiable', sp[0].total === 2 && sp[0].totaux.c2 === 2 && !sp[0].totaux.c1, sp[0]);
  check('je relis ma réponse, pas celle des autres', (await en('authenticated', I.p1, 'select * from public.sondages_reponses')).length === 1);
  await refuse('pas de réponse écrite à la main', 'authenticated', I.p3, `insert into public.sondages_reponses (sondage_id, compte_id, choix) values ($1, $2, 'c1')`, [sd, I.p3]);
  await refuse('un parent ne ferme pas le sondage', 'authenticated', I.p1, 'select public.bureau_fermer_sondage($1)', [sd]);
  check('le bureau le ferme', (await en('authenticated', ID.adm, 'select public.bureau_fermer_sondage($1) r', [sd]))[0].r === true);
  await refuse('fermé : on ne répond plus', 'authenticated', I.p3, `select public.repondre_sondage($1, 'c1')`, [sd]);
  sp = (await en('anon', null, 'select public.sondages_publics() r'))[0].r;
  check('fermé : ses résultats restent lisibles', sp.length === 1 && sp[0].ouvert === false && sp[0].totaux.c2 === 2, sp);
  const bs = (await en('authenticated', ID.adm, 'select public.bureau_sondages() r'))[0].r;
  check('le bureau lit les sondages et leurs totaux', bs.length === 1 && bs[0].total === 2, bs);

  console.log('Effacer son compte emporte ses idées, ses « Moi aussi » et ses réponses');
  await en('authenticated', I.p2, 'select public.effacer_mon_compte()');
  const r2 = (await db.query(`select (select count(*)::int from public.idees_voix where compte_id = $1) v, (select count(*)::int from public.sondages_reponses where compte_id = $1) s`, [I.p2])).rows[0];
  check('plus rien du compte effacé', r2.v === 0 && r2.s === 0, r2);
}

console.log('Le retour du parent : le pouce, la question à 7 jours, « Un avis ? »');
{
  const R = { m1: '30000000-0000-4000-8000-000000000001', m2: '30000000-0000-4000-8000-000000000002' };
  await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${R.m1}', 'm1@exemple.test', now()), ('${R.m2}', 'm2@exemple.test', now())`);
  const sans = (await en('anon', null, `select public.envoyer_message('  Le jeu des cochons plante sur ma tablette  ', false, 'fr', 'tablette', '0.12.26') id`))[0].id;
  const l1 = (await db.query('select * from public.messages_parents where id = $1', [sans])).rows[0];
  check('sans compte : le message est gardé, espaces nettoyés, rattaché à personne', l1.texte === 'Le jeu des cochons plante sur ma tablette' && l1.compte_id === null && l1.format === 'tablette' && l1.version === '0.12.26', l1);
  await refuse('sans compte, « Me répondre » est refusé', 'anon', null, `select public.envoyer_message('Bonjour', true)`);
  await refuse('un message vide est refusé', 'anon', null, `select public.envoyer_message('   ')`);
  await refuse('un message trop long est refusé', 'anon', null, `select public.envoyer_message(repeat('x', 2001))`);
  const nonRat = (await en('authenticated', R.m1, `select public.envoyer_message('Connecté, sans réponse voulue', false) id`))[0].id;
  check('connecté sans « Me répondre » : rattaché à personne', (await db.query('select compte_id from public.messages_parents where id = $1', [nonRat])).rows[0].compte_id === null);
  const rep = (await en('authenticated', R.m1, `select public.envoyer_message('Merci de me répondre', true, 'en', 'pas-un-format') id`))[0].id;
  const l2 = (await db.query('select * from public.messages_parents where id = $1', [rep])).rows[0];
  check('« Me répondre » : le compte est rattaché, un format inconnu n\'est pas gardé', l2.compte_id === R.m1 && l2.langue === 'en' && l2.format === null, l2);
  await refuse('anon ne relit pas les messages', 'anon', null, 'select * from public.messages_parents');
  check('le parent relit les siens (ceux avec « Me répondre »)', (await en('authenticated', R.m1, 'select texte from public.messages_parents')).map(x => x.texte).join() === 'Merci de me répondre');
  await vide('un autre parent ne voit rien', 'authenticated', R.m2, 'select * from public.messages_parents');
  await refuse('pas d\'écriture à la main', 'authenticated', R.m2, `insert into public.messages_parents (texte) values ('x')`);
  await en('authenticated', R.m1, 'update public.messages_parents set texte = $1', ['changé']).catch(() => {});
  check('ni de changement à la main', (await db.query('select texte from public.messages_parents where id = $1', [rep])).rows[0].texte === 'Merci de me répondre');
  await refuse('un parent ne lit pas le bureau des messages', 'authenticated', R.m1, 'select * from public.bureau_messages()');
  await refuse('ni ne les marque lus', 'authenticated', R.m1, 'select public.bureau_message_lu($1)', [sans]);
  let bm = await en('authenticated', ID.adm, 'select * from public.bureau_messages()');
  check('le bureau lit tout, l\'adresse seulement pour « Me répondre »', bm.length === 3 && bm.find(m => m.id === rep).email === 'm1@exemple.test' && bm.find(m => m.id === sans).email === null && bm.find(m => m.id === nonRat).email === null, bm);
  check('le bureau marque lu', (await en('authenticated', ID.adm, 'select public.bureau_message_lu($1) r', [sans]))[0].r === true);
  bm = await en('authenticated', ID.adm, 'select * from public.bureau_messages()');
  check('les messages lus passent après les autres', bm[bm.length - 1].id === sans && bm[bm.length - 1].lu_le !== null, bm.map(m => [m.texte, m.lu_le]));

  // Le pouce et la question à 7 jours : des faits d'usage, notés par noter_usage.
  const jour = new Date().toISOString().slice(0, 10);
  const A1 = '6f1c2a3b-4d5e-4f60-8a7b-0000000000a1', A2 = '6f1c2a3b-4d5e-4f60-8a7b-0000000000a2';
  const E1 = '7b000000-0000-4000-8000-000000000001', E2 = '7b000000-0000-4000-8000-000000000002';
  const n = (await en('anon', null, 'select public.noter_usage($1::jsonb) n', [JSON.stringify([
    { jour, appareil: A1, profil: E1, evt: 'avis_pouce', jeu: 'pluie-de-cochons', details: { oui: true, ou: 'parent' } },
    { jour, appareil: A1, profil: E1, evt: 'avis_pouce', jeu: 'tour-aimants', details: { oui: false, ou: 'soir' } },
    { jour, appareil: A1, profil: E2, evt: 'avis_pouce', jeu: 'pluie-de-cochons', details: { oui: true, ou: 'soir' } },
    { jour, appareil: A2, evt: 'avis_pouce', jeu: 'pluie-de-cochons', details: { oui: false, ou: 'parent' } },
    { jour, appareil: A2, evt: 'avis_pouce', jeu: 'pluie-de-cochons', details: { oui: 'peut-etre' } },
    { jour, appareil: A1, profil: E1, evt: 'rejouer_semaine', details: { reponse: 'non' } },
    { jour, appareil: A1, profil: E1, evt: 'rejouer_semaine', details: { reponse: 'oui' } },
    { jour, appareil: A1, profil: E2, evt: 'rejouer_semaine', details: { reponse: 'nsp' } },
    { jour, appareil: A2, evt: 'rejouer_semaine', details: { reponse: 'oui' } },
    { jour, appareil: A2, evt: 'rejouer_semaine', details: { reponse: 'pas-une-reponse' } }])]))[0].n;
  check('noter_usage accepte les deux nouveaux faits sans changement', n === 10, n);
  await refuse('un parent ne lit pas les retours', 'authenticated', R.m1, 'select public.bureau_retours(90)');
  await refuse('anon non plus', 'anon', null, 'select public.bureau_retours(90)');
  const rt = (await en('authenticated', ID.adm, 'select public.bureau_retours(90) r'))[0].r;
  const pl = rt.pouces.find(x => x.jeu === 'pluie-de-cochons'), to = rt.pouces.find(x => x.jeu === 'tour-aimants');
  check('les pouces par jeu : oui, pas trop, d\'où, combien d\'enfants ; une valeur étrange ne compte pas', pl.oui === 2 && pl.non === 1 && pl.total === 3 && pl.parent === 2 && pl.soir === 1 && pl.enfants === 3 && to.non === 1 && rt.pouces[0].jeu === 'pluie-de-cochons', rt.pouces);
  check('à 7 jours : une réponse par enfant, la dernière', rt.j7.oui === 2 && rt.j7.non === 0 && rt.j7.nsp === 1, rt.j7);

  console.log('Les premiers pas dans le bureau');
  await en('anon', null, 'select public.noter_usage($1::jsonb)', [JSON.stringify([
    { jour, appareil: A1, evt: 'premiers_pas_vu', details: { ou: 'pret' } },
    { jour, appareil: A1, evt: 'premiers_pas_vu', details: { ou: 'pret' } },
    { jour, appareil: A2, evt: 'premiers_pas_vu', details: { ou: 'carnet' } },
    { jour, appareil: A1, evt: 'premiers_pas_action', details: { pas: 'enfant', ou: 'pret' } },
    { jour, appareil: A2, evt: 'premiers_pas_action', details: { pas: 'parent', ou: 'carnet' } },
    { jour, appareil: A2, evt: 'premiers_pas_action', details: { pas: 'parent', ou: 'compte' } },
    { jour, appareil: A1, evt: 'premiers_pas_fait', details: { pas: 'enfant' } },
    { jour, appareil: A2, evt: 'premiers_pas_pas_pour_moi', details: { pas: 'appareil' } },
    { jour, appareil: A2, evt: 'premiers_pas_masque' }])]);
  await refuse('un parent ne lit pas les premiers pas', 'authenticated', R.m1, 'select public.bureau_premiers_pas(90)');
  await refuse('anon non plus', 'anon', null, 'select public.bureau_premiers_pas(90)');
  const pp = (await en('authenticated', ID.adm, 'select public.bureau_premiers_pas(90) r'))[0].r;
  const pe = pp.pas[0], pa = pp.pas[1], pr = pp.pas[2];
  check('les premiers pas : vus, touchés, faits, « pas pour moi », masqués, en appareils distincts',
    pp.vu_pret === 1 && pp.vu_carnet === 1 && pp.masque === 1 && pe.pas === 'enfant' && pe.action_pret === 1 && pe.faits === 1
    && pa.pas_pour_moi === 1 && pr.action_carnet === 1 && pr.action_compte === 1 && pr.faits === 0, pp);

  console.log('Effacer son compte emporte ses messages');
  await en('authenticated', R.m1, 'select public.effacer_mon_compte()');
  check('plus de message du compte effacé, les autres restent', (await db.query('select count(*)::int n from public.messages_parents')).rows[0].n === 2);

  console.log('Un message sans compte est gardé 12 mois');
  await db.query("insert into public.messages_parents (texte, cree_le) values ('vieux', now() - interval '13 months'), ('presque', now() - interval '11 months')");
  await db.query("insert into public.messages_parents (texte, cree_le, compte_id) values ('vieux, avec réponse', now() - interval '13 months', $1)", [R.m2]);
  await en('anon', null, `select public.envoyer_message('Un de plus')`);
  const restent = (await db.query('select texte from public.messages_parents')).rows.map(r => r.texte);
  check('plus vieux que 12 mois sans compte : effacé au fil des envois', !restent.includes('vieux') && restent.includes('presque') && restent.includes('Un de plus'), restent);
  check('rattaché à un compte : gardé (il part avec le compte)', restent.includes('vieux, avec réponse'), restent);
}

console.log('Plusieurs adultes, une maison');
{
  const P = '40000000-0000-4000-8000-000000000001', Q = '40000000-0000-4000-8000-000000000002',
    R = '40000000-0000-4000-8000-000000000003', S = '40000000-0000-4000-8000-000000000004';
  await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('${P}', 'paul@exemple.test', now(), '{"synchro": true}'), ('${Q}', 'quentin@exemple.test', now(), '{}'),
    ('${R}', 'rose@exemple.test', now(), '{"synchro": true}'), ('${S}', 'sam@exemple.test', now(), '{"synchro": true}')`);
  await refuse('inviter sans maison en ligne : refusé', 'authenticated', P, 'select public.inviter_adulte()');
  await en('authenticated', P, `select public.pousser_foyer('{"pin":"p","enfants":[{"id":"malo"}]}', 0)`);
  await en('authenticated', R, `select public.pousser_foyer('{"pin":"r"}', 0)`);
  const code = (await en('authenticated', P, 'select public.inviter_adulte() c'))[0].c;
  check('un lien : 32 signes au hasard', /^[0-9a-f]{32}$/.test(code), code);
  await refuse('anon ne crée pas de lien', 'anon', null, 'select public.inviter_adulte()');
  const vu = (await en('anon', null, 'select public.voir_invitation($1) v', [code]))[0].v;
  check('le lien se lit sans compte : adresse masquée seulement', vu.valable === true && vu.maison === 'p•••@exemple.test', vu);
  check('un faux lien ne dit rien', (await en('anon', null, `select public.voir_invitation('0123456789abcdef0123456789abcdef') v`))[0].v.valable === false);
  await refuse('anon ne rejoint pas', 'anon', null, 'select public.rejoindre_maison($1)', [code]);
  await refuse('anon ne lit pas les adultes', 'anon', null, 'select * from public.foyer_adultes');
  await refuse('lire la table des liens : refusé', 'authenticated', Q, 'select * from public.invitations_adulte');
  await refuse('s\'ajouter soi-même à une maison : refusé', 'authenticated', Q, `insert into public.foyer_adultes (compte_id, foyer_id) values ($1, $2)`, [Q, P]);
  await vide('avant le lien, Quentin ne voit pas la maison de Paul', 'authenticated', Q, 'select * from public.foyers');
  await refuse('un lien inventé ne fait rien rejoindre', 'authenticated', Q, `select public.rejoindre_maison('0123456789abcdef0123456789abcdef')`);
  await en('authenticated', Q, 'select public.rejoindre_maison($1)', [code]);
  check('Quentin rejoint : il lit la maison de Paul', (await en('authenticated', Q, 'select etat from public.foyers'))[0].etat.pin === 'p');
  check('rejoindre active sa copie en ligne', (await db.query('select synchro from public.comptes where id = $1', [Q])).rows[0].synchro === true);
  check('le lien ne sert qu\'une fois', (await en('anon', null, 'select public.voir_invitation($1) v', [code]))[0].v.valable === false);
  await refuse('rejouer le lien : refusé', 'authenticated', S, 'select public.rejoindre_maison($1)', [code]);
  check('Quentin écrit dans la maison (version 2)', Number((await en('authenticated', Q, `select public.pousser_foyer('{"pin":"q","enfants":[{"id":"malo"}]}', 1) v`))[0].v) === 2);
  check('Paul relit ce que Quentin a écrit', (await en('authenticated', P, 'select etat from public.foyers'))[0].etat.pin === 'q');
  await refuse('Quentin ne crée pas de seconde maison', 'authenticated', Q, `select public.pousser_foyer('{"pin":"x"}', 0)`);
  await vide('Rose ne voit pas la maison partagée', 'authenticated', R, `select * from public.foyers where compte_id = '${P}'`);
  await en('authenticated', R, `update public.foyers set etat = '{"pin":"pirate"}' where compte_id = $1`, [P]);
  check('Rose ne la modifie pas', (await db.query('select etat from public.foyers where compte_id = $1', [P])).rows[0].etat.pin === 'q');
  const ad = await en('authenticated', Q, 'select * from public.adultes_maison()');
  check('les adultes : Paul (créateur) puis Quentin (moi)', ad.length === 2 && ad[0].email === 'paul@exemple.test' && ad[0].createur && ad[1].moi, ad);
  await vide('Rose ne voit pas les adultes des autres', 'authenticated', R, 'select * from public.adultes_maison()');
  await en('authenticated', P, `delete from public.foyers where compte_id = $1`, [P]);
  check('maison partagée : Paul ne l\'efface pas d\'un geste', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [P])).rows[0].n === 1);
  await refuse('maison partagée : Paul ne coupe pas la copie en ligne', 'authenticated', P, 'select public.poser_synchro(false)');
  await en('authenticated', Q, 'select public.retirer_adulte($1)', [P]);
  check('Quentin ne retire pas Paul', (await en('authenticated', P, 'select * from public.adultes_maison()')).length === 2);
  // Rose rejoint aussi ; sa propre copie s'efface (son appareil garde la sienne).
  const code2 = (await en('authenticated', Q, 'select public.inviter_adulte() c'))[0].c;
  await en('authenticated', R, 'select public.rejoindre_maison($1)', [code2]);
  check('Rose rejoint : sa propre copie en ligne s\'efface', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [R])).rows[0].n === 0);
  check('Rose lit la maison', (await en('authenticated', R, 'select etat from public.foyers'))[0].etat.pin === 'q');
  await en('authenticated', P, 'select public.retirer_adulte($1)', [R]);
  await vide('Paul retire Rose : elle ne lit plus la maison', 'authenticated', R, 'select * from public.foyers');
  check('Rose retirée peut recréer sa maison', Number((await en('authenticated', R, `select public.pousser_foyer('{"pin":"r2"}', 0) v`))[0].v) === 1);
  // Une maison partagée ne se fond pas dans une autre.
  const code3 = (await en('authenticated', R, 'select public.inviter_adulte() c'))[0].c;
  await refuse('Paul, qui a des adultes chez lui, ne rejoint pas une autre maison', 'authenticated', P, 'select public.rejoindre_maison($1)', [code3]);
  await en('authenticated', Q, 'select public.quitter_maison()');
  await vide('Quentin quitte : il ne lit plus la maison', 'authenticated', Q, 'select * from public.foyers');
  await vide('plus d\'adultes : la liste est vide', 'authenticated', P, 'select * from public.adultes_maison()');
  // Paul efface son compte : la maison passe à l'adulte arrivé le premier.
  const code4 = (await en('authenticated', P, 'select public.inviter_adulte() c'))[0].c;
  await en('authenticated', S, 'select public.rejoindre_maison($1)', [code4]);
  const code5 = (await en('authenticated', S, 'select public.inviter_adulte() c'))[0].c;
  await en('authenticated', Q, 'select public.rejoindre_maison($1)', [code5]);
  await en('authenticated', P, 'select public.effacer_mon_compte()');
  check('Paul parti : la maison est à Sam', (await en('authenticated', S, 'select compte_id, etat from public.foyers'))[0]?.compte_id === S);
  check('Quentin la lit toujours', (await en('authenticated', Q, 'select etat from public.foyers'))[0]?.etat.pin === 'q');
  const ad2 = await en('authenticated', Q, 'select email, createur from public.adultes_maison()');
  check('les adultes : Sam (créateur) puis Quentin', ad2.length === 2 && ad2[0].email === 'sam@exemple.test' && ad2[0].createur, ad2);
  for (let i = 0; i < 5; i++) await en('authenticated', S, 'select public.inviter_adulte()');
  await refuse('cinq liens en cours au plus', 'authenticated', S, 'select public.inviter_adulte()');
}

console.log('Inviter un autre parent : code court, réunir, essais comptés');
{
  const J = '50000000-0000-4000-8000-000000000001', A = '50000000-0000-4000-8000-000000000002',
    X = '50000000-0000-4000-8000-000000000003', V = '50000000-0000-4000-8000-000000000004';
  await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
    ('${J}', 'julien@exemple.test', now(), '{"synchro": true}', '{"provider": "google"}'),
    ('${A}', 'xyz@privaterelay.appleid.com', now(), '{}', '{"provider": "apple"}'),
    ('${X}', 'pirate@exemple.test', now(), '{}', '{}'), ('${V}', 'vide@exemple.test', now(), '{}', '{}')`);
  await en('authenticated', J, `select public.pousser_foyer('{"pin":"j","enfants":[{"id":"j1","enfant":{"nom":"Joshua","age":8}}]}', 0)`);
  // Ava avait déjà sa maison en ligne, avec son Joshua.
  await en('authenticated', A, 'select public.poser_synchro(true)');
  await en('authenticated', A, `select public.pousser_foyer('{"pin":"a","enfants":[{"id":"a1","enfant":{"nom":"Josh","age":8}}]}', 0)`);
  const inv = (await en('authenticated', J, 'select public.inviter_parent() i'))[0].i;
  check('une invitation : un code court de 6 signes lisibles et le long', /^[A-HJ-NP-Z2-9]{6}$/.test(inv.court) && /^[0-9a-f]{32}$/.test(inv.code), inv);
  await refuse('anon ne lit pas un code court', 'anon', null, 'select public.voir_invitation($1)', [inv.court]);
  const tape = inv.court.slice(0, 3).toLowerCase() + ' ' + inv.court.slice(3);
  const vu = (await en('authenticated', A, 'select public.voir_invitation($1) v', [tape]))[0].v;
  check('le code tapé en minuscules avec une espace marche', vu.valable === true, vu);
  check('connecté : les enfants de la maison qui invite', vu.enfants.length === 1 && vu.enfants[0].nom === 'Joshua' && vu.enfants[0].id === 'j1', vu);
  check('sa maison n\'est pas partagée', vu.partagee === false, vu);
  const vuAnon = (await en('anon', null, 'select public.voir_invitation($1) v', [inv.code]))[0].v;
  check('le lien long, sans compte : pas les enfants', vuAnon.valable === true && !('enfants' in vuAnon), vuAnon);
  check('rejoindre en gardant sa copie', (await en('authenticated', A, 'select public.rejoindre_maison($1, $2, true) r', [inv.court, 'Ava']))[0].r === 'ok');
  check('Ava lit la maison de Julien', (await en('authenticated', A, 'select etat from public.foyers'))[0].etat.pin === 'j');
  const ancienne = (await en('authenticated', A, 'select public.ancienne_maison() m'))[0].m;
  check('son ancienne maison attend d\'être réunie', ancienne && ancienne.pin === 'a', ancienne);
  check('Julien ne la voit pas', (await en('authenticated', J, 'select etat from public.foyers')).length === 1);
  await en('authenticated', A, 'select public.finir_rejoindre()');
  check('réunie : elle s\'efface', (await en('authenticated', A, 'select public.ancienne_maison() m'))[0].m === null);
  check('la maison de Julien reste', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [J])).rows[0].n === 1);
  const ad = await en('authenticated', J, 'select * from public.adultes_maison()');
  check('les adultes : le nom d\'Ava et sa façon de se connecter', ad.length === 2 && ad[1].nom === 'Ava' && ad[1].methode === 'apple' && ad[0].methode === 'google' && ad[1].depuis, ad);
  await en('authenticated', A, `select public.nommer_adulte('Ava M.')`);
  check('Ava change son nom', (await en('authenticated', J, 'select nom from public.adultes_maison()'))[1].nom === 'Ava M.');
  await en('authenticated', J, `select public.nommer_adulte('Julien')`);
  check('le créateur n\'a pas de ligne à nommer : rien ne change', (await en('authenticated', J, 'select nom from public.adultes_maison()'))[0].nom === null);
  // Un code faux : compté, 10 par heure.
  await en('authenticated', V, 'select public.poser_synchro(true)');
  check('un code court faux : « perime », sans erreur', (await en('authenticated', V, `select public.rejoindre_maison('ZZZZZZ', null, true) r`))[0].r === 'perime');
  for (let i = 0; i < 9; i++) await en('authenticated', X, `select public.voir_invitation('ZZZZZ${'ABCDEFGHJ'[i]}')`);
  check('neuf essais faux : encore permis', (await en('authenticated', X, `select public.voir_invitation('ZZZZZZ') v`))[0].v.valable === false);
  const inv2 = (await en('authenticated', J, 'select public.inviter_parent() i'))[0].i;
  await refuse('au-delà de dix : refusé, même le bon code', 'authenticated', X, 'select public.voir_invitation($1)', [inv2.court]);
  await refuse('rejoindre aussi', 'authenticated', X, 'select public.rejoindre_maison($1, null, true)', [inv2.court]);
  check('les autres comptes ne sont pas gênés', (await en('authenticated', V, 'select public.voir_invitation($1) v', [inv2.court]))[0].v.valable === true);
  await refuse('lire les essais : refusé', 'authenticated', X, 'select * from public.essais_invitation');
  await en('authenticated', X, 'select public.annuler_invitations()');
  check('un autre compte n\'annule pas les invitations de Julien', (await en('authenticated', V, 'select public.voir_invitation($1) v', [inv2.court]))[0].v.valable === true);
  await en('authenticated', A, 'select public.annuler_invitations()');
  check('Ava, adulte de la maison, les annule', (await en('authenticated', V, 'select public.voir_invitation($1) v', [inv2.code]))[0].v.valable === false);
  // Les pages d'avant : sans p_garder, la copie de celui qui rejoint s'efface comme avant.
  await en('authenticated', V, `select public.pousser_foyer('{"pin":"v"}', 0)`);
  const inv3 = (await en('authenticated', J, 'select public.inviter_parent() i'))[0].i;
  await en('authenticated', V, 'select public.rejoindre_maison($1)', [inv3.code]);
  check('sans p_garder : effacée tout de suite', (await db.query('select count(*)::int n from public.foyers where compte_id = $1', [V])).rows[0].n === 0);
}

console.log(`\n${ok} vérifications passées, ${ko} en échec.`);
process.exit(ko ? 1 : 0);
