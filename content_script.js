
// content_script.js
(() => {
  'use strict';

  /********** Defaults & maps **********/
  const DEFAULTS = {
    language: 'pt',
    holdMs: 500,
    doubleTapMs: 300
  };

  // Language accent sets; add or extend as needed.
  const ALL_ACCENTS = {
    pt: {
      a: ['á','à','â','ã','ä'],
      e: ['é','è','ê','ë'],
      i: ['í','ì','î','ï'],
      o: ['ó','ò','ô','õ','ö'],
      u: ['ú','ù','û','ü'],
      c: ['ç'],
      n: ['ñ']
    },
    es: {
      a: ['á','à'],
      e: ['é'],
      i: ['í'],
      o: ['ó'],
      u: ['ú','ü'],
      n: ['ñ'],
      c: ['ç']
    },
    fr: {
      a: ['à','â','ä','á'],
      e: ['é','è','ê','ë'],
      i: ['î','ï','í'],
      o: ['ô','ö','ó'],
      u: ['ù','û','ü'],
      c: ['ç']
    },
    de: {
      a: ['ä','á'],
      o: ['ö','ó'],
      u: ['ü','ú'],
      s: ['ß']
    }
  };

  let settings = Object.assign({}, DEFAULTS);
  let accentMap = ALL_ACCENTS[settings.language] || ALL_ACCENTS.pt;

  /********** Utility: load settings & react to changes **********/
  function loadSettings(cb) {
    if (!chrome || !chrome.storage || !chrome.storage.sync) {
      // if storage not available, proceed with defaults
      accentMap = ALL_ACCENTS[settings.language] || ALL_ACCENTS.pt;
      if (cb) cb();
      return;
    }
    chrome.storage.sync.get(DEFAULTS, (res) => {
      settings = Object.assign({}, DEFAULTS, res || {});
      accentMap = ALL_ACCENTS[settings.language] || ALL_ACCENTS.pt;
      if (cb) cb();
    });
  }

  // watch for options changes
  if (chrome && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync') {
        let changed = false;
        if (changes.language) {
          settings.language = changes.language.newValue;
          changed = true;
        }
        if (changes.holdMs) { settings.holdMs = changes.holdMs.newValue; changed = true; }
        if (changes.doubleTapMs) { settings.doubleTapMs = changes.doubleTapMs.newValue; changed = true; }
        if (changed) {
          accentMap = ALL_ACCENTS[settings.language] || ALL_ACCENTS.pt;
        }
      }
    });
  }

  /********** Caret measurement helpers (mirror technique) **********/
  function copyStyleProps(src, dest, props) {
    const s = window.getComputedStyle(src);
    props.forEach(p => { dest.style.setProperty(p, s.getPropertyValue(p)); });
  }

  function getCaretCoordinatesInput(el, position) {
    const div = document.createElement('div');
    document.body.appendChild(div);
    const styleProps = [
      'direction','boxSizing','width','height','fontSize','fontFamily','fontWeight','fontStyle','letterSpacing',
      'textTransform','textAlign','whiteSpace','wordWrap','lineHeight','paddingTop','paddingRight','paddingBottom','paddingLeft',
      'borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth'
    ];
    copyStyleProps(el, div, styleProps);
    div.style.position = 'absolute';
    div.style.visibility = 'hidden';
    div.style.overflow = 'auto';
    div.style.whiteSpace = el.tagName === 'INPUT' ? 'pre' : 'pre-wrap';

    const value = el.value.substring(0, position).replace(/\s/g, '\u00a0');
    div.textContent = value;
    const span = document.createElement('span');
    span.textContent = '\u200b';
    div.appendChild(span);

    const rect = el.getBoundingClientRect();
    const spanRect = span.getBoundingClientRect();
    const coords = { x: spanRect.left + window.scrollX, y: spanRect.top + window.scrollY, rect };
    document.body.removeChild(div);
    return coords;
  }

  function getCaretCoordsContentEditable() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0).cloneRange();
    const span = document.createElement('span');
    span.textContent = '\u200b';
    range.insertNode(span);
    const r = span.getBoundingClientRect();
    span.parentNode.removeChild(span);
    sel.removeAllRanges();
    sel.addRange(range);
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, rect: r };
  }

  /********** Insertion helpers (input / textarea / contentEditable) **********/
  function countTrailingRepeatsInput(el, baseLower) {
    try {
      const pos = el.selectionStart;
      if (pos == null) return 0;
      const v = el.value;
      let i = pos - 1, cnt = 0;
      while (i >= 0 && v[i].toLowerCase() === baseLower) { cnt++; i--; }
      return cnt;
    } catch (e) { return 0; }
  }

  function replaceRunInInput(el, baseLower, replacement) {
    const pos = el.selectionStart || 0;
    const run = Math.max(1, countTrailingRepeatsInput(el, baseLower));
    const start = Math.max(0, pos - run);
    if (typeof el.setRangeText === 'function') {
      el.setRangeText(replacement, start, pos, 'end');
    } else {
      const v = el.value;
      el.value = v.slice(0, start) + replacement + v.slice(pos);
      el.setSelectionRange(start + replacement.length, start + replacement.length);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function replaceRunInContentEditable(baseLower, replacement) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) { document.execCommand('insertText', false, replacement); return; }
    try {
      if (typeof sel.modify === 'function') {
        let run = 0;
        for (let i = 0; i < 12; i++) {
          sel.modify('extend', 'backward', 'character');
          const s = sel.toString();
          if (!s) { sel.collapseToEnd(); break; }
          const lastChar = s[0];
          if (lastChar.toLowerCase() === baseLower) { run++; }
          else { sel.collapseToEnd(); for (let k = 0; k < run; k++) sel.modify('extend', 'backward', 'character'); break; }
        }
        document.execCommand('insertText', false, replacement);
        return;
      } else {
        document.execCommand('insertText', false, replacement);
      }
    } catch (err) {
      document.execCommand('insertText', false, replacement);
    }
  }

  /********** Menu UI creation **********/
  let menuEl = null;
  let activeBase = null;
  let activeWasUpper = false;
  let activeTarget = null;
  const keyDownActive = {};
  const lastKeyUpTs = {};
  let holdTimer = null;
  let isComposing = false;

  function createMenuAt(coords, base) {
    removeMenu();
    if (!accentMap[base]) return;
    const opts = accentMap[base];
    menuEl = document.createElement('div');
    menuEl.className = 'accent-menu-tm';
    opts.forEach((ch, idx) => {
      const item = document.createElement('div');
      item.className = 'accent-item';
      item.dataset.index = String(idx);
      const glyph = document.createElement('div');
      glyph.className = 'glyph';
      glyph.textContent = activeWasUpper ? ch.toUpperCase() : ch;
      const idxDiv = document.createElement('div');
      idxDiv.className = 'index';
      idxDiv.textContent = String(idx + 1);
      item.appendChild(glyph);
      item.appendChild(idxDiv);
      item.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectAccent(idx);
      });
      menuEl.appendChild(item);
    });

    document.body.appendChild(menuEl);
    // position
    const mRect = menuEl.getBoundingClientRect();
    const left = coords.x;
    const top = coords.y - 48;
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;

    // global handlers while menu open
    document.addEventListener('keydown', menuKeyHandler, true);
    setTimeout(() => document.addEventListener('click', docClickClose, true), 0);
  }

  function removeMenu() {
    if (!menuEl) return;
    document.removeEventListener('keydown', menuKeyHandler, true);
    document.removeEventListener('click', docClickClose, true);
    try { menuEl.remove(); } catch(e) {}
    menuEl = null;
  }

  function docClickClose(e) {
    if (!menuEl) return;
    if (!menuEl.contains(e.target)) removeMenu();
  }

  function menuKeyHandler(e) {
    if (!menuEl) return;
    if (/^[1-9]$/.test(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      selectAccent(idx);
      e.preventDefault(); e.stopPropagation();
      return;
    }
    if (e.key === 'Escape') {
      removeMenu();
      e.preventDefault(); e.stopPropagation();
    }
  }

  function selectAccent(idx) {
    if (!activeBase || !activeTarget) { removeMenu(); return; }
    const opts = accentMap[activeBase];
    const ch = opts && opts[idx];
    if (!ch) { removeMenu(); return; }
    const out = activeWasUpper ? ch.toUpperCase() : ch;
    if (activeTarget.isContentEditable) replaceRunInContentEditable(activeBase, out);
    else replaceRunInInput(activeTarget, activeBase, out);
    try { activeTarget.focus(); } catch (e) {}
    removeMenu();
  }

  /********** Core key listeners (hold / double-tap / no-repeat) **********/
  function isEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return /^(text|search|url|tel|email)$/.test(t);
    }
    return false;
  }

  function stopHoldTimer() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
  }

  document.addEventListener('compositionstart', () => { isComposing = true; stopHoldTimer(); removeMenu(); }, true);
  document.addEventListener('compositionend', () => { isComposing = false; }, true);

  document.addEventListener('keydown', (e) => {
    if (isComposing) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (!/^[a-zA-Z]$/.test(e.key)) return;
    const base = e.key.toLowerCase();
    if (!accentMap[base]) return;
    const tgt = e.target;
    if (!isEditable(tgt)) return;

    // block repeats
    if (e.repeat) { e.preventDefault(); e.stopPropagation(); return; }

    // double-tap detection - see lastKeyUpTs
    const now = Date.now();
    const sinceUp = now - (lastKeyUpTs[base] || 1e9);
    if (sinceUp <= settings.doubleTapMs) {
      // double-tap -> allow normal insert (second char), clear whatever state
      stopHoldTimer();
      activeBase = null;
      activeTarget = null;
      keyDownActive[base] = true;
      return;
    }

    // otherwise: save state and start hold timer
    activeBase = base;
    activeWasUpper = (e.key !== base);
    activeTarget = tgt;
    keyDownActive[base] = true;

    stopHoldTimer();
    holdTimer = setTimeout(() => {
      if (!keyDownActive[base]) { holdTimer = null; return; }
      // compute coords then create menu
      let coords = { x: 0, y: 0 };
      try {
        if (activeTarget.isContentEditable) {
          const c = getCaretCoordsContentEditable();
          if (c) coords = { x: c.x, y: c.y };
          else { const r = activeTarget.getBoundingClientRect(); coords = { x: r.left + window.scrollX + 20, y: r.top + window.scrollY + 10 }; }
        } else {
          const pos = (activeTarget.selectionStart != null) ? activeTarget.selectionStart : 0;
          const c = getCaretCoordinatesInput(activeTarget, pos);
          coords = { x: c.x, y: c.y };
        }
      } catch (err) {
        const r = activeTarget.getBoundingClientRect();
        coords = { x: r.left + window.scrollX + 20, y: r.top + window.scrollY + 10 };
      }
      createMenuAt(coords, activeBase);
      holdTimer = null;
    }, settings.holdMs);
    // allow the first letter to be inserted normally
  }, true);

  document.addEventListener('keyup', (e) => {
    if (!/^[a-zA-Z]$/.test(e.key)) return;
    const base = e.key.toLowerCase();
    keyDownActive[base] = false;
    lastKeyUpTs[base] = Date.now();
    stopHoldTimer();
    // if menu already open we leave it so user can choose
  }, true);

  /********** Init **********/
  loadSettings(() => {
    // nothing else required — listeners are installed immediately by file load.
    console.log('Hold Accents content script initialized — language:', settings.language);
  });

})();
