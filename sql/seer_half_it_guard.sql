-- Owner-only revision and round guard. Existing scoring functions own all rules.
create or replace function public.submit_seer_half_it_visit(p_match_id uuid,p_expected_updated_at timestamptz,p_expected_round integer,p_darts jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match public.matches%rowtype; v_round integer;
begin
 if auth.uid() is null or not public.is_owner() then raise exception 'Owner required'; end if;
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
