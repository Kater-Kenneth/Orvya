-- 0001 Foundation: private schema + generic trigger helpers.
-- Convention: helper functions live in schema "private" (NOT exposed by the Data API), use SECURITY DEFINER only when they must
-- bypass RLS, and always set search_path = ''. Every function's EXECUTE is explicitly revoked and then re-granted only where needed.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

create function private.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create function private.try_uuid(t text) returns uuid language plpgsql immutable set search_path = '' as $$
begin return t::uuid; exception when others then return null; end $$;

-- Defence in depth: ordinary API roles may not change the named columns (args), even if a column grant is later widened by mistake.
-- Trusted contexts (service_role, postgres, SECURITY DEFINER functions owned by postgres) are not affected.
create function private.protect_columns() returns trigger language plpgsql set search_path = '' as $$
declare c text;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  foreach c in array tg_argv loop
    if to_jsonb(new) -> c is distinct from to_jsonb(old) -> c then
      raise exception 'column "%" cannot be changed directly', c using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

-- Simple anti-spam: BEFORE INSERT trigger. args: owner column, max rows, window (e.g. 'author_id','20','1 hour'). Moderators are exempt.
create function private.rate_limit() returns trigger language plpgsql set search_path = '' as $$
declare n int;
begin
  if current_user not in ('anon', 'authenticated') or private.is_moderator() then return new; end if;
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - $2::interval', tg_table_schema, tg_table_name, tg_argv[0])
    into n using auth.uid(), tg_argv[2];
  if n >= tg_argv[1]::int then raise exception 'Rate limit exceeded. Please try again later.' using errcode = 'P0001'; end if;
  return new;
end $$;

-- When non-staff edit already-published reviewable content, send it back to review (prevents publish-then-swap).
-- args: status column, verification column (or ''), value to reset verification to.
create function private.reset_review_on_edit() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return new; end if;
  if to_jsonb(old) ->> tg_argv[0] = 'published' then
    new := jsonb_populate_record(new, jsonb_build_object(tg_argv[0], 'pending'));
    if tg_argv[1] <> '' then new := jsonb_populate_record(new, jsonb_build_object(tg_argv[1], tg_argv[2])); end if;
  end if;
  return new;
end $$;

-- Stamps published_at the first time a row becomes published. arg: status column.
create function private.stamp_published() returns trigger language plpgsql set search_path = '' as $$
begin
  if to_jsonb(new) ->> tg_argv[0] = 'published' and to_jsonb(old) ->> tg_argv[0] is distinct from 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;

revoke execute on function private.set_updated_at(), private.try_uuid(text), private.protect_columns(), private.rate_limit(),
  private.reset_review_on_edit(), private.stamp_published() from public, anon, authenticated;
grant execute on function private.try_uuid(text) to anon, authenticated;
