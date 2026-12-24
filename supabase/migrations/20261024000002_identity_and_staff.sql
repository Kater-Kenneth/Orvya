-- 0002 Identity and staff: profiles, roles, suspensions, audit log, authorization helpers, signup trigger, admin functions.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  username text unique check (username ~ '^[a-z0-9_]{3,30}$'),
  avatar_url text check (avatar_url is null or avatar_url ~* '^https?://'),
  bio text check (char_length(bio) <= 500),
  location text check (char_length(location) <= 100),
  headline text check (char_length(headline) <= 120),   -- optional professional line
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Roles are NEVER read from profiles or user_metadata. Only this table (written by admin_set_role) grants privileges.
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('moderator', 'admin')),
  granted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
create table public.account_restrictions (   -- a row = account suspended; deleting the row = reinstated
  user_id uuid primary key references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  suspended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.moderation_actions (     -- append-only audit trail; no API role has INSERT/UPDATE/DELETE
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid references public.profiles (id) on delete set null,
  target_type text not null check (char_length(target_type) between 2 and 40),
  target_id uuid not null,
  action text not null check (char_length(action) between 2 and 80),
  reason text check (char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);
create index moderation_actions_target_idx on public.moderation_actions (target_type, target_id);
create index moderation_actions_created_idx on public.moderation_actions (created_at desc);
create index user_roles_role_idx on public.user_roles (role);

-- Authorization helpers (SECURITY DEFINER so policies can consult user_roles without exposing it).
create function private.has_role(r text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role = r) $$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_role('admin') $$;
create function private.is_moderator() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles where user_id = (select auth.uid()) and role in ('moderator', 'admin')) $$;
create function private.is_active() returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and not exists (select 1 from public.account_restrictions where user_id = (select auth.uid())) $$;

-- Signup: create the profile. Only display_name is read from user metadata, length-limited, and it grants nothing.
create function private.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(btrim(left(new.raw_user_meta_data ->> 'display_name', 60)), ''), 'New member'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

create trigger trg_1_protect before update on public.profiles for each row execute function private.protect_columns('id', 'created_at');
create trigger trg_3_updated_at before update on public.profiles for each row execute function private.set_updated_at();

-- Trusted staff operations (the only way to change roles or suspensions).
create function public.admin_set_role(p_user uuid, p_role text, p_grant boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_role not in ('moderator', 'admin') then raise exception 'Unknown role' using errcode = '22023'; end if;
  if p_grant then
    insert into public.user_roles (user_id, role, granted_by) values (p_user, p_role, auth.uid()) on conflict do nothing;
  else
    if p_role = 'admin' and (select count(*) from public.user_roles where role = 'admin') <= 1 then
      raise exception 'Cannot remove the last administrator' using errcode = '22023';
    end if;
    delete from public.user_roles where user_id = p_user and role = p_role;
  end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action) values (auth.uid(), 'user', p_user, case when p_grant then 'grant_role:' else 'revoke_role:' end || p_role);
end $$;

create function public.admin_set_suspension(p_user uuid, p_suspend boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_suspend then
    if p_user = auth.uid() or exists (select 1 from public.user_roles where user_id = p_user) then
      raise exception 'Staff accounts cannot be suspended here' using errcode = '22023';
    end if;
    insert into public.account_restrictions (user_id, reason, suspended_by) values (p_user, coalesce(p_reason, ''), auth.uid())
      on conflict (user_id) do update set reason = excluded.reason, suspended_by = excluded.suspended_by;
  else
    delete from public.account_restrictions where user_id = p_user;
  end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason)
  values (auth.uid(), 'user', p_user, case when p_suspend then 'suspend' else 'reinstate' end, p_reason);
end $$;

-- RLS + grants
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.account_restrictions enable row level security;
alter table public.moderation_actions enable row level security;
revoke all on public.profiles, public.user_roles, public.account_restrictions, public.moderation_actions from anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant update (display_name, username, avatar_url, bio, location, headline) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to anon, authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) and private.is_active()) with check (id = (select auth.uid()) and private.is_active());

grant select on public.user_roles to authenticated;
create policy user_roles_select on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or private.is_admin());

grant select on public.account_restrictions to authenticated;
create policy restrictions_select on public.account_restrictions for select to authenticated using (user_id = (select auth.uid()) or private.is_moderator());

grant select on public.moderation_actions to authenticated;
create policy moderation_select on public.moderation_actions for select to authenticated using (private.is_moderator());

revoke execute on function private.has_role(text), private.is_admin(), private.is_moderator(), private.is_active(), private.handle_new_user(),
  public.admin_set_role(uuid, text, boolean), public.admin_set_suspension(uuid, boolean, text) from public, anon, authenticated;
grant execute on function private.has_role(text), private.is_admin(), private.is_moderator(), private.is_active() to anon, authenticated;
grant execute on function public.admin_set_role(uuid, text, boolean), public.admin_set_suspension(uuid, boolean, text) to authenticated;
