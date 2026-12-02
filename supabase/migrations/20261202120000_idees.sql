-- Vos idées : la boîte à idées et les sondages (Julien, 2026-11-24, décisions 7, 10 à 13 ; lot 3 du chantier site-contenu).
-- Les familles proposent un jeu en une phrase, disent « Moi aussi » aux idées des autres, répondent de temps en temps à un sondage.
-- Règles :
--   * lire est ouvert à tous, mais seulement par idees_publiques et sondages_publics : jamais les tables elles-mêmes ;
--   * une idée n'est montrée qu'une fois acceptée dans le bureau (enfants, mots, noms) ; « Sorti » quand elle est devenue un jeu ;
--   * proposer, dire « Moi aussi » et répondre demandent un compte à l'adresse confirmée ; un « Moi aussi » par compte et par idée,
--     une réponse par compte et par sondage (modifiable) ; un parent relit et retire les siens ;
--   * aucun prénom ni nom d'enfant n'est demandé : une tranche d'âge facultative (« l'idée de mon enfant ») ;
--   * les profils d'exemple (décisions 10 et 11) sont des lignes de profils_exemple, marquées comme telles partout. Leurs « Moi aussi »
--     sont comptés à part (exemples), jamais dans le nombre de parents, et ne comptent pas dans le classement ;
--   * le bureau lit tout (sans adresse e-mail), accepte ou refuse, marque « Sorti » avec le jeu, ouvre et ferme les sondages.
-- Pourquoi les profils d'exemple sont dans la base (et pas dans un fichier du site) : leurs idées et leurs « Moi aussi » sont dans les mêmes
-- tables que ceux des parents, donc la page, le bureau et les totaux séparés viennent d'une seule lecture, et Julien les retire d'une ligne.

-- ---------- Les profils d'exemple ----------
create table public.profils_exemple (
  id text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  nom text not null check (char_length(nom) between 1 and 40),
  qui jsonb not null default '{}'::jsonb,   -- { fr, en } : une ligne qui dit quel genre de parent il représente
  actif boolean not null default true       -- false : ses idées et ses « Moi aussi » ne se montrent plus
);

-- ---------- Les idées ----------
create table public.idees (
  id uuid primary key default gen_random_uuid(),
  compte_id uuid references public.comptes (id) on delete cascade,
  exemple text references public.profils_exemple (id) on delete cascade,
  texte text not null check (char_length(texte) between 8 and 200),
  traduction text check (char_length(traduction) <= 260),   -- dans l'autre langue, si quelqu'un l'a écrite (profils d'exemple)
  langue text not null default 'fr' check (langue in ('fr', 'en')),
  age text check (age in ('4-5', '6-7', '8-10', '11-12')),  -- « l'idée de mon enfant » : une tranche d'âge, jamais de prénom
  etat text not null default 'a-relire' check (etat in ('a-relire', 'acceptee', 'refusee', 'sortie')),
  jeu text check (jeu ~ '^[a-z0-9-]{1,60}$'),               -- le jeu qu'elle est devenue
  cree_le timestamptz not null default now(),
  relue_le timestamptz,
  sortie_le timestamptz,
  check ((compte_id is null) <> (exemple is null)),
  check ((etat = 'sortie') = (jeu is not null))
);
create index idees_compte on public.idees (compte_id);
create index idees_a_relire on public.idees (cree_le) where etat = 'a-relire';

