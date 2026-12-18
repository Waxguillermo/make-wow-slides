# Newsroom Data Visualization & Precision SVG Cartography

Read this reference whenever a deck includes charts, KPI comparisons, timelines, source duels, or maps. Distills visual journalism craft from *Financial Times* (`chart-doctor`), *NYT Graphics* (`ai2html`, `swoopy-drag`), *BBC* (`bbplot`), *Reuters Graphics*, *The Pudding*, and *Jacques Bertin* (`riatelab/bertin`).

---

## 1. Visual Vocabulary & Encoding Integrity

- **Match chart to analytical relationship (FT Chart Doctor)**:
  - *Deviation / Contrast* → Diverging horizontal bars on a **single shared scale** (zero dual axes) or left-to-right **slopegraph**.
  - *Time progression* → Always flow **left-to-right** (`older → newer`). Never place a newer year left of an older year on an unscaled horizontal axis.
  - *Magnitude vs. Ratio (Bertin Semiology)* → Proportional symbols/bars for absolute volumes (revenue, tonnage, latency, headcount); choropleths strictly for normalized ratios (`% of total`, per-capita, growth rate).
  - *Qualitative rating* → **NEVER use continuous numerical progress bars** (`32%`, `74%`) for qualitative assessments. Use discrete ordinal pips (`●○○` / `●●○` / `●●●`) or direct semantic labels.
  - *Shock windows & benchmarks* → Shade event intervals (`markArea`) and draw dashed baseline references (`100 = baseline`) with explicit gap brackets.
- **Zero double-encoding**: Never display the exact same hero KPI both as an oversized numeral AND again in a bar chart right underneath on the same slide.
- **Direct labeling beats external legends**: Attach values directly to bars (riding labels), line endpoints, or curved **swoopy leader arrows** (`1wheel/swoopy-drag`) rather than boxed legends duplicating on-chart labels. Before placing a curved arrow's start `(x, y)` next to an SVG `<text>` block, estimate the real horizontal advance width (`~0.58 × fontSize × charCount`) so the arrow never pierces the last letters of the label.
- **Zero "botsplaining" subtitles**: Never explain your chart design (*"Single shared scale, no dual axis"*). State the actual analytical insight and units.
- **Explicit axis scales & geometric alignment**:
  - Never draw faint gridlines without numeric tick labels (`0%`, `+1%`, `+2%`).
  - When pairing an SVG timeline or flow conduit with a CSS grid of columns above/below it, compute exact SVG X-coordinates directly from the CSS grid column edges/centers — never eyeball coordinates on a stretched `preserveAspectRatio="none"` SVG.

---

## 2. Dual-Frame Comparisons & Source Duels (*Reuters / Broadsheet* Grammar)

- **Locked visual symmetry**: When contrasting two rival claims, press framings, or architectures (e.g., Scenario A vs. Scenario B, Outlet A vs. Outlet B), anchor both columns on matched vertical baselines and give **mirror hero KPIs** at the exact same scale whenever one side leads with a big metric.
- **Pair with full-screen broadcast overlays** (see [motion-and-3d-cookbook.md](./motion-and-3d-cookbook.md)): Step 0 spotlights Source 1 full screen → Step 1 spotlights Source 2 full screen → Step 2 reveals the crisp side-by-side decoding board underneath (which also prints cleanly in PDF).
- **Editorial restraint**: Keep rows telegraphic (`3–4` rows max per side, `<= 12` words each), and separate caveats/methodology notes with an open `2px` top hairline rather than repeating heavy dark footer slabs.

---

## 3. Microscopic Cartographic Precision (Zero Sloppy Seams!)

- **Real coastlines only**: Project genuine Natural Earth (`1:10m` / `1:50m`) GeoJSON into clean inline SVG paths via a Python script in `scratch/`. Never hand-draw blobby fake continents.
- **ZERO Letterbox Color-Mismatch Strips on Framed Maps (Mandatory!)**:
  - **Never** use `preserveAspectRatio="xMidYMid meet"` on a framed `.map-frame` sea/region map — any slight aspect-ratio mismatch between the SVG `viewBox` and the CSS frame exposes flat letterbox bands of a visibly different solid color along the top/bottom or sides!
  - **Always enforce all 3 rules together on every framed SVG map**:
    1. Calibrate the SVG `viewBox` width/height ratio to match the rendered `.map-frame` CSS ratio within `< 0.5%`;
    2. Use `preserveAspectRatio="xMidYMid slice"` so the map fills the frame cleanly edge-to-edge;
    3. Oversize the `<rect fill="url(#sea-...)">` background generously past the `viewBox` (`x="-200" y="-200" width="W+400" height="H+400"`) so zero flat edge can ever peek through during Ken Burns settle or scaling.
- **ZERO Routes Cut Off Mid-Canvas or Floating Off-Pin (Mandatory!)**:
  - Every route, corridor, or supply line exiting the map frame MUST extend **cleanly past the `viewBox` boundary** (`x <= vx - 40` or `y >= vy + vh + 40`) — never terminate abruptly in open water!
  - Every internal route endpoint MUST snap to the **exact `(cx, cy)` center** of a visible anchor pin (never leave a line floating short of a coast or city).
- **Baseplate vs. Typography Separation (`ai2html` discipline)**:
  - Desaturated low-contrast land fills + subtle radial sea gradient + coastal halos so routes and pins command 100% visual priority.
  - Haloed labels (`paint-order: stroke; stroke: <matching-bg>; stroke-width: 4px; stroke-linejoin: round;`) for **live HTML**, with a **strict `>= 13px` font floor** inside every SVG `viewBox` (zero `9.5px` micro-text on mini-maps!). **PDF/PDF.js safety**: `runtime/print.css` automatically strips `stroke` on `svg text`/`svg tspan` in `@media print` and `html[data-export="1"]` so Chrome never emits dilated `/Type3` halo fonts (which render as dark blobs in PDF.js — Firefox, Google Drive, Notion — and inflate PDF weight by ~30–35%). When a critical label crosses dense lines or coastlines and still needs PDF separation, place a discreet light vector `<rect class="print-only">` pill directly behind that `<text>` (invisible in live HTML, crisp in PDF).
  - Curate labels by tier; use thin elbow leader lines (`d3-annotation`) for dense clusters; verify at `2×` zoom that zero dashed paths, swoopy arrows, or borders cut across place names.
  - Encode operational status in geometry (**solid** active vs. **dashed** planned/stalled; animated `×` for blocked links; hatched `<pattern>` for contested/excluded zones). Always set explicit `x`, `y`, `width`, `height` covering the full `viewBox` on every `<mask maskUnits="userSpaceOnUse">` (prevents silent mid-sea clipping on non-zero `viewBox` origins), and strip `[mask]` in `@media print` / `html[data-export="1"]` so hatched `<pattern>` polygons stay 100% crisp vector in macOS Preview (Quartz) and Chrome (PDFium).
  - Pair every animated Canvas2D vessel/object with a `.print-only-vessel` inline SVG silhouette for PDF parity, and omit boilerplate technical basemap credits from slide footers.
