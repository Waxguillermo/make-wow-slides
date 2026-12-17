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
---

# Bespoke Animated HTML Presentation Engine (`/make-wow-slides`)

Design and engineer high-craft, zero-slop interactive presentations delivered as **one standalone shareable HTML file** (`<Name>.html`, targeting `< 3–5 MB`) paired with a **pixel-clean 16:9 vector PDF backup** (`<Name>.pdf`) and a **minimalist dual-screen Presenter View (`P`)**.

> **Core Philosophy — Maximum Creative Freedom, Strict Engineering Invariants**
> Every deck must feel custom-designed for its topic, audience, and tone — never recycled from a previous presentation. Keep **full creative freedom** on aesthetic world, layouts, photography/3D, and WOW animations, while enforcing **hard invariants** on anti-AI-slop discipline, full-bleed viewport scaling, keyboard-first delivery, visual precision, PDF parity, and verified live + static QA.

## Modular References (Read Only What Applies)

```text
~/.gemini/config/skills/make-wow-slides/
├── SKILL.md                                # Workflow, freedom boundaries & QA gates
├── references/
│   ├── anti-slop-and-craft.md              # 4-axis matrix, 6 worlds, anti-slop list, real media, typo & contrast
│   ├── motion-and-3d-cookbook.md           # Transitions, broadcast press overlays, SVG/Canvas2D & 3-tier 3D WebGL
│   ├── dataviz-and-cartography.md          # Newsroom charts (FT/NYT/BBC/Reuters), Bertin semiology & SVG maps
│   ├── runtime-presenter-pdf.md            # 1920x1080 bleed, multi-step keyboard engine, Presenter View, @media print PDF
│   └── speech-and-delivery.md              # Live oral scripts: Q&A budgets, spelled-out numbers, natural tone, speaker level
└── scripts/
    └── qa_and_export.py                    # Generic contrast, slop/weight gate, JS check, speech parity, Chrome PDF & PNG QA
```

- **Always read before Phase 2**: [anti-slop-and-craft.md](./references/anti-slop-and-craft.md) and [runtime-presenter-pdf.md](./references/runtime-presenter-pdf.md).
- **Read for WOW animations, broadcast article overlays, or 3D**: [motion-and-3d-cookbook.md](./references/motion-and-3d-cookbook.md).
- **Read for charts, KPIs, maps, timelines, or media comparisons**: [dataviz-and-cartography.md](./references/dataviz-and-cartography.md).
- **Read when authoring Presenter View scripts / `speech_data.json`**: [speech-and-delivery.md](./references/speech-and-delivery.md).

---

## Core Invariants (Summary — Exact Specs Live in `references/`)

1. **Clean Deliverables & Workspace**: Output only `<Name>.html` and `<Name>.pdf` in the user's workspace; keep all build generators (`build_deck.py`), media staging, and QA renders under `<artifact_dir>/scratch/slides_build/`.
2. **Zero-Bar Full-Viewport Bleed**: Fixed `1920×1080` uniformly scaled stage + `--bleed-x`/`--bleed-y` full-bleed extensions (reset to `0px` in print/preview).
3. **100% Keyboard-First Delivery**: Every reveal, multi-step `[CLICK]` beat (`step-1..k`), broadcast overlay, and 3D camera shift works strictly via keyboard/clicker — zero mouse-hover dependencies unless explicitly requested.
4. **Minimalist Presenter View (`P`)**: Triple-transport `file://` sync, sub-pixel auto-teleprompter, cumulative pacing timer, Wake Lock, and blocked-popup drawer — strictly without Freeze, Black/White, Motion, PDF, or Audience buttons (details in `runtime-presenter-pdf.md`).
5. **Anti-Slop & Microscopic Precision**: Apply the full blacklist, contrast floor (`>= 4.5:1`), `>= 13px` SVG floor, ascender-safe clipped titles + serif italic cushion, edge-bleeding SVG maps (`xMidYMid slice`), explicit `x/y/width/height` bounds on `<mask maskUnits="userSpaceOnUse">`, **pure GPU `transform`/`opacity` slide transitions (zero animated `clip-path` or `will-change: clip-path` on `.slide` — avoids macOS Chromium/Brave Metal GPU tile bugs)**, leaving-slide Canvas freeze, `data-slide-id` JS bindings (zero hardcoded indices), and vector-clean `@media print` fallbacks (`[mask] { mask: none !important; }`, flat vector highlights) documented in `references/`.
6. **Factual Fidelity**: Never invent statistics, quotes, citations, or fake quantitative bars for qualitative ratings.

