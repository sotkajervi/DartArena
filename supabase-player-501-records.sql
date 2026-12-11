-- Public-to-authenticated player profile summary, following the existing 501 career eligibility.
-- No raw visits, private account information, or writes are exposed.
create or replace function public.get_player_501_records(p_user_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
 with eligible as (
   select m.id,coalesce(m.finished_at,m.updated_at,m.created_at) played_at,
          case when m.player1_id=p_user_id then m.player2_id else m.player1_id end opponent_id,
          exists(select 1 from public.tournament_matches tm where tm.live_match_id=m.id) tournament
   from public.matches m
   where auth.uid() is not null and m.status='finished' and m.deleted_at is null
     and coalesce(m.is_warmup,false)=false and m.game=501
     and coalesce(m.game_variant,'x01')='x01'
     and lower(coalesce(m.game_config->>'chicago','false'))<>'true'
     and (m.player1_id=p_user_id or m.player2_id=p_user_id)
     and not exists (
       select 1 from public.tournament_matches tx
       left join public.tournaments t on t.id=tx.tournament_id
       where tx.live_match_id=m.id
         and (tx.status is distinct from 'finished'
          or t.status is null or t.status not in ('groups','cup','finished')
          or t.stats_enabled is distinct from true
          or tx.player1_id is distinct from m.player1_id
          or tx.player2_id is distinct from m.player2_id
          or (case when tx.stage='cup' then coalesce(t.cup_game,t.game) else t.game end) is distinct from 501
          or lower(coalesce(case when tx.stage='cup' then coalesce(t.cup_game_variant,t.game_variant) else t.game_variant end,'x01'))<>'x01')
     )
 ), visits as (
   select v.match_id,coalesce(v.set_no,1) set_no,coalesce(v.leg_no,1) leg_no,
          v.score,v.is_checkout,
          case when v.is_checkout then coalesce(nullif(v.darts_used,0),3) else 3 end darts
   from public.match_throws v join eligible e on e.id=v.match_id
   where v.player_id=p_user_id
 ), per_match as (
   select match_id,sum(score)::numeric points,sum(darts)::numeric darts
   from visits group by match_id having sum(darts)>0
 ), recent as (
   select a.*,row_number() over(order by e.played_at desc nulls last,e.id desc) rn
   from per_match a join eligible e on e.id=a.match_id
 ), periods as (
   select jsonb_object_agg(period,jsonb_build_object('matches',matches,'points',points,'darts',darts,'average',round(points*3/nullif(darts,0),2))) data
   from (
     select p.period,count(r.match_id) matches,coalesce(sum(r.points),0) points,coalesce(sum(r.darts),0) darts
     from (values ('10',10),('50',50),('all',null::integer)) p(period,n)
     left join recent r on p.n is null or r.rn<=p.n
     group by p.period
   ) s
 ), recent_matches as (
   select a.rn,a.match_id,a.points,a.darts,round(a.points*3/nullif(a.darts,0),2) average,
          e.played_at,e.opponent_id,coalesce(p.username,'Player') opponent_name,e.tournament,
          (e.tournament or auth.uid() in (p_user_id,e.opponent_id)) can_open
   from recent a join eligible e on e.id=a.match_id
   left join public.profiles p on p.id=e.opponent_id
   where a.rn<=50
 ), won_legs as (
   select match_id,set_no,leg_no,sum(darts)::integer darts,max(score) filter(where is_checkout)::integer checkout
   from visits group by match_id,set_no,leg_no
   having bool_or(is_checkout)
 ), rows as (
   select l.*,e.played_at,e.opponent_id,coalesce(p.username,'Player') opponent_name,e.tournament,
     (e.tournament or auth.uid() in (p_user_id,e.opponent_id)) can_open
   from won_legs l join eligible e on e.id=l.match_id
   left join public.profiles p on p.id=e.opponent_id
 ), fastest as (
   select * from rows where darts>0 order by darts,played_at desc nulls last,match_id,set_no,leg_no limit 99
 ), highest as (
   select * from rows where checkout between 2 and 170 order by checkout desc,played_at desc nulls last,match_id,set_no,leg_no limit 99
 )
 select case when auth.uid() is null then null else jsonb_build_object(
   'periods',(select data from periods),
   'recent_matches',coalesce((select jsonb_agg(to_jsonb(m) order by rn) from recent_matches m),'[]'::jsonb),
   'fastest',coalesce((select jsonb_agg(to_jsonb(f) order by darts,played_at desc nulls last,match_id,set_no,leg_no) from fastest f),'[]'::jsonb),
   'highest',coalesce((select jsonb_agg(to_jsonb(h) order by checkout desc,played_at desc nulls last,match_id,set_no,leg_no) from highest h),'[]'::jsonb)
 ) end;
$$;
revoke all on function public.get_player_501_records(uuid) from public,anon,authenticated;
grant execute on function public.get_player_501_records(uuid) to authenticated;

-- Older matches are loaded only on explicit request; same eligibility and ordering.
create or replace function public.get_player_501_match_page(p_user_id uuid,p_offset integer)
returns jsonb language sql stable security definer set search_path = ''
as $$
 with eligible as (
   select m.id,coalesce(m.finished_at,m.updated_at,m.created_at) played_at,
          case when m.player1_id=p_user_id then m.player2_id else m.player1_id end opponent_id,
          exists(select 1 from public.tournament_matches tm where tm.live_match_id=m.id) tournament
   from public.matches m
   where auth.uid() is not null and m.status='finished' and m.deleted_at is null
     and coalesce(m.is_warmup,false)=false and m.game=501
     and coalesce(m.game_variant,'x01')='x01'
     and lower(coalesce(m.game_config->>'chicago','false'))<>'true'
     and (m.player1_id=p_user_id or m.player2_id=p_user_id)
     and not exists (
       select 1 from public.tournament_matches tx
       left join public.tournaments t on t.id=tx.tournament_id
       where tx.live_match_id=m.id
         and (tx.status is distinct from 'finished'
          or t.status is null or t.status not in ('groups','cup','finished')
          or t.stats_enabled is distinct from true
          or tx.player1_id is distinct from m.player1_id
          or tx.player2_id is distinct from m.player2_id
          or (case when tx.stage='cup' then coalesce(t.cup_game,t.game) else t.game end) is distinct from 501
          or lower(coalesce(case when tx.stage='cup' then coalesce(t.cup_game_variant,t.game_variant) else t.game_variant end,'x01'))<>'x01')
     )
 ), visits as (
   select v.match_id,coalesce(v.set_no,1) set_no,coalesce(v.leg_no,1) leg_no,
          v.score,v.is_checkout,
          case when v.is_checkout then coalesce(nullif(v.darts_used,0),3) else 3 end darts
   from public.match_throws v join eligible e on e.id=v.match_id
   where v.player_id=p_user_id
 ), per_match as (
   select match_id,sum(score)::numeric points,sum(darts)::numeric darts
   from visits group by match_id having sum(darts)>0
 ), recent as (
   select a.*,row_number() over(order by e.played_at desc nulls last,e.id desc) rn
   from per_match a join eligible e on e.id=a.match_id

 ), page as (
   select a.rn,a.match_id,a.points,a.darts,round(a.points*3/nullif(a.darts,0),2) average,
          e.played_at,e.opponent_id,coalesce(p.username,'Player') opponent_name,e.tournament,
          (e.tournament or auth.uid() in (p_user_id,e.opponent_id)) can_open
   from recent a join eligible e on e.id=a.match_id
   left join public.profiles p on p.id=e.opponent_id
   where a.rn>greatest(coalesce(p_offset,0),0)::bigint and a.rn<=greatest(coalesce(p_offset,0),0)::bigint+50
 )
 select case when auth.uid() is null then null else coalesce((select jsonb_agg(to_jsonb(p) order by rn) from page p),'[]'::jsonb) end;
$$;
revoke all on function public.get_player_501_match_page(uuid,integer) from public,anon,authenticated;
grant execute on function public.get_player_501_match_page(uuid,integer) to authenticated;
