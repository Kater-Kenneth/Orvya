-- Private one-to-one text conversations. Conversation membership is immutable after creation.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  member_one_id uuid not null references public.profiles (id) on delete cascade,
  member_two_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  check (member_one_id < member_two_id),
  unique (member_one_id, member_two_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at, id);

create function private.is_conversation_member(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id
      and (c.member_one_id = (select auth.uid()) or c.member_two_id = (select auth.uid()))
  )
$$;

create function public.start_direct_conversation(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_conversation_id uuid;
begin
  if v_user_id is null or not private.is_active() then
    raise exception 'Sign in with an active account to start a conversation' using errcode = '42501';
  end if;
  if p_other_user_id is null or p_other_user_id = v_user_id then
    raise exception 'Choose another member to message' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_other_user_id) then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.account_restrictions where user_id = p_other_user_id)
     or private.is_blocked(p_other_user_id) then
    raise exception 'This conversation cannot be started' using errcode = '42501';
  end if;

  insert into public.conversations (member_one_id, member_two_id)
  values (least(v_user_id, p_other_user_id), greatest(v_user_id, p_other_user_id))
  on conflict (member_one_id, member_two_id) do nothing;

  select id into v_conversation_id
  from public.conversations
  where member_one_id = least(v_user_id, p_other_user_id)
    and member_two_id = greatest(v_user_id, p_other_user_id);
  return v_conversation_id;
end $$;

create function private.update_conversation_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations
  set last_message_at = new.created_at
  where id = new.conversation_id;
  return new;
end $$;

create trigger trg_0_rate before insert on public.messages
  for each row execute function private.rate_limit('sender_id', '60', '1 hour');
create trigger trg_3_conversation_activity after insert on public.messages
  for each row execute function private.update_conversation_activity();

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, authenticated;

grant select on public.conversations to authenticated;
grant select on public.messages to authenticated;
grant insert (conversation_id, content) on public.messages to authenticated;

create policy conversations_select on public.conversations for select to authenticated using (
  member_one_id = (select auth.uid()) or member_two_id = (select auth.uid())
);
create policy messages_select on public.messages for select to authenticated using (
  private.is_conversation_member(conversation_id)
);
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and private.is_active()
  and private.is_conversation_member(conversation_id)
  and not exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and private.is_blocked(case when c.member_one_id = (select auth.uid()) then c.member_two_id else c.member_one_id end)
  )
);

revoke execute on function private.is_conversation_member(uuid), private.update_conversation_activity(),
  public.start_direct_conversation(uuid) from public, anon, authenticated;
grant execute on function private.is_conversation_member(uuid) to authenticated;
grant execute on function public.start_direct_conversation(uuid) to authenticated;
