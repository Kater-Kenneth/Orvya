-- 0006 Advertising. Advertisers can draft and submit; only staff (via moderate_set_status) can approve. Events are recorded only by record_ad_event().

create table public.advertisements (
  id uuid primary key default gen_random_uuid(),
  advertiser_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  business_id uuid references public.businesses (id) on delete set null,
  campaign_name text not null check (char_length(btrim(campaign_name)) between 3 and 100),
  placement text not null check (placement in ('sponsored_post','featured_business','sponsored_event','opportunity_promotion','category_banner','business_upgrade')),
  target_category text check (char_length(target_category) <= 50),
  target_location text check (char_length(target_location) <= 100),
  headline text not null check (char_length(btrim(headline)) between 3 and 120),
  body text check (char_length(body) <= 500),               -- plain text only; never rendered as HTML
  destination_url text not null check (destination_url ~* '^https?://'),
  media_path text,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'paused', 'ended')),
  starts_at timestamptz,
  ends_at timestamptz,
  rejection_reason text,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
  -- Budget/pricing columns are intentionally absent: no commercial workflow exists yet (spec section 17).
);
create index ads_active_idx on public.advertisements (placement, starts_at, ends_at) where status = 'approved';
create index ads_advertiser_idx on public.advertisements (advertiser_id, created_at desc);

create table public.ad_events (
  id bigint generated always as identity primary key,
  advertisement_id uuid not null references public.advertisements (id) on delete cascade,
  event_type text not null check (event_type in ('impression', 'click')),
  session_id text not null check (session_id ~ '^[A-Za-z0-9_-]{16,64}$'),     -- anonymous random id from the browser; no user id stored
  occurred_at timestamptz not null default now()
);
create index ad_events_lookup_idx on public.ad_events (advertisement_id, event_type, session_id, occurred_at desc);
create index ad_events_report_idx on public.ad_events (advertisement_id, occurred_at);

create function private.owns_ad(p_ad uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.advertisements a where a.id = p_ad and a.advertiser_id = (select auth.uid())) $$;

create trigger trg_0_rate before insert on public.advertisements for each row execute function private.rate_limit('advertiser_id', '20', '1 day');
create trigger trg_1_protect before update on public.advertisements for each row execute function private.protect_columns('advertiser_id','status','approved_by','approved_at','rejection_reason','created_at');
create trigger trg_3_updated_at before update on public.advertisements for each row execute function private.set_updated_at();

alter table public.advertisements enable row level security;
alter table public.ad_events enable row level security;
revoke all on public.advertisements, public.ad_events from anon, authenticated;

-- Visitors may only see the creative fields of currently running approved ads (column-level grant).
grant select (id, placement, target_category, target_location, headline, body, destination_url, media_path, status, starts_at, ends_at, business_id) on public.advertisements to anon;
grant select on public.advertisements to authenticated;
grant insert (business_id, campaign_name, placement, target_category, target_location, headline, body, destination_url, media_path, starts_at, ends_at) on public.advertisements to authenticated;
grant update (business_id, campaign_name, placement, target_category, target_location, headline, body, destination_url, media_path, starts_at, ends_at) on public.advertisements to authenticated;
grant delete on public.advertisements to authenticated;
create policy ads_select on public.advertisements for select to anon, authenticated using (
  (status = 'approved' and starts_at <= now() and ends_at > now()) or advertiser_id = (select auth.uid()) or private.is_moderator());
create policy ads_insert on public.advertisements for insert to authenticated with check (
  advertiser_id = (select auth.uid()) and private.is_active() and (business_id is null or private.is_business_member(business_id, array['owner', 'manager'])));
create policy ads_update on public.advertisements for update to authenticated
  using (advertiser_id = (select auth.uid()) and status in ('draft', 'rejected') and private.is_active())
  with check (advertiser_id = (select auth.uid()) and (business_id is null or private.is_business_member(business_id, array['owner', 'manager'])));
create policy ads_delete on public.advertisements for delete to authenticated using (advertiser_id = (select auth.uid()) and status = 'draft');

grant select on public.ad_events to authenticated;
create policy ad_events_select on public.ad_events for select to authenticated using (private.owns_ad(advertisement_id) or private.is_moderator());

revoke execute on function private.owns_ad(uuid) from public, anon, authenticated;
grant execute on function private.owns_ad(uuid) to authenticated;
