-- Compléter les mesures pour le jalon 1 de la roadmap (indicateurs : inscription, profil enfant créé, sessions et durée,
-- fin ou abandon de partie, retours par jour ; activation = profil créé + premier jeu lancé, retour en semaine 2,
-- sessions par semaine et par enfant, jeux les plus joués, abandons).
-- Ce qui change :
--   * une colonne profil : un numéro tiré au hasard sur l'appareil pour chaque enfant (docs/usage.js), jamais tiré de son
--     prénom ni de son id, renouvelé avec le numéro de l'appareil. Il sert à compter les parties par enfant sans savoir qui ;
--   * de nouveaux faits, déjà acceptés par noter_usage (un mot en minuscules) : profil_cree ({ premier }), et dans
--     jeu_fini, pour un jeu qui a le kit, { kit: true, manches: n } (les fins de manche dites par le jeu pendant la partie) ;
--   * le bureau lit en plus : l'activation, les parties par enfant chaque semaine, les abandons par jeu, chaque jour
--     les appareils actifs, nouveaux et revenus, les inscriptions (comptées dans la table des comptes : rien de plus n'est
--     envoyé par les appareils), et le retour en semaine 2.
-- Une partie abandonnée : l'enfant est sorti lui-même d'un jeu qui a le kit, avant la première fin de manche. Comptée
-- seulement pour un jeu qui dit ses fins de manche (au moins une fin de manche notée dans la période) ; sinon « on ne sait pas ».

alter table public.usage_evenements add column profil uuid;

