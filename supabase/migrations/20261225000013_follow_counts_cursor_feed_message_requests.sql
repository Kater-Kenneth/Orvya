-- Cached follow totals, cursor-based community feeds, and message requests with private image media.

alter table public.profiles
  add column followers_count bigint not null default 0 check (followers_count >= 0),
  add column following_count bigint not null default 0 check (following_count >= 0),
  add column is_verified boolean not null default false,
  add column verified_at timestamptz;

update public.profiles p
set followers_count = (select count(*) from public.follows f where f.followed_id = p.id),
    following_count = (select count(*) from public.follows f where f.follower_id = p.id);

drop trigger trg_1_protect on public.profiles;
create trigger trg_1_protect before update on public.profiles
  for each row execute function private.protect_columns(
    'id', 'created_at', 'followers_count', 'following_count', 'is_verified', 'verified_at'
  );

create function public.admin_set_profile_verification(p_user_id uuid, p_verified boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_note is null or char_length(btrim(p_note)) < 3 or char_length(p_note) > 1000 then
    raise exception 'A verification note of at least 3 characters is required' using errcode = '22023';
  end if;
  update public.profiles
  set is_verified = p_verified,
      verified_at = case when p_verified then statement_timestamp() else null end
  where id = p_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason)
  values (auth.uid(), 'profile', p_user_id, case when p_verified then 'verify_profile' else 'unverify_profile' end, p_note);
end $$;
revoke execute on function public.admin_set_profile_verification(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_profile_verification(uuid, boolean, text) to authenticated;

alter table public.follows rename column followed_id to following_id;
alter table public.follows rename constraint follows_followed_id_fkey to follows_following_id_fkey;
alter index public.follows_followed_idx rename to follows_following_idx;
drop policy follows_select on public.follows;
drop policy follows_insert on public.follows;
drop policy follows_delete on public.follows;
revoke insert (following_id) on public.follows from authenticated;
grant insert (following_id) on public.follows to authenticated;
create policy follows_select on public.follows for select to anon, authenticated using (true);
create policy follows_insert on public.follows for insert to authenticated with check (
  follower_id = (select auth.uid()) and private.is_active() and not private.is_blocked(following_id)
);
create policy follows_delete on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

create function private.update_follow_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set following_count = following_count + 1 where id = new.follower_id;
    update public.profiles set followers_count = followers_count + 1 where id = new.following_id;
    return new;
  end if;
  update public.profiles set following_count = greatest(0, following_count - 1) where id = old.follower_id;
  update public.profiles set followers_count = greatest(0, followers_count - 1) where id = old.following_id;
  if tg_op = 'UPDATE' then
    update public.profiles set following_count = following_count + 1 where id = new.follower_id;
    update public.profiles set followers_count = followers_count + 1 where id = new.following_id;
    return new;
  end if;
  return old;
end $$;
create trigger follows_update_cached_counts
  after insert or delete or update of follower_id, following_id on public.follows
  for each row execute function private.update_follow_counts();
revoke execute on function private.update_follow_counts() from public, anon, authenticated;

-- Keep the earlier ranked homepage RPC compatible with the follows column rename.
create or replace function public.community_feed_page(
  p_category text default null,
  p_search text default null,
  p_page integer default 1,
  p_page_size integer default 8
)
returns table (post_id uuid, total_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with candidates as (
    select p.id, p.published_at, p.created_at,
      (select count(*) from public.reactions r where r.post_id = p.id) as reaction_count,
      (select count(*) from public.comments c where c.post_id = p.id and c.status = 'published') as comment_count,
      exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid()) and f.following_id = p.author_id
      ) as followed_creator
    from public.posts p
    where (p_category is null or p.category = p_category)
      and (nullif(btrim(coalesce(p_search, '')), '') is null or p.content ilike '%' || btrim(p_search) || '%')
  ),
  scored as (
    select id, published_at, created_at,
      (0.25 + ln(1.0 + reaction_count + 2.0 * comment_count)
        + case when followed_creator then 1.5 else 0.0 end)
      * exp(-greatest(0.0, extract(epoch from (statement_timestamp() - coalesce(published_at, created_at))) / 3600.0) / 72.0) as rank_score,
      count(*) over () as total_count
    from candidates
  )
  select id, total_count from scored
  order by rank_score desc, published_at desc nulls last, created_at desc, id desc
  limit greatest(1, least(coalesce(p_page_size, 8), 50))
  offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1)
    * greatest(1, least(coalesce(p_page_size, 8), 50));
$$;

