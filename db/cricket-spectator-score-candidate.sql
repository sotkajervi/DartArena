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
        'clockTarget',r.state#>'{current,clockTarget}',
        'done',r.state#>'{current,done}',
        'specialStats',case when r.state#>>'{current,kind}' in ('shanghai','clock','half') then (
          select jsonb_agg(jsonb_build_object(
            'hits',coalesce(v.hits,0),'singles',coalesce(v.singles,0),
            'doubles',coalesce(v.doubles,0),'triples',coalesce(v.triples,0),
            'shanghai',coalesce(v.shanghai,0),'halvings',coalesce(v.halvings,0),
            'lastRound',v.last_round
          ) order by i.slot)
          from (values (0),(1)) i(slot)
          left join (
            select (e->>'player')::int as slot,
              count(*) filter(where jsonb_typeof(e->'bonus')='number' and e->'bonus'>'0'::jsonb) as hits,
              count(*) filter(where jsonb_typeof(e->'bonus')='number' and e->'bonus'>'0'::jsonb and e->>'hit' like 'S%') as singles,
              count(*) filter(where jsonb_typeof(e->'bonus')='number' and e->'bonus'>'0'::jsonb and e->>'hit' like 'D%') as doubles,
              count(*) filter(where jsonb_typeof(e->'bonus')='number' and e->'bonus'>'0'::jsonb and e->>'hit' like 'T%') as triples,
              count(*) filter(where e->'shanghai'='true'::jsonb) as shanghai,
              count(*) filter(where e->'halved'='true'::jsonb) as halvings,
              (array_agg(e->'roundScore' order by ord desc) filter(where jsonb_typeof(e->'roundScore')='number'))[1] as last_round
            from jsonb_array_elements(case when jsonb_typeof(r.state#>'{current,entries}')='array' then r.state#>'{current,entries}' else '[]'::jsonb end) with ordinality as items(e,ord)
            where e->>'type'='dart' and e->>'player' in ('0','1')
            group by (e->>'player')::int
          ) v on v.slot=i.slot
        ) else null end,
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
              and e->>'score' ~ '^[0-9]{1,3}$'
            group by (e->>'player')::int
          ) v on v.slot=i.slot
        ) else null end
      )
    )
    from public.pentathlon_room_tests r
    where r.match_id=m.id and r.player1_id=m.player1_id and r.player2_id=m.player2_id
  )) else '{}'::jsonb end
  || case when m.game_variant='cricket' then jsonb_build_object('cricket',(
    with visits as (
      select v.id,v.player_id,v.leg_no,v.darts from public.cricket_visits v
      where v.match_id=m.id and v.player_id in (m.player1_id,m.player2_id)
    ), per_visit as (
      select v.id,v.player_id,v.leg_no,coalesce(sum(case when d->>'mult' in ('1','2','3') then (d->>'mult')::int else 0 end),0) as marks
      from visits v left join lateral jsonb_array_elements(case when jsonb_typeof(v.darts)='array' then v.darts else '[]'::jsonb end) d on true
      group by v.id,v.player_id,v.leg_no
    ), metrics as (
      select player_id,count(*) as rounds,avg(marks) as mpr from per_visit group by player_id
    ), target_visits as (
      select v.id,v.player_id,case when upper(d->>'target')='BULL' then 'B' else upper(d->>'target') end as target,
        sum(case when d->>'mult' in ('1','2','3') then (d->>'mult')::int else 0 end) as marks
      from visits v cross join lateral jsonb_array_elements(case when jsonb_typeof(v.darts)='array' then v.darts else '[]'::jsonb end) d
      where v.leg_no=m.current_leg and upper(d->>'target') in ('20','19','18','17','16','15','B','BULL')
      group by v.id,v.player_id,case when upper(d->>'target')='BULL' then 'B' else upper(d->>'target') end
    ), running as (
      select *,coalesce(sum(marks) over(partition by player_id,target order by id rows between unbounded preceding and 1 preceding),0) as before
      from target_visits
    ), closures as (
      select player_id,jsonb_object_agg(target,before) as closure_before from running
      where before<3 and before+marks>=3 group by player_id
    )
    select jsonb_build_object('players',jsonb_agg(jsonb_build_object(
      'marks',(select jsonb_object_agg(t.key,case when p.marks->>t.key in ('0','1','2','3') then (p.marks->>t.key)::int else null end)
               from unnest(array['20','19','18','17','16','15','B']) t(key)),
      'rounds',coalesce(a.rounds,0),'mpr',coalesce(a.mpr,0),
      'closureBefore',coalesce(b.closure_before,'{}'::jsonb)
    ) order by p.slot))
    from public.cricket_match_state s
    cross join lateral (values (1,m.player1_id,s.player1_marks),(2,m.player2_id,s.player2_marks)) p(slot,player_id,marks)
    left join metrics a on a.player_id=p.player_id
    left join closures b on b.player_id=p.player_id
    where s.match_id=m.id
    having count(*)=2
  )) else '{}'::jsonb end
  from public.matches m
  where m.id=p_match_id and m.is_live is true and m.deleted_at is null
    and auth.uid() is not null
  limit 1;
$function$;
revoke all on function public.get_spectate_fx_state(uuid) from public,anon;
grant execute on function public.get_spectate_fx_state(uuid) to authenticated;