create or replace function public.noter_usage(p_evts jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if jsonb_typeof(p_evts) <> 'array' or jsonb_array_length(p_evts) > 200 then
    raise exception 'lot refuse' using errcode = '22023';
  end if;
  -- Garde-fou : un envoi en rafale (quelqu'un qui écrit en boucle) ne remplit pas la base.
  if (select count(*) from public.usage_evenements where recu_le > now() - interval '10 minutes') > 50000 then
    raise exception 'trop d''evenements' using errcode = 'P0001';
  end if;
  insert into public.usage_evenements (jour, appareil, profil, evt, jeu, age, format, langue, version, details)
  select (e ->> 'jour')::date, (e ->> 'appareil')::uuid, nullif(e ->> 'profil', '')::uuid, e ->> 'evt',
         nullif(e ->> 'jeu', ''), nullif(e ->> 'age', ''), nullif(e ->> 'format', ''), nullif(e ->> 'langue', ''),
         left(e ->> 'version', 30), coalesce(e -> 'details', '{}'::jsonb)
  from jsonb_array_elements(p_evts) e
  where jsonb_typeof(e) = 'object'
    and coalesce(e ->> 'jour', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and (e ->> 'jour')::date between current_date - 60 and current_date + 1
    and coalesce(e ->> 'appareil', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (e ->> 'profil' is null or e ->> 'profil' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    and coalesce(e ->> 'evt', '') ~ '^[a-z_]{1,40}$'
    and (e ->> 'jeu' is null or e ->> 'jeu' ~ '^[a-z0-9-]{1,60}$')
    and (e ->> 'age' is null or e ->> 'age' in ('4-5', '6-7', '8-10', '11-12'))
    and (e ->> 'format' is null or e ->> 'format' in ('telephone', 'tablette', 'ordi'))
    and (e ->> 'langue' is null or e ->> 'langue' in ('fr', 'en'))
    and (e -> 'details' is null or (jsonb_typeof(e -> 'details') = 'object' and pg_column_size(e -> 'details') < 600));
  get diagnostics n = row_count;
  -- 25 mois au plus. Fait de temps en temps, au fil des envois (un envoi sur cent).
  if random() < 0.01 then
    delete from public.usage_evenements where jour < (current_date - interval '25 months')::date;
  end if;
  return n;
end $$;

-- Les fins de manche d'une partie, lues prudemment comme les minutes (n'importe qui peut écrire ici).
create function public.usage_manches(d jsonb) returns int
language sql immutable set search_path = '' as $f$
  select case when d ->> 'manches' ~ '^\d{1,3}$' then least((d ->> 'manches')::int, 99) else 0 end
$f$;

create or replace function public.bureau_usage(p_jours int default 90) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  depuis date := current_date - greatest(7, least(coalesce(p_jours, 90), 750));
  -- chaque jour : sur 60 jours au plus, pour rester lisible
  depuis_jours date := current_date - least(greatest(7, least(coalesce(p_jours, 90), 750)), 60);
  r jsonb;
begin
  perform public.exiger_admin();
  with
    -- les choix des parents (« refusé », « accepté de nouveau ») portent un numéro neuf chacun : comptés à part
    tout as (select * from public.usage_evenements where jour >= depuis),
    u as (select * from tout where evt not in ('statistiques_refusees', 'statistiques_reprises')),
    ch as (select * from tout where evt in ('statistiques_refusees', 'statistiques_reprises')),
    -- le premier jour où chaque appareil a été vu, sur tout ce qui est gardé (pas seulement la période)
    premiers as (select appareil, min(jour) as premier from public.usage_evenements
                 where evt not in ('statistiques_refusees', 'statistiques_reprises') group by appareil),
    -- les parties de l'enfant (l'essai du parent n'en est pas une)
    lances as (select * from u where evt = 'jeu_lance' and coalesce(details ->> 'essai', '') <> 'true'),
    -- les profils créés dans la période, et s'ils ont lancé un jeu ensuite
    crees as (select profil, min(jour) as cree from u where evt = 'profil_cree' and profil is not null group by profil),
    -- les comptes créés (inscriptions) : la table des comptes, rien de plus n'est envoyé par les appareils
    inscrits as (select (c.cree_le at time zone 'Europe/Paris')::date as jour, u2.email_confirmed_at is not null as confirme
                from public.comptes c left join auth.users u2 on u2.id = c.id
                where (c.cree_le at time zone 'Europe/Paris')::date >= depuis)
  select jsonb_build_object(
    'depuis', depuis,
    'evenements', (select count(*) from u),
    'appareils', (select count(distinct appareil) from u),
    'profils', (select count(distinct profil) from u),
    -- revenus : vus au moins deux jours différents dans la période
    'revenus', (select count(*) from (select appareil from u group by appareil having count(distinct jour) >= 2) x),
    'inscriptions', jsonb_build_object('comptes', (select count(*) from inscrits), 'confirmes', (select count(*) from inscrits where confirme)),
    -- l'activation (roadmap) : un profil créé, puis au moins un jeu lancé pour cet enfant
    'activation', jsonb_build_object(
      'profils', (select count(*) from crees),
      'actives', (select count(*) from crees c where exists (select 1 from lances l where l.profil = c.profil and l.jour >= c.cree)),
      'actives_7j', (select count(*) from crees c where exists (select 1 from lances l where l.profil = c.profil and l.jour between c.cree and c.cree + 6))
    ),
    -- le retour en semaine 2 : les appareils vus pour la première fois il y a au moins 14 jours (dans la période),
    -- et parmi eux ceux revenus entre le 8e et le 14e jour
    'semaine2', jsonb_build_object(
      'appareils', (select count(*) from premiers p where p.premier >= depuis and p.premier <= current_date - 14),
      'revenus', (select count(*) from premiers p where p.premier >= depuis and p.premier <= current_date - 14
                  and exists (select 1 from public.usage_evenements e where e.appareil = p.appareil
                              and e.jour between p.premier + 7 and p.premier + 13
                              and e.evt not in ('statistiques_refusees', 'statistiques_reprises')))
    ),
    'jours', coalesce((select jsonb_agg(j order by j ->> 'jour') from (
      select jsonb_build_object('jour', to_char(d, 'YYYY-MM-DD'),
        'appareils', (select count(distinct appareil) from u where u.jour = d),
        'nouveaux', (select count(*) from premiers p where p.premier = d),
        'revenus', (select count(distinct u.appareil) from u join premiers p on p.appareil = u.appareil where u.jour = d and p.premier < d),
        'profils_crees', (select count(*) from u where u.jour = d and u.evt = 'profil_cree'),
        'inscriptions', (select count(*) from inscrits i where i.jour = d)) as j
      from (select x::date as d from generate_series(greatest(depuis_jours, depuis)::timestamp, current_date::timestamp, interval '1 day') g(x)) dd
    ) t), '[]'::jsonb),
    'semaines', coalesce((select jsonb_agg(s order by s ->> 'semaine') from (
      select jsonb_build_object('semaine', to_char(date_trunc('week', jour), 'YYYY-MM-DD'),
        'appareils', count(distinct appareil),
        'lancements', count(*) filter (where evt = 'jeu_lance'),
        'minutes', coalesce(sum(public.usage_minutes(details)) filter (where evt = 'jeu_fini'), 0),
        -- par enfant : les parties lancées des enfants qui ont un numéro (les appareils d'avant n'en ont pas)
        'profils', count(distinct profil) filter (where evt = 'jeu_lance' and profil is not null and coalesce(details ->> 'essai', '') <> 'true'),
        'parties_profils', count(*) filter (where evt = 'jeu_lance' and profil is not null and coalesce(details ->> 'essai', '') <> 'true')) as s
      from u group by date_trunc('week', jour)) t), '[]'::jsonb),
    'jeux', coalesce((select jsonb_agg(j order by (j ->> 'lancements')::int desc) from (
      select jsonb_build_object('jeu', jeu,
        'lancements', count(*) filter (where evt = 'jeu_lance'),
        'appareils', count(distinct appareil) filter (where evt = 'jeu_lance'),
        'minutes', coalesce(sum(public.usage_minutes(details)) filter (where evt = 'jeu_fini'), 0),
        'parties', count(*) filter (where evt = 'jeu_fini'),
        -- fin ou abandon : les parties de l'enfant dans un jeu qui a le kit
        'parties_kit', count(*) filter (where evt = 'jeu_fini' and details ->> 'kit' = 'true' and coalesce(details ->> 'essai', '') <> 'true'),
        'manches', coalesce(sum(public.usage_manches(details)) filter (where evt = 'jeu_fini' and details ->> 'kit' = 'true'), 0),
        'avec_manche', count(*) filter (where evt = 'jeu_fini' and details ->> 'kit' = 'true' and coalesce(details ->> 'essai', '') <> 'true' and public.usage_manches(details) > 0),
        'abandons', count(*) filter (where evt = 'jeu_fini' and details ->> 'kit' = 'true' and coalesce(details ->> 'essai', '') <> 'true'
                                     and details ->> 'raison' = 'sortie' and public.usage_manches(details) = 0),
        'installes', count(*) filter (where evt = 'jeu_installe'),
        'retires', count(*) filter (where evt = 'jeu_retire'),
        'ranges', count(*) filter (where evt = 'jeu_range'),
        'demandes', count(*) filter (where evt = 'jeu_demande'),
        'fiches', count(*) filter (where evt = 'fiche_ouverte'),
        'idees', count(*) filter (where evt = 'idee_montree'),
        'activites', count(*) filter (where evt = 'activite_ouverte'),
        'activites_appareils', count(distinct appareil) filter (where evt = 'activite_ouverte'),
        'activites_finies', count(*) filter (where evt = 'activite_fermee' and details ->> 'finie' = 'true'),
        'etapes', coalesce((select jsonb_object_agg(e, n) from (
          select details ->> 'etape' as e, count(*) as n from u u2
          where u2.jeu = u.jeu and u2.evt = 'activite_fermee' group by details ->> 'etape') x), '{}'::jsonb)
      ) as j
      from u where jeu is not null group by jeu) t), '[]'::jsonb),
    'fins', coalesce((select jsonb_object_agg(k, n) from (
      select coalesce(details ->> 'raison', '?') as k, count(*) as n from u where evt = 'jeu_fini' group by 1) x), '{}'::jsonb),
    'repartition', jsonb_build_object(
      'age', coalesce((select jsonb_object_agg(coalesce(age, '?'), n) from (select age, count(distinct appareil) n from u group by age) x), '{}'::jsonb),
      'format', coalesce((select jsonb_object_agg(coalesce(format, '?'), n) from (select format, count(distinct appareil) n from u group by format) x), '{}'::jsonb),
      'langue', coalesce((select jsonb_object_agg(coalesce(langue, '?'), n) from (select langue, count(distinct appareil) n from u group by langue) x), '{}'::jsonb)
    ),
    'choix', jsonb_build_object(
      'refus', (select count(*) from ch where evt = 'statistiques_refusees'),
      'reprises', (select count(*) from ch where evt = 'statistiques_reprises'),
      'age', coalesce((select jsonb_object_agg(coalesce(age, '?'), n) from (select age, count(*) n from ch where evt = 'statistiques_refusees' group by age) x), '{}'::jsonb),
      'format', coalesce((select jsonb_object_agg(coalesce(format, '?'), n) from (select format, count(*) n from ch where evt = 'statistiques_refusees' group by format) x), '{}'::jsonb)
    ),
    'vues', coalesce((select jsonb_object_agg(c, n) from (
      select coalesce(details ->> 'cote', '?') as c, count(*) as n from u where evt = 'vue' group by 1) x), '{}'::jsonb)
  ) into r;
  return r;
end $$;

-- ---------- Qui peut appeler quoi ----------
revoke all on function public.noter_usage(jsonb), public.bureau_usage(int), public.usage_manches(jsonb) from public, anon, authenticated;
grant execute on function public.noter_usage(jsonb) to anon, authenticated;
grant execute on function public.bureau_usage(int) to authenticated;
