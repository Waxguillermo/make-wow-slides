---
name: make-wow-slides
description: >-
  Design and build bespoke, cinema-grade animated HTML presentations delivered as one
  self-contained shareable HTML file with exact 16:9 vector PDF export and a minimalist
  dual-screen Presenter View (auto-teleprompter, timer, Wake Lock). Supports tailored art
  directions (editorial, keynote, broadcast press-review, scientific, Swiss, brand DA)
  and WOW 2D/SVG/Canvas/3D WebGL animations with strict anti-AI-slop discipline. Activate
  whenever the user invokes /make-wow-slides or asks to create slides, a pitch deck, a
  keynote, or an animated presentation. Don't use for editing an existing
  docs.google.com/presentation URL in place, and don't use when the user invokes
  /notion-slides or asks for Notion slides.
license: MIT
compatibility: Requires uv (Python 3.10+) and Chrome/Chromium/Edge for PDF export; optional node for JS syntax checks.
metadata:
  author: jbouniol
  version: "2.0.0"
---

# Bespoke Animated HTML Presentation Engine (`/make-wow-slides`)

Design and engineer high-craft, zero-slop interactive presentations compiled into **one standalone shareable HTML file** (`<Name>.html`, targeting `< 3–5 MB`), paired with an **exact 16:9 vector PDF backup** (`<Name>.pdf`) and an **ultra-minimalist Presenter View (`P`)**.

> **Core Philosophy: Frozen Invisible Engine, 100% Creative Front-End**
> The versioned `runtime/` handles *only* invisible mechanics (`1920×1080` scaling, viewport bleed, keyboard/clicker navigation, Presenter View, and print pagination). You hold **100% creative freedom** over everything the audience sees: palette, typography, grids, layouts, SVG dataviz, photography, Canvas2D, CSS 3D, WebGL2, and bespoke animations. Every deck must feel custom-designed for its topic, audience, and tone. Never recycle templates or themes.

## Modular Structure

Paths below are relative to the skill root directory (for example `~/.gemini/config/skills/make-wow-slides/`, `.claude/skills/make-wow-slides/`, or `.agents/skills/make-wow-slides/`). Run script commands from the skill root or prefix them with its path.

```text
make-wow-slides/
├── SKILL.md                          # Workflow, freedom boundaries & QA gates
├── runtime/                          # Frozen invisible engine (never rewritten per deck)
│   ├── shell.html                    # Single-file HTML shell & mount points
│   ├── base.css                      # 1920x1080 stage, --bleed-x/y, a11y, reduced-motion
│   ├── motion.css                    # Pure-GPU transitions & opt-in animation utilities
│   ├── print.css                     # Unlayered @media print + html[data-export="1"] PDF
│   ├── engine.js                     # Scaling, steps, keyboard/clicker, WOW.registerFX, sync
│   ├── presenter.html                # Minimalist dual-screen Presenter View markup
│   ├── presenter.css                 # Presenter View & Document PiP styling
│   └── presenter.js                  # Prompter, pacing HUD, clones, PiP & voice sync
├── references/                       # Read only what applies
│   ├── anti-slop-and-craft.md        # 4-axis matrix, 6 worlds, blacklist, media, typo & contrast
│   ├── motion-and-3d-cookbook.md     # Transitions, press overlays, SVG/Canvas2D & 3D WebGL
│   ├── dataviz-and-cartography.md    # Newsroom charts, Bertin semiology & SVG maps
│   ├── runtime-presenter-pdf.md      # Manifest, @layer/@scope, WOW.registerFX, Presenter & PDF
│   └── speech-and-delivery.md        # Oral scripts, Q&A budgets, spelled-out numbers, WPM
└── scripts/
    ├── compile_deck.py               # Compiles modular source, patches, upgrades & serves
    ├── unpack_deck.py                # Unpacks a compiled HTML deck back to editable source
    └── qa_and_export.py              # APCA/WCAG, slop/weight, JS, speech, PDF & PNG QA
```

