-- Server-side OpenAI screening for opportunity submissions.

alter table public.opportunities
  add column ai_reviewed_at timestamptz,
  add column human_review_requested_at timestamptz;

drop trigger trg_1_protect on public.opportunities;
create trigger trg_1_protect before update on public.opportunities
  for each row execute function private.protect_columns(
    'creator_id', 'verification_status', 'verified_at', 'verified_by', 'verification_note',
    'publication_status', 'published_at', 'ai_reviewed_at', 'human_review_requested_at', 'created_at'
  );

create or replace function private.reset_opportunity_review_on_edit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then return new; end if;
  if old.publication_status in ('published', 'rejected') then
    new.publication_status := 'pending';
    new.verification_status := 'unverified';
    new.verified_at := null;
    new.verified_by := null;
    new.verification_note := null;
    new.published_at := null;
    new.ai_reviewed_at := null;
    new.human_review_requested_at := null;
  end if;
  return new;
end $$;

drop trigger trg_2_reset on public.opportunities;
create trigger trg_2_reset before update on public.opportunities
  for each row execute function private.reset_opportunity_review_on_edit();
revoke execute on function private.reset_opportunity_review_on_edit() from public, anon, authenticated;

create table public.opportunity_ai_reviews (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('processing', 'completed', 'failed')),
  decision text check (decision in ('published', 'rejected')),
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  reason_codes text[] not null default '{}',
  status_message text check (status_message is null or char_length(status_message) <= 500),
  model text not null check (char_length(model) between 1 and 100),
  policy_version text not null check (char_length(policy_version) between 1 and 40),
  attempts integer not null default 1 check (attempts between 1 and 5),
  attempted_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (opportunity_id, content_hash),
  check (reason_codes <@ array[
    'applicant_fee', 'phishing_or_malware', 'impersonation',
    'explicit_discrimination', 'obvious_scam', 'unrelated_or_fake'
  ]::text[]),
  check (
    (state = 'completed' and decision is not null and confidence is not null)
    or (state <> 'completed' and decision is null and confidence is null)
  ),
  check (cardinality(reason_codes) <= 8)
);
create index opportunity_ai_reviews_creator_idx on public.opportunity_ai_reviews (creator_id, created_at desc);
create index opportunity_ai_reviews_queue_idx on public.opportunity_ai_reviews (state, attempted_at desc);

alter table public.opportunity_ai_reviews enable row level security;
revoke all on public.opportunity_ai_reviews from public, anon, authenticated;
grant select on public.opportunity_ai_reviews to authenticated;
grant select, insert, update on public.opportunity_ai_reviews to service_role;
create policy opportunity_ai_reviews_select on public.opportunity_ai_reviews for select to authenticated using (
  creator_id = (select auth.uid()) or private.is_moderator()
);

create function public.claim_ai_opportunity_review(
  p_opportunity_id uuid,
  p_creator_id uuid,
  p_content_hash text,
  p_expected_updated_at timestamptz,
  p_model text,
  p_policy_version text
) returns table (claimed boolean, review_state text, decision text, confidence numeric, reason_codes text[])
language plpgsql security definer set search_path = '' as $$
declare
  opportunity_row public.opportunities;
  review_row public.opportunity_ai_reviews;
  attempt_count integer;
  review_exists boolean;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_opportunity_id is null or p_creator_id is null or p_expected_updated_at is null
     or p_content_hash !~ '^[0-9a-f]{64}$' or char_length(p_model) not between 1 and 100
     or char_length(p_policy_version) not between 1 and 40 then
    raise exception 'Invalid review input' using errcode = '22023';
  end if;

  select * into opportunity_row
  from public.opportunities
  where id = p_opportunity_id and creator_id = p_creator_id
  for update;
  if not found or opportunity_row.publication_status <> 'pending'
     or opportunity_row.updated_at is distinct from p_expected_updated_at then
    return query select false, 'stale'::text, null::text, null::numeric, '{}'::text[];
    return;
  end if;
  if exists (select 1 from public.account_restrictions where user_id = p_creator_id) then
    return query select false, 'inactive'::text, null::text, null::numeric, '{}'::text[];
    return;
  end if;
  if (opportunity_row.deadline is not null and opportunity_row.deadline <= now())
     or (opportunity_row.expires_at is not null and opportunity_row.expires_at <= now()) then
    return query select false, 'expired'::text, null::text, null::numeric, '{}'::text[];
    return;
  end if;

  select * into review_row
  from public.opportunity_ai_reviews
  where opportunity_id = p_opportunity_id and content_hash = p_content_hash
  for update;
  review_exists := found;
  if review_exists and review_row.state = 'completed' then
    return query select false, review_row.state, review_row.decision, review_row.confidence, review_row.reason_codes;
    return;
  end if;
  if review_exists and review_row.state = 'processing' and review_row.lease_expires_at > now() then
    return query select false, review_row.state, review_row.decision, review_row.confidence, review_row.reason_codes;
    return;
  end if;
  if review_exists and review_row.attempts >= 5 then
    return query select false, 'retry_limit'::text, null::text, null::numeric, '{}'::text[];
    return;
  end if;

  select count(*) into attempt_count
  from public.opportunity_ai_reviews
  where creator_id = p_creator_id and attempted_at > now() - interval '1 day';
  if attempt_count >= 20 then
    return query select false, 'rate_limited'::text, null::text, null::numeric, '{}'::text[];
    return;
  end if;

  if review_exists then
    update public.opportunity_ai_reviews
    set state = 'processing', status_message = null, attempts = attempts + 1,
        attempted_at = now(), lease_expires_at = now() + interval '2 minutes',
        model = p_model, policy_version = p_policy_version
    where id = review_row.id;
  else
    insert into public.opportunity_ai_reviews (
      opportunity_id, creator_id, content_hash, state, model, policy_version, lease_expires_at
    ) values (
      p_opportunity_id, p_creator_id, p_content_hash, 'processing', p_model, p_policy_version, now() + interval '2 minutes'
    );
  end if;
  return query select true, 'processing'::text, null::text, null::numeric, '{}'::text[];
