-- 0008 Trusted operations (moderation, verification, ad submission/tracking) and Storage policies.

-- Moderators/admins change content status ONLY through this function, which always writes an audit row.
create function public.moderate_set_status(p_table text, p_id uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare col text; n int;
begin
  if not private.is_moderator() then raise exception 'Not authorized' using errcode = '42501'; end if;
  col := case p_table
    when 'posts' then 'status' when 'comments' then 'status' when 'marketplace_listings' then 'status' when 'events' then 'status'
    when 'advertisements' then 'status' when 'businesses' then 'publication_status' when 'opportunities' then 'publication_status'
    when 'projects' then 'review_status' end;
  if col is null then raise exception 'Unsupported content type' using errcode = '22023'; end if;
  if p_status in ('rejected', 'removed', 'suspended', 'paused') and coalesce(btrim(p_reason), '') = '' then
    raise exception 'A reason is required for this action' using errcode = '22023';
  end if;
  execute format('update public.%I set %I = $1 where id = $2', p_table, col) using p_status, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Not found' using errcode = 'P0002'; end if;
  if p_table = 'advertisements' then
    update public.advertisements set
      approved_by = case when p_status = 'approved' then auth.uid() else approved_by end,
      approved_at = case when p_status = 'approved' then now() else approved_at end,
      rejection_reason = case when p_status = 'rejected' then p_reason else rejection_reason end
    where id = p_id;
  end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason) values (auth.uid(), p_table, p_id, 'set_status:' || p_status, p_reason);
end $$;

-- Verification is a trust claim, so it is administrator-only and records who/when/why.
create function public.admin_set_verification(p_table text, p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_table not in ('businesses', 'opportunities', 'events', 'projects') then raise exception 'Unsupported content type' using errcode = '22023'; end if;
  if p_status = 'verified' and coalesce(btrim(p_note), '') = '' then raise exception 'A review note describing what was checked is required' using errcode = '22023'; end if;
  execute format('update public.%I set verification_status = $1, verified_at = case when $1 = ''verified'' then now() end, verified_by = case when $1 = ''verified'' then $3 end, verification_note = $4 where id = $2', p_table)
    using p_status, p_id, auth.uid(), p_note;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Not found' using errcode = 'P0002'; end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason) values (auth.uid(), p_table, p_id, 'set_verification:' || p_status, p_note);
end $$;

create function public.admin_set_featured(p_table text, p_id uuid, p_featured boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_table not in ('businesses', 'marketplace_listings') then raise exception 'Unsupported content type' using errcode = '22023'; end if;
  execute format('update public.%I set is_featured = $1 where id = $2', p_table) using p_featured, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Not found' using errcode = 'P0002'; end if;
  insert into public.moderation_actions (moderator_id, target_type, target_id, action) values (auth.uid(), p_table, p_id, 'set_featured:' || p_featured);
end $$;

-- Advertisers submit their own complete draft for review.
create function public.submit_advertisement(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.advertisements;
begin
  select * into a from public.advertisements where id = p_id and advertiser_id = auth.uid();
  if not found or not private.is_active() then raise exception 'Not found' using errcode = 'P0002'; end if;
  if a.status not in ('draft', 'rejected') then raise exception 'Only draft or rejected campaigns can be submitted' using errcode = '22023'; end if;
  if a.starts_at is null or a.ends_at is null or a.ends_at <= now() then raise exception 'Set a start date and a future end date first' using errcode = '22023'; end if;
  update public.advertisements set status = 'submitted', rejection_reason = null where id = p_id;
end $$;

-- The ONLY way to record an ad event. Validates the ad is live, de-duplicates per anonymous session, and rate-limits.
-- Returns true when an event was stored. Counts shown to advertisers come from these server-recorded rows only.
create function public.record_ad_event(p_ad uuid, p_type text, p_session text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare dedupe interval; recent int;
begin
  if p_type not in ('impression', 'click') or p_session is null or p_session !~ '^[A-Za-z0-9_-]{16,64}$' then return false; end if;
  if not exists (select 1 from public.advertisements where id = p_ad and status = 'approved' and starts_at <= now() and ends_at > now()) then return false; end if;
  dedupe := case p_type when 'impression' then interval '30 minutes' else interval '10 seconds' end;
  if exists (select 1 from public.ad_events where advertisement_id = p_ad and event_type = p_type and session_id = p_session and occurred_at > now() - dedupe) then return false; end if;
  select count(*) into recent from public.ad_events where session_id = p_session and occurred_at > now() - interval '1 minute';
  if recent >= 30 then return false; end if;
  insert into public.ad_events (advertisement_id, event_type, session_id) values (p_ad, p_type, p_session);
  return true;
end $$;

revoke execute on function public.moderate_set_status(text, uuid, text, text), public.admin_set_verification(text, uuid, text, text),
  public.admin_set_featured(text, uuid, boolean), public.submit_advertisement(uuid), public.record_ad_event(uuid, text, text) from public, anon, authenticated;
grant execute on function public.moderate_set_status(text, uuid, text, text), public.admin_set_verification(text, uuid, text, text),
  public.admin_set_featured(text, uuid, boolean), public.submit_advertisement(uuid) to authenticated;
grant execute on function public.record_ad_event(uuid, text, text) to anon, authenticated;

-- ---------- Storage ----------
-- Public buckets serve files by URL. Uploads/changes are restricted by folder: <user id>/... (business-images: <business id>/...).
-- SVG is deliberately NOT allowed (it can carry script). Size/type limits are enforced by the bucket itself.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('post-images', 'post-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('event-images', 'event-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('business-images', 'business-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('ad-creatives', 'ad-creatives', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "user folders: insert" on storage.objects for insert to authenticated with check (
  bucket_id in ('avatars', 'post-images', 'event-images', 'ad-creatives') and (storage.foldername(name))[1] = (select auth.uid())::text and private.is_active());
create policy "user folders: select" on storage.objects for select to authenticated using (
  bucket_id in ('avatars', 'post-images', 'event-images', 'ad-creatives') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "user folders: update" on storage.objects for update to authenticated
  using (bucket_id in ('avatars', 'post-images', 'event-images', 'ad-creatives') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('avatars', 'post-images', 'event-images', 'ad-creatives') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "user folders: delete" on storage.objects for delete to authenticated using (
  bucket_id in ('avatars', 'post-images', 'event-images', 'ad-creatives') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "business images: insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'business-images' and private.is_business_member(private.try_uuid((storage.foldername(name))[1])) and private.is_active());
create policy "business images: select" on storage.objects for select to authenticated using (
  bucket_id = 'business-images' and private.is_business_member(private.try_uuid((storage.foldername(name))[1])));
create policy "business images: update" on storage.objects for update to authenticated
  using (bucket_id = 'business-images' and private.is_business_member(private.try_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'business-images' and private.is_business_member(private.try_uuid((storage.foldername(name))[1])));
create policy "business images: delete" on storage.objects for delete to authenticated using (
  bucket_id = 'business-images' and private.is_business_member(private.try_uuid((storage.foldername(name))[1]), array['owner', 'manager']));
