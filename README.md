# MagicCalendar

Local-first Obsidian plugin that detects calendar events in your Markdown notes as you type, lets you edit and sync them in one click, and embeds interactive calendar views directly inside any note — with zero third-party relay servers.

**Supported calendar providers:**
- **Apple iCloud Calendar** (official CalDAV + App-Specific Password)
- **Google Calendar** (Bring-Your-Own OAuth 2.0 + PKCE)
- **Any CalDAV server** (Fastmail, Nextcloud, Radicale, Synology, and more)

---

## Features

### Natural-language event recognition
Write naturally in your notes — MagicCalendar highlights detected **event titles** and **dates/times** inline without shifting text layout. It supports multiple events per note, split dates & times, all-day events, and open Obsidian tasks (`- [ ]`), while automatically ignoring past-tense logs, completed tasks (`- [x]`), YAML frontmatter, and code blocks. Hover any highlighted title to edit it and sync in one click.

<p align="center">
  <img width="800" alt="Natural-language event detection, inline title editing, and one-click sync" src="https://raw.githubusercontent.com/Vaccarini-Lorenzo/MagicCalendar/main/materials/MagicCalendarNLPDemo.gif">
</p>

### Interactive inline calendar views
Embed live calendars inside any note using a `magic-calendar` code block (with full backward compatibility for legacy `` `<magic>` `` syntax). Switch seamlessly between **Agenda**, **Vertical**, and **Compact Timeline** layouts, adjust slot density with zoom controls, and **drag & drop** events directly to reschedule them on your calendar.

<p align="center">
  <img width="800" alt="Inline calendar Agenda, Vertical, Timeline views with zoom and drag-and-drop rescheduling" src="https://raw.githubusercontent.com/Vaccarini-Lorenzo/MagicCalendar/main/materials/InlineEventViewDemo.gif">
</p>

**Code block syntax:**
````markdown
```magic-calendar
from: today
to: +6d
view: agenda
hours: 8-20
```
````
- `from` / `to`: ISO dates (`2026-05-12`) or relative offsets (`today`, `tomorrow`, `-1d`, `+6d`)
- `view`: `agenda`, `vertical`, or `timeline` *(optional — falls back to your default layout)*
- `hours`: visible hour window such as `8-20` *(optional — auto-trims around your events)*

### Fine-tuned detection & banned patterns
Choose between **Strict**, **Balanced**, and **Relaxed** detection sensitivity, optionally set a custom delimiter symbol to force title recognition, or ban recurring phrases so they are suppressed immediately across your notes.

<p align="center">
  <img width="800" alt="MagicCalendar settings with sensitivity, custom delimiters, and banned pattern chips" src="https://raw.githubusercontent.com/Vaccarini-Lorenzo/MagicCalendar/main/materials/MagicCalendarNLPBanDemo.gif">
</p>

### Private, direct calendar connection
Connect directly to **Apple iCloud**, **Google Calendar**, or any **CalDAV** server straight from the ribbon icon or Command Palette (`MagicCalendar: Open calendar connection`). All credentials stay locally on your device inside Obsidian's OS-backed `SecretStorage`.

<p align="center">
  <img width="800" alt="Connecting a calendar provider in MagicCalendar v2" src="https://raw.githubusercontent.com/Vaccarini-Lorenzo/MagicCalendar/main/materials/ConnectCalendarDemo.gif">
</p>

---

## Getting started

### Requirements
- **Obsidian `1.11.4+`** (for native `SecretStorage` credential management)