- **Always read before Phase 2**: [anti-slop-and-craft.md](references/anti-slop-and-craft.md) and [runtime-presenter-pdf.md](references/runtime-presenter-pdf.md).
- **Read when relevant**: [motion-and-3d-cookbook.md](references/motion-and-3d-cookbook.md) (motion, press overlays, 3D), [dataviz-and-cartography.md](references/dataviz-and-cartography.md) (charts, KPIs, maps, timelines), [speech-and-delivery.md](references/speech-and-delivery.md) (spoken scripts).

## Core Invariants (Exact Specs Live in `references/`)

1. **Clean Deliverables**: Output only `<Name>.html` and `<Name>.pdf` in the user's workspace; keep modular deck source (`slides_build/`), staged assets, compiled `speech_data.json`, and QA renders in a scratch directory (`<scratch_dir>/slides_build/`).
2. **Versioned Engine, 100% Creative Front-End**: Author only `deck.json`, `tokens.css`, `theme.css`, `speech.json` (ID-keyed), `slides/<id>.html` (plus optional `.css`/`.js`), and `assets/`. Never rewrite `fitStage`, Presenter View, or `@media print` from scratch; `scripts/compile_deck.py` compiles them into **one** self-contained, `file://`-safe `.html`. Zero imposed visual aesthetic.
3. **Zero-Bar Full-Viewport Bleed**: Fixed `1920×1080` uniformly scaled stage plus `--bleed-x`/`--bleed-y` extensions across ultrawide, 16:10, and 4:3 screens (reset to `0px` in print and preview).
4. **100% Keyboard-First & Clicker-Hardened Delivery**: Every reveal, `[CLICK]` beat (`step-1..k`), broadcast overlay, and 3D camera shift works strictly via keyboard or clicker with zero mouse-hover dependency. `F5` reload is blocked, `Shift+Arrow` skips directly between slides, `0–9` + `Enter` digit-jumps, and Gamepad API clickers are supported.
5. **Ultra-Minimalist Presenter View (`P`), PiP & Voice Sync**: Hardened `file://` sync, Shadow DOM-clone previews, beat-anchored auto-teleprompter, pacing HUD, Wake Lock, blocked-popup drawer, Document PiP floating prompter (`Shift+P`), and opt-in on-device voice sync (`Shift+S`, Chrome 139+ on `localhost`/`https`). Strictly omits Freeze, Blackout, Whiteout, Motion, PDF, and Audience buttons.
6. **Anti-Slop, Microscopic Precision & Pure-GPU Transitions**: Enforce the blacklist, APCA + WCAG contrast (`>= 4.5:1`, `APCA |Lc| >= 60`), `>= 13px` SVG floor, ascender-safe clipped titles and serif italic cushion, edge-bleeding SVG maps (`xMidYMid slice`), bounded `<mask maskUnits="userSpaceOnUse">`, **pure-GPU `transform`/`opacity` slide transitions (zero `clip-path` slide transitions or `will-change: clip-path`)**, leaving-slide Canvas freeze, `prefers-reduced-motion`, CSS `@layer`/`@scope` with **zero `!important` in layered `theme`/`slide` CSS**, `WOW.registerFX` / `data-slide-id` bindings (zero hardcoded indices), and vector-clean `@media print` fallbacks.
7. **Factual Fidelity**: Never invent statistics, quotes, citations, or fake quantitative bars for qualitative ratings.

## Three-Phase Workflow

### Phase 1: Discovery, Creative Direction & Storyboard

1. **Absorb Source Material**: Read project files, notes, or briefs to extract real facts, figures, quotes, speaker roster, and **total time slot (including Q&A)**.
2. **Propose Creative Direction & Visual Dimension Cursor**: Commit to a bespoke 4-axis mix (Aesthetic World × Surface Grammar × Typography × Signature Motion) and explicitly propose the visual dimension cursor when open:
   - **2D Editorial / Graphic**: crisp typography, SVG dataviz, cartography, broadcast press overlays.
   - **Hybrid 2.5D (CSS 3D + Canvas2D)**: isometric exploding stacks, depth dioramas, math-projected 3D globes or lattices.
   - **Full 3D WebGL Showcase**: Three.js / OGL / GLSL shaders, interactive 3D models, volumetric stage lighting.
   Ask concise clarifying questions only for genuinely open decisions (dimension cursor, dark vs. light stage, speaker language comfort, offline fonts vs. weight).