-- « Moi aussi » : un par compte (ou par profil d'exemple) et par idée.
create table public.idees_voix (
  idee_id uuid not null references public.idees (id) on delete cascade,
  compte_id uuid references public.comptes (id) on delete cascade,
  exemple text references public.profils_exemple (id) on delete cascade,
  cree_le timestamptz not null default now(),
  check ((compte_id is null) <> (exemple is null)),
  unique (idee_id, compte_id),
  unique (idee_id, exemple)
);
create index idees_voix_compte on public.idees_voix (compte_id);

-- ---------- Les sondages ----------
-- Une question et 2 à 6 choix, écrits par Julien en français et en anglais : choix = [{ id, fr, en }].
create table public.sondages (
  id uuid primary key default gen_random_uuid(),
  question jsonb not null check (jsonb_typeof(question) = 'object' and char_length(question->>'fr') between 3 and 200),
  choix jsonb not null check (jsonb_typeof(choix) = 'array' and jsonb_array_length(choix) between 2 and 6),
  ouvert boolean not null default true,
  cree_le timestamptz not null default now(),
  ferme_le timestamptz
);
create table public.sondages_reponses (
  sondage_id uuid not null references public.sondages (id) on delete cascade,
  compte_id uuid not null references public.comptes (id) on delete cascade,
  choix text not null check (choix ~ '^[a-z0-9-]{1,30}$'),
  maj_le timestamptz not null default now(),
  primary key (sondage_id, compte_id)
);

-- ---------- Droits d'accès : rien par défaut ----------
alter table public.profils_exemple enable row level security;
alter table public.idees enable row level security;
alter table public.idees_voix enable row level security;
alter table public.sondages enable row level security;
alter table public.sondages_reponses enable row level security;
revoke all on public.profils_exemple, public.idees, public.idees_voix, public.sondages, public.sondages_reponses from anon, authenticated;

-- Le parent relit les siens. Il n'écrit que par les fonctions (qui posent l'état de relecture et vérifient tout).
grant select, delete on public.idees to authenticated;
grant select on public.idees_voix, public.sondages_reponses to authenticated;
create policy "mes idees, lire" on public.idees for select to authenticated using (compte_id = (select auth.uid()));
create policy "mes idees, retirer" on public.idees for delete to authenticated using (compte_id = (select auth.uid()) and etat <> 'sortie');
create policy "mes moi aussi, lire" on public.idees_voix for select to authenticated using (compte_id = (select auth.uid()));
create policy "mes reponses, lire" on public.sondages_reponses for select to authenticated using (compte_id = (select auth.uid()));

-- Un compte qui écrit : connecté, adresse confirmée.
create function public.exiger_parent() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users u join public.comptes c on c.id = u.id
                 where u.id = auth.uid() and u.email_confirmed_at is not null) then
    raise exception 'adresse a confirmer' using errcode = '42501';
  end if;
end $$;

-- ---------- Proposer une idée ----------
-- Elle part à relire ; le parent dit « Moi aussi » à la sienne d'office (il compte parmi les parents qui la veulent).
create function public.proposer_idee(p_texte text, p_age text default null, p_langue text default 'fr') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t text := regexp_replace(btrim(coalesce(p_texte, '')), '\s+', ' ', 'g');
  n uuid;
begin
  perform public.exiger_parent();
  if char_length(t) < 8 or char_length(t) > 200 then raise exception 'idee trop courte ou trop longue' using errcode = '22023'; end if;
  -- Garde-fous : pas plus de 5 idées en attente de relecture, ni plus de 30 en tout, par compte.
  if (select count(*) from public.idees where compte_id = auth.uid() and etat = 'a-relire') >= 5
     or (select count(*) from public.idees where compte_id = auth.uid()) >= 30 then
    raise exception 'trop d''idees' using errcode = 'P0001';
  end if;
  insert into public.idees (compte_id, texte, langue, age)
    values (auth.uid(), t, case when p_langue = 'en' then 'en' else 'fr' end,
            case when p_age in ('4-5', '6-7', '8-10', '11-12') then p_age end)
    returning id into n;
  insert into public.idees_voix (idee_id, compte_id) values (n, auth.uid());
  return n;
end $$;

-- ---------- « Moi aussi » ----------
-- Seulement sur une idée montrée (acceptée, pas encore sortie). p_oui = false le retire. Rend le nouveau nombre de parents.
create function public.moi_aussi(p_idee uuid, p_oui boolean default true) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform public.exiger_parent();
  if not exists (select 1 from public.idees where id = p_idee and etat = 'acceptee') then
    raise exception 'idee introuvable' using errcode = 'P0002';
  end if;
  if p_oui then
    insert into public.idees_voix (idee_id, compte_id) values (p_idee, auth.uid()) on conflict (idee_id, compte_id) do nothing;
  else
    delete from public.idees_voix where idee_id = p_idee and compte_id = auth.uid();
  end if;
  select count(*) into n from public.idees_voix where idee_id = p_idee and compte_id is not null;
  return n;
end $$;

