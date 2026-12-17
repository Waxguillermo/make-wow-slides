# WOW Motion, Broadcast Press Overlays, Canvas2D & 3D WebGL Cookbook

Read this reference when choreographing signature animations, broadcast-style primary-source citations, kinetic typography, SVG/Canvas2D simulations, or 3D scenes. Every animation must feel **purposeful, cinema-grade, 100% keyboard-driven, GPU-clean, and PDF-safe**.

---

## 1. Motion Discipline (Zero Cheap PowerPoint Bounce)

- **Compositor-only CSS**: Animate strictly `transform` (`translate3d` / `scale`), `opacity`, `background-size` (felt-tip highlighters), and SVG `stroke-dashoffset`. Never animate `width`, `height`, `top`, `left`, or `margin`.
- **HARD BAN — Zero `clip-path` on full-slide transitions & zero `will-change: clip-path`**: On macOS Apple Silicon Chromium/Brave (Metal GPU compositor), animating `clip-path` (especially `inset(calc(-1 * var(--bleed-y)) ...)` or `circle(...)`) with `will-change: clip-path` fails to invalidate compositor tiles and causes stuck `512×256` rectangular fragments of the new slide floating over the old slide. Always build slide transitions purely with `transform: translate3d(...)` / `scale(...)` + `opacity` (verified by `qa_and_export.py`!).
- **Calibrated curves**:
  - Editorial wipes & overlays: `cubic-bezier(0.76, 0, 0.24, 1)` (`520–700ms`)
  - Confident element entrances & camera glides: `cubic-bezier(0.16, 1, 0.3, 1)` or `cubic-bezier(0.22, 1, 0.36, 1)` (zero elastic overshoot)
  - Critically damped spring feel for tactile 3D tilts / card flips
- **CPU/GPU cooling invariant**: Pause every CSS animation (`.slide:not(.is-active) * { animation-play-state: paused !important; }`) and cancel every Canvas2D / WebGL `requestAnimationFrame` loop whenever `cur !== slideIdx || document.hidden || IS_EXPORT || IS_PREVIEW || prefers-reduced-motion`.
- **Keyboard-first pacing**: Drive every dramatic beat via slide entry or `[CLICK]` (`step-1`, `step-2`, ...). Never require mouse hover or mouse clicks, and never let an animation run longer than the slide's spoken window.
- **Avoid unnatural gimmicks**: Do **not** put black censorship/redaction-bar animations over normal analytical labels (e.g., *What it omits* / *Non-press*) — use crisp typography or felt-tip highlights instead.

---

## 2. Cinema-Grade Slide Transitions (100% Pure GPU, Zero Tile Artifacts)

Pick a purposeful pure-GPU transition per beat (`data-fx` on `<section>`, `will-change: transform, opacity` ONLY):
- **`wipe` / `glide`** (default directional editorial glide): Incoming `.slide.is-active:not(.is-leaving)` glides cleanly from `opacity: 0; transform: translate3d(±36px, 0, 0)` → `translate3d(0, 0, 0)` (`520ms cubic-bezier(0.16, 1, 0.3, 1)`), while outgoing `.slide.is-leaving` recedes slightly (`translate3d(∓28px, 0, 0) scale(0.992)` + soft dim).
- **`split` / `chapter`** (chapter turn): Subtle micro-zoom dissolve (`opacity: 0; scale(1.016) → scale(1)` incoming; `scale(1) → scale(0.988)` leaving, `580ms`).
- **`fade`** (hushed dark-to-dark finale): Gentle cross-fade (`620ms ease`) with zero dim flash.
- **`morph` (Magic Move / FLIP)**: Align focal coordinates across consecutive slides sharing a map, diagram, or 3D subject so the shared hero glides smoothly via `transform` into its new frame.

### Leaving-Slide Freeze Invariant (Zero Mid-Transition Vanishing)
- Never remove `.is-active` from the outgoing slide until the transition finishes: keep **both** `.is-active` and `.is-leaving` on `leavingEl`, and target incoming animations with `.slide.is-active:not(.is-leaving)`.
- Freeze outgoing DOM & CSS (`animation-play-state: paused !important; transition: none !important;` on `.slide.is-leaving *`) so headings, odometers, and SVG strokes never collapse backward mid-transition.
- Keep outgoing Canvas2D / WebGL frames painted during the transition: when `slides[slideIdx].classList.contains('is-leaving')`, cancel `rAF` **without calling `clearRect()`**, and clear only once `is-leaving` is removed after the transition timer completes.
- Never put a delayed `.fade` (`160ms+`) on an incoming slide's main map or background plate, or the first frames of the transition will flash blank empty paper.

---

