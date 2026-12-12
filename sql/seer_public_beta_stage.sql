-- Staged migration; do not enable the public beta before client and authorization tests pass.
-- Install with the beta closed. Owner access continues to work.
begin;
create or replace function public.seer_public_beta_enabled()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $$ select false $$;
revoke all on function public.seer_public_beta_enabled() from public,anon,authenticated;
grant execute on function public.seer_public_beta_enabled() to authenticated;

create or replace function public.seer_player_access()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $$
 select auth.uid() is not null
 and (coalesce(public.is_owner(),false)
      or (public.seer_public_beta_enabled() and not coalesce(auth.jwt()->>'is_anonymous'='true',false)))
$$;
revoke all on function public.seer_player_access() from public,anon,authenticated;
grant execute on function public.seer_player_access() to authenticated;

-- Public Beta gate; all match, turn and revision guards remain in force.
create or replace function public.submit_seer_half_it_visit(p_match_id uuid,p_expected_updated_at timestamptz,p_expected_round integer,p_darts jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match public.matches%rowtype; v_round integer;
begin
 if auth.uid() is null or not public.seer_player_access() then raise exception 'SEER access required'; end if;
 select * into v_match from public.matches where id=p_match_id for update;
 if not found or v_match.status is distinct from 'playing' or v_match.game_variant is distinct from 'half_it'
 or v_match.deleted_at is not null or v_match.turn_player_id is distinct from auth.uid()
 or auth.uid() not in (v_match.player1_id,v_match.player2_id)
 or p_expected_updated_at is null or v_match.updated_at is distinct from p_expected_updated_at
 then raise exception 'Stale or unavailable Half-It turn'; end if;
 select coalesce(max(round_no),0)+1 into v_round from public.half_it_visits
 where match_id=p_match_id and player_id=auth.uid() and leg_no=coalesce(v_match.current_leg,1);
 if p_expected_round is distinct from v_round or v_round not between 1 and 12 then raise exception 'Stale Half-It round'; end if;
 if coalesce(v_match.game_config->>'half_it_mode','dartcounter')='standard' then
 return public.submit_half_it_standard_visit(p_match_id,p_darts); end if;
 if v_round=8 and nullif(p_darts->0->>'exact_target','') is null then raise exception 'Choose exact target before throwing'; end if;
 return public.submit_half_it_visit(p_match_id,p_darts);
end; $$;
revoke all on function public.submit_seer_half_it_visit(uuid,timestamptz,integer,jsonb) from public,anon,authenticated;
grant execute on function public.submit_seer_half_it_visit(uuid,timestamptz,integer,jsonb) to authenticated;


-- Public Beta gate; all match, turn and revision guards remain in force.
create or replace function public.submit_seer_cricket_visit(p_match_id uuid,p_expected_updated_at timestamptz,p_darts jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.matches%rowtype;
begin
  if auth.uid() is null or not public.seer_player_access() then raise exception 'SEER access required'; end if;
  select * into v_match from public.matches where id=p_match_id for update;
  if not found or v_match.status<>'playing' or v_match.game_variant<>'cricket'
     or v_match.turn_player_id is distinct from auth.uid()
     or auth.uid() not in (v_match.player1_id,v_match.player2_id)
     or p_expected_updated_at is null or v_match.updated_at is distinct from p_expected_updated_at
  then raise exception 'Stale or unavailable Cricket turn'; end if;
  if lower(coalesce(v_match.game_config->>'chicago','false'))='true' then
    return public.submit_chicago_cricket_visit(p_match_id,p_darts);
  end if;
  return public.submit_cricket_visit(p_match_id,p_darts);
end;
$$;
revoke all on function public.submit_seer_cricket_visit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.submit_seer_cricket_visit(uuid,timestamptz,jsonb) to authenticated;


-- Public Beta gate; all match, turn and revision guards remain in force.
create or replace function public.submit_seer_sixty_one_attempt(p_match_id uuid,p_expected_updated_at timestamptz,p_expected_state_at timestamptz,p_expected_target integer,p_result text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches%rowtype; s public.sixty_one_match_state%rowtype;
begin
 if auth.uid() is null or not public.seer_player_access() then raise exception 'SEER access required'; end if;
 select * into m from public.matches where id=p_match_id for update;
 if not found or m.status is distinct from 'playing' or m.game_variant is distinct from 'sixty_one'
 or m.deleted_at is not null or m.turn_player_id is distinct from auth.uid()
 or auth.uid() not in (m.player1_id,m.player2_id)
 or p_expected_updated_at is null or m.updated_at is distinct from p_expected_updated_at
 then raise exception 'Stale 61 turn'; end if;
 select * into s from public.sixty_one_match_state where match_id=p_match_id for update;
 if not found or s.game_started_at is null or s.is_paused
 or p_expected_state_at is null or s.updated_at is distinct from p_expected_state_at
 or p_expected_target is distinct from (case when m.player1_id=auth.uid() then s.player1_target else s.player2_target end)
 then raise exception 'Stale or paused 61 attempt'; end if;
 return public.submit_sixty_one_attempt(p_match_id,p_result);
end; $$;
revoke all on function public.submit_seer_sixty_one_attempt(uuid,timestamptz,timestamptz,integer,text) from public,anon,authenticated;
grant execute on function public.submit_seer_sixty_one_attempt(uuid,timestamptz,timestamptz,integer,text) to authenticated;

create or replace function public.submit_seer_jdc_turn(p_match_id uuid,p_expected_updated_at timestamptz,p_expected_turn integer,p_hits text[])
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches%rowtype; v_turn integer;
begin
 if auth.uid() is null or not public.seer_player_access() then raise exception 'SEER access required'; end if;
 select * into m from public.matches where id=p_match_id for update;
 if not found or m.status is distinct from 'playing' or m.game_variant is distinct from 'jdc'
 or m.deleted_at is not null or m.turn_player_id is distinct from auth.uid()
 or auth.uid() not in (m.player1_id,m.player2_id)
 or p_expected_updated_at is null or m.updated_at is distinct from p_expected_updated_at
 then raise exception 'Stale JDC turn'; end if;
 select count(*)+1 into v_turn from public.jdc_match_turns where match_id=p_match_id and player_id=auth.uid();
 if p_expected_turn is distinct from v_turn or v_turn not between 1 and 33 then raise exception 'Stale JDC target'; end if;
 return public.submit_jdc_match_turn(p_match_id,p_hits);
end; $$;
revoke all on function public.submit_seer_jdc_turn(uuid,timestamptz,integer,text[]) from public,anon,authenticated;
grant execute on function public.submit_seer_jdc_turn(uuid,timestamptz,integer,text[]) to authenticated;

commit;