-- ---------- Répondre à un sondage ----------
-- Une réponse par compte, modifiable tant que le sondage est ouvert.
create function public.repondre_sondage(p_sondage uuid, p_choix text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exiger_parent();
  if not exists (select 1 from public.sondages s where s.id = p_sondage and s.ouvert
                 and exists (select 1 from jsonb_array_elements(s.choix) c where c->>'id' = p_choix)) then
    raise exception 'sondage ferme ou choix inconnu' using errcode = 'P0002';
  end if;
  insert into public.sondages_reponses (sondage_id, compte_id, choix) values (p_sondage, auth.uid(), p_choix)
  on conflict (sondage_id, compte_id) do update set choix = excluded.choix, maj_le = now();
end $$;

-- ---------- Ce que tout le monde lit ----------
-- Les idées montrées, classées par le nombre de parents (les profils d'exemple n'y comptent pas), puis les plus récentes.
-- Pour chaque idée : parents (nombre de comptes), exemples (les profils d'exemple qui ont dit « Moi aussi », à part), l'auteur s'il
-- s'agit d'un profil d'exemple (sinon rien : un parent n'a pas de nom ici). Les profils d'exemple sont décrits une fois, dans profils.
create function public.idees_publiques(p_limite int default 200) returns jsonb
language sql stable security definer set search_path = '' as $$
  with i as (
    select d.*,
      (select count(*) from public.idees_voix v where v.idee_id = d.id and v.compte_id is not null)::int as parents,
      coalesce((select jsonb_agg(v.exemple order by v.cree_le) from public.idees_voix v
                join public.profils_exemple p on p.id = v.exemple and p.actif
                where v.idee_id = d.id), '[]'::jsonb) as exemples
    from public.idees d
    left join public.profils_exemple pe on pe.id = d.exemple
    where d.etat in ('acceptee', 'sortie') and (d.exemple is null or pe.actif)
  )
  select jsonb_build_object(
    'idees', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'texte', texte, 'traduction', traduction, 'langue', langue, 'age', age, 'etat', etat, 'jeu', jeu,
        'cree_le', cree_le, 'sortie_le', sortie_le, 'parents', parents, 'exemples', exemples, 'exemple', exemple)
      order by (etat = 'sortie'), parents desc, cree_le desc)
      from (select * from i order by (etat = 'sortie'), parents desc, cree_le desc limit least(greatest(p_limite, 1), 500)) x), '[]'::jsonb),
    'profils', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nom', nom, 'qui', qui) order by id)
      from public.profils_exemple where actif), '[]'::jsonb)
  )
$$;

-- Les sondages ouverts, et les trois derniers fermés, avec leurs totaux par choix.
create function public.sondages_publics() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'question', s.question, 'choix', s.choix, 'ouvert', s.ouvert, 'cree_le', s.cree_le, 'ferme_le', s.ferme_le,
      'total', (select count(*) from public.sondages_reponses r where r.sondage_id = s.id),
      'totaux', coalesce((select jsonb_object_agg(choix, n) from (select choix, count(*) as n from public.sondages_reponses r
                          where r.sondage_id = s.id group by choix) x), '{}'::jsonb))
    order by s.ouvert desc, s.cree_le desc), '[]'::jsonb)
  from (select * from public.sondages where ouvert
        union all (select * from public.sondages where not ouvert order by ferme_le desc nulls last limit 3)) s
$$;

