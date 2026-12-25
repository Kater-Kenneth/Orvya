# PROJECT_STATUS.md — Orvya (powered by Tidef iTech)

> Source of truth for progress. If conversation context is lost, read this file, README.md and `docs/MASTER_SPEC.md` before continuing.

## Current milestone
**Milestone 6 (opportunities and talent) is BUILT and tested locally against PGlite. The app and migrations have NOT been validated on a real Supabase project.** Migrations 0014-0015 add opportunity search, deadline-aware expiry and opt-in AI screening with human appeals.

## Milestone tracker
| # | Milestone | Status |
|---|-----------|--------|
| 0 | Environment inspection and plan | Done |
| 1 | Foundation and design system | Done |
| 2 | Homepage and shared navigation (sample data) | Done (needs your visual check in a real browser) |
| 3 | Supabase schema, grants, RLS (migrations 0001-0015 + tests) | Written + tested locally (88 tests); not yet applied to real Supabase |
| 4 | Authentication, sessions, profiles | Built + tested with an emulator (real client, real Chromium); needs a real Supabase project to confirm |
| 5 | Community and discovery (posts, comments, reactions, saves, reports, video uploads, creator follows and chats) | Built + tested locally; needs a real Supabase project to confirm Storage/video playback and live data |
| 6 | Opportunities and talent | Built + tested locally; needs real Supabase verification |
| 7 | Marketplace and business profiles | Not started |
| 8 | Campus and youth communities | Not started |
| 9 | Innovation and investment showcase | Not started |
| 10 | Notifications and preferences | Not started |
| 11 | Administration, moderation, reporting | Not started |
| 12 | Advertising, sponsorship, analytics | Not started |
| 13 | Global search, saved content, refinements | Not started |
| 14 | Security testing, QA, performance | Not started |
| 15 | Production deployment and subdomain | Not started |

## Environment inspection (Milestone 0 result)
Inspected in the AI workspace sandbox (Linux), not on your Windows PC:
- Working folder was empty (no existing project files).
- Node.js v22.22.2, npm 10.9.7, Git 2.43.0, Python 3.12.3 available here.
- Git repository: not yet initialised.
- **Still to confirm on your Windows machine:** Node.js (LTS recommended), Git, VS Code, and the folder where the project will live.

## Proposed plan and key decisions
1. **Frontend:** HTML5, CSS3, vanilla ES modules only. No frameworks, no TypeScript, no build step.
2. **Dev server:** ES modules and Supabase calls need `http://`, not `file://`. Proposal: use the VS Code "Live Server" extension, or `npx serve` / `python -m http.server`. No build tool needed. *(Needs your approval at Milestone 1.)*
3. **Supabase client:** load the official `@supabase/supabase-js` as an ES module from a pinned-version CDN, or vendor it into `js/vendor/`. Vendoring is safer for production. *(Decision requested at Milestone 4; it is the only planned third-party dependency.)*
4. **Config:** only the public Supabase URL and anon/publishable key in `js/config.js`. Never service-role, payment or private keys in browser code. `.env.example` has placeholders only.
5. **Hosting:** static hosting with custom subdomain `connect.tidefitech.com` (provisional until availability and DNS are confirmed). Hosting provider to be chosen at Milestone 15.
6. **Security approach:** RLS on every exposed table, explicit grants, security-definer functions only where necessary (safe `search_path`, restricted execute), roles held in a trusted table/function and not in `user_metadata`. Every policy gets a documented SQL test before being called correct.
7. **Design:** monochrome glassmorphism with CSS custom properties, light and dark themes, solid fallbacks without `backdrop-filter`, `prefers-reduced-motion` respected, system font stack (no external font download).
8. **Structure:** as in the spec section 5. Files are created only when a milestone needs them.

## Blockers and manual configuration (external)
- Supabase project must be created by you (needed from Milestone 3 to apply migrations, and from Milestone 4 for auth).
- Supabase Site URL and redirect URLs (Milestone 4).
- Domain ownership, DNS access and name availability for `connect.tidefitech.com` (Milestone 15).
- Optional later: email provider, web-push VAPID keys, payment provider.

