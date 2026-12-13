# UI

One look for the pages behind the factory: the **Board** (`skills/factory`), **Reviews** (`skills/guided-review`) and **Hands-free** (`skills/hands-free`). A neutral, dense base; indigo marks what you can act on; one status palette carries state.

The approved mock-up is `prototypes/one-look.html` on the [`prototype/one-look`](https://github.com/ITZSHOAIB/dev-skills/blob/prototype/one-look/prototypes/one-look.html) branch. Where it and this file differ, this file wins.

## Tokens

Each page keeps its own copy of the block below, markers included, because no skill reads another's files. `node --test` at the repo root fails when a copy differs from this one. To change a token, change it here, then paste the block into every page that carries it.

```css
/* ui-tokens:start */
:root {
  --bg: #f7f7f8; --surface: #ffffff; --sunk: #f0f0f2; --hover: #f4f4f6;
  --fg: #17171c; --mut: #63636e; --faint: #6b6b76; --bd: #e3e3e8; --bd-strong: #d0d0d7;
  --accent: #4b45d6; --accent-fg: #ffffff; --accent-soft: #ecebfc; --accent-line: #c9c6f5;
  --wait: #9a5a00; --wait-bg: #fcf0d6; --ok: #157a3d; --ok-bg: #ddf3e5;
  --fail: #b42323; --fail-bg: #fce4e4; --idle: #5f5f6b; --idle-bg: #eeeef1;
  --scrim: rgb(12 12 15 / .4); --shadow: 0 1px 2px rgb(20 20 30 / .05); --shadow-lg: 0 1px 2px rgb(20 20 30 / .05), 0 12px 32px rgb(20 20 30 / .12);
  --font: "Instrument Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace;
  --t-xs: 11.5px; --t-sm: 12.5px; --t-base: 14px; --t-lg: 16px; --t-xl: 19px; --t-2xl: 22px;
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px;
  --r-sm: 4px; --r: 6px; --r-lg: 8px; --r-full: 999px;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0c0c0f; --surface: #141418; --sunk: #1a1a1f; --hover: #1d1d23;
    --fg: #ededf0; --mut: #a2a2ad; --faint: #8b8b97; --bd: #26262d; --bd-strong: #34343c;
    --accent: #9893ff; --accent-fg: #0c0c0f; --accent-soft: #1f1d3c; --accent-line: #3b3778;
    --wait: #f2b84b; --wait-bg: #33260b; --ok: #5ccf88; --ok-bg: #0f2a1a;
    --fail: #f47c7c; --fail-bg: #361515; --idle: #a2a2ad; --idle-bg: #222228;
    --scrim: rgb(0 0 0 / .6); --shadow: 0 1px 2px rgb(0 0 0 / .4); --shadow-lg: 0 1px 2px rgb(0 0 0 / .4), 0 12px 32px rgb(0 0 0 / .5);
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #0c0c0f; --surface: #141418; --sunk: #1a1a1f; --hover: #1d1d23;
  --fg: #ededf0; --mut: #a2a2ad; --faint: #8b8b97; --bd: #26262d; --bd-strong: #34343c;
  --accent: #9893ff; --accent-fg: #0c0c0f; --accent-soft: #1f1d3c; --accent-line: #3b3778;
  --wait: #f2b84b; --wait-bg: #33260b; --ok: #5ccf88; --ok-bg: #0f2a1a;
  --fail: #f47c7c; --fail-bg: #361515; --idle: #a2a2ad; --idle-bg: #222228;
  --scrim: rgb(0 0 0 / .6); --shadow: 0 1px 2px rgb(0 0 0 / .4); --shadow-lg: 0 1px 2px rgb(0 0 0 / .4), 0 12px 32px rgb(0 0 0 / .5);
  color-scheme: dark;
}
/* ui-tokens:end */
```

Every text colour reaches 4.5:1 on the surfaces it sits on (`--faint` on `--sunk` is the tightest, at 4.6:1 light and 5.1:1 dark). Check a new pair before you use it.

## Colour

| Token | Means |
|---|---|
| `--bg`, `--surface`, `--sunk`, `--hover` | Page, cards and panels, wells and tracks, hover. |
| `--fg`, `--mut`, `--faint` | Text: main, secondary, least. |
| `--bd`, `--bd-strong` | Borders: dividers, then controls and hovered cards. |
| `--accent` (indigo) | **You can act here.** The primary button, the current tab, the one card that asks for a next step. Never a status. |

### Status palette

Each status is a pair: text (`--wait`) on its background (`--wait-bg`). The colour means the same thing on every page.

| Status | Tokens | Means | Examples |
|---|---|---|---|
| Amber | `--wait`, `--wait-bg` | Waits on you | An agent's question, a worker question, a hands-free question, the count on a tab |
| Green | `--ok`, `--ok-bg` | Done or passing | Checks pass, merged, an approved finding |
| Red | `--fail`, `--fail-bg` | Failing, must-fix or stale | Checks fail, a must-fix finding, a worker quiet for 60 minutes |
| Grey | `--idle`, `--idle-bg` | Idle | Closed, no checks, nothing to do |
| Indigo | `--accent`, `--accent-soft` | You can act here | Ready for review, the next-slice card, building |

Colour never carries state alone: every pill has an icon and a word.

## Type

Instrument Sans, loaded from Google Fonts (`family=Instrument+Sans:wght@400..700&display=swap`, with a preconnect to `fonts.googleapis.com` and `fonts.gstatic.com`). Offline it falls back to the system sans. Code, paths, branch names and counts in tables use `--mono`, the system monospace stack; no monospace font is loaded.

| Token | Size | Use |
|---|---|---|
| `--t-xs` | 11.5px | Pills, tab counts |
| `--t-sm` | 12.5px | Meta lines, hints, small buttons |
| `--t-base` | 14px | Body, buttons, card titles (weight 550) |
| `--t-lg` | 16px | Detail headings on a phone |
| `--t-xl` | 19px | Page and detail titles (weight 650) |
| `--t-2xl` | 22px | Summary numbers (weight 600, tabular) |

Line height is 1.45 for body text and 1.25 to 1.35 for headings. Numbers that change in place use `font-variant-numeric: tabular-nums`.

## Space and shape

Spacing steps are `--s-1` to `--s-6` (4, 8, 12, 16, 20, 24px). Page gutters are 20px, and 12px below 720px, never less than the safe-area inset. Radii are `--r-sm` (4px: pills, inner controls), `--r` (6px: buttons, inputs), `--r-lg` (8px: cards, panels) and `--r-full` (chips, counts).

## Icons

[Lucide](https://lucide.dev) icons, as SVG `<symbol>`s inline in each page, used with `<svg class="ic"><use href="#i-<name>"/></svg>`. A page never fetches an icon. Keep the ISC notice above the symbols:

```html
<!-- Lucide 1.41.0. ISC License. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
     All other copyright (c) for Lucide are held by Lucide Contributors 2022. -->
```

Icons are 16px (14px in small controls, 12px in pills), stroke 1.75, `currentColor`, and `aria-hidden`. An icon is never the only label of a control; an icon-only button has an `aria-label`.

## Components

- **Header.** Sticky, 52px, `--surface` with a bottom border. The logo (an indigo square with the factory icon) and "Factory", then one tab per page: **Board**, **Reviews**, **Hands-free**. A tab shows only while its page is running, found by probing the local ports (see the port table in the README). Each tab carries an amber count of what waits on you there, hidden at zero. The current page's tab has `aria-current="page"` and an indigo underline. Below 720px the name hides and the tabs share the width.
- **Pill.** 20px high, `--r-sm`, `--t-xs` weight 600, an icon and a word, in one status pair.
- **Button.** 32px high (26px `sm`, 40px on a phone's action row), `--r`, `--bd-strong` border on `--surface`. `primary` is indigo fill with `--accent-fg` text; `ghost` has no border.
- **Summary tile.** The label with its icon on top, then the number (`--t-2xl`) with any note, such as the longest wait, beside it on the same baseline. Every tile has the same shape.
- **Segmented control.** A `--sunk` track with 2px padding; the pressed segment is `--surface` with `--shadow`, marked `aria-pressed="true"`.
- **Card.** `--surface`, 1px `--bd`, `--r-lg`, 12px padding, `--shadow`. A card that is a button gets `--bd-strong` on hover. The one card that asks you for a next step is a callout: `--accent-soft` with an `--accent-line` border.
- **List item.** A row with a title and a meta line, 8 to 10px padding, `--hover` on hover, `--accent-soft` when it is the open one (`aria-current="true"`).
- **Focus.** Every control shows `outline: 2px solid var(--accent); outline-offset: 2px` on `:focus-visible`.

### Pages

- **Reviews inbox** (`/` of guided-review). A 300px list beside the open review. The list groups reviews by what they need: **Needs you**, **Re-review ready** (sent before, or a later self round), **Ready to send** (every finding decided, one or more approved), **Fixing** (sent for the current head commit), and **Done** (nothing to approve), which starts collapsed. Repo chips filter it, and the chosen repo is kept in the browser. Each review has its own link, `/#<slug>`, and one is open at a time in a frame. The list reads the same browser storage the review page saves choices in, so it regroups as you decide, and it polls `/reviews.json` so new and rebuilt reviews appear by themselves. Below 820px the list and the review are one pane at a time, with a back link.
- **Review page** (`/<slug>.html`). The PR's meta line and title, then a status bar that sticks under the header: "2 of 4 decided" on the left, approved / dismissed / left counts on the right, and a progress line of findings decided. Each finding is a card with a segmented **Approve / Dismiss** control. The page ends with a card that says what is left to do and holds **Copy prompt** / **Send to implementor**; nothing sticks to the bottom. Below 820px code scrolls inside its card and the two buttons share the width. In the inbox on a phone the counts move into the inbox's back bar, to the right of **‹ Reviews**, and the status bar steps aside.
- **Hands-free.** The orb is a glass sphere drawn on a canvas: an indigo-to-violet swirl, lit from the top left and shaded at the bottom right, with an edge that ripples. It swells with the agent's real voice and with your speech, turns grey offline, and moves slowly under reduced motion. The middle shows the voice icon while the agent talks and the mic icon on your turn. The big orb shows only on the start and waiting screens; on a question, a tiny orb with no icon stands in for the title's icon and keeps moving with the voice, so the question gets the height. The question has no card around it: a quiet meta line ("Question 2 · ship #22"), the title, then the body in reading size. An untitled short question reads as the title. A long body folds after about six lines on a phone (ten on a wide screen) with **Show more**, so the choices stay in view. Choices are full-width rows with a number. The recommended one has the accent border and a "Recommended" tag, and one tap answers. Without choices, the recommendation is a single row like them. What you said shows only while you talk. From 820px the conversation is a 320px panel to the right; on a phone it folds into one "Earlier in this conversation" row under the question.

## Widths

| Breakpoint | What changes |
|---|---|
| 1040px and up | Board: 4 lanes side by side. |
| Below 1040px | Board: 2 lanes per row. |
| Below 820px | Two-pane pages (Reviews, Hands-free) stack into one column; action buttons fill the width. |
| Below 720px | Board: one lane at a time on a swipe track, under lane tabs (count and short name) that stick below the header; the summary row hides, since the tabs carry its counts. Header: tabs share the width, the name hides. Gutters drop to 12px. |

No page scrolls sideways at any width down to 360px; long names wrap or truncate inside their card.

## Motion

Short and functional: 150 to 200ms ease-out for sheets and hover. Under `prefers-reduced-motion: reduce`, nothing moves.
