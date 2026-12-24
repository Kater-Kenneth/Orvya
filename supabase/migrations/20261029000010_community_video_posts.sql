-- 0010 Community video posts: one video per post, uploads restricted to the author's storage folder.
-- This is a NEW migration: 0001-0009 are not edited after being applied.

alter table public.posts
  add column video_path text check (video_path is null or char_length(video_path) between 3 and 300),
  add column video_duration_seconds integer check (video_duration_seconds is null or video_duration_seconds between 1 and 3600);

alter table public.posts
  add constraint posts_video_or_images check (video_path is null or cardinality(media_paths) = 0),
  add constraint posts_video_duration check (video_path is not null or video_duration_seconds is null);

-- A creator may only attach a video from their own upload folder, and a post cannot mix images and video.
create function private.validate_post_video() returns trigger language plpgsql set search_path = '' as $$
declare owner_id uuid := (select auth.uid());
begin
  if new.video_path is not null and cardinality(coalesce(new.media_paths, '{}')) > 0 then
    raise exception 'A post can have a video or images, not both' using errcode = '22023';
  end if;
  -- Ownership is checked only when the video is attached or changed. Moderators publishing
  -- someone else's pending video (or any update that leaves the path untouched) must not fail.
  if new.video_path is not null
     and (tg_op = 'INSERT' or new.video_path is distinct from old.video_path)
     and current_user <> 'service_role' then
    if owner_id is null or new.video_path !~ ('^' || owner_id::text || '/[A-Za-z0-9._-]+$') then
      raise exception 'Video path must be in your upload folder' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger trg_0_post_video before insert or update on public.posts
  for each row execute function private.validate_post_video();

-- Editing a video (or its duration) is a content change, so a reviewed category goes back to moderation.
create or replace function private.posts_review_on_edit() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') or old.status <> 'published' then return new; end if;
  if (new.content is distinct from old.content
      or new.category is distinct from old.category
      or new.media_paths is distinct from old.media_paths
      or new.video_path is distinct from old.video_path
      or new.video_duration_seconds is distinct from old.video_duration_seconds)
     and exists (select 1 from public.category_settings where category = new.category and requires_review) then
    new.status := 'pending';
  end if;
  return new;
end $$;

revoke execute on function private.validate_post_video(), private.posts_review_on_edit() from public, anon, authenticated;

grant insert (video_path, video_duration_seconds) on public.posts to authenticated;
grant update (video_path, video_duration_seconds) on public.posts to authenticated;

-- Videos are public for viewing, but a signed-in creator can only add/change/delete files in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('post-videos', 'post-videos', true, 52428800, array['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'])
on conflict (id) do nothing;

create policy "post videos: insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'post-videos' and (storage.foldername(name))[1] = (select auth.uid())::text and private.is_active());
create policy "post videos: select" on storage.objects for select to authenticated using (
  bucket_id = 'post-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "post videos: update" on storage.objects for update to authenticated
  using (bucket_id = 'post-videos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'post-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "post videos: delete" on storage.objects for delete to authenticated using (
  bucket_id = 'post-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