end $$;

create function public.fail_ai_opportunity_review(
  p_opportunity_id uuid,
  p_content_hash text,
  p_status_message text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Not authorized' using errcode = '42501'; end if;
  update public.opportunity_ai_reviews
  set state = 'failed', status_message = left(coalesce(p_status_message, 'AI review could not complete.'), 500),
      lease_expires_at = null, attempted_at = now()
  where opportunity_id = p_opportunity_id and content_hash = p_content_hash and state = 'processing';
end $$;

create function public.complete_ai_opportunity_review(
  p_opportunity_id uuid,
  p_creator_id uuid,
  p_content_hash text,
  p_expected_updated_at timestamptz,
  p_decision text,
  p_confidence numeric,
  p_reason_codes text[],
  p_status_message text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  opportunity_row public.opportunities;
  review_row public.opportunity_ai_reviews;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('published', 'rejected')
     or p_confidence is null or p_confidence not between 0 and 1
     or cardinality(coalesce(p_reason_codes, '{}')) > 8 then
    raise exception 'Invalid review result' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_reason_codes, '{}')) code
    where code not in (
      'applicant_fee', 'phishing_or_malware', 'impersonation',
      'explicit_discrimination', 'obvious_scam', 'unrelated_or_fake'
    )
  ) then raise exception 'Invalid review reason' using errcode = '22023'; end if;
  if p_decision = 'rejected'
     and (p_confidence < 0.95 or cardinality(coalesce(p_reason_codes, '{}')) = 0) then
    raise exception 'A rejection requires strong confidence and an allowed reason' using errcode = '22023';
  end if;

  select * into opportunity_row
  from public.opportunities
  where id = p_opportunity_id and creator_id = p_creator_id
  for update;
  select * into review_row
  from public.opportunity_ai_reviews
  where opportunity_id = p_opportunity_id and content_hash = p_content_hash
  for update;
  if not found or review_row.state <> 'processing' then return 'stale'; end if;
  if opportunity_row.id is null or opportunity_row.publication_status <> 'pending'
     or opportunity_row.updated_at is distinct from p_expected_updated_at then
    update public.opportunity_ai_reviews
    set state = 'failed', status_message = 'Listing changed during screening; submit it for review again.',
        lease_expires_at = null, attempted_at = now()
    where id = review_row.id;
    return 'stale';
  end if;

  update public.opportunity_ai_reviews
  set state = 'completed', decision = p_decision, confidence = p_confidence,
      reason_codes = coalesce(p_reason_codes, '{}'),
      status_message = left(coalesce(p_status_message, ''), 500), lease_expires_at = null
  where id = review_row.id;
  update public.opportunities
  set publication_status = p_decision, ai_reviewed_at = now()
  where id = p_opportunity_id;
  return p_decision;
end $$;

revoke execute on function public.claim_ai_opportunity_review(uuid, uuid, text, timestamptz, text, text),
  public.fail_ai_opportunity_review(uuid, text, text),
  public.complete_ai_opportunity_review(uuid, uuid, text, timestamptz, text, numeric, text[], text)
  from public, anon, authenticated;
grant execute on function public.claim_ai_opportunity_review(uuid, uuid, text, timestamptz, text, text),
  public.fail_ai_opportunity_review(uuid, text, text),
  public.complete_ai_opportunity_review(uuid, uuid, text, timestamptz, text, numeric, text[], text)
  to service_role;

create function public.request_human_opportunity_review(p_opportunity_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare updated_count integer;
begin
  if auth.uid() is null or not private.is_active() then raise exception 'Not authorized' using errcode = '42501'; end if;
  update public.opportunities
  set publication_status = 'pending', human_review_requested_at = now(), verification_status = 'unverified',
      verified_at = null, verified_by = null, verification_note = null, published_at = null
  where id = p_opportunity_id and creator_id = auth.uid() and publication_status = 'rejected'
    and human_review_requested_at is null;
  get diagnostics updated_count = row_count;
  if updated_count = 0 then raise exception 'Not found' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.request_human_opportunity_review(uuid) from public, anon, authenticated;
grant execute on function public.request_human_opportunity_review(uuid) to authenticated;
