# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Obsidian knowledge workers, writers, students, and engineers who plan their days inside Markdown notes (daily notes, project notes, meeting notes) and keep their schedule in Apple iCloud, Google Calendar, or self-hosted CalDAV servers. (Inferred from repo and user brief — user opted to skip interactive init.)

## Product Purpose
MagicCalendar brings a user's live external calendars directly into Obsidian notes without leaving their writing flow: detecting natural-language events in prose for one-click sync and embedding interactive inline calendar views (Agenda, Vertical day columns, and Compact Timeline) right inside Markdown notes with drag-and-drop rescheduling.

## Positioning
Zero-server, privacy-first Obsidian calendar integration: credentials stay in Obsidian's native OS keychain (`SecretStorage`), calendar sync talks directly to Google Calendar or CalDAV (including Apple iCloud), and inline note embeds render live schedules natively inside Obsidian's theme without iframes or external cloud proxies.

## Operating Context
Runs inside Obsidian desktop (Electron/Chromium, Light and Dark themes, community themes, narrow side-by-side split panes as well as full reading width). Inline calendars live inside Markdown notes via fenced ```` ```magic-calendar ```` code blocks or legacy `` `<magic> from:... to:...` `` inline tags and sit directly alongside prose, headings, task lists, and callouts.

## Capabilities and Constraints
- Supports Google Calendar (BYO OAuth 2.0 + PKCE), Apple iCloud (CalDAV), and generic CalDAV servers.
- Inline calendar view modes: `agenda` (chronological day list), `vertical` (days as columns over auto-trimmed hours), and `timeline` (compact horizontal strip over auto-trimmed hours), plus toolbar switching and manual refresh.
- Supports drag-and-drop rescheduling of timed events in Vertical and Timeline views, persisting changes directly to the calendar provider and refreshing views.
- Must inherit and harmonize with Obsidian's Light and Dark CSS variables (`--background-primary`, `--background-secondary`, `--background-modifier-border`, `--text-normal`, `--text-muted`, `--interactive-accent`, etc.) while keeping its own clear visual craft.
- No external font CDN calls or external network dependencies for UI chrome; self-contained inside Obsidian's `styles.css` and `main.js`.
- Source files kept clean, modular, and under 300 lines.

## Evidence on Hand
- Real live Obsidian 1.15.1 E2E test harness in `scripts/e2e/` rendering both Reading View and Live Preview against a live mock CalDAV server, plus Google Calendar auth configured in the user's vault.
- Existing inline view implementation in `src/plugin/calendarView.ts`, `src/plugin/views/agendaViewRenderer.ts`, `src/plugin/views/verticalViewRenderer.ts`, `src/plugin/views/timelineViewRenderer.ts`, and `styles.css`.

## Product Principles
- Earn your place inside a Markdown note: an embedded calendar should read like a quiet, high-craft instrument inside the page, never a clunky foreign widget bolted on top.
- Density with air: show schedule structure, overlaps, all-day spans, and "now / today" orientation at a glance without cluttering the user's note.
- Direct manipulation without friction: switching layouts, refreshing, scanning time slots, and dragging events to reschedule should feel immediate, tactile, and reversible.
- Theme-native durability: crisp contrast, legible typography, and restrained state color in both Obsidian Light and Dark modes at narrow split widths and wide panes alike.

## Accessibility & Inclusion
Keyboard-focusable toolbar controls with visible focus rings, accessible `aria-label` / `aria-pressed` states, tabular numerals for times, and ≥4.5:1 contrast for event labels and timestamps in both Light and Dark themes.
