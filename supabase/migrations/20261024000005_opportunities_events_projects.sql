-- 0005 Opportunities, events, innovation projects. All are reviewed before public display.
-- Verification is a separate, admin-only state (see admin_set_verification). Nothing is "verified" by default.

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  provider text not null check (char_length(btrim(provider)) between 2 and 120),
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null check (char_length(description) between 10 and 5000),
  qualifications text check (char_length(qualifications) <= 2000),
  category text not null check (category in ('job','internship','scholarship','grant','training','freelance','apprenticeship','competition','call_for_applications','other')),
  location text check (char_length(location) <= 150),
  work_arrangement text check (work_arrangement in ('onsite', 'remote', 'hybrid')),
  application_url text check (application_url ~* '^https?://'),
  application_instructions text check (char_length(application_instructions) <= 1000),
  deadline timestamptz,
  expires_at timestamptz,
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  verified_at timestamptz, verified_by uuid references public.profiles (id) on delete set null, verification_note text,
  publication_status text not null default 'pending' check (publication_status in ('pending', 'published', 'rejected', 'removed')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (application_url is not null or application_instructions is not null),   -- applicants must be told how to apply
  check (expires_at is null or deadline is null or expires_at >= deadline)
);
create index opportunities_browse_idx on public.opportunities (published_at desc, id desc) where publication_status = 'published';
create index opportunities_cat_idx on public.opportunities (category, deadline) where publication_status = 'published';
create index opportunities_creator_idx on public.opportunities (creator_id, created_at desc);
create index opportunities_fts_idx on public.opportunities using gin (to_tsvector('english', title || ' ' || provider || ' ' || description));

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organiser_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  organiser_name text check (char_length(organiser_name) <= 120),
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text check (char_length(description) <= 5000),
  audience text not null default 'public' check (audience in ('public', 'campus')),
  campus_name text check (char_length(campus_name) <= 120),
  category text not null default 'community' check (category in ('community','campus','business','sports','entertainment','education','technology','other')),
  venue text check (char_length(venue) <= 200),
  location text check (char_length(location) <= 150),
  starts_at timestamptz not null,
  ends_at timestamptz,
  registration_url text check (registration_url ~* '^https?://'),
  cover_path text,
  status text not null default 'pending' check (status in ('pending', 'published', 'cancelled', 'rejected', 'removed')),
  verification_status text not null default 'submitted' check (verification_status in ('submitted', 'verified')),   -- label shown to the public
  verified_at timestamptz, verified_by uuid references public.profiles (id) on delete set null, verification_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index events_upcoming_idx on public.events (starts_at, id) where status in ('published', 'cancelled');
create index events_organiser_idx on public.events (organiser_id, created_at desc);
create index events_fts_idx on public.events using gin (to_tsvector('english', title || ' ' || coalesce(description, '')));

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  organisation text not null check (char_length(btrim(organisation)) between 2 and 120),
  title text not null check (char_length(btrim(title)) between 3 and 150),
  description text not null check (char_length(description) between 10 and 5000),
  sector text not null check (sector in ('agriculture','technology','energy','health','education','manufacturing','trade_services','creative','other')),
  location text check (char_length(location) <= 150),
  stage text not null default 'idea' check (stage in ('idea', 'prototype', 'early_revenue', 'growth', 'established')),
  funding_sought numeric(14, 2) check (funding_sought >= 0),
  funding_currency char(3) default 'NGN' check (funding_currency in ('NGN', 'USD')),
  funding_notes text check (char_length(funding_notes) <= 1000),
  enquiry_method text not null default 'platform_form' check (enquiry_method in ('platform_form', 'public_email')),
  public_contact text check (char_length(public_contact) <= 200),
  cover_path text,
  review_status text not null default 'pending' check (review_status in ('pending', 'published', 'rejected', 'removed')),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'reviewed', 'verified')),
  is_official boolean not null default false,      -- official institutional announcement; admin-set only
  verified_at timestamptz, verified_by uuid references public.profiles (id) on delete set null, verification_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (enquiry_method <> 'public_email' or public_contact is not null)
);
-- NOTE: private investment documents and partnership enquiries are deliberately NOT here. They get their own private tables/bucket in Milestone 9.
create index projects_browse_idx on public.projects (sector, created_at desc) where review_status = 'published';
create index projects_creator_idx on public.projects (creator_id, created_at desc);
create index projects_fts_idx on public.projects using gin (to_tsvector('english', title || ' ' || organisation || ' ' || description));

