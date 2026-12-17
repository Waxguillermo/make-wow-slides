# make-wow-slides

An agent skill for building bespoke, animated HTML presentations compiled into **one self-contained HTML file** with an exact **16:9 vector PDF backup** and an **ultra-minimalist Presenter View** (including Document PiP and opt-in on-device voice sync). A frozen, versioned runtime handles invisible delivery mechanics while giving you **100% front-end creative freedom** over every pixel the audience sees.

## How It Works

```mermaid
flowchart LR
    SRC["Modular Source (deck.json, CSS, speech.json, slides, assets)"] -->|"compile"| CMP["compile_deck.py (uv)"]
    RT["Frozen Runtime (runtime/*)"] --> CMP
    CMP --> HTML["Deck.html (single file)"]
    HTML -->|"qa and export"| QA["qa_and_export.py (uv)"]
    QA --> PDF["Deck.pdf (16:9 vector)"]
    HTML -->|"present"| LIVE["Browser (Presenter View, PiP, Voice Sync)"]
    HTML -->|"unpack"| UNP["unpack_deck.py (uv)"]
    UNP --> SRC
```

## Highlights

- **100% front-end creative freedom**: `runtime/` handles only invisible mechanics (`1920x1080` scaling, viewport bleed, keyboard and clicker controls, Presenter View, and print pagination). You and your agent own the entire visual surface: palette, typography, grids, layouts, SVG dataviz, photography, Canvas2D, CSS 3D, WebGL2, and bespoke animations. Never recycle templates or themes.
- **One standalone shareable HTML file**: Compiles modular slides, layered CSS (`@layer` and `@scope`), `WOW.registerFX` lifecycle hooks, and compressed media into a single `file://`-safe `.html` targeting under 3 to 5 MB.
- **Exact 16:9 vector PDF export**: Unlayered `@media print` and headless Chrome, Chromium, Brave, or Edge export produce crisp 16:9 PDFs verified across macOS Preview (Quartz) and PDFium (with a Linux and Windows fallback via `--skip-quartz`).
- **Ultra-minimalist Presenter View (`P`)**: Isolated Shadow DOM previews (zero iframes or preview WebGL contexts), beat-anchored floating-point auto-teleprompter, 4-state pacing HUD with Q&A countdown, multi-speaker cues, resizable split and presets, Screen Wake Lock, floating Document PiP (`Shift+P`), and opt-in on-device voice sync (`Shift+S`). No Freeze, Blackout, Whiteout, Motion, PDF, or Audience clutter buttons.
- **Fast edits and zero-token upgrades**: Patch a single slide (`--patch-slide`), reorder `deck.json` without breaking ID-keyed scripts or FX bindings, unpack compiled HTML back to editable source (`unpack_deck.py`), or upgrade older decks to the newest runtime (`--upgrade`).
- **Deterministic anti-slop QA gate**: Checks file weight, raw PNG bloat, typography floors (`>= 13px` SVG), WCAG 2.1 and APCA contrast, pure-GPU slide transitions (zero `clip-path` slide transitions), inline JS syntax (`node --check`), and `[CLICK]` speech parity.

## Installation

### Universal (`agentskills.io` CLI)

```bash
npx skills add jbouniol/make-wow-slides
```

### Manual Clone

```bash
git clone https://github.com/jbouniol/make-wow-slides.git \
  ~/.gemini/config/skills/make-wow-slides
```

Also compatible with `.claude/skills/make-wow-slides` and `.agents/skills/make-wow-slides`.

**Prerequisites**: `uv` (Python 3.10+) and Chrome, Chromium, Brave, or Edge for PDF export. Optional `node` enables inline JavaScript syntax verification.

## Quickstart

Run these commands from the installed skill directory (or prefix `scripts/` with your install path):

