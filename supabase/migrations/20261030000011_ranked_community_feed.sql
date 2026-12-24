-- Rank community posts by recent engagement and whether the viewer follows the creator.
create or replace function private.classify_post_category(p_content text)
returns text
language sql
immutable
set search_path = ''
as $$
  with cues(category, priority, term) as (
    values
      ('politics', 1, 'politics'), ('politics', 1, 'election'), ('politics', 1, 'government'),
      ('politics', 1, 'governor'), ('politics', 1, 'senator'), ('politics', 1, 'assembly'),
      ('politics', 1, 'policy'), ('politics', 1, 'voting'), ('politics', 1, 'civic'),
      ('opportunities', 2, 'job'), ('opportunities', 2, 'jobs'), ('opportunities', 2, 'vacancy'),
      ('opportunities', 2, 'grant'), ('opportunities', 2, 'internship'), ('opportunities', 2, 'hiring'),
      ('opportunities', 2, 'career'), ('opportunities', 2, 'application'),
      ('education', 3, 'school'), ('education', 3, 'student'), ('education', 3, 'university'),
      ('education', 3, 'college'), ('education', 3, 'exam'), ('education', 3, 'education'),
      ('education', 3, 'classroom'), ('education', 3, 'learning'), ('education', 3, 'scholarship'),
      ('campus', 4, 'campus'), ('campus', 4, 'lecture'), ('campus', 4, 'hostel'),
      ('campus', 4, 'student union'), ('campus', 4, 'semester'),
      ('technology', 5, 'technology'), ('technology', 5, 'tech'), ('technology', 5, 'software'),
      ('technology', 5, 'programming'), ('technology', 5, 'startup'), ('technology', 5, 'digital'),
      ('technology', 5, 'computer'), ('technology', 5, 'app'),
      ('sports', 6, 'sports'), ('sports', 6, 'football'), ('sports', 6, 'soccer'),
      ('sports', 6, 'basketball'), ('sports', 6, 'match'), ('sports', 6, 'team'),
      ('sports', 6, 'tournament'), ('sports', 6, 'athlete'),
      ('entertainment', 7, 'music'), ('entertainment', 7, 'concert'), ('entertainment', 7, 'movie'),
      ('entertainment', 7, 'film'), ('entertainment', 7, 'art'), ('entertainment', 7, 'comedy'),
      ('entertainment', 7, 'entertainment'), ('entertainment', 7, 'performance'),
      ('events', 8, 'event'), ('events', 8, 'festival'), ('events', 8, 'conference'),
      ('events', 8, 'meetup'), ('events', 8, 'workshop'), ('events', 8, 'celebration'),
      ('business', 9, 'business'), ('business', 9, 'market'), ('business', 9, 'customer'),
      ('business', 9, 'sales'), ('business', 9, 'product'), ('business', 9, 'service'),
      ('business', 9, 'shop'), ('business', 9, 'entrepreneur'),
      ('community_news', 10, 'community'), ('community_news', 10, 'neighborhood'),
      ('community_news', 10, 'road'), ('community_news', 10, 'water'), ('community_news', 10, 'power'),
      ('community_news', 10, 'local news'), ('community_news', 10, 'public notice'),
      ('announcements', 11, 'announcement'), ('announcements', 11, 'notice'),
      ('announcements', 11, 'reminder'), ('announcements', 11, 'official update')
  ),
  scores as (
    select category, priority, count(*) as score
    from cues
    where coalesce(p_content, '') ~* ('(^|[^[:alnum:]])' || term || '([^[:alnum:]]|$)')
    group by category, priority
  )
  select coalesce((
    select category from scores order by score desc, priority limit 1
  ), 'general');
$$;

create or replace function private.assign_post_category()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.category := private.classify_post_category(new.content);
  return new;
end $$;

create trigger trg_0_post_auto_category before insert or update on public.posts
  for each row execute function private.assign_post_category();

revoke execute on function private.classify_post_category(text), private.assign_post_category() from public, anon, authenticated;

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
    select
      p.id,
      p.author_id,
      p.published_at,
      p.created_at,
      (select count(*) from public.reactions r where r.post_id = p.id) as reaction_count,
      (select count(*) from public.comments c where c.post_id = p.id and c.status = 'published') as comment_count,
      exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid()) and f.followed_id = p.author_id
      ) as followed_creator
    from public.posts p
    where (p_category is null or p.category = p_category)
      and (
        nullif(btrim(coalesce(p_search, '')), '') is null
        or p.content ilike '%' || btrim(p_search) || '%'
      )
  ),
  scored as (
    select
      id,
      published_at,
      created_at,
      (
        0.25
        + ln(1.0 + reaction_count + 2.0 * comment_count)
        + case when followed_creator then 1.5 else 0.0 end
      ) * exp(
        - greatest(0.0, extract(epoch from (statement_timestamp() - coalesce(published_at, created_at))) / 3600.0) / 72.0
      ) as rank_score,
      count(*) over () as total_count
    from candidates
  )
  select id, total_count
  from scored
  order by rank_score desc, published_at desc nulls last, created_at desc, id desc
  limit greatest(1, least(coalesce(p_page_size, 8), 50))
  offset (greatest(1, least(coalesce(p_page, 1), 100000)) - 1)
    * greatest(1, least(coalesce(p_page_size, 8), 50));
$$;

revoke execute on function public.community_feed_page(text, text, integer, integer) from public;
grant execute on function public.community_feed_page(text, text, integer, integer) to anon, authenticated;
