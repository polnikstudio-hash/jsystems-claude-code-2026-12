# Design Guidelines — CEMET brand reference

Extracted from <https://cemet.pl/pl/> on 2026-12-03 with the `create-design-system` skill (Playwright CLI, headed Chrome, after accepting the cookie banner). Machine-readable tokens live in [`assets/design-tokens.json`](../assets/design-tokens.json).

## Assets

| File | Purpose |
|---|---|
| [`assets/homepage.png`](../assets/homepage.png) | Full-page reference screenshot (no overlays) |
| [`assets/logo.png`](../assets/logo.png) | CEMET wordmark, PNG 151×70, transparent background |
| [`assets/favicon.png`](../assets/favicon.png) | Favicon, PNG 32×32 (the site's `favicon.ico` link is broken) |
| [`assets/design-tokens.json`](../assets/design-tokens.json) | Colors, typography, spacing, radii, component tokens |

> Logo and favicon are CEMET S.A. brand property. Verify usage rights before using or redistributing them.

## Colors

| Token | Hex | Usage |
|---|---|---|
| `brand.primary` | `#003468` | Navy: nav bar, headings, section titles, footer headings and links, "O firmie" tile |
| `brand.accent` | `#007AC3` | Blue: primary buttons, tagline, links |
| `brand.green` | `#81B917` | Lime green: highlighted nav item (CEMET SERWIS), "Usługi" tile |
| `brand.greenDark` | `#548100` | Button on a green background |
| `brand.steel` | `#86919D` | Muted grey-blue: secondary button, light-tile text, copyright |
| `background.default` | `#FFFFFF` | Page and header background |
| `background.light` | `#EFF1F5` | Cards, search input, footer, dropdowns, light tile |
| `text.primary` | `#000000` | Body copy |
| `text.onDark` | `#FFFFFF` | Text on navy, green, blue and photos |
| `brand.error` | `#C62828` | **Not on the site**: suggested error color for app states |

## Typography

- **Family:** `"Open Sans", Arial, sans-serif`, loaded from Google Fonts (weights 300, 400, 400i, 600, 700, 700i, 800; `latin-ext` subset needed for Polish). No self-hosted brand fonts, so nothing was downloaded. Load it from Google Fonts or install the `@fontsource/open-sans` package.
- **Weights:** 300 light (section and tile titles), 400 regular (body), 600 semibold (nav, buttons, card titles), 700 bold (tagline, footer headings), 800 extrabold (hero title, big stats).

| Role | Size / line-height | Weight | Notes |
|---|---|---|---|
| Hero title | 40px / 46px | 800 | Uppercase, white on photo |
| Section / tile title | 30px / 30px | 300 | Navy (`Ogłoszenia`) or white on colored tile |
| Header tagline | 24px | 700 italic | Blue `#007AC3` ("po kolei i po drodze") |
| Card title | 16px / 22px | 600 | Uppercase, navy |
| Lead / hero body | 16px / 24px | 400 | |
| Body, nav, buttons | 14px / 18px | 400–600 | |
| Footer links | 13px | 400 | Navy |
| Small / copyright | 12px / 18px | 400 | |

## Spacing

Base unit **4px**. Common values: 8, 12, 16, 20 (nav item horizontal padding), 24 (paragraph bottom margin), 32 (hero title bottom margin), 60px (gap before footer). Content container is **1170px** wide (Bootstrap 3 grid).

## Border radius

| Token | Value | Usage |
|---|---|---|
| `none` | 0px | Tiles, cards, inputs, nav: the layout is mostly square |
| `sm` | 4px | Buttons |
| `md` | 8px | Small rounded elements (carousel dots area, misc.) |
| `circle` | 50% | Carousel indicator dots |

## Components

- **Header:** white; logo left, italic blue tagline beside it; search input (`#EFF1F5`, 44px high, square, italic placeholder) and language switcher on the right.
- **Navigation:** full-width navy `#003468` bar; white 14px/600 links with a chevron for dropdowns; the last item "CEMET SERWIS" is a lime-green `#81B917` block, uppercase. Dropdowns use `#EFF1F5`.
- **Buttons:** 36px high, `0 18px` padding, 4px radius, 14px/600, white text. Primary `#007AC3`; on green tiles `#548100`; secondary `#86919D`. Label style: lowercase "czytaj więcej >" or uppercase CTA "FILM O CEMET ▶".
- **Feature tiles:** three equal tiles overlapping the hero: navy, green, light grey, each with a 30px light title, short copy, a line-art icon and a button.
- **Cards (announcements):** light grey background, image on top, uppercase navy 16px/600 title, 12px body, a `>` read-more marker.
- **Hero:** full-bleed photo, white uppercase 40px/800 headline, a diagonal (slanted) bottom edge into the grey section.
- **Footer:** light grey with a slanted top edge; six columns with uppercase navy bold headings and 13px navy links; a thin rule above the copyright line.

## Logo usage

Use [`assets/logo.png`](../assets/logo.png) at the top left of the header on a white or light background, with the italic blue tagline to its right when space allows. No inverted (white) variant was found on the site; on navy backgrounds use a white text wordmark or request an official inverted asset. Keep clear space of at least the height of the letter "C" around it and do not recolor it.

## Visual style summary

CEMET looks like a solid, industrial B2B logistics brand: deep navy and bright blue convey reliability, and lime green adds energy and marks the service arm. Large, real photography of rail cars and trucks carries the hero areas, while text sits in clean, square, colored blocks. Typography is all Open Sans, contrasting light 300 titles with extrabold 800 headlines. Slanted section edges add movement to an otherwise orderly Bootstrap grid. UI copy is in Polish.
