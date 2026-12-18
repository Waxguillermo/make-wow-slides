# Runtime Contract, Presenter View & 16:9 PDF Export

Read this reference before Phase 2. The frozen `runtime/` directory owns all invisible presentation mechanics (`1920×1080` scaling, viewport bleed, routing, keyboard/clicker handling, Presenter View, and print pagination). You author only the deck's creative source files and compile them with `scripts/compile_deck.py`.

---

## 1. Architecture & `deck.json` Manifest

### Stage & Bleed (Handled by `runtime/base.css` + `runtime/engine.js`)
- Every slide occupies a fixed `1920×1080` `.deck-stage` uniformly scaled by `fitStage()` (`scale = Math.min(vw / 1920, vh / 1080)`) so typography, charts, and maps never reflow.
- `fitStage()` sets `--bleed-x` and `--bleed-y` (with a `+96px` glide margin so horizontal `translate3d` transitions never expose viewport edges) and resets both to `0px` in preview, export, and print modes.
- `body.is-dark-stage` toggles automatically from each slide's `data-dark="1"` attribute. `fitStage()` and slide resize hooks re-run on both `resize` and `fullscreenchange`.
- During transitions, the outgoing slide retains **both** `.is-active` and `.is-leaving` until the transition completes, preventing mid-transition collapse.
- Built-in routing & modes: hash slugs (`#/<slide-id>`) and query parameters (`?preview=1`, `?export=1`, `?slide=N&step=S`).

### Source Layout (`slides_build/`)
```text
slides_build/
├── deck.json            # Manifest (metadata, fonts, vendor JS, ordered slide list)
├── tokens.css           # Design tokens (compiled into @layer tokens)
├── theme.css            # Deck-wide visual styling (compiled into @layer theme)
├── speech.json          # Optional ID-keyed speaker script & pacing budget
├── slides/
│   ├── <id>.html        # Required slide markup (full <section> or inner HTML)
│   ├── <id>.css         # Optional slide-local CSS (@layer slide + @scope)
│   └── <id>.js          # Optional IIFE registering WOW.registerFX(<id>, ...)
└── assets/              # Compressed WebP/JPEG/SVG media (auto-inlined on compile)
```

### `deck.json` Schema
```json
{
  "title": "Q4 Architecture Review",
  "lang": "en",
  "deckId": "q4-architecture-review",
  "defaultFx": "glide",
  "totalSlotSec": 1200,
  "fonts": {
    "google": [
      "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400&family=Inter:wght@400;500;600&display=swap"
    ],
    "offline": [
      {
        "family": "CustomDisplay",
        "src": "assets/fonts/custom-display-latin.woff2",
        "weight": "400",
        "style": "normal",
        "display": "swap"
      }
    ]
  },
  "vendorJs": [
    "assets/vendor/ogl.min.js"
  ],
  "slides": [
    {
      "id": "intro",
      "title": "Latency dropped by half after shedding two hops",
      "dark": true,
      "fx": "chapter",
      "steps": 1
    },
    {
      "id": "pipeline",
      "title": "Two redundant proxies drove tail spikes",
      "dark": false,
      "steps": 2
    }
  ]
}
```
- `deckId` namespaces sync channels and `sessionStorage` timer state per deck.
- `defaultFx` sets the fallback transition when a slide omits `fx`.
- `totalSlotSec` is the full allotted presentation slot **including Q&A** (drives the Presenter View Q&A countdown phase; `speech.json` can also set or override it).
- `fonts.google`, `fonts.offline`, and `vendorJs` are optional; omit or leave as empty arrays when unused.
- Reordering `slides[]` and recompiling is completely safe: `speech.json`, CSS `@scope`, hash slugs, and `WOW.registerFX` all key by `id`.

---

## 2. CSS `@layer` & `@scope` Contract

`runtime/shell.html` declares a strict five-layer cascade before **unlayered** print styles:

```css
@layer tokens, base, motion, theme, slide;
```

1. **`tokens`** (`tokens.css`): palette, typography, spacing, and radii custom properties.
2. **`base`** (`runtime/base.css`): stage geometry, `--bleed-x`/`--bleed-y`, reset, focus/a11y, `prefers-reduced-motion`.
3. **`motion`** (`runtime/motion.css`): pure-GPU slide transitions and opt-in animation utilities.
4. **`theme`** (`theme.css`): deck-wide art direction, typography, surfaces, and reusable layout primitives.
5. **`slide`** (`slides/<id>.css`): slide-local styles wrapped in `@scope ([data-slide-id="<id>"])` so rules never leak across slides.
6. **Unlayered** (`runtime/print.css` + `html[data-export="1"]`): always outranks normal declarations in all five layers.

