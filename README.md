# SlumberTab — Intelligent Idle Tab Auto-Suspender

> Tucks idle tabs into a native low-memory nap while shielding unsaved forms, pinned apps, and active reference tabs.

**Manifest V3 (`v1.0.0`)** · Local-First · Zero Login · Zero Tracking

![SlumberTab Preview](docs/preview.png)

## What It Can Do (Screenshots)

| 1. Active Tab Monitor | 2. Whitelist & Shields |
| :---: | :---: |
| ![1. Active Tab Monitor](docs/01-overview.png)<br>_Displays active tabs, auto-sleep status, and quick controls._ | ![2. Whitelist & Shields](docs/02-action.png)<br>_Domain chips added alongside pinned/form protection toggles._ |

| 3. Dark Mode & Snoozed Tabs | 4. Wake All Recovery |
| :---: | :---: |
| ![3. Dark Mode & Snoozed Tabs](docs/03-controls.png)<br>_Snoozed background tabs counter in dark theme._ | ![4. Wake All Recovery](docs/04-result.png)<br>_Wakes all snoozed tabs cleanly back to normal state._ |

## Overview
Tucks idle tabs into a native low-memory nap while shielding unsaved forms, pinned tabs, and audio. Built using `Toolbar Action Popup, Content Script Page Integration, Background Service Worker` with `chrome.storage.local` persistence and zero external dependencies.

## Features
- Native `chrome.tabs.discard()` engine preserving tab history safely
- Form-Dirty Guardian preventing loss of unsaved typing in inputs/textareas (auto-clears on submit/reset/empty/navigation)
- Separate Pinned and Audible tab protection shields + configurable auto-tighten threshold
- Live Awake Tabs inspector with protection badges and 1-click per-tab snooze
- Revisit-Frequency 2.5x grace period for active reference tabs
- Hostname/wildcard domain whitelist, Snooze Others, Wake All, Reset controls, and JSON backup

## Reset & Data Controls
Dedicated recovery and reset actions are built into the UI so you can clear state cleanly at any point:

- `Reset`
- `Clear`
- `Reset Defaults`

## Keyboard Shortcuts
- `Alt+Shift+Z` — Snooze current tab
- `Alt+Shift+W` — Wake all sleeping tabs in window

_Shortcuts can be customized anytime at `chrome://extensions/shortcuts`._

## Permissions & Privacy
**Permissions declared in `manifest.json`:** `tabs, storage, alarms, scripting`

- **`tabs`**: Reads/manages open browser tabs, URLs, or titles only when performing user-initiated tab actions.
- **`storage`**: Persists user preferences, rules, and local data inside `chrome.storage` without external servers.
- **`alarms`**: Schedules periodic background timers and non-blocking reminders cleanly under Manifest V3.
- **`scripting`**: Injects local styles or reader/helper scripts into pages when requested.

- **Host access (`<all_urls>`)**: Used solely for local DOM integration without sending page data off-device.

All data stays inside your browser profile. See [PRIVACY.md](PRIVACY.md).

## Install Locally (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/parthwagh9999/slumbertab.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `slumbertab` folder.

## Project Structure
```text
slumbertab/
.gitignore
LICENSE.md
PRIVACY.md
README.md
background.js
manifest.json
content/
  form_guard.js
docs/
  preview.png
  01-overview.png
  02-action.png
  03-controls.png
  04-result.png
icons/
  icon128.png
  icon16.png
  icon48.png
popup/
  popup.css
  popup.html
  popup.js
```

## License
Source-Available for **Personal, Non-Commercial Use Only**. See [LICENSE.md](LICENSE.md).
