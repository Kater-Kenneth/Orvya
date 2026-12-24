# Database guide (Supabase / PostgreSQL)

Status: migrations written and **tested on a local PostgreSQL (PGlite) with a mocked Supabase `auth`/`storage`**. They have **not yet been applied to a real Supabase project**. Do the checks in section 4 after applying.

## 1. Applying the migrations to your Supabase project
Files are in `supabase/migrations/`, named in order. Apply them in order, once. If you already applied migrations 0001-0010, apply only 0011 (migrations are never edited after they are applied).

**Option A, SQL Editor (simplest):** Supabase dashboard > SQL Editor > paste each file in order > Run. Stop at the first error and tell me the message.
**Option B, Supabase CLI:** `npx supabase login`, `npx supabase link --project-ref YOUR_REF`, `npx supabase db push`.

Settings to check after applying:
- **Settings > API > Exposed schemas:** only `public` (and `graphql_public` if shown). **Never expose `private`.** It holds the security helper functions.
- Supabase now requires explicit grants for new tables (enforced on all projects from 30 Oct 2026). Our migrations already `REVOKE` everything and `GRANT` only what each role needs, so they work under both the old and new behaviour.
- Run **Advisors > Security** in the dashboard and send me anything it flags.

## 2. Creating the first administrator (manual, one time)
Admin rights cannot be granted from the website, by design. Register a normal account first, then in the SQL Editor:
```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'YOUR-EMAIL@example.com';
```
After that, admins grant/revoke roles with `select public.admin_set_role('<user uuid>', 'moderator', true);` (the admin dashboard will call this in Milestone 11).

## 3. Security model in one page
| Concept | How it works |
|---|---|
| Identity | `auth.users` (Supabase). `public.profiles` mirrors it, created by a trigger. Only `display_name` is read from signup metadata (max 60 chars) and it grants nothing. |
| Roles | `public.user_roles` only. Written solely by `admin_set_role()`. Never read from profiles or user metadata. |
| Suspension | A row in `account_restrictions` (admin-only function). Suspended users cannot post, comment, react, edit their profile, report, create listings or upload. |
| Public reads | Anonymous visitors see only published, unexpired content (and only the creative columns of live ads). |
| Private data | Notifications, preferences, saved items, block lists, reports, ad events, business members, roles, audit log: no anonymous access; users see only their own (staff see what their job needs). |
| Writes | Column-level `GRANT`s list exactly which columns a user may set. Status, ownership, verification, featured and approval columns can only be changed by trusted functions. A trigger (`protect_columns`) repeats this as defence in depth. |
| Staff actions | `moderate_set_status`, `admin_set_verification`, `admin_set_featured`, `admin_set_role`, `admin_set_suspension`: each checks the caller's role inside the function and writes to `moderation_actions` (append-only: no API role can insert, update or delete there). |
| Review | New businesses, listings, opportunities, events and projects start `pending`. Editing an already-published opportunity/event/project sends it back to `pending` and clears verification, so a verified listing cannot be silently swapped. |
| Verification | Separate from approval. Admin-only, requires a written note, records who and when. Nothing is verified by default. |
| Ads | Advertisers can draft and submit. Only staff approve. Impressions/clicks are written only by `record_ad_event()` (live ads only, de-duplicated per anonymous session, 30 events/min cap). |
| Notifications | Users cannot create them. Only trusted server code calls `private.create_notification()`, which is idempotent through `dedupe_key`. |
| Anti-spam | Per-user hourly/daily insert limits on posts, comments, listings, opportunities, events, projects, ads and reports (moderators exempt). |
| Storage | 5 public-read buckets, JPEG/PNG/WebP only (no SVG), 2-5 MB limits. Uploads only into your own folder `<user id>/...`; `business-images` only into `<business id>/...` for business members. |

Tables (22; `category_settings` was added by migration 0009): profiles, user_roles, account_restrictions, moderation_actions, user_blocks, posts, comments, reactions, follows, saved_items, businesses, business_members, marketplace_listings, opportunities, events, projects, advertisements, ad_events, notifications, notification_preferences, reports, category_settings.

**Deferred on purpose** (added with the feature that needs them): `device_subscriptions` (only if browser push is built, Milestone 10), `project_enquiries` and private project documents (Milestone 9, must be private), advertisement budget/pricing (no commercial workflow exists yet).

## 4. Verifying on your real Supabase project (manual procedure)
Run these after applying the migrations. Replace the URL and anon key with yours (Settings > API; the anon key is public by design).
1. **Anonymous cannot read private tables** (each must return an error or `[]`, never data):
   `curl "$URL/rest/v1/notifications?select=*" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"` (repeat for `reports`, `saved_items`, `user_roles`, `moderation_actions`, `business_members`).
