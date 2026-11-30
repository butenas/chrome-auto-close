const DEFAULT_SETTINGS = {
  enabled: true,
  hours: 24,
  skipPinned: true,
};

const enabledEl = document.getElementById('enabled');
const hoursEl = document.getElementById('hours');
const skipPinnedEl = document.getElementById('skipPinned');
const statusEl = document.getElementById('status');

let statusTimer;
function showStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
  statusEl.classList.add('visible');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => statusEl.classList.remove('visible'), 1800);
}

async function load() {
  const settings = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  enabledEl.checked = Boolean(settings.enabled);
  hoursEl.value = settings.hours;
  skipPinnedEl.checked = Boolean(settings.skipPinned);
}

async function save() {
  const hours = Number(hoursEl.value);
  if (!Number.isFinite(hours) || hours <= 0) {
    showStatus('Hours must be a positive number', true);
    return;
  }
  await chrome.storage.sync.set({
    enabled: enabledEl.checked,
    hours,
    skipPinned: skipPinnedEl.checked,
  });
  showStatus('Saved');
}

enabledEl.addEventListener('change', save);
skipPinnedEl.addEventListener('change', save);
hoursEl.addEventListener('change', save);

load();
