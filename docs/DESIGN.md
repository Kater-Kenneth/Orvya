# Orvya design system

Orvya is a colourful, modern social network on a dark, glassy base (light theme available). The look follows the reference set supplied with the rebrand: glass dashboard cards over colour glows, a floating pill navigation, pastel job cards, a masonry social feed with emoji reactions, and a white "feature" card with violet and dark inner cards.

## Brand
- Name **Orvya**, always shown with **Powered by Tidef iTech** (header, hero, drawer, footer).
- Logo: the supplied orbit mark, redrawn as vector (`assets/images/orvya-mark.svg`, drawn in `currentColor` by `js/brand.js`). The original upload is kept as `assets/images/orvya-logo-original.png`. The favicon (`favicon.svg`) places the mark on a lime-cyan-violet gradient tile.
- Tagline: "Discover Your City. Find Opportunities. Grow Your Business."

## Colour
| Token | Dark | Light | Use |
|---|---|---|---|
| `--bg` | #09090c | #f1f1f5 | page |
| `--text` / `--text-muted` | #f4f4f6 / #a4a4b0 | #14141a / #565662 | text |
| `--accent` / `--accent-contrast` | lime #d7ff3f / #0a0a0c | #14141a / #fff | primary buttons, active states |
| glass | white 6% + blur | white 72% + blur | cards, header, composer |
| tones | lime, cyan, amber, violet, mint, pink, coral | same | **fills only, always with dark text** (`--on-tone`) |
| pastels | peach, mint, lavender, sky, pink, sand | same | opportunity cards, dark text |

Module colours: Community = lime, Opportunities = amber, Marketplace = cyan, Campus = pink, Innovation = violet. Post categories each map to a tone (`js/taxonomy.js`, ids identical to the database).

All text/background pairs used were checked against WCAG AA (4.5:1 for body text, 3:1 for large headline gradient text) in both themes. Accent tones are never used as text colour for this reason.

## Components (see `style-preview.html`)
Floating pill header and bottom navigation, glass panels, pill buttons (primary, ghost, glass, dark, danger), tags, icon dots, badges, "Sponsored" label, pastel cards, business tiles, feature card, reaction buttons, composer bar, masonry feed, tabs, dropdown, modal and drawer (native `<dialog>`), toasts, skeletons, empty and error states, pagination, avatars, image preview.

## Rules that keep it honest
- Sample content is labelled "Sample" and lives only in `js/sample/`. There are no fake counts or money figures.
- Hidden means hidden: a global `[hidden]` rule stops component styles from re-showing elements.
- Motion is subtle and disabled by `prefers-reduced-motion`.
- Bottom navigation shows the label only for the active item; every item keeps an accessible name.
