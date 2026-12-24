-- 0004 Businesses, membership, marketplace listings.

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  slug text not null unique,
  description text check (char_length(description) <= 2000),
  category text not null check (category in ('food','fashion_beauty','electronics_phones','repairs_artisans','printing_design','professional_services','event_services','retail','other')),
  location text check (char_length(location) <= 150),
  phone text check (phone ~ '^[0-9+()\s-]{6,25}$'),
  whatsapp text check (whatsapp ~ '^[0-9+]{6,20}$'),
  email text check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  website text check (website ~* '^https?://'),
  social_links jsonb not null default '{}' check (jsonb_typeof(social_links) = 'object'),
  logo_path text,
  opening_hours jsonb check (opening_hours is null or jsonb_typeof(opening_hours) = 'object'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  verified_at timestamptz, verified_by uuid references public.profiles (id) on delete set null, verification_note text,
  publication_status text not null default 'pending' check (publication_status in ('draft', 'pending', 'published', 'rejected', 'suspended')),
  is_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index businesses_browse_idx on public.businesses (category, created_at desc) where publication_status = 'published';
create index businesses_featured_idx on public.businesses (is_featured, created_at desc) where publication_status = 'published';
create index businesses_owner_idx on public.businesses (owner_id);
create index businesses_fts_idx on public.businesses using gin (to_tsvector('english', name || ' ' || coalesce(description, '')));

create function private.set_business_slug() returns trigger language plpgsql set search_path = '' as $$
begin
  new.slug := coalesce(nullif(btrim(lower(regexp_replace(new.name, '[^a-zA-Z0-9]+', '-', 'g')), '-'), ''), 'business') || '-' || substr(replace(new.id::text, '-', ''), 1, 6);
  return new;
end $$;
create trigger trg_0_slug before insert on public.businesses for each row execute function private.set_business_slug();
create trigger trg_1_protect before update on public.businesses for each row execute function private.protect_columns(
  'owner_id', 'slug', 'verification_status', 'verified_at', 'verified_by', 'verification_note', 'publication_status', 'is_featured', 'created_at');
create trigger trg_3_updated_at before update on public.businesses for each row execute function private.set_updated_at();

create table public.business_members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  member_role text not null check (member_role in ('owner', 'manager', 'editor')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index business_members_user_idx on public.business_members (user_id);

create function private.is_business_member(p_business uuid, p_roles text[] default array['owner', 'manager', 'editor']) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid()) and m.member_role = any (p_roles)) $$;

create function private.add_business_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.business_members (business_id, user_id, member_role) values (new.id, new.owner_id, 'owner'); return new; end $$;
create trigger trg_9_owner_member after insert on public.businesses for each row execute function private.add_business_owner();

create table public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text check (char_length(description) <= 3000),
  listing_type text not null default 'product' check (listing_type in ('product', 'service')),
  category text not null check (category in ('food','fashion_beauty','electronics_phones','repairs_artisans','printing_design','professional_services','event_services','retail','other')),
  price numeric(12, 2) check (price >= 0),
  currency char(3) not null default 'NGN' check (currency = 'NGN'),
  location text check (char_length(location) <= 150),
  media_paths text[] not null default '{}' check (cardinality(media_paths) <= 8),
  availability text not null default 'available' check (availability in ('available', 'unavailable', 'sold_out')),
  contact_phone text check (contact_phone ~ '^[0-9+()\s-]{6,25}$'),
  contact_whatsapp text check (contact_whatsapp ~ '^[0-9+]{6,20}$'),
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'removed', 'expired')),
  is_featured boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or expires_at > created_at)
);
create index listings_browse_idx on public.marketplace_listings (category, created_at desc) where status = 'published';
create index listings_business_idx on public.marketplace_listings (business_id);
create index listings_owner_idx on public.marketplace_listings (owner_id);
create index listings_fts_idx on public.marketplace_listings using gin (to_tsvector('english', title || ' ' || coalesce(description, '')));
create trigger trg_0_rate before insert on public.marketplace_listings for each row execute function private.rate_limit('owner_id', '30', '1 day');
create trigger trg_1_protect before update on public.marketplace_listings for each row execute function private.protect_columns('owner_id', 'status', 'is_featured', 'created_at');
create trigger trg_3_updated_at before update on public.marketplace_listings for each row execute function private.set_updated_at();

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.marketplace_listings enable row level security;
revoke all on public.businesses, public.business_members, public.marketplace_listings from anon, authenticated;

