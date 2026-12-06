---
name: MagicCalendar Inline Calendar System
description: Swiss architectural desk planner for live calendars embedded directly inside Obsidian Markdown notes.
colors:
  accent-primary: "var(--interactive-accent)"
  accent-on-primary: "var(--text-on-accent)"
  surface-canvas: "var(--background-primary)"
  surface-chrome: "var(--background-secondary)"
  surface-hover: "var(--background-modifier-hover)"
  border-hairline: "var(--background-modifier-border)"
  text-ink: "var(--text-normal)"
  text-secondary: "var(--text-muted)"
  text-quiet: "var(--text-faint)"
  tone-violet: "hsl(258, 68%, 54%)"
  tone-cobalt: "hsl(208, 76%, 50%)"
  tone-emerald: "hsl(156, 58%, 40%)"
  tone-amber: "hsl(28, 82%, 48%)"
  tone-crimson: "hsl(338, 68%, 52%)"
  tone-teal: "hsl(186, 64%, 42%)"
typography:
  day-index:
    fontFamily: "var(--font-interface)"
    fontSize: "1.3rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  day-index-compact:
    fontFamily: "var(--font-interface)"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.05
  day-index-empty:
    fontFamily: "var(--font-interface)"
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1.05
  toolbar-title:
    fontFamily: "var(--font-interface)"
    fontSize: "0.9rem"
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: "-0.015em"
  event-title:
    fontFamily: "var(--font-interface)"
    fontSize: "0.84rem"
    fontWeight: 550
    lineHeight: 1.4
  day-badge:
    fontFamily: "var(--font-interface)"
    fontSize: "0.8rem"
    fontWeight: 600
    lineHeight: 1.3
  time-label:
    fontFamily: "var(--font-interface)"
    fontSize: "0.76rem"
    fontWeight: 500
    lineHeight: 1.3
  grid-tick:
    fontFamily: "var(--font-interface)"
    fontSize: "0.7rem"
    fontWeight: 500
    lineHeight: 1.2
  micro-badge:
    fontFamily: "var(--font-interface)"
    fontSize: "0.66rem"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  xs: "4px"
  sm: "5px"
  base: "6px"
  md: "7px"
  lg: "10px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  view-tab-active:
    backgroundColor: "{colors.accent-primary}"
    textColor: "{colors.accent-on-primary}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  view-tab-idle:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  event-capsule:
    backgroundColor: "hsla(258, 68%, 54%, 0.11)"
    textColor: "{colors.text-ink}"
    rounded: "{rounded.md}"
    padding: "7px 11px"
  duration-pill:
    backgroundColor: "{colors.surface-canvas}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.pill}"
    padding: "1px 6px"
---

# Design System: MagicCalendar Inline Calendar System

## Overview

**Creative North Star: "The Swiss Architectural Desk Planner"**

MagicCalendar embeds live calendars inside Obsidian Markdown notes where users read, write, and plan every day. Instead of looking like a foreign third-party widget bolted onto prose, the inline calendar behaves like an architectural ledger set cleanly into the note: calm hairline rules, proportional time geometry, tabular numerals, and translucent full-bordered event capsules that adapt automatically to Obsidian's Light, Dark, and community themes.

Rather than heavy drop shadows, decorative chrome, or thick one-sided left accent stripes on rounded boxes, hierarchy comes from tonal surface steps, typographic scale (an oversized Day Index numeral paired with quiet weekday/month metadata), and a restrained six-tone category palette keyed to a leading circular dot.

**Key Characteristics:**
- Native Obsidian theme inheritance (`--background-primary`, `--background-secondary`, `--background-modifier-border`, `--interactive-accent`) across Light and Dark modes.
- Architectural Day Index rail in Agenda and Timeline views using tabular numerals (`font-variant-numeric: tabular-nums`).
- Full 1px translucent-bordered event capsules with leading 7px color dots and zero one-sided accent bars.
- Three interchangeable layouts (`Agenda`, `Vertical`, `Timeline`) sharing one unified frame, toolbar, and color grammar.

## Colors

The palette is Restrained: neutral chrome inherits directly from Obsidian's active theme while six harmonious HSL series distinguish concurrent events without overwhelming surrounding note prose.

