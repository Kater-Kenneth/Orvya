-- Search, filtering and deadline-aware expiry for reviewed opportunity listings.

create index opportunities_expiry_browse_idx
  on public.opportunities (expires_at, deadline)
  where publication_status = 'published';

drop policy opps_select on public.opportunities;
create policy opps_select on public.opportunities for select to anon, authenticated using (
  (
    publication_status = 'published'
    and (expires_at is null or expires_at > now())
    and (deadline is null or deadline > now())
  )
  or creator_id = (select auth.uid())
  or private.is_moderator()
);

create function public.opportunity_feed_page(
  p_query text default null,
  p_category text default null,
  p_location text default null,
  p_work_arrangement text default null,
  p_sort text default 'recent',
  p_page integer default 1,
  p_page_size integer default 12
) returns setof public.opportunities
language sql stable security invoker set search_path = '' as $$
  select o.*
  from public.opportunities o
  where
    (
      p_query is null
      or btrim(p_query) = ''
      or to_tsvector('english', o.title || ' ' || o.provider || ' ' || o.description)
        @@ plainto_tsquery('english', left(btrim(p_query), 120))
    )
    and (p_category is null or o.category = p_category)
    and (p_location is null or btrim(p_location) = '' or coalesce(o.location, '') ilike '%' || left(btrim(p_location), 100) || '%')
    and (p_work_arrangement is null or o.work_arrangement = p_work_arrangement)
    and (
      o.publication_status <> 'published'
      or (
        (o.expires_at is null or o.expires_at > now())
        and (o.deadline is null or o.deadline > now())
      )
    )
  order by
    case when p_sort = 'deadline' then o.deadline end asc nulls last,
    case when p_sort <> 'deadline' then coalesce(o.published_at, o.created_at) end desc,
    o.id desc
  limit least(greatest(coalesce(p_page_size, 12), 1), 40)
  offset (
    (least(greatest(coalesce(p_page, 1), 1), 10000)::bigint - 1)
    * least(greatest(coalesce(p_page_size, 12), 1), 40)
  )
$$;

revoke execute on function public.opportunity_feed_page(text, text, text, text, text, integer, integer) from public;
grant execute on function public.opportunity_feed_page(text, text, text, text, text, integer, integer) to anon, authenticated;

create function public.current_user_can_review_opportunities() returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_moderator()
$$;
revoke execute on function public.current_user_can_review_opportunities() from public, anon;
grant execute on function public.current_user_can_review_opportunities() to authenticated;
