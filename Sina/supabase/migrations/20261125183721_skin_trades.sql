create schema if not exists private;

create table if not exists public.skin_trades (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  sender_id uuid not null references public.characters(id) on delete cascade,
  recipient_id uuid not null references public.characters(id) on delete cascade,
  campaign_title text not null,
  sender_handle text not null,
  recipient_handle text not null,
  terms jsonb not null check (jsonb_typeof(terms) = 'array' and jsonb_array_length(terms) > 0),
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'declined', 'cancelled', 'countered', 'replaced', 'unavailable')
  ),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (sender_id <> recipient_id),
  check ((status = 'pending') = (closed_at is null))
);

create index if not exists skin_trades_campaign_idx on public.skin_trades(campaign_id);
create index if not exists skin_trades_sender_idx on public.skin_trades(sender_id, closed_at desc);
create index if not exists skin_trades_recipient_idx on public.skin_trades(recipient_id, closed_at desc);
create unique index if not exists skin_trades_pending_pair_idx
  on public.skin_trades(campaign_id, least(sender_id, recipient_id), greatest(sender_id, recipient_id))
  where status = 'pending';

alter table public.skin_trades enable row level security;
revoke all on public.skin_trades from public, anon, authenticated;
grant select on public.skin_trades to authenticated;
drop policy if exists "Participants read their skin trades" on public.skin_trades;
create policy "Participants read their skin trades"
  on public.skin_trades for select to authenticated
  using (public.owns_character(sender_id) or public.owns_character(recipient_id));

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('campaign_invite', 'system_changelog', 'skin_trade'));

create or replace view private.skin_trade_inventory as
  select character_id, 'dice:' || skin as key, unlocked_at
  from public.character_dice_skins where skin <> 'classic'
  union all
  select character_id, 'banner:' || skin as key, unlocked_at
  from public.character_banner_skins where skin <> 'classic';

create or replace function public.skin_trade_partners(p_character_id uuid)
returns table (
  campaign_id uuid,
  campaign_title text,
  character_id uuid,
  name text,
  discriminator text,
  skins text[]
)
language sql stable security definer set search_path = '' as $$
  select g.id, g.title, c.id, c.name, c.discriminator,
    array(select i.key from private.skin_trade_inventory i
      where i.character_id = c.id order by i.key)
  from public.characters me
  join public.campaign_members mine on mine.character_id = me.id
  join public.campaigns g on g.id = mine.campaign_id
  join public.campaign_members peer on peer.campaign_id = g.id
  join public.characters c on c.id = peer.character_id and c.user_id <> me.user_id and c.kind = 'player'
  where me.id = p_character_id and me.user_id = (select auth.uid()) and me.kind = 'player'
  order by g.title, g.id, c.name, c.discriminator;
$$;
revoke all on function public.skin_trade_partners(uuid) from public, anon;
grant execute on function public.skin_trade_partners(uuid) to authenticated;

