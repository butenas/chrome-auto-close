// Auto Close Tabs - background service worker (MV3).
//
// Two modes:
//  - "inactive" (default, like Arc): close any tab that has not been active
//    for longer than the threshold, based on Chrome's tab.lastAccessed.
//  - "suspended": close tabs Chrome has discarded (tab.discarded === true)
//    once they have stayed discarded longer than the threshold. We record when
//    each tab became discarded.
//
// The service worker can be terminated at any time, so all state lives in
// chrome.storage and every operation re-reads it.

const ALARM_NAME = 'sweep';
const SWEEP_PERIOD_MINUTES = 5;
const STATE_KEY = 'discardedAt'; // { [tabId]: timestampMs } in storage.local

// After startup or an update, Chrome may still be restoring tabs, and their
// pinned and group state may not be complete yet. Don't close anything until
// this time has passed.
const GRACE_KEY = 'graceUntil';
const STARTUP_GRACE_MS = 5 * 60 * 1000;

async function startGrace() {
  await chrome.storage.local.set({ [GRACE_KEY]: Date.now() + STARTUP_GRACE_MS });
}

async function inGrace(now) {
  const stored = await chrome.storage.local.get({ [GRACE_KEY]: 0 });
  return now < stored[GRACE_KEY];
}

const DEFAULT_SETTINGS = {
  enabled: true,
  hours: 24,
  skipPinned: true,
  mode: 'inactive', // 'inactive' | 'suspended'
};

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const hours = Number(stored.hours);
  return {
    enabled: Boolean(stored.enabled),
    hours: Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SETTINGS.hours,
    skipPinned: Boolean(stored.skipPinned),
    mode: stored.mode === 'suspended' ? 'suspended' : 'inactive',
  };
}

async function getState() {
  const stored = await chrome.storage.local.get({ [STATE_KEY]: {} });
  return stored[STATE_KEY] || {};
}

async function setState(state) {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

// Serialize all read-modify-write operations on the state so concurrent
// events can't clobber each other.
let queue = Promise.resolve();
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch((err) => console.error('[auto-close] task failed', err));
  return run;
}

// ---------------------------------------------------------------------------
// Core logic
// ---------------------------------------------------------------------------

function tabExists(tabId) {
  return chrome.tabs.get(tabId).then(
    (tab) => tab,
    () => null
  );
}

// chrome.tabGroups.TAB_GROUP_ID_NONE, hardcoded to avoid needing the
// tabGroups permission. Tabs in a group have groupId !== -1.
const TAB_GROUP_ID_NONE = -1;

function isGrouped(tab) {
  return typeof tab.groupId === 'number' && tab.groupId !== TAB_GROUP_ID_NONE;
}

/**
 * Pinned tabs and tabs in a tab group are kept when "Never close pinned tabs,
 * tabs in groups" is on. Applies in both modes.
 */
function isProtected(tab, settings) {
  return settings.skipPinned && (Boolean(tab.pinned) || isGrouped(tab));
}

/**
 * Inactive mode: close tabs that haven't been active for longer than the
 * threshold. Chrome tracks tab.lastAccessed itself, so no state is needed.
 */
function isInactiveCandidate(tab, settings, now, thresholdMs) {
  if (tab.active) return false; // visible in some window
  if (tab.audible) return false;
  if (isProtected(tab, settings)) return false;
  if (typeof tab.lastAccessed !== 'number') return false;
  return now - tab.lastAccessed >= thresholdMs;
}

async function sweepInactive(settings, now) {
  // Discard-tracking records are irrelevant in this mode.
  await setState({});
  if (!settings.enabled) return;

  const thresholdMs = settings.hours * 60 * 60 * 1000;
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!isInactiveCandidate(tab, settings, now, thresholdMs)) continue;

    // Re-verify right before closing so a tab the user just switched to
    // (or pinned) is never closed.
    const fresh = await tabExists(tab.id);
    if (!fresh || !isInactiveCandidate(fresh, settings, Date.now(), thresholdMs)) {
      continue;
    }

    try {
      console.log('[auto-close] closing inactive tab', tab.id, {
        idleMinutes: Math.round((Date.now() - fresh.lastAccessed) / 60000),
        pinned: fresh.pinned,
        groupId: fresh.groupId,
        audible: fresh.audible,
        active: fresh.active,
      });
      await chrome.tabs.remove(tab.id); // no confirmation prompt
    } catch (err) {
      console.warn('[auto-close] failed to close tab', tab.id, err);
    }
  }
}

