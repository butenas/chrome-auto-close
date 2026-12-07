# Auto Close Tabs

> **Experimental.** This is a personal project and has not been independently
> audited. I reviewed the code by hand and it does what it says, but it closes
> tabs for good, so read the notes below before you rely on it.

A Chrome extension (Manifest V3) that closes tabs you have not used for a set
amount of time, like Arc's tab auto-archive. It can also be switched to close
only tabs Chrome has suspended (discarded) to save memory. Requires Chrome 121
or newer.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Settings

Open the options page (right-click the toolbar icon, then **Options**):

- **Enable automatic closing** (on by default)
- **Close**: which tabs to close (default **Inactive tabs**)
  - **Inactive tabs (like Arc)**: any tab not active for the set time, whether
    or not Chrome has suspended it.
  - **Suspended tabs only**: tabs that have stayed suspended for the set time.
- **Close after**: 1, 2, 4, 8, 12, 24, 36 or 48 hours (default 24)
- **Never close pinned tabs, tabs in groups** (on by default): pinned tabs and
  tabs that belong to a tab group are kept, even when suspended.

## Closing is permanent

Tabs are closed without a confirmation prompt, and the extension cannot undo a
close. A closed tab can be reopened with Cmd+Shift+T (Ctrl+Shift+T on Windows
and Linux) or from Chrome's History, but unsaved form data is lost.

## Privacy and permissions

- It collects no personal data and makes no network requests.
- It asks for two permissions only:
  - `alarms`: runs the periodic check.
  - `storage`: saves your settings.
- It does not ask for the `tabs` permission or access to any website, so it
  cannot read tab URLs or titles, and it cannot read or change page content.
- It asks Chrome for no extra permission when it closes a tab.
- Settings are saved with Chrome's sync storage, so they follow your Chrome
  profile if you are signed in.

## How it works

- **Inactive mode** uses Chrome's own `tab.lastAccessed` (when the tab was last
  active), so nothing is tracked by the extension and it works across browser
  restarts. The tab currently visible in any window and tabs playing audio are
  never closed.
- **Suspended mode**: a tab's timer starts when Chrome discards it and is
  cleared when the tab is reactivated or closed. Tabs already discarded at
  install time, or restored as discarded after a browser restart, start their
  timer when first seen.
- A check runs every 5 minutes and whenever a setting changes, so a tab can
  close up to about 5 minutes after the threshold.
- After Chrome starts or the extension is updated, nothing is closed for
  5 minutes. This gives Chrome time to finish restoring tabs, including their
  pinned and group state.

## Testing

Step-by-step instructions for running and testing the extension are in
[RUN_AND_TEST.txt](RUN_AND_TEST.txt).

## Files

- `manifest.json` - extension manifest
- `background.js` - service worker with the closing logic
- `options.html`, `options.js` - settings page
- `icons/` - placeholder icons
- `RUN_AND_TEST.txt` - run and test guide