## Milestone 1 summary
Built: design tokens (dark + light), base/layout/component/responsive CSS, safe DOM helper `el()`, toasts, modal + confirm dialog (native `<dialog>`), tabs, dropdown, skeleton/empty/error states, pagination, avatar, image preview, form-error helpers, duplicate-submit lock, validation helpers, theme toggle (persisted, cosmetic only), and `style-preview.html`.

Decisions made:
- Native `<dialog>` for modals (built-in focus trap, Esc, focus restore) instead of custom code.
- `js/theme-init.js` is a classic script in `<head>` to prevent a theme flash.
- `package.json` has no dependencies; it only holds `npm start` (serve on :3000) and `npm test`.
- Header, bottom navigation and footer are deliberately left for Milestone 2. `css/pages.css` will be created when a page needs it.
- Sponsored label is text-based ("Sponsored"), not colour-only.

## Milestone 2 summary
Built: shared shell mounted by `js/app.js` on every page (sticky glass header with "Powered by Tidef iTech", 5 module links, search form, theme toggle, Log in/Sign up; mobile menu drawer; bottom nav; footer with About, Contact, Guidelines, Privacy Policy, Terms, Report Abuse); homepage with hero, module tiles, feed (search, 11 category chips, "Load more" paging, skeleton/empty/error+retry states, sponsored label, Share/Save/Like/Comment/Report actions), sidebar (trending, events, opportunities, businesses, sponsored card), campus + innovation sections, business call-to-action; 14 stub pages so **every navigation link works**.

Decisions and honest limitations:
- **Sample data is isolated** in `js/sample/sample-data.js`, with its fetch functions shaped like the future real data-access layer. Every sample card says "Sample content"; the page has a "preview build" banner. There are **no** like/comment/view counts anywhere (a test enforces this).
- **Dev flag** to test states: add `?state=error`, `?state=empty` or `?state=loading` to the homepage URL.
- **Actions without accounts:** Share works (native share or copy link). Like/Comment/Save show "Sign in to …". Report opens an explanation dialog. These become real in Milestones 4-5.
- **Notification bell** is built but only renders for a signed-in user (`mountShell({user})`), so it is not visible yet.
- **Stub pages** (marketplace, campus, innovation, notifications, search, about, contact, guidelines, privacy, terms and report) show "Coming soon". Privacy, Terms and Guidelines are marked **DRAFT PLACEHOLDER** and contain no legal claims.
- Header search submits to `search.html?q=` (works without JavaScript); that page only echoes the query as text until Milestone 13.
- Bottom nav and drawer show below 1024px; the desktop header shows at 1024px and up.
- No canonical URL or sitemap yet (domain provisional); planned for Milestone 15. Pages do have unique titles, descriptions and Open Graph basics.

## Milestone 4 summary (authentication) and Politics
Assumption recorded: "next" was taken as approval for Milestone 4 and for vendoring the official Supabase client (the spec requires it).

Built (full detail in `docs/AUTH.md`): register with live password requirements and email confirmation; log in (generic error, no account enumeration, unconfirmed-email help with a Resend cooldown); email-confirmation landing page; forgot and reset password (one-time link only); session restore across reloads and tabs; cross-tab sign-out; server-validated protected pages; public and private profile editing; avatar upload (resized, WebP, folder-restricted); profile completion meter; change password; sign out everywhere; restricted-account banner; auth-aware header and drawer; `?next=` open-redirect protection; friendly mapping of every auth error.
- Vendored client: `js/vendor/supabase.js` (supabase-js 2.118.0, MIT, 228 KB), rebuilt by `tools/vendor-supabase` (pinned, reproducible).
- Config: `js/config.js` holds two PUBLIC placeholders. Until filled in, account pages say the site is not connected and disable their forms.
- Politics: new post category with its own tone and notice. Migration `20261027000009_politics_and_review_switch.sql`: `politics` category; table `category_settings` with an admin-only, audited **review switch** (Politics starts with review ON; admin can turn it on or off per category with a reason); edits to approved posts in reviewed categories return to review; reports gain `misinformation` and `hate_or_violence`; ads cannot target Politics until a policy exists. Draft policy in `docs/POLITICS_POLICY.md` (needs owner decisions and legal review).

