-- Preserve existing RPC signatures, ACLs, validation and ranked=false.
-- Remove obsolete Pentathlon warmup override. Abort if definitions drift.
do $patch$
declare
  fn regprocedure;
  definition text;
  patched text;
begin
  foreach fn in array array[
    'public.propose_challenge_match(uuid,text,integer,integer,text,integer,uuid,jsonb,boolean,boolean)'::regprocedure,
    'public.create_match_from_challenge(uuid,text,integer,integer,text,integer,uuid,jsonb,boolean,boolean)'::regprocedure
  ] loop
    definition := pg_get_functiondef(fn);
    if definition not like '%v_warmup boolean:=coalesce(p_is_warmup,false);%' then
      raise exception 'Unexpected warmup initialization: %',fn;
    end if;
    if definition not like '%jsonb_build_object(''pentathlon'',true,''ranked'',false)%' then
      raise exception 'Unexpected Pentathlon ranking configuration: %',fn;
    end if;
    if definition like '%v_legs:=1;v_warmup:=true;%' then
      if (length(definition)-length(replace(definition,'v_legs:=1;v_warmup:=true;','')))/length('v_legs:=1;v_warmup:=true;') <> 1 then
        raise exception 'Unexpected number of warmup overrides: %',fn;
      end if;
      patched := replace(definition,'v_legs:=1;v_warmup:=true;','v_legs:=1;');
      execute patched;
    elsif definition like '%v_warmup:=true;%' then
      raise exception 'Unexpected warmup override: %',fn;
    end if;
    if pg_get_functiondef(fn) like '%v_warmup:=true;%' then
      raise exception 'Warmup override remains: %',fn;
    end if;
  end loop;
end
$patch$;
