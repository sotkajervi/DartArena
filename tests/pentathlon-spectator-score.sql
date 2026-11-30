create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.matches(id uuid primary key,status text,player1_id uuid,player2_id uuid,turn_player_id uuid,current_leg int,current_set int,player1_score int,player2_score int,game int,game_variant text,game_config jsonb,updated_at timestamptz,is_live boolean,deleted_at timestamptz);
create table public.pentathlon_room_tests(match_id uuid unique,player1_id uuid,player2_id uuid,state jsonb);
alter table public.pentathlon_room_tests enable row level security;
alter table public.matches enable row level security;
insert into matches(id,status,player1_id,player2_id,game_variant,is_live,deleted_at) select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'playing','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',case when i=4 then 'x01' else 'pentathlon' end,i<>2,case when i=3 then now() end from generate_series(1,5) i;
insert into pentathlon_room_tests select id,player1_id,player2_id,'{"stageIndex":4,"status":"playing","total":[10,8],"players":["private1","private2"],"undo":[{"private":true}],"current":{"kind":"shanghai","turn":1,"remaining":[0,0],"used":[3,6],"pent":[4,5],"halfScores":[0,0],"entries":[{"private":true}]}}'::jsonb from matches where game_variant='pentathlon' and id<>'00000000-0000-0000-0000-000000000005';
\ir ../db/pentathlon-spectator-score-candidate.sql
set role authenticated;
do $$begin
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001') is not null then raise exception 'anonymous session leaked';end if;
end$$;
set test.uid='30000000-0000-0000-0000-000000000003';
do $$declare p jsonb;begin
 p:=public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001')->'pentathlon';
 if p is null or p#>>'{current,pent,1}' is distinct from '5' or p->>'stageIndex' is distinct from '4' then raise exception 'public projection missing';end if;
 if p ? 'undo' or p ? 'players' or (p->'current') ? 'entries' then raise exception 'private data leaked';end if;
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000002') is not null or public.get_spectate_fx_state('00000000-0000-0000-0000-000000000003') is not null then raise exception 'private/deleted match leaked';end if;
 if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000004') ? 'pentathlon' then raise exception 'x01 changed';end if;
 if (public.get_spectate_fx_state('00000000-0000-0000-0000-000000000005')->'pentathlon') is distinct from 'null'::jsonb then raise exception 'uninitialized should be null';end if;
 if has_table_privilege(current_user,'public.pentathlon_room_tests','select') then raise exception 'raw state grant';end if;
end$$;
reset role;
do $$begin if has_function_privilege('anon','public.get_spectate_fx_state(uuid)','execute') then raise exception 'anon execution granted';end if;end$$;
\ir ../db/pentathlon-spectator-score-rollback.sql
set role authenticated;
do $$begin if public.get_spectate_fx_state('00000000-0000-0000-0000-000000000001') ? 'pentathlon' then raise exception 'rollback failed';end if;end$$;
