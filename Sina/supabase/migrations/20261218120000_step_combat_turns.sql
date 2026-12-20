create or replace function public.combat_initiative(p_map_id uuid)
returns table (token_id uuid, character_id uuid, seat integer, eligible boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.character_id,
    (row_number() over (order by t.initiative desc, t.placed_at, t.id))::integer,
    not t.is_dead and not coalesce(c.is_dead, false)
  from public.map_placed_tokens t
  left join public.characters c on c.id = t.character_id
  where t.map_id = p_map_id and t.initiative is not null;
$$;
revoke all on function public.combat_initiative(uuid) from public, anon, authenticated;

create or replace function public.combat_turn_order(p_map_id uuid)
returns table (token_id uuid, seat integer)
language sql stable security definer set search_path = '' as $$
  select o.token_id, (row_number() over (order by o.seat))::integer
  from public.combat_initiative(p_map_id) o
  where o.eligible;
$$;

create or replace function public.combat_turn_step(
  p_map_id uuid, p_active uuid, p_backwards boolean
)
returns table (token_id uuid, character_id uuid, wrapped boolean)
language sql stable security definer set search_path = '' as $$
  with lineup as materialized (select * from public.combat_initiative(p_map_id)),
    anchor as (select seat from lineup where token_id = p_active)
  -- Keep the anchor's position even if it died in the middle of the round.
  select o.token_id, o.character_id,
    case when p_backwards then coalesce(o.seat >= a.seat, true)
      else coalesce(o.seat <= a.seat, false) end as wrapped
  from lineup o left join anchor a on true
  where o.eligible
  order by wrapped, case when p_backwards then -o.seat else o.seat end
  limit 1;
$$;
revoke all on function public.combat_turn_step(uuid, uuid, boolean) from public, anon, authenticated;

create or replace function public.step_combat_turn(p_campaign_id uuid, p_backwards boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_map uuid;
  v_active uuid;
  v_round integer;
  v_next uuid;
  v_wrapped boolean;
begin
  select c.active_map_id, c.active_turn_token_id, c.combat_round into v_map, v_active, v_round
  from public.campaigns c where c.id = p_campaign_id and c.is_in_combat for update;
  if not found then return false; end if;

  select step.token_id, step.wrapped into v_next, v_wrapped
  from public.combat_turn_step(v_map, v_active, p_backwards) step;
  if p_backwards and (v_next is null or (v_wrapped and v_round = 1)) then
    return true;
  end if;

  update public.campaigns set active_turn_token_id = v_next,
    combat_round = v_round + case
      when v_wrapped and p_backwards then -1
      when v_wrapped then 1
      else 0 end
  where id = p_campaign_id;
  return true;
end $$;
revoke all on function public.step_combat_turn(uuid, boolean) from public, anon, authenticated;

create or replace function public.pass_combat_turn(p_campaign_id uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select public.step_combat_turn(p_campaign_id, false);
$$;

create or replace function public.previous_combat_turn(p_campaign_id uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.owns_campaign(p_campaign_id) then return false; end if;
  return public.step_combat_turn(p_campaign_id, true);
end $$;
revoke all on function public.previous_combat_turn(uuid) from public, anon;
grant execute on function public.previous_combat_turn(uuid) to authenticated;

create or replace function public.advance_combat_turn(p_campaign_id uuid)
returns boolean language sql volatile security definer set search_path = '' as $$
  select public.advance_combat_turn_locked(p_campaign_id);
$$;

create or replace function public.next_combat_character(p_campaign_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select step.character_id
  from public.campaigns c
  cross join lateral public.combat_turn_step(c.active_map_id, c.active_turn_token_id, false) step
  where c.id = p_campaign_id and c.is_in_combat;
$$;