3. **Approve Storyboard**: Present a concise slide-by-slide table (assertion headline without trailing period or em-dash, varied macro-layouts with zero consecutive repeats, visual hero + animation + `[CLICK]` steps, target duration and speaker).

### Phase 2: Author Modular Source & Compile

1. Read the applicable `references/` files.
2. Author `<scratch_dir>/slides_build/` (`deck.json`, `tokens.css`, `theme.css`, optional ID-keyed `speech.json`, `slides/<id>.html` + optional `.css`/`.js`, and `assets/`). Compress photos, screenshots, and generated images as calibrated WebP/JPEG (never raw uncompressed PNGs). Tag temporary full-screen overlays with `data-overlay="1"` for accurate word counts.
3. Compile into one standalone HTML (omit `--speech-out` if there is no speaker script):
   ```bash
   uv run --no-project python -B scripts/compile_deck.py \
     --src "<scratch_dir>/slides_build" \
     --out "<output_dir>/<Name>.html" \
     --speech-out "<scratch_dir>/speech_data.json"
   ```
4. **Incremental Edits, Reordering & Upgrades**:
   - **1-slide patch**: `uv run --no-project python -B scripts/compile_deck.py --patch-slide "<output_dir>/<Name>.html" --id "<id>" --html "<scratch_dir>/slides_build/slides/<id>.html"` *(optional `--css`, `--js`, `--src` for assets)*
   - **Reorder slides**: edit `slides[]` order in `deck.json` and recompile (ID-keyed `speech.json` and `WOW.registerFX` follow automatically).
   - **Unpack a compiled deck**: `uv run --no-project python -B scripts/unpack_deck.py --html "<output_dir>/<Name>.html" --out-dir "<scratch_dir>/slides_build"`
   - **Zero-token runtime upgrade**: `uv run --no-project python -B scripts/compile_deck.py --upgrade OldDeck.html`

### Phase 3: Automated Gate, Visual Redline & Live Browser Test

1. **Run the QA Gate & Cross-Engine PDF Export** (checks weight, slop, APCA + WCAG contrast, `node --check`, speech parity, and 16:9 PDF):
   ```bash
   uv run --no-project python -B scripts/qa_and_export.py \
     --html "<output_dir>/<Name>.html" \
     --pdf "<output_dir>/<Name>.pdf" \
     --speech "<scratch_dir>/speech_data.json" \
     --out-dir "<scratch_dir>/qa"
   ```
   Omit `--speech` if unspoken. Pass `--allow-pipes` for intentional pipe characters, and `--skip-quartz` on Linux/Windows (or to force the `pypdf`/`pypdfium2` fallback).
2. **Static Visual Redline**: Inspect rendered PNGs in `qa/pdf_pngs/`, any flagged Quartz-vs-PDFium diffs in `qa/pdf_qdiff/`, and `qa/live_pngs/` directly as images for ascender clipping, roman-to-italic kerning, map edge strips, arrow/label overlaps, blurry hatching, density, contrast, and PDF vector purity.
3. **Live Browser Test** (first full draft and major motion, 3D, or Presenter View changes; skip tiny wording fixes): serve locally on `127.0.0.1` via:
   ```bash
   uv run --no-project python -B scripts/compile_deck.py --serve 8765 --html "<output_dir>/<Name>.html"
   ```
   Step through slides and `[CLICK]` beats with `ArrowRight`/`Space` in a live browser to verify pure-GPU transitions (zero tile glitches or vanishing outgoing Canvas/text), 3D renders, seamless bleed, and zero console errors; spot-check Presenter View (`P`) sync and teleprompter scroll. Serving via `--serve` also unlocks `Shift+S` on-device voice sync and reliable `Shift+P` Document PiP locally.
4. **Deliver**: Fix caught defects, re-run `qa_and_export.py`, stop any temporary local server, and provide clickable `file://` links to `<Name>.html` and `<Name>.pdf` plus key shortcuts.

## Living Skill Evolution (Confirm First)

When a session yields a reusable animation primitive, 3D pattern, or QA invariant the user wants to keep, propose updating the skill root directory. Always ask explicit confirmation first, and verify scripts cleanly without leaving `__pycache__/`.
