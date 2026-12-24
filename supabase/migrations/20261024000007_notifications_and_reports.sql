-- 0007 Notifications, preferences, reports.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null check (type ~ '^[a-z_]{3,50}$'),
  title text not null check (char_length(title) between 1 and 150),
  message text check (char_length(message) <= 500),
  resource_type text check (char_length(resource_type) <= 40),
  resource_id uuid,
  dedupe_key text check (char_length(dedupe_key) <= 200),      -- same event processed twice => one notification
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index notifications_dedupe_idx on public.notifications (recipient_id, dedupe_key) where dedupe_key is not null;
create index notifications_inbox_idx on public.notifications (recipient_id, created_at desc, id desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  in_app_comments boolean not null default true,
  in_app_replies boolean not null default true,
  in_app_reactions boolean not null default true,
  in_app_follows boolean not null default true,
  in_app_listing_updates boolean not null default true,
  in_app_announcements boolean not null default true,
  email_enabled boolean not null default false,
  push_enabled boolean not null default false,
  updated_at timestamptz not null default now()
  -- Security notices are not optional and have no switch.
);
create trigger trg_3_updated_at before update on public.notification_preferences for each row execute function private.set_updated_at();
create function private.create_default_preferences() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.notification_preferences (user_id) values (new.id) on conflict do nothing; return new; end $$;
create trigger trg_9_prefs after insert on public.profiles for each row execute function private.create_default_preferences();

-- Server-side only. Triggers/Edge Functions call this; API roles cannot.
create function private.create_notification(p_recipient uuid, p_actor uuid, p_type text, p_title text, p_message text, p_resource_type text, p_resource_id uuid, p_dedupe text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.notifications (recipient_id, actor_id, type, title, message, resource_type, resource_id, dedupe_key)
  values (p_recipient, p_actor, p_type, p_title, p_message, p_resource_type, p_resource_id, p_dedupe)
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing returning id into v_id;
  return v_id;
end $$;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid default auth.uid() references public.profiles (id) on delete set null,
  target_type text not null check (target_type in ('post','comment','business','listing','opportunity','event','project','user','advertisement')),
  target_id uuid not null,
  reason text not null check (reason in ('spam', 'scam', 'harassment', 'impersonation', 'misleading', 'inappropriate', 'illegal', 'other')),
  description text check (char_length(description) <= 1000),
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'dismissed')),
  assigned_to uuid references public.profiles (id) on delete set null,
  resolution_note text check (char_length(resolution_note) <= 1000),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index reports_one_open_idx on public.reports (reporter_id, target_type, target_id) where status in ('open', 'in_review');
create index reports_queue_idx on public.reports (status, created_at);
create index reports_target_idx on public.reports (target_type, target_id);

create function private.report_before_update() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('resolved', 'dismissed') and old.status not in ('resolved', 'dismissed') then new.resolved_at := now(); end if;
  return new;
end $$;
create function private.report_audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    insert into public.moderation_actions (moderator_id, target_type, target_id, action, reason) values (auth.uid(), 'report', new.id, 'report_status:' || new.status, new.resolution_note);
  end if;
  return new;
end $$;
create trigger trg_0_rate before insert on public.reports for each row execute function private.rate_limit('reporter_id', '20', '1 day');
create trigger trg_2_resolve before update on public.reports for each row execute function private.report_before_update();
create trigger trg_3_updated_at before update on public.reports for each row execute function private.set_updated_at();
create trigger trg_9_audit after update on public.reports for each row execute function private.report_audit();

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.reports enable row level security;
revoke all on public.notifications, public.notification_preferences, public.reports from anon, authenticated;

grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notif_select on public.notifications for select to authenticated using (recipient_id = (select auth.uid()));
create policy notif_update on public.notifications for update to authenticated using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy notif_delete on public.notifications for delete to authenticated using (recipient_id = (select auth.uid()));

grant select on public.notification_preferences to authenticated;
grant update (in_app_comments, in_app_replies, in_app_reactions, in_app_follows, in_app_listing_updates, in_app_announcements, email_enabled, push_enabled) on public.notification_preferences to authenticated;
create policy prefs_select on public.notification_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy prefs_update on public.notification_preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.reports to authenticated;
grant insert (target_type, target_id, reason, description) on public.reports to authenticated;
grant update (status, assigned_to, resolution_note) on public.reports to authenticated;
create policy reports_select on public.reports for select to authenticated using (reporter_id = (select auth.uid()) or private.is_moderator());
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()) and status = 'open' and private.is_active());
create policy reports_update on public.reports for update to authenticated using (private.is_moderator()) with check (private.is_moderator());

revoke execute on function private.create_default_preferences(), private.create_notification(uuid, uuid, text, text, text, text, uuid, text),
  private.report_before_update(), private.report_audit() from public, anon, authenticated;
