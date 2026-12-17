# Runtime Architecture, Minimalist Presenter View & 16:9 PDF Export

Read this reference before implementing Phase 2. These invariants guarantee zero-bar fullscreen display, multi-step keyboard choreography, bulletproof dual-screen `file://` Presenter View with auto-teleprompter, and exact 16:9 Chrome PDF export.

---

## 1. Fixed `1920×1080` Stage + Seamless Viewport Bleed

- Author every slide on a fixed `1920×1080` `.deck-stage` scaled uniformly via `fitStage()` (`scale = Math.min(vw / 1920, vh / 1080)`) so typography, charts, and maps **never reflow**.
- Eliminate pillarbox/letterbox bars on ultrawide, 16:10 MacBooks, and 4:3 screens via `--bleed-x` / `--bleed-y`:
  ```js
  function fitStage() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const scale = Math.min(vw / 1920, vh / 1080);
    const x = Math.round((vw - 1920 * scale) * 0.5);
    const y = Math.round((vh - 1080 * scale) * 0.5);
    stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (!IS_PREVIEW && !IS_EXPORT && scale > 0) {
      document.documentElement.style.setProperty('--bleed-x', (Math.ceil(Math.max(0, (vw / scale - 1920) * 0.5)) + 96) + 'px');
      document.documentElement.style.setProperty('--bleed-y', (Math.ceil(Math.max(0, (vh / scale - 1080) * 0.5)) + 96) + 'px');
    } else {
      document.documentElement.style.setProperty('--bleed-x', '0px');
      document.documentElement.style.setProperty('--bleed-y', '0px');
    }
  }
  ```
- Extend `.slide::before`, `.slide::after`, `.q-backdrop`, and full-bleed `.bg-wrap` canvases by `calc(-1 * var(--bleed-x))` / `calc(-1 * var(--bleed-y))` (the `+96px` margin ensures horizontal `translate3d(±36px)` slide glides never expose a viewport edge). **Never animate `clip-path` on `.slide` transitions** (macOS Metal GPU tile bug — use pure `transform: translate3d` + `opacity` only!).
- During slide transitions, keep **both** `.is-active` and `.is-leaving` on the outgoing slide (`leavingEl.classList.add('is-active', 'is-leaving')`) and pause outgoing Canvas2D/WebGL `rAF` **without clearing the canvas** until the transition timer finishes removing both classes.
- Sync `document.body.classList.toggle('is-dark-stage', slides[cur].dataset.dark === '1')` (start `<body>` with `is-dark-stage` if Slide 1 is dark) and re-run `fitStage()` + Canvas/WebGL resize on both `resize` and `fullscreenchange`.

---

## 2. Multi-Step Keyboard-First Engine (Zero Mouse Dependency)

| Key | Action |
| :--- | :--- |
| `ArrowRight`, `Space`, `PageDown`, `Enter` | Advance next `[CLICK]` step, or next slide |
| `ArrowLeft`, `PageUp` | Previous step, or previous slide (final step) |
| `P` | Open dual-screen Presenter View (or toggle blocked-popup inline drawer) |
| `O` | Toggle slide overview jump grid (keyboard-navigable Arrows + Enter, `Esc` closes) |
| `F` | Toggle browser fullscreen |
| `R` | Replay current slide's animations cleanly |
| `Home` / `End` | Jump to first / last slide |

- **Cumulative multi-step classes (`step-1`, `step-2`, `step-3`, ...)**: Support `data-steps="0|1|2|3"` cleanly so 2-step broadcast press duels (`Step 0 → Article 1`, `Step 1 → Article 2`, `Step 2 → Comparison board`) and multi-stage 3D camera beats work effortlessly:
  ```js
  function applyStepClasses(slideEl, currentStep) {
    const maxS = parseInt(slideEl.dataset.steps || '0', 10) || 0;
    for (let k = 1; k <= Math.max(maxS, 4); k++) {
      slideEl.classList.toggle('step-' + k, currentStep >= k);
    }
  }
  ```
- **Zero hardcoded slide indices in inline JS (resilient single-file architecture)**: Inside the deck's inline `<script>`, NEVER bind Canvas2D, WebGL, or slide-specific controllers by hardcoded integer index (`createFX(6, ...)`). Always resolve the slide dynamically via `data-slide-id` or DOM ancestry (`const slideIndexById = (id) => slides.findIndex((s) => s.dataset.slideId === id);` or `slides.indexOf(canvas.closest('.slide'))`) so inserting, removing, or reordering slides later never breaks an animation.
- **Zero dead handlers**: Do **not** include unwanted `screen-mask` (`B`/`W`), `toggleMotion` (`M`), or unused mouse tooltip (`.qa-tip`) code unless explicitly requested.
- Support hash slugs (`#/<slide-id>`) and query modes (`?preview=1`, `?export=1`, `?slide=N&step=S`).

---

## 3. Minimalist Dual-Screen Presenter View (`P`)

Open a popup window written via `buildPresenterDoc(location.href)`, falling back automatically to a clean bottom inline drawer if popups are blocked.

### Triple-Transport `file://`-Safe Sync
Send every state/command envelope across **all three transports** with a shared `CHANNEL_TAG` and a 256-entry `nonce` dedupe ring:
1. `window.opener.postMessage` / `presenterWin.postMessage`
2. `BroadcastChannel('<deck>-sync')`
3. `localStorage.setItem(STORAGE_KEY, JSON.stringify(env))` + `storage` event listener

