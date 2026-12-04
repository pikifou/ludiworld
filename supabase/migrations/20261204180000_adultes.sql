-- Plusieurs adultes, chacun son compte, une seule maison (Julien, 2026-12-04 : « Maintenant (jalon 0) »).
--
-- La maison reste la ligne de `foyers` de celui qui l'a créée (sa « maison »). Un autre adulte la rejoint par un lien
-- d'invitation : il garde son compte et son mot de passe, lit et écrit la même ligne, peut la quitter. Celui qui a créé
-- la maison peut retirer un adulte. S'il efface son compte, la maison passe à l'adulte arrivé le premier.
-- Les règles restent les mêmes dans toutes les maisons : il n'y a qu'un foyer.

create table public.foyer_adultes (
  compte_id uuid primary key references public.comptes (id) on delete cascade,
  foyer_id uuid not null references public.foyers (compte_id) on delete cascade on update cascade,
  depuis timestamptz not null default now(),
  check (compte_id <> foyer_id)
);
create index foyer_adultes_foyer on public.foyer_adultes (foyer_id);

-- Un lien d'invitation : 7 jours, une seule fois. Le code est le secret du lien.
create table public.invitations_adulte (
  code text primary key check (code ~ '^[0-9a-f]{32}$'),
  foyer_id uuid not null references public.foyers (compte_id) on delete cascade on update cascade,
  cree_le timestamptz not null default now(),
  expire_le timestamptz not null default now() + interval '7 days'
);
create index invitations_adulte_foyer on public.invitations_adulte (foyer_id);

alter table public.foyer_adultes enable row level security;
alter table public.invitations_adulte enable row level security;
revoke all on public.foyer_adultes, public.invitations_adulte from anon, authenticated;

-- La maison de l'adulte connecté : celle qu'il a rejointe, sinon la sienne.
create function public.ma_maison() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.foyer_id from public.foyer_adultes a where a.compte_id = auth.uid()), auth.uid())
$$;

-- ---------- Le foyer : lu et écrit par tous les adultes de la maison ----------
drop policy "mon foyer, lire" on public.foyers;
drop policy "mon foyer, ajouter" on public.foyers;
drop policy "mon foyer, modifier" on public.foyers;
create policy "ma maison, lire" on public.foyers for select to authenticated using (compte_id = (select public.ma_maison()));
-- Créer une maison : seulement la sienne, et pas quand on en a rejoint une autre.
create policy "ma maison, ajouter" on public.foyers for insert to authenticated with check (
  compte_id = (select auth.uid()) and (select public.ma_maison()) = (select auth.uid())
  and (select public.a_droit('synchro'))
  and exists (select 1 from public.comptes c where c.id = (select auth.uid()) and c.synchro));
create policy "ma maison, modifier" on public.foyers for update to authenticated
  using (compte_id = (select public.ma_maison()))
  with check (compte_id = (select public.ma_maison()) and (select public.a_droit('synchro'))
    and exists (select 1 from public.comptes c where c.id = (select auth.uid()) and c.synchro));
-- Effacer : seul celui qui a créé la maison, et seulement quand personne d'autre n'y est.
create function public.maison_partagee(p_foyer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.foyer_adultes where foyer_id = p_foyer)
$$;
drop policy "mon foyer, effacer" on public.foyers;
create policy "ma maison, effacer" on public.foyers for delete to authenticated
  using (compte_id = (select auth.uid()) and not public.maison_partagee(compte_id));

create or replace function public.pousser_foyer(p_etat jsonb, p_version bigint) returns bigint
language plpgsql security invoker set search_path = '' as $$
declare
  v bigint;
begin
  if p_version = 0 then
    insert into public.foyers (compte_id, etat) values (auth.uid(), p_etat)
      on conflict (compte_id) do nothing returning version into v;
  else
    update public.foyers set etat = p_etat, version = version + 1, maj_le = now()
      where compte_id = public.ma_maison() and version = p_version returning version into v;
  end if;
  return v;
end $$;