```bash
# 1. Compile a modular deck source directory into one self-contained HTML file
uv run --no-project python -B scripts/compile_deck.py \
  --src ./slides_build \
  --out ./Deck.html \
  --speech-out ./speech_data.json

# 2. Run static QA, contrast checks, and 16:9 vector PDF export
uv run --no-project python -B scripts/qa_and_export.py \
  --html ./Deck.html \
  --pdf ./Deck.pdf \
  --speech ./speech_data.json \
  --out-dir ./qa
# Optional flags: --allow-pipes (intentional pipe chars), --skip-quartz (Linux/Windows fallback)

# 3. Incrementally patch a single edited slide without recompiling everything
uv run --no-project python -B scripts/compile_deck.py \
  --patch-slide ./Deck.html \
  --id intro \
  --html ./slides_build/slides/intro.html \
  --src ./slides_build

# 4. Unpack a compiled HTML deck back into editable modular source
uv run --no-project python -B scripts/unpack_deck.py \
  --html ./Deck.html \
  --out-dir ./slides_build

# 5. Upgrade an existing compiled deck to the latest frozen runtime
uv run --no-project python -B scripts/compile_deck.py --upgrade OldDeck.html

# 6. Serve locally on 127.0.0.1 (unlocks Shift+S voice sync and reliable Shift+P PiP)
uv run --no-project python -B scripts/compile_deck.py --serve 8765 --html ./Deck.html
```

## Presenter View & Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `ArrowRight`, `Space`, `PageDown`, `Enter` | Next `[CLICK]` step or next slide |
| `ArrowLeft`, `PageUp`, `Shift+Space` | Previous step or previous slide |
| `Shift+ArrowRight` / `Shift+ArrowLeft` | Skip builds and jump directly between slides |
| `0-9` then `Enter` | Jump directly to slide number |
| `P` | Open Presenter View popup (or inline drawer if popups are blocked) |
| `Shift+P` | Open floating Document PiP prompter (Chrome 116+ / Firefox 151+ desktop) |
| `Shift+S` | Toggle opt-in on-device voice sync (Chrome 139+ `processLocally`) |
| `O` | Toggle slide overview grid |
| `F` / `R` / `Home` / `End` / `?` | Fullscreen, replay slide, first slide, last slide, shortcuts help |
| `F5` | Blocked to prevent accidental clicker reload |
| `T` / `V` (in Presenter View) | Cycle timer mode (Elapsed, Remaining, Delta) / layout preset |

> **Local serving note (`file://` vs. `--serve`)**: Opening `Deck.html` directly over `file://` works fully for presenting, PDF printing, and `P` Presenter View via `postMessage`. However, browsers treat `file://` as an opaque `null` origin, which blocks microphone access for `Shift+S` on-device voice sync and may restrict `Shift+P` Document PiP or Wake Lock. Run `compile_deck.py --serve 8765 --html ./Deck.html` to unlock them locally while staying 100% offline.

## Newcomer Map

| Path | Purpose |
| :--- | :--- |
| `SKILL.md` | Agent entrypoint, 3-phase workflow, invariants, and QA gates |
| `runtime/shell.html` | Single-file HTML template and CSS layer mount points |
| `runtime/base.css` | Fixed `1920x1080` stage, `--bleed-x`/`--bleed-y`, accessibility, reduced motion |
| `runtime/motion.css` | Pure-GPU slide transitions and opt-in animation utility classes |
| `runtime/print.css` | Unlayered `@media print` and `html[data-export="1"]` 16:9 PDF rules |
| `runtime/engine.js` | Uniform scaling, multi-step state, keyboard/clicker input, `WOW.registerFX`, sync |
| `runtime/presenter.html` | Minimalist dual-screen Presenter View markup |
| `runtime/presenter.css` | Presenter View and Document PiP styling |
| `runtime/presenter.js` | Beat-anchored teleprompter, pacing HUD, Shadow DOM previews, PiP, voice sync |
| `references/anti-slop-and-craft.md` | 4-axis creative matrix, blacklist, media compression, typography, contrast |
| `references/motion-and-3d-cookbook.md` | GPU transitions, broadcast press overlays, SVG/Canvas2D, and 3D WebGL patterns |
| `references/dataviz-and-cartography.md` | Newsroom charts, Bertin semiology, and precision SVG maps |
| `references/runtime-presenter-pdf.md` | Full API contract for `deck.json`, `@layer`/`@scope`, `speech.json`, Presenter, and PDF |
| `references/speech-and-delivery.md` | Oral script craft, Q&A time budgets, spelled-out numbers, and WPM pacing |
| `scripts/compile_deck.py` | Compiles modular source, patches single slides, upgrades runtimes, and serves locally |
| `scripts/unpack_deck.py` | Extracts a compiled HTML deck back into editable modular source and assets |
| `scripts/qa_and_export.py` | Runs weight, anti-slop, WCAG/APCA, JS syntax, speech parity, and PDF/PNG checks |

## License

Released under the MIT License. See [LICENSE](./LICENSE).
