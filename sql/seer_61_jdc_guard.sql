-- Owner-only checked online special-game submissions. The existing RPCs own all scoring rules.
create or replace function public.submit_seer_sixty_one_attempt(p_match_id uuid,p_expected_updated_at timestamptz,p_expected_state_at timestamptz,p_expected_target integer,p_result text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches%rowtype; s public.sixty_one_match_state%rowtype;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Owner required'; end if;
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
 if auth.uid() is null or not public.is_owner() then raise exception 'Owner required'; end if;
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