Bugs found by testing and fixed during this milestone: Resend cooldown was cancelled by the shared submit lock (people could spam Resend); the signed-in header overflowed phone screens at 360px and 390px (the signed-out header had been fine); plus several mistakes in my own tests (shared-storage clearing, wrong-reason passes) that were corrected so tests fail for the right reasons.

## Rebrand and redesign update (between Milestone 3 and 4)
Requested: rename the platform to **Orvya**, use the supplied logo, and restyle as a colourful, modern social network based on six reference images.

Done:
- Renamed everywhere (folder `orvya`, pages, scripts, docs, theme storage key `orvya-theme`). The SQL migrations never contained the old name and are unchanged, so nothing needs re-applying.
- Logo: redrawn as vector from the upload (about 3.5% pixel difference, anti-aliasing only), as `currentColor` SVG; favicon; original kept.
- New design system: dark glass over colour glows plus a light theme; floating pill header with the module nav; floating pill bottom nav (active item shows its label); lime primary buttons; module colours; tone tags; pastel opportunity cards; business tiles; white feature card for innovation; masonry feed with emoji reactions (👍 ❤️ 🎉 💡, matching the database reaction types), a "Share something" composer and inline "Write a comment" field.
- Post categories moved to `js/taxonomy.js` with the exact ids the database allows (a test fails if they ever differ).
- Details and rules: `docs/DESIGN.md`.

Bugs found by real-browser testing and fixed (the earlier simulated-DOM tests could not see these): `display: revert` broke the header nav and button alignment; pastel cards all rendered yellow (CSS ordering); `hidden` attribute defeated by `.btn` styles ("Load more" never hid); bottom-nav labels collided at 390px; tablet header buttons misaligned; low contrast on the violet card; dark project card invisible in the light theme.

Honest limits: references were matched in style, not copied pixel for pixel; no real photography is used (colour gradient placeholders marked as sample); the logo wordmark uses the system font (no external font download).

## Milestone 3 summary
Built (see `docs/DATABASE.md` for the full security model, setup guide and verification procedure): 8 migrations in `supabase/migrations/` creating 21 tables with constraints, indexes (including pagination and full-text), explicit column-level grants, RLS policies, trusted staff/ad functions, signup trigger, anti-spam rate limits and Storage buckets with policies. Test harness in `tests/db/` (PGlite).

Docs consulted (Oct 2026): Supabase RLS guidance (private-schema security-definer helpers with `search_path=''`, separate roles table, never trust user_metadata) and the Data API grants change (explicit `GRANT` required; enforced on all projects 30 Oct 2026). The migrations satisfy both.

Honest status:
- **Applied to real Supabase: NO.** Tested on PGlite (real PostgreSQL) with a small mock of Supabase `auth`/`storage`. Real-platform behaviour (Auth, Storage API, PostgREST, Advisors) is unverified until you apply the migrations and run the checks in `docs/DATABASE.md` section 4.
- Deferred on purpose: `device_subscriptions` (M10, only if push is built), `project_enquiries` + private project documents (M9), ad budget/pricing (M12).
- Decisions needing your confirmation are listed in `docs/DATABASE.md` section 6 (notably: posts publish immediately, post-moderation).

## Politics section add-on (after Milestone 4)
Added a dedicated `politics.html` page with:
- Hero, review notice, allowed/not-allowed rules, and a "no political advertising at launch" note.
- Topic filters: Elections & voting, Policy & services, Public meetings, Civic questions.
- Search, loading skeletons, empty state, error state with retry, "Load more" pagination, and sample-only labels.
- Safe DOM rendering via `el()`; no `innerHTML`; six neutral sample posts in `js/sample/sample-data.js` (no real parties or politicians, no engagement counts).
- Navigation: sixth module link in the desktop header and mobile drawer; homepage module tile; footer link. The mobile bottom bar remains six items (Home + four modules + More).
- Responsive header rule for 1024-1239px so six module pills stay on one line.
- `preview-politics.html`: a single self-contained file with the CSS and sample interactions embedded, for quick preview by double-click without a server.