### Strictly Minimal Chrome (Zero Clutter)
- **Top bar**: Sync indicator dot · Position (`3 / 16`) · `Prev` / `Next` / `Slides` (`O`) · Timer (`00:00 / <total>`) + `Start`/`Reset` · Prompter `Auto` (`S`), speed `−`/`+` (`[`/`]`) · Font size `A−`/`A+` · `Replay` (`R`).
- **Explicitly omit**: Freeze, Blackout, Whiteout, Motion on/off, PDF, and Audience focus buttons.
- **Cumulative pacing color on timer**: Crisp ivory/mint when on pace, warm amber when `> 45s` behind cumulative slide budget, soft coral when near total talk limit.
- **Screen Wake Lock API (100% offline)**: Request `navigator.wakeLock?.request('screen')` on load and re-acquire on `visibilitychange` so the presenter laptop never sleeps mid-speech.

### Sub-Pixel Floating-Point Auto-Teleprompter
- Track scroll in a **floating-point `scrollY`** (never `el.scrollTop += tinyDelta`, which stalls below ~30 px/s due to integer truncation).
- Pace speed from each slide's `durationSec`: `grace = Math.min(3200, slideDurSec * 120)` ms, `tail = Math.min(4.5, slideDurSec * 0.12)` s, `pxPerSec = (maxScroll / Math.max(8, slideDurSec - grace/1000 - tail)) * speedMultiplier`.
- Pause for `3.5s` on manual scroll (`wheel`, `touchstart`, or drift `> 8px`).
- **Preserve scroll across multi-step `[CLICK]` reveals**: Only rebuild `notesBody.innerHTML` and reset `scrollY = 0` when `idx !== lastRenderedIdx`; on same-slide clicks, mark passed `[CLICK]` badges `.ck.done` progressively (`i < step`)!
- Mirror auto-teleprompter cleanly in the blocked-popup inline drawer.
- Always escape `</script>` inside `buildPresenterDoc` as `<\/script>` (guaranteed `1` literal `</script>` in the outer HTML!) and verify **both** outer and inner JS with `node --check`.

---

## 4. Bulletproof 16:9 Chrome Print-to-PDF Export (`@media print`)

```css
@page { size: 1920px 1080px; margin: 0; }
@media print {
  *, *::before, *::after {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    animation: none !important;
    transition: none !important;
  }
  html, body { --bleed-x: 0px !important; --bleed-y: 0px !important; width: 1920px !important; height: auto !important; overflow: visible !important; }
  .deck-viewport, .deck-stage { position: static !important; width: 1920px !important; height: auto !important; transform: none !important; overflow: visible !important; }
  /* Hide live canvases (Chrome prints transparent canvas as white box) + temporary full-screen overlays */
  canvas, .deck-grain, .curtain-seam, .presenter-drawer, .overview-overlay, .sonar, .sheet-ghost, .q-backdrop, .q-takeover, [data-overlay="1"] { display: none !important; }
  /* Show static vector/image fallbacks for Canvas2D & 3D WebGL */
  .print-only, .print-only-vessel { display: block !important; }
  /* Strip animation SVG masks in print/export (prevents blurry Quartz/Preview pattern rasters & ~25% PDF bloat) */
  [mask] { mask: none !important; -webkit-mask: none !important; }
  /* Replace angled CSS gradient highlights/textured backdrops with clean flat vector fills (avoids dozens of bitmap strips in PDF) */
  .q-hl { background: rgba(248, 212, 72, 0.68) !important; background-image: none !important; }
  .q-hl--crimson { background: rgba(241, 166, 148, 0.64) !important; background-image: none !important; }
  /* Strip box-shadows (Chrome flattens translucent shadows into grey PDF rectangles) */
  .map-frame, .map-frame::after, .card, .plate { box-shadow: none !important; }
  .slide {
    position: relative !important; display: block !important;
    width: 1920px !important; height: 1080px !important; max-height: 1080px !important;
    opacity: 1 !important; visibility: visible !important;
    transform: none !important; clip-path: none !important; overflow: hidden !important;
    break-after: page !important; page-break-after: always !important;
  }
  .slide:last-of-type { break-after: auto !important; page-break-after: auto !important; }
  /* Force final revealed analytical state */
  .clip-line, .rise, .fade, .step-reveal, .step-svg, .tear-sheet { opacity: 1 !important; transform: none !important; clip-path: none !important; }
  .draw-ink { stroke-dashoffset: 0 !important; opacity: 1 !important; }
  .odo-slot { -webkit-mask-image: none !important; mask-image: none !important; }
  .odo-track { transform: translateY(var(--y, 0%)) !important; }
}
```
- Explicitly restore `display: flex !important` or `display: grid !important` in `@media print` for any `<section>` slide variant relying on flex/grid directly on `.slide`.
- Keep `html[data-export="1"]` (for `?export=1` static inspection) and `@media print` (for `Cmd+P` and headless Chrome PDF export) strictly synchronized — including `[mask] { mask: none !important; }` and flat vector highlight overrides — so manual printing and automated PDF exports render identically across macOS Preview (Quartz) and Chrome/Brave (PDFium).
- Hook `beforeprint` (stop `rAF`/WebGL, reset parallax) and `afterprint` (`fitStage()`, resize canvases, resume ambient FX).

---

## 5. Offline Fonts vs. File Weight Tradeoff

- Keep HTML lightweight by default: load Google Fonts (`display=swap`) + metric-matched system fallbacks (`Iowan Old Style`, `Avenir Next`, `SF Pro Display`) and await `document.fonts?.ready` before measuring layouts.
- Only inline subsetted Latin/Latin-Ext WOFF2 `@font-face` data-URIs when the user specifically requires 100% disconnected offline font fidelity **and** the added base64 footprint stays lean (`<= ~350 KB`). Never bloat a shareable HTML with multi-megabyte font dumps.
