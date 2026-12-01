const DEFAULT_SETTINGS = {
  enabled: true,
  hours: 24,
  skipPinned: true,
  mode: 'inactive',
};

// Whole-hour choices offered in the "Close after" dropdown.
const HOUR_CHOICES = [1, 2, 4, 8, 12, 24, 36, 48];

const MODE_TEXT = {
  inactive: {
    mode: 'Tabs you have not looked at for the set time are closed, suspended or not.',
    hours: "Tabs you haven't opened or looked at for this long are closed without asking. A close cannot be undone.",
  },
  suspended: {
    mode: 'Only tabs Chrome has suspended are closed.',
    hours: 'Suspended tabs are closed without asking after being suspended this long. A close cannot be undone.',
  },
};

const enabledEl = document.getElementById('enabled');
const modeEl = document.getElementById('mode');
const modeDescEl = document.getElementById('modeDesc');
const hoursEl = document.getElementById('hours');
const hoursDescEl = document.getElementById('hoursDesc');
const skipPinnedEl = document.getElementById('skipPinned');
const statusEl = document.getElementById('status');

let statusTimer;
function showStatus(text) {
  statusEl.textContent = text;
  statusEl.classList.remove('error');
  statusEl.classList.add('visible');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => statusEl.classList.remove('visible'), 1800);
}

function renderModeText() {
  const text = MODE_TEXT[modeEl.value] || MODE_TEXT.inactive;
  modeDescEl.textContent = text.mode;
  hoursDescEl.textContent = text.hours;
}

// Fill the dropdown with the whole-hour choices and select the current value.
// A stored value that is not in the list (for example a short test value set
// from the service worker console) is kept as an extra "custom" entry, so the
// page shows what is really in effect. Picking a listed value replaces it.
function fillHours(current) {
  const values = HOUR_CHOICES.includes(current) ? HOUR_CHOICES : [current, ...HOUR_CHOICES];
  hoursEl.replaceChildren(
    ...values.map((value) => {
      const option = document.createElement('option');
      option.value = String(value);
      if (HOUR_CHOICES.includes(value)) {
        option.textContent = value === 1 ? '1 hour' : `${value} hours`;
      } else {
        option.textContent = `${value} hours (custom)`;
      }
      return option;
    })
  );
  hoursEl.value = String(current);
}

async function load() {
  const settings = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const hours = Number(settings.hours);
  enabledEl.checked = Boolean(settings.enabled);
  modeEl.value = settings.mode === 'suspended' ? 'suspended' : 'inactive';
  fillHours(Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SETTINGS.hours);
  skipPinnedEl.checked = Boolean(settings.skipPinned);
  renderModeText();
}

async function save() {
  await chrome.storage.sync.set({
    enabled: enabledEl.checked,
    mode: modeEl.value,
    hours: Number(hoursEl.value),
    skipPinned: skipPinnedEl.checked,
  });
  showStatus('Saved');
}

enabledEl.addEventListener('change', save);
skipPinnedEl.addEventListener('change', save);
hoursEl.addEventListener('change', save);
modeEl.addEventListener('change', () => {
  renderModeText();
  save();
});

load();