### Primary
- **Theme Accent** (`var(--interactive-accent)`): Reserved strictly for the active view tab, Today indicators (date badge, day numeral highlight, current-time needle), and active drag-and-drop slot targets.
- **Accent Foreground** (`var(--text-on-accent)`): High-contrast label text on active tabs and Today pills.

### Neutral
- **Note Canvas** (`var(--background-primary)`): Main schedule canvas behind Agenda rows, Vertical time slots, and Timeline tracks.
- **Planner Chrome** (`var(--background-secondary)`): Toolbar strip, sticky Day headers, and left time-axis gutter.
- **Hover Wash** (`var(--background-modifier-hover)`): Subtle pointer feedback on inactive controls and shimmer midpoint for loading skeletons.
- **Hairline Rule** (`var(--background-modifier-border)` and 55% `color-mix` subtle variant): Structural framing and hourly/half-hourly grid lines.
- **Ink / Secondary / Quiet** (`var(--text-normal)`, `var(--text-muted)`, `var(--text-faint)`): Three-tier reading hierarchy for titles, timestamps, and empty-day captions.

### Event Series Tones
Six balanced hues — **Accent Violet** (inherits `--accent-h`), **Drafting Cobalt** (`208°`), **Botanical Emerald** (`156°`), **Ochre Amber** (`28°`), **Studio Crimson** (`338°`), and **Mineral Teal** (`186°`) — each rendered as a low-opacity tinted fill (`11%` Light / `14%` Dark), a full `1px` `34–36%` opacity perimeter border, and a full-saturation `7px` leading dot.

### Named Rules
- **The Full-Border Capsule Rule.** Every event container uses a complete `1px` tinted perimeter border plus a leading circular dot; never place a thick one-sided accent bar on a rounded box.
- **The Single Accent Voice Rule.** `--interactive-accent` marks active mode, Today orientation, and active drop targets — never decorative chrome.

## Typography

