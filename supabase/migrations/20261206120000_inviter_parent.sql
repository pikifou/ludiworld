-- Inviter un autre parent, tous les cas (Julien, 2026-12-06, factory/audits/parents/plan3/inviter-un-parent.md).
--
-- Un code court (6 signes, sans 0, O, 1 ni I) en plus du long : il se dit à voix haute ou s'envoie par SMS, et le lien
-- le contient. Le code court ne se lit que connecté, et les codes faux sont comptés (10 par heure et par compte).
-- Avant de rejoindre, l'écran « Ce qui va se passer » montre les enfants de la maison qui invite. Rejoindre ne jette plus
-- la copie en ligne de celui qui rejoint avant la réunion : l'appli la réunit à la maison (docs/synchro.js, reunir),
-- puis appelle finir_rejoindre. Un appareil coupé entre les deux la retrouve par ancienne_maison.
-- Celui qui rejoint peut donner un nom (« Ava ») que les autres adultes voient à la place d'une adresse cachée par Apple.

alter table public.invitations_adulte add column court text unique check (court ~ '^[A-HJ-NP-Z2-9]{6}$');
alter table public.foyer_adultes add column nom text check (char_length(nom) between 1 and 40);

create table public.essais_invitation (
  compte_id uuid not null references public.comptes (id) on delete cascade,
  le timestamptz not null default now()
);
create index essais_invitation_compte on public.essais_invitation (compte_id, le);
alter table public.essais_invitation enable row level security;
revoke all on public.essais_invitation from anon, authenticated;

-- Le code tapé, nettoyé : majuscules, sans espace ni tiret. Le long reste en minuscules.
create function public.code_propre(p_code text) returns text
language sql immutable set search_path = '' as $$
  select case when p_code ~ '^[0-9a-f]{32}$' then p_code else upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) end
$$;

-- L'invitation d'un code, long ou court, encore valable. Un code court faux compte un essai ; trop d'essais : refusé.
create function public.invitation_de(p_code text) returns public.invitations_adulte
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.code_propre(p_code);
  i public.invitations_adulte;
begin
  if c ~ '^[0-9a-f]{32}$' then
    select * into i from public.invitations_adulte where code = c and expire_le > now();
    return i;
  end if;
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  delete from public.essais_invitation where le < now() - interval '1 hour';
  if (select count(*) from public.essais_invitation where compte_id = auth.uid()) >= 10 then
    raise exception 'trop d''essais' using errcode = '54000';
  end if;
  select * into i from public.invitations_adulte where court = c and expire_le > now();
  if i.code is null then insert into public.essais_invitation (compte_id) values (auth.uid()); end if;
  return i;
end $$;

