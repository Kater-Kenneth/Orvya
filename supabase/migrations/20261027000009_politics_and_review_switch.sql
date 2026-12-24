-- 0009 Politics category, per-category review switch, extra report reasons, no political ad targeting.
-- This is a NEW migration: 0001-0008 are never edited after being applied.

-- 1) Politics is a post category.
alter table public.posts drop constraint posts_category_check;
alter table public.posts add constraint posts_category_check check (category in
  ('community_news','general','business','education','technology','sports','entertainment','events','announcements','politics','campus','opportunities'));

-- 2) Reports can say why. Politics adds misinformation and hate/violence as first-class reasons.
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in
  ('spam','scam','harassment','impersonation','misleading','misinformation','hate_or_violence','inappropriate','illegal','other'));

-- 3) Review switch: an admin can require approval for any category without a code change (e.g. during an election).
--    The rule applies by CATEGORY, never by viewpoint. Politics starts with review ON (cautious default; change with admin_set_category_review).
create table public.category_settings (
  category text primary key check (category in
    ('community_news','general','business','education','technology','sports','entertainment','events','announcements','politics','campus','opportunities')),
  requires_review boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.category_settings (category, requires_review) values
  ('community_news', false), ('general', false), ('business', false), ('education', false), ('technology', false), ('sports', false),
  ('entertainment', false), ('events', false), ('announcements', false), ('politics', true), ('campus', false), ('opportunities', false);
create trigger trg_3_updated_at before update on public.category_settings for each row execute function private.set_updated_at();

alter table public.category_settings enable row level security;
revoke all on public.category_settings from anon, authenticated;
grant select on public.category_settings to anon, authenticated;     -- public on purpose: the composer tells people "this category is reviewed"
create policy category_settings_select on public.category_settings for select to anon, authenticated using (true);

create function public.admin_set_category_review(p_category text, p_required boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'A reason is required' using errcode = '22023'; end if;
  update public.category_settings set requires_review = p_required, updated_by = auth.uid() where category = p_category;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Unknown category' using errcode = 'P0002'; end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason)
  values (auth.uid(), 'category', md5('category:' || p_category)::uuid, 'set_review:' || p_required || ':' || p_category, p_reason);
end $$;

-- 4) New posts in a reviewed category start as 'pending' (and have no published_at until a moderator publishes them).
create function private.apply_category_review() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.category_settings where category = new.category and requires_review) then
    new.status := 'pending'; new.published_at := null;
  end if;
  return new;
end $$;
create trigger trg_1_review before insert on public.posts for each row execute function private.apply_category_review();

-- Editing a published post (or moving a post INTO a reviewed category) sends it back to review. Staff are exempt.
create function private.posts_review_on_edit() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') or old.status <> 'published' then return new; end if;
  if (new.content is distinct from old.content or new.category is distinct from old.category or new.media_paths is distinct from old.media_paths)
     and exists (select 1 from public.category_settings where category = new.category and requires_review) then
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger trg_2_review before update on public.posts for each row execute function private.posts_review_on_edit();
create trigger trg_4_published before update on public.posts for each row execute function private.stamp_published('status');

-- Pending posts may now be inserted by the trigger, so the insert policy must allow it. Users still cannot choose a status
-- (the column is not granted); the trigger and defaults decide.
drop policy posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated with check (author_id = (select auth.uid()) and status in ('published', 'pending') and private.is_active());

-- 5) No political advertising at launch. A real policy (disclosure, who may buy, records) must exist first.
alter table public.advertisements add constraint ads_no_political_targeting check (lower(btrim(coalesce(target_category, ''))) <> 'politics');

revoke execute on function private.apply_category_review(), private.posts_review_on_edit(), public.admin_set_category_review(text, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_category_review(text, boolean, text) to authenticated;
