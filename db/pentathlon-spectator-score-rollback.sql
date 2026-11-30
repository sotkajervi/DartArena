-- Restore the verified production RPC definition, if the candidate is applied later.
create or replace function public.get_spectate_fx_state(p_match_id uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'id',m.id,'status',m.status,
    'player1_id',m.player1_id,'player2_id',m.player2_id,
    'turn_player_id',m.turn_player_id,'current_leg',m.current_leg,
    'current_set',m.current_set,'player1_score',m.player1_score,
    'player2_score',m.player2_score,'game',m.game,
    'game_variant',m.game_variant,'game_config',m.game_config,
    'updated_at',m.updated_at
  )
  from public.matches m
  where m.id=p_match_id and m.is_live is true and m.deleted_at is null
    and auth.uid() is not null
  limit 1;
$function$;
revoke all on function public.get_spectate_fx_state(uuid) from public,anon;
grant execute on function public.get_spectate_fx_state(uuid) to authenticated;
