begin;
drop function if exists public.get_hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz);
drop function if exists private.hof_archived_result(text,uuid,uuid,bigint,integer,timestamptz);
commit;
