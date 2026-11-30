create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.matches(id uuid primary key,status text,player1_id uuid,player2_id uuid,turn_player_id uuid,current_leg int,current_set int,player1_score int,player2_score int,game int,game_variant text,game_config jsonb,updated_at timestamptz,is_live boolean,deleted_at timestamptz);
create table public.pentathlon_room_tests(match_id uuid unique,player1_id uuid,player2_id uuid,state jsonb);
create table public.cricket_match_state(match_id uuid primary key,player1_marks jsonb,player2_marks jsonb);
create table public.cricket_visits(id bigint primary key,match_id uuid,player_id uuid,leg_no int,darts jsonb);
alter table public.cricket_match_state enable row level security;
alter table public.cricket_visits enable row level security;
alter table public.pentathlon_room_tests enable row level security;
alter table public.matches enable row level security;
insert into matches(id,status,player1_id,player2_id,game_variant,is_live,deleted_at) select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'playing','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',case when i=4 then 'x01' else 'pentathlon' end,i<>2,case when i=3 then now() end from generate_series(1,5) i;
insert into pentathlon_room_tests select id,player1_id,player2_id,'{"stageIndex":4,"status":"playing","total":[10,8],"players":["private1","private2"],"undo":[{"private":true}],"current":{"kind":"shanghai","turn":1,"remaining":[0,0],"used":[3,6],"pent":[4,5],"halfScores":[0,0],"entries":[{"private":true}]}}'::jsonb from matches where game_variant='pentathlon' and id<>'00000000-0000-0000-0000-000000000005';
insert into pentathlon_room_tests(match_id,player1_id,player2_id,state) select id,player1_id,player2_id,'{"stageIndex":2,"status":"playing","total":[9,3],"current":{"kind":"x01","turn":0,"remaining":[681,861],"used":[6,3],"pent":[5,2],"entries":[{"player":0,"type":"visit","score":140},{"player":1,"type":"visit","score":140},{"player":0,"type":"visit","score":180}]}}'::jsonb from matches where id='00000000-0000-0000-0000-000000000005';
update pentathlon_room_tests set state=jsonb_set(state,'{current,entries}','[{"player":0,"type":"dart","hit":"S1","bonus":1},{"player":0,"type":"dart","hit":"D1","bonus":2},{"player":0,"type":"dart","hit":"T1","bonus":9,"shanghai":true},{"player":1,"type":"dart","hit":"D1","bonus":0},{"player":1,"type":"dart","hit":"BOM","bonus":0}]'::jsonb) where match_id='00000000-0000-0000-0000-000000000001';
insert into matches(id,status,player1_id,player2_id,game_variant,is_live,current_leg) values
 ('00000000-0000-0000-0000-000000000006','playing','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','cricket',true,2),
 ('00000000-0000-0000-0000-000000000007','playing','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','cricket',false,1);
insert into cricket_match_state select id,'{"20":3,"19":1,"18":0,"17":0,"16":0,"15":0,"B":0}'::jsonb,'{"20":3,"19":0,"18":0,"17":0,"16":0,"15":0,"B":0}'::jsonb from matches where game_variant='cricket';
insert into cricket_visits values
 (1,'00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001',1,'[{"target":"20","mult":3}]'),
 (2,'00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001',2,'[{"target":"20","mult":1}]'),
 (3,'00000000-0000-0000-0000-000000000006','20000000-0000-0000-0000-000000000002',2,'[{"target":"20","mult":3}]'),
 (4,'00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001',2,'[{"target":"20","mult":2},{"target":"19","mult":1}]');
\ir ../db/cricket-spectator-score-candidate.sql
set role authenticated;
do $$begin
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001') is not null then raise exception 'anonymous session leaked';end if;
end$$;
set test.uid='30000000-0000-0000-0000-000000000003';
do $$declare p jsonb;begin
 p:=public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001')->'pentathlon';
 if p is null or p#>>'{current,pent,1}' is distinct from '5' or p->>'stageIndex' is distinct from '4' then raise exception 'public projection missing';end if;
 if p#>>'{current,specialStats,0,hits}' is distinct from '3' or p#>>'{current,specialStats,0,singles}' is distinct from '1' or p#>>'{current,specialStats,0,doubles}' is distinct from '1' or p#>>'{current,specialStats,0,triples}' is distinct from '1' or p#>>'{current,specialStats,0,shanghai}' is distinct from '1' or p#>>'{current,specialStats,1,hits}' is distinct from '0' then raise exception 'Shanghai aggregate incorrect';end if;
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000007') is not null then raise exception 'private cricket leaked';end if;
 if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000006')#>>'{cricket,players,0,closureBefore,20}') is distinct from '1' then raise exception 'closure history wrong';end if;
 if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000006')#>>'{cricket,players,1,closureBefore,20}') is distinct from '0' then raise exception 'one visit closure wrong';end if;
 if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000006')#>>'{cricket,players,0,mpr}')::numeric is distinct from (7::numeric/3) then raise exception 'MPR wrong';end if;
 if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000006')#>>'{cricket,players,0,marks,19}') is distinct from '1' then raise exception 'marks wrong';end if;
 if has_table_privilege(current_user,'public.cricket_visits','select') or has_table_privilege(current_user,'public.cricket_match_state','select') then raise exception 'raw cricket grant';end if;
 if p ? 'undo' or p ? 'players' or (p->'current') ? 'entries' then raise exception 'private data leaked';end if;
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000002') is not null or public.get_spectate_fx_state('00000000-0000-0000-0000-000000000003') is not null then raise exception 'private/deleted match leaked';end if;
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000004') ? 'pentathlon' then raise exception 'x01 changed';end if;
 p:=public.get_spectate_fx_state('00000000-0000-0000-0000-000000000005')->'pentathlon';
 if p#>>'{current,x01Stats,0,c140}' is distinct from '1' or p#>>'{current,x01Stats,0,c180}' is distinct from '1' or p#>>'{current,x01Stats,1,c140}' is distinct from '1' or p#>>'{current,x01Stats,1,c180}' is distinct from '0' then raise exception 'wrong stage stats';end if;
 if (p->'current') ? 'entries' then raise exception 'raw visits leaked';end if;
 if has_table_privilege(current_user,'public.pentathlon_room_tests','select') then raise exception 'raw state grant';end if;
end$$;
reset role;
do $$begin if has_function_privilege('anon','public.get_spectate_fx_state(uuid)','execute') then raise exception 'anon execution granted';end if;end$$;
update pentathlon_room_tests set state=jsonb_set(jsonb_set(state,'{current,kind}','"half"'::jsonb),'{current,entries}','[{"player":0,"type":"dart","bonus":1,"roundScore":20},{"player":1,"type":"dart","bonus":0,"roundScore":0,"halved":true},{"player":0,"type":"dart","bonus":0,"roundScore":0,"halved":true}]'::jsonb) where match_id='00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$declare p jsonb;begin
 p:=public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001')->'pentathlon';
 if p#>>'{current,specialStats,0,lastRound}' is distinct from '0' or p#>>'{current,specialStats,0,halvings}' is distinct from '1' or p#>>'{current,specialStats,1,halvings}' is distinct from '1' then raise exception 'Half-It aggregate incorrect';end if;
end$$;
reset role;
\ir ../db/cricket-spectator-score-rollback.sql
set role authenticated;
do $$begin if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000006') ? 'cricket') or not ((public.get_spectate_fx_state('00000000-0000-0000-0000-000000000005')#>'{pentathlon,current}') ? 'x01Stats') then raise exception 'rollback failed';end if;end$$;
