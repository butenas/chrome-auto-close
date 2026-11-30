# Auto Close Suspended Tabs

> **Experimental, far from production.** This is a personal side project. It
> has not been tested in a real Chrome install, has no automated tests, and has
> not been reviewed or hardened. Use it at your own risk. It permanently closes
> tabs with no confirmation and no undo.

A Chrome extension (Manifest V3) that closes tabs Chrome has suspended
(discarded) to save memory, once they have stayed suspended for a set amount of
time. Inspired by Arc's tab auto-archive.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Settings

Open the options page (right-click the toolbar icon, then **Options**):

- **Enable automatic closing** (on by default)
- **Hours** before a suspended tab is closed (default 24; decimals allowed)
- **Never close pinned tabs** (on by default)

## How it works

- A tab's timer starts when Chrome discards it and is cleared when the tab is
  reactivated or closed.
- Tabs already discarded at install time, or restored as discarded after a
  browser restart, start their timer when first seen.
- A check runs every 5 minutes and whenever a setting changes, so a tab can
  close up to about 5 minutes after the threshold.

## Testing

Step-by-step instructions for running and testing the extension are in
[RUN_AND_TEST.txt](RUN_AND_TEST.txt).

## Files

- `manifest.json` - extension manifest
- `background.js` - service worker with the closing logic
- `options.html`, `options.js` - settings page
- `icons/` - placeholder icons
- `RUN_AND_TEST.txt` - run and test guide