## 3. Signature Pattern: Full-Screen Broadcast Article Citations (*Quotidien* / Documentary Style)

Ideal for **press reviews, media duels, research paper excerpts, regulatory filings, or rival statements** — turns dry text quotes into the deck's most memorable visual moment.

### Anatomy & Multi-Step Choreography (`data-steps="2"`, 100% Keyboard)
1. **Blurred full-bleed studio backdrop (`.q-backdrop`)**: Spans full bleed (`inset: calc(-1 * var(--bleed-y)) calc(-1 * var(--bleed-x))`, dark radial vignette + `backdrop-filter: blur(8px)`) hovering cleanly over the slide.
2. **Photographed broadsheet/article page (`.q-paper`, `~1180–1240px` wide)**:
   - Crisp inline SVG **media masthead/logo** + date/edition rule at top
   - Authentic headline + byline
   - **Real multi-paragraph article excerpt** (display full surrounding context prose, not just an isolated one-liner, so the audience sees what is highlighted *inside* the real article!)
3. **Continuous TV-documentary camera tracking (`5.5–6.5s` smooth `@keyframes`)**:
   - Lands with subtle 3D perspective (`perspective(1700px) translate3d(-44px, 118px, 0) rotateX(11deg) rotateZ(-2.2deg) scale(0.84)`), settles flat cleanly (`15%–24%`), then performs a **slow continuous zoom + vertical pan** (`translate3d(0, -56px, 0) scale(1.105)`) tracking down the highlighted passages.
4. **Shallow depth-of-field dim (`.q-dim`) + sequential felt-tip highlighter (`.q-mark`)**:
   - Surrounding context prose softly dims (`opacity: 0.28; filter: blur(0.35px)`) at `~1.3s`.
   - Tapered felt-pen sweeps (`background-size: 0% 86% → 100% 86%`, `box-decoration-break: clone`, staggered delays `--md: 1.6s / 2.7s / 3.8s`) illuminate each decisive quote — warm yellow for lead source, coral/crimson for counter-source!
5. **Broadcast chyron bar (`.q-chyron`)**: Compact bottom strip naming outlet ownership/angle in 1 crisp line.
6. **Three-beat keyboard cadence** *(always tag temporary full-screen overlays with `data-overlay="1"` so automated QA excludes them from base-slide word counts)*:
   - **Step 0**: Article 1 takes over full screen (camera glides + yellow highlights).
   - **`[CLICK]` Step 1**: Article 1 sweeps cleanly out left (`translate3d(-150px, -14px, 0) rotateZ(-1.8deg)`), Article 2 swings in full screen (camera glides + coral highlights). *(Variant for 24h clashes: show both articles side-by-side full screen with a `+24h LATER` badge and a `+1.4s` staggered drop on Article 2!)*
   - **`[CLICK]` Step 2**: Overlays dismiss cleanly (`opacity: 0`) to reveal the **underlying crisp side-by-side decoding board** underneath — AND in `@media print` / PDF export, hide `.q-backdrop` and `.q-takeover` so the PDF prints the clean analytical comparison board automatically!

---

## 4. High-Impact 2D Editorial & Kinetic Signatures

Choose 1–3 tailored signatures per deck (never cram everything together):
- **Vertical Slot-Roller Odometer KPIs (`barvian/number-flow` idiom)**: Stacked `0..9` digit tracks in `1.22em` masked slots rolling cleanly on entry or morphing live on `[CLICK]`.
- **Measured SVG Ink-Draw (Safari-safe & Print-safe)**: Measure `Math.ceil(el.getTotalLength())` into `--L` (never `pathLength="1"`). For dashed lines or hatched fills, animate a solid white `<mask maskUnits="userSpaceOnUse" x="..." y="..." width="..." height="...">` stroke — **ALWAYS set explicit `x`, `y`, `width`, `height` covering the full SVG `viewBox` (plus margin)** so cropped/non-zero `viewBox` origins never clip strokes in mid-canvas, and disable `[mask] { mask: none !important; -webkit-mask: none !important; }` in `@media print` / `html[data-export="1"]` so macOS Preview/Quartz never rasterizes masked `<pattern>` fills into blurry pixel bands.
- **Calligraphic Swoopy Arrows & Organic Understrokes (`swoopy-drag` / `rough-notation` idiom)**: Tapered curved SVG leader arrows replacing boxy callout rectangles, plus subtle hand-drawn ink underlines/circles.
- **Riding Bar Labels & Physical Flow Conduits**: Value labels riding growing bar tips (`.rbar-rider`), and Canvas2D flow conduits (data, energy, liquidity, or traffic streams reacting to bottlenecks or gates with visual back-pressure ripples).
- **Ambient Canvas2D Streamlines & Isolines**: Whisper-quiet (`0.06–0.12` opacity) drifting maritime currents or topographic elevation contours on dark bookends, paired with a single pre-baked `128×128` static paper-grain tile (zero live `<feTurbulence>` filter burn).