create trigger trg_0_rate before insert on public.opportunities for each row execute function private.rate_limit('creator_id', '10', '1 day');
create trigger trg_0_rate before insert on public.events for each row execute function private.rate_limit('organiser_id', '10', '1 day');
create trigger trg_0_rate before insert on public.projects for each row execute function private.rate_limit('creator_id', '5', '1 day');
create trigger trg_1_protect before update on public.opportunities for each row execute function private.protect_columns('creator_id','verification_status','verified_at','verified_by','verification_note','publication_status','published_at','created_at');
create trigger trg_1_protect before update on public.events for each row execute function private.protect_columns('organiser_id','status','verification_status','verified_at','verified_by','verification_note','created_at');
create trigger trg_1_protect before update on public.projects for each row execute function private.protect_columns('creator_id','review_status','verification_status','is_official','verified_at','verified_by','verification_note','created_at');
create trigger trg_2_reset before update on public.opportunities for each row execute function private.reset_review_on_edit('publication_status', 'verification_status', 'unverified');
create trigger trg_2_reset before update on public.events for each row execute function private.reset_review_on_edit('status', 'verification_status', 'submitted');
create trigger trg_2_reset before update on public.projects for each row execute function private.reset_review_on_edit('review_status', 'verification_status', 'unverified');
create trigger trg_3_updated_at before update on public.opportunities for each row execute function private.set_updated_at();
create trigger trg_3_updated_at before update on public.events for each row execute function private.set_updated_at();
create trigger trg_3_updated_at before update on public.projects for each row execute function private.set_updated_at();
create trigger trg_4_published before update on public.opportunities for each row execute function private.stamp_published('publication_status');

alter table public.opportunities enable row level security;
alter table public.events enable row level security;
alter table public.projects enable row level security;
revoke all on public.opportunities, public.events, public.projects from anon, authenticated;

grant select on public.opportunities to anon, authenticated;
grant insert (provider, title, description, qualifications, category, location, work_arrangement, application_url, application_instructions, deadline, expires_at) on public.opportunities to authenticated;
grant update (provider, title, description, qualifications, category, location, work_arrangement, application_url, application_instructions, deadline, expires_at) on public.opportunities to authenticated;
grant delete on public.opportunities to authenticated;
create policy opps_select on public.opportunities for select to anon, authenticated using (
  (publication_status = 'published' and (expires_at is null or expires_at > now())) or creator_id = (select auth.uid()) or private.is_moderator());
create policy opps_insert on public.opportunities for insert to authenticated with check (creator_id = (select auth.uid()) and private.is_active());
create policy opps_update on public.opportunities for update to authenticated
  using (creator_id = (select auth.uid()) and publication_status in ('pending', 'published', 'rejected') and private.is_active()) with check (creator_id = (select auth.uid()));
create policy opps_delete on public.opportunities for delete to authenticated using (creator_id = (select auth.uid()) or private.is_moderator());

grant select on public.events to anon, authenticated;
grant insert (organiser_name, title, description, audience, campus_name, category, venue, location, starts_at, ends_at, registration_url, cover_path) on public.events to authenticated;
grant update (organiser_name, title, description, audience, campus_name, category, venue, location, starts_at, ends_at, registration_url, cover_path) on public.events to authenticated;
grant delete on public.events to authenticated;
create policy events_select on public.events for select to anon, authenticated using (
  status in ('published', 'cancelled') or organiser_id = (select auth.uid()) or private.is_moderator());
create policy events_insert on public.events for insert to authenticated with check (organiser_id = (select auth.uid()) and private.is_active());
create policy events_update on public.events for update to authenticated
  using (organiser_id = (select auth.uid()) and status in ('pending', 'published', 'rejected') and private.is_active()) with check (organiser_id = (select auth.uid()));
create policy events_delete on public.events for delete to authenticated using (organiser_id = (select auth.uid()) or private.is_moderator());

grant select on public.projects to anon, authenticated;
grant insert (organisation, title, description, sector, location, stage, funding_sought, funding_currency, funding_notes, enquiry_method, public_contact, cover_path) on public.projects to authenticated;
grant update (organisation, title, description, sector, location, stage, funding_sought, funding_currency, funding_notes, enquiry_method, public_contact, cover_path) on public.projects to authenticated;
grant delete on public.projects to authenticated;
create policy projects_select on public.projects for select to anon, authenticated using (review_status = 'published' or creator_id = (select auth.uid()) or private.is_moderator());
create policy projects_insert on public.projects for insert to authenticated with check (creator_id = (select auth.uid()) and private.is_active());
create policy projects_update on public.projects for update to authenticated
  using (creator_id = (select auth.uid()) and review_status in ('pending', 'published', 'rejected') and private.is_active()) with check (creator_id = (select auth.uid()));
create policy projects_delete on public.projects for delete to authenticated using (creator_id = (select auth.uid()) or private.is_moderator());
