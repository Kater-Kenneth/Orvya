-- 0003 Community: user_blocks, posts, comments, reactions, follows, saved_items.

create table public.user_blocks (
  blocker_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

-- True if either user has blocked the other. SECURITY DEFINER: a user must not be able to read who blocked THEM.
create function private.is_blocked(p_other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = p_other) or (b.blocker_id = p_other and b.blocked_id = (select auth.uid()))) $$;
revoke execute on function private.is_blocked(uuid) from public, anon, authenticated;
grant execute on function private.is_blocked(uuid) to anon, authenticated;

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 5000),
  category text not null check (category in ('community_news','general','business','education','technology','sports','entertainment','events','announcements','campus','opportunities')),
  location text check (char_length(location) <= 100),
  media_paths text[] not null default '{}' check (cardinality(media_paths) <= 4),
  -- DESIGN DECISION (please confirm): posts publish immediately and are policed by reports + moderators (post-moderation).
  status text not null default 'published' check (status in ('published', 'pending', 'rejected', 'removed')),
  published_at timestamptz default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index posts_feed_idx on public.posts (published_at desc, id desc) where status = 'published';
create index posts_category_idx on public.posts (category, published_at desc) where status = 'published';
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_fts_idx on public.posts using gin (to_tsvector('english', content));
create trigger trg_0_rate before insert on public.posts for each row execute function private.rate_limit('author_id', '20', '1 hour');
create trigger trg_1_protect before update on public.posts for each row execute function private.protect_columns('author_id', 'status', 'published_at', 'created_at');
create trigger trg_3_updated_at before update on public.posts for each row execute function private.set_updated_at();

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  parent_comment_id uuid,
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  status text not null default 'published' check (status in ('published', 'pending', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, post_id),
  foreign key (parent_comment_id, post_id) references public.comments (id, post_id) on delete cascade  -- a reply must belong to the same post
);
create index comments_post_idx on public.comments (post_id, created_at, id);
create index comments_author_idx on public.comments (author_id, created_at desc);
create trigger trg_0_rate before insert on public.comments for each row execute function private.rate_limit('author_id', '60', '1 hour');
create trigger trg_1_protect before update on public.comments for each row execute function private.protect_columns('author_id', 'post_id', 'parent_comment_id', 'status', 'created_at');
create trigger trg_3_updated_at before update on public.comments for each row execute function private.set_updated_at();

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  reaction_type text not null check (reaction_type in ('like', 'love', 'celebrate', 'insightful')),
  created_at timestamptz not null default now(),
  unique (user_id, post_id, reaction_type)
);
create index reactions_post_idx on public.reactions (post_id, reaction_type);

create table public.follows (
  follower_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  followed_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create index follows_followed_idx on public.follows (followed_id);

create table public.saved_items (     -- polymorphic (no FK on item_id); orphans are cleaned by a later maintenance job
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  item_type text not null check (item_type in ('post', 'listing', 'business', 'opportunity', 'event', 'project')),
  item_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, item_type, item_id)
);
create index saved_items_user_idx on public.saved_items (user_id, created_at desc);

alter table public.user_blocks enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.follows enable row level security;
alter table public.saved_items enable row level security;
revoke all on public.user_blocks, public.posts, public.comments, public.reactions, public.follows, public.saved_items from anon, authenticated;

-- user_blocks: private to the blocker
grant select, insert, delete on public.user_blocks to authenticated;
create policy blocks_select on public.user_blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy blocks_insert on public.user_blocks for insert to authenticated with check (blocker_id = (select auth.uid()) and private.is_active());
create policy blocks_delete on public.user_blocks for delete to authenticated using (blocker_id = (select auth.uid()));

-- posts
grant select on public.posts to anon, authenticated;
grant insert (content, category, location, media_paths) on public.posts to authenticated;
grant update (content, category, location, media_paths) on public.posts to authenticated;
grant delete on public.posts to authenticated;
create policy posts_select on public.posts for select to anon, authenticated using (
  (status = 'published' and not private.is_blocked(author_id)) or author_id = (select auth.uid()) or private.is_moderator());
create policy posts_insert on public.posts for insert to authenticated with check (author_id = (select auth.uid()) and status = 'published' and private.is_active());
create policy posts_update on public.posts for update to authenticated
  using (author_id = (select auth.uid()) and status in ('published', 'pending') and private.is_active()) with check (author_id = (select auth.uid()) and private.is_active());
create policy posts_delete on public.posts for delete to authenticated using (author_id = (select auth.uid()) or private.is_moderator());

-- comments (visible only if the parent post is visible to the viewer: the subquery is itself subject to posts RLS)
grant select on public.comments to anon, authenticated;
grant insert (post_id, parent_comment_id, content) on public.comments to authenticated;
grant update (content) on public.comments to authenticated;
grant delete on public.comments to authenticated;
create policy comments_select on public.comments for select to anon, authenticated using (
  ((status = 'published' and not private.is_blocked(author_id)) or author_id = (select auth.uid()) or private.is_moderator())
  and exists (select 1 from public.posts p where p.id = post_id));
create policy comments_insert on public.comments for insert to authenticated with check (
  author_id = (select auth.uid()) and status = 'published' and private.is_active()
  and exists (select 1 from public.posts p where p.id = post_id and p.status = 'published'));
create policy comments_update on public.comments for update to authenticated
  using (author_id = (select auth.uid()) and status = 'published' and private.is_active()) with check (author_id = (select auth.uid()) and private.is_active());
create policy comments_delete on public.comments for delete to authenticated using (author_id = (select auth.uid()) or private.is_moderator());

-- reactions
grant select on public.reactions to anon, authenticated;
grant insert (post_id, reaction_type) on public.reactions to authenticated;
grant delete on public.reactions to authenticated;
create policy reactions_select on public.reactions for select to anon, authenticated using (exists (select 1 from public.posts p where p.id = post_id));
create policy reactions_insert on public.reactions for insert to authenticated with check (
  user_id = (select auth.uid()) and private.is_active() and exists (select 1 from public.posts p where p.id = post_id and p.status = 'published'));
create policy reactions_delete on public.reactions for delete to authenticated using (user_id = (select auth.uid()));

-- follows
grant select on public.follows to anon, authenticated;
grant insert (followed_id) on public.follows to authenticated;
grant delete on public.follows to authenticated;
create policy follows_select on public.follows for select to anon, authenticated using (true);
create policy follows_insert on public.follows for insert to authenticated with check (follower_id = (select auth.uid()) and private.is_active() and not private.is_blocked(followed_id));
create policy follows_delete on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

-- saved_items: strictly private
grant select, delete on public.saved_items to authenticated;
grant insert (item_type, item_id) on public.saved_items to authenticated;
create policy saved_select on public.saved_items for select to authenticated using (user_id = (select auth.uid()));
create policy saved_insert on public.saved_items for insert to authenticated with check (user_id = (select auth.uid()) and private.is_active());
create policy saved_delete on public.saved_items for delete to authenticated using (user_id = (select auth.uid()));