-- ---------- Le bureau ----------
-- Toutes les idées, sans adresse e-mail : à relire d'abord. Parents et profils d'exemple comptés à part.
create function public.bureau_idees(p_limite int default 500)
returns table (id uuid, texte text, traduction text, langue text, age text, etat text, jeu text, exemple text,
               cree_le timestamptz, relue_le timestamptz, sortie_le timestamptz, parents int, exemples int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exiger_admin();
  return query
    select d.id, d.texte, d.traduction, d.langue, d.age, d.etat, d.jeu, d.exemple, d.cree_le, d.relue_le, d.sortie_le,
      (select count(*) from public.idees_voix v where v.idee_id = d.id and v.compte_id is not null)::int,
      (select count(*) from public.idees_voix v where v.idee_id = d.id and v.exemple is not null)::int
    from public.idees d
    order by (d.etat = 'a-relire') desc, d.cree_le desc
    limit least(p_limite, 2000);
end $$;

-- Accepter (montrer) ou refuser (ne pas montrer). Une idée sortie ne revient pas en arrière par ici.
create function public.bureau_relire_idee(p_idee uuid, p_accepte boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform public.exiger_admin();
  update public.idees set etat = case when p_accepte then 'acceptee' else 'refusee' end, relue_le = now()
    where id = p_idee and etat <> 'sortie';
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- « Sorti » : l'idée est devenue ce jeu. p_jeu null : on défait (elle redevient acceptée).
create function public.bureau_sortie_idee(p_idee uuid, p_jeu text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform public.exiger_admin();
  if p_jeu is not null and p_jeu !~ '^[a-z0-9-]{1,60}$' then raise exception 'jeu' using errcode = '22023'; end if;
  update public.idees set
      etat = case when p_jeu is null then 'acceptee' else 'sortie' end, jeu = p_jeu,
      sortie_le = case when p_jeu is null then null else now() end,
      relue_le = coalesce(relue_le, now())
    where id = p_idee and (p_jeu is not null or etat = 'sortie');
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Ouvrir un sondage : p_question { fr, en }, p_choix [{ fr, en }] (2 à 6). Les identifiants des choix sont posés ici (c1, c2…).
create function public.bureau_creer_sondage(p_question jsonb, p_choix jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c jsonb;
  n uuid;
begin
  perform public.exiger_admin();
  if jsonb_typeof(p_choix) <> 'array' or jsonb_array_length(p_choix) not between 2 and 6
     or exists (select 1 from jsonb_array_elements(p_choix) e where char_length(btrim(coalesce(e->>'fr', ''))) not between 1 and 120) then
    raise exception 'choix' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('id', 'c' || o, 'fr', btrim(e->>'fr'), 'en', nullif(btrim(coalesce(e->>'en', '')), '')) order by o)
    into c from jsonb_array_elements(p_choix) with ordinality as x(e, o);
  insert into public.sondages (question, choix)
    values (jsonb_build_object('fr', btrim(p_question->>'fr'), 'en', nullif(btrim(coalesce(p_question->>'en', '')), '')), c)
    returning id into n;
  return n;
end $$;

create function public.bureau_fermer_sondage(p_sondage uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform public.exiger_admin();
  update public.sondages set ouvert = false, ferme_le = now() where id = p_sondage and ouvert;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Tous les sondages, avec leurs totaux.
create function public.bureau_sondages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exiger_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'question', s.question, 'choix', s.choix, 'ouvert', s.ouvert, 'cree_le', s.cree_le, 'ferme_le', s.ferme_le,
      'total', (select count(*) from public.sondages_reponses r where r.sondage_id = s.id),
      'totaux', coalesce((select jsonb_object_agg(choix, n) from (select choix, count(*) as n from public.sondages_reponses r
                          where r.sondage_id = s.id group by choix) x), '{}'::jsonb))
    order by s.ouvert desc, s.cree_le desc) from public.sondages s), '[]'::jsonb);
end $$;

-- ---------- Qui peut appeler quoi ----------
revoke all on function public.exiger_parent(), public.proposer_idee(text, text, text), public.moi_aussi(uuid, boolean),
  public.repondre_sondage(uuid, text), public.idees_publiques(int), public.sondages_publics(),
  public.bureau_idees(int), public.bureau_relire_idee(uuid, boolean), public.bureau_sortie_idee(uuid, text),
  public.bureau_creer_sondage(jsonb, jsonb), public.bureau_fermer_sondage(uuid), public.bureau_sondages()
  from public, anon, authenticated;
grant execute on function public.idees_publiques(int), public.sondages_publics() to anon, authenticated;
grant execute on function public.proposer_idee(text, text, text), public.moi_aussi(uuid, boolean), public.repondre_sondage(uuid, text),
  public.bureau_idees(int), public.bureau_relire_idee(uuid, boolean), public.bureau_sortie_idee(uuid, text),
  public.bureau_creer_sondage(jsonb, jsonb), public.bureau_fermer_sondage(uuid), public.bureau_sondages() to authenticated;

-- ---------- Les six profils d'exemple et leurs idées ----------
-- Des envies de parents plausibles, pour des jeux qui ouvrent les yeux sur le monde (décision 21). Chacun est marqué « profil d'exemple »
-- partout où il apparaît. Les retirer : update public.profils_exemple set actif = false (ou delete, qui emporte leurs idées et leurs voix).
insert into public.profils_exemple (id, nom, qui) values
  ('sofia',   'Sofia',   '{"fr": "Parent de deux enfants, aime les sorties en forêt", "en": "Parent of two, loves walks in the woods"}'),
  ('karim',   'Karim',   '{"fr": "Parent d''une fille de 8 ans, famille qui parle deux langues", "en": "Parent of an 8-year-old girl, a family that speaks two languages"}'),
  ('helene',  'Hélène',  '{"fr": "Parent de trois enfants, cherche des jeux pour la vie de tous les jours", "en": "Parent of three, looking for games about everyday life"}'),
  ('thomas',  'Thomas',  '{"fr": "Parent d''un garçon de 6 ans qui pose mille questions", "en": "Parent of a 6-year-old boy who asks a thousand questions"}'),
  ('ines',    'Inès',    '{"fr": "Parent d''un enfant de 10 ans, passionné par le ciel", "en": "Parent of a 10-year-old who loves the sky"}'),
  ('bastien', 'Bastien', '{"fr": "Parent de jumeaux, cherche des jeux à deux", "en": "Parent of twins, looking for games for two"}');

