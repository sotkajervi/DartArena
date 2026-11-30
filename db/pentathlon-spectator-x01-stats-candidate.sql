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
        'halfScores',r.state#>'{current,halfScores}',
        'x01Stats',case when r.state#>>'{current,kind}'='x01' then (
          select jsonb_agg(jsonb_build_object('c100',coalesce(v.c100,0),'c140',coalesce(v.c140,0),'c180',coalesce(v.c180,0),'checkout',coalesce(v.checkout,0)) order by i.slot)
          from (values (0),(1)) i(slot)
          left join (
            select (e->>'player')::int as slot,
              count(*) filter(where (e->>'score')::int between 100 and 139) as c100,
              count(*) filter(where (e->>'score')::int between 140 and 169) as c140,
              count(*) filter(where (e->>'score')::int=180) as c180,
              max((e->>'score')::int) filter(where e->'checkout'='true'::jsonb) as checkout
            from jsonb_array_elements(case when jsonb_typeof(r.state#>'{current,entries}')='array' then r.state#>'{current,entries}' else '[]'::jsonb end) e
            where e->>'type'='visit' and e->>'player' in ('0','1') and jsonb_typeof(e->'score')='number'
              and e->>'score' ~ '^[0-9]{1,3}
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

            group by (e->>'player')::int
          ) v on v.slot=i.slot
        ) else null end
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