create function public.community_feed_cursor_page(
  p_category text default null,
  p_search text default null,
  p_following boolean default false,
  p_cursor_rank double precision default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_as_of timestamptz default null,
  p_page_size integer default 8
)
returns table (post_id uuid, cursor_rank double precision, cursor_at timestamptz, cursor_id uuid, cursor_as_of timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with candidates as (
    select p.id, coalesce(p.published_at, p.created_at) as event_at,
      (select count(*) from public.reactions r where r.post_id = p.id) as reaction_count,
      (select count(*) from public.comments c where c.post_id = p.id and c.status = 'published') as comment_count,
      exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid()) and f.following_id = p.author_id
      ) as followed_creator
    from public.posts p
    where p.status = 'published'
      and (p_category is null or p.category = p_category)
      and (nullif(btrim(coalesce(p_search, '')), '') is null or p.content ilike '%' || btrim(p_search) || '%')
      and (not coalesce(p_following, false) or exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid()) and f.following_id = p.author_id
      ))
  ),
  scored as (
    select id, event_at,
      (0.25 + ln(1.0 + reaction_count + 2.0 * comment_count)
        + case when followed_creator then 1.5 else 0.0 end)
      * exp(-greatest(0.0, extract(epoch from (coalesce(p_as_of, statement_timestamp()) - event_at)) / 3600.0) / 72.0) as rank_score
    from candidates
  )
  select id, rank_score, event_at, id, coalesce(p_as_of, statement_timestamp())
  from scored
  where p_cursor_rank is null or p_cursor_at is null or p_cursor_id is null
    or (rank_score, event_at, id) < (p_cursor_rank, p_cursor_at, p_cursor_id)
  order by rank_score desc, event_at desc, id desc
  limit greatest(1, least(coalesce(p_page_size, 8), 50)) + 1;
$$;
create index posts_public_cursor_idx
  on public.posts ((coalesce(published_at, created_at)) desc, id desc)
  where status = 'published';
revoke execute on function public.community_feed_cursor_page(text, text, boolean, double precision, timestamptz, uuid, timestamptz, integer) from public;
grant execute on function public.community_feed_cursor_page(text, text, boolean, double precision, timestamptz, uuid, timestamptz, integer) to anon, authenticated;

-- Preserve existing accepted chats, while new non-mutual or unverified threads begin as requests.
alter table public.conversations rename column member_one_id to user_a_id;
alter table public.conversations rename column member_two_id to user_b_id;
alter table public.conversations rename constraint conversations_member_one_id_fkey to conversations_user_a_id_fkey;
alter table public.conversations rename constraint conversations_member_two_id_fkey to conversations_user_b_id_fkey;
alter table public.conversations rename constraint conversations_member_one_id_member_two_id_key to conversations_user_pair_key;
alter table public.conversations
  add column status text not null default 'accepted' check (status in ('accepted', 'request')),
  add column requester_id uuid references public.profiles (id) on delete cascade;
alter table public.conversations add constraint conversations_requester_check
  check ((status = 'request' and requester_id in (user_a_id, user_b_id)) or (status = 'accepted' and requester_id is null));
drop policy conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated using (
  user_a_id = (select auth.uid()) or user_b_id = (select auth.uid())
);

alter table public.messages rename column content to body;
alter table public.messages drop constraint messages_content_check;
alter table public.messages alter column body drop not null;
alter table public.messages
  add column media_url text,
  add column read_at timestamptz;
alter table public.messages add constraint messages_body_or_media_check
  check (
    (nullif(btrim(coalesce(body, '')), '') is not null and char_length(btrim(body)) <= 5000)
    or (nullif(btrim(coalesce(body, '')), '') is null and media_url is not null)
  );
alter table public.messages add constraint messages_media_path_check
  check (
    media_url is null
    or media_url ~* ('^' || conversation_id::text || '/' || sender_id::text || '/[0-9a-f-]{36}\.webp$')
  );
drop policy messages_insert on public.messages;
revoke insert (conversation_id, body) on public.messages from authenticated;
grant insert (conversation_id, body, media_url) on public.messages to authenticated;
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and private.is_active()
  and private.is_conversation_member(conversation_id)
  and not exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and private.is_blocked(case when c.user_a_id = (select auth.uid()) then c.user_b_id else c.user_a_id end)
  )
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (
        c.status = 'accepted'
        or (
          c.status = 'request'
          and c.requester_id = (select auth.uid())
          and not exists (select 1 from public.messages m where m.conversation_id = c.id)
        )
      )
  )
);
drop policy messages_select on public.messages;
create policy messages_select on public.messages for select to authenticated using (
  private.is_conversation_member(conversation_id)
);

create or replace function private.is_conversation_member(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and (c.user_a_id = (select auth.uid()) or c.user_b_id = (select auth.uid()))
  )
$$;

