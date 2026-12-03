-- Le retour du parent dans l'appli (décision 23 de Julien, 3 décembre 2026 ; maquettes dans la factory, pret-testeurs/retour-parent).
-- Trois choses :
--   * le pouce (« Ce jeu vous plaît, pour … ? ») et la question à 7 jours (« Cette semaine, … vous a demandé de rejouer ? ») :
--     des faits d'usage sans nom, notés comme les autres par noter_usage (aucun changement ici) :
--       avis_pouce      { oui: true | false, ou: 'parent' | 'soir' }   avec le jeu ;
--       rejouer_semaine { reponse: 'oui' | 'non' | 'nsp' }             sans jeu ;
--     le bureau les lit en totaux (bureau_retours) ;
--   * « Un avis ? » : un message écrit par le parent, gardé dans messages_parents. Avec ou sans compte. Le compte n'y est
--     rattaché que si le parent coche « Me répondre » (connecté) : le bureau voit alors son adresse pour lui répondre.
--     Personne ne relit cette table, sauf le bureau. Un compte effacé emporte ses messages. Sans compte : gardé 12 mois.
-- Rien de ce qui existe ne change : une table et des fonctions nouvelles.

create table public.messages_parents (
  id uuid primary key default gen_random_uuid(),
  cree_le timestamptz not null default now(),
  texte text not null check (char_length(texte) between 1 and 2000),
  langue text not null default 'fr' check (langue in ('fr', 'en')),
  format text check (format in ('telephone', 'tablette', 'ordi')),
  version text check (char_length(version) <= 30),
  compte_id uuid references public.comptes (id) on delete cascade,   -- seulement si « Me répondre »
  lu_le timestamptz
);
create index messages_parents_cree on public.messages_parents (cree_le desc);
create index messages_parents_compte on public.messages_parents (compte_id);

alter table public.messages_parents enable row level security;
revoke all on public.messages_parents from anon, authenticated;
-- Le parent relit les siens (ceux envoyés avec « Me répondre »), pour « Télécharger mes données ». Il n'écrit que par la fonction.
grant select on public.messages_parents to authenticated;
create policy "mes messages, lire" on public.messages_parents for select to authenticated using (compte_id = (select auth.uid()));

-- ---------- Envoyer un message (sans compte, ou connecté) ----------
-- p_repondre : le parent veut une réponse ; il faut alors un compte connecté, qui est rattaché au message.
create function public.envoyer_message(p_texte text, p_repondre boolean default false, p_langue text default 'fr',
                                       p_format text default null, p_version text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t text := btrim(coalesce(p_texte, ''));
  c uuid := null;
  n uuid;
begin
  if char_length(t) < 1 or char_length(t) > 2000 then raise exception 'message vide ou trop long' using errcode = '22023'; end if;
  if p_repondre then
    if auth.uid() is null or not exists (select 1 from public.comptes where id = auth.uid()) then
      raise exception 'connexion requise' using errcode = '28000';
    end if;
    c := auth.uid();
    -- Garde-fou : 20 messages par jour et par compte.
    if (select count(*) from public.messages_parents where compte_id = c and cree_le > now() - interval '1 day') >= 20 then
      raise exception 'trop de messages' using errcode = 'P0001';
    end if;
  end if;
  -- Garde-fou : quelqu'un qui écrit en boucle ne remplit pas la base.
  if (select count(*) from public.messages_parents where cree_le > now() - interval '1 hour') >= 300 then
    raise exception 'trop de messages' using errcode = 'P0001';
  end if;
  insert into public.messages_parents (texte, langue, format, version, compte_id)
    values (t, case when p_langue = 'en' then 'en' else 'fr' end,
            case when p_format in ('telephone', 'tablette', 'ordi') then p_format end,
            left(p_version, 30), c)
    returning id into n;
  -- Un message envoyé sans compte (ou sans « Me répondre ») est gardé 12 mois (Julien, 3 décembre 2026).
  -- Effacé au fil des envois ; un message rattaché à un compte part avec le compte.
  delete from public.messages_parents where compte_id is null and cree_le < now() - interval '12 months';
  return n;
end $$;

-- ---------- Le bureau ----------
-- Les messages, ceux à lire d'abord. L'adresse seulement quand le parent a demandé une réponse.
create function public.bureau_messages(p_limite int default 500)
returns table (id uuid, cree_le timestamptz, texte text, langue text, format text, version text, email text, lu_le timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exiger_admin();
  return query
    select m.id, m.cree_le, m.texte, m.langue, m.format, m.version, u.email::text, m.lu_le
    from public.messages_parents m
    left join auth.users u on u.id = m.compte_id
    order by (m.lu_le is null) desc, m.cree_le desc
    limit least(greatest(coalesce(p_limite, 500), 1), 2000);
end $$;

-- Marquer lu (p_lu = false : à lire de nouveau).
create function public.bureau_message_lu(p_message uuid, p_lu boolean default true) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform public.exiger_admin();
  update public.messages_parents set lu_le = case when p_lu then now() end where id = p_message;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Les pouces par jeu et les réponses à 7 jours, sur la période. Lus prudemment : n'importe qui peut écrire dans usage_evenements.
--   pouces : par jeu, les « Oui » et les « Pas trop », d'où ils viennent (côté parent ou écran du soir), et combien d'enfants
--            différents (un numéro par enfant et par appareil) ;
--   j7     : une réponse par enfant (la dernière s'il y en a eu plusieurs, par exemple sur deux appareils).
create function public.bureau_retours(p_jours int default 90) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  depuis date := current_date - greatest(7, least(coalesce(p_jours, 90), 750));
  r jsonb;
begin
  perform public.exiger_admin();
  with
    p as (select jeu, profil, appareil, details ->> 'oui' as oui, details ->> 'ou' as ou from public.usage_evenements
          where evt = 'avis_pouce' and jour >= depuis and jeu is not null and details ->> 'oui' in ('true', 'false')),
    j as (select distinct on (coalesce(profil, appareil)) details ->> 'reponse' as reponse
          from public.usage_evenements
          where evt = 'rejouer_semaine' and jour >= depuis and details ->> 'reponse' in ('oui', 'non', 'nsp')
          order by coalesce(profil, appareil), recu_le desc, id desc)
  select jsonb_build_object(
    'depuis', depuis,
    'pouces', coalesce((select jsonb_agg(x order by (x ->> 'total')::int desc) from (
      select jsonb_build_object('jeu', jeu,
        'oui', count(*) filter (where oui = 'true'),
        'non', count(*) filter (where oui = 'false'),
        'total', count(*),
        'parent', count(*) filter (where ou = 'parent'),
        'soir', count(*) filter (where ou = 'soir'),
        'enfants', count(distinct coalesce(profil, appareil))) as x
      from p group by jeu) t), '[]'::jsonb),
    'j7', jsonb_build_object(
      'oui', (select count(*) from j where reponse = 'oui'),
      'non', (select count(*) from j where reponse = 'non'),
      'nsp', (select count(*) from j where reponse = 'nsp'))
  ) into r;
  return r;
end $$;

-- ---------- Qui peut appeler quoi ----------
revoke all on function public.envoyer_message(text, boolean, text, text, text), public.bureau_messages(int),
  public.bureau_message_lu(uuid, boolean), public.bureau_retours(int) from public, anon, authenticated;
grant execute on function public.envoyer_message(text, boolean, text, text, text) to anon, authenticated;
grant execute on function public.bureau_messages(int), public.bureau_message_lu(uuid, boolean), public.bureau_retours(int) to authenticated;
