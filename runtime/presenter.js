;(function () {
  'use strict';

  const CHANNEL_TAG = 'wow-slides-v1';
  let SESSION = typeof window.__WOW_SESSION__ === 'string' ? window.__WOW_SESSION__ : '';
  const IS_HTTP = location.protocol === 'http:' || location.protocol === 'https:';
  const BASE_URL = typeof window.__WOW_BASE_URL__ === 'string' ? window.__WOW_BASE_URL__ : '';
  const TARGET_ORIGIN = location.origin === 'null' ? '*' : location.origin;

  const SEEN_MAX = 256;
  const HELLO_INTERVAL_MS = 400;
  const HELLO_MAX_ATTEMPTS = 10;
  const PING_INTERVAL_MS = 2000;
  const PONG_STALE_MS = 4000;
  const PONG_DOWN_MS = 8000;
  const MANUAL_PAUSE_MS = 3500;
  const DRIFT_THRESHOLD_PX = 8;
  const JUMP_TIMEOUT_MS = 900;

  const SPEED_MIN = 0.5;
  const SPEED_MAX = 2.2;
  const SPEED_STEP = 0.1;
  const FONT_MIN = 16;
  const FONT_MAX = 44;
  const FONT_STEP = 2;
  const SPLIT_MIN = 22;
  const SPLIT_MAX = 68;
  const SPLIT_DEFAULT = 38;
  const LAYOUTS = ['balanced', 'prompter', 'visual'];
  const PREFS_KEY = 'wow-pv-prefs';
  const SPEAKER_PALETTE = ['#38bdf8', '#4ade80', '#fbbf24', '#fb7185', '#c084fc', '#2dd4bf'];

  const PREVIEW_OVERRIDE_CSS = [
    ':host{display:block;width:1920px;height:1080px;overflow:hidden;position:relative;--bleed-x:0px;--bleed-y:0px;contain:layout style paint;background:var(--wow-stage-backdrop,var(--bg,var(--paper,#f7f5f0)));}',
    ':host(.is-dark-stage){background:var(--wow-stage-backdrop,var(--dark-bg,var(--bg-dark,var(--bg,#0b0d11))));}',
    '.slide{position:relative!important;inset:auto!important;width:1920px!important;height:1080px!important;opacity:1!important;visibility:visible!important;pointer-events:none!important;transform:none!important;animation:none!important;transition:none!important;will-change:auto!important;}',
    '[data-preview="1"] *{animation:none!important;transition:none!important;}',
    '[data-preview="1"] canvas,[data-preview="1"] .deck-grain,[data-preview="1"] .sonar{display:none!important;}',
    '[data-preview="1"] .print-only,[data-preview="1"] .print-only-vessel{display:block!important;}',
    '[data-preview="1"] .clip-line,[data-preview="1"] .rise,[data-preview="1"] .fade,[data-preview="1"] .draw-ink,[data-preview="1"] .tear-sheet{opacity:1!important;transform:none!important;stroke-dashoffset:0!important;}',
  ].join('\n');

  const $ = (id) => document.getElementById(id);

  const el = {
    bar: $('pv-bar'),
    syncDot: $('pv-sync-dot'),
    pos: $('pv-pos'),
    prev: $('pv-prev'),
    next: $('pv-next'),
    slidesBtn: $('pv-slides'),
    timer: $('pv-timer'),
    clock: $('pv-clock'),
    start: $('pv-start'),
    reset: $('pv-reset'),
    spdDown: $('pv-spd-down'),
    spdVal: $('pv-spd-val'),
    spdUp: $('pv-spd-up'),
    fontDown: $('pv-font-down'),
    fontUp: $('pv-font-up'),
    replay: $('pv-replay'),
    progSlides: $('pv-prog-slides'),
    progTimeFill: $('pv-prog-time-fill'),
    main: $('pv-main'),
    gutter: $('pv-gutter'),
    curLabel: $('pv-cur-label'),
    curReady: $('pv-cur-ready'),
    curBox: $('pv-cur-box'),
    curHost: $('pv-cur-host'),
    curEmpty: $('pv-cur-empty'),
    nextLabel: $('pv-next-label'),
    nextBox: $('pv-next-box'),
    nextHost: $('pv-next-host'),
    nextEmpty: $('pv-next-empty'),
    notesPane: $('pv-notes-pane'),
    speakerBar: $('pv-speaker-bar'),
    speakerCur: $('pv-speaker-cur'),
    speakerNext: $('pv-speaker-next'),
    slideTitle: $('pv-slide-title'),
    slideDur: $('pv-slide-dur'),
    voiceDot: $('pv-voice-dot'),
    voiceLabel: $('pv-voice-dot') ? $('pv-voice-dot').querySelector('.pv-ctl-label') : null,
    pipBtn: $('pv-pip-btn'),
    notesScroll: $('pv-notes-scroll'),
    notesBody: $('pv-notes-body'),
    bridge: $('pv-bridge'),
    overview: $('pv-overview'),
    ovGrid: $('pv-ov-grid'),
    helpModal: $('pv-help-modal'),
    helpClose: $('pv-help-close'),
    jumpToast: $('pv-jump-toast'),
    statusToast: $('pv-status-toast'),
  };

  const reducedMotionMQ = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  // ── Guarded storage (Safari file:// safe) ─────────────────────────────────

  const memStore = new Map();

  function readStore(kind, key) {
    try {
      const store = kind === 'session' ? window.sessionStorage : window.localStorage;
      const raw = store.getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (_) {
      // Fallback to memory store below.
    }
    return memStore.has(kind + ':' + key) ? memStore.get(kind + ':' + key) : null;
  }

  function writeStore(kind, key, value) {
    memStore.set(kind + ':' + key, value);
    try {
      const store = kind === 'session' ? window.sessionStorage : window.localStorage;
      store.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore restricted storage errors.
    }
  }

  // ── Utilities ─────────────────────────────────────────────────────────────

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function fmtMMSS(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function fmtMSS(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }

  function fmtClock(date) {
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }

  function isEditable(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
  }

  function slideDuration(slide) {
    const d = slide ? Number(slide.durationSec) : 0;
    return Number.isFinite(d) && d > 0 ? d : 45;
  }

  let statusToastTimer = 0;
  function showStatusToast(msg, durationMs) {
    if (!msg) return;
    el.statusToast.textContent = msg;
    el.statusToast.hidden = false;
    clearTimeout(statusToastTimer);
    statusToastTimer = setTimeout(() => {
      el.statusToast.hidden = true;
    }, durationMs || 4000);
  }

  // ── Base URL for relative assets in about:blank ───────────────────────────

  if (BASE_URL && !document.head.querySelector('base')) {
    try {
      const base = document.createElement('base');
      base.href = BASE_URL;
      document.head.insertBefore(base, document.head.firstChild);
    } catch (_) {
      // Ignore invalid base URL.
    }
  }

  // ── State ─────────────────────────────────────────────────────────────────

  let deckId = typeof window.__WOW_DECK_ID__ === 'string' && window.__WOW_DECK_ID__
    ? window.__WOW_DECK_ID__
    : 'deck';
  let config = {};
  let slides = [];
  let speechData = null;
  let totalSpokenSec = 0;
  let cumBeforeSec = [];
  let progFills = [];
  let progSegs = [];

  let state = {
    idx: 0,
    step: 0,
    total: 0,
    slideId: '',
    maxSteps: 0,
    isTransitioning: false,
    lockMs: 0,
    nextTarget: null,
  };
  let hasState = false;
  let initReceived = false;
  let transitionFallbackTimer = 0;
  let allowUnload = false;

  let voice = { supported: false, active: false, status: 'idle', reason: '' };
  let pip = { supported: false, active: false };
  let lastVoiceReasonShown = '';
  let lastVoiceMatchTs = 0;
  let pendingVoiceClick = false;

  // Preferences
  const savedPrefs = readStore('local', PREFS_KEY) || {};
  const prefs = {
    layout: LAYOUTS.includes(savedPrefs.layout) ? savedPrefs.layout : 'balanced',
    split: Number.isFinite(Number(savedPrefs.split)) ? clamp(Number(savedPrefs.split), SPLIT_MIN, SPLIT_MAX) : SPLIT_DEFAULT,
    fontSize: Number.isFinite(Number(savedPrefs.fontSize)) ? clamp(Number(savedPrefs.fontSize), FONT_MIN, FONT_MAX) : 24,
    speed: Number.isFinite(Number(savedPrefs.speed)) ? clamp(Math.round(Number(savedPrefs.speed) * 10) / 10, SPEED_MIN, SPEED_MAX) : 1.0,
  };

  function persistPrefs() {
    writeStore('local', PREFS_KEY, prefs);
  }

  // Timer
  const timer = {
    startedAt: 0,
    pausedAccumMs: 0,
    running: false,
    timerMode: 0,
  };
  let slideEnteredElapsedMs = 0;

  function timerStorageKey() {
    return 'wow-pv-timer-' + deckId;
  }

  function loadTimer() {
    const saved = readStore('session', timerStorageKey());
    if (!saved || typeof saved !== 'object') return;
    timer.startedAt = Number(saved.startedAt) || 0;
    timer.pausedAccumMs = Math.max(0, Number(saved.pausedAccumMs) || 0);
    timer.running = !!saved.running && timer.startedAt > 0;
    timer.timerMode = [0, 1, 2].includes(saved.timerMode) ? saved.timerMode : 0;
    slideEnteredElapsedMs = getElapsedMs();
  }

  function persistTimer() {
    writeStore('session', timerStorageKey(), {
      startedAt: timer.startedAt,
      pausedAccumMs: timer.pausedAccumMs,
      running: timer.running,
      timerMode: timer.timerMode,
    });
  }

  function getElapsedMs(now) {
    const t = now === undefined ? Date.now() : now;
    if (timer.running) {
      return timer.pausedAccumMs + Math.max(0, t - timer.startedAt);
    }
    return timer.pausedAccumMs;
  }

  // Multi-speaker
  let multiSpeaker = false;
  let speakerMap = new Map();

  // Overlays
  let overviewOpen = false;
  let ovFocusIdx = 0;
  let ovBuilt = false;
  let ovTiles = [];
  let helpOpen = false;

  // Digit jump
  let jumpBuffer = '';
  let jumpTimer = 0;

  // ── IPC Triple Transport + 256-entry Nonce Dedupe Ring ────────────────────

  const seenRing = new Array(SEEN_MAX);
  const seenSet = new Set();
  let seenHead = 0;
  let nonceSeq = 0;
  let bc = null;
  let storageSyncKey = '';

  const bootAt = Date.now();
  let lastPongAt = 0;
  let latencyMs = null;
  let helloAttempts = 0;
  let helloTimer = 0;

  function nextNonce() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      try {
        return window.crypto.randomUUID();
      } catch (_) {
        // Fallback below.
      }
    }
    nonceSeq += 1;
    return Date.now().toString(36) + '-' + nonceSeq + '-' + Math.random().toString(36).slice(2, 10);
  }

  function markSeen(nonce) {
    if (typeof nonce !== 'string' || !nonce) return false;
    if (seenSet.has(nonce)) return false;
    const evicted = seenRing[seenHead];
    if (evicted !== undefined) seenSet.delete(evicted);
    seenRing[seenHead] = nonce;
    seenSet.add(nonce);
    seenHead = (seenHead + 1) % SEEN_MAX;
    return true;
  }

  function attachSyncChannel(id) {
    const cleanId = id && typeof id === 'string' ? id : 'deck';
    const nextKey = 'wow-sync-' + cleanId;
    if (storageSyncKey === nextKey && bc) return;
    storageSyncKey = nextKey;
    if (bc) {
      try { bc.close(); } catch (_) {}
      bc = null;
    }
    if (typeof window.BroadcastChannel === 'function') {
      try {
        bc = new window.BroadcastChannel(nextKey);
        bc.onmessage = (ev) => onEnvelope(ev && ev.data);
      } catch (_) {
        bc = null;
      }
    }
  }

  function send(type, payload) {
    const env = {
      tag: CHANNEL_TAG,
      session: SESSION,
      nonce: nextNonce(),
      from: 'presenter',
      type,
      payload: payload || {},
    };
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(env, TARGET_ORIGIN);
      }
    } catch (_) {}
    if (bc) {
      try { bc.postMessage(env); } catch (_) {}
    }
    if (storageSyncKey) {
      try { window.localStorage.setItem(storageSyncKey, JSON.stringify(env)); } catch (_) {}
    }
  }

  function sendCmd(action, extra) {
    if (action === 'toggleVoice') pendingVoiceClick = true;
    send('CMD', Object.assign({ action }, extra || {}));
  }

  function onEnvelope(d) {
    if (!d || typeof d !== 'object') return;
    if (d.tag !== CHANNEL_TAG || d.from !== 'deck') return;
    if (!SESSION && IS_HTTP && d.type === 'INIT' && typeof d.session === 'string' && d.session) {
      SESSION = d.session;
    }
    if (d.session !== SESSION) return;
    if (!markSeen(d.nonce)) return;
    const p = d.payload && typeof d.payload === 'object' ? d.payload : {};

    if (d.type === 'INIT') {
      handleInit(p);
    } else if (d.type === 'STATE') {
      handleState(p);
    } else if (d.type === 'PONG') {
      const now = Date.now();
      lastPongAt = now;
      if (typeof p.ts === 'number') {
        latencyMs = Math.max(0, now - p.ts);
      }
      updateSyncUI();
    } else if (d.type === 'VOICE_MATCH') {
      handleVoiceMatch(p);
    } else if (d.type === 'VOICE_STATUS') {
      handleVoiceStatus(p, true);
    }
  }

  window.addEventListener('message', (ev) => {
    if (TARGET_ORIGIN !== '*' && ev.origin && ev.origin !== TARGET_ORIGIN && ev.origin !== 'null') return;
    onEnvelope(ev.data);
  });

  window.addEventListener('storage', (ev) => {
    if (!storageSyncKey || ev.key !== storageSyncKey || !ev.newValue) return;
    try {
      onEnvelope(JSON.parse(ev.newValue));
    } catch (_) {}
  });

  // ── Wake Lock (gesture-gated) ─────────────────────────────────────────────

  let wakeLockSentinel = null;
  let wakeLockAttempted = false;
  let wakeLockState = 'idle';

  async function requestWakeLock() {
    if (!navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      wakeLockState = 'unsupported';
      updateSyncUI();
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel = sentinel;
      wakeLockState = 'active';
      sentinel.addEventListener('release', () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
          wakeLockState = 'idle';
          updateSyncUI();
        }
      });
    } catch (_) {
      wakeLockState = 'off';
    }
    updateSyncUI();
  }

  function armWakeLockOnGesture() {
    const onFirstGesture = () => {
      if (wakeLockAttempted) return;
      wakeLockAttempted = true;
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
      requestWakeLock();
    };
    window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wakeLockAttempted && !wakeLockSentinel) {
      requestWakeLock();
    }
  });

  // Anti-reload protection for about:blank popup (or while timer is running)
  window.addEventListener('beforeunload', (e) => {
    if (allowUnload) return;
    const isEphemeral = location.href === 'about:blank' || location.protocol === 'file:';
    if (!isEphemeral && !timer.running) return;
    e.preventDefault();
    e.returnValue = '';
  });

  function updateSyncUI() {
    const now = Date.now();
    const openerOpen = !!(window.opener && !window.opener.closed);
    let status = 'connecting';
    let label = 'Connecting';

    if (!openerOpen && !(IS_HTTP && bc)) {
      status = 'down';
      label = 'Disconnected (deck closed)';
    } else if (lastPongAt === 0) {
      if (now - bootAt > PONG_DOWN_MS) {
        status = 'down';
        label = 'Disconnected';
      } else {
        status = 'connecting';
        label = 'Connecting';
      }
    } else {
      const age = now - lastPongAt;
      if (age < PONG_STALE_MS) {
        status = 'ok';
        label = latencyMs !== null ? 'Connected · ' + latencyMs + ' ms' : 'Connected';
      } else if (age <= PONG_DOWN_MS) {
        status = 'stale';
        label = 'Stale (' + Math.round(age / 1000) + 's)';
      } else {
        status = 'down';
        label = 'Disconnected (' + Math.round(age / 1000) + 's)';
      }
    }

    const wlLabel = wakeLockState === 'active'
      ? 'Wake Lock active'
      : wakeLockState === 'unsupported'
        ? 'Wake Lock unavailable'
        : 'Wake Lock idle';

    el.syncDot.dataset.state = status;
    el.syncDot.title = label + ' · ' + wlLabel + ' · Click to focus deck and reconnect';
    el.syncDot.setAttribute('aria-label', 'Sync status: ' + label);
  }

  function startHelloRetry() {
    clearInterval(helloTimer);
    helloAttempts = 0;
    const attempt = () => {
      if (initReceived) {
        clearInterval(helloTimer);
        return;
      }
      helloAttempts += 1;
      send('HELLO', {});
      if (helloAttempts >= HELLO_MAX_ATTEMPTS) {
        clearInterval(helloTimer);
      }
    };
    attempt();
    helloTimer = setInterval(attempt, HELLO_INTERVAL_MS);
  }

  // ── Shadow DOM Stage Previews (zero iframe / WebGL / rAF) ─────────────────

  let previewStyleText = PREVIEW_OVERRIDE_CSS;
  let sharedSheet = null;

  function extractGlobalFontCss(css) {
    if (!css) return '';
    const out = [];
    const importRe = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/gi;
    let m;
    while ((m = importRe.exec(css)) !== null) {
      out.push(m[0]);
    }
    const faceRe = /@font-face\s*\{/gi;
    while ((m = faceRe.exec(css)) !== null) {
      let depth = 1;
      let pos = faceRe.lastIndex;
      while (pos < css.length && depth > 0) {
        const ch = css[pos];
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        pos += 1;
      }
      if (depth === 0) {
        out.push(css.slice(m.index, pos));
        faceRe.lastIndex = pos;
      }
    }
    return out.join('\n');
  }

  function installDeckFontsAndCss(headFontsHtml, styleCss) {
    document.head.querySelectorAll('[data-pv-font="1"]').forEach((n) => n.remove());

    if (headFontsHtml && typeof headFontsHtml === 'string') {
      const tpl = document.createElement('template');
      tpl.innerHTML = headFontsHtml;
      tpl.content.childNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        const tag = node.tagName;
        if (tag === 'LINK' || tag === 'STYLE') {
          const clone = document.importNode(node, true);
          clone.setAttribute('data-pv-font', '1');
          document.head.appendChild(clone);
        }
      });
    }

    const rawCss = typeof styleCss === 'string' ? styleCss : '';
    const fontCss = extractGlobalFontCss(rawCss);
    if (fontCss) {
      const st = document.createElement('style');
      st.setAttribute('data-pv-font', '1');
      st.textContent = fontCss;
      document.head.appendChild(st);
    }

    const scopedCss = rawCss.replace(/:root(?![-\w])/g, ':root, :host');
    const sheetCss = scopedCss.replace(/@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/gi, '');
    previewStyleText = sheetCss + '\n' + PREVIEW_OVERRIDE_CSS;

    sharedSheet = null;
    if (typeof window.CSSStyleSheet === 'function' && 'replaceSync' in window.CSSStyleSheet.prototype) {
      try {
        const sheet = new window.CSSStyleSheet();
        sheet.replaceSync(previewStyleText);
        sharedSheet = sheet;
      } catch (_) {
        sharedSheet = null;
      }
    }

    applyPreviewStyle(curSlot);
    applyPreviewStyle(nextSlot);
    curSlot.renderedKey = '';
    curSlot.renderedIdx = -1;
    curSlot.slideEl = null;
    nextSlot.renderedKey = '';
    nextSlot.renderedIdx = -1;
    nextSlot.slideEl = null;
  }

  function createPreviewSlot(hostEl) {
    const root = hostEl.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    const mountEl = document.createElement('div');
    mountEl.style.width = '1920px';
    mountEl.style.height = '1080px';
    mountEl.style.position = 'relative';
    root.appendChild(styleEl);
    root.appendChild(mountEl);
    return {
      hostEl,
      root,
      styleEl,
      mountEl,
      renderedKey: '',
      renderedIdx: -1,
      slideEl: null,
    };
  }

  function applyPreviewStyle(slot) {
    if (sharedSheet && 'adoptedStyleSheets' in slot.root) {
      try {
        slot.root.adoptedStyleSheets = [sharedSheet];
        slot.styleEl.textContent = '';
        return;
      } catch (_) {
        // Fallback to inline style element.
      }
    }
    slot.styleEl.textContent = previewStyleText;
  }

  function applyStepClasses(slideEl, currentStep, slideSteps) {
    const attrSteps = parseInt(slideEl.getAttribute('data-steps') || '0', 10) || 0;
    const maxS = Math.max(attrSteps, slideSteps || 0, currentStep || 0, 4);
    for (let k = 1; k <= maxS; k++) {
      slideEl.classList.toggle('step-' + k, k <= currentStep);
    }
  }

  function renderPreviewSlot(slot, slide, step) {
    if (!slide) {
      slot.renderedKey = '';
      slot.renderedIdx = -1;
      slot.slideEl = null;
      slot.hostEl.classList.remove('is-dark-stage');
      slot.mountEl.textContent = '';
      return;
    }
    const cleanStep = Math.max(0, Number(step) || 0);
    const key = slide.idx + ':' + cleanStep;
    if (slot.renderedKey === key) return;

    slot.hostEl.classList.toggle('is-dark-stage', !!slide.dark);
    if (slot.renderedIdx === slide.idx && slot.slideEl) {
      applyStepClasses(slot.slideEl, cleanStep, slide.steps);
      slot.renderedKey = key;
      return;
    }

    slot.mountEl.textContent = '';
    slot.slideEl = null;

    const tpl = document.createElement('template');
    tpl.innerHTML = typeof slide.html === 'string' ? slide.html : '';
    tpl.content.querySelectorAll('script').forEach((s) => s.remove());

    const section = tpl.content.querySelector('section.slide')
      || tpl.content.querySelector('section')
      || tpl.content.firstElementChild;

    if (section) {
      section.querySelectorAll('video, audio').forEach((media) => {
        media.removeAttribute('autoplay');
        media.autoplay = false;
        media.muted = true;
        try { media.pause(); } catch (_) {}
      });
      section.setAttribute('data-preview', '1');
      section.classList.add('is-active');
      section.classList.remove('is-leaving');
      applyStepClasses(section, cleanStep, slide.steps);
      slot.mountEl.appendChild(document.importNode(section, true));
      slot.slideEl = slot.mountEl.firstElementChild;
    }

    slot.renderedIdx = slide.idx;
    slot.renderedKey = key;
  }

  const curSlot = createPreviewSlot(el.curHost);
  const nextSlot = createPreviewSlot(el.nextHost);

  function scaleHost(box, host) {
    const w = box.clientWidth;
    if (w > 0) {
      host.style.transform = 'scale(' + (w / 1920) + ')';
    }
  }

  function scaleAllPreviews() {
    scaleHost(el.curBox, el.curHost);
    scaleHost(el.nextBox, el.nextHost);
    if (overviewOpen) {
      for (let i = 0; i < ovTiles.length; i++) {
        scaleHost(ovTiles[i].thumb, ovTiles[i].host);
      }
    }
  }

  function setReadyState(isBusy, lockMs) {
    clearTimeout(transitionFallbackTimer);
    if (!hasState) {
      el.curReady.dataset.state = 'idle';
      return;
    }
    if (isBusy) {
      el.curReady.dataset.state = 'busy';
      const fallback = Math.max(180, (Number(lockMs) || 600) + 140);
      transitionFallbackTimer = setTimeout(() => {
        if (hasState) el.curReady.dataset.state = 'ready';
      }, fallback);
    } else {
      el.curReady.dataset.state = 'ready';
    }
  }

  function updatePreviewsUI() {
    const curSlide = slides[state.idx] || null;
    if (!curSlide) {
      el.curEmpty.hidden = false;
      el.curEmpty.textContent = initReceived ? 'No slides' : 'Waiting for deck…';
      el.nextEmpty.hidden = false;
      el.nextEmpty.textContent = 'End of deck';
      el.curLabel.textContent = 'Current';
      el.nextLabel.textContent = 'End of deck';
      renderPreviewSlot(curSlot, null, 0);
      renderPreviewSlot(nextSlot, null, 0);
      return;
    }

    el.curEmpty.hidden = true;
    const maxSteps = Math.max(0, Number(state.maxSteps) || Number(curSlide.steps) || 0);
    el.curLabel.textContent = maxSteps > 0
      ? 'Current · Step ' + state.step + '/' + maxSteps
      : 'Current';
    renderPreviewSlot(curSlot, curSlide, state.step);
    scaleHost(el.curBox, el.curHost);

    const nt = state.nextTarget;
    if (!nt || !slides[nt.idx]) {
      el.nextLabel.textContent = 'End of deck';
      el.nextEmpty.hidden = false;
      el.nextEmpty.textContent = 'End of deck';
      el.nextHost.hidden = true;
      renderPreviewSlot(nextSlot, null, 0);
    } else {
      const nextSlide = slides[nt.idx];
      el.nextEmpty.hidden = true;
      el.nextHost.hidden = false;
      if (nt.idx === state.idx) {
        el.nextLabel.textContent = 'Next · Step ' + nt.step + '/' + maxSteps;
      } else if (nt.step > 0) {
        el.nextLabel.textContent = 'Next slide · Step ' + nt.step;
      } else {
        el.nextLabel.textContent = 'Next slide';
      }
      renderPreviewSlot(nextSlot, nextSlide, nt.step);
      scaleHost(el.nextBox, el.nextHost);
    }
  }

  // ── Beat-Anchored Teleprompter & Sub-Pixel Auto-Scroll ────────────────────

  const CLICK_RE = /\[CLICK(?:\s*\d+)?\]/gi;

  // Matches runtime/engine.js normalizeToken for 1:1 VOICE_MATCH wordIdx parity.
  function normalizeToken(word) {
    return String(word || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}']+/gu, '')
      .replace(/^'+|'+$/g, '');
  }

  function extractSpeechParagraphs(sp) {
    if (!sp) return [];
    let raw = '';
    if (typeof sp === 'string') raw = sp;
    else if (Array.isArray(sp.paragraphs)) return sp.paragraphs.filter((p) => typeof p === 'string' && p.trim().length > 0);
    else if (Array.isArray(sp.beats)) raw = sp.beats.join('\n\n[CLICK]\n\n');
    else if (Array.isArray(sp.notes)) return sp.notes.filter((p) => typeof p === 'string' && p.trim().length > 0);
    else if (typeof sp.text === 'string') raw = sp.text;
    else if (typeof sp.notes === 'string') raw = sp.notes;
    return raw ? raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : [];
  }

  let lastRenderedIdx = -1;
  let lastRenderedStep = -1;
  let beatRecords = [];
  let clickChips = [];
  let wordEls = [];
  let lastSpokenWordIdx = -1;

  const autoOn = true;
  let scrollY = 0;
  let lastWrittenScrollTop = 0;
  let maxScroll = 0;
  let eyeLinePx = 0;
  let paceSegments = [];
  let lerpTargetY = null;
  let graceUntilTs = 0;
  let manualPauseUntilTs = 0;
  let scrollRafId = 0;
  let scrollLastTs = 0;
  let scrollWakeTimer = 0;

  function getSpeech(slide) {
    if (!slide || !speechData) return null;
    if (Array.isArray(speechData)) {
      if (speechData[slide.idx]) return speechData[slide.idx];
      for (let i = 0; i < speechData.length; i++) {
        const entry = speechData[i];
        if (entry && (entry.id === slide.id || entry.slideId === slide.id)) return entry;
      }
      return null;
    }
    if (typeof speechData === 'object') {
      return speechData[slide.id] || speechData[String(slide.idx)] || null;
    }
    return null;
  }

  function appendWords(parent, text, counter, beatRec) {
    const parts = text.split(/(\s+)/);
    for (let i = 0; i < parts.length; i++) {
      const tok = parts[i];
      if (!tok) continue;
      if (/^\s+$/.test(tok)) {
        parent.appendChild(document.createTextNode(tok));
      } else if (normalizeToken(tok)) {
        const span = document.createElement('span');
        span.className = 'pv-w';
        span.setAttribute('data-wi', String(counter.wi));
        span.textContent = tok;
        parent.appendChild(span);
        wordEls.push(span);
        if (beatRec.firstWordIdx === null) beatRec.firstWordIdx = counter.wi;
        beatRec.wordCount += 1;
        counter.wi += 1;
      } else {
        parent.appendChild(document.createTextNode(tok));
      }
    }
  }

  function buildNotes(slide) {
    el.notesBody.textContent = '';
    beatRecords = [];
    clickChips = [];
    wordEls = [];
    lastSpokenWordIdx = -1;

    const sp = getSpeech(slide);
    const paragraphs = extractSpeechParagraphs(sp);

    if (paragraphs.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'pv-notes-empty';
      empty.textContent = 'No speaker notes for this slide.';
      el.notesBody.appendChild(empty);
      buildBridge(slide, sp);
      return;
    }

    const counter = { wi: 0, ck: 0 };

    function openBeat(idx) {
      const div = document.createElement('div');
      div.className = 'pv-beat';
      div.dataset.beat = String(idx);
      const rec = { el: div, firstWordIdx: null, wordCount: 0, activeP: null };
      el.notesBody.appendChild(div);
      beatRecords.push(rec);
      return rec;
    }

    function ensureP(rec) {
      if (!rec.activeP) {
        rec.activeP = document.createElement('p');
        rec.el.appendChild(rec.activeP);
      }
      return rec.activeP;
    }

    let curBeat = openBeat(0);

    for (let pi = 0; pi < paragraphs.length; pi++) {
      const raw = paragraphs[pi];
      curBeat.activeP = null;
      CLICK_RE.lastIndex = 0;
      let cursor = 0;
      let match;

      while ((match = CLICK_RE.exec(raw)) !== null) {
        const before = raw.slice(cursor, match.index);
        if (before.trim().length > 0) {
          appendWords(ensureP(curBeat), before.replace(/^\s+/, '').replace(/\s+$/, ' '), counter, curBeat);
        } else if (before.length > 0 && curBeat.activeP) {
          curBeat.activeP.appendChild(document.createTextNode(' '));
        }

        const chip = document.createElement('span');
        chip.className = 'pv-ck';
        chip.dataset.ck = String(counter.ck);
        chip.textContent = 'CLICK';
        const prevP = curBeat.el.lastElementChild;
        const targetP = curBeat.activeP
          || (prevP && prevP.tagName === 'P' ? prevP : ensureP(curBeat));
        targetP.appendChild(chip);
        clickChips.push(chip);
        counter.ck += 1;

        if (curBeat.firstWordIdx === null) curBeat.firstWordIdx = counter.wi;
        curBeat = openBeat(beatRecords.length);
        cursor = match.index + match[0].length;
      }

      const tail = raw.slice(cursor).trim();
      if (tail.length > 0) {
        appendWords(ensureP(curBeat), tail, counter, curBeat);
      }
    }

    for (let i = 0; i < beatRecords.length; i++) {
      if (beatRecords[i].firstWordIdx === null) {
        beatRecords[i].firstWordIdx = Math.min(counter.wi, Math.max(0, wordEls.length - 1));
      }
    }

    buildBridge(slide, sp);
  }

  function buildBridge(slide, sp) {
    const nextSlide = slide ? slides[slide.idx + 1] : null;
    if (!nextSlide) {
      el.bridge.hidden = true;
      el.bridge.textContent = '';
      return;
    }

    const title = (nextSlide.title || '').trim() || ('Slide ' + (nextSlide.idx + 1));
    let cue = sp && typeof sp.bridge === 'string' ? sp.bridge.trim() : '';
    if (!cue) {
      const nextSp = getSpeech(nextSlide);
      const nextParas = extractSpeechParagraphs(nextSp);
      const plain = nextParas.join(' ').replace(CLICK_RE, ' ').replace(/\s+/g, ' ').trim();
      if (plain) {
        const words = plain.split(' ');
        cue = words.slice(0, 12).join(' ') + (words.length > 12 ? '…' : '');
      }
    }

    el.bridge.textContent = '';
    el.bridge.appendChild(document.createTextNode('→ Next: '));
    const titleSpan = document.createElement('span');
    titleSpan.className = 'pv-bridge-title';
    titleSpan.textContent = title;
    el.bridge.appendChild(titleSpan);
    if (cue) {
      el.bridge.appendChild(document.createTextNode(' · ' + cue));
    }
    el.bridge.hidden = false;
  }

  function applyBeatClasses(step) {
    const clampedStep = beatRecords.length > 0 ? clamp(step, 0, beatRecords.length - 1) : 0;
    for (let i = 0; i < beatRecords.length; i++) {
      const b = beatRecords[i].el;
      b.classList.toggle('is-active', i === clampedStep);
      b.classList.toggle('is-done', i < clampedStep);
      b.classList.toggle('is-next', i > clampedStep);
    }
    for (let i = 0; i < clickChips.length; i++) {
      clickChips[i].classList.toggle('done', i < step);
    }
  }

  function readEyeLineRatio() {
    try {
      const raw = getComputedStyle(el.notesPane).getPropertyValue('--pv-eyeline').trim();
      const val = parseFloat(raw);
      if (Number.isFinite(val) && val > 0 && val < 1) return val;
    } catch (_) {}
    return 0.28;
  }

  function recalcScrollMetrics() {
    const sc = el.notesScroll;
    const ch = sc.clientHeight;
    maxScroll = Math.max(0, sc.scrollHeight - ch);
    eyeLinePx = ch * readEyeLineRatio();
    scrollY = clamp(scrollY, 0, maxScroll);
    paceSegments = [];

    if (maxScroll <= 0) return;

    const curSlide = slides[state.idx];
    const dur = slideDuration(curSlide);
    const graceSec = Math.min(3.0, dur * 0.11);
    const tailSec = Math.min(4.0, dur * 0.10);
    const activeDur = Math.max(4, dur - graceSec - tailSec);

    if (beatRecords.length <= 1) {
      paceSegments.push({ y0: 0, y1: maxScroll, rate: maxScroll / activeDur });
      return;
    }

    let totalWords = 0;
    const weights = new Array(beatRecords.length);
    for (let i = 0; i < beatRecords.length; i++) {
      weights[i] = Math.max(1, beatRecords[i].wordCount);
      totalWords += weights[i];
    }

    const scRect = sc.getBoundingClientRect();
    let prevY = 0;
    let prevT = 0;
    let cumT = 0;

    for (let i = 0; i < beatRecords.length; i++) {
      cumT += activeDur * (weights[i] / totalWords);
      let nextY = maxScroll;
      if (i + 1 < beatRecords.length) {
        const bRect = beatRecords[i + 1].el.getBoundingClientRect();
        const relTop = bRect.top - scRect.top + sc.scrollTop;
        nextY = clamp(relTop - eyeLinePx, prevY, maxScroll);
      }
      if (nextY > prevY + 1) {
        paceSegments.push({
          y0: prevY,
          y1: nextY,
          rate: (nextY - prevY) / Math.max(0.5, cumT - prevT),
        });
        prevY = nextY;
        prevT = cumT;
      }
    }

    if (maxScroll > prevY + 1) {
      paceSegments.push({
        y0: prevY,
        y1: maxScroll,
        rate: (maxScroll - prevY) / Math.max(0.5, activeDur - prevT),
      });
    }

    if (paceSegments.length === 0) {
      paceSegments.push({ y0: 0, y1: maxScroll, rate: maxScroll / activeDur });
    }
  }

  function currentPxPerSec(y) {
    if (maxScroll <= 0 || paceSegments.length === 0) return 0;
    for (let i = 0; i < paceSegments.length; i++) {
      const seg = paceSegments[i];
      if (y <= seg.y1 || i === paceSegments.length - 1) {
        return seg.rate * prefs.speed;
      }
    }
    return 0;
  }

  function writeScrollY(y) {
    scrollY = clamp(y, 0, maxScroll);
    el.notesScroll.scrollTop = scrollY;
    lastWrittenScrollTop = el.notesScroll.scrollTop;
  }

  function scheduleWake(delayMs) {
    clearTimeout(scrollWakeTimer);
    scrollWakeTimer = setTimeout(() => {
      ensureScrollLoop();
    }, Math.max(20, Math.ceil(delayMs) + 16));
  }

  function updateScrollIndicator(now) {
    const timedActive = autoOn
      && !voice.active
      && maxScroll > 0
      && scrollY < maxScroll - 0.5
      && now >= graceUntilTs
      && now >= manualPauseUntilTs;
    el.notesPane.classList.toggle('is-scrolling', timedActive || lerpTargetY !== null);
  }

  function ensureScrollLoop() {
    const now = performance.now();
    const needsLerp = lerpTargetY !== null;
    const needsAuto = autoOn && !voice.active && maxScroll > 0 && scrollY < maxScroll - 0.5;

    if (!needsLerp && !needsAuto) {
      updateScrollIndicator(now);
      return;
    }

    if (!needsLerp && needsAuto) {
      const waitUntil = Math.max(graceUntilTs, manualPauseUntilTs);
      if (now < waitUntil) {
        updateScrollIndicator(now);
        scheduleWake(waitUntil - now);
        return;
      }
    }

    if (!scrollRafId) {
      scrollLastTs = 0;
      scrollRafId = requestAnimationFrame(scrollTick);
    }
  }

  function scrollTick(ts) {
    scrollRafId = 0;
    const dt = scrollLastTs ? Math.min(0.1, (ts - scrollLastTs) / 1000) : 0;
    scrollLastTs = ts;

    if (Math.abs(el.notesScroll.scrollTop - lastWrittenScrollTop) > DRIFT_THRESHOLD_PX) {
      scrollY = el.notesScroll.scrollTop;
      lastWrittenScrollTop = scrollY;
      lerpTargetY = null;
      manualPauseUntilTs = ts + MANUAL_PAUSE_MS;
    }

    if (lerpTargetY !== null) {
      const target = clamp(lerpTargetY, 0, maxScroll);
      const diff = target - scrollY;
      if (reducedMotionMQ.matches || Math.abs(diff) < 0.6) {
        writeScrollY(target);
        lerpTargetY = null;
      } else if (dt > 0) {
        writeScrollY(scrollY + diff * (1 - Math.exp(-9 * dt)));
      }
    } else if (autoOn && !voice.active && maxScroll > 0 && scrollY < maxScroll - 0.5) {
      const waitUntil = Math.max(graceUntilTs, manualPauseUntilTs);
      if (ts < waitUntil) {
        updateScrollIndicator(ts);
        scheduleWake(waitUntil - ts);
        return;
      }
      if (dt > 0) {
        const rate = currentPxPerSec(scrollY);
        if (rate > 0) {
          writeScrollY(scrollY + rate * dt);
        }
      }
    }

    updateScrollIndicator(ts);
    const keepGoing = lerpTargetY !== null
      || (autoOn && !voice.active && maxScroll > 0 && scrollY < maxScroll - 0.5 && ts >= Math.max(graceUntilTs, manualPauseUntilTs));
    if (keepGoing) {
      scrollRafId = requestAnimationFrame(scrollTick);
    }
  }

  function onManualScrollIntent() {
    scrollY = el.notesScroll.scrollTop;
    lastWrittenScrollTop = scrollY;
    lerpTargetY = null;
    const now = performance.now();
    manualPauseUntilTs = now + MANUAL_PAUSE_MS;
    updateScrollIndicator(now);
    if (autoOn && !voice.active && maxScroll > 0 && scrollY < maxScroll - 0.5) {
      scheduleWake(MANUAL_PAUSE_MS);
    }
  }

  function scrollToElement(node) {
    if (!node || maxScroll <= 0) return;
    const scRect = el.notesScroll.getBoundingClientRect();
    const nRect = node.getBoundingClientRect();
    const relTop = nRect.top - scRect.top + el.notesScroll.scrollTop;
    lerpTargetY = clamp(relTop - eyeLinePx, 0, maxScroll);
    ensureScrollLoop();
  }

  function updateNotesForState() {
    const curSlide = slides[state.idx] || null;
    if (!curSlide) {
      el.slideTitle.textContent = '';
      el.slideDur.textContent = '';
      el.notesBody.textContent = '';
      el.bridge.hidden = true;
      lastRenderedIdx = -1;
      lastRenderedStep = -1;
      return;
    }

    const title = (curSlide.title || '').trim();
    el.slideTitle.textContent = title;
    el.slideTitle.title = title;
    const dur = slideDuration(curSlide);
    el.slideDur.textContent = fmtMSS(dur);

    if (curSlide.idx !== lastRenderedIdx) {
      lastRenderedIdx = curSlide.idx;
      lastRenderedStep = state.step;
      buildNotes(curSlide);
      applyBeatClasses(state.step);
      lerpTargetY = null;
      manualPauseUntilTs = 0;
      writeScrollY(0);
      recalcScrollMetrics();
      if (state.step > 0 && beatRecords.length > 0) {
        const beat = beatRecords[clamp(state.step, 0, beatRecords.length - 1)];
        const scRect = el.notesScroll.getBoundingClientRect();
        const bRect = beat.el.getBoundingClientRect();
        const relTop = bRect.top - scRect.top + el.notesScroll.scrollTop;
        writeScrollY(clamp(relTop - eyeLinePx, 0, maxScroll));
      }
      graceUntilTs = performance.now() + Math.min(3000, dur * 110);
      ensureScrollLoop();
    } else if (state.step !== lastRenderedStep) {
      lastRenderedStep = state.step;
      applyBeatClasses(state.step);
      if (beatRecords.length > 0) {
        const beatIdx = clamp(state.step, 0, beatRecords.length - 1);
        const beat = beatRecords[beatIdx];
        const now = performance.now();
        const voiceSpeaking = voice.active && (now - lastVoiceMatchTs < 2000);
        if (now >= manualPauseUntilTs && !voiceSpeaking) {
          recalcScrollMetrics();
          scrollToElement(beat.el);
        }
        if (curSlide.id) {
          send('VOICE_SYNC_CURSOR', { slideId: curSlide.id, wordIdx: beat.firstWordIdx || 0 });
        }
      }
    }
  }

  // ── Voice Sync & Document PiP ─────────────────────────────────────────────

  function updateVoiceAndPipUI() {
    if (!voice.supported) {
      el.voiceDot.hidden = true;
    } else {
      el.voiceDot.hidden = false;
      let st = 'idle';
      let txt = 'Mic';
      if (voice.active || voice.status === 'active' || voice.status === 'listening') {
        st = 'active';
      } else if (voice.status === 'checking' || voice.status === 'loading' || voice.status === 'downloading' || voice.status === 'installing') {
        st = 'loading';
        txt = 'Loading…';
      } else if (
        voice.status === 'needs-http'
        || voice.status === 'unavailable'
        || voice.status === 'unsupported'
        || voice.status === 'error'
        || voice.status === 'denied'
      ) {
        st = 'unavailable';
      }
      el.voiceDot.dataset.state = st;
      if (el.voiceLabel) el.voiceLabel.textContent = txt;
      el.voiceDot.title = voice.reason
        ? 'Voice sync: ' + voice.reason + ' (Shift+S)'
        : (st === 'active' ? 'Voice sync active (Shift+S)' : 'Toggle on-device voice sync (Shift+S)');
    }
    el.notesPane.classList.toggle('is-voice', !!voice.active);

    if (!pip.supported) {
      el.pipBtn.hidden = true;
    } else {
      el.pipBtn.hidden = false;
      el.pipBtn.setAttribute('aria-pressed', pip.active ? 'true' : 'false');
    }
  }

  function handleVoiceStatus(p, fromVoiceEvent) {
    const wasActive = !!voice.active;
    voice = {
      supported: p.supported !== undefined ? !!p.supported : voice.supported,
      active: p.active !== undefined ? !!p.active : false,
      status: typeof p.status === 'string' ? p.status : (p.active ? 'active' : 'idle'),
      reason: typeof p.reason === 'string' ? p.reason : '',
    };
    updateVoiceAndPipUI();

    const isRejected = voice.status === 'needs-http'
      || voice.status === 'unavailable'
      || voice.status === 'unsupported'
      || voice.status === 'error'
      || voice.status === 'denied';
    if (isRejected && voice.reason && (pendingVoiceClick || voice.reason !== lastVoiceReasonShown)) {
      lastVoiceReasonShown = voice.reason;
      showStatusToast(voice.reason, 4500);
    }
    if (fromVoiceEvent) {
      pendingVoiceClick = false;
    }

    if (wasActive && !voice.active && autoOn) {
      ensureScrollLoop();
    } else if (!wasActive && voice.active) {
      updateScrollIndicator(performance.now());
    }
  }

  function handleVoiceMatch(p) {
    const curSlide = slides[state.idx];
    if (!curSlide || !p || p.slideId !== curSlide.id) return;
    if (wordEls.length === 0) return;

    const rawIdx = Number(p.wordIdx);
    if (!Number.isFinite(rawIdx)) return;
    const wi = clamp(Math.floor(rawIdx), 0, wordEls.length - 1);
    const interim = !!p.interim;
    lastVoiceMatchTs = performance.now();

    if (lastSpokenWordIdx >= 0 && lastSpokenWordIdx < wordEls.length) {
      wordEls[lastSpokenWordIdx].classList.remove('is-spoken-cur', 'is-interim');
    }
    if (wi > lastSpokenWordIdx) {
      for (let i = Math.max(0, lastSpokenWordIdx); i < wi; i++) {
        wordEls[i].classList.add('is-spoken');
      }
    } else if (wi < lastSpokenWordIdx) {
      for (let i = wi; i <= lastSpokenWordIdx; i++) {
        wordEls[i].classList.remove('is-spoken');
      }
    }

    const curWord = wordEls[wi];
    curWord.classList.remove('is-spoken');
    curWord.classList.add('is-spoken-cur');
    curWord.classList.toggle('is-interim', interim);
    lastSpokenWordIdx = wi;

    if (performance.now() >= manualPauseUntilTs) {
      scrollToElement(curWord);
    }
  }

  // ── Multi-Speaker Tracking ────────────────────────────────────────────────

  function buildSpeakerMap() {
    speakerMap = new Map();
    const order = [];
    for (let i = 0; i < slides.length; i++) {
      const name = (slides[i].speaker || '').trim();
      if (!name) continue;
      if (!speakerMap.has(name)) {
        const color = SPEAKER_PALETTE[order.length % SPEAKER_PALETTE.length];
        speakerMap.set(name, { name, color, indices: [] });
        order.push(name);
      }
      speakerMap.get(name).indices.push(slides[i].idx);
    }
    multiSpeaker = order.length > 1;
    if (!multiSpeaker) {
      el.speakerBar.hidden = true;
    }
  }

  function renderSpeakerItem(container, color, text) {
    container.textContent = '';
    const dot = document.createElement('span');
    dot.className = 'pv-dot';
    dot.style.background = color;
    container.appendChild(dot);
    container.appendChild(document.createTextNode(text));
  }

  function updateSpeakerUI(nowMs) {
    if (!multiSpeaker) {
      el.speakerBar.hidden = true;
      return;
    }
    const curSlide = slides[state.idx];
    if (!curSlide) {
      el.speakerBar.hidden = true;
      return;
    }

    const elapsedMs = getElapsedMs(nowMs);
    const slideElapsedSec = Math.max(0, (elapsedMs - slideEnteredElapsedMs) / 1000);
    const curDur = slideDuration(curSlide);
    const curRemSec = Math.max(0, curDur - slideElapsedSec);

    const curName = (curSlide.speaker || '').trim();
    const curInfo = curName ? speakerMap.get(curName) : null;
    if (curInfo) {
      const ordinal = curInfo.indices.indexOf(curSlide.idx) + 1;
      let remTotal = curRemSec;
      for (let i = curSlide.idx + 1; i < slides.length; i++) {
        if ((slides[i].speaker || '').trim() === curName) {
          remTotal += slideDuration(slides[i]);
        }
      }
      renderSpeakerItem(
        el.speakerCur,
        curInfo.color,
        curName + ' · ' + ordinal + '/' + curInfo.indices.length + ' · ' + fmtMSS(Math.round(remTotal)) + ' left'
      );
      el.speakerCur.hidden = false;
    } else {
      el.speakerCur.hidden = true;
    }

    const nextSlide = slides[curSlide.idx + 1];
    const nextName = nextSlide ? (nextSlide.speaker || '').trim() : '';
    const nextInfo = nextName && nextName !== curName ? speakerMap.get(nextName) : null;
    if (nextInfo) {
      renderSpeakerItem(
        el.speakerNext,
        nextInfo.color,
        'Next: ' + nextName + ' · ~' + fmtMSS(Math.round(curRemSec))
      );
      el.speakerNext.hidden = false;
    } else {
      el.speakerNext.hidden = true;
    }

    el.speakerBar.hidden = el.speakerCur.hidden && el.speakerNext.hidden;
  }

  // ── Pro Pacing HUD & Progress Hairline ────────────────────────────────────

  function buildProgressBar() {
    el.progSlides.textContent = '';
    progSegs = [];
    progFills = [];
    cumBeforeSec = [];
    totalSpokenSec = 0;

    for (let i = 0; i < slides.length; i++) {
      cumBeforeSec.push(totalSpokenSec);
      const dur = slideDuration(slides[i]);
      totalSpokenSec += dur;

      const seg = document.createElement('div');
      seg.className = 'pv-prog-seg';
      seg.style.flexGrow = String(dur);
      const fill = document.createElement('div');
      fill.className = 'pv-prog-fill';
      seg.appendChild(fill);
      el.progSlides.appendChild(seg);
      progSegs.push(seg);
      progFills.push(fill);
    }
  }

  function startTimer() {
    if (timer.running) return;
    timer.startedAt = Date.now();
    timer.running = true;
    persistTimer();
    updateTimerAndProgress();
  }

  function pauseTimer() {
    if (!timer.running) return;
    timer.pausedAccumMs += Math.max(0, Date.now() - timer.startedAt);
    timer.running = false;
    persistTimer();
    updateTimerAndProgress();
  }

  function toggleTimer() {
    if (timer.running) pauseTimer();
    else startTimer();
  }

  function resetTimer() {
    timer.startedAt = 0;
    timer.pausedAccumMs = 0;
    timer.running = false;
    slideEnteredElapsedMs = 0;
    persistTimer();
    updateTimerAndProgress();
  }

  function cycleTimerMode() {
    timer.timerMode = (timer.timerMode + 1) % 3;
    persistTimer();
    updateTimerAndProgress();
  }

  function updateTimerAndProgress() {
    const now = Date.now();
    const elapsedMs = getElapsedMs(now);
    const elapsedSec = elapsedMs / 1000;
    const hasStarted = timer.running || timer.pausedAccumMs > 0;
    const curSlide = slides[state.idx];
    const curDur = curSlide ? slideDuration(curSlide) : 45;
    const slideElapsedSec = hasStarted ? Math.max(0, (elapsedMs - slideEnteredElapsedMs) / 1000) : 0;

    el.start.textContent = timer.running ? 'Pause' : (hasStarted ? 'Resume' : 'Start');

    const totalSlotSec = Number(config.totalSlotSec) || 0;
    const isEndOfDeck = slides.length > 0 && state.nextTarget === null;
    const inQA = totalSlotSec > totalSpokenSec && isEndOfDeck;
    const spokenRemSec = totalSpokenSec - elapsedSec;

    if (inQA) {
      const qaRem = Math.round(totalSlotSec - elapsedSec);
      el.timer.textContent = 'Q&A ' + (qaRem >= 0 ? fmtMMSS(qaRem) : '-' + fmtMMSS(-qaRem));
      el.timer.dataset.pace = qaRem < 60 ? 'urgent' : (qaRem <= 120 ? 'behind' : 'ok');
      el.timer.title = 'Q&A remaining in ' + fmtMMSS(totalSlotSec) + ' slot';
    } else if (timer.timerMode === 0) {
      el.timer.textContent = fmtMMSS(elapsedSec) + ' / ' + fmtMMSS(totalSpokenSec);
      el.timer.title = 'Elapsed / spoken budget (click or T to cycle)';
    } else if (timer.timerMode === 1) {
      const r = Math.round(spokenRemSec);
      el.timer.textContent = r >= 0 ? '-' + fmtMMSS(r) : '+' + fmtMMSS(-r);
      el.timer.title = 'Remaining spoken budget (click or T to cycle)';
    } else {
      const before = cumBeforeSec[state.idx] || 0;
      const expected = before + Math.min(curDur, slideElapsedSec);
      const delta = Math.round(expected - elapsedSec);
      el.timer.textContent = (delta >= 0 ? '+' : '-') + fmtMSS(Math.abs(delta));
      el.timer.title = 'Delta vs cumulative budget (click or T to cycle)';
    }

    if (!inQA) {
      if (!hasStarted || totalSpokenSec <= 0) {
        el.timer.dataset.pace = 'idle';
      } else {
        const before = cumBeforeSec[state.idx] || 0;
        const expected = before + Math.min(curDur, slideElapsedSec);
        const delta = expected - elapsedSec;
        if (spokenRemSec < 60) el.timer.dataset.pace = 'urgent';
        else if (delta < -45) el.timer.dataset.pace = 'behind';
        else if (delta > 45) el.timer.dataset.pace = 'ahead';
        else el.timer.dataset.pace = 'ok';
      }
    }

    // Wall-clock + ETA
    const nowDate = new Date(now);
    const nowStr = fmtClock(nowDate);
    if (slides.length > 0 && (totalSpokenSec > 0 || totalSlotSec > 0)) {
      const etaRem = inQA ? Math.max(0, totalSlotSec - elapsedSec) : Math.max(0, spokenRemSec);
      const etaStr = fmtClock(new Date(now + etaRem * 1000));
      el.clock.textContent = nowStr + ' · ' + etaStr;
    } else {
      el.clock.textContent = nowStr;
    }

    // Progress hairline
    for (let i = 0; i < progSegs.length; i++) {
      const seg = progSegs[i];
      const fill = progFills[i];
      if (i < state.idx) {
        seg.classList.remove('is-active', 'is-over');
        fill.style.width = '100%';
      } else if (i === state.idx) {
        const pct = curDur > 0 ? clamp((slideElapsedSec / curDur) * 100, 0, 100) : 0;
        seg.classList.add('is-active');
        seg.classList.toggle('is-over', slideElapsedSec > curDur);
        fill.style.width = pct.toFixed(1) + '%';
      } else {
        seg.classList.remove('is-active', 'is-over');
        fill.style.width = '0%';
      }
    }

    const refTotal = inQA ? totalSlotSec : totalSpokenSec;
    const globalPct = refTotal > 0 ? clamp((elapsedSec / refTotal) * 100, 0, 100) : 0;
    el.progTimeFill.style.width = globalPct.toFixed(2) + '%';

    updateSpeakerUI(now);
  }

  // ── Private Overview Grid ─────────────────────────────────────────────────

  function buildOverviewGrid() {
    el.ovGrid.textContent = '';
    ovTiles = [];
    const padLen = slides.length >= 100 ? 3 : 2;

    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pv-ov-tile';
      btn.dataset.idx = String(s.idx);

      const thumb = document.createElement('div');
      thumb.className = 'pv-ov-thumb';
      const host = document.createElement('div');
      host.className = 'pv-host';
      thumb.appendChild(host);

      const meta = document.createElement('div');
      meta.className = 'pv-ov-meta';

      const num = document.createElement('span');
      num.className = 'pv-ov-num pv-num';
      num.textContent = String(s.idx + 1).padStart(padLen, '0');
      meta.appendChild(num);

      if (multiSpeaker) {
        const spName = (s.speaker || '').trim();
        const info = spName ? speakerMap.get(spName) : null;
        if (info) {
          const dot = document.createElement('span');
          dot.className = 'pv-dot';
          dot.style.background = info.color;
          dot.title = info.name;
          meta.appendChild(dot);
        }
      }

      const title = document.createElement('span');
      title.className = 'pv-ov-title';
      title.textContent = (s.title || '').trim() || ('Slide ' + (s.idx + 1));
      meta.appendChild(title);

      const dur = document.createElement('span');
      dur.className = 'pv-ov-dur pv-num';
      dur.textContent = fmtMSS(slideDuration(s));
      meta.appendChild(dur);

      btn.appendChild(thumb);
      btn.appendChild(meta);

      const slot = createPreviewSlot(host);
      applyPreviewStyle(slot);
      renderPreviewSlot(slot, s, s.idx === state.idx ? state.step : 0);

      btn.addEventListener('click', () => {
        sendCmd('go', { idx: s.idx, step: 0 });
        setOverviewOpen(false);
        btn.blur();
      });

      el.ovGrid.appendChild(btn);
      ovTiles.push({ btn, thumb, host, slot, idx: s.idx });
    }
    ovBuilt = true;
  }

  function syncOverviewSelection() {
    for (let i = 0; i < ovTiles.length; i++) {
      const t = ovTiles[i];
      t.btn.classList.toggle('is-current', t.idx === state.idx);
      t.btn.classList.toggle('is-focused', t.idx === ovFocusIdx);
      if (t.idx === state.idx && slides[t.idx]) {
        renderPreviewSlot(t.slot, slides[t.idx], state.step);
      }
    }
    if (ovTiles[ovFocusIdx]) {
      ovTiles[ovFocusIdx].btn.scrollIntoView({ block: 'nearest' });
    }
  }

  function overviewColumns() {
    if (ovTiles.length < 2) return 1;
    const firstTop = ovTiles[0].btn.offsetTop;
    let cols = 1;
    while (cols < ovTiles.length && ovTiles[cols].btn.offsetTop === firstTop) {
      cols += 1;
    }
    return Math.max(1, cols);
  }

  function setOverviewOpen(open) {
    overviewOpen = !!open && slides.length > 0;
    el.overview.hidden = !overviewOpen;
    el.slidesBtn.setAttribute('aria-expanded', overviewOpen ? 'true' : 'false');
    if (overviewOpen) {
      if (!ovBuilt) buildOverviewGrid();
      ovFocusIdx = clamp(state.idx, 0, Math.max(0, slides.length - 1));
      syncOverviewSelection();
      requestAnimationFrame(scaleAllPreviews);
    }
  }

  function setHelpOpen(open) {
    helpOpen = !!open;
    el.helpModal.hidden = !helpOpen;
  }

  // ── Layout, Split Gutter, Speed & Font ────────────────────────────────────

  function applyPrefs() {
    el.main.dataset.layout = prefs.layout;
    el.main.style.setProperty('--split', prefs.split.toFixed(2) + '%');
    el.gutter.setAttribute('aria-valuenow', String(Math.round(prefs.split)));
    el.notesPane.style.setProperty('--pv-font-size', prefs.fontSize + 'px');
    el.spdVal.textContent = prefs.speed.toFixed(1) + '×';
    requestAnimationFrame(() => {
      scaleAllPreviews();
      recalcScrollMetrics();
      ensureScrollLoop();
    });
  }

  function setSplit(pct) {
    prefs.split = clamp(pct, SPLIT_MIN, SPLIT_MAX);
    el.main.style.setProperty('--split', prefs.split.toFixed(2) + '%');
    el.gutter.setAttribute('aria-valuenow', String(Math.round(prefs.split)));
    scaleHost(el.curBox, el.curHost);
    scaleHost(el.nextBox, el.nextHost);
  }

  function cycleLayout() {
    const i = LAYOUTS.indexOf(prefs.layout);
    prefs.layout = LAYOUTS[(i + 1) % LAYOUTS.length];
    persistPrefs();
    applyPrefs();
    showStatusToast('Layout: ' + prefs.layout, 1400);
  }

  function adjustSpeed(delta) {
    prefs.speed = clamp(Math.round((prefs.speed + delta) * 10) / 10, SPEED_MIN, SPEED_MAX);
    el.spdVal.textContent = prefs.speed.toFixed(1) + '×';
    persistPrefs();
  }

  function adjustFont(delta) {
    prefs.fontSize = clamp(prefs.fontSize + delta, FONT_MIN, FONT_MAX);
    el.notesPane.style.setProperty('--pv-font-size', prefs.fontSize + 'px');
    persistPrefs();
    recalcScrollMetrics();
  }

  // Split-pane pointer drag
  let draggingGutter = false;

  el.gutter.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || prefs.layout !== 'balanced') return;
    draggingGutter = true;
    el.gutter.classList.add('is-dragging');
    try { el.gutter.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });

  el.gutter.addEventListener('pointermove', (e) => {
    if (!draggingGutter) return;
    const rect = el.main.getBoundingClientRect();
    if (rect.width <= 0) return;
    setSplit(((e.clientX - rect.left) / rect.width) * 100);
  });

  function endGutterDrag(e) {
    if (!draggingGutter) return;
    draggingGutter = false;
    el.gutter.classList.remove('is-dragging');
    if (e && e.pointerId !== undefined) {
      try { el.gutter.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    el.gutter.blur();
    persistPrefs();
    recalcScrollMetrics();
  }

  el.gutter.addEventListener('pointerup', endGutterDrag);
  el.gutter.addEventListener('pointercancel', endGutterDrag);
  el.gutter.addEventListener('dblclick', () => {
    if (prefs.layout !== 'balanced') return;
    setSplit(SPLIT_DEFAULT);
    persistPrefs();
    recalcScrollMetrics();
  });

  // ── Incoming INIT & STATE Handlers ────────────────────────────────────────

  function normalizeState(raw) {
    const total = slides.length || Math.max(0, Number(raw.total) || 0);
    const idx = total > 0 ? clamp(Number(raw.idx) || 0, 0, total - 1) : 0;
    const curSlide = slides[idx];
    const maxSteps = Math.max(0, Number(raw.maxSteps !== undefined ? raw.maxSteps : (curSlide ? curSlide.steps : 0)) || 0);
    const step = clamp(Number(raw.step) || 0, 0, maxSteps);
    let nextTarget = raw.nextTarget;
    if (nextTarget === undefined) {
      if (step < maxSteps) nextTarget = { idx, step: step + 1 };
      else if (idx + 1 < total) nextTarget = { idx: idx + 1, step: 0 };
      else nextTarget = null;
    } else if (nextTarget !== null) {
      nextTarget = { idx: Number(nextTarget.idx) || 0, step: Number(nextTarget.step) || 0 };
    }
    return {
      idx,
      step,
      total,
      slideId: typeof raw.slideId === 'string' ? raw.slideId : (curSlide ? curSlide.id : ''),
      maxSteps,
      isTransitioning: !!raw.isTransitioning,
      lockMs: Number(raw.lockMs) || 0,
      nextTarget,
    };
  }

  function handleInit(p) {
    initReceived = true;
    clearInterval(helloTimer);
    lastPongAt = Date.now();

    config = p.config && typeof p.config === 'object' ? p.config : {};
    if (typeof config.deckId === 'string' && config.deckId) {
      deckId = config.deckId;
    }
    if (typeof config.title === 'string' && config.title.trim()) {
      document.title = 'Presenter · ' + config.title.trim();
    }
    attachSyncChannel(deckId);
    loadTimer();

    slides = Array.isArray(p.slides)
      ? p.slides.map((s, i) => ({
          idx: typeof s.idx === 'number' ? s.idx : i,
          id: typeof s.id === 'string' ? s.id : ('slide-' + (i + 1)),
          title: typeof s.title === 'string' ? s.title : '',
          steps: Math.max(0, Number(s.steps) || 0),
          dark: !!s.dark,
          speaker: typeof s.speaker === 'string' ? s.speaker : '',
          durationSec: slideDuration(s),
          html: typeof s.html === 'string' ? s.html : '',
        }))
      : [];

    speechData = p.speech !== undefined ? p.speech : null;
    installDeckFontsAndCss(p.headFontsHtml, p.styleCss);
    buildSpeakerMap();
    buildProgressBar();

    ovBuilt = false;
    lastRenderedIdx = -1;
    lastRenderedStep = -1;

    if (p.voice && typeof p.voice === 'object') {
      voice = {
        supported: !!p.voice.supported,
        active: !!p.voice.active,
        status: typeof p.voice.status === 'string' ? p.voice.status : (p.voice.active ? 'active' : 'idle'),
        reason: typeof p.voice.reason === 'string' ? p.voice.reason : '',
      };
    }
    if (p.pip && typeof p.pip === 'object') {
      pip = {
        supported: !!p.pip.supported,
        active: !!p.pip.active,
      };
    }
    updateVoiceAndPipUI();

    hasState = false;
    if (p.state && typeof p.state === 'object') {
      handleState(p.state, true);
    } else {
      handleState({ idx: 0, step: 0, total: slides.length }, true);
    }

    if (overviewOpen) {
      buildOverviewGrid();
      syncOverviewSelection();
      requestAnimationFrame(scaleAllPreviews);
    }

    send('PING', { ts: Date.now() });
    updateSyncUI();
  }

  function handleState(raw, fromInit) {
    const prev = hasState ? state : null;
    const next = normalizeState(raw);
    state = next;
    hasState = true;

    if (raw.voice && typeof raw.voice === 'object') {
      handleVoiceStatus(raw.voice);
    }
    if (raw.pip && typeof raw.pip === 'object') {
      pip = {
        supported: raw.pip.supported !== undefined ? !!raw.pip.supported : pip.supported,
        active: !!raw.pip.active,
      };
      updateVoiceAndPipUI();
    }

    // Auto-start timer on first forward advance when elapsed is 0
    if (!fromInit && prev && !timer.running && timer.pausedAccumMs === 0) {
      const advanced = next.idx > prev.idx || (next.idx === prev.idx && next.step > prev.step);
      if (advanced) {
        startTimer();
      }
    }

    if (!prev || next.idx !== prev.idx) {
      slideEnteredElapsedMs = getElapsedMs();
    }

    el.pos.textContent = next.total > 0 ? (next.idx + 1) + ' / ' + next.total : '— / —';
    setReadyState(next.isTransitioning, next.lockMs);
    updatePreviewsUI();
    updateNotesForState();
    updateTimerAndProgress();

    if (overviewOpen) {
      ovFocusIdx = next.idx;
      syncOverviewSelection();
    }
  }

  // ── Digit-Jump Buffer ─────────────────────────────────────────────────────

  function clearJump() {
    jumpBuffer = '';
    clearTimeout(jumpTimer);
    jumpTimer = 0;
    el.jumpToast.hidden = true;
  }

  function commitJump() {
    if (!jumpBuffer) return;
    const num = parseInt(jumpBuffer, 10);
    clearJump();
    if (!Number.isFinite(num) || slides.length === 0) return;
    const target = clamp(num, 1, slides.length);
    sendCmd('go', { idx: target - 1, step: 0 });
  }

  function pushJumpDigit(digit) {
    if (slides.length === 0) return;
    if (jumpBuffer.length >= 3) return;
    jumpBuffer += digit;
    el.jumpToast.textContent = 'Go to ' + jumpBuffer + ' / ' + slides.length;
    el.jumpToast.hidden = false;
    clearTimeout(jumpTimer);
    jumpTimer = setTimeout(commitJump, JUMP_TIMEOUT_MS);
  }

  function handlePresenterKey() {
    if (window.opener && !window.opener.closed) {
      sendCmd('focusDeck');
      try { window.opener.focus(); } catch (_) {}
    } else {
      allowUnload = true;
      window.close();
    }
  }

  // ── Keyboard & Clicker Hardening ──────────────────────────────────────────

  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('#pv-bar button, #pv-notes-head button') : null;
    if (btn) btn.blur();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5') {
      e.preventDefault();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isEditable(e.target)) return;

    const key = e.key;
    const isSpace = key === ' ' || e.code === 'Space';
    if (key === 'PageUp' || key === 'PageDown' || isSpace) {
      e.preventDefault();
    }

    if (helpOpen) {
      if (key === 'Escape' || key === '?') {
        e.preventDefault();
        setHelpOpen(false);
      }
      return;
    }

    if (overviewOpen) {
      if (key === 'Escape' || key.toLowerCase() === 'o') {
        e.preventDefault();
        setOverviewOpen(false);
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        ovFocusIdx = clamp(ovFocusIdx + 1, 0, Math.max(0, slides.length - 1));
        syncOverviewSelection();
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        ovFocusIdx = clamp(ovFocusIdx - 1, 0, Math.max(0, slides.length - 1));
        syncOverviewSelection();
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        ovFocusIdx = clamp(ovFocusIdx + overviewColumns(), 0, Math.max(0, slides.length - 1));
        syncOverviewSelection();
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        ovFocusIdx = clamp(ovFocusIdx - overviewColumns(), 0, Math.max(0, slides.length - 1));
        syncOverviewSelection();
      } else if (key === 'Home') {
        e.preventDefault();
        ovFocusIdx = 0;
        syncOverviewSelection();
      } else if (key === 'End') {
        e.preventDefault();
        ovFocusIdx = Math.max(0, slides.length - 1);
        syncOverviewSelection();
      } else if (key === 'Enter' || isSpace) {
        e.preventDefault();
        sendCmd('go', { idx: ovFocusIdx, step: 0 });
        setOverviewOpen(false);
      }
      return;
    }

    if (jumpBuffer) {
      if (key === 'Escape') {
        e.preventDefault();
        clearJump();
        return;
      }
      if (key === 'Backspace') {
        e.preventDefault();
        jumpBuffer = jumpBuffer.slice(0, -1);
        if (!jumpBuffer) clearJump();
        else {
          el.jumpToast.textContent = 'Go to ' + jumpBuffer + ' / ' + slides.length;
          clearTimeout(jumpTimer);
          jumpTimer = setTimeout(commitJump, JUMP_TIMEOUT_MS);
        }
        return;
      }
      if (key === 'Enter') {
        e.preventDefault();
        commitJump();
        return;
      }
    }

    if (!e.shiftKey && /^[0-9]$/.test(key)) {
      e.preventDefault();
      pushJumpDigit(key);
      return;
    }

    if (e.target === el.gutter && prefs.layout === 'balanced') {
      if (key === 'ArrowLeft') {
        e.preventDefault();
        setSplit(prefs.split - 2);
        persistPrefs();
        return;
      }
      if (key === 'ArrowRight') {
        e.preventDefault();
        setSplit(prefs.split + 2);
        persistPrefs();
        return;
      }
    }

    const lower = key.toLowerCase();

    if (key === 'ArrowRight') {
      e.preventDefault();
      sendCmd(e.shiftKey ? 'nextSlide' : 'next');
    } else if (key === 'ArrowLeft') {
      e.preventDefault();
      sendCmd(e.shiftKey ? 'prevSlide' : 'prev');
    } else if (isSpace) {
      sendCmd(e.shiftKey ? 'prev' : 'next');
    } else if (key === 'PageDown' || key === 'Enter') {
      e.preventDefault();
      sendCmd('next');
    } else if (key === 'PageUp') {
      sendCmd('prev');
    } else if (key === 'Home') {
      e.preventDefault();
      sendCmd('go', { idx: 0, step: 0 });
    } else if (key === 'End') {
      e.preventDefault();
      if (slides.length > 0) sendCmd('go', { idx: slides.length - 1, step: 0 });
    } else if (lower === 'r' && !e.shiftKey) {
      e.preventDefault();
      sendCmd('replay');
    } else if (lower === 't' && !e.shiftKey) {
      e.preventDefault();
      cycleTimerMode();
    } else if (lower === 's' && e.shiftKey) {
      e.preventDefault();
      sendCmd('toggleVoice');
    } else if (key === '[') {
      e.preventDefault();
      adjustSpeed(-SPEED_STEP);
    } else if (key === ']') {
      e.preventDefault();
      adjustSpeed(SPEED_STEP);
    } else if (lower === 'v' && !e.shiftKey) {
      e.preventDefault();
      cycleLayout();
    } else if (lower === 'o' && !e.shiftKey) {
      e.preventDefault();
      setOverviewOpen(!overviewOpen);
    } else if (lower === 'p' && e.shiftKey) {
      e.preventDefault();
      sendCmd('togglePiP');
    } else if (lower === 'p' && !e.shiftKey) {
      e.preventDefault();
      handlePresenterKey();
    } else if (key === '?') {
      e.preventDefault();
      setHelpOpen(true);
    }
  });

  // ── Gamepad API (zero idle CPU) ───────────────────────────────────────────

  let gpRafId = 0;
  const gpPrev = new Map();
  const GP_NEXT = [0, 5, 7, 15];
  const GP_PREV = [1, 4, 6, 14];

  function hasConnectedGamepad() {
    if (typeof navigator.getGamepads !== 'function') return false;
    const pads = navigator.getGamepads();
    if (!pads) return false;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) return true;
    }
    return false;
  }

  function pollGamepads() {
    gpRafId = 0;
    if (!hasConnectedGamepad()) {
      gpPrev.clear();
      return;
    }
    const pads = navigator.getGamepads();
    const focused = document.hasFocus();
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) continue;
      const prev = gpPrev.get(pad.index) || [];
      const cur = pad.buttons.map((b) => !!(b && (b.pressed || b.value > 0.5)));
      if (focused) {
        for (let j = 0; j < GP_NEXT.length; j++) {
          const bi = GP_NEXT[j];
          if (cur[bi] && !prev[bi]) sendCmd('next');
        }
        for (let j = 0; j < GP_PREV.length; j++) {
          const bi = GP_PREV[j];
          if (cur[bi] && !prev[bi]) sendCmd('prev');
        }
      }
      gpPrev.set(pad.index, cur);
    }
    gpRafId = requestAnimationFrame(pollGamepads);
  }

  window.addEventListener('gamepadconnected', () => {
    if (!gpRafId) gpRafId = requestAnimationFrame(pollGamepads);
  });

  window.addEventListener('gamepaddisconnected', (e) => {
    if (e && e.gamepad) gpPrev.delete(e.gamepad.index);
    if (!hasConnectedGamepad() && gpRafId) {
      cancelAnimationFrame(gpRafId);
      gpRafId = 0;
    }
  });

  // ── UI Button Bindings & Observers ────────────────────────────────────────

  el.syncDot.addEventListener('click', () => {
    send('HELLO', {});
    send('PING', { ts: Date.now() });
    try {
      if (window.opener && !window.opener.closed) window.opener.focus();
    } catch (_) {}
  });

  el.prev.addEventListener('click', () => sendCmd('prev'));
  el.next.addEventListener('click', () => sendCmd('next'));
  el.slidesBtn.addEventListener('click', () => setOverviewOpen(!overviewOpen));
  el.timer.addEventListener('click', cycleTimerMode);
  el.start.addEventListener('click', toggleTimer);
  el.reset.addEventListener('click', resetTimer);
  el.spdDown.addEventListener('click', () => adjustSpeed(-SPEED_STEP));
  el.spdUp.addEventListener('click', () => adjustSpeed(SPEED_STEP));
  el.fontDown.addEventListener('click', () => adjustFont(-FONT_STEP));
  el.fontUp.addEventListener('click', () => adjustFont(FONT_STEP));
  el.replay.addEventListener('click', () => sendCmd('replay'));
  el.voiceDot.addEventListener('click', () => sendCmd('toggleVoice'));
  el.pipBtn.addEventListener('click', () => sendCmd('togglePiP'));

  el.helpClose.addEventListener('click', () => {
    setHelpOpen(false);
    el.helpClose.blur();
  });
  el.helpModal.addEventListener('click', (e) => {
    if (e.target === el.helpModal) setHelpOpen(false);
  });

  el.notesScroll.addEventListener('wheel', onManualScrollIntent, { passive: true });
  el.notesScroll.addEventListener('touchstart', onManualScrollIntent, { passive: true });
  el.notesScroll.addEventListener('scroll', () => {
    if (Math.abs(el.notesScroll.scrollTop - lastWrittenScrollTop) > DRIFT_THRESHOLD_PX) {
      onManualScrollIntent();
    }
  }, { passive: true });

  if (typeof window.ResizeObserver === 'function') {
    const ro = new window.ResizeObserver(() => {
      scaleAllPreviews();
      recalcScrollMetrics();
      ensureScrollLoop();
    });
    ro.observe(el.curBox);
    ro.observe(el.nextBox);
    ro.observe(el.notesScroll);
    ro.observe(el.notesBody);
    ro.observe(el.ovGrid);
  } else {
    window.addEventListener('resize', () => {
      scaleAllPreviews();
      recalcScrollMetrics();
      ensureScrollLoop();
    });
  }

  // ── Boot ──────────────────────────────────────────────────────────────────

  attachSyncChannel(deckId);
  applyPrefs();
  loadTimer();
  armWakeLockOnGesture();
  updateSyncUI();
  updateTimerAndProgress();
  startHelloRetry();

  setInterval(() => {
    send('PING', { ts: Date.now() });
    updateSyncUI();
  }, PING_INTERVAL_MS);

  setInterval(() => {
    updateTimerAndProgress();
    updateSyncUI();
  }, 500);
})();