create function public.accept_message_request(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_active() then raise exception 'Sign in with an active account to accept requests' using errcode = '42501'; end if;
  update public.conversations c
  set status = 'accepted', requester_id = null
  where c.id = p_conversation_id
    and c.status = 'request'
    and c.requester_id <> (select auth.uid())
    and (c.user_a_id = (select auth.uid()) or c.user_b_id = (select auth.uid()))
    and not private.is_blocked(case when c.user_a_id = (select auth.uid()) then c.user_b_id else c.user_a_id end);
  if not found then raise exception 'Message request not found or unavailable' using errcode = '42501'; end if;
end $$;

create function public.mark_conversation_read(p_conversation_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if not private.is_active() or not private.is_conversation_member(p_conversation_id) then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;
  update public.messages
  set read_at = statement_timestamp()
  where conversation_id = p_conversation_id
    and sender_id <> (select auth.uid())
    and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.start_direct_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_status text;
  v_requester_id uuid;
  v_conversation_id uuid;
  v_recent_requests integer;
begin
  if v_user_id is null or not private.is_active() then
    raise exception 'Sign in with an active account to start a conversation' using errcode = '42501';
  end if;
  if p_other_user_id is null or p_other_user_id = v_user_id then
    raise exception 'Choose another member to message' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_other_user_id)
     or exists (select 1 from public.account_restrictions where user_id = p_other_user_id)
     or private.is_blocked(p_other_user_id) then
    raise exception 'This conversation cannot be started' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.profiles sender, public.profiles recipient
    where sender.id = v_user_id and recipient.id = p_other_user_id
      and sender.is_verified and recipient.is_verified
      and exists (select 1 from public.follows f where f.follower_id = v_user_id and f.following_id = p_other_user_id)
      and exists (select 1 from public.follows f where f.follower_id = p_other_user_id and f.following_id = v_user_id)
  ) then
    v_status := 'accepted';
    v_requester_id := null;
  else
    v_status := 'request';
    v_requester_id := v_user_id;
  end if;

  if v_status = 'request'
     and not exists (
       select 1 from public.conversations c
       where c.user_a_id = least(v_user_id, p_other_user_id)
         and c.user_b_id = greatest(v_user_id, p_other_user_id)
     ) then
    select count(*) into v_recent_requests
    from public.conversations c
    where c.requester_id = v_user_id
      and c.created_at > statement_timestamp() - interval '1 day';
    if v_recent_requests >= 20 then
      raise exception 'Message request limit reached. Try again tomorrow.' using errcode = 'P0001';
    end if;
  end if;

  insert into public.conversations (user_a_id, user_b_id, status, requester_id)
  values (least(v_user_id, p_other_user_id), greatest(v_user_id, p_other_user_id), v_status, v_requester_id)
  on conflict (user_a_id, user_b_id) do nothing;

  select id into v_conversation_id
  from public.conversations
  where user_a_id = least(v_user_id, p_other_user_id)
    and user_b_id = greatest(v_user_id, p_other_user_id);
  return v_conversation_id;
end $$;

-- A private storage bucket shares the same participant boundary as message rows.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-images', 'chat-images', false, 2097152, array['image/webp'])
on conflict (id) do nothing;

create function private.can_access_chat_media(p_path text, p_for_upload boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = private.try_uuid(split_part(coalesce(p_path, ''), '/', 1))
      and (c.user_a_id = (select auth.uid()) or c.user_b_id = (select auth.uid()))
      and (
        (
          p_for_upload
          and split_part(coalesce(p_path, ''), '/', 2) = (select auth.uid())::text
          and (
            c.status = 'accepted'
            or (
              c.status = 'request'
              and c.requester_id = (select auth.uid())
              and not exists (select 1 from public.messages m where m.conversation_id = c.id)
            )
          )
        )
        or (
          not p_for_upload
          and exists (select 1 from public.messages m where m.conversation_id = c.id and m.media_url = p_path)
        )
      )
  )
$$;
revoke execute on function private.can_access_chat_media(text, boolean) from public, anon;
grant execute on function private.can_access_chat_media(text, boolean) to authenticated;

create policy "chat image participants read" on storage.objects for select to authenticated using (
  bucket_id = 'chat-images'
  and private.can_access_chat_media(name, false)
);
create policy "chat image sender upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'chat-images'
  and private.is_active()
  and private.can_access_chat_media(name, true)
);
create policy "chat image sender cleanup" on storage.objects for delete to authenticated using (
  bucket_id = 'chat-images'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and private.can_access_chat_media(name, true)
);

revoke execute on function public.start_direct_conversation(uuid),
  public.accept_message_request(uuid), public.mark_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.start_direct_conversation(uuid),
  public.accept_message_request(uuid), public.mark_conversation_read(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
      execute 'alter publication supabase_realtime add table public.messages';
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
    ) then
      execute 'alter publication supabase_realtime add table public.conversations';
    end if;
  end if;
exception when undefined_table then
  null;
end $$;
