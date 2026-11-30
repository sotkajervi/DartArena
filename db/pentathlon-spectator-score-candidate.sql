-- Candidate only. Extends the existing authenticated read-only RPC.
-- No additional RPC, grants on source tables, or exposure of raw state.
create or replace function public.get_spectate_fx_state(p_match_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $function$
 select jsonb_build_object(
    'id',m.id,'status',m.status,
    'player1_id',m.player1_id,'player2_id',m.player2_id,
    'turn_player_id',m.turn_player_id,'current_leg',m.current_leg,
    'current_set',m.current_set,'player1_score',m.player1_score,
    'player2_score',m.player2_score,'game',m.game,
    'game_variant',m.game_variant,'game_config',m.game_config,
    'updated_at',m.updated_at
  ) || case when m.game_variant='pentathlon' then jsonb_build_object('pentathlon',(
    select jsonb_build_object(
      'stageIndex',r.state->'stageIndex',
      'status',r.state->'status',
      'total',r.state->'total',
      'current',jsonb_build_object(
        'kind',r.state#>'{current,kind}',
        'turn',r.state#>'{current,turn}',
        'remaining',r.state#>'{current,remaining}',
        'used',r.state#>'{current,used}',
        'pent',r.state#>'{current,pent}',
        'halfScores',r.state#>'{current,halfScores}'
      )
    )
    from public.pentathlon_room_tests r
    where r.match_id=m.id and r.player1_id=m.player1_id and r.player2_id=m.player2_id
  )) else '{}'::jsonb end
  from public.matches m
  where m.id=p_match_id and m.is_live is true and m.deleted_at is null
    and auth.uid() is not null
  limit 1;
$function$;
revoke all on function public.get_spectate_fx_state(uuid) from public,anon;
grant execute on function public.get_spectate_fx_state(uuid) to authenticated;