---

## Three-Phase Workflow

### Phase 1: Discovery, Creative Direction & Storyboard (Always First)

1. **Absorb Source Material**: Read project files, notes, or briefs to extract real facts, figures, quotes, speaker roster, and **total time slot (including Q&A)**.
2. **Propose Creative Direction & Visual Dimension Cursor**: Commit to a bespoke 4-axis mix (Aesthetic World × Surface Grammar × Typography × Signature Motion) and **explicitly propose the Visual / 3D Dimension Cursor** upfront when open:
   - **2D Editorial / Graphic** *(crisp typography, SVG dataviz, cartography, broadcast press overlays)*
   - **Hybrid 2.5D (CSS 3D + Canvas2D)** *(isometric exploding stacks, depth dioramas, math-projected 3D globes/lattices)*
   - **Full 3D WebGL Showcase** *(Three.js / OGL / GLSL shaders, interactive 3D models, volumetric stage lighting)*
   Use `ask_question` only for genuinely open decisions (e.g. dimension cursor, dark vs light stage, speaker language comfort, offline fonts vs weight).
3. **Approve Storyboard**: Output a concise slide-by-slide table (assertion headline without trailing period or em-dash, varied macro-layouts with zero consecutive repeats, visual hero + WOW 2D/3D animation + `[CLICK]` steps, target duration & speaker).

### Phase 2: Build Single-File HTML + Presenter Runtime

1. Read the applicable `references/` files.
2. Build `<artifact_dir>/scratch/slides_build/build_deck.py` (plus `speech_data.json` when spoken) outputting `<output_dir>/<Name>.html`.
3. Compress any embedded photos, product screenshots, or `image-generator` assets as calibrated WebP/JPEG data-URIs (never raw uncompressed PNGs) to keep `<Name>.html` lightweight and easy to share (`< 3–5 MB`). Tag temporary full-screen overlays with `data-overlay="1"` so automated word-count checks stay accurate.

### Phase 3: Automated Gate, Live Browser Testing & Visual Redline

1. **Run the Automated QA & PDF Export Script**:
   ```bash
   uv run --no-project python -B "$HOME/.gemini/config/skills/make-wow-slides/scripts/qa_and_export.py" \
     --html "<output_dir>/<Name>.html" \
     --pdf "<output_dir>/<Name>.pdf" \
     --speech "<artifact_dir>/scratch/slides_build/speech_data.json" \
     --out-dir "<artifact_dir>/scratch/slides_build/qa"
   ```
   *(Omit `--speech` if the deck has no speaker script.)*
2. **Static Visual Redline (`read_file`)**: Inspect true Quartz `page.draw` PNGs in `qa/pdf_pngs/`, any flagged Quartz-vs-PDFium diffs in `qa/pdf_qdiff/`, and `qa/live_pngs/` directly via `read_file` for ascender clipping, roman-to-italic kerning, map edge strips, swoopy-arrow/label overlaps, blurry hatching, density, contrast, and PDF vector purity.
3. **Live Browser Subagent Test (Mandatory on First Draft & Major Motion/3D Changes)**:
   - On the **first full draft** of a deck (and whenever adding major 3D/WebGL scenes, complex multi-step overlays, or Presenter View changes — skip on tiny wording fixes), serve `<output_dir>` briefly on `http://127.0.0.1:<port>` (`IsDaemon: true`, kill once done) and invoke a **`browser` subagent** to test the live presentation end-to-end:
     - Step through slides & `[CLICK]` beats via keyboard (`ArrowRight`/`Space`) on the live browser GPU, verifying smooth slide-to-slide transitions (zero GPU tile glitches, zero vanishing outgoing Canvas/text, zero premature route pulses ahead of `.draw-ink`), 3D renders, seamless bleed, and zero runtime console errors;
     - Spot-check Presenter View (`P`) sync and auto-teleprompter scrolling;
     - Report any visual glitch, overlap, lag, or broken state to fix before final delivery.
4. **Deliver**: Fix any caught defects, re-run `qa_and_export.py`, kill any temporary localhost server, and present clickable `file://` links to `<Name>.html` and `<Name>.pdf` plus keyboard shortcuts.

---

## Living Skill Evolution (Confirm First)

When a session yields a reusable animation primitive, 3D pattern, or QA invariant the user likes, propose updating `$HOME/.gemini/config/skills/make-wow-slides/` — **always ask explicit confirmation first**, and verify scripts cleanly without leaving `__pycache__/`.