Honest limits: the section is sample-only; posting, reactions, comments, votes and live moderation are not connected. The existing migration 0009 already provides the database category/review switch; no new migration was needed.

## Milestone 5 summary (community and discovery + videos)
Built:
- `community.html` + `js/community-page.js`: real Supabase community feed with search, category chips (including Politics), pagination, loading skeletons, empty state, error state with retry.
- Composer: text (up to 5000 chars), category, optional location, up to 4 images (JPEG/PNG/WebP, 5 MB each), or one video (MP4/WebM/MOV/M4V, up to 50 MB). Selecting images clears a selected video and vice versa; both cannot be mixed.
- Video posts: video player in the feed, duration badge, poster-safe controls, `playsinline`, lazy metadata loading. Video storage path is always `<user id>/<random>.<safe extension>`.
- Post interactions: four reactions (`like`, `love`, `celebrate`, `insightful`, matching the database), comments (view, add, delete own), save/unsave, share, report (with all database reasons including misinformation and hate_or_violence), edit own text/category/location, delete own post, block another author.
- Politics review flow: the composer shows a review notice for reviewed categories; pending posts are labelled "Awaiting review" and only visible to their author/staff under existing RLS. Editing a published post in a reviewed category returns it to `pending`.
- Homepage: when Supabase is configured, the feed uses live data via `js/home-feed.js`; when unconfigured, the clearly marked sample preview remains. Other homepage modules are still sample highlights until their milestones.
- Migration `0010_community_video_posts.sql`: `video_path` and `video_duration_seconds` columns; video-or-images constraint; owner-folder validation trigger; duration bounds; review-on-video-edit; `post-videos` bucket (public read, 50 MB, video MIME types only); own-folder insert/select/update/delete storage policies.
- Data access: `js/data-access/community.js` (feed, comments, reactions, saves, reports, block, create/update/delete post, media upload cleanup on failure).
- Pure helpers: `js/community-utils.js` (media validation, extension mapping, duration formatting, ownership, reaction counts, friendly errors), unit-tested.

Honest limits:
- Everything is tested against PGlite and the existing browser emulator, not a real Supabase project. Real Storage uploads, signed/public video URLs, MIME/size enforcement and playback on devices are unverified.
- Homepage modules other than Community remain sample highlights.
- Video editing keeps the existing video; changing media requires deleting and reposting.
- No notifications for comments/reactions yet (Milestone 10), no full moderation dashboard yet (Milestone 11), no global search yet (Milestone 13).
- The full moderation dashboard remains Milestone 11; opportunity review has a focused moderator queue.
- Opportunity applications are completed with provider-supplied links/instructions. There is no CV upload or in-platform applicant-data collection.
- The full real-browser suite was not run for Milestone 6; the opportunities page received a focused responsive smoke check.

## Milestone 6 summary (opportunities and talent)
Built:
- `opportunities.html`: live listings for jobs, internships, scholarships, grants, training, freelance roles, apprenticeships, competitions and calls for applications.
- Search uses the existing full-text index; filters include category, location and work arrangement. Sort by recent publication or closing deadline, with bounded database pagination.
- Signed-in users can submit, edit, delete and save listings, and see their submission status. New submissions are private until moderator approval; changes to published listings return them to review.
- Moderators can review pending listings in a focused queue. Approval/rejection uses the existing audited moderation function, with a required rejection reason. Verification remains a separate admin-only action.
- Migration `20261225000014_opportunities_talent.sql` adds the RLS-aware search function, moderation-capability check, deadline-aware public visibility and an expiry index. Expired deadlines/listings no longer appear in public results.
- Migration `20261225000015_ai_opportunity_review.sql` adds service-role-only review claims/finalization, leases, rate limits, review history and human appeals. The submitter must consent to sending listing details and the application URL to OpenAI. Clear violations are rejected only at confidence >=0.95; ambiguous results publish by policy. Failed AI calls leave listings pending.
- `supabase/functions/review-opportunity/` implements server-side OpenAI screening; configure the key as a Supabase Edge Function secret and deploy the function before enabling this in production.