> **WARNING: Zero `!important` inside `theme.css` or `slides/<id>.css`**
> Per **CSS Cascade Level 5**, `!important` **reverses** layer precedence: a layered `!important` in `@layer theme` or `@layer slide` outranks **unlayered** `!important` in `runtime/print.css`, breaking PDF export, `?export=1` parity, and `prefers-reduced-motion` (and `tokens`/`base` `!important` outrank `theme`/`slide` `!important`). Keep layered deck CSS free of `!important`.

### Opt-In Utility Classes (`runtime/motion.css`)
- **`.clip-wrap` / `.clip-line`**: ascender-safe clipped headline entrance (never pair with `text-box: trim-both`).
- **`.rise`**: compositor-only vertical entrance (`transform` + `opacity`).
- **`.fade`**: opacity reveal (avoid delays `>= 160ms` on primary background plates or maps so transitions never flash empty).
- **`.draw-ink`**: SVG `stroke-dashoffset` draw-in (flattened to `0` in print/export).
- **`.odo-slot` / `.odo-track`**: masked tabular-nums odometer roll driven by `--y`.
- **`.q-mark`**: tapered felt-tip highlighter sweep driven by `--md` (delay) and `--q-mark-color`.
- **`.step-reveal[data-at="k"]`**: hidden until the slide receives cumulative class `step-k` (the engine toggles `step-1..step-k` from `data-steps`).
- **`.full-bleed`**: extends an element outward by `calc(-1 * var(--bleed-x))` and `calc(-1 * var(--bleed-y))` (auto-reset to `0px` in print/preview/export). Also apply bleed offsets to `.slide::before`, `.slide::after`, `.q-backdrop`, and background canvases as needed.
- **`.print-only`, `.print-only-vessel`**: hidden during live playback; displayed in `@media print` and `html[data-export="1"]` as static vector/image fallbacks for live Canvas2D or WebGL2 canvases.

### Slide Transitions (`data-fx`)
Supported `data-fx` values: `glide` | `wipe` | `split` | `chapter` | `fade` | `none`.
- **Hard ban on `clip-path` slide transitions**: never animate `clip-path` or set `will-change: clip-path` on `.slide` transitions (triggers macOS Chromium/Brave Metal GPU tile artifacts). Use pure `transform` and `opacity` only.
- Respect `prefers-reduced-motion` and keep inactive/leaving slides cooled (do not override `.slide:not(.is-active)` animation pausing).

---

## 3. Slide Markup & `WOW.registerFX` Lifecycle Hook

### `slides/<id>.html`
Provide either:
- **Inner HTML only** (recommended for conciseness): `compile_deck.py` wraps it in `<section class="slide" data-slide-id="<id>" ...>` using `deck.json` metadata (`dark`, `fx`, `steps`, `title`).
- **A full `<section>` element**: preserve `class="slide"` and `data-slide-id="<id>"` when you need custom attributes or modifier classes directly on `<section>`.

Tag temporary full-screen overlays (such as broadcast press citations) with `data-overlay="1"` so automated word-count checks exclude them and `print.css` hides them cleanly.

### `slides/<id>.js`
Register lifecycle hooks by `slideId` (`compile_deck.py` wraps each file in an IIFE automatically; all callbacks are optional):

```js
window.WOW.registerFX('pipeline', (el, ctx) => {
    let rafId = 0;

    return {
      onEnter(step) { /* slide became active at step */ },
      onStep(step, prevStep) { /* cumulative step changed */ },
      onLeave() {
        cancelAnimationFrame(rafId);
        // Do NOT clearRect() while el.classList.contains('is-leaving')
      },
      onResize() { /* stage resized or fullscreen toggled */ },
      onReplay() { /* R pressed: reset & replay slide FX */ },
      onBeforePrint() { cancelAnimationFrame(rafId); /* freeze & reset parallax */ },
      onAfterPrint() { /* re-measure & resume if active */ },
    };
  });
```

- **Never use hardcoded slide indices** (e.g. `createFX(6, ...)`). Always bind via `WOW.registerFX('<id>', ...)` and query inside `el` (`el.querySelector(...)`).
- Guard ambient loops against `document.hidden`, `prefers-reduced-motion`, `?export=1`, and `?preview=1` (via `ctx`).

### Assets & Lossless Round-Trip
Reference media with relative paths under `assets/` (e.g. `assets/hero.webp`). `compile_deck.py` inlines them as data-URIs and attaches `data-wow-asset="assets/..."` attributes so `scripts/unpack_deck.py` restores the original file tree losslessly. Use calibrated WebP/JPEG compression rather than raw uncompressed PNGs (`qa_and_export.py` warns on decoded PNGs above 100 KB).

---

## 4. `speech.json` Contract (ID-Keyed)

Store speaker notes at `slides_build/speech.json`, keyed by slide `id` so reordering slides never desynchronizes notes:

```json
{
  "totalSlotSec": 1200,
  "slides": {
    "intro": {
      "speaker": "Alex",
      "duration": "0:55",
      "durationSec": 55,
      "clicks": 1,
      "bridge": "Let us trace where those two extra hops entered the request path.",
      "paragraphs": [
        "Every p99 spike last quarter came from one avoidable detour inside our edge tier.",
        "[CLICK] Once we collapsed two legacy proxies into a single path, tail latency fell by forty-eight percent."
      ]
    }
  }
}
```

- **`clicks`** must match the slide's `steps` / `data-steps` exactly.
- **`paragraphs`** use `[CLICK]` markers to partition beats (`beat-0..k`) in the teleprompter and progressively mark passed cues as done.
- **`bridge`** displays in the Presenter View's `Bridge Peek` to cue the editorial transition into the next slide (omit or leave empty if unused).
- **`speaker`** is optional; omit (or use one consistent name) for solo decks to automatically hide multi-speaker chrome.
- `compile_deck.py --speech-out speech_data.json` compiles this ID-keyed object into the ordered array expected by `qa_and_export.py --speech`.

---

## 5. Keyboard & Clicker Controls

| Input | Action |
| :--- | :--- |
| `ArrowRight`, `Space`, `PageDown`, `Enter` | Advance to next `[CLICK]` step, or next slide |
| `ArrowLeft`, `PageUp`, `Shift+Space` | Step backward, or previous slide (final step) |
| `Shift+ArrowRight`, `Shift+ArrowLeft` | Skip remaining builds and jump directly to next / previous slide |
| `0–9` then `Enter` | Digit-jump directly to a slide number |
| `P` | Open dual-screen Presenter View popup (or toggle blocked-popup inline drawer) |
| `Shift+P` | Open floating Document PiP prompter (falls back to `P`) |
| `Shift+S` | Toggle opt-in on-device voice sync (Chrome 139+ on `localhost`/`https`; falls back to timed scroll) |
| `O` | Toggle slide overview grid (Arrows + `Enter`, `Esc` closes) |
| `F` | Toggle browser fullscreen |
| `R` | Replay current slide's animations (`onReplay`) |
| `Home` / `End` | Jump to first / last slide |
| `?` | Toggle keyboard shortcuts cheat sheet |
| `F5` | Reload-blocked (prevents wireless clicker start button from refreshing the deck) |
| Gamepad API | Maps standard clicker / controller next & previous buttons |

Inside Presenter View: `T` cycles the timer mode (Elapsed / Remaining / Delta), `V` cycles layout presets (`balanced`, `prompter`, `visual`), and `[` / `]` adjusts scroll speed (auto-scroll is always on by default, pauses 3.5 s on manual scroll, and yields to `Shift+S` voice sync when active). Do not add unused blackout/whiteout (`B`/`W`), motion-toggle (`M`), or hover-tooltip handlers unless requested.

---

## 6. Minimalist Presenter View (`P`) & Browser/Offline Matrix

All nine capabilities are built directly into `runtime/presenter.{html,css,js}` and `runtime/engine.js`:

1. **Hardened `file://` sync**: `postMessage` primary channel plus guarded `BroadcastChannel` and `localStorage` transports, `sessionToken` + 256-nonce dedupe ring, `HELLO → STATE` handshake, 2 s `PING`/`PONG` heartbeat, `beforeunload` anti-reload protection, and gesture-gated Screen Wake Lock (re-acquired on `visibilitychange`).
2. **Ultra-minimalist DOM-clone previews**: Current and Next-action previews inside isolated Shadow DOM — zero iframes, zero WebGL contexts, zero preview `rAF` loops — paired with a 2 px Keynote-style ready hairline.
3. **Beat-anchored teleprompter**: Segments paragraphs into `beat-0..k` anchored to a top-third eye-line (`62ch` measure), floating-point `scrollY` (avoids sub-pixel truncation stalls) with word-weighted `pxPerSec`, `ResizeObserver` recalculation, 3.5 s pause on manual scroll, scroll preserved across same-slide `[CLICK]` reveals, and `Bridge Peek` for the upcoming transition line.
4. **Pro pacing HUD**: Click the timer (or press `T`) to cycle Elapsed / Remaining / Delta; displays wall-clock and ETA; Pause/Resume and Reset; auto-starts on first advance; persists in `sessionStorage`; 4-state color coding (including cyan when ahead, plus on-pace, amber behind, coral near limit); 3 px dual hairline progress bar; dedicated Q&A countdown phase using `totalSlotSec`.
5. **Multi-speaker chrome**: Speaker pill, handoff chip, and overview dots (automatically hidden on solo decks).
6. **Resizable layout & presets**: 6 px draggable gutter (`--split`, double-click to reset), draggable inline drawer when popups are blocked, and `V` layout presets (`balanced`, `prompter`, `visual`).
7. **Document PiP (`Shift+P`)**: Always-on-top floating prompter on Chrome 116+ and Firefox 151+ desktop; falls back cleanly to `P` elsewhere.
8. **Opt-in on-device voice sync (`Shift+S`)**: Uses Chrome 139+ `SpeechRecognition.processLocally` (local on-device recognition). Requires `http://localhost` (or `127.0.0.1`) or `https://` — launch via `compile_deck.py --serve 8765 --html <deck.html>`. Gracefully falls back to timed auto-scroll on `file://` or unsupported browsers.
9. **Strictly minimal top bar**: Keeps only core delivery controls (sync dot, position, `Prev`/`Next`/`Slides`, timer, scroll speed, font size, `Replay` — auto-scroll is always on with no `Auto` toggle). **Strictly omits** Freeze, Blackout, Whiteout, Motion, PDF, and Audience buttons.