**Interface Font:** `var(--font-interface)` (inherits Obsidian's active UI sans stack with zero external font loading).

**Character:** Precision-first, tabular, and quiet. Numeric alignment carries the schedule's rhythm so hours, durations, and date ranges scan vertically without jitter.

### Hierarchy
- **Day Index** (`700`, `1.3rem`, `1.05`, `-0.025em`): Left-rail day numeral in Agenda view (`1.05rem` muted on clear days); `1.0rem` in Timeline sticky column.
- **Toolbar Title** (`650`, `0.9rem`, `1.4`, `-0.015em`): Compact date range heading in the top bar.
- **Event Title** (`550–600`, `0.84rem` Agenda / `0.75rem` Grid): Primary event summary; truncates cleanly with ellipsis or two-line clamp in tall vertical blocks.
- **Time Label** (`500`, `0.76rem`, tabular numerals): `HH:MM – HH:MM` intervals and `All day` tags.
- **Grid Tick / Metadata** (`500`, `0.7rem`, tabular numerals): Hourly axis labels, weekday/month labels, event count, and duration pills.

### Named Rules
- **The Tabular Numerals Rule.** Every clock time, date numeral, hour label, duration badge, and event counter uses `font-variant-numeric: tabular-nums`.

## Layout

- **Outer Frame:** Full note width (`width: 100%`), `14px 0` vertical margin, `1px` perimeter hairline, `10px` radius, `overflow: hidden`.
- **Toolbar:** Single 44px minimum-height horizontal flex bar (`8px 14px` padding) with date range + event count on the left and segmented mode switcher + 28×28px refresh icon button on the right.
- **Agenda Ledger:** Two-column CSS Grid (`84px minmax(0, 1fr)`) per day (`12px 16px` padding). Each event row uses a 4-track grid (`dot · max-content time (min 112px) · fluid title · duration pill`). Collapses cleanly under `520px` width to a stacked day header and hides duration pills so titles stay readable in narrow split panes.
- **Vertical Grid:** CSS Grid (`58px repeat(days, minmax(col-min, 1fr))`) with 4 interactive slot-scale presets (`52px` / `76px` default / `104px` / `140px` per hour, scaling both row height and column min-width via toolbar `−` / `+` buttons), auto-trimmed visible hours fitted tightly around actual events (`earliest - 1h` to `latest + 1h`, falling back to `08:00–19:00` when empty, or honoring explicit `hours: HH-HH`), and side-by-side overlap lanes.
- **Compact Timeline:** CSS Grid (`96px minmax(track, 1fr)`) with sticky day rail, 4 interactive slot-width presets (`44px` / `72px` default / `108px` / `148px` per 30-min slot via toolbar `−` / `+` buttons), auto-fitted event pills (`width: max-content` clamped at the next event's start so short 30-min titles stay readable without overlapping neighbors), full-width sticky-label all-day banners, and horizontal scroll with thin themed scrollbars.

## Elevation & Depth

This system is **flat and tonal**. Depth comes from surface stepping (`--background-secondary` chrome against `--background-primary` canvas), `1px` hairline borders, and subtle tinted hover washes rather than drop shadows. No card or event block casts an ambient shadow at rest.

### Named Rules
- **The Flat-By-Default Rule.** Declare boundary once with a `1px` hairline border; reserve highlights for interactive hover, drag-over drop targets (`inset 0 0 0 1px`), and keyboard `:focus-visible` outlines.

## Shapes

- **Outer Calendar Frame:** Gently rounded rectangle (`10px` radius).
- **View Switcher Shell & Event Capsules:** Crisp medium radius (`7px` outer switcher/event blocks, `6px` timeline pills, `5px` inner tab buttons and all-day chips).
- **Status Pills, Today Badges & Dots:** True pills (`999px`) and circular `7px` event dots (`50%`).

## Components

### Segmented View Switcher
Compact toolbar switcher (`Agenda` / `Vertical` / `Timeline`) rendered as an ARIA `tablist` inside a `1px`-bordered `7px` frame.
- **Active tab:** `--interactive-accent` fill, `--text-on-accent` bold text, `5px` radius, `4px 10px` padding.
- **Idle tab:** Transparent fill, `--text-muted` text, subtle `--background-modifier-hover` on hover, `2px` focus ring on `:focus-visible`.

### Refresh Icon Button
`28×28px` ghost icon button using Obsidian's Lucide `refresh-cw` icon; reveals a `1px` border and hover tint on pointer hover, spins continuously (`0.9s linear`) and disables while fetching.

### Event Capsule (Agenda Row / Vertical Block / Timeline Pill)
Tonal category container with `1px` colored perimeter border, translucent tint fill, leading `7px` color dot, and tabular time metadata.
- **Interactive states:** Brightens fill slightly on hover (`140ms ease`); Vertical blocks and Timeline pills support HTML5 drag-and-drop (`cursor: grab` / `grabbing`, `0.35` opacity while dragging) onto half-hour drop slots that highlight with an accent inset ring.

### Current-Time Needle
`1.5px` `--interactive-accent` hairline with a `7px` leading anchor dot rendered across today's column (Vertical) or vertical hairline across today's row (Timeline) when the current time sits within the visible hour window.

### Loading Skeleton & Empty/Error States
Three-row shimmering ledger skeleton (`1.4s ease-in-out`) matching the Agenda column proportions during initial fetch; centered title + guidance detail box for disconnected providers, syntax errors, and empty ranges.

## Do's and Don'ts

### Do:
- **Do** derive all neutral surfaces, borders, text, and focus rings from Obsidian CSS variables so Light, Dark, and community themes work seamlessly.
- **Do** render every event capsule with a complete `1px` tinted border and a leading color dot.
- **Do** use CSS Grid (`div`-based boards) instead of Markdown `<table>` elements for Timeline and Vertical grids so Obsidian's note table styles never leak in.
- **Do** keep tabular numerals on every time, date numeral, duration badge, and hour axis tick.

### Don't:
- **Don't** put a thick one-sided colored border (`border-left: 3px solid ...`) on rounded event boxes.
- **Don't** hardcode fixed dark/light hex surfaces or forced 24-hour (`00:00–24:00`) empty time grids.
- **Don't** rely on un-scoped bare `button` rules that let Obsidian's default `box-shadow` and elevation styles bleed into toolbar controls.
- **Don't** add decorative drop shadows, gradients, or external web-font requests inside embedded note views.