### Exact Canvas2D-over-SVG Pixel-Lock Rule (Critical!)
Whenever Canvas2D animates vessels, pulses, or icons along an SVG `<path>`:
- **NEVER** apply `data-depth` parallax directly to the sibling `<canvas>` or rely on manual viewBox offsets.
- **ALWAYS** project live on every frame using the SVG element's exact screen matrix:
  ```js
  const cr = canvas.getBoundingClientRect();
  const sx = canvas.width / cr.width, sy = canvas.height / cr.height;
  const m = pathEl.getScreenCTM();
  ctx.setTransform(m.a * sx, m.b * sy, m.c * sx, m.d * sy, (m.e - cr.left) * sx, (m.f - cr.top) * sy);
  ```
- Sample moving heads via `pathEl.getPointAtLength(u * totalLen)` (`N = 320` for wakes/trails) so animated objects remain sub-pixel locked across parallax, Ken Burns, zoom, fullscreen, and bleed. Initialize `activatedAt = -1` and set it from the `rAF(t)` timestamp on frame 1.
- **Sync vessel/pulse entrance with `.draw-ink` completion**: Assign each route an explicit per-route `r.delay` (`>= pathDelay + pathDur * 0.85`) before fading in its Canvas2D ship or pulse, so animated markers NEVER float in mid-air ahead of a route that has not finished drawing!
- **Bind controllers by `data-slide-id`, NEVER hardcoded integer index**: Resolve each Canvas2D/WebGL controller's slide dynamically via `canvas.closest('.slide')` or `slideIndexById('...')` inside the single-file HTML runtime — never `createRouteCanvas(6, ...)` — so inserting, reordering, or removing slides never causes silent off-by-one animation breakage.

---

## 5. 3D Animations & Spatial Showcases (When Requested or Fitting)

Use 3D when it amplifies **spatial depth, hardware/product craft, global geopolitics, neural/system architectures, or keynote spectacle** — pick the lightest tier that achieves real WOW:

### Tier 1 — Pure CSS 3D Stage (0 KB Overhead, Crisp Vector Text, Prints Cleanly)
Best for: **isometric layered architectures, exploding UI/system stacks, floating multi-plane dioramas, 3D dossier tilts**.
- Wrap focal scene in `perspective: 1400px;` + `.stage-3d { transform-style: preserve-3d; }`.
- Choreograph **keyboard `[CLICK]` camera shifts**: Step 0 isometric overview (`rotateX(52deg) rotateZ(-36deg)`) → Step 1 explode vertical `translateZ(...)` layers, dim inactive planes to `0.24`, and glide camera focus onto the spotlighted layer.
- Calm ambient breathing (`±2.5deg` CSS keyframe, paused when inactive) — zero mouse needed. Set `backface-visibility: hidden` and skip heavy `backdrop-filter` in `@media print`.

### Tier 2 — Pure Canvas2D Mathematical 3D Engine (~80–120 Lines JS, < 5 KB, 100% Offline)
Best for: **stippled halftone globes (`cobe` idiom) rotating to strategic lat/lon targets, 3D neural tensor lattices, rotating wireframe terrains, 3D embedding clouds (PCA/UMAP), orbital constellations**.
- Project 3D `(x, y, z)` via 3×3 Euler/quaternion rotation + perspective divide (`fov / (fov + z)`), depth-sort (`painter's algorithm`), and ease target `(lat, lon)` or `(yaw, pitch, zoom)` smoothly across keyboard `[CLICK]` steps.
- Pair with a crisp `.print-only` static SVG/image fallback of the final camera pose for PDF export.

### Tier 3 — WebGL2 Shaders / OGL / Three.js (Full Volumetric & Mesh 3D)
Best for: **explicitly requested 3D keynotes, realistic product/hardware 3D models, custom GLSL terrain/fluid/light-field shaders, GPU particle fields**.
- **Lightest offline option**: Self-contained inline WebGL2 vertex + fragment shader (`< 100` lines, `< 6 KB`, zero external CDN) for procedural 3D elevation contours, volumetric light fields, raymarched emblems, or GPU particles.
- **Full scene graph (`OGL` ~30 KB or `Three.js`)**: Confirm file-weight/offline preference with the user; share **1–2 WebGL contexts max** (never one renderer per slide); pause rendering immediately when `cur !== slideIdx || document.hidden`; wrap init in `try/catch` graceful fallback; and ALWAYS provide a crisp `.print-only` static SVG or pre-rendered `<img>` fallback for `@media print` PDF export!
