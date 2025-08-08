// options.js
document.addEventListener('DOMContentLoaded', () => {
  const language = document.getElementById('language');
  const holdMs = document.getElementById('holdMs');
  const doubleTapMs = document.getElementById('doubleTapMs');
  const save = document.getElementById('save');
  const status = document.getElementById('status');

  const DEFAULTS = { language: 'pt', holdMs: 500, doubleTapMs: 300 };
  if (chrome && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(DEFAULTS, (res) => {
      language.value = res.language || DEFAULTS.language;
      holdMs.value = res.holdMs || DEFAULTS.holdMs;
      doubleTapMs.value = res.doubleTapMs || DEFAULTS.doubleTapMs;
    });
  }

  save.addEventListener('click', () => {
    const data = {
      language: language.value,
      holdMs: parseInt(holdMs.value, 10) || DEFAULTS.holdMs,
      doubleTapMs: parseInt(doubleTapMs.value, 10) || DEFAULTS.doubleTapMs
    };
    chrome.storage.sync.set(data, () => {
      status.textContent = 'Saved';
      setTimeout(()=> status.textContent = '', 1200);
    });
  });
});
