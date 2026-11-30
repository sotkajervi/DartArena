-- Candidate only: isolated read-only Hall of Fame endpoint. Existing policies unchanged.
begin;
create function private.hof_archived_result(p_category text,p_user uuid,p_match uuid,p_record bigint,p_score integer,p_date timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare mid uuid; m public.matches%rowtype; body jsonb; totals jsonb; s jsonb;
begin
 if (select auth.uid()) is null or p_user is null then return null; end if;
 if p_category in ('half_standard','half_dartcounter') then
   select h.match_id into mid from public.get_hall_of_fame(p_category,'score') h
   where h.place<=10 and h.user_id=p_user and h.match_id=p_match;
 elsif p_category='jdc' then
   select r.match_id into mid from public.jdc_challenge_results r
   join (select b.result_id,b.user_id from public.jdc_challenge_best b
         order by b.best_score desc,b.achieved_at asc,b.user_id limit 10) b on b.result_id=r.id and b.user_id=r.user_id
   where r.id=p_record and r.user_id=p_user and r.result_source='online';
 elsif p_category='pentathlon' then
   if not exists(select 1 from public.get_pentathlon_online_top10() t where t.place<=10 and t.user_id=p_user and t.best_score=p_score and t.achieved_at=p_date) then return null; end if;
   select p.match_id into mid from public.pentathlon_room_tests p join public.matches x on x.id=p.match_id
   where x.status='finished' and x.deleted_at is null and x.game_variant='pentathlon'
     and p.player1_id=x.player1_id and p.player2_id=x.player2_id
     and p.state->>'status'='finished' and jsonb_array_length(p.state->'summaries')=7
     and jsonb_array_length(p.state->'total')=2 and p_user in(p.player1_id,p.player2_id)
     and (p.state->'total'->>case when p_user=p.player1_id then 0 else 1 end)::integer=p_score
     and coalesce(x.finished_at,x.updated_at,x.created_at)=p_date
     and not exists(select 1 from public.pentathlon_top10_exclusions e where e.match_id=p.match_id and e.player_id=p_user)
   order by p.match_id limit 1;
 else return null;
 end if;
 if mid is null then return null; end if;
 select * into m from public.matches x where x.id=mid and x.status='finished' and x.deleted_at is null and p_user in(x.player1_id,x.player2_id);
 if not found then return null; end if;
 if p_category in ('half_standard','half_dartcounter') then
   if m.game_variant is distinct from 'half_it' or coalesce(m.is_warmup,false) then return null; end if;
   select jsonb_agg(jsonb_build_object('player_id',v.player_id,'leg_no',v.leg_no,'round_no',v.round_no,'success',v.success,'score_after',v.score_after) order by v.leg_no,v.round_no,v.id)
     into body from public.half_it_visits v where v.match_id=mid and v.player_id in(m.player1_id,m.player2_id);
 elsif p_category='jdc' then
   select jsonb_agg(jsonb_build_object('player_id',r.user_id,'score',r.score,'phase1_score',r.phase1_score,'doubles_score',r.doubles_score,'phase3_score',r.phase3_score,'doubles_hit',r.doubles_hit,'shanghai_count',r.shanghai_count,'badge',r.badge))
     into body from public.jdc_challenge_results r where r.match_id=mid and r.result_source='online' and r.user_id in(m.player1_id,m.player2_id);
 elsif p_category='pentathlon' then
   select p.state into s from public.pentathlon_room_tests p where p.match_id=mid;
   totals:=s->'total';
   -- No raw state, undo records, challenge IDs, private metadata or individual throws leave this function.
   select jsonb_agg(jsonb_build_object('pent',v.item->'pent','kind',v.item->>'kind','used',v.item->'used','winner',v.item->'winner',
      'x01_score',jsonb_build_array(
        coalesce((select sum((e->>'score')::integer) from jsonb_array_elements(coalesce(v.item->'entries','[]'::jsonb)) e where v.item->>'kind'='x01' and e->>'type'='visit' and e->>'player'='0'),0),
        coalesce((select sum((e->>'score')::integer) from jsonb_array_elements(coalesce(v.item->'entries','[]'::jsonb)) e where v.item->>'kind'='x01' and e->>'type'='visit' and e->>'player'='1'),0)),
      'x01_tons',jsonb_build_array(
        (select count(*) from jsonb_array_elements(coalesce(v.item->'entries','[]'::jsonb)) e where v.item->>'kind'='x01' and e->>'type'='visit' and e->>'player'='0' and (e->>'score')::integer>=100),
        (select count(*) from jsonb_array_elements(coalesce(v.item->'entries','[]'::jsonb)) e where v.item->>'kind'='x01' and e->>'type'='visit' and e->>'player'='1' and (e->>'score')::integer>=100))) order by v.ord)
   into body from jsonb_array_elements(s->'summaries') with ordinality v(item,ord);
 end if;
 if body is null then return null; end if;
 return jsonb_build_object('match_id',mid,'category',p_category,'players',jsonb_build_array(m.player1_id,m.player2_id),
  'winner_id',m.winner_id,'finished_at',m.finished_at,'legs',jsonb_build_array(m.player1_legs,m.player2_legs),
  'totals',totals,'rows',body);
end $$;
revoke all on function private.hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz) from public,anon,authenticated;
grant execute on function private.hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz) to authenticated;
create function public.get_hof_archived_result(p_category text,p_user uuid,p_match uuid default null,p_record bigint default null,p_score integer default null,p_date timestamptz default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.hof_archived_result(p_category,p_user,p_match,p_record,p_score,p_date)
$$;
revoke all on function public.get_hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.get_hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz) to authenticated;
commit;
