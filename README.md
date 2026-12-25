# Orvya

*Discover Your City. Find Opportunities. Grow Your Business.*

A social discovery, local business, opportunities, campus and innovation platform for Makurdi and Benue State. **Powered by Tidef iTech.**

Proposed production URL: https://connect.tidefitech.com (provisional until availability and DNS are confirmed).

## Status
Milestone 6 (opportunities and talent) is built and tested locally. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for the current milestone, test results and manual Supabase steps.

## Technology
- HTML5, CSS3, vanilla JavaScript (ES modules). No frontend frameworks, no TypeScript.
- Supabase: PostgreSQL, Auth, Storage, Row Level Security, Realtime, Edge Functions.
- Git and GitHub. Static hosting with a custom subdomain.

## Prerequisites (Windows)
- [VS Code](https://code.visualstudio.com/)
- [Node.js LTS](https://nodejs.org/) (only for running a local server and tooling)
- [Git](https://git-scm.com/)
- A free [Supabase](https://supabase.com/) account (needed from Milestone 3)

## Running locally
ES modules need an HTTP server (opening files via `file://` will not work).

```
npm start          # serves the project at http://localhost:3000 (uses npx serve, downloads it on first run)
```
Then open http://localhost:3000/ (homepage) or http://localhost:3000/style-preview.html (design system).
Test UI states on the homepage by adding `?state=error`, `?state=empty` or `?state=loading` to the URL. Alternative: in VS Code, install the *Live Server* extension, right-click `style-preview.html`, choose *Open with Live Server*.

## Tests
```
npm test           # site and unit tests (Node built-in runner, no dependencies)
npm run test:db    # database security tests (installs PGlite, a dev-only tool, inside tests/db)
npm run test:browser  # real-browser tests (pages, behaviour, authentication) in headless Chromium (dev-only; large download on first run)
```

## Community and videos
`community.html` is the live community feed once Supabase is configured in `js/config.js`. Creators can post text, up to four images, or one video (MP4/WebM/MOV, up to 50 MB). Comments, reactions, saves, reports, edit/delete and blocking are wired to Supabase. When Supabase is not configured, the page shows a clear "not connected" state and the homepage keeps its marked sample preview.

Videos use the public `post-videos` storage bucket. Uploads are restricted to the signed-in creator’s own folder by Row Level Security. Apply migrations through `20261225000015_ai_opportunity_review.sql` before testing live features.

## Opportunities and talent
`opportunities.html` provides searchable, filterable job, internship, scholarship, grant, training and freelance listings. Signed-in users can submit and manage listings; after required disclosure and consent, an OpenAI-backed Edge Function screens each listing and publishes unless it finds a clear, high-confidence violation. Failed reviews remain pending for retry/moderation. AI-rejected listings can be appealed to a human moderator. Screening does not verify providers. Applicants follow the provider's external link or instructions; Orvya does not collect CVs or application data. See [docs/DATABASE.md](docs/DATABASE.md#11-automated-opportunity-screening-migration-0015) for deployment and secret setup.

## Accounts
See [docs/AUTH.md](docs/AUTH.md): fill in `js/config.js`, set the Supabase dashboard options, and follow the manual test.

## Politics
Politics is both a named post category and a dedicated section at `politics.html`. The section currently uses **sample content only**; posting, voting and live moderation are not connected until Milestone 5. The category has an admin-controlled review switch. Draft policy: [docs/POLITICS_POLICY.md](docs/POLITICS_POLICY.md).

For a quick look without running a server, open `preview-politics.html` by double-clicking it. It embeds the styles and sample interactions in one file.

## Design
See [docs/DESIGN.md](docs/DESIGN.md) for the Orvya brand, colour system and component rules.

## Database
See [docs/DATABASE.md](docs/DATABASE.md) for applying the Supabase migrations, creating the first admin, the security model and the manual verification steps.

## Project layout (so far)
- `css/` design tokens (`variables.css`), base, layout, components, responsive
- `js/ui.js` safe DOM helper, toasts, modals, tabs, dropdowns, states, pagination
- `js/validation.js` pure validation helpers (tested)
- `js/theme-init.js` / `theme.js` light/dark theme (cosmetic preference only)
- `style-preview.html` every component in one page (not a public page)
- `js/brand.js` brand constants and the logo mark; `js/taxonomy.js` post categories (match the database)
- `tests/browser/` real-browser tests (page matrix, dialogs, keyboard, themes, mobile)
- `index.html` homepage (live community feed when Supabase is configured; sample preview otherwise); `community.html` live community feed and video composer; `opportunities.html` live opportunity directory and submission/review flow; `politics.html` dedicated topic section (sample-only); `preview-politics.html` standalone preview; other `*.html` pages are "Coming soon" stubs until their milestone
- `js/community-page.js`, `js/community-utils.js`, `js/home-feed.js`, `js/data-access/community.js` community feed, video upload, comments, reactions, saves, reports
- `js/politics.js`, `js/sample/politics-data.js` Politics section rendering, topic filters, search and sample data
- `js/navigation.js` + `nav-config.js` shared header, drawer, bottom nav, footer (mounted by `app.js`)
- `js/feed.js`, `js/widgets.js`, `js/home.js` homepage behaviour
- `js/sample/` **sample data only**, to be removed when Supabase is connected
- `supabase/migrations/` ordered SQL migrations 0001-0015 (schema, RLS, functions, storage, Politics, community, chats, opportunities and AI screening)
- `js/auth*.js`, `js/data-access/`, `js/vendor/` accounts; the Supabase client is vendored (`tools/vendor-supabase` rebuilds it)
- `tests/db/` database security tests (PGlite)
- `docs/DATABASE.md` database setup, security model, verification

## Configuration
- Copy `.env.example` to `.env` when configuration exists. Never commit `.env`.
- Only public values (Supabase URL and anon/publishable key) belong in browser code. Never place service-role keys, payment keys or other secrets in this repository.

## Development rules
- One milestone at a time, with approval before the next.
- Small Git commits after each working milestone.
- Security-sensitive behaviour is enforced in the database and trusted backend, never only in the browser.

## Documents
- [PROJECT_STATUS.md](PROJECT_STATUS.md) — progress, tests, bugs, next steps
- `docs/MASTER_SPEC.md` — full project specification (to be added)