grant select on public.businesses to anon, authenticated;
grant insert (name, description, category, location, phone, whatsapp, email, website, social_links, logo_path, opening_hours) on public.businesses to authenticated;
grant update (name, description, category, location, phone, whatsapp, email, website, social_links, logo_path, opening_hours) on public.businesses to authenticated;
grant delete on public.businesses to authenticated;
create policy businesses_select on public.businesses for select to anon, authenticated using (
  publication_status = 'published' or owner_id = (select auth.uid()) or private.is_business_member(id) or private.is_moderator());
create policy businesses_insert on public.businesses for insert to authenticated with check (owner_id = (select auth.uid()) and private.is_active());
create policy businesses_update on public.businesses for update to authenticated
  using (private.is_business_member(id) and publication_status <> 'suspended' and private.is_active()) with check (private.is_business_member(id));
create policy businesses_delete on public.businesses for delete to authenticated using (owner_id = (select auth.uid()) or private.is_admin());

grant select, delete on public.business_members to authenticated;
grant insert (business_id, user_id, member_role) on public.business_members to authenticated;
create policy members_select on public.business_members for select to authenticated using (
  user_id = (select auth.uid()) or private.is_business_member(business_id, array['owner', 'manager']) or private.is_moderator());
create policy members_insert on public.business_members for insert to authenticated with check (
  private.is_admin() or (private.is_business_member(business_id, array['owner']) and member_role in ('manager', 'editor')));
create policy members_delete on public.business_members for delete to authenticated using (
  private.is_admin()
  or (member_role <> 'owner' and (user_id = (select auth.uid()) or private.is_business_member(business_id, array['owner']))));

grant select on public.marketplace_listings to anon, authenticated;
grant insert (business_id, title, description, listing_type, category, price, location, media_paths, availability, contact_phone, contact_whatsapp, expires_at)
  on public.marketplace_listings to authenticated;
grant update (business_id, title, description, listing_type, category, price, location, media_paths, availability, contact_phone, contact_whatsapp, expires_at)
  on public.marketplace_listings to authenticated;
grant delete on public.marketplace_listings to authenticated;
create policy listings_select on public.marketplace_listings for select to anon, authenticated using (
  (status = 'published' and (expires_at is null or expires_at > now())
    and (business_id is null or exists (select 1 from public.businesses b where b.id = business_id)))   -- hidden if its business is not visible
  or owner_id = (select auth.uid()) or (business_id is not null and private.is_business_member(business_id)) or private.is_moderator());
create policy listings_insert on public.marketplace_listings for insert to authenticated with check (
  owner_id = (select auth.uid()) and private.is_active() and (business_id is null or private.is_business_member(business_id)));
create policy listings_update on public.marketplace_listings for update to authenticated
  using ((owner_id = (select auth.uid()) or (business_id is not null and private.is_business_member(business_id))) and status <> 'removed' and private.is_active())
  with check (business_id is null or private.is_business_member(business_id));
create policy listings_delete on public.marketplace_listings for delete to authenticated using (
  owner_id = (select auth.uid()) or (business_id is not null and private.is_business_member(business_id, array['owner', 'manager'])) or private.is_moderator());

revoke execute on function private.set_business_slug(), private.add_business_owner(), private.is_business_member(uuid, text[]) from public, anon, authenticated;
grant execute on function private.is_business_member(uuid, text[]) to anon, authenticated;