/**
 * Reconcile our records with the real set of discarded tabs, then close the
 * ones that have been discarded for longer than the threshold.
 */
function sweep() {
  return enqueue(async () => {
    const now = Date.now();
    const settings = await getSettings();

    if (await inGrace(now)) {
      console.log('[auto-close] startup grace period, not closing yet');
      return;
    }

    if (settings.mode === 'inactive') {
      await sweepInactive(settings, now);
      return;
    }

    const previous = await getState();

    // Reconcile: the source of truth is the set of currently discarded tabs.
    // Unknown ones start their timer now; tabs that are no longer discarded
    // (or no longer exist) are dropped.
    const discardedTabs = await chrome.tabs.query({ discarded: true });
    const next = {};
    for (const tab of discardedTabs) {
      next[tab.id] = previous[tab.id] ?? now;
    }

    if (settings.enabled) {
      const thresholdMs = settings.hours * 60 * 60 * 1000;
      for (const tab of discardedTabs) {
        if (now - next[tab.id] < thresholdMs) continue;
        if (isProtected(tab, settings)) continue;

        // Re-verify right before closing so a tab the user just
        // reactivated (or pinned) is never closed.
        const fresh = await tabExists(tab.id);
        if (!fresh || !fresh.discarded) {
          delete next[tab.id];
          continue;
        }
        if (isProtected(fresh, settings)) continue;

        try {
          console.log('[auto-close] closing suspended tab', tab.id, {
            pinned: fresh.pinned,
            groupId: fresh.groupId,
            discarded: fresh.discarded,
          });
          await chrome.tabs.remove(tab.id); // no confirmation prompt
          delete next[tab.id];
        } catch (err) {
          console.warn('[auto-close] failed to close tab', tab.id, err);
        }
      }
    }

    await setState(next);
  });
}

function recordDiscarded(tabId) {
  return enqueue(async () => {
    const state = await getState();
    if (state[tabId] == null) {
      state[tabId] = Date.now();
      await setState(state);
    }
  });
}

function clearTab(tabId) {
  return enqueue(async () => {
    const state = await getState();
    if (tabId in state) {
      delete state[tabId];
      await setState(state);
    }
  });
}

function replaceTab(addedTabId, removedTabId) {
  return enqueue(async () => {
    const state = await getState();
    if (removedTabId in state) {
      state[addedTabId] = state[removedTabId];
      delete state[removedTabId];
      await setState(state);
    }
  });
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    await chrome.alarms.create(ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: SWEEP_PERIOD_MINUTES,
    });
  }
}

// ---------------------------------------------------------------------------
// Event listeners (must be registered synchronously at top level)
// ---------------------------------------------------------------------------

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.discarded === true) {
    recordDiscarded(tabId);
  } else if (changeInfo.discarded === false) {
    clearTab(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTab(tabId);
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  replaceTab(addedTabId, removedTabId);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) sweep();
});

chrome.runtime.onInstalled.addListener(async () => {
  // Seed defaults without overwriting anything the user already set.
  const current = await chrome.storage.sync.get(null);
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in current)) missing[key] = value;
  }
  if (Object.keys(missing).length) await chrome.storage.sync.set(missing);

  await ensureAlarm();
  await startGrace();
  // Start the timer for tabs that are already discarded.
  await sweep();
});

chrome.runtime.onStartup.addListener(async () => {
  // Tab IDs are not stable across browser restarts, so old records are
  // meaningless. Start fresh; restored discarded tabs get a new timer.
  await startGrace();
  await enqueue(() => setState({}));
  await ensureAlarm();
  await sweep();
});

// Apply settings changes right away.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') sweep();
});

// Make sure the alarm exists whenever the worker starts (e.g. after update).
ensureAlarm();
