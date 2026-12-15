-- Install only after review. Preserve existing pilot grants; public beta remains closed.
begin;
create table if not exists seer_access_private.access_control (
 singleton boolean primary key default true check(singleton),
 mode text not null check(mode in ('owner_only','pilot','public'))
);
insert into seer_access_private.access_control(singleton,mode) values(true,'pilot') on conflict(singleton) do nothing;
alter table seer_access_private.access_control enable row level security;
revoke all on table seer_access_private.access_control from public,anon,authenticated;
grant select on table seer_access_private.access_control to authenticated;
drop policy if exists read_access_mode on seer_access_private.access_control;
create policy read_access_mode on seer_access_private.access_control for select to authenticated using(true);

-- Replicate only the singleton access mode, never pilot identities or board IDs.
do $realtime$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='seer_access_private' and tablename='access_control') then
  alter publication supabase_realtime add table seer_access_private.access_control;
 end if;
end $realtime$;


create or replace function public.seer_access_mode()
returns text language sql stable security invoker set search_path=pg_catalog
as $$ select coalesce((select mode from seer_access_private.access_control where singleton),'owner_only') $$;
revoke all on function public.seer_access_mode() from public,anon,authenticated;
grant execute on function public.seer_access_mode() to authenticated;

create or replace function public.set_seer_access_mode(p_mode text)
returns text language plpgsql security definer set search_path=pg_catalog
as $$
begin
 if auth.uid() is null or not coalesce(public.is_owner(),false) then raise exception 'Owner required'; end if;
 if p_mode is null or p_mode not in ('owner_only','pilot','public') then raise exception 'Invalid SEER mode'; end if;
 update seer_access_private.access_control set mode=p_mode where singleton;
 if not found then raise exception 'SEER access control unavailable'; end if;
 return p_mode;
end $$;
revoke all on function public.set_seer_access_mode(text) from public,anon,authenticated;
grant execute on function public.set_seer_access_mode(text) to authenticated;

create or replace function public.seer_public_beta_enabled()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $$ select public.seer_access_mode()='public' $$;
revoke all on function public.seer_public_beta_enabled() from public,anon,authenticated;
grant execute on function public.seer_public_beta_enabled() to authenticated;

create or replace function public.seer_player_access()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $$
 select auth.uid() is not null and (
  coalesce(public.is_owner(),false)
  or (not coalesce(auth.jwt()->>'is_anonymous'='true',false) and (
   public.seer_public_beta_enabled()
   or (public.seer_access_mode()='pilot' and exists(
    select 1 from seer_access_private.pilot_accounts p where p.user_id=auth.uid() and p.expires_at>now()
   ))
  ))
 )
$$;
revoke all on function public.seer_player_access() from public,anon,authenticated;
grant execute on function public.seer_player_access() to authenticated;
commit;