insert into public.idees (id, exemple, texte, traduction, langue, age, etat, cree_le, relue_le) values
  ('e0000000-0000-4000-8000-000000000001', 'sofia',
   'Un jeu où l''on suit une goutte d''eau, du nuage à la rivière, puis dans les tuyaux de la maison.',
   'A game where you follow a drop of water, from the cloud to the river, then through the pipes of the house.',
   'fr', null, 'acceptee', '2026-11-26 09:10+00', '2026-11-26 09:10+00'),
  ('e0000000-0000-4000-8000-000000000002', 'karim',
   'Un jeu de voyage pour voir comment vivent les enfants ailleurs : l''école, les repas, les jeux de la cour.',
   'A travel game to see how children live elsewhere: school, meals, playground games.',
   'fr', '8-10', 'acceptee', '2026-11-27 18:40+00', '2026-11-27 18:40+00'),
  ('e0000000-0000-4000-8000-000000000003', 'helene',
   'Un petit marché pour comprendre l''argent : acheter, rendre la monnaie, mettre de côté pour plus tard.',
   'A little market to understand money: buying, giving change, saving for later.',
   'fr', null, 'acceptee', '2026-11-28 12:05+00', '2026-11-28 12:05+00'),
  ('e0000000-0000-4000-8000-000000000004', 'thomas',
   'Un jeu pour voir ce qui se passe dans le corps quand on mange, quand on court et quand on dort.',
   'A game to see what happens in the body when you eat, run and sleep.',
   'fr', '6-7', 'acceptee', '2026-11-29 07:50+00', '2026-11-29 07:50+00'),
  ('e0000000-0000-4000-8000-000000000005', 'ines',
   'Un jeu sur le ciel de la nuit : reconnaître les étoiles et comprendre pourquoi la Lune change de forme.',
   'A game about the night sky: recognising stars and understanding why the Moon changes shape.',
   'fr', '8-10', 'acceptee', '2026-11-30 20:15+00', '2026-11-30 20:15+00'),
  ('e0000000-0000-4000-8000-000000000006', 'bastien',
   'Un jeu à deux sur la même tablette, où il faut construire ensemble un pont qui tient.',
   'A game for two on the same tablet, where you build a bridge that holds, together.',
   'fr', null, 'acceptee', '2026-12-01 16:30+00', '2026-12-01 16:30+00');

-- Chaque profil soutient son idée, et une ou deux autres qui lui ressemblent.
insert into public.idees_voix (idee_id, exemple, cree_le) values
  ('e0000000-0000-4000-8000-000000000001', 'sofia',   '2026-11-26 09:10+00'),
  ('e0000000-0000-4000-8000-000000000002', 'karim',   '2026-11-27 18:40+00'),
  ('e0000000-0000-4000-8000-000000000003', 'helene',  '2026-11-28 12:05+00'),
  ('e0000000-0000-4000-8000-000000000004', 'thomas',  '2026-11-29 07:50+00'),
  ('e0000000-0000-4000-8000-000000000005', 'ines',    '2026-11-30 20:15+00'),
  ('e0000000-0000-4000-8000-000000000006', 'bastien', '2026-12-01 16:30+00'),
  ('e0000000-0000-4000-8000-000000000001', 'thomas',  '2026-11-29 08:00+00'),
  ('e0000000-0000-4000-8000-000000000004', 'sofia',   '2026-11-29 19:20+00'),
  ('e0000000-0000-4000-8000-000000000005', 'thomas',  '2026-11-30 21:00+00'),
  ('e0000000-0000-4000-8000-000000000002', 'helene',  '2026-11-28 12:10+00'),
  ('e0000000-0000-4000-8000-000000000006', 'karim',   '2026-12-01 17:45+00');