-- Inviter : le code long (pour les liens d'avant) et le court. Cinq invitations en cours au plus.
create function public.inviter_parent() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m uuid := public.ma_maison();
  c text := replace(gen_random_uuid()::text, '-', '');
  lettres text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  k text;
  essai int := 0;
  fin timestamptz;
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  if not exists (select 1 from public.foyers where compte_id = m) then
    raise exception 'pas de maison en ligne' using errcode = 'P0002';
  end if;
  delete from public.invitations_adulte where expire_le < now();
  if (select count(*) from public.invitations_adulte where foyer_id = m) >= 5 then
    raise exception 'trop de liens' using errcode = '54000';
  end if;
  loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    k := '';
    for n in 0..5 loop k := k || substr(lettres, get_byte(b, n) % 32 + 1, 1); end loop;
    exit when not exists (select 1 from public.invitations_adulte where court = k);
    essai := essai + 1;
    if essai > 20 then raise exception 'pas de code libre'; end if;
  end loop;
  insert into public.invitations_adulte (code, foyer_id, court) values (c, m, k) returning expire_le into fin;
  return jsonb_build_object('code', c, 'court', k, 'expire_le', fin);
end $$;

-- Annuler les invitations en cours de ma maison.
create function public.annuler_invitations() returns void
language sql security definer set search_path = '' as $$
  delete from public.invitations_adulte where foyer_id = public.ma_maison() and auth.uid() is not null
$$;

-- Ce que montre une invitation avant de la suivre. Avec le code long, sans compte : valable ou non, et l'adresse masquée.
-- Connecté : aussi les enfants de la maison (prénom ou surnom, âge, numéro) pour l'écran « Ce qui va se passer »,
-- et « partagee » quand sa propre maison a déjà d'autres adultes (il ne peut pas la mêler à une autre).
drop function public.voir_invitation(text);
create function public.voir_invitation(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  i public.invitations_adulte := public.invitation_de(p_code);
  r jsonb;
begin
  if i.code is null then return '{"valable": false}'::jsonb; end if;
  select jsonb_build_object('valable', true,
    'maison', left(u.email, 1) || '•••@' || split_part(u.email, '@', 2),
    'deja', i.foyer_id = public.ma_maison(),
    'expire_le', i.expire_le)
    into r from auth.users u where u.id = i.foyer_id;
  if auth.uid() is not null then
    r := r || jsonb_build_object(
      'enfants', coalesce((select jsonb_agg(jsonb_build_object('id', e ->> 'id', 'nom', e -> 'enfant' ->> 'nom', 'age', e -> 'enfant' -> 'age'))
        from public.foyers f, jsonb_array_elements(coalesce(f.etat -> 'enfants', '[]'::jsonb)) e where f.compte_id = i.foyer_id), '[]'::jsonb),
      'partagee', exists (select 1 from public.foyer_adultes where foyer_id = auth.uid()));
  end if;
  return r;
end $$;

-- Rejoindre. p_garder : la copie en ligne de celui qui rejoint reste jusqu'à finir_rejoindre (l'appli la réunit d'abord) ;
-- sans lui (les pages d'avant), elle s'efface tout de suite, comme avant.
drop function public.rejoindre_maison(text);
-- Un code court faux ne lève pas d'erreur (l'essai compté resterait annulé avec elle) : la réponse est 'perime'.
create function public.rejoindre_maison(p_code text, p_nom text default null, p_garder boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare
  i public.invitations_adulte;
  m uuid;
  nom text := nullif(btrim(coalesce(p_nom, '')), '');
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '28000'; end if;
  i := public.invitation_de(p_code);
  m := i.foyer_id;
  if m is null and public.code_propre(p_code) ~ '^[0-9a-f]{32}$' then raise exception 'lien perime' using errcode = 'P0002'; end if;
  if m is null then return 'perime'; end if;
  if m = auth.uid() or m = public.ma_maison() then return 'deja'; end if;
  if exists (select 1 from public.foyer_adultes where foyer_id = auth.uid()) then
    raise exception 'adultes' using errcode = 'P0001';
  end if;
  if not public.a_droit('synchro') then raise exception 'droit manquant' using errcode = '42501'; end if;
  if not coalesce(p_garder, false) then delete from public.foyers where compte_id = auth.uid(); end if;
  insert into public.foyer_adultes (compte_id, foyer_id, nom) values (auth.uid(), m, left(nom, 40))
    on conflict (compte_id) do update set foyer_id = excluded.foyer_id, depuis = now(), nom = excluded.nom;
  update public.comptes set synchro = true where id = auth.uid();
  delete from public.invitations_adulte where code = i.code;
  return 'ok';
end $$;

-- La copie en ligne qu'avait celui qui a rejoint, tant qu'elle n'est pas réunie (null sinon).
create function public.ancienne_maison() returns jsonb
language sql stable security definer set search_path = '' as $$
  select f.etat from public.foyers f
  where f.compte_id = auth.uid() and public.ma_maison() <> auth.uid()
$$;

-- Réunie : elle s'efface.
create function public.finir_rejoindre() returns void
language sql security definer set search_path = '' as $$
  delete from public.foyers where compte_id = auth.uid() and public.ma_maison() <> auth.uid()
$$;

-- Son nom dans la maison (facultatif), changé par lui-même.
create function public.nommer_adulte(p_nom text) returns void
language sql security definer set search_path = '' as $$
  update public.foyer_adultes set nom = left(nullif(btrim(coalesce(p_nom, '')), ''), 40) where compte_id = auth.uid()
$$;

-- Les adultes de ma maison : aussi le nom donné, la façon de se connecter et la date d'arrivée.
drop function public.adultes_maison();
create function public.adultes_maison() returns table (compte_id uuid, email text, createur boolean, moi boolean, nom text, methode text, depuis timestamptz)
language sql stable security definer set search_path = '' as $$
  with m as (select public.ma_maison() id)
  select x.id, u.email::text, x.id = (select id from m), x.id = auth.uid(), x.nom,
    coalesce(u.raw_app_meta_data ->> 'provider', 'email'), case when x.depuis = timestamptz '-infinity' then null else x.depuis end
  from (select (select id from m) id, timestamptz '-infinity' depuis, null::text nom
        union all select a.compte_id, a.depuis, a.nom from public.foyer_adultes a where a.foyer_id = (select id from m)) x
  join auth.users u on u.id = x.id
  where auth.uid() is not null and exists (select 1 from public.foyer_adultes a where a.foyer_id = (select id from m))
  order by x.depuis
$$;

revoke all on function public.code_propre(text), public.invitation_de(text), public.inviter_parent(), public.annuler_invitations(),
  public.voir_invitation(text), public.rejoindre_maison(text, text, boolean), public.ancienne_maison(), public.finir_rejoindre(),
  public.nommer_adulte(text), public.adultes_maison() from public, anon, authenticated;
grant execute on function public.inviter_parent(), public.annuler_invitations(), public.voir_invitation(text),
  public.rejoindre_maison(text, text, boolean), public.ancienne_maison(), public.finir_rejoindre(), public.nommer_adulte(text),
  public.adultes_maison() to authenticated;
-- Le lien long se lit avant d'avoir un compte (l'adresse masquée seulement). Le code court demande d'être connecté.
grant execute on function public.voir_invitation(text) to anon;
