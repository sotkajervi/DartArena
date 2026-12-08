-- Pentathlon checkout correction. Existing RPC signature, grants and trigger retained.
-- Apply together in one migration; keep both replay and transition guards active.
CREATE OR REPLACE FUNCTION dartarena_internal.pentathlon_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a jsonb; b jsonb; old_log jsonb; new_log jsonb; old_n integer; new_n integer; i integer; slot integer; actor uuid:=auth.uid();
 changes integer:=0; later_count integer; raw_key text; before_entry jsonb; after_entry jsonb;
begin
 b:=new.state;
 perform dartarena_internal.pentathlon_validate(b);
 if tg_op='INSERT' or (old.match_id is null and new.match_id is not null) then
  if b->>'status' is distinct from 'playing' or b->'stageIndex' is distinct from '0'::jsonb or b->'current'->'entries' is distinct from '[]'::jsonb or b->'undo' is distinct from '[]'::jsonb then raise exception 'PENTATHLON_INVALID_INITIAL_STATE';end if;
  return new;
 end if;
 a:=old.state;
 if actor is null or actor not in (old.player1_id,old.player2_id) then raise exception 'PENTATHLON_ACCESS_DENIED';end if;
 slot:=case when actor=old.player1_id then 0 else 1 end;
 if new.version is distinct from old.version+1 or new.match_id is distinct from old.match_id
 or new.player1_id is distinct from old.player1_id or new.player2_id is distinct from old.player2_id
 or b->'players' is distinct from a->'players' or b->'firstStarter' is distinct from a->'firstStarter' or b->'createdAt' is distinct from a->'createdAt' then raise exception 'PENTATHLON_INVALID_TRANSITION';end if;
 -- Undo only the exact previously stored, server-validated snapshot.
 if b->'undo'='[]'::jsonb and old.last_actor=actor and jsonb_array_length(a->'undo')=1 and b-'undo'=a->'undo'->0 then
  if new.last_actor is distinct from actor then raise exception 'PENTATHLON_INVALID_ACTOR';end if;
  return new;
 end if;
 -- Advance may only open an empty next stage or finish the seventh stage.
 if a->>'status'='review' and (b->>'stageIndex')::int=(a->>'stageIndex')::int+1 then
  if b->'summaries' is distinct from a->'summaries' or b->'total' is distinct from a->'total' or b->'undo' is distinct from '[]'::jsonb or new.last_actor is not null
  or (b->>'status'='playing' and b->'current'->'entries' is distinct from '[]'::jsonb)
  or b->>'status' not in ('playing','finished') then raise exception 'PENTATHLON_INVALID_ADVANCE';end if;
  return new;
 end if;
 if a->>'status' is distinct from 'playing' or b->'stageIndex' is distinct from a->'stageIndex' or b->>'status' not in ('playing','review')
 or b->'undo' is distinct from jsonb_build_array(a-'undo') or new.last_actor is distinct from actor
 or (select coalesce(jsonb_agg(x order by ord),'[]'::jsonb) from jsonb_array_elements(b->'summaries') with ordinality as q(x,ord) where ord<=jsonb_array_length(a->'summaries')) is distinct from a->'summaries'
 then raise exception 'PENTATHLON_INVALID_TRANSITION';end if;
 old_log:=a->'current'->'entries';new_log:=b->'current'->'entries';old_n:=jsonb_array_length(old_log);new_n:=jsonb_array_length(new_log);
 if new_n>old_n then
  if a->'current'->'turn' is distinct from to_jsonb(slot) or new_n-old_n>(case when a->'current'->>'kind'='x01' then 1 else 3 end)
  or b->'current'->'pending' is distinct from '[]'::jsonb then raise exception 'PENTATHLON_INVALID_TURN';end if;
  for i in 0..new_n-1 loop
   if i<old_n then
    if old_log->i is distinct from new_log->i then raise exception 'PENTATHLON_CHANGED_HISTORY';end if;
   elsif new_log->i->'player' is distinct from to_jsonb(slot) then raise exception 'PENTATHLON_WRONG_PLAYER';end if;
  end loop;
 elsif new_n=old_n then
  -- Checkout correction: replay validation above computes the winner, darts,
  -- totals and summary from the submitted log. All preceding visits must be
  -- identical and only the authenticated player's final visit may close it.
  if b->>'status'='review' then
   if a->'current'->>'kind' is distinct from 'x01' or old_n<1
    or old_log->(old_n-1)->'player' is distinct from to_jsonb(slot)
    or old_log->(old_n-1)->'checkout' is distinct from 'false'::jsonb
    or new_log->(old_n-1)->'player' is distinct from to_jsonb(slot)
    or new_log->(old_n-1)->'checkout' is distinct from 'true'::jsonb
    or new_log->(old_n-1)->'attempt' is not distinct from old_log->(old_n-1)->'attempt'
    or (old_log-(old_n-1)) is distinct from (new_log-(new_n-1))
    then raise exception 'PENTATHLON_INVALID_CHECKOUT_CORRECTION';end if;
   return new;
  end if;
  if b->>'status' is distinct from 'playing' or b->'current'->'turn' is distinct from a->'current'->'turn' or b->'current'->'done' is distinct from a->'current'->'done' then raise exception 'PENTATHLON_INVALID_CORRECTION';end if;
  raw_key:=case when a->'current'->>'kind'='x01' then 'attempt' else 'hit' end;
  if a->'current'->>'kind' not in ('x01','clock','shanghai','half') then raise exception 'PENTATHLON_INVALID_CORRECTION';end if;
  for i in 0..old_n-1 loop
   before_entry:=old_log->i;after_entry:=new_log->i;
   if before_entry->'player' is distinct from after_entry->'player' or before_entry->'type' is distinct from after_entry->'type' or before_entry->'darts' is distinct from after_entry->'darts' or before_entry->'checkout' is distinct from after_entry->'checkout' then raise exception 'PENTATHLON_INVALID_CORRECTION';end if;
   if before_entry->raw_key is distinct from after_entry->raw_key then
    changes:=changes+1;
    select count(*) into later_count from jsonb_array_elements(old_log) with ordinality as z(item,ord) where ord>i+1 and item->'player'=to_jsonb(slot);
    if changes>1 or before_entry->'player' is distinct from to_jsonb(slot) or before_entry->>'checkout'='true' or later_count>=3 then raise exception 'PENTATHLON_INVALID_CORRECTION';end if;
   end if;
  end loop;
  if changes<>1 then raise exception 'PENTATHLON_INVALID_CORRECTION';end if;
 else raise exception 'PENTATHLON_CHANGED_HISTORY';end if;
 return new;
