(function () {
  'use strict';

  /* --------------------------------------------------------------------------
   * Compiler sentinels (valid standalone JS before compile_deck.py runs)
   * ------------------------------------------------------------------------ */
  const __WOW_CONFIG__ = (/*__WOW_CONFIG_JSON__*/ null) || {
    title: 'Deck',
    lang: 'en',
    runtimeVersion: '1.0.0',
    totalSlotSec: 0,
    defaultFx: 'glide',
    deckId: 'deck',
  };
  const __WOW_SPEECH__ = (/*__WOW_SPEECH_JSON__*/ []) || [];
  const __WOW_PRESENTER_HTML__ = /*__WOW_PRESENTER_HTML_JSON__*/ "";
  const __WOW_PRESENTER_CSS__ = /*__WOW_PRESENTER_CSS_JSON__*/ "";
  const __WOW_PRESENTER_JS__ = /*__WOW_PRESENTER_JS_JSON__*/ "";

  const WOW_RUNTIME_VERSION = '1.0.0';
  const CONFIG = Object.assign(
    {
      title: 'Deck',
      lang: 'en',
      runtimeVersion: WOW_RUNTIME_VERSION,
      totalSlotSec: 0,
      defaultFx: 'glide',
      deckId: 'deck',
    },
    __WOW_CONFIG__ && typeof __WOW_CONFIG__ === 'object' ? __WOW_CONFIG__ : {}
  );
  CONFIG.title = String(CONFIG.title || 'Deck');
  CONFIG.lang = String(CONFIG.lang || 'en');
  CONFIG.deckId = String(CONFIG.deckId || 'deck');
  CONFIG.runtimeVersion = String(CONFIG.runtimeVersion || WOW_RUNTIME_VERSION);
  CONFIG.defaultFx = String(CONFIG.defaultFx || 'glide');
  const SPEECH = Array.isArray(__WOW_SPEECH__) ? __WOW_SPEECH__ : [];

  /* --------------------------------------------------------------------------
   * Constants & mode detection
   * ------------------------------------------------------------------------ */
  const STAGE_W = 1920;
  const STAGE_H = 1080;
  const BLEED_MARGIN = 96;
  const CHANNEL_TAG = 'wow-slides-v1';
  const DECK_KEY = String(CONFIG.deckId || 'deck');
  const BC_NAME = 'wow-sync-' + DECK_KEY;
  const LS_KEY = 'wow-sync-' + DECK_KEY;
  const NONCE_CAP = 256;

  const FX_LOCK_MS = {
    glide: 520,
    wipe: 520,
    split: 580,
    chapter: 580,
    fade: 620,
    none: 0,
  };

  const SPEAKER_DOT_PALETTE = [
    '#38bdf8',
    '#4ade80',
    '#fbbf24',
    '#fb7185',
    '#c084fc',
    '#2dd4bf',
  ];

  const LANG_LOCALE_MAP = {
    en: 'en-US',
    fr: 'fr-FR',
    es: 'es-ES',
    de: 'de-DE',
    it: 'it-IT',
    pt: 'pt-PT',
    nl: 'nl-NL',
    ja: 'ja-JP',
    ko: 'ko-KR',
    zh: 'zh-CN',
  };

  const params = new URLSearchParams(
    typeof location !== 'undefined' ? location.search || '' : ''
  );
  const IS_PREVIEW = params.get('preview') === '1';
  const IS_EXPORT = params.get('export') === '1';
  const IS_PRESENTER_MODE = params.get('presenter') === '1';
  const URL_SESSION = params.get('session') || '';
  const IS_HTTP =
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:');
  if (IS_PREVIEW) document.documentElement.dataset.preview = '1';
  if (IS_EXPORT) document.documentElement.dataset.export = '1';

  const mqlReduced =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : { matches: false };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const PIP_SUPPORTED = 'documentPictureInPicture' in window;

  /* --------------------------------------------------------------------------
   * Runtime state
   * ------------------------------------------------------------------------ */
  let stage = null;
  let slides = [];
  let booted = false;
  let cur = 0;
  let curStep = 0;
  let isTransitioning = false;
  let lastLockMs = 0;
  let leavingEl = null;
  let transitionTimer = null;

  const fxFactories = new Map();
  const fxInstances = new Map();

  // Sync & presenter popup
  const targetOrigin = location.origin === 'null' ? '*' : location.origin;
  const sessionToken =
    typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  let bc = null;
  let presenterWin = null;
  let initFallbackTimer = null;
  let popupHandshakeTimer = null;
  let helloReceivedForWin = false;
  const seenNonces = new Set();
  const nonceRing = [];
  let nonceSeq = 0;

  // Wake Lock
  let wakeSentinel = null;
  let wakeWanted = false;

  // Modals, toasts & inline drawer
  let helpEl = null;
  let helpCardEl = null;
  let helpBuilt = false;
  let helpOpen = false;
  let overviewEl = null;
  let overviewGridEl = null;
  let overviewOpen = false;
  let overviewBuilt = false;
  let overviewFocusIdx = 0;
  let jumpToastEl = null;
  let jumpBuf = '';
  let jumpTimer = null;
  let statusToastEl = null;
  let statusToastTimer = null;

  let drawerEl = null;
  let drawerScrollEl = null;
  let drawerBodyEl = null;
  let drawerPosEl = null;
  let drawerSpeakerEl = null;
  let drawerTimerBtn = null;
  let drawerPipBtn = null;
  let drawerMicBtn = null;
  let drawerOpen = false;
  let drawerLastIdx = -1;
  const drawerAuto = true;
  let drawerScrollY = 0;
  let drawerManualPauseUntil = 0;
  let drawerSlideEnteredAt = 0;
  let drawerLastFrameTs = 0;
  let drawerRaf = 0;

  const clockState = {
    running: false,
    startedAt: 0,
    accumulatedMs: 0,
    intervalId: null,
  };

  // Document PiP
  const pipState = { supported: PIP_SUPPORTED, active: false };
  let pipWin = null;
  let pipLastIdx = -1;
  let pipBodyEl = null;
  let pipPosEl = null;
  let pipTimerEl = null;
  let pipSpeakerEl = null;

  // On-device voice-paced teleprompter
  const voiceState = {
    supported: Boolean(SR),
    active: false,
    status: SR ? 'idle' : 'unsupported',
    reason: SR ? '' : 'Voice sync requires Chrome 139+ on localhost/https',
  };
  let voiceRec = null;
  let voiceReqGen = 0;
  let voiceRestartTimer = null;
  let voiceRecentEnds = [];
  let voiceCursor = { slideId: '', wordIdx: 0, words: [] };

  // Gamepad (zero idle CPU until gamepadconnected)
  const GAMEPAD_NEXT_BTNS = [0, 5, 15];
  const GAMEPAD_PREV_BTNS = [1, 4, 14];
  let gamepadTimer = null;
  const gamepadPrev = new Map();
  let gamepadLastActionTs = 0;

  // Speaker metadata cache
  let speakerIndexMap = new Map();
  let isMultiSpeaker = false;

  /* --------------------------------------------------------------------------
   * Pure utilities
   * ------------------------------------------------------------------------ */
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function cleanBaseUrl() {
    return location.href.split('#')[0].split('?')[0];
  }

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escAttr(str) {
    return escHtml(str).replace(/"/g, '&quot;');
  }

  function formatClock(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function normalizeToken(word) {
    return String(word || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}']+/gu, '')
      .replace(/^'+|'+$/g, '');
  }

  function levenshtein(a, b, maxDist) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    let prev = new Array(lb + 1);
    let curr = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[lb];
  }

  function tokenMatches(spoken, target) {
    if (!spoken || !target || spoken.length < 2 || target.length < 2) return false;
    if (spoken === target) return true;
    const maxLen = Math.max(spoken.length, target.length);
    if (maxLen >= 8) return levenshtein(spoken, target, 2) <= 2;
    if (maxLen >= 5) return levenshtein(spoken, target, 1) <= 1;
    return false;
  }

  function nextNonce() {
    nonceSeq += 1;
    return (
      sessionToken.slice(0, 8) +
      '-' +
      nonceSeq.toString(36) +
      '-' +
      Math.random().toString(36).slice(2, 7)
    );
  }

  function markNonce(nonce) {
    if (!nonce || typeof nonce !== 'string') return false;
    if (seenNonces.has(nonce)) return false;
    seenNonces.add(nonce);
    nonceRing.push(nonce);
    if (nonceRing.length > NONCE_CAP) {
      seenNonces.delete(nonceRing.shift());
    }
    return true;
  }

  function safeCall(fn, args, label) {
    if (typeof fn !== 'function') return;
    try {
      fn.apply(null, args || []);
    } catch (err) {
      console.error('[WOW] ' + label + ' error:', err);
    }
  }

  /* --------------------------------------------------------------------------
   * Slide & speech metadata accessors
   * ------------------------------------------------------------------------ */
  function slideIdAt(idx) {
    const el = slides[idx];
    if (!el) return '';
    return el.dataset.slideId || el.id || 'slide-' + (idx + 1);
  }

  function slideIndexById(id) {
    if (!id) return -1;
    return slides.findIndex(
      (s, i) => (s.dataset.slideId || s.id || 'slide-' + (i + 1)) === id
    );
  }

  function configSlideAt(idx) {
    if (!Array.isArray(CONFIG.slides)) return null;
    const sid = slideIdAt(idx);
    if (sid) {
      for (let i = 0; i < CONFIG.slides.length; i++) {
        const entry = CONFIG.slides[i];
        if (entry && (entry.id === sid || entry.slideId === sid)) return entry;
      }
    }
    return CONFIG.slides[idx] || null;
  }

  function speechAt(idx) {
    const sid = slideIdAt(idx);
    if (sid) {
      for (let i = 0; i < SPEECH.length; i++) {
        const entry = SPEECH[i];
        if (entry && (entry.slideId === sid || entry.id === sid)) return entry;
      }
    }
    return SPEECH[idx] || null;
  }

  function slideSpeakerAt(idx) {
    const sp = speechAt(idx);
    if (sp && sp.speaker) return String(sp.speaker).trim();
    const cs = configSlideAt(idx);
    return cs && cs.speaker ? String(cs.speaker).trim() : '';
  }

  function slideTitleAt(idx) {
    const el = slides[idx];
    if (!el) return '';
    const sp = speechAt(idx);
    const cs = configSlideAt(idx);
    const heading = el.querySelector('h1, h2, .slide-title');
    const raw =
      el.dataset.title ||
      (sp && sp.title) ||
      (cs && cs.title) ||
      (heading && heading.textContent) ||
      slideIdAt(idx);
    return String(raw || '').replace(/\s+/g, ' ').trim();
  }

  function maxStepsAt(idx) {
    const el = slides[idx];
    if (!el) return 0;
    const n = parseInt(el.dataset.steps || '0', 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function slideDurationAt(idx) {
    const sp = speechAt(idx);
    const cs = configSlideAt(idx);
    const n = sp && sp.durationSec !== undefined ? Number(sp.durationSec) : cs ? Number(cs.durationSec) : 0;
    return Number.isFinite(n) && n > 0 ? n : 45;
  }

  function cumulativeBudgetAt(idx) {
    let sum = 0;
    for (let i = 0; i <= idx && i < slides.length; i++) {
      sum += slideDurationAt(i);
    }
    return sum;
  }

  function totalSpokenSec() {
    let sum = 0;
    for (let i = 0; i < slides.length; i++) {
      sum += slideDurationAt(i);
    }
    return sum;
  }

  function rebuildSpeakerMap() {
    speakerIndexMap = new Map();
    for (let i = 0; i < slides.length; i++) {
      const name = slideSpeakerAt(i);
      if (name && !speakerIndexMap.has(name)) {
        speakerIndexMap.set(name, speakerIndexMap.size);
      }
    }
    isMultiSpeaker = speakerIndexMap.size > 1;
  }

  function speakerColor(name) {
    if (!name || !speakerIndexMap.has(name)) return SPEAKER_DOT_PALETTE[0];
    return SPEAKER_DOT_PALETTE[speakerIndexMap.get(name) % SPEAKER_DOT_PALETTE.length];
  }

  function extractSpeechRawText(sp) {
    if (!sp) return '';
    if (typeof sp === 'string') return sp;
    if (Array.isArray(sp.paragraphs)) return sp.paragraphs.join('\n\n');
    if (Array.isArray(sp.beats)) return sp.beats.join('\n\n[CLICK]\n\n');
    if (Array.isArray(sp.notes)) return sp.notes.join('\n\n');
    if (typeof sp.text === 'string') return sp.text;
    if (typeof sp.notes === 'string') return sp.notes;
    return '';
  }

  function splitBeats(sp) {
    const raw = extractSpeechRawText(sp).trim();
    if (!raw) return [];
    const chunks = raw.split(/\s*\[CLICK(?:\s*\d+)?\]\s*/i);
    const beats = [];
    let wordCounter = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i].trim();
      const paragraphs = chunk
        ? chunk
            .split(/\n{2,}/)
            .map((p) => p.replace(/\s+/g, ' ').trim())
            .filter(Boolean)
        : [];
      const startWord = wordCounter;
      const paraTokens = paragraphs.map((p) => {
        const parts = p.split(/\s+/).filter(Boolean);
        return parts.map((rawWord) => {
          const norm = normalizeToken(rawWord);
          const wi = norm ? wordCounter++ : -1;
          return { raw: rawWord, norm, wi };
        });
      });
      beats.push({
        step: i,
        paragraphs,
        paraTokens,
        startWord,
        endWord: wordCounter,
      });
    }
    return beats;
  }

  function tokenizeSlideWords(sp) {
    const raw = extractSpeechRawText(sp).replace(/\[CLICK(?:\s*\d+)?\]/gi, ' ');
    const parts = raw.split(/\s+/).filter(Boolean);
    const words = [];
    for (let i = 0; i < parts.length; i++) {
      const norm = normalizeToken(parts[i]);
      if (norm) words.push(norm);
    }
    return words;
  }

  function renderBeatsHtml(beats, activeStep) {
    if (!beats.length) {
      return '<p class="pv-notes-empty">No speaker notes for this slide.</p>';
    }
    const clampedStep = clamp(activeStep, 0, beats.length - 1);
    let html = '';
    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i];
      if (i > 0) {
        const doneCls = activeStep >= i ? ' done' : '';
        html += `<div class="pv-ck-row"><span class="pv-ck${doneCls}" data-ck="${i}">CLICK ${i}</span></div>`;
      }
      const cls =
        i < clampedStep ? 'is-done' : i === clampedStep ? 'is-active' : 'is-next';
      html += `<div class="pv-beat ${cls}" data-beat="${i}">`;
      for (let p = 0; p < beat.paraTokens.length; p++) {
        html += '<p>';
        const tokens = beat.paraTokens[p];
        for (let t = 0; t < tokens.length; t++) {
          const tok = tokens[t];
          if (t > 0) html += ' ';
          if (tok.wi >= 0) {
            html += `<span class="pv-w" data-wi="${tok.wi}">${escHtml(tok.raw)}</span>`;
          } else {
            html += escHtml(tok.raw);
          }
        }
        html += '</p>';
      }
      html += '</div>';
    }
    return html;
  }

  function updateBeatsStepState(container, activeStep) {
    if (!container) return;
    const beatEls = container.querySelectorAll('.pv-beat');
    const clampedStep = beatEls.length > 0 ? clamp(activeStep, 0, beatEls.length - 1) : 0;
    for (let i = 0; i < beatEls.length; i++) {
      const el = beatEls[i];
      const bi = parseInt(el.dataset.beat || '0', 10);
      el.classList.toggle('is-done', bi < clampedStep);
      el.classList.toggle('is-active', bi === clampedStep);
      el.classList.toggle('is-next', bi > clampedStep);
    }
    const ckEls = container.querySelectorAll('.pv-ck[data-ck]');
    for (let i = 0; i < ckEls.length; i++) {
      const el = ckEls[i];
      const ci = parseInt(el.dataset.ck || '0', 10);
      el.classList.toggle('done', activeStep >= ci);
    }
  }

  /* --------------------------------------------------------------------------
   * Stage scaling & seamless bleed
   * ------------------------------------------------------------------------ */
  function syncDarkStage() {
    const active = slides[cur];
    if (document.body) {
      document.body.classList.toggle(
        'is-dark-stage',
        Boolean(active && active.dataset.dark === '1')
      );
    }
  }

  function notifyActiveResize() {
    if (!booted || !slides.length) return;
    forEachFX(slideIdAt(cur), 'onResize');
  }

  function fitStage() {
    if (!stage) return;
    const vw = window.innerWidth || STAGE_W;
    const vh = window.innerHeight || STAGE_H;
    const scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    const x = Math.round((vw - STAGE_W * scale) * 0.5);
    const y = Math.round((vh - STAGE_H * scale) * 0.5);
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;

    const root = document.documentElement.style;
    if (!IS_PREVIEW && !IS_EXPORT && scale > 0) {
      const bx = Math.ceil(Math.max(0, (vw / scale - STAGE_W) * 0.5)) + BLEED_MARGIN;
      const by = Math.ceil(Math.max(0, (vh / scale - STAGE_H) * 0.5)) + BLEED_MARGIN;
      root.setProperty('--bleed-x', bx + 'px');
      root.setProperty('--bleed-y', by + 'px');
    } else {
      root.setProperty('--bleed-x', '0px');
      root.setProperty('--bleed-y', '0px');
    }
    syncDarkStage();
    notifyActiveResize();
  }

  /* --------------------------------------------------------------------------
   * FX lifecycle registry
   * ------------------------------------------------------------------------ */
  function forEachFX(slideId, hookName, args) {
    if (!slideId) return;
    const list = fxInstances.get(slideId);
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const inst = list[i];
      if (inst && inst.hooks && typeof inst.hooks[hookName] === 'function') {
        safeCall(inst.hooks[hookName], args, slideId + '.' + hookName);
      }
    }
  }

  function mountFXForSlide(slideId) {
    if (!slides.length) return;
    const el = slides.find((s) => s.dataset.slideId === slideId);
    if (!el) return;
    const factories = fxFactories.get(slideId);
    if (!factories || !factories.length) return;

    let instances = fxInstances.get(slideId);
    if (!instances) {
      instances = [];
      fxInstances.set(slideId, instances);
    }

    for (let i = 0; i < factories.length; i++) {
      const factory = factories[i];
      if (instances.some((inst) => inst.factory === factory)) continue;
      const ctx = {
        get state() {
          return { idx: cur, step: curStep, slideId: slideIdAt(cur) };
        },
        isExport: IS_EXPORT,
        isPreview: IS_PREVIEW,
        isLeaving: () => {
          const targetEl = slides.find((s) => s.dataset.slideId === slideId);
          return Boolean(targetEl && targetEl.classList.contains('is-leaving'));
        },
        reducedMotion: () => Boolean(mqlReduced.matches),
      };
      let hooks = {};
      try {
        hooks = factory(el, ctx) || {};
      } catch (err) {
        console.error('[WOW] registerFX factory error for', slideId, err);
        continue;
      }
      instances.push({ factory, hooks, el });

      if (booted && slides[cur] === el) {
        safeCall(hooks.onEnter, [curStep], slideId + '.onEnter');
        safeCall(hooks.onResize, [], slideId + '.onResize');
      }
    }
  }

  function mountAllFX() {
    fxFactories.forEach((_list, slideId) => {
      mountFXForSlide(slideId);
    });
  }

  function registerFX(slideId, factory) {
    if (!slideId || typeof factory !== 'function') return;
    const key = String(slideId);
    let list = fxFactories.get(key);
    if (!list) {
      list = [];
      fxFactories.set(key, list);
    }
    list.push(factory);
    if (slides.length) {
      mountFXForSlide(key);
    }
  }

  /* --------------------------------------------------------------------------
   * Navigation, steps & leaving-slide freeze invariant
   * ------------------------------------------------------------------------ */
  function applyStepClasses(slideEl, step) {
    if (!slideEl) return;
    const maxS = parseInt(slideEl.dataset.steps || '0', 10) || 0;
    const limit = Math.max(maxS, 6);
    for (let k = 1; k <= limit; k++) {
      slideEl.classList.toggle('step-' + k, step >= k);
    }
  }

  function getLockMs(slideEl, instant) {
    if (instant || IS_PREVIEW || IS_EXPORT || mqlReduced.matches) return 0;
    const fx = String(
      (slideEl && slideEl.dataset.fx) || CONFIG.defaultFx || 'glide'
    )
      .toLowerCase()
      .trim();
    return Object.prototype.hasOwnProperty.call(FX_LOCK_MS, fx)
      ? FX_LOCK_MS[fx]
      : 520;
  }

  function clearPendingTransition(exceptEl) {
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = null;
    }
    if (leavingEl && leavingEl !== exceptEl) {
      leavingEl.classList.remove('is-active', 'is-leaving');
    }
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      if (s !== exceptEl && s.classList.contains('is-leaving')) {
        s.classList.remove('is-active', 'is-leaving');
      }
    }
    if (!exceptEl || leavingEl !== exceptEl) {
      leavingEl = null;
    }
    isTransitioning = false;
  }

  function updateHash(slideId) {
    if (IS_PREVIEW || IS_EXPORT || !slideId) return;
    const nextHash = '#/' + encodeURIComponent(slideId);
    if (location.hash === nextHash) return;
    try {
      history.replaceState(null, '', nextHash);
    } catch (_) {
      // Restricted history state on some file:// contexts
    }
  }

  function parseHashIndex() {
    const raw = (location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) return -1;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch (_) {
      decoded = raw;
    }
    const byId = slideIndexById(decoded);
    if (byId >= 0) return byId;
    if (/^\d+$/.test(decoded)) {
      return clamp(parseInt(decoded, 10) - 1, 0, slides.length - 1);
    }
    return -1;
  }

  function computeNextTarget() {
    if (!slides.length) return null;
    if (curStep < maxStepsAt(cur)) {
      return {
        idx: cur,
        step: curStep + 1,
        isStep: true,
        slideId: slideIdAt(cur),
      };
    }
    if (cur < slides.length - 1) {
      return {
        idx: cur + 1,
        step: 0,
        isStep: false,
        slideId: slideIdAt(cur + 1),
      };
    }
    return null;
  }

  function buildStatePayload() {
    return {
      idx: cur,
      step: curStep,
      total: slides.length,
      slideId: slideIdAt(cur),
      maxSteps: maxStepsAt(cur),
      isTransitioning,
      lockMs: lastLockMs,
      nextTarget: computeNextTarget(),
      voice: Object.assign({}, voiceState),
      pip: Object.assign({}, pipState),
    };
  }

  function broadcastState() {
    send('STATE', buildStatePayload());
  }

  function go(target, step, opts) {
    if (!slides.length) return;
    const options = opts && typeof opts === 'object' ? opts : {};
    let resolved = target;
    if (typeof target === 'string' && !/^\d+$/.test(target)) {
      resolved = slideIndexById(target);
      if (resolved < 0) return;
    }
    const nextIdx = clamp(Math.floor(Number(resolved) || 0), 0, slides.length - 1);
    const nextStep = clamp(Math.floor(Number(step) || 0), 0, maxStepsAt(nextIdx));

    if (booted && nextIdx === cur) {
      if (nextStep === curStep && !options.force) return;
      const prevStep = curStep;
      curStep = nextStep;
      applyStepClasses(slides[cur], curStep);
      forEachFX(slideIdAt(cur), 'onStep', [curStep, prevStep]);
      syncDrawer(false);
      syncPiP(false);
      broadcastState();
      return;
    }

    const prevIdx = booted ? cur : -1;
    const prevEl = prevIdx >= 0 ? slides[prevIdx] : null;
    const prevId = prevIdx >= 0 ? slideIdAt(prevIdx) : '';
    const nextEl = slides[nextIdx];
    const nextElWasLeaving = nextEl.classList.contains('is-leaving');

    clearPendingTransition(null);

    if (stage) {
      stage.dataset.dir = prevIdx < 0 || nextIdx >= prevIdx ? 'next' : 'prev';
    }

    const lockMs =
      prevEl && prevEl !== nextEl ? getLockMs(nextEl, Boolean(options.instant)) : 0;

    cur = nextIdx;
    curStep = nextStep;
    lastLockMs = lockMs;

    applyStepClasses(nextEl, curStep);

    if (prevEl && prevEl !== nextEl) {
      if (lockMs > 0) {
        // Keep both .is-active and .is-leaving until lockMs completes
        prevEl.classList.add('is-active', 'is-leaving');
        forEachFX(prevId, 'onLeave');
        leavingEl = prevEl;
        isTransitioning = true;
        const outgoing = prevEl;
        transitionTimer = setTimeout(() => {
          transitionTimer = null;
          outgoing.classList.remove('is-active', 'is-leaving');
          if (leavingEl === outgoing) leavingEl = null;
          isTransitioning = false;
          broadcastState();
        }, lockMs);
      } else {
        prevEl.classList.remove('is-active', 'is-leaving');
        forEachFX(prevId, 'onLeave');
        isTransitioning = false;
      }
    } else {
      isTransitioning = false;
    }

    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      if (s !== nextEl && s !== leavingEl) {
        s.classList.remove('is-active', 'is-leaving');
      }
    }

    if (nextElWasLeaving) {
      void nextEl.offsetWidth;
    }
    nextEl.classList.remove('is-leaving');
    nextEl.classList.add('is-active');

    syncDarkStage();
    resetVoiceCursor(cur);
    forEachFX(slideIdAt(cur), 'onEnter', [curStep]);

    if (!options.skipHash) {
      updateHash(slideIdAt(cur));
    }
    syncDrawer(true);
    syncPiP(true);
    if (overviewOpen) {
      updateOverviewActive();
    }
    broadcastState();
  }

  function next() {
    if (!slides.length) return;
    if (curStep < maxStepsAt(cur)) {
      go(cur, curStep + 1);
    } else if (cur < slides.length - 1) {
      go(cur + 1, 0);
    }
  }

  function prev() {
    if (!slides.length) return;
    if (curStep > 0) {
      go(cur, curStep - 1);
    } else if (cur > 0) {
      go(cur - 1, maxStepsAt(cur - 1));
    }
  }

  function nextSlide() {
    if (cur < slides.length - 1) {
      go(cur + 1, 0);
    }
  }

  function prevSlide() {
    if (cur > 0) {
      go(cur - 1, 0);
    }
  }

  function replay() {
    const el = slides[cur];
    if (!el) return;
    const savedStep = curStep;
    clearPendingTransition(null);
    el.classList.remove('is-active');
    applyStepClasses(el, 0);
    void el.offsetWidth;
    applyStepClasses(el, savedStep);
    el.classList.add('is-active');
    forEachFX(slideIdAt(cur), 'onReplay');
  }

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        Promise.resolve(document.exitFullscreen()).catch(() => {});
      } else if (document.documentElement.requestFullscreen) {
        Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {});
      }
    } catch (_) {
      // Fullscreen unavailable or blocked
    }
  }

  /* --------------------------------------------------------------------------
   * Hardened triple-transport file:// sync & presenter popup
   * ------------------------------------------------------------------------ */
  function initSyncTransports() {
    if (IS_PREVIEW || IS_EXPORT) return;
    if (typeof BroadcastChannel === 'function') {
      try {
        bc = new BroadcastChannel(BC_NAME);
        bc.onmessage = (e) => handleIncoming(e.data, null, 'bc');
      } catch (_) {
        bc = null;
      }
    }
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (
        !d ||
        d.tag !== CHANNEL_TAG ||
        d.from !== 'presenter' ||
        d.session !== sessionToken
      ) {
        return;
      }
      if (presenterWin && !presenterWin.closed && e.source !== presenterWin) {
        return;
      }
      handleIncoming(d, e.source);
    });
    window.addEventListener('storage', (e) => {
      if (e.key !== LS_KEY || !e.newValue) return;
      try {
        handleIncoming(JSON.parse(e.newValue), null, 'storage');
      } catch (_) {
        // Ignore malformed storage entries
      }
    });
  }

  function send(type, payload) {
    if (IS_PREVIEW || IS_EXPORT) return;
    const env = {
      tag: CHANNEL_TAG,
      session: sessionToken,
      nonce: nextNonce(),
      from: 'deck',
      type,
      payload,
    };
    markNonce(env.nonce);
    if (presenterWin && !presenterWin.closed) {
      try {
        presenterWin.postMessage(env, targetOrigin);
      } catch (_) {
        // Ignore closed/inaccessible popup
      }
    }
    if (bc) {
      try {
        bc.postMessage(env);
      } catch (_) {
        // Ignore Safari file:// channel errors
      }
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(env));
    } catch (_) {
      // Ignore Safari file:// SecurityError or QuotaExceededError on large INIT
    }
  }

  function collectStyleCss() {
    return Array.from(document.querySelectorAll('style'))
      .filter((s) => s.dataset.wowFallback !== '1')
      .map((s) => s.textContent || '')
      .join('\n');
  }

  function collectFontLinksHtml() {
    if (!document.head) return '';
    return Array.from(document.head.querySelectorAll('link[rel="stylesheet"]'))
      .map((l) => l.outerHTML)
      .join('\n');
  }

  function buildInitPayload() {
    return {
      config: CONFIG,
      slides: slides.map((s, i) => ({
        idx: i,
        id: slideIdAt(i),
        title: slideTitleAt(i),
        steps: maxStepsAt(i),
        dark: s.dataset.dark === '1',
        speaker: slideSpeakerAt(i),
        durationSec: slideDurationAt(i),
        html: s.outerHTML,
      })),
      speech: SPEECH,
      styleCss: collectStyleCss(),
      headFontsHtml: collectFontLinksHtml(),
      state: buildStatePayload(),
      voice: Object.assign({}, voiceState),
      pip: Object.assign({}, pipState),
    };
  }

  function handleCommand(payload) {
    const cmd =
      typeof payload === 'string'
        ? payload
        : payload && (payload.cmd || payload.action);
    switch (cmd) {
      case 'next':
        next();
        break;
      case 'prev':
        prev();
        break;
      case 'nextSlide':
        nextSlide();
        break;
      case 'prevSlide':
        prevSlide();
        break;
      case 'go':
        if (payload) {
          go(
            payload.idx !== undefined ? payload.idx : payload.slideId,
            payload.step || 0
          );
        }
        break;
      case 'replay':
        replay();
        break;
      case 'overview':
        toggleOverview(
          payload && typeof payload.open === 'boolean' ? payload.open : undefined
        );
        break;
      case 'toggleVoice':
        toggleVoice();
        break;
      case 'togglePiP':
        togglePiP();
        break;
      case 'focusDeck':
        try {
          window.focus();
        } catch (_) {}
        break;
      case 'closePresenter':
        if (presenterWin && !presenterWin.closed) {
          try {
            presenterWin.close();
          } catch (_) {}
        }
        presenterWin = null;
        break;
      default:
        break;
    }
  }

  function handleIncoming(d, sourceWin, transport) {
    if (!d || typeof d !== 'object' || d.tag !== CHANNEL_TAG || d.from !== 'presenter') {
      return;
    }
    const allowSameOriginJoin =
      IS_HTTP &&
      d.type === 'HELLO' &&
      !d.session &&
      (transport === 'bc' || transport === 'storage');
    if (d.session !== sessionToken && !allowSameOriginJoin) {
      return;
    }
    if (sourceWin && presenterWin && !presenterWin.closed && sourceWin !== presenterWin) {
      return;
    }
    if (!markNonce(d.nonce)) return;
    if (sourceWin && (!presenterWin || presenterWin.closed)) {
      presenterWin = sourceWin;
    }
    const payload = d.payload || {};
    switch (d.type) {
      case 'HELLO':
        helloReceivedForWin = true;
        if (popupHandshakeTimer) {
          clearTimeout(popupHandshakeTimer);
          popupHandshakeTimer = null;
        }
        send('INIT', buildInitPayload());
        break;
      case 'PING':
        send('PONG', { ts: payload.ts || Date.now() });
        break;
      case 'CMD':
        handleCommand(payload);
        break;
      case 'VOICE_SYNC_CURSOR':
        if (payload && (!payload.slideId || payload.slideId === slideIdAt(cur))) {
          voiceCursor = {
            slideId: slideIdAt(cur),
            wordIdx: Math.max(0, Math.floor(Number(payload.wordIdx) || 0)),
            words: Array.isArray(payload.words)
              ? payload.words.map(normalizeToken)
              : voiceCursor.words,
          };
        }
        break;
      default:
        break;
    }
  }

  function buildPresenterDoc(tok) {
    const lang = CONFIG.lang || 'en';
    const title = CONFIG.title || 'Deck';
    const closeStyleRe = new RegExp('<' + '/(style)', 'gi');
    const closeScriptRe = new RegExp('<' + '/(script)', 'gi');
    const safeCss = String(__WOW_PRESENTER_CSS__ || '').replace(closeStyleRe, '<\\/$1');
    const safeHtml = String(__WOW_PRESENTER_HTML__ || '');
    const safeJs = String(__WOW_PRESENTER_JS__ || '').replace(closeScriptRe, '<\\/$1');
    return `<!DOCTYPE html><html lang="${escAttr(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Presenter — ${escHtml(title)}</title><style>${safeCss}</style></head><body>${safeHtml}<script>window.__WOW_SESSION__=${JSON.stringify(tok || '')};window.__WOW_BASE_URL__=${JSON.stringify(cleanBaseUrl())};window.__WOW_DECK_ID__=${JSON.stringify(DECK_KEY)};${safeJs}<\/script></body></html>`;
  }

  function openPresenter() {
    if (IS_PREVIEW || IS_EXPORT || IS_PRESENTER_MODE) return;
    wakeWanted = true;
    acquireWakeLock();

    if (presenterWin && !presenterWin.closed) {
      try {
        presenterWin.focus();
      } catch (_) {}
      return;
    }
    if (drawerOpen) {
      toggleDrawer(false);
      return;
    }

    helloReceivedForWin = false;
    let win = null;
    const popupUrl = IS_HTTP
      ? cleanBaseUrl() + '?presenter=1&session=' + encodeURIComponent(sessionToken)
      : '';
    try {
      win = window.open(
        popupUrl,
        'wow-presenter-' + DECK_KEY,
        'width=1280,height=780,resizable=yes'
      );
    } catch (_) {
      win = null;
    }

    if (!win || win.closed || win === window) {
      const opened = toggleDrawer();
      if (opened) {
        showToast('Popup blocked — opened inline presenter drawer');
      }
      return;
    }

    presenterWin = win;
    if (!IS_HTTP) {
      const doc = buildPresenterDoc(sessionToken);
      try {
        win.document.open();
        win.document.write(doc);
        win.document.close();
        win.focus();
      } catch (_) {
        presenterWin = null;
        toggleDrawer(true);
        showToast('Popup blocked — opened inline presenter drawer');
        return;
      }
    } else {
      try {
        win.focus();
      } catch (_) {}
    }

    if (initFallbackTimer) clearTimeout(initFallbackTimer);
    initFallbackTimer = setTimeout(() => {
      initFallbackTimer = null;
      if (presenterWin && !presenterWin.closed && !helloReceivedForWin) {
        send('INIT', buildInitPayload());
      }
    }, 250);

    if (popupHandshakeTimer) clearTimeout(popupHandshakeTimer);
    popupHandshakeTimer = setTimeout(() => {
      popupHandshakeTimer = null;
      if (!helloReceivedForWin && presenterWin === win) {
        try {
          if (win && !win.closed) win.close();
        } catch (_) {}
        presenterWin = null;
        toggleDrawer(true);
        showToast('Popup blocked — opened inline presenter drawer');
      }
    }, IS_HTTP ? 3500 : 850);
  }

  /* --------------------------------------------------------------------------
   * Gesture-gated Screen Wake Lock
   * ------------------------------------------------------------------------ */
  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || document.hidden || wakeSentinel) return;
    try {
      wakeSentinel = await navigator.wakeLock.request('screen');
      wakeSentinel.addEventListener('release', () => {
        wakeSentinel = null;
      });
    } catch (_) {
      wakeSentinel = null;
    }
  }

  function initWakeLock() {
    if (IS_PREVIEW || IS_EXPORT) return;
    function onFirstGesture() {
      wakeWanted = true;
      acquireWakeLock();
    }
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && wakeWanted) acquireWakeLock();
    });
  }

  /* --------------------------------------------------------------------------
   * Layered voice-highlight CSS supplement (stays inside @layer base so
   * base.css and unlayered print.css remain completely authoritative)
   * ------------------------------------------------------------------------ */
  let fallbackCssInjected = false;
  function ensureDrawerVoiceCss() {
    if (fallbackCssInjected || !document.head) return;
    fallbackCssInjected = true;
    const style = document.createElement('style');
    style.dataset.wowFallback = '1';
    style.textContent = [
      '@layer base {',
      '  .presenter-drawer .pv-beat p { margin: 0 0 0.55em; }',
      '  .presenter-drawer .pv-beat p:last-child { margin-bottom: 0; }',
      '  .presenter-drawer .pv-ck-row { margin: 0.45em 0 0.5em; }',
      '  .presenter-drawer .pv-w.is-spoken { opacity: 0.45; }',
      '  .presenter-drawer .pv-w.is-now { background: rgba(45, 212, 191, 0.24); border-radius: 2px; padding: 0 2px; }',
      '  .presenter-drawer .pv-notes-empty { margin: 0; opacity: 0.55; font-size: 14px; }',
      '}',
    ].join('\n');
    document.head.appendChild(style);
  }

  /* --------------------------------------------------------------------------
   * Toasts & digit-jump buffer
   * ------------------------------------------------------------------------ */
  function showToast(msg) {
    if (IS_PREVIEW || IS_EXPORT || !msg) return;
    if (!statusToastEl) {
      statusToastEl = document.getElementById('wow-status-toast');
      if (!statusToastEl) {
        statusToastEl = document.createElement('div');
        statusToastEl.id = 'wow-status-toast';
        statusToastEl.className = 'wow-toast wow-status-toast';
        statusToastEl.setAttribute('role', 'status');
        statusToastEl.setAttribute('aria-live', 'polite');
        document.body.appendChild(statusToastEl);
      }
    }
    statusToastEl.textContent = String(msg);
    statusToastEl.hidden = false;
    statusToastEl.classList.add('is-open');
    if (statusToastTimer) clearTimeout(statusToastTimer);
    statusToastTimer = setTimeout(() => {
      statusToastTimer = null;
      if (statusToastEl) {
        statusToastEl.hidden = true;
        statusToastEl.classList.remove('is-open');
      }
    }, 3200);
  }

  function clearJumpBuffer() {
    jumpBuf = '';
    if (jumpTimer) {
      clearTimeout(jumpTimer);
      jumpTimer = null;
    }
    if (jumpToastEl) {
      jumpToastEl.hidden = true;
      jumpToastEl.classList.remove('is-open');
    }
  }

  function showJumpToast() {
    if (!jumpToastEl) {
      jumpToastEl = document.getElementById('wow-jump-toast');
      if (!jumpToastEl) {
        jumpToastEl = document.createElement('div');
        jumpToastEl.id = 'wow-jump-toast';
        jumpToastEl.className = 'wow-toast wow-jump-toast';
        jumpToastEl.setAttribute('role', 'status');
        jumpToastEl.setAttribute('aria-live', 'polite');
        document.body.appendChild(jumpToastEl);
      }
    }
    const target = parseInt(jumpBuf, 10);
    jumpToastEl.textContent = 'Go to ' + (Number.isFinite(target) ? target : jumpBuf);
    jumpToastEl.hidden = false;
    jumpToastEl.classList.add('is-open');
    if (jumpTimer) clearTimeout(jumpTimer);
    jumpTimer = setTimeout(clearJumpBuffer, 900);
  }

  /* --------------------------------------------------------------------------
   * Shared timer (inline drawer + Document PiP)
   * ------------------------------------------------------------------------ */
  function getElapsedSec() {
    const extra = clockState.running ? Date.now() - clockState.startedAt : 0;
    return Math.max(0, (clockState.accumulatedMs + extra) / 1000);
  }

  function pacingTone(elapsedSec) {
    const budget = cumulativeBudgetAt(cur);
    const limit =
      Number(CONFIG.totalSlotSec) > 0 ? Number(CONFIG.totalSlotSec) : totalSpokenSec();
    if (limit > 0 && elapsedSec >= limit - 30) return 'over';
    if (elapsedSec > budget + 45) return 'warn';
    return 'ok';
  }

  function updateClockDisplays() {
    const elapsed = getElapsedSec();
    const limit = Number(CONFIG.totalSlotSec) > 0 ? Number(CONFIG.totalSlotSec) : 0;
    const label = limit > 0 ? formatClock(elapsed) + ' / ' + formatClock(limit) : formatClock(elapsed);
    const tone = clockState.running || elapsed > 0 ? pacingTone(elapsed) : 'ok';

    if (drawerTimerBtn) {
      drawerTimerBtn.textContent = label;
      drawerTimerBtn.classList.toggle('is-behind', tone === 'warn');
      drawerTimerBtn.classList.toggle('is-over', tone === 'over');
      drawerTimerBtn.title = clockState.running ? 'Pause timer' : 'Start timer';
    }
    if (pipTimerEl) {
      pipTimerEl.textContent = label;
      pipTimerEl.dataset.tone = tone;
    }
  }

  function toggleClock() {
    if (clockState.running) {
      clockState.accumulatedMs += Date.now() - clockState.startedAt;
      clockState.running = false;
      if (clockState.intervalId) {
        clearInterval(clockState.intervalId);
        clockState.intervalId = null;
      }
    } else {
      clockState.startedAt = Date.now();
      clockState.running = true;
      if (!clockState.intervalId) {
        clockState.intervalId = setInterval(updateClockDisplays, 500);
      }
    }
    updateClockDisplays();
  }

  /* --------------------------------------------------------------------------
   * Blocked-popup inline drawer (#wow-drawer)
   * ------------------------------------------------------------------------ */
  function ensureDrawer() {
    if (drawerEl) return;
    ensureDrawerVoiceCss();
    drawerEl = document.getElementById('wow-drawer');
    if (!drawerEl) {
      drawerEl = document.createElement('aside');
      drawerEl.id = 'wow-drawer';
      drawerEl.className = 'presenter-drawer';
      drawerEl.hidden = true;
      drawerEl.setAttribute('aria-label', 'Presenter notes');
      drawerEl.innerHTML = [
        '<div class="wow-drawer-handle" id="wow-drawer-handle" title="Drag to resize"></div>',
        '<div class="wow-drawer-bar">',
        '  <span class="wow-drawer-meta" id="wow-drawer-meta"></span>',
        '  <span class="wow-drawer-speaker" id="wow-drawer-speaker" hidden></span>',
        '  <div class="wow-drawer-actions">',
        '    <button type="button" id="wow-drawer-timer">00:00</button>',
        '    <button type="button" id="wow-drawer-pip" hidden title="Floating prompter (Shift+P)">PiP</button>',
        '    <button type="button" id="wow-drawer-voice" hidden title="Voice sync (Shift+S)">Mic</button>',
        '    <button type="button" id="wow-drawer-close" title="Close (P)" aria-label="Close">×</button>',
        '  </div>',
        '</div>',
        '<div class="wow-drawer-scroll" id="wow-drawer-scroll"><div class="wow-drawer-body" id="wow-drawer-body"></div></div>',
      ].join('');
      document.body.appendChild(drawerEl);
    }

    drawerScrollEl = drawerEl.querySelector('#wow-drawer-scroll');
    drawerBodyEl = drawerEl.querySelector('#wow-drawer-body') || drawerScrollEl;
    drawerPosEl = drawerEl.querySelector('#wow-drawer-meta');
    drawerSpeakerEl = drawerEl.querySelector('#wow-drawer-speaker');
    drawerTimerBtn = drawerEl.querySelector('#wow-drawer-timer');
    drawerPipBtn = drawerEl.querySelector('#wow-drawer-pip');
    drawerMicBtn = drawerEl.querySelector('#wow-drawer-voice');

    if (drawerPipBtn) drawerPipBtn.hidden = !PIP_SUPPORTED;
    if (drawerMicBtn) drawerMicBtn.hidden = !SR;

    drawerEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      btn.blur();
      if (btn.id === 'wow-drawer-timer') toggleClock();
      else if (btn.id === 'wow-drawer-pip') togglePiP();
      else if (btn.id === 'wow-drawer-voice') toggleVoice();
      else if (btn.id === 'wow-drawer-close') toggleDrawer(false);
    });

    const handle = drawerEl.querySelector('#wow-drawer-handle');
    if (handle) {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          handle.setPointerCapture(e.pointerId);
        } catch (_) {}
        const startY = e.clientY;
        const startH = drawerEl.getBoundingClientRect().height || 240;
        function onMove(ev) {
          const maxH = Math.max(160, Math.round(window.innerHeight * 0.65));
          const nextH = clamp(Math.round(startH + (startY - ev.clientY)), 120, maxH);
          document.documentElement.style.setProperty('--drawer-h', nextH + 'px');
          drawerEl.style.setProperty('--drawer-h', nextH + 'px');
        }
        function onUp(ev) {
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          handle.removeEventListener('pointercancel', onUp);
          try {
            handle.releasePointerCapture(ev.pointerId);
          } catch (_) {}
        }
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
      });
    }

    if (drawerScrollEl) {
      const pauseManual = () => {
        drawerManualPauseUntil = performance.now() + 3500;
        drawerScrollY = drawerScrollEl.scrollTop;
      };
      drawerScrollEl.addEventListener('wheel', pauseManual, { passive: true });
      drawerScrollEl.addEventListener('touchstart', pauseManual, { passive: true });
    }
  }

  function syncDrawerControls() {
    if (drawerPipBtn) {
      drawerPipBtn.hidden = !PIP_SUPPORTED;
      drawerPipBtn.classList.toggle('is-on', pipState.active);
      drawerPipBtn.setAttribute('aria-pressed', pipState.active ? 'true' : 'false');
    }
    if (drawerMicBtn) {
      drawerMicBtn.hidden = !SR;
      drawerMicBtn.classList.toggle('is-on', voiceState.active);
      drawerMicBtn.setAttribute('aria-pressed', voiceState.active ? 'true' : 'false');
      drawerMicBtn.textContent =
        voiceState.status === 'installing' ? 'Mic…' : 'Mic';
    }
  }

  function syncDrawer(slideChanged) {
    if (!drawerOpen || !drawerEl) return;
    const maxS = maxStepsAt(cur);
    if (drawerPosEl) {
      drawerPosEl.textContent =
        cur + 1 + ' / ' + slides.length + (maxS > 0 ? ' · ' + curStep + '/' + maxS : '');
    }
    if (drawerSpeakerEl) {
      const name = slideSpeakerAt(cur);
      if (isMultiSpeaker && name) {
        drawerSpeakerEl.hidden = false;
        drawerSpeakerEl.innerHTML = `<span class="wow-ov-dot" style="background:${speakerColor(name)}"></span>${escHtml(name)}`;
      } else {
        drawerSpeakerEl.hidden = true;
      }
    }
    if (drawerBodyEl) {
      if (slideChanged || drawerLastIdx !== cur) {
        drawerLastIdx = cur;
        drawerBodyEl.innerHTML = renderBeatsHtml(splitBeats(speechAt(cur)), curStep);
        drawerScrollY = 0;
        if (drawerScrollEl) drawerScrollEl.scrollTop = 0;
        drawerSlideEnteredAt = performance.now();
        drawerManualPauseUntil = 0;
      } else {
        updateBeatsStepState(drawerBodyEl, curStep);
      }
    }
    updateClockDisplays();
    syncDrawerControls();
  }

  function stopDrawerScrollLoop() {
    if (drawerRaf) {
      cancelAnimationFrame(drawerRaf);
      drawerRaf = 0;
    }
  }

  function tickDrawerScroll(now) {
    drawerRaf = 0;
    if (!drawerOpen || !drawerAuto || !drawerScrollEl) return;
    const dt = drawerLastFrameTs ? Math.min(0.1, (now - drawerLastFrameTs) / 1000) : 0;
    drawerLastFrameTs = now;

    if (!document.hidden && !voiceState.active && now >= drawerManualPauseUntil) {
      if (Math.abs(drawerScrollEl.scrollTop - drawerScrollY) > 8) {
        drawerManualPauseUntil = now + 3500;
        drawerScrollY = drawerScrollEl.scrollTop;
      } else {
        const durSec = slideDurationAt(cur);
        const graceMs = Math.min(3200, durSec * 120);
        const tailSec = Math.min(4.5, durSec * 0.12);
        const maxScroll = Math.max(
          0,
          drawerScrollEl.scrollHeight - drawerScrollEl.clientHeight
        );
        if (maxScroll > 0 && now - drawerSlideEnteredAt >= graceMs) {
          const pxPerSec = maxScroll / Math.max(8, durSec - graceMs / 1000 - tailSec);
          drawerScrollY = Math.min(maxScroll, drawerScrollY + pxPerSec * dt);
          drawerScrollEl.scrollTop = drawerScrollY;
        }
      }
    } else if (voiceState.active) {
      drawerScrollY = drawerScrollEl.scrollTop;
    }
    drawerRaf = requestAnimationFrame(tickDrawerScroll);
  }

  function toggleDrawer(force) {
    ensureDrawer();
    const nextOpen = typeof force === 'boolean' ? force : !drawerOpen;
    drawerOpen = nextOpen;
    drawerEl.hidden = !nextOpen;
    drawerEl.classList.toggle('is-open', nextOpen);
    drawerEl.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    if (nextOpen) {
      syncDrawer(true);
      if (drawerAuto && !drawerRaf) {
        drawerLastFrameTs = performance.now();
        drawerRaf = requestAnimationFrame(tickDrawerScroll);
      }
    } else {
      stopDrawerScrollLoop();
    }
    return nextOpen;
  }

  /* --------------------------------------------------------------------------
   * Overview grid (#wow-overview)
   * ------------------------------------------------------------------------ */
  function buildOverview() {
    if (overviewBuilt || !slides.length) return;
    overviewEl = document.getElementById('wow-overview');
    if (!overviewEl) {
      overviewEl = document.createElement('div');
      overviewEl.id = 'wow-overview';
      overviewEl.className = 'wow-overview';
      overviewEl.hidden = true;
      overviewEl.setAttribute('role', 'dialog');
      overviewEl.setAttribute('aria-modal', 'true');
      overviewEl.setAttribute('aria-label', 'Slide overview');
      overviewEl.innerHTML = '<div class="wow-ov-grid" id="wow-ov-grid"></div>';
      document.body.appendChild(overviewEl);
    }
    overviewGridEl = overviewEl.querySelector('#wow-ov-grid');
    if (!overviewGridEl) {
      overviewGridEl = document.createElement('div');
      overviewGridEl.className = 'wow-ov-grid';
      overviewGridEl.id = 'wow-ov-grid';
      overviewEl.appendChild(overviewGridEl);
    }
    overviewGridEl.textContent = '';

    const frag = document.createDocumentFragment();
    for (let i = 0; i < slides.length; i++) {
      const src = slides[i];
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'wow-ov-tile';
      tile.dataset.idx = String(i);

      const thumb = document.createElement('div');
      thumb.className = 'wow-ov-thumb';
      thumb.setAttribute('data-preview', '1');
      thumb.setAttribute('data-preview-root', '');

      const clone = src.cloneNode(true);
      clone.removeAttribute('id');
      clone.setAttribute('data-preview', '1');
      clone.classList.remove('is-leaving');
      clone.classList.add('slide', 'is-active');
      applyStepClasses(clone, 0);
      const nestedScripts = clone.querySelectorAll('script');
      for (let k = 0; k < nestedScripts.length; k++) {
        nestedScripts[k].remove();
      }
      thumb.appendChild(clone);

      const spName = slideSpeakerAt(i);
      const dotHtml =
        isMultiSpeaker && spName
          ? `<span class="wow-ov-dot" style="background:${speakerColor(spName)}" title="${escAttr(spName)}"></span>`
          : '';
      const label = document.createElement('div');
      label.className = 'wow-ov-label';
      label.innerHTML = `<span>${i + 1}</span>${dotHtml}<span>${escHtml(slideTitleAt(i))}</span>`;

      tile.appendChild(thumb);
      tile.appendChild(label);
      frag.appendChild(tile);
    }
    overviewGridEl.appendChild(frag);

    overviewGridEl.addEventListener('click', (e) => {
      const tile = e.target && e.target.closest ? e.target.closest('.wow-ov-tile') : null;
      if (!tile) return;
      const idx = parseInt(tile.dataset.idx || '0', 10);
      toggleOverview(false);
      go(idx, 0);
    });

    overviewEl.addEventListener('click', (e) => {
      if (e.target === overviewEl) toggleOverview(false);
    });

    overviewBuilt = true;
  }

  function scaleOverviewThumbs() {
    if (!overviewOpen || !overviewGridEl) return;
    const firstThumb = overviewGridEl.querySelector('.wow-ov-thumb');
    if (!firstThumb) return;
    const w = firstThumb.clientWidth;
    if (!w) return;
    const scale = w / STAGE_W;
    const clonedSlides = overviewGridEl.querySelectorAll('.wow-ov-thumb > .slide');
    for (let i = 0; i < clonedSlides.length; i++) {
      clonedSlides[i].style.transform = `scale(${scale})`;
    }
  }

  function updateOverviewActive() {
    if (!overviewGridEl) return;
    const tiles = overviewGridEl.querySelectorAll('.wow-ov-tile');
    for (let i = 0; i < tiles.length; i++) {
      tiles[i].classList.toggle('is-current', i === cur);
      tiles[i].classList.toggle('is-focused', i === overviewFocusIdx);
    }
  }

  function setOverviewFocus(idx) {
    if (!slides.length) return;
    overviewFocusIdx = clamp(idx, 0, slides.length - 1);
    updateOverviewActive();
    if (overviewGridEl) {
      const tile = overviewGridEl.querySelector(
        `.wow-ov-tile[data-idx="${overviewFocusIdx}"]`
      );
      if (tile && tile.scrollIntoView) {
        tile.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
  }

  function getOverviewCols() {
    if (!overviewGridEl) return 4;
    try {
      const cols = getComputedStyle(overviewGridEl)
        .gridTemplateColumns.split(' ')
        .filter(Boolean).length;
      return cols > 0 ? cols : 4;
    } catch (_) {
      return 4;
    }
  }

  function toggleOverview(force) {
    if (IS_PREVIEW || IS_EXPORT || !slides.length) return false;
    const nextOpen = typeof force === 'boolean' ? force : !overviewOpen;
    if (nextOpen && !overviewBuilt) buildOverview();
    if (!overviewEl) return false;
    overviewOpen = nextOpen;
    overviewEl.hidden = !nextOpen;
    overviewEl.classList.toggle('is-open', nextOpen);
    overviewEl.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    if (nextOpen) {
      setOverviewFocus(cur);
      requestAnimationFrame(scaleOverviewThumbs);
    }
    return nextOpen;
  }

  /* --------------------------------------------------------------------------
   * Keyboard shortcuts modal (#wow-help)
   * ------------------------------------------------------------------------ */
  function toggleHelp(force) {
    if (IS_PREVIEW || IS_EXPORT) return false;
    const nextOpen = typeof force === 'boolean' ? force : !helpOpen;
    if (nextOpen && !helpBuilt) {
      helpEl = document.getElementById('wow-help');
      if (!helpEl) {
        helpEl = document.createElement('div');
        helpEl.id = 'wow-help';
        helpEl.className = 'wow-help';
        helpEl.hidden = true;
        helpEl.setAttribute('role', 'dialog');
        helpEl.setAttribute('aria-modal', 'true');
        helpEl.setAttribute('aria-label', 'Keyboard shortcuts');
        helpEl.innerHTML = '<div class="wow-help-card" id="wow-help-card"></div>';
        document.body.appendChild(helpEl);
      }
      helpCardEl = helpEl.querySelector('#wow-help-card');
      if (!helpCardEl) {
        helpCardEl = document.createElement('div');
        helpCardEl.className = 'wow-help-card';
        helpCardEl.id = 'wow-help-card';
        helpEl.appendChild(helpCardEl);
      }
      const rows = [
        [['→', 'Space', 'PgDn', 'Enter'], 'Next step or slide'],
        [['←', 'PgUp', 'Shift+Space'], 'Previous step or slide'],
        [['Shift+→', 'Shift+←'], 'Skip to next / previous slide'],
        [['0–9', 'Enter'], 'Jump to slide number'],
        [['Home', 'End'], 'First / last slide'],
        [['P'], 'Open Presenter View (or inline drawer)'],
        [['Shift+P'], 'Floating camera-notch PiP prompter'],
        [['Shift+S'], 'Toggle on-device voice sync'],
        [['O'], 'Toggle slide overview grid'],
        [['F'], 'Toggle fullscreen'],
        [['R'], 'Replay current slide animations'],
        [['?', 'Esc'], 'Show / close shortcuts'],
      ];
      const rowsHtml = rows
        .map(([keys, desc]) => {
          const kbd = keys.map((k) => `<kbd>${escHtml(k)}</kbd>`).join('');
          return `<tr><td>${kbd}</td><td>${escHtml(desc)}</td></tr>`;
        })
        .join('');
      helpCardEl.innerHTML = `<h2>Keyboard shortcuts</h2><table><tbody>${rowsHtml}</tbody></table>`;
      helpEl.addEventListener('click', (e) => {
        if (e.target === helpEl) toggleHelp(false);
      });
      helpBuilt = true;
    }
    if (!helpEl) return false;
    helpOpen = nextOpen;
    helpEl.hidden = !nextOpen;
    helpEl.classList.toggle('is-open', nextOpen);
    helpEl.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
    return nextOpen;
  }

  /* --------------------------------------------------------------------------
   * Document Picture-in-Picture camera-notch prompter (Shift+P)
   * ------------------------------------------------------------------------ */
  function highlightVoiceWord(container, wordIdx, shouldScroll) {
    if (!container) return;
    const spans = container.querySelectorAll('span[data-wi]');
    let targetEl = null;
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      const wi = parseInt(sp.dataset.wi || '-1', 10);
      sp.classList.toggle('is-spoken', wi >= 0 && wi < wordIdx);
      const isNow = wi === wordIdx;
      sp.classList.toggle('is-now', isNow);
      if (isNow) targetEl = sp;
    }
    if (shouldScroll && targetEl && targetEl.scrollIntoView) {
      targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function syncPiP(slideChanged) {
    if (!pipWin || pipWin.closed || !pipBodyEl) return;
    const maxS = maxStepsAt(cur);
    if (pipPosEl) {
      pipPosEl.textContent =
        cur + 1 + '/' + slides.length + (maxS > 0 ? ' · ' + curStep + '/' + maxS : '');
    }
    if (pipSpeakerEl) {
      const name = slideSpeakerAt(cur);
      pipSpeakerEl.textContent = isMultiSpeaker && name ? name : '';
      pipSpeakerEl.style.display = isMultiSpeaker && name ? 'inline' : 'none';
    }
    if (slideChanged || pipLastIdx !== cur) {
      pipLastIdx = cur;
      pipBodyEl.innerHTML = renderBeatsHtml(splitBeats(speechAt(cur)), curStep);
      pipBodyEl.scrollTop = 0;
    } else {
      updateBeatsStepState(pipBodyEl, curStep);
    }
    const activeBeat = pipBodyEl.querySelector('.pv-beat.is-active');
    if (activeBeat && !voiceState.active && activeBeat.scrollIntoView) {
      activeBeat.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    updateClockDisplays();
  }

  async function togglePiP() {
    if (IS_PREVIEW || IS_EXPORT) return;
    if (pipWin && !pipWin.closed) {
      try {
        pipWin.close();
      } catch (_) {}
      pipWin = null;
      pipState.active = false;
      syncDrawerControls();
      broadcastState();
      return;
    }
    if (!PIP_SUPPORTED) {
      showToast('Floating PiP unavailable here — opening presenter');
      openPresenter();
      return;
    }
    let win = null;
    try {
      win = await window.documentPictureInPicture.requestWindow({
        width: 560,
        height: 180,
        disallowReturnToOpener: true,
      });
    } catch (_) {
      pipWin = null;
      pipState.active = false;
      syncDrawerControls();
      broadcastState();
      showToast('Floating PiP unavailable here — opening presenter');
      openPresenter();
      return;
    }

    pipWin = win;
    const doc = win.document;
    doc.title = 'Prompter — ' + (CONFIG.title || 'Deck');
    const style = doc.createElement('style');
    style.textContent = [
      '*{box-sizing:border-box;}',
      'html,body{margin:0;padding:0;height:100%;background:#0c0d10;color:#f3f1ea;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;}',
      '.pip{display:flex;flex-direction:column;height:100%;border:1px solid rgba(255,255,255,0.1);}',
      '.bar{display:flex;align-items:center;gap:8px;padding:4px 10px;border-bottom:1px solid rgba(255,255,255,0.08);font-size:11px;font-variant-numeric:tabular-nums;color:rgba(243,241,234,0.68);flex:none;}',
      '.sp{flex:1;}',
      '.timer{cursor:pointer;background:none;border:none;color:inherit;font:inherit;padding:0;}',
      '.timer[data-tone="warn"]{color:#fbbf24;}',
      '.timer[data-tone="over"]{color:#f87171;}',
      '.body{flex:1;overflow-y:auto;padding:10px 14px 18px;font-size:17px;line-height:1.45;}',
      '.pv-beat{margin:0 0 10px;transition:opacity 160ms ease;}',
      '.pv-beat p{margin:0 0 6px;}',
      '.pv-beat.is-done{opacity:0.32;}',
      '.pv-beat.is-next{opacity:0.42;}',
      '.pv-beat.is-active{opacity:1;color:#f7f5ee;}',
      '.pv-w.is-spoken{opacity:0.42;}',
      '.pv-w.is-now{background:rgba(45,212,191,0.24);border-radius:2px;padding:0 2px;}',
      '.pv-notes-empty{opacity:0.45;font-size:14px;margin:0;}',
      '.pv-ck-row{margin:4px 0 6px;}',
      '.pv-ck{display:inline-block;font-size:9px;letter-spacing:0.08em;padding:1px 5px;border-radius:2px;border:1px solid rgba(251,191,36,0.45);color:#fbbf24;}',
      '.pv-ck.done{border-color:rgba(255,255,255,0.14);color:rgba(243,241,234,0.34);text-decoration:line-through;}',
    ].join('\n');
    doc.head.appendChild(style);

    doc.body.innerHTML =
      '<div class="pip"><div class="bar"><span class="pos"></span><span class="spk"></span><span class="sp"></span><button type="button" class="timer" title="Start / pause timer">00:00</button></div><div class="body"></div></div>';
    pipPosEl = doc.querySelector('.pos');
    pipSpeakerEl = doc.querySelector('.spk');
    pipTimerEl = doc.querySelector('.timer');
    pipBodyEl = doc.querySelector('.body');

    pipTimerEl.addEventListener('click', () => {
      pipTimerEl.blur();
      toggleClock();
    });

    win.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const k = e.key;
      if (k === 'F5' || k === ' ' || k === 'PageDown' || k === 'PageUp') {
        e.preventDefault();
      }
      if (k === 'F5') return;
      if (k === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        nextSlide();
      } else if (k === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        prevSlide();
      } else if (k === ' ' && e.shiftKey) {
        prev();
      } else if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter') {
        e.preventDefault();
        next();
      } else if (k === 'ArrowLeft' || k === 'PageUp') {
        e.preventDefault();
        prev();
      } else if ((k === 'p' || k === 'P') && e.shiftKey) {
        e.preventDefault();
        togglePiP();
      } else if ((k === 's' || k === 'S') && e.shiftKey) {
        e.preventDefault();
        toggleVoice();
      } else if (k === 'r' || k === 'R') {
        e.preventDefault();
        replay();
      }
    });

    win.addEventListener('pagehide', () => {
      pipWin = null;
      pipBodyEl = null;
      pipPosEl = null;
      pipTimerEl = null;
      pipSpeakerEl = null;
      pipState.active = false;
      syncDrawerControls();
      broadcastState();
    });

    pipState.active = true;
    pipLastIdx = -1;
    syncPiP(true);
    syncDrawerControls();
    broadcastState();
  }

  /* --------------------------------------------------------------------------
   * Opt-in on-device voice-paced teleprompter (Shift+S)
   * ------------------------------------------------------------------------ */
  function getSpeechLang() {
    const raw = String(CONFIG.lang || 'en').trim();
    if (!raw) return 'en-US';
    if (raw.includes('-')) return raw;
    return LANG_LOCALE_MAP[raw.toLowerCase()] || raw;
  }

  function resetVoiceCursor(idx) {
    voiceCursor = {
      slideId: slideIdAt(idx),
      wordIdx: 0,
      words: tokenizeSlideWords(speechAt(idx)),
    };
  }

  function setVoiceStatus(patch, toastMsg) {
    Object.assign(voiceState, patch);
    syncDrawerControls();
    send('VOICE_STATUS', Object.assign({}, voiceState));
    broadcastState();
    if (toastMsg) showToast(toastMsg);
  }

  function stopVoice(patch, toastMsg) {
    voiceReqGen += 1;
    if (voiceRestartTimer) {
      clearTimeout(voiceRestartTimer);
      voiceRestartTimer = null;
    }
    voiceState.active = false;
    if (voiceRec) {
      const rec = voiceRec;
      voiceRec = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch (_) {}
    }
    setVoiceStatus(
      Object.assign({ active: false, status: 'idle', reason: '' }, patch || {}),
      toastMsg
    );
  }

  function matchVoiceForward(spokenTokens) {
    const words = voiceCursor.words;
    if (!words || !words.length || !spokenTokens.length) return -1;
    const start = voiceCursor.wordIdx;
    const end = Math.min(words.length - 1, start + 22);
    if (start > end) return -1;

    const last = spokenTokens[spokenTokens.length - 1];
    const prev = spokenTokens.length >= 2 ? spokenTokens[spokenTokens.length - 2] : '';

    // Prefer earliest 2-token match within bounded forward window
    if (prev) {
      for (let i = start; i <= end; i++) {
        if (!tokenMatches(last, words[i])) continue;
        if (i >= 1 && tokenMatches(prev, words[i - 1])) return i;
        if (i >= 2 && tokenMatches(prev, words[i - 2])) return i;
      }
    }

    // Fallback: single distinctive word within tight near window (prevents skip on stopwords)
    if (last.length >= 5) {
      const nearEnd = Math.min(end, start + 8);
      for (let i = start; i <= nearEnd; i++) {
        if (tokenMatches(last, words[i])) return i;
      }
    } else if (last.length >= 2) {
      const stepEnd = Math.min(end, start + 2);
      for (let i = start; i <= stepEnd; i++) {
        if (tokenMatches(last, words[i])) return i;
      }
    }
    return -1;
  }

  async function toggleVoice() {
    if (IS_PREVIEW || IS_EXPORT) return;
    if (
      voiceState.active ||
      voiceState.status === 'installing' ||
      voiceState.status === 'checking'
    ) {
      stopVoice({ status: 'idle', reason: '' });
      return;
    }
    if (!SR) {
      setVoiceStatus(
        {
          supported: false,
          active: false,
          status: 'unsupported',
          reason: 'Voice sync requires Chrome 139+ on localhost/https',
        },
        'Voice sync requires Chrome 139+ on localhost/https'
      );
      return;
    }
    if (location.protocol === 'file:') {
      setVoiceStatus(
        { active: false, status: 'needs-http', reason: 'Requires localhost/https' },
        'Voice sync needs localhost/https (run compile_deck.py --serve) — using timed scroll'
      );
      return;
    }

    const reqGen = ++voiceReqGen;
    const lang = getSpeechLang();
    const hasAvailable = typeof SR.available === 'function';
    if (hasAvailable) {
      setVoiceStatus({ active: false, status: 'checking', reason: '' });
      let avail = 'unavailable';
      try {
        avail = await SR.available({ langs: [lang], processLocally: true });
      } catch (_) {
        if (reqGen !== voiceReqGen) return;
        setVoiceStatus(
          { active: false, status: 'unavailable', reason: 'Local check failed' },
          'On-device voice sync unavailable — using timed scroll'
        );
        return;
      }
      if (reqGen !== voiceReqGen) return;
      if (avail === 'downloadable') {
        if (typeof SR.install !== 'function') {
          setVoiceStatus(
            { active: false, status: 'unavailable', reason: 'Speech pack unavailable' },
            'On-device speech pack unavailable — using timed scroll'
          );
          return;
        }
        setVoiceStatus(
          { active: false, status: 'installing', reason: '' },
          'Downloading local speech pack...'
        );
        try {
          const ok = await SR.install({ langs: [lang], processLocally: true });
          if (reqGen !== voiceReqGen) return;
          if (ok === false) {
            setVoiceStatus(
              { active: false, status: 'unavailable', reason: 'Install failed' },
              'Local speech pack install failed — using timed scroll'
            );
            return;
          }
        } catch (_) {
          if (reqGen !== voiceReqGen) return;
          setVoiceStatus(
            { active: false, status: 'unavailable', reason: 'Install failed' },
            'Local speech pack install failed — using timed scroll'
          );
          return;
        }
      } else if (avail === 'downloading') {
        setVoiceStatus(
          { active: false, status: 'installing', reason: 'Downloading' },
          'Downloading local speech pack...'
        );
        return;
      } else if (avail === 'unavailable') {
        setVoiceStatus(
          { active: false, status: 'unavailable', reason: 'Unavailable locally' },
          'On-device voice pack unavailable for ' + lang + ' — using timed scroll'
        );
        return;
      }
    }

    let rec = null;
    try {
      rec = new SR();
    } catch (_) {
      setVoiceStatus(
        { active: false, status: 'unsupported', reason: 'Init failed' },
        'On-device voice sync (processLocally) not supported — using timed scroll'
      );
      return;
    }

    const supportsLocal = 'processLocally' in rec;
    if (!supportsLocal && !hasAvailable) {
      setVoiceStatus(
        {
          active: false,
          status: 'unsupported',
          reason: 'processLocally not supported',
        },
        'On-device voice sync (processLocally) not supported — using timed scroll'
      );
      return;
    }

    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    if (supportsLocal) {
      try {
        rec.processLocally = true;
      } catch (_) {}
      if (rec.processLocally !== true && !hasAvailable) {
        setVoiceStatus(
          {
            active: false,
            status: 'unsupported',
            reason: 'processLocally not supported',
          },
          'On-device voice sync (processLocally) not supported — using timed scroll'
        );
        return;
      }
    }

    if (voiceCursor.slideId !== slideIdAt(cur) || !voiceCursor.words.length) {
      resetVoiceCursor(cur);
    }
    voiceRecentEnds = [];

    rec.onresult = (ev) => {
      voiceRecentEnds = [];
      const from = Math.max(0, (ev.resultIndex || 0) - 1);
      let transcript = '';
      let isFinal = false;
      for (let i = from; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res && res[0] && res[0].transcript) {
          transcript += ' ' + res[0].transcript;
          if (i === ev.results.length - 1) isFinal = Boolean(res.isFinal);
        }
      }
      const tokens = transcript
        .trim()
        .split(/\s+/)
        .map(normalizeToken)
        .filter((t) => t.length >= 2);
      if (!tokens.length) return;

      const matchedIdx = matchVoiceForward(tokens);
      if (matchedIdx < 0) return;
      if (matchedIdx > voiceCursor.wordIdx || (matchedIdx === 0 && voiceCursor.wordIdx === 0)) {
        voiceCursor.wordIdx = matchedIdx;
        if (drawerOpen && drawerBodyEl) {
          highlightVoiceWord(drawerBodyEl, matchedIdx, true);
          if (drawerScrollEl) drawerScrollY = drawerScrollEl.scrollTop;
        }
        if (pipWin && !pipWin.closed && pipBodyEl) {
          highlightVoiceWord(pipBodyEl, matchedIdx, true);
        }
        send('VOICE_MATCH', {
          slideId: voiceCursor.slideId,
          wordIdx: matchedIdx,
          interim: !isFinal,
        });
      }
    };

    rec.onerror = (ev) => {
      const code = ev && ev.error ? String(ev.error) : 'unknown';
      if (code === 'no-speech') return;
      if (code === 'aborted' && !voiceState.active) return;
      const reasonMap = {
        'not-allowed': 'Microphone permission denied',
        'service-not-allowed': 'Microphone permission denied',
        'audio-capture': 'No microphone detected',
        'language-not-supported': 'Speech language not supported locally',
        network: 'Local speech pack unavailable offline',
      };
      const reason = reasonMap[code] || 'Voice sync error (' + code + ')';
      stopVoice({ status: 'error', reason }, reason + ' — using timed scroll');
    };

    rec.onend = () => {
      if (!voiceState.active || voiceRec !== rec) return;
      const now = Date.now();
      voiceRecentEnds = voiceRecentEnds.filter((ts) => now - ts < 3000);
      voiceRecentEnds.push(now);
      if (voiceRecentEnds.length > 5) {
        stopVoice(
          { status: 'error', reason: 'Voice recognition stopped' },
          'Voice sync interrupted — using timed scroll'
        );
        return;
      }
      voiceRestartTimer = setTimeout(() => {
        voiceRestartTimer = null;
        if (!voiceState.active || voiceRec !== rec) return;
        try {
          rec.start();
        } catch (_) {
          stopVoice(
            { status: 'error', reason: 'Voice recognition stopped' },
            'Voice sync stopped — using timed scroll'
          );
        }
      }, 250);
    };

    voiceRec = rec;
    try {
      rec.start();
      setVoiceStatus({ active: true, status: 'listening', reason: '' });
    } catch (_) {
      voiceRec = null;
      setVoiceStatus(
        { active: false, status: 'error', reason: 'Could not start microphone' },
        'Could not start voice sync — using timed scroll'
      );
    }
  }

  /* --------------------------------------------------------------------------
   * Clicker-hardened keyboard engine
   * ------------------------------------------------------------------------ */
  function isEditable(target) {
    if (!target || target.nodeType !== 1) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return Boolean(target.closest && target.closest('[contenteditable="true"]'));
  }

  function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isEditable(e.target)) {
      return;
    }
    const key = e.key;
    if (key === 'F5' || key === 'PageDown' || key === 'PageUp' || key === ' ') {
      e.preventDefault();
    }
    if (key === 'F5') return;

    if (helpOpen) {
      if (key === 'Escape' || key === '?') {
        e.preventDefault();
        toggleHelp(false);
      }
      return;
    }

    if (overviewOpen) {
      if (key === 'Escape' || key === 'o' || key === 'O') {
        e.preventDefault();
        toggleOverview(false);
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        setOverviewFocus(overviewFocusIdx + 1);
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        setOverviewFocus(overviewFocusIdx - 1);
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        setOverviewFocus(overviewFocusIdx + getOverviewCols());
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        setOverviewFocus(overviewFocusIdx - getOverviewCols());
      } else if (key === 'Home') {
        e.preventDefault();
        setOverviewFocus(0);
      } else if (key === 'End') {
        e.preventDefault();
        setOverviewFocus(slides.length - 1);
      } else if (key === 'Enter') {
        e.preventDefault();
        const target = overviewFocusIdx;
        toggleOverview(false);
        go(target, 0);
      }
      return;
    }

    if (/^[0-9]$/.test(key)) {
      e.preventDefault();
      if (jumpBuf.length < 3) {
        jumpBuf += key;
      }
      showJumpToast();
      return;
    }

    if (key === 'Escape' && jumpBuf) {
      e.preventDefault();
      clearJumpBuffer();
      return;
    }

    if (key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault();
      clearJumpBuffer();
      nextSlide();
    } else if (key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault();
      clearJumpBuffer();
      prevSlide();
    } else if (key === ' ' && e.shiftKey) {
      clearJumpBuffer();
      prev();
    } else if (key === 'Enter' && jumpBuf) {
      e.preventDefault();
      const n = parseInt(jumpBuf, 10);
      clearJumpBuffer();
      if (Number.isFinite(n)) {
        go(clamp(n - 1, 0, slides.length - 1), 0);
      }
    } else if (
      key === 'ArrowRight' ||
      key === ' ' ||
      key === 'PageDown' ||
      key === 'Enter'
    ) {
      e.preventDefault();
      clearJumpBuffer();
      next();
    } else if (key === 'ArrowLeft' || key === 'PageUp') {
      e.preventDefault();
      clearJumpBuffer();
      prev();
    } else if ((key === 'p' || key === 'P') && e.shiftKey) {
      e.preventDefault();
      togglePiP();
    } else if ((key === 'p' || key === 'P') && !e.shiftKey) {
      e.preventDefault();
      openPresenter();
    } else if ((key === 's' || key === 'S') && e.shiftKey) {
      e.preventDefault();
      toggleVoice();
    } else if (key === 'o' || key === 'O') {
      e.preventDefault();
      toggleOverview();
    } else if (key === 'f' || key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    } else if (key === 'r' || key === 'R') {
      e.preventDefault();
      replay();
    } else if (key === 'Home') {
      e.preventDefault();
      clearJumpBuffer();
      go(0, 0);
    } else if (key === 'End') {
      e.preventDefault();
      clearJumpBuffer();
      go(slides.length - 1, 0);
    } else if (key === '?') {
      e.preventDefault();
      toggleHelp();
    }
  }

  /* --------------------------------------------------------------------------
   * Gamepad API (zero idle CPU until connected)
   * ------------------------------------------------------------------------ */
  function stopGamepadPolling() {
    if (gamepadTimer) {
      clearInterval(gamepadTimer);
      gamepadTimer = null;
    }
    gamepadPrev.clear();
  }

  function pollGamepads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let connected = 0;
    let action = '';
    const now = performance.now();

    for (let p = 0; p < pads.length; p++) {
      const pad = pads[p];
      if (!pad || !pad.connected) continue;
      connected += 1;
      const prevMask = gamepadPrev.get(pad.index) || 0;
      let nextMask = 0;
      const buttons = pad.buttons || [];

      for (let i = 0; i < GAMEPAD_NEXT_BTNS.length; i++) {
        const bi = GAMEPAD_NEXT_BTNS[i];
        const pressed = Boolean(buttons[bi] && buttons[bi].pressed);
        if (pressed) {
          nextMask |= 1 << bi;
          if (!(prevMask & (1 << bi)) && !action) action = 'next';
        }
      }
      for (let i = 0; i < GAMEPAD_PREV_BTNS.length; i++) {
        const bi = GAMEPAD_PREV_BTNS[i];
        const pressed = Boolean(buttons[bi] && buttons[bi].pressed);
        if (pressed) {
          nextMask |= 1 << bi;
          if (!(prevMask & (1 << bi)) && !action) action = 'prev';
        }
      }
      gamepadPrev.set(pad.index, nextMask);
    }

    if (connected === 0) {
      stopGamepadPolling();
      return;
    }
    if (action && now - gamepadLastActionTs >= 220) {
      gamepadLastActionTs = now;
      if (action === 'next') next();
      else prev();
    }
  }

  function initGamepad() {
    if (IS_PREVIEW || IS_EXPORT || typeof navigator.getGamepads !== 'function') return;
    window.addEventListener('gamepadconnected', () => {
      if (!gamepadTimer) {
        gamepadTimer = setInterval(pollGamepads, 80);
      }
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e && e.gamepad) gamepadPrev.delete(e.gamepad.index);
      const pads = navigator.getGamepads();
      let remaining = 0;
      for (let i = 0; i < pads.length; i++) {
        if (pads[i] && pads[i].connected && (!e.gamepad || pads[i].index !== e.gamepad.index)) {
          remaining += 1;
        }
      }
      if (remaining === 0) stopGamepadPolling();
    });
  }

  /* --------------------------------------------------------------------------
   * Print hooks & bootstrap
   * ------------------------------------------------------------------------ */
  function initPrintHooks() {
    window.addEventListener('beforeprint', () => {
      clearPendingTransition(null);
      const active = slides[cur];
      if (active) active.classList.add('is-active');
      fxInstances.forEach((_list, sid) => {
        forEachFX(sid, 'onBeforePrint');
      });
    });
    window.addEventListener('afterprint', () => {
      fitStage();
      forEachFX(slideIdAt(cur), 'onAfterPrint');
    });
  }

  function resolveInitialPosition() {
    let idx = 0;
    const rawSlide = params.get('slide');
    if (rawSlide !== null && rawSlide !== '') {
      if (/^-?\d+$/.test(rawSlide.trim())) {
        idx = clamp(parseInt(rawSlide, 10) - 1, 0, slides.length - 1);
      } else {
        const byId = slideIndexById(rawSlide.trim());
        if (byId >= 0) idx = byId;
      }
    } else {
      const fromHash = parseHashIndex();
      if (fromHash >= 0) idx = fromHash;
    }
    const rawStep = params.get('step');
    const parsedStep = rawStep !== null ? parseInt(rawStep, 10) : 0;
    const step = clamp(Number.isFinite(parsedStep) ? parsedStep : 0, 0, maxStepsAt(idx));
    return { idx, step };
  }

  function boot() {
    if (IS_PRESENTER_MODE) {
      const doc = buildPresenterDoc(URL_SESSION);
      document.open();
      document.write(doc);
      document.close();
      return;
    }
    stage = document.getElementById('deck-stage');
    if (!stage) return;
    slides = Array.from(stage.querySelectorAll(':scope > section.slide'));
    if (!slides.length) {
      slides = Array.from(stage.querySelectorAll(':scope > section'));
    }
    if (!slides.length) return;

    rebuildSpeakerMap();
    for (let i = 0; i < slides.length; i++) {
      slides[i].classList.remove('is-active', 'is-leaving');
      applyStepClasses(slides[i], 0);
    }

    fitStage();
    mountAllFX();

    const initial = resolveInitialPosition();
    go(initial.idx, initial.step, { instant: true });
    booted = true;
    notifyActiveResize();

    window.addEventListener('resize', () => {
      fitStage();
      scaleOverviewThumbs();
    });
    document.addEventListener('fullscreenchange', fitStage);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(fitStage).catch(() => {});
    }

    initPrintHooks();

    if (!IS_PREVIEW && !IS_EXPORT) {
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('hashchange', () => {
        const idx = parseHashIndex();
        if (idx >= 0 && idx !== cur) {
          go(idx, 0, { skipHash: true });
        }
      });
      window.addEventListener('beforeunload', (e) => {
        if ((presenterWin && !presenterWin.closed) || clockState.running) {
          e.preventDefault();
          e.returnValue = '';
        }
      });
      initSyncTransports();
      initWakeLock();
      initGamepad();
    }
  }

  /* --------------------------------------------------------------------------
   * Public API (attached immediately so inline slide scripts can registerFX)
   * ------------------------------------------------------------------------ */
  window.WOW = {
    version: CONFIG.runtimeVersion,
    registerFX,
    go,
    next,
    prev,
    nextSlide,
    prevSlide,
    replay,
    openPresenter,
    toggleOverview,
    togglePiP,
    toggleVoice,
    getState: buildStatePayload,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
