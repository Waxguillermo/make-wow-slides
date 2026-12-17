# make-wow-slides

An agent skill for designing and building bespoke, cinema-grade animated HTML presentations delivered as a single self-contained HTML file (`<Name>.html`), paired with an exact 16:9 vector PDF backup (`<Name>.pdf`) and a minimalist dual-screen Presenter View (`P`).

It enforces strict engineering invariants—anti-AI-slop discipline, full-bleed viewport scaling, keyboard-first delivery, WCAG contrast checks, and automated PDF/PNG QA—while leaving full creative freedom on art direction (editorial, keynote, broadcast, scientific, Swiss, brand DA) and 2D/SVG/Canvas/3D WebGL animations.

## Workflow Overview

```mermaid
flowchart LR
    A["Phase 1: Discovery & Storyboard"] --> B["Phase 2: Build Single-File HTML"]
    B --> C["Phase 3: Automated QA & Export (uv)"]
    C --> D["Live Browser Test & Visual Redline"]
    D --> E["Deliver HTML + 16:9 PDF"]
```

## Installation

Clone this repository directly into your Antigravity skills directory:

```bash
git clone git@github.com:jbouniol/make-wow-slides.git ~/.gemini/config/skills/make-wow-slides
```

Once installed, invoke it in chat with `/make-wow-slides` or ask your agent to create a presentation, pitch deck, or keynote.

## Quickstart: Running the QA & Export Script

The bundled QA script validates contrast, anti-slop rules, JS syntax, speech parity, and exports a 16:9 vector PDF plus Quartz/PDFium PNG renders via `uv`:

```bash
uv run --no-project python -B ~/.gemini/config/skills/make-wow-slides/scripts/qa_and_export.py \
  --html "output/Deck.html" \
  --pdf "output/Deck.pdf" \
  --speech "scratch/slides_build/speech_data.json" \
  --out-dir "scratch/slides_build/qa"
```

*(Omit `--speech` if your presentation has no speaker script.)*

## Newcomer Map

| Path | Purpose |
| :--- | :--- |
| `SKILL.md` | Skill entrypoint, 3-phase workflow, core invariants, and QA gates |
| `references/anti-slop-and-craft.md` | 4-axis art direction matrix, 6 aesthetic worlds, anti-slop blacklist, typography & contrast |
| `references/motion-and-3d-cookbook.md` | Transitions, broadcast press overlays, SVG/Canvas2D & 3-tier 3D WebGL patterns |
| `references/dataviz-and-cartography.md` | Newsroom charts (FT/NYT/BBC/Reuters), Bertin semiology & SVG maps |
| `references/runtime-presenter-pdf.md` | `1920x1080` bleed engine, multi-step keyboard controls, Presenter View, `@media print` PDF |
| `references/speech-and-delivery.md` | Live oral script rules, Q&A budgets, spelled-out numbers, natural tone |
| `scripts/qa_and_export.py` | Automated contrast, slop/weight gate, JS syntax check, speech parity, PDF & PNG QA |

## License

See [LICENSE](./LICENSE).