create or replace function private.lock_skin_trade_party(p_campaign uuid, p_sender uuid, p_recipient uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_players integer;
  v_members integer;
begin
  perform 1 from public.campaigns where id = p_campaign for key share;
  if not found then return false; end if;

  -- Serialize inventory changes with open_pouch and lock both characters in a fixed order.
  perform 1 from public.characters where id in (p_sender, p_recipient) and kind = 'player'
    order by id for no key update;
  get diagnostics v_players = row_count;
  if v_players <> 2 then return false; end if;
  perform 1 from public.campaign_members
    where campaign_id = p_campaign and character_id in (p_sender, p_recipient)
    order by character_id for key share;
  get diagnostics v_members = row_count;
  return v_members = 2;
end;
$$;
revoke all on function private.lock_skin_trade_party(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.skin_trade_terms(
  p_sender uuid, p_recipient uuid, p_offered text[], p_requested text[]
)
returns jsonb language sql stable set search_path = '' as $$
  with wanted as (
    select 'offered' as side, p_sender as source, p_recipient as target, unnest(p_offered) as key
    union all
    select 'requested', p_recipient, p_sender, unnest(p_requested)
  )
  select jsonb_agg(
    jsonb_build_object('side', w.side, 'key', w.key, 'unlocked_at', extract(epoch from i.unlocked_at))
    order by w.side, w.key
  )
  from wanted w
  join private.skin_trade_inventory i on i.character_id = w.source and i.key = w.key
  where not exists (
    select 1 from private.skin_trade_inventory held
    where held.character_id = w.target and held.key = w.key
  )
  having count(*) = cardinality(p_offered) + cardinality(p_requested)
    and count(distinct (w.side, w.key)) = count(*);
$$;
revoke all on function private.skin_trade_terms(uuid, uuid, text[], text[]) from public, anon, authenticated;

create or replace function private.close_skin_trade_mail()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status = 'pending' then
    update public.notifications
    set status = case
      when tg_op = 'DELETE' then 'dismissed'
      when new.status in ('accepted', 'declined') then new.status
      else 'read'
    end
    where id = old.id and type = 'skin_trade' and status <> 'dismissed'
      and (tg_op = 'DELETE' or status = 'pending');
  end if;
  return null;
end;
$$;
revoke all on function private.close_skin_trade_mail() from public, anon, authenticated;
drop trigger if exists close_skin_trade_mail on public.skin_trades;
create trigger close_skin_trade_mail after update of status or delete on public.skin_trades
  for each row execute function private.close_skin_trade_mail();

create or replace function public.send_skin_trade(
  p_campaign_id uuid, p_sender_id uuid, p_recipient_id uuid,
  p_offered text[], p_requested text[], p_previous_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_sender public.characters%rowtype;
  v_recipient public.characters%rowtype;
  v_previous public.skin_trades%rowtype;
  v_campaign_title text;
  v_sender_handle text;
  v_terms jsonb;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in'; end if;
  select c.* into v_sender from public.characters c where c.id = p_sender_id and c.user_id = v_user;
  select c.* into v_recipient from public.characters c where c.id = p_recipient_id;
  if v_sender.id is null or v_recipient.id is null or v_recipient.user_id = v_user
    or not private.lock_skin_trade_party(p_campaign_id, p_sender_id, p_recipient_id)
  then raise exception 'trade_partner_unavailable'; end if;

  if p_previous_id is not null then
    select * into v_previous from public.skin_trades
    where id = p_previous_id and campaign_id = p_campaign_id and status = 'pending'
      and (sender_id, recipient_id) in ((p_sender_id, p_recipient_id), (p_recipient_id, p_sender_id))
    for update;
    if not found then raise exception 'trade_closed'; end if;
  end if;

  v_terms := private.skin_trade_terms(p_sender_id, p_recipient_id, p_offered, p_requested);
  if v_terms is null then raise exception 'trade_items_unavailable'; end if;

  if p_previous_id is not null then
    update public.skin_trades
    set status = case when sender_id = p_sender_id then 'replaced' else 'countered' end,
        closed_at = now()
    where id = v_previous.id;
  end if;

  select title into v_campaign_title from public.campaigns where id = p_campaign_id;
  v_sender_handle := v_sender.name || '#' || v_sender.discriminator;
  insert into public.skin_trades (
    campaign_id, sender_id, recipient_id, campaign_title, sender_handle, recipient_handle, terms
  ) values (
    p_campaign_id, p_sender_id, p_recipient_id, v_campaign_title, v_sender_handle,
    v_recipient.name || '#' || v_recipient.discriminator, v_terms
  ) returning id into v_id;

  insert into public.notifications (id, user_id, type, title, message, data)
  values (v_id, v_recipient.user_id, 'skin_trade', v_sender_handle, left(v_campaign_title, 400),
    jsonb_build_object('character_id', p_recipient_id));
  return v_id;
end;
$$;
revoke all on function public.send_skin_trade(uuid, uuid, uuid, text[], text[], uuid) from public, anon;
grant execute on function public.send_skin_trade(uuid, uuid, uuid, text[], text[], uuid) to authenticated;

create or replace function public.resolve_skin_trade(p_trade_id uuid, p_decision text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_trade public.skin_trades%rowtype;
  v_seated boolean;
  v_status text;
  v_offered text[];
  v_requested text[];
  v_dice text[];
  v_banners text[];
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_decision is null or p_decision not in ('accept', 'decline', 'cancel')
  then raise exception 'trade_invalid'; end if;

  select * into v_trade from public.skin_trades where id = p_trade_id and status = 'pending'
    and public.owns_character(case when p_decision = 'cancel' then sender_id else recipient_id end);
  if not found then raise exception 'trade_closed'; end if;

  v_seated := private.lock_skin_trade_party(v_trade.campaign_id, v_trade.sender_id, v_trade.recipient_id);
  select * into v_trade from public.skin_trades where id = p_trade_id and status = 'pending' for update;
  if not found then raise exception 'trade_closed'; end if;

  v_status := case p_decision when 'decline' then 'declined' when 'cancel' then 'cancelled' else 'unavailable' end;
  if p_decision = 'accept' and v_seated then
    select
      array(select item->>'key' from jsonb_array_elements(v_trade.terms) item where item->>'side' = 'offered'),
      array(select item->>'key' from jsonb_array_elements(v_trade.terms) item where item->>'side' = 'requested')
    into v_offered, v_requested;

    -- Check the original unlocks under lock, including any skin acquired since the offer.
    if private.skin_trade_terms(v_trade.sender_id, v_trade.recipient_id, v_offered, v_requested) = v_trade.terms then
      v_status := 'accepted';
      v_dice := array(select split_part(key, ':', 2) from unnest(v_offered || v_requested) key where key like 'dice:%');
      v_banners := array(select split_part(key, ':', 2) from unnest(v_offered || v_requested) key where key like 'banner:%');

      update public.characters
      set dice_skin = case when dice_skin = any(v_dice) then 'classic' else dice_skin end,
          banner_skin = case when banner_skin = any(v_banners) then 'classic' else banner_skin end
      where id in (v_trade.sender_id, v_trade.recipient_id)
        and (dice_skin = any(v_dice) or banner_skin = any(v_banners));

      update public.character_dice_skins
      set character_id = case when character_id = v_trade.sender_id then v_trade.recipient_id else v_trade.sender_id end,
          unlocked_at = clock_timestamp(), announced = true
      where (character_id = v_trade.sender_id and 'dice:' || skin = any(v_offered))
         or (character_id = v_trade.recipient_id and 'dice:' || skin = any(v_requested));

      update public.character_banner_skins
      set character_id = case when character_id = v_trade.sender_id then v_trade.recipient_id else v_trade.sender_id end,
          unlocked_at = clock_timestamp(), announced = true
      where (character_id = v_trade.sender_id and 'banner:' || skin = any(v_offered))
         or (character_id = v_trade.recipient_id and 'banner:' || skin = any(v_requested));
    end if;
  end if;

  update public.skin_trades set status = v_status, closed_at = now() where id = p_trade_id;
  return v_status;
end;
$$;
revoke all on function public.resolve_skin_trade(uuid, text) from public, anon;
grant execute on function public.resolve_skin_trade(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'skin_trades'
    )
  then
    alter publication supabase_realtime add table public.skin_trades;
  end if;
end;
$$;
