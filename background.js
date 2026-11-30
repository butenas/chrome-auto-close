// Auto Close Suspended Tabs - background service worker (MV3).
//
// "Suspended" tabs are tabs Chrome has discarded to save memory
// (tab.discarded === true). We record when each tab became discarded and
// close it once it has stayed discarded longer than the configured threshold.
//
// The service worker can be terminated at any time, so all state lives in
// chrome.storage and every operation re-reads it.

const ALARM_NAME = 'sweep';
const SWEEP_PERIOD_MINUTES = 5;
const STATE_KEY = 'discardedAt'; // { [tabId]: timestampMs } in storage.local

const DEFAULT_SETTINGS = {
  enabled: true,
  hours: 24,
  skipPinned: true,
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

/**
 * Reconcile our records with the real set of discarded tabs, then close the
 * ones that have been discarded for longer than the threshold.
 */
function sweep() {
  return enqueue(async () => {
    const now = Date.now();
    const settings = await getSettings();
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
        if (settings.skipPinned && tab.pinned) continue;

        // Re-verify right before closing so a tab the user just
        // reactivated (or pinned) is never closed.
        const fresh = await tabExists(tab.id);
        if (!fresh || !fresh.discarded) {
          delete next[tab.id];
          continue;
        }
        if (settings.skipPinned && fresh.pinned) continue;

        try {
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
  // Start the timer for tabs that are already discarded.
  await sweep();
});

chrome.runtime.onStartup.addListener(async () => {
  // Tab IDs are not stable across browser restarts, so old records are
  // meaningless. Start fresh; restored discarded tabs get a new timer.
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
