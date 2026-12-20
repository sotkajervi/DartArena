set local lock_timeout = '2s';
-- X01 RPCs use matches.updated_at as their optimistic concurrency token.
-- now() is fixed at transaction start, before a concurrent row lock is acquired.
-- Keep the normal timestamp unless it would repeat or go backwards.
create function private.advance_x01_revision()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
revoke all on function private.advance_x01_revision() from public, anon, authenticated;

create trigger advance_x01_revision
before update of updated_at on public.matches
for each row
when (coalesce(old.game_variant, 'x01') = 'x01'
      and old.status = 'playing'
      and new.updated_at <= old.updated_at)
execute function private.advance_x01_revision();