### Why `file://` Differs from `localhost` / `https`
Browsers assign `file://` pages an opaque `null` origin. That isolates or disables `BroadcastChannel`, blocks microphone access required by on-device `SpeechRecognition`, and can restrict Screen Wake Lock or Document PiP depending on browser policy. Serving the compiled single-file deck with `compile_deck.py --serve` gives it a trustworthy local origin while remaining 100% offline.

| Feature | `file://` offline | `localhost` / `https` |
| :--- | :--- | :--- |
| Stage scaling, bleed, keyboard/clicker, overview | Full | Full |
| Presenter View (`P`) via `postMessage` | Full (popup or inline drawer) | Full (popup or inline drawer) |
| `BroadcastChannel` / cross-tab `localStorage` | Guarded / browser-dependent (`null` origin) | Full |
| Shadow DOM previews, teleprompter, pacing HUD | Full | Full |
| Screen Wake Lock | Restricted on some browsers | Full (gesture-gated) |
| Document PiP (`Shift+P`) | Restricted / falls back to `P` | Chrome 116+ / Firefox 151+ desktop (else `P`) |
| On-device voice sync (`Shift+S`) | Unavailable (falls back to timed scroll) | Chrome 139+ `processLocally` (else timed scroll) |
| 16:9 PDF export (`Cmd/Ctrl+P` or headless Chrome) | Full | Full |
| Inlined `assets/` & offline WOFF2 fonts | Full | Full |

---

## 7. 16:9 PDF Export & Offline Fonts

### Print & Export Parity (`runtime/print.css` + `html[data-export="1"]`)
- `runtime/print.css` configures `@page { size: 1920px 1080px; margin: 0; }`, resets `--bleed-x`/`--bleed-y` to `0px`, hides live `canvas` elements (avoiding transparent-canvas white boxes), chrome, and `[data-overlay="1"]`, reveals `.print-only` / `.print-only-vessel`, strips `[mask] { mask: none !important; }` (preventing blurry Quartz pattern rasters and ~25% PDF bloat), strips `stroke` / `paint-order` on `svg text` and `svg tspan` unless opted out via `data-print-stroke="1"` (preventing dilated Chrome `/Type3` halo fonts that corrupt in PDF.js viewers and bloat PDFs by ~30–35%), removes grey flattened `box-shadow` rectangles, and forces the final revealed state of `.clip-line`, `.rise`, `.fade`, `.step-reveal`, `.draw-ink`, and `.odo-track`.
- `html[data-export="1"]` mirrors `@media print` so `?export=1` inspection, `Cmd/Ctrl+P`, and headless Chrome PDF output match across macOS Preview (Quartz) and Chrome/Brave (PDFium).
- **Flex/grid layouts inside slides**: Always place `display: flex` or `display: grid` on an **inner wrapper `<div>`** inside `<section class="slide">` rather than directly on `.slide`, so `runtime/print.css`'s unlayered `.slide { display: block !important; }` keeps working without needing `!important` overrides inside `theme.css`.
- Replace angled CSS gradient highlights (such as felt-tip marker bars) with flat solid/translucent vector fills inside `@media print` and `html[data-export="1"]` to avoid tiled bitmap strips in PDFs.
- `compile_deck.py` safely escapes `</script>` inside embedded payloads; `qa_and_export.py` validates both outer and inner Presenter View JS with `node --check`.

### Offline Fonts (`<= 350 KB` Guideline)
- Default to `fonts.google` (`display=swap`) paired with metric-matched system fallbacks (e.g. `Iowan Old Style`, `Avenir Next`, `SF Pro Display`), awaiting `document.fonts?.ready` before measuring layouts.
- Inline subsetted Latin/Latin-Ext WOFF2 fonts via `fonts.offline` only when strictly disconnected offline font fidelity is required **and** the total added base64 footprint stays **`<= 350 KB`**. Never bloat a shareable HTML file with multi-megabyte font dumps.
