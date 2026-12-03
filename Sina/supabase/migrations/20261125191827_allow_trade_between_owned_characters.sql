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
  join public.characters c on c.id = peer.character_id and c.id <> me.id and c.kind = 'player'
  where me.id = p_character_id and me.user_id = (select auth.uid()) and me.kind = 'player'
  order by g.title, g.id, c.name, c.discriminator;
$$;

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
  if v_sender.id is null or v_recipient.id is null or p_sender_id = p_recipient_id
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