end;$function$;

CREATE OR REPLACE FUNCTION public.apply_pentathlon_room_test(p_challenge_id uuid, p_expected_version bigint, p_action text, p_next jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.pentathlon_room_tests%rowtype;v_user uuid:=auth.uid();v_slot integer;
  v_old jsonb;v_old_count integer;v_new_count integer;v_idx integer;v_changed integer:=0;v_owned_later integer;
  v_prev_entry jsonb;v_next_entry jsonb;v_other_slot integer;
begin
  if v_user is null then raise exception 'Authentication required';end if;
  select * into r from public.pentathlon_room_tests where challenge_id=p_challenge_id for update;
  if not found or v_user not in(r.player1_id,r.player2_id) then raise exception 'Pentathlon test not found';end if;
  -- A simultaneous second confirmation may carry the version just before
  -- the first confirmation. No other stale action is permitted.
  if p_expected_version is null or (r.version<>p_expected_version and not (
    p_action='advance' and r.state->>'status'='review' and r.stage_ready_mask in (1,2)
    and r.version=p_expected_version+1
  )) then raise exception 'PENTATHLON_STALE_VERSION';end if;
  if r.match_id is not null and not exists(select 1 from public.matches where id=r.match_id and game_variant='pentathlon' and status='playing')
  then raise exception 'Pentathlon match is no longer active';end if;
  if p_action not in ('turn','advance','undo','correct') then raise exception 'Invalid Pentathlon action';end if;
  if jsonb_typeof(p_next)<>'object' or octet_length(p_next::text)>180000
    or p_next->'players' is distinct from r.state->'players'
    or p_next->'firstStarter' is distinct from r.state->'firstStarter'
    or p_next->'createdAt' is distinct from r.state->'createdAt'
    or p_next->>'version'<>'1'
    or (p_next->>'stageIndex')::integer not between 0 and 7
    or p_next->>'status' not in ('playing','review','finished')
    then raise exception 'Invalid Pentathlon state';end if;
  v_slot:=case when v_user=r.player1_id then 0 else 1 end;
  v_old:=r.state;
  if p_action='turn' then
    if v_old->>'status'<>'playing' or (v_old->'current'->>'turn')::integer<>v_slot
      or p_next->'stageIndex' is distinct from v_old->'stageIndex'
      or p_next->'summaries' is distinct from v_old->'summaries'
         and p_next->>'status'<>'review'
      then raise exception 'Not your turn';end if;
    v_old_count:=jsonb_array_length(coalesce(v_old->'current'->'entries','[]'::jsonb));
    v_new_count:=jsonb_array_length(coalesce(p_next->'current'->'entries','[]'::jsonb));
    if v_new_count<v_old_count or v_new_count>v_old_count+3
      or (v_old_count>0 and p_next->'current'->'entries'->(v_old_count-1) is distinct from v_old->'current'->'entries'->(v_old_count-1))
      then raise exception 'Unexpected turn data';end if;
  elsif p_action='correct' then
    -- Checkout correction is a narrow exception: only the final recorded
    -- own visit, before another visit arrives. The trigger independently
    -- replays the entire state and checks the unchanged log prefix.
    if p_next->>'status'='review' then
      v_old_count:=jsonb_array_length(v_old->'current'->'entries');
      v_new_count:=jsonb_array_length(p_next->'current'->'entries');
      if v_old->>'status' is distinct from 'playing'
        or v_old->'current'->>'kind' is distinct from 'x01'
        or p_next->'current'->>'kind' is distinct from 'x01'
        or p_next->'stageIndex' is distinct from v_old->'stageIndex'
        or v_old_count<1 or v_new_count is distinct from v_old_count
        or v_old->'current'->'entries'->(v_old_count-1)->'player' is distinct from to_jsonb(v_slot)
        or v_old->'current'->'entries'->(v_old_count-1)->'checkout' is distinct from 'false'::jsonb
        or p_next->'current'->'entries'->(v_old_count-1)->'checkout' is distinct from 'true'::jsonb
        or p_next->'current'->'entries'->(v_old_count-1)->'attempt' is not distinct from v_old->'current'->'entries'->(v_old_count-1)->'attempt'
        then raise exception 'PENTATHLON_INVALID_CHECKOUT_CORRECTION';end if;
      perform dartarena_internal.pentathlon_validate(p_next);
    else
    -- Require the same live X01 stage, turn and visit count.
    if v_old->>'status'<>'playing' or p_next->>'status'<>'playing'
      or v_old->'current'->>'kind'<>'x01' or p_next->'current'->>'kind'<>'x01'
      or p_next->'stageIndex' is distinct from v_old->'stageIndex'
      or p_next->'summaries' is distinct from v_old->'summaries'
      or p_next->'total' is distinct from v_old->'total'
      or p_next->'current'->'turn' is distinct from v_old->'current'->'turn'
      or p_next->'current'->'starter' is distinct from v_old->'current'->'starter'
      or p_next->'current'->'start' is distinct from v_old->'current'->'start'
      or p_next->'current'->'used' is distinct from v_old->'current'->'used'
      or p_next->'current'->'pending' is distinct from v_old->'current'->'pending'
      or p_next->'current'->'done' is distinct from v_old->'current'->'done'
      or p_next->'current'->'win' is distinct from v_old->'current'->'win'
      then raise exception 'Pentathlon correction must preserve stage and turn order';end if;
    v_other_slot:=1-v_slot;
    if p_next->'current'->'remaining'->v_other_slot is distinct from v_old->'current'->'remaining'->v_other_slot
      or p_next->'current'->'pent'->v_other_slot is distinct from v_old->'current'->'pent'->v_other_slot
      or p_next->'current'->'visitCounts'->v_other_slot is distinct from v_old->'current'->'visitCounts'->v_other_slot
      then raise exception 'Cannot change opponent Pentathlon totals';end if;
    v_old_count:=jsonb_array_length(coalesce(v_old->'current'->'entries','[]'::jsonb));
    v_new_count:=jsonb_array_length(coalesce(p_next->'current'->'entries','[]'::jsonb));
    if v_old_count<1 or v_old_count<>v_new_count then raise exception 'Correction must preserve visit count';end if;
    for v_idx in 0..v_old_count-1 loop
      v_prev_entry:=v_old->'current'->'entries'->v_idx;
      v_next_entry:=p_next->'current'->'entries'->v_idx;
      if v_prev_entry->>'type' is distinct from v_next_entry->>'type'
        or v_prev_entry->'player' is distinct from v_next_entry->'player'
        or v_prev_entry->'darts' is distinct from v_next_entry->'darts'
        or v_prev_entry->'checkout' is distinct from v_next_entry->'checkout'
        then raise exception 'Correction cannot change visits or checkout';end if;
      if v_prev_entry->'attempt' is distinct from v_next_entry->'attempt' then
        v_changed:=v_changed+1;
        if v_changed<>1 or v_prev_entry->>'type'<>'visit'
          or (v_prev_entry->>'player')::integer<>v_slot
          or v_prev_entry->>'checkout'='true'
          or jsonb_typeof(v_next_entry->'attempt')<>'number'
          or (v_next_entry->>'attempt')::integer not between 0 and 180
          then raise exception 'Only own recent non-checkout X01 visit may change';end if;
        select count(*) into v_owned_later
          from jsonb_array_elements(v_old->'current'->'entries') with ordinality as e(entry,ord)
          where e.ord>v_idx+1 and e.entry->>'type'='visit'
            and (e.entry->>'player')::integer=v_slot;
        if v_owned_later>=3 then raise exception 'Only last three own visits may be corrected';end if;
      end if;
    end loop;
    if v_changed<>1 then raise exception 'Exactly one visit score must change';end if;
    end if;
  elsif p_action='advance' then
    if v_old->>'status'<>'review'
       or (p_next->>'stageIndex')::integer<>(v_old->>'stageIndex')::integer+1
       or p_next->'summaries' is distinct from v_old->'summaries'
       or p_next->'total' is distinct from v_old->'total'
       then raise exception 'Cannot advance Pentathlon stage';end if;
    -- A readiness acknowledgement is not a new game state. Validate the
    -- proposed state before recording readiness and preserve last_actor.
    perform dartarena_internal.pentathlon_validate(p_next);
    if p_next->'undo' is distinct from '[]'::jsonb
      or p_next->>'status' not in ('playing','finished')
      or (p_next->>'status'='playing' and p_next->'current'->'entries' is distinct from '[]'::jsonb)
      then raise exception 'PENTATHLON_INVALID_ADVANCE';end if;
    if (r.stage_ready_mask & (1 << v_slot))<>0 then return to_jsonb(r);end if;
    if r.stage_ready_mask=0 then
      update public.pentathlon_room_tests set stage_ready_mask=(1 << v_slot),
        version=version+1,updated_at=now()
      where challenge_id=p_challenge_id returning * into r;
      return to_jsonb(r);
    end if;
    -- The row lock serializes both confirmations; only the second changes state.
  else
    if r.last_actor is distinct from v_user or v_old->>'status' not in ('playing','review')
       or jsonb_array_length(coalesce(v_old->'undo','[]'::jsonb))<>1
       or p_next-'undo' is distinct from (v_old->'undo'->0)-'undo'
       then raise exception 'Cannot undo another player''s turn';end if;
  end if;
  update public.pentathlon_room_tests set state=p_next,version=version+1,stage_ready_mask=0,
    last_actor=case when p_action='advance' then null else v_user end,
    updated_at=now()
  where challenge_id=p_challenge_id returning * into r;
  if r.match_id is not null and p_next->>'status'='finished' then
    update public.matches
      set status='finished',finished_at=now(),updated_at=now(),
        winner_id=case
          when (p_next->'total'->>0)::integer>(p_next->'total'->>1)::integer then r.player1_id
          when (p_next->'total'->>1)::integer>(p_next->'total'->>0)::integer then r.player2_id
          else null end
      where id=r.match_id and game_variant='pentathlon' and status='playing';
    update public.profiles set status='unavailable'
      where id in(r.player1_id,r.player2_id);
  end if;
  return to_jsonb(r);
end;$function$;