2. **Anonymous cannot write:** `curl -X POST "$URL/rest/v1/posts" -H "apikey: $ANON" -H "Authorization: Bearer $ANON" -H "Content-Type: application/json" -d '{"content":"x","category":"general"}'` must fail with a permission/RLS error.
3. **Two-user test** (after Milestone 4 login exists, or use two test accounts and their access tokens): user A creates a post; user B tries to `PATCH`/`DELETE` it (must affect 0 rows); B tries to read A's saved items and notifications (0 rows); B tries `PATCH {"status":"removed"}` on their own post (must fail).
4. **Privilege escalation:** a normal user calls `POST /rest/v1/rpc/admin_set_role` (must fail with 42501) and `PATCH /rest/v1/profiles` with `{"role":"admin"}` (must fail: no such column).
5. In the SQL Editor: `select tablename from pg_tables where schemaname='public' and not rowsecurity;` must return **zero rows**.

## 5. Running the automated database tests
```
npm run test:db     # installs PGlite (dev only) inside tests/db, then runs 72 tests
```
What they prove: RLS on every table, anon/authenticated/moderator/admin permissions, ownership, business membership, notification privacy, storage folder rules, ad tracking rules, privilege-escalation attempts, suspension, and audit-log immutability. To prove the tests are meaningful, 9 deliberate security breaks (for example "posts readable by everyone", "admin check removed", "RLS forgotten on a table") were each caught by the suite.

What they do **not** prove: behaviour of the real Supabase Auth, the real Storage API, PostgREST, Realtime, email, or performance on large data. The `auth`/`storage` schemas in the tests are small mocks (`tests/db/bootstrap.sql`).

## 6. Decisions I made that you may want to change
1. **Posts publish immediately** and are policed by reports + moderators (post-moderation). The spec says "approved and published"; if you want every post pre-approved, change the default of `posts.status` to `pending` and the insert policy. Everything else (businesses, listings, opportunities, events, projects) is pre-approved.
2. **An account that owns a business cannot be deleted** until ownership is transferred (`ON DELETE RESTRICT`), so businesses are never silently destroyed. The account-deletion workflow (Milestone 14) must handle this.
3. **Editing a published business or listing does not return it to review** (hours and prices change often); editing opportunities, events and projects does.
4. Reactions are readable by anyone who can see the post (so counts work); who reacted is therefore visible.
5. Admins, not moderators, perform verification, featuring, role grants and suspensions.
6. `saved_items` and `reports` point at content by id without a foreign key (they cover several tables); orphans are harmless and will be cleaned by a maintenance job.

## 7. Politics category and the review switch (migration 0009)
- `politics` is an allowed post category. The UI list (`js/taxonomy.js`) is checked by a test against this migration, so they cannot drift apart.
- `public.category_settings` has one row per category with `requires_review`. It is readable by everyone (the interface tells people when a category is reviewed) and changeable **only** by admins through `admin_set_category_review(category, required, reason)`; the reason is mandatory and the change is written to the audit log. Politics starts with review **ON**.
- New posts in a reviewed category are inserted as `pending` with no publish date; a moderator publishes them with `moderate_set_status` (which stamps the publish date). Editing an approved post in a reviewed category, or moving a post into one, returns it to `pending`. Users cannot choose their own status.
- Reports accept two more reasons: `misinformation` and `hate_or_violence`.
- Advertisements cannot be targeted at `politics` (constraint `ads_no_political_targeting`) until a political advertising policy exists.
- 9 new database tests cover all of this, and 5 deliberate breaks of these rules were each caught. The policy itself is in `docs/POLITICS_POLICY.md` (draft).

## 8. Creator follows and feed ranking (migration 0011)
- Profiles display follower/following totals and let signed-in users follow or unfollow creators. The existing `follows` table and its row policies remain the source of truth.
- The community feed ranks visible posts using recent reactions, comments (weighted twice), and a boost for creators the viewer follows. The score decays with age over a 72-hour time constant, and ties use publish time. Ranking is performed by `community_feed_page` under caller RLS; it does not expose hidden posts or private data.
- Post categories are assigned automatically from text cues when posts are created or edited. Ambiguous text falls back to General discussion. Images and videos are not semantically analyzed; actual media recognition would require a separate vision/AI service.
- Video players hide the native download control where supported. This is a playback UI setting, not DRM; viewers can still access media through browser tools.
