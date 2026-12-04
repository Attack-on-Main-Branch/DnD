begin;

do $test$
declare
  v_dm uuid := gen_random_uuid();
  v_ada uuid := gen_random_uuid();
  v_bryn uuid := gen_random_uuid();
  v_cato uuid := gen_random_uuid();
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_c uuid := gen_random_uuid();
  v_d uuid := gen_random_uuid();
  v_campaign uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_offer uuid;
  v_counter uuid;
  v_gift uuid;
begin
  insert into auth.users (id) values (v_dm), (v_ada), (v_bryn), (v_cato);
  insert into public.characters (id, user_id, name, discriminator, race, alignment, current_hp)
  values (v_a, v_ada, 'Trade Test Ada', '6301', 'Human', 'true_neutral', 10),
         (v_b, v_bryn, 'Trade Test Bryn', '6302', 'Human', 'true_neutral', 10),
         (v_c, v_cato, 'Trade Test Cato', '6303', 'Human', 'true_neutral', 10),
         (v_d, v_ada, 'Trade Test Dara', '6304', 'Human', 'true_neutral', 10);
  insert into public.campaigns (id, user_id, title)
  values (v_campaign, v_dm, 'Skin Trade Test'), (v_other, v_dm, 'Other Trade Test');
  insert into public.campaign_members (campaign_id, character_id)
  values (v_campaign, v_a), (v_campaign, v_b), (v_campaign, v_d), (v_other, v_a), (v_other, v_c);
  insert into public.character_dice_skins (character_id, skin) values (v_a, 'iron-bloom');
  insert into public.character_banner_skins (character_id, skin)
  values (v_b, 'stillwater'), (v_b, 'splash'), (v_d, 'vortex');
  update public.characters set dice_skin = 'iron-bloom' where id = v_a;
  update public.characters set banner_skin = 'stillwater' where id = v_b;

  assert not has_function_privilege('anon', 'public.send_skin_trade(uuid,uuid,uuid,text[],text[],uuid)', 'execute');
  assert not has_table_privilege('authenticated', 'public.skin_trades', 'update');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  assert (select skins = array['banner:splash', 'banner:stillwater']
    from public.skin_trade_partners(v_a) where character_id = v_b);
  assert not exists (select 1 from public.skin_trade_partners(v_b));
  assert exists (
    select 1 from public.skin_trade_partners(v_a)
    where character_id = v_d and campaign_id = v_campaign and skins = array['banner:vortex']
  ), 'Another seat owned by the same account is eligible';
  assert not exists (select 1 from public.skin_trade_partners(v_a) where character_id = v_a);

  begin
    perform public.send_skin_trade(v_campaign, v_a, v_a, array['dice:iron-bloom'], '{}');
    raise exception 'Expected a distinct character check';
  exception when raise_exception then
    assert sqlerrm = 'trade_partner_unavailable', sqlerrm;
  end;

  begin
    perform public.send_skin_trade(v_campaign, v_a, v_c, array['dice:iron-bloom'], '{}');
    raise exception 'Expected a campaign membership check';
  exception when raise_exception then
    assert sqlerrm = 'trade_partner_unavailable', sqlerrm;
  end;
  begin
    perform public.send_skin_trade(v_campaign, v_a, v_b, array['dice:classic'], '{}');
    raise exception 'Expected a starter skin check';
  exception when raise_exception then
    assert sqlerrm = 'trade_items_unavailable', sqlerrm;
  end;
  begin
    perform public.send_skin_trade(v_campaign, v_a, v_b, array['dice:iron-bloom', 'dice:iron-bloom'], '{}');
    raise exception 'Expected a duplicate skin check';
  exception when raise_exception then
    assert sqlerrm = 'trade_items_unavailable', sqlerrm;
  end;

  v_offer := public.send_skin_trade(v_campaign, v_a, v_b, array['dice:iron-bloom'], array['banner:stillwater']);
  assert not exists (select 1 from public.notifications where id = v_offer), 'Sender cannot see recipient mail';
  begin
    perform public.resolve_skin_trade(v_offer, 'accept');
    raise exception 'Sender accepted their own offer';
  exception when raise_exception then
    assert sqlerrm = 'trade_closed', sqlerrm;
  end;

  perform set_config('request.jwt.claim.sub', v_cato::text, true);
  assert not exists (select 1 from public.skin_trades where id = v_offer), 'Unrelated player read the offer';
  begin
    perform public.resolve_skin_trade(v_offer, 'decline');
    raise exception 'Unrelated player declined the offer';
  exception when raise_exception then
    assert sqlerrm = 'trade_closed', sqlerrm;
  end;

  perform set_config('request.jwt.claim.sub', v_bryn::text, true);
  assert (select status = 'pending' and type = 'skin_trade' and data->>'character_id' = v_b::text
    from public.notifications where id = v_offer), 'Incoming offer links to the recipient sheet';
  begin
    perform public.send_skin_trade(v_campaign, v_b, v_a, array['banner:splash'], '{}');
    raise exception 'Expected one open offer per campaign pair';
  exception when unique_violation then null;
  end;
  v_counter := public.send_skin_trade(v_campaign, v_b, v_a, array['banner:stillwater', 'banner:splash'], array['dice:iron-bloom'], v_offer);
  assert (select status = 'countered' from public.skin_trades where id = v_offer);
  assert (select status = 'read' from public.notifications where id = v_offer);
  begin
    perform public.resolve_skin_trade(v_offer, 'accept');
    raise exception 'Expected an immutable revision check';
  exception when raise_exception then
    assert sqlerrm = 'trade_closed', sqlerrm;
  end;

  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  assert public.resolve_skin_trade(v_counter, 'accept') = 'accepted';
  assert (select status = 'accepted' from public.notifications where id = v_counter);
  assert (select dice_skin = 'classic' from public.characters where id = v_a);
  assert (select count(*) = 2 from public.character_banner_skins where character_id = v_a);
  assert not exists (select 1 from public.character_dice_skins where character_id = v_a);

  perform set_config('request.jwt.claim.sub', v_bryn::text, true);
  assert (select banner_skin = 'classic' from public.characters where id = v_b);
  assert (select skin = 'iron-bloom' and announced from public.character_dice_skins where character_id = v_b);
  assert not exists (select 1 from public.character_banner_skins where character_id = v_b);

  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  v_offer := public.send_skin_trade(v_campaign, v_a, v_b, array['banner:stillwater'], '{}');
  v_gift := public.send_skin_trade(v_other, v_a, v_c, array['banner:stillwater'], '{}');
  perform set_config('request.jwt.claim.sub', v_cato::text, true);
  assert public.resolve_skin_trade(v_gift, 'accept') = 'accepted';
  v_gift := public.send_skin_trade(v_other, v_c, v_a, array['banner:stillwater'], '{}');
  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  assert public.resolve_skin_trade(v_gift, 'accept') = 'accepted';
  perform set_config('request.jwt.claim.sub', v_bryn::text, true);
  assert public.resolve_skin_trade(v_offer, 'accept') = 'unavailable', 'A new unlock should not revive an old offer';
  assert not exists (select 1 from public.character_banner_skins where character_id = v_b);
  assert (select status = 'read' from public.notifications where id = v_offer);

  v_offer := public.send_skin_trade(v_campaign, v_b, v_a, array['dice:iron-bloom'], '{}');
  v_counter := public.send_skin_trade(v_campaign, v_b, v_a, '{}', array['banner:stillwater'], v_offer);
  assert (select status = 'replaced' from public.skin_trades where id = v_offer);
  assert public.resolve_skin_trade(v_counter, 'cancel') = 'cancelled';
  v_offer := public.send_skin_trade(v_campaign, v_b, v_a, array['dice:iron-bloom'], '{}');
  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  assert public.resolve_skin_trade(v_offer, 'decline') = 'declined';
  assert (select status = 'declined' from public.notifications where id = v_offer);

  v_gift := public.send_skin_trade(v_campaign, v_d, v_a, array['banner:vortex'], '{}');
  assert (select data->>'character_id' = v_a::text and status = 'pending'
    from public.notifications where id = v_gift), 'Same-account offers link to the receiving seat';
  assert public.resolve_skin_trade(v_gift, 'accept') = 'accepted';
  assert exists (select 1 from public.character_banner_skins where character_id = v_a and skin = 'vortex');
  assert not exists (select 1 from public.character_banner_skins where character_id = v_d and skin = 'vortex');

  reset role;
  assert not exists (select 1 from public.skin_pouch_pool(v_a) where kind = 'banner' and skin = 'vortex'),
    'A received skin leaves the new owner’s pouch pool';
  assert exists (select 1 from public.skin_pouch_pool(v_d) where kind = 'banner' and skin = 'vortex'),
    'A traded-away skin returns to the previous owner’s pouch pool';
  insert into public.character_dice_skins (character_id, skin, announced)
  select v_d, skin, true from public.skin_pouch_pool(v_d) where kind = 'dice';
  insert into public.character_banner_skins (character_id, skin, announced)
  select v_d, skin, true from public.skin_pouch_pool(v_d) where kind = 'banner' and skin <> 'vortex';
  perform set_config('request.jwt.claim.sub', v_dm::text, true);
  insert into public.character_inventory (character_id, item_slug, name, category, quantity)
  values (v_d, 'dice-pouch', 'Pouch', 'Skins', 1);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_ada::text, true);
  assert public.open_pouch(v_campaign, v_d) = '{"kind":"banner","skin":"vortex"}'::jsonb,
    'A pouch can award a previously traded skin';
  assert not exists (select 1 from public.character_inventory where character_id = v_d and item_slug = 'dice-pouch');
  assert public.announce_skins(v_campaign, v_d) = 1, 'Only the new pouch reward is announced';

  v_offer := public.send_skin_trade(v_campaign, v_a, v_b, array['banner:stillwater'], '{}');
  reset role;
  delete from public.campaign_members where campaign_id = v_campaign and character_id = v_a;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', v_bryn::text, true);
  assert public.resolve_skin_trade(v_offer, 'accept') = 'unavailable', 'Both seats must still be in the trade campaign';
  assert not exists (select 1 from public.character_banner_skins where character_id = v_b);

  reset role;
  delete from public.campaigns where id = v_campaign;
  assert (select status = 'dismissed' from public.notifications where id = v_offer);
end;
$test$;

rollback;