-- Couper la copie en ligne : un adulte invité quitte la maison (la maison reste aux autres) ;
-- celui qui l'a créée ne peut pas l'effacer tant que d'autres adultes y sont.
create or replace function public.poser_synchro(p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  if p_active and not public.a_droit('synchro') then raise exception 'droit manquant' using errcode = '42501'; end if;
  if not p_active and exists (select 1 from public.foyer_adultes where foyer_id = auth.uid()) then
    raise exception 'adultes' using errcode = 'P0001', hint = 'D''autres adultes partagent cette maison : retirez-les d''abord.';
  end if;
  update public.comptes set synchro = p_active where id = auth.uid();
  if not p_active then
    delete from public.foyer_adultes where compte_id = auth.uid();
    delete from public.foyers where compte_id = auth.uid();
  end if;
end $$;

-- ---------- Inviter, rejoindre, quitter, retirer ----------
-- Un adulte de la maison crée un lien. Il faut une maison en ligne (copie en ligne active). Cinq liens en cours au plus.
create function public.inviter_adulte() returns text
language plpgsql security definer set search_path = '' as $$
declare
  m uuid := public.ma_maison();
  c text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  if not exists (select 1 from public.foyers where compte_id = m) then
    raise exception 'pas de maison en ligne' using errcode = 'P0002';
  end if;
  delete from public.invitations_adulte where expire_le < now();
  if (select count(*) from public.invitations_adulte where foyer_id = m) >= 5 then
    raise exception 'trop de liens' using errcode = '54000';
  end if;
  insert into public.invitations_adulte (code, foyer_id) values (c, m);
  return c;
end $$;

-- Ce que montre un lien avant de le suivre : valable ou non, et l'adresse masquée de qui a créé la maison.
create function public.voir_invitation(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('valable', true,
      'maison', left(u.email, 1) || '•••@' || split_part(u.email, '@', 2),
      'deja', i.foyer_id = public.ma_maison())
    from public.invitations_adulte i join auth.users u on u.id = i.foyer_id
    where i.code = p_code and i.expire_le > now()), '{"valable": false}'::jsonb)
$$;

-- Rejoindre une maison. Sa propre copie en ligne s'efface (l'appareil garde la sienne, qui s'ajoute à la maison).
-- On ne mêle pas deux maisons partagées : celui qui a déjà des adultes chez lui doit d'abord les retirer.
create function public.rejoindre_maison(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m uuid;
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  select foyer_id into m from public.invitations_adulte where code = p_code and expire_le > now();
  if m is null then raise exception 'lien perime' using errcode = 'P0002'; end if;
  if m = auth.uid() or m = public.ma_maison() then return; end if;
  if exists (select 1 from public.foyer_adultes where foyer_id = auth.uid()) then
    raise exception 'adultes' using errcode = 'P0001';
  end if;
  if not public.a_droit('synchro') then raise exception 'droit manquant' using errcode = '42501'; end if;
  delete from public.foyers where compte_id = auth.uid();
  insert into public.foyer_adultes (compte_id, foyer_id) values (auth.uid(), m)
    on conflict (compte_id) do update set foyer_id = excluded.foyer_id, depuis = now();
  update public.comptes set synchro = true where id = auth.uid();
  delete from public.invitations_adulte where code = p_code;
end $$;

-- Quitter la maison rejointe. L'appareil garde ce qu'il a ; sa prochaine copie en ligne sera une maison à soi.
create function public.quitter_maison() returns void
language sql security definer set search_path = '' as $$
  delete from public.foyer_adultes where compte_id = auth.uid()
$$;

-- Celui qui a créé la maison retire un adulte.
create function public.retirer_adulte(p_compte uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.foyer_adultes where foyer_id = auth.uid() and compte_id = p_compte
$$;

-- Les adultes de ma maison, celui qui l'a créée d'abord. Vide sans maison partagée.
create function public.adultes_maison() returns table (compte_id uuid, email text, createur boolean, moi boolean)
language sql stable security definer set search_path = '' as $$
  with m as (select public.ma_maison() id)
  select x.id, u.email::text, x.id = (select id from m), x.id = auth.uid()
  from (select (select id from m) id, timestamptz '-infinity' depuis
        union all select a.compte_id, a.depuis from public.foyer_adultes a where a.foyer_id = (select id from m)) x
  join auth.users u on u.id = x.id
  where auth.uid() is not null and exists (select 1 from public.foyer_adultes a where a.foyer_id = (select id from m))
  order by x.depuis
$$;

-- ---------- Effacer son compte : la maison partagée reste aux autres ----------
create or replace function public.effacer_mon_compte() returns void
language plpgsql security definer set search_path = '' as $$
declare
  suivant uuid;
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  select compte_id into suivant from public.foyer_adultes where foyer_id = auth.uid() order by depuis limit 1;
  if suivant is not null then
    delete from public.foyer_adultes where compte_id = suivant;
    update public.foyers set compte_id = suivant where compte_id = auth.uid(); -- les autres adultes et les liens suivent
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.ma_maison(), public.maison_partagee(uuid), public.inviter_adulte(), public.voir_invitation(text), public.rejoindre_maison(text),
  public.quitter_maison(), public.retirer_adulte(uuid), public.adultes_maison() from public, anon;
grant execute on function public.ma_maison(), public.maison_partagee(uuid), public.inviter_adulte(), public.voir_invitation(text), public.rejoindre_maison(text),
  public.quitter_maison(), public.retirer_adulte(uuid), public.adultes_maison() to authenticated;
-- Le lien se lit avant d'avoir un compte : il ne montre que l'adresse masquée de qui a créé la maison.
grant execute on function public.voir_invitation(text) to anon;
