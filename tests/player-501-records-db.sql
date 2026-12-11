\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.profiles(id uuid primary key,username text);
create table public.matches(id uuid primary key,player1_id uuid,player2_id uuid,status text,deleted_at timestamptz,is_warmup boolean,game integer,game_variant text,game_config jsonb,finished_at timestamptz,updated_at timestamptz,created_at timestamptz);
create table public.tournaments(id uuid primary key,status text,stats_enabled boolean,game integer,cup_game integer,game_variant text,cup_game_variant text);
create table public.tournament_matches(id uuid primary key,live_match_id uuid,tournament_id uuid,status text,stage text,player1_id uuid,player2_id uuid);
create table public.match_throws(match_id uuid,player_id uuid,set_no int,leg_no int,score int,is_checkout boolean,darts_used int);
insert into public.profiles values ('11111111-1111-4111-8111-111111111111','Player A'),('22222222-2222-4222-8222-222222222222','Player B'),('33333333-3333-4333-8333-333333333333','Viewer');
insert into public.matches select md5(i::text)::uuid,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','finished',null,false,501,'x01','{}','2026-01-01'::timestamptz+i*interval '1 day',null,null from generate_series(1,57) i;
-- Five exclusions, including stats-disabled tournament, same as the existing career function.
update public.matches set is_warmup=true where id=md5('53')::uuid;
update public.matches set deleted_at=now() where id=md5('54')::uuid;
update public.matches set game=301 where id=md5('55')::uuid;
update public.matches set game_config='{"chicago":true}' where id=md5('56')::uuid;
insert into public.tournaments values (md5('t')::uuid,'finished',false,501,null,'x01',null);
insert into public.tournament_matches select md5('tm')::uuid,id,md5('t')::uuid,'finished','group',player1_id,player2_id from public.matches where id=md5('57')::uuid;
-- Each match has two distinct won legs. Latest 10: 9+11 darts; older: 12+11.
insert into public.match_throws select md5(i::text)::uuid,'11111111-1111-4111-8111-111111111111',1,1,v.score,v.co,v.darts
from generate_series(1,57) i cross join lateral (
 select * from (values (180,false,3),(180,false,3),(141,true,3)) x(score,co,darts) where i>=43
 union all select * from (values (100,false,3),(180,false,3),(81,false,3),(140,true,3)) x(score,co,darts) where i<43
) v;
insert into public.match_throws select md5(i::text)::uuid,'11111111-1111-4111-8111-111111111111',1,2,v.score,v.co,v.darts from generate_series(1,57) i cross join (values(180,false,3),(180,false,3),(101,false,3),(40,true,2)) v(score,co,darts);
\ir ../supabase-player-501-records.sql
do $$
declare r jsonb; p jsonb;
begin
 if has_function_privilege('anon','public.get_player_501_records(uuid)','EXECUTE') then raise exception 'anonymous execute'; end if;
 if has_function_privilege('anon','public.get_player_501_match_page(uuid,integer)','EXECUTE') or public.get_player_501_match_page('11111111-1111-4111-8111-111111111111',0) is not null then raise exception 'page auth guard'; end if;
 if public.get_player_501_records('11111111-1111-4111-8111-111111111111') is not null then raise exception 'missing auth guard'; end if;
 perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
 r:=public.get_player_501_records('11111111-1111-4111-8111-111111111111');
 if (r#>>'{periods,10,matches}')::int<>10 or (r#>>'{periods,50,matches}')::int<>50 or (r#>>'{periods,all,matches}')::int<>52 then raise exception 'match eligibility/periods: %',r->'periods'; end if;
 if (r#>>'{periods,10,average}')::numeric<>150.30 or (r#>>'{periods,all,average}')::numeric<>round(52*1002*3.0/(10*20+42*23),2) then raise exception 'weighted averages: %',r->'periods'; end if;
 if jsonb_array_length(r->'fastest')<>99 or jsonb_array_length(r->'highest')<>99 then raise exception 'top 99 cap'; end if;
 if (r#>>'{fastest,0,darts}')::int<>9 or (r#>>'{highest,0,checkout}')::int<>141 then raise exception 'sort order'; end if;
 if jsonb_array_length(r->'recent_matches')<>50 then raise exception 'recent match cap'; end if;
 if (r#>>'{recent_matches,0,match_id}')::uuid<>md5('52')::uuid or (r#>>'{recent_matches,49,match_id}')::uuid<>md5('3')::uuid then raise exception 'recent order'; end if;
 if (r#>>'{recent_matches,0,average}')::numeric<>150.30 or (r#>>'{recent_matches,0,points}')::int<>1002 or (r#>>'{recent_matches,0,darts}')::int<>20 then raise exception 'per-match calculation'; end if;
 p:=public.get_player_501_match_page('11111111-1111-4111-8111-111111111111',50);
 if jsonb_array_length(p)<>2 or (p#>>'{0,match_id}')::uuid<>md5('2')::uuid or (p#>>'{1,match_id}')::uuid<>md5('1')::uuid or (p#>>'{0,can_open}')::boolean then raise exception 'older page order/access'; end if;
 if jsonb_array_length(public.get_player_501_match_page('11111111-1111-4111-8111-111111111111',100))<>0 then raise exception 'page end'; end if;
 if (r#>>'{recent_matches,0,can_open}')::boolean then raise exception 'recent match access'; end if;
 if (r#>>'{fastest,0,can_open}')::boolean then raise exception 'unrelated online spectator link'; end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
 r:=public.get_player_501_records('11111111-1111-4111-8111-111111111111');
 if not (r#>>'{recent_matches,0,can_open}')::boolean then raise exception 'participant missing recent link'; end if;
 if not (r#>>'{fastest,0,can_open}')::boolean then raise exception 'participant missing link'; end if;
 r:=public.get_player_501_records('33333333-3333-4333-8333-333333333333');
 if r#>'{periods,all,average}' <> 'null'::jsonb or jsonb_array_length(r->'fastest')<>0 or jsonb_array_length(r->'recent_matches')<>0 then raise exception 'empty player'; end if;
end $$;
