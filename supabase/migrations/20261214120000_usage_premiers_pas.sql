-- Les premiers pas dans le bureau (Julien, 2026-12-14) : les totaux des événements
-- premiers_pas_* envoyés par l'appli depuis la 0.12.37. Une fonction à part, pour ne pas
-- réécrire bureau_usage. Tout se compte en appareils distincts, jamais en personnes.

create or replace function public.bureau_premiers_pas(p_jours int default 90) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  depuis date := current_date - greatest(7, least(coalesce(p_jours, 90), 750));
  r jsonb;
begin
  perform public.exiger_admin();
  with
    e as (select appareil, evt, coalesce(details ->> 'pas', '') as pas, coalesce(details ->> 'ou', '') as ou
          from public.usage_evenements where jour >= depuis and evt like 'premiers\_pas\_%'),
    pas(pas, rang) as (values ('enfant', 1), ('appareil', 2), ('parent', 3))
  select jsonb_build_object(
    'vu_pret', (select count(distinct appareil) from e where evt = 'premiers_pas_vu' and ou = 'pret'),
    'vu_carnet', (select count(distinct appareil) from e where evt = 'premiers_pas_vu' and ou = 'carnet'),
    'masque', (select count(distinct appareil) from e where evt = 'premiers_pas_masque'),
    'pas', (select jsonb_agg(jsonb_build_object(
      'pas', p.pas,
      'action_pret', (select count(distinct appareil) from e where evt = 'premiers_pas_action' and e.pas = p.pas and ou = 'pret'),
      'action_carnet', (select count(distinct appareil) from e where evt = 'premiers_pas_action' and e.pas = p.pas and ou = 'carnet'),
      'action_compte', (select count(distinct appareil) from e where evt = 'premiers_pas_action' and e.pas = p.pas and ou = 'compte'),
      'faits', (select count(distinct appareil) from e where evt = 'premiers_pas_fait' and e.pas = p.pas),
      'pas_pour_moi', (select count(distinct appareil) from e where evt = 'premiers_pas_pas_pour_moi' and e.pas = p.pas)
    ) order by p.rang) from pas p)
  ) into r;
  return r;
end $$;

revoke all on function public.bureau_premiers_pas(int) from public, anon, authenticated;
grant execute on function public.bureau_premiers_pas(int) to authenticated;
