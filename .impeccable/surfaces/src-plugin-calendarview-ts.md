---
version: 1
slug: "src-plugin-calendarview-ts"
primary_target: "src/plugin/calendarView.ts"
related_targets: ["src/plugin/views/agendaViewRenderer.ts","src/plugin/views/verticalViewRenderer.ts","src/plugin/views/timelineViewRenderer.ts","styles.css"]
---

# Surface Brief: Inline Calendar View (`src/plugin/calendarView.ts`)

- **Mode:** Operate
- **Scope:** Embedded inline calendar widget rendered inside Obsidian Markdown notes (Reading View and Live Preview) via fenced ```` ```magic-calendar ```` code blocks and legacy `` `<magic> from:... to:...` `` syntax, covering toolbar, Agenda, Vertical day-column grid, Compact Timeline, loading/empty/disconnected/error states, and drag-and-drop rescheduling.
- **Audience & Task:** Obsidian users planning and reviewing their schedule inside a note — scanning what's on today or this week, switching between Agenda / Vertical / Timeline layouts, spotting overlaps and free blocks, refreshing live calendar data, and dragging timed events to reschedule without leaving the note.
- **Constraints:** Runs inside Obsidian's Light and Dark themes (and community themes) at both wide reading panes and narrow split panes; zero external font/network dependencies; all CSS custom properties harmonized with Obsidian theme variables; no one-sided colored accent bars on rounded boxes (Craft Floor ban); modular source files under 300 lines.

## Direction contract

- **THESIS:** An embedded Obsidian calendar that feels like a Swiss architectural desk planner set into the note — crisp tabular time rails, calm hairline structure, and full-bordered luminous event chips — refusing the generic SaaS "grey rounded box with thick left stripe and flat pill tabs" widget default.
- **OWN-WORLD:** Built strictly on Obsidian's native Light/Dark surface hierarchy (`--background-primary`, `--background-secondary`, `--background-modifier-border`) refined with subtle tinted surfaces, hairline dividers, high-contrast tabular numerals (`font-variant-numeric: tabular-nums`), an ink-and-paper Day Index rail in Agenda view (oversized tabular day numeral beside muted weekday/month), a hairline live-time indicator needle with anchor dot in Vertical and Timeline views, full 1px color-tinted bordered event capsules (zero left accent bars) with crisp category dots, and an architectural segmented view switcher + subtle skeleton shimmer on load.
- **STORY:** Within one glance inside their note, the user sees the active date window and event count, immediately recognizes today via the day-index badge and current-time needle, scans their schedule in Agenda (editorial day rows), Vertical (proportional day columns with clean overlap lanes), or Timeline (auto-trimmed horizontal strip), switches views or refreshes in one click, and reschedules timed events via tactile drag-and-drop with clear drop-slot feedback.
- **FIRST VIEWPORT:** A single unified 1px-bordered frame (`border-radius: 10px`) embedded at full note width: a compact 42px top header bar with date-range title + subtle event-count metadata on the left and a crisp underline/segmented 3-mode switcher (`Agenda` / `Vertical` / `Timeline`) + icon refresh button (with spin state while fetching) on the right; directly below sits the active schedule canvas — in Agenda, a two-column architectural ledger (56px fixed Day Index numeral column on the left, structured event rows with tabular time column, category dot, title, and duration pill on the right); in Vertical, a sticky day-header strip + optional compact all-day rail + proportional 48px/hr time canvas with hairline hour rules, half-hour drop slots, live current-time needle, and full-bordered event tiles; in Timeline, a sticky day column + auto-trimmed hour columns with aligned event capsules.
- **FORM:** Swiss Architectural Desk Planner — candidate #4 of 7 grounded operate directions (assigned by concept-seed; degraded roll without challengers; user instructed autonomous execution without interactive prompts), seed:167b05b659822133.
- **FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