Honest limits:
- Applicants are sent to the provider's HTTP(S) link or instructions. The platform does not collect applicant data, CVs or files.
- The full administration/moderation dashboard remains Milestone 11. Real Supabase, Edge Function and OpenAI behavior have not been validated; apply migrations through 0015 and deploy/configure the function before live testing.

## Outstanding tasks
- You: create a Supabase project, apply migrations 0001-0015, create the first admin, fill in `js/config.js`, set the dashboard options in `docs/AUTH.md` section 2, and follow `docs/DATABASE.md` to deploy/configure the screening function before testing it live.
- You: after applying the migrations and configuring Supabase, open `community.html` and `opportunities.html` signed in; test a post/video, listing AI screening, human appeal, saves and expiry on the real project.
- You: decide the open questions in `docs/DATABASE.md` section 6 and `docs/POLITICS_POLICY.md` (review ON for Politics? moderators? dedicated Politics section later?).
- You: check the design and the new account pages on your own screens (`npm start`, http://localhost:3000/).
- Before launch (planned): CAPTCHA on sign-up, custom SMTP, email-change flow, account-deletion request (Milestone 14), final Terms/Privacy/Guidelines text reviewed by a lawyer (they are DRAFT placeholders now).
- Housekeeping: run `git init` and commit; save the master prompt as `docs/MASTER_SPEC.md`.

## Files changed
- Milestone 6 created: `js/opportunities-page.js`, `js/opportunities-utils.js`, `js/data-access/opportunities.js`, `supabase/migrations/20261225000014_opportunities_talent.sql`, `tests/opportunities.test.mjs`. Modified: `opportunities.html`, `css/pages.css`, `tests/site.test.mjs`, `tests/db/rls.test.mjs`, `README.md`, `docs/DATABASE.md`, `PROJECT_STATUS.md`.
- Milestone 5 created: `community.html` (replaced stub), `js/community-page.js`, `js/community-utils.js`, `js/home-feed.js`, `js/data-access/community.js`, `supabase/migrations/20261029000010_community_video_posts.sql`, `tests/community.test.mjs`. Modified: `js/home.js`, `js/ui.js` (errorState accepts a title), `css/pages.css` (video/comment/composer styles), `tests/db/rls.test.mjs` (video/RLS/storage tests), `PROJECT_STATUS.md`, `README.md`.
- Politics section add-on created: `politics.html`, `preview-politics.html`, `js/politics.js`, `js/sample/politics-data.js`, `tests/politics.test.mjs`. Modified: `js/nav-config.js`, `js/ui.js`, `js/sample/sample-data.js`, `css/pages.css`, `index.html`, `tests/site.test.mjs`, `tests/browser/browser.test.mjs`, `README.md`, `docs/POLITICS_POLICY.md`.
- Milestone 4 + Politics created: `js/{config,supabase,auth,auth-utils,auth-pages,settings,profile-page,guard}.js`, `js/data-access/profiles.js`, `js/vendor/{supabase.js,SUPABASE-VERSION.txt,LICENSE-supabase-js.txt}`, `tools/vendor-supabase/*`, `forgot-password.html`, `reset-password.html`, `auth-callback.html`, `settings.html`, `profile.html`, `supabase/migrations/20261027000009_politics_and_review_switch.sql`, `tests/auth-utils.test.mjs`, `tests/browser/{emulator,support,auth.test}.mjs`, `docs/AUTH.md`, `docs/POLITICS_POLICY.md`. Modified: `login.html`, `register.html`, `notifications.html` (now protected), `js/{navigation,app,feed,home,nav-config,taxonomy}.js`, `js/sample/sample-data.js`, `css/{pages,components,variables}.css`, `index.html`, `tests/site.test.mjs`, `tests/db/rls.test.mjs`, `docs/DATABASE.md`, `README.md`.
- Milestone 1: see git history once committed (css/*, js/ui.js, validation.js, theme*.js, app.js, style-preview.*, tests/validation.test.mjs, package.json, .gitignore, .env.example).
- Milestone 2 created: `index.html`, 14 stub pages (`community`, `opportunities`, `marketplace`, `campus`, `innovation`, `login`, `register`, `notifications`, `search`, `about`, `contact`, `guidelines`, `privacy`, `terms`, `report` `.html`), `css/pages.css`, `js/navigation.js`, `js/nav-config.js`, `js/feed.js`, `js/widgets.js`, `js/home.js`, `js/search.js`, `js/format.js`, `js/sample/sample-data.js`, `tests/site.test.mjs`.
- Milestone 3 created: `supabase/migrations/20261024000001..08_*.sql` (8 files), `tests/db/{package.json,bootstrap.sql,harness.mjs,rls.test.mjs}`, `docs/DATABASE.md`. Modified: `package.json` (scripts `test`, `test:db`), `.gitignore`.
- Milestone 2 modified: `js/ui.js` (more icons; one shared dropdown outside-click listener; idempotent `initTabs`/`initDropdown`), `js/app.js` (mounts shell), `style-preview.html` (`data-shell="off"`), `README.md`, `PROJECT_STATUS.md`.

## Tests performed and results
**Milestone 6 validation (local app and PGlite suites green; browser smoke completed without live Supabase data):**
| Suite | Command | Result |
|---|---|---|
| Site + unit (includes opportunity validation, links and UI wiring) | `npm test` | **49/49** |
| Database security (includes opportunity search, deadline expiry, saved items and moderator access) | `npm --prefix tests/db test` | **85/85** |
| Browser smoke | Local HTTP page in integrated browser | **Passed:** directory layout, filters, submission disclosure and signed-out prompt. Live results/submission require Supabase configuration and were not exercised. |
| Full browser suite | `npm run test:browser` | **Not run** for this milestone. |

Mutation checks: 14 deliberate security breaks in the database rules (9 earlier + 5 for Politics) were each caught.

**What the auth tests cover (34):** unconfigured behaviour; registration validation and live requirements; account creation with no session until confirmed and no password in any URL or log; unconfirmed login with Resend and cooldown; confirmation link welcome and URL cleanup; invalid or expired links; identical errors for wrong password and unknown email; login/logout and header changes; session survives reload and new tab; `?next=` return; 5 hostile open-redirect payloads; protected-page redirect and return; signed-in users skip login/register; server-revoked session detection; cross-tab sign-out; sign out everywhere with confirmation; double-click sends one request; lost connection; rate-limit messages; forgot password (same answer for known and unknown, email only for real accounts, rate limit); reset link flow, weak/mismatched passwords, forced fresh login, old password rejected, reused link and ordinary session cannot reset; profile validation and field-only updates; taken username; XSS-safe public bio; no email on public profile; only public columns requested; avatar type/size rejection and own-folder upload; change password rules; restricted-account banner and blocked edit; label and aria checks; keyboard order and Enter; no secrets in console, URLs or storage; phone layout at 360 and 390 px.

**Not verified (needs your real project / devices):** real Supabase Auth behaviour (email delivery, PKCE verification, real rate limits), the real Storage API, PostgREST error shapes beyond those emulated, iPhone/Android devices, screen readers, and the migrations on a real project.

## Known bugs
None known in automated tests after the final run. Not covered: real Supabase Storage uploads/playback, live PostgREST integration, real device testing (iOS Safari, low-end Android), screen readers, very large text sizes, and visual review on your actual screens.

## Security concerns
No new issues found by the local tests. Migration 0010 validates video ownership only when a video is attached or changed, so a moderator can publish someone else’s pending video without failing the ownership check. Videos are public-read only through the `post-videos` bucket; uploads, updates and deletes are restricted to the owner’s folder and active accounts. Unverified on real Supabase (see above). Rate limits count per user, not per IP; IP-level abuse protection (CAPTCHA, Auth rate limits) is a Milestone 14 configuration item.

Safeguards: all rendering via `el()`/text nodes; unsafe `href`/`src` dropped; post/comment text is never inserted as HTML; video URLs come from Supabase public URLs only; search is parameterized through the Supabase client.

## Next recommended action
1. Apply migrations 0001-0015 and follow the real-project verification steps above; no migration has been applied to your live Supabase project.
2. Verify the community video and opportunity submission/review flows with your own Supabase project.
3. Milestone 7 (Marketplace and business profiles) remains next in the tracker.
