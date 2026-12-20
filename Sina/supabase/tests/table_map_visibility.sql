begin;

do $test$
declare
  v_campaign uuid;
  v_dm uuid;
  v_player uuid;
begin
  select c.id, c.user_id, ch.user_id into v_campaign, v_dm, v_player
  from public.campaigns c
  join public.campaign_members m on m.campaign_id = c.id
  join public.characters ch on ch.id = m.character_id
  where c.user_id <> ch.user_id
  limit 1;

  assert v_campaign is not null, 'Needs a player at a DM-owned table';

  perform set_config('request.jwt.claim.sub', v_dm::text, true);
  execute 'set local role authenticated';
  assert public.set_table_map_hidden(v_campaign, true), 'DM can hide the map';
  assert not public.set_table_map_hidden(v_campaign, null), 'A null choice is refused';
  assert (select table_map_hidden from public.campaign_table(v_campaign)), 'Hide persists';

  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_player::text, true);
  execute 'set local role authenticated';
  assert (select table_map_hidden from public.campaign_table(v_campaign)), 'Players read visibility';
  assert not public.set_table_map_hidden(v_campaign, false), 'Players cannot reveal the map';

  execute 'reset role';
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  execute 'set local role authenticated';
  assert not exists (select 1 from public.campaign_table(v_campaign)), 'Outsiders cannot read the table';
  assert not public.set_table_map_hidden(v_campaign, false), 'Outsiders cannot reveal the map';

  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_dm::text, true);
  execute 'set local role authenticated';
  assert public.set_table_map_hidden(v_campaign, false), 'DM can reveal the map';
  assert not (select table_map_hidden from public.campaign_table(v_campaign)), 'Reveal persists';
  assert not has_function_privilege('anon', 'public.set_table_map_hidden(uuid,boolean)', 'execute'),
    'Signed-out callers cannot change visibility';
end;
$test$;

rollback;