### Installation
- **Community Plugins**: Open Obsidian Settings → Community Plugins → Browse and search for **MagicCalendar**.
- **Manual installation**:
  1. Download `magic-calendar.zip` from the [latest release](https://github.com/Vaccarini-Lorenzo/MagicCalendar/releases/latest).
  2. Unzip and copy the `magic-calendar` folder into `<your-vault>/.obsidian/plugins/`.
  3. Reload Obsidian and enable **MagicCalendar** in Settings → Community Plugins.

### Connecting a calendar
Click the **MagicCalendar** calendar icon in the left ribbon (or run `MagicCalendar: Open calendar connection` from the Command Palette):

- **Apple iCloud**: Generate an App-Specific Password at [appleid.apple.com](https://appleid.apple.com) and sign in with your Apple ID email. MagicCalendar connects directly to `https://caldav.icloud.com`.
- **CalDAV (Fastmail, Nextcloud, Radicale, etc.)**: Enter your CalDAV server URL, username, and password / app password.
- **Google Calendar**: Create a Desktop OAuth 2.0 client in [Google Cloud Console](https://console.cloud.google.com/apis/credentials), enable the Google Calendar API, and paste your Client ID and Client Secret into MagicCalendar. Sign-in completes locally over loopback PKCE with no external relay server and no 100-user cap.

---

## How it works

### Local NLP pipeline
MagicCalendar runs entirely offline on top of `chrono-node` (temporal parsing) and `compromise` (lightweight linguistic analysis). Each Markdown line is filtered for frontmatter, code blocks, completed tasks, past-tense notes, and negations before extracting clean event titles and date/time ranges.

### Privacy & local storage
- **Zero proxy servers or telemetry**: All calendar requests go directly from Obsidian to Apple iCloud, Google, or your CalDAV server.
- **Native credential storage**: Passwords and OAuth tokens are stored exclusively in Obsidian's OS-backed `SecretStorage` (Keychain on macOS, Credential Manager on Windows, Secret Service on Linux) — never in plain-text plugin settings.

---

## What's new?

### v.2.0.0
Complete modernization of MagicCalendar — faster, lighter, more private, and rebuilt from the ground up for modern Obsidian:

- **Rebuilt Authentication & Generic CalDAV (BYO Auth)**
  - **Apple iCloud Calendar** now connects via official CalDAV with an App-Specific Password (replacing the legacy `iCloud.js` integration).
  - Added **generic CalDAV** support (Nextcloud, Fastmail, Radicale, Synology, and more).
  - **Google Calendar** now uses Bring-Your-Own OAuth 2.0 + PKCE — no third-party relay servers and no 100-user app cap.
  - All credentials are stored natively in Obsidian's OS-backed `SecretStorage` (requires Obsidian `1.11.4+`), with zero external telemetry or proxy servers.
- **Smarter Local NLP Event Recognition**
  - Replaced hardcoded noun/name lists with a grammar-driven local pipeline (`chrono-node` + `compromise`) that understands everyday phrasing, contractions, split dates & times, all-day events, and open Obsidian tasks (`- [ ]`).
  - Automatically ignores past-tense logs, negations/uncertain phrasing, completed tasks (`- [x]`), YAML frontmatter, and code blocks.
  - Supports **multiple events per note**, inline title editing inside the hover popover before syncing, and a new **Detection sensitivity** setting (`Strict`, `Balanced`, `Relaxed`).
- **Redesigned Inline Calendar Views & UI**
  - Introduced a clean ```` ```magic-calendar ```` code block supporting relative dates (`today`, `+6d`) and **3 switchable layouts**: **Agenda**, **Vertical**, and **Compact Timeline** (with auto-trimmed hours instead of 24 empty columns), while keeping backward compatibility with `` `<magic>` ``.
  - Improved drag-and-drop rescheduling, interactive grid zoom, and a refreshed UI built on Obsidian's native Light/Dark theme tokens across embedded calendars, editor highlights, modals, and settings.
- **Performance, Security & Reliability**
  - Modernized all dependencies (`0` npm vulnerabilities) and cut the plugin bundle from **~17 MB down to ~493 KB**.
  - Replaced Node filesystem/private API workarounds with Obsidian's native `vault.adapter` and added Command Palette actions plus a Debug Mode toggle.

### v.1.1.6
- Major project refactor
- Google Calendar integration
- Inline event view features development

### v.1.1.3
- Inline event view beta
- Bugfix: non-editable widget bug
- NLP module improvements: fine-tuning

### v.1.1.2
- Implement internal counter to keep track of the number of cumulative synchronizations
- Community review adjustments

### v.1.1.1
- Bugfix: date parsing

### v.1.1.0
- No need for a CORS proxy anymore
- NLP module improvements: entity-related attributes identification, event purpose recognition, bugfix for entity overlap
