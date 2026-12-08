-- Owner beta only; the existing scoring RPCs continue to own all game rules.
create or replace function public.submit_seer_cricket_visit(p_match_id uuid,p_expected_updated_at timestamptz,p_darts jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.matches%rowtype;
begin
  if auth.uid() is null or not public.is_owner() then raise exception 'Owner required'; end if;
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
