# Anti-AI-Slop Doctrine, Creative Matrix, Real Media & Craft

Read this reference before designing or coding Phase 2. It pairs **maximum creative originality** with **zero AI-slop discipline** across editorial, product, scientific, keynote, and 3D presentation worlds.

---

## 1. The 4-Axis Creative Matrix (Every Deck Must Feel Unique)

Commit explicitly to a bespoke combination across 4 axes before writing CSS so no two decks share a recycled look:

1. **Aesthetic World** (pick one, blend cleanly, or mirror a target organization's Brand DA):
   - **Editorial Broadsheet / Atlas**: Warm archival paper + deep ink bookends; high-contrast display serif (*Source Serif 4*, *Newsreader*, *Instrument Serif*, *Fraunces*) + humanist sans (*IBM Plex Sans*, *Plus Jakarta Sans*); hairline `1px` rules, lithograph maps, crisp analytical spreads.
   - **Broadcast Documentary / Press Desk (*Quotidien* / Visual Investigations)**: Clean analytical baseplate paired with dramatic full-screen photographed article/document takeovers (vector media/org masthead, continuous camera pan/zoom, shallow depth-of-field dim, sequential felt-tip highlighter sweeps).
   - **Spatial 3D & Product Showcase**: Deep obsidian, brushed graphite, or bright studio canvas with directional specular lighting, realistic 3D depth/materials (CSS 3D isometric layers or WebGL/Three.js hero models), geometric sans (*Space Grotesk*, *Syne*, *DM Sans*), sculptural negative space, keyboard-stepped camera beats.
   - **Pitch-Black Keynote Stage**: Deep `#05070a` / `#0a0d12` stage with calibrated architectural rim lighting and controlled volumetric glow, oversized kinetic display typography (`100–136px`), sharp hairline surfaces catching subtle top-edge light.
   - **Scientific & Algorithmic Studio (3Blue1Brown / DeepMind)**: Deep slate or museum off-white canvas, native vector math, live step-by-step Canvas2D/SVG algorithmic simulations, morphing geometry, monospaced coordinates (*JetBrains Mono*) strictly for code/math/telemetry.
   - **Swiss Modernist / Executive**: Stark alabaster or warm-white canvas, strict 12-column grid separated exclusively by `1px` carbon hairlines, single decisive brand accent, monumental asymmetric typography.
2. **Spatial & Surface Grammar**: Open hairline grid vs. elevated gallery plates vs. full-bleed atmospheric canvas vs. layered 3D stage.
3. **Typography Pairing**: Max **2 font families** (plus monospace *only* for code/math/telemetry). Maintain `>= 1.25×` scale ratio between levels, tight negative tracking on display titles (`-0.025em` to `-0.035em`), and weight floor `>= 400`.
4. **Signature Motion & Visual Dimension**: Pick **2D Editorial**, **Hybrid 2.5D**, or **Full 3D WebGL** with 1–2 cohesive hero motion signatures suited to the topic — never mix random unrelated effects.

---

## 2. Calibrated Lighting & Surface Rules (AI-Slop vs. Intentional 3D/Keynote Craft)

Distinguish clearly between **generic AI-slop** and **purposeful high-craft lighting**:
- **Banned AI-slop**: Generic purple-to-magenta neon gradients, heavy frosted glassmorphism cards slapped onto flat SaaS grids, glowing neon borders around every bullet box, repetitive heavy drop shadows on every text card, and fake pulsing green "LIVE" badges.
- **Encouraged in Spatial 3D & Pitch-Black Keynote worlds**: Intentional directional specular highlights, subtle rim-lit dark stage surfaces (`1px` top-edge light catch), physically grounded WebGL/PBR materials, realistic soft contact shadows beneath 3D objects or floating product mockups, and restrained atmospheric depth gradients matched to the brand palette.

---

## 3. Hard Anti-AI-Slop & Anti-Gimmick Blacklist (Ban Unless Requested)

| Banned Pattern | Why It Fails | What to Do Instead |
| :--- | :--- | :--- |
| Slide numbers, progress bars, nav dots | Clutters the stage and distracts listeners | Keep slide position exclusively in Presenter View (`P`) |
| Full-width top accent line / dangling color stub | Overused template header cliché | Clean naked header anchored by whitespace & scale |
| ALL-CAPS tracked eyebrow spam (`01 // OVERVIEW`) | Repetitive AI-template boilerplate | Plain sentence-case section cue (`15–16px`) or omit |
| Decorative `01`, `02`, `03` badges & icon-in-circle cards | Generic slide-generator fingerprint | Typographic hierarchy, `1px` hairlines, real exhibits |
| Em-dashes (`—`), pipes (`|`), middle dots (`·`) | Instant LLM copywriting tell | Colons, commas, periods, or clean spatial columns |
| Repetitive 2-tone 50/50 split screens on covers/spreads | Cuts the canvas harshly in half | Unified full-bleed canvas + `1px` vertical hairline where needed |
| Nested "cards-in-cards" | Feels like a cramped dashboard | Open canvas separated by `1px` hairlines |
| Heavy dark footer callout slab repeated across slides | Monotonous structural crutch | Max `1` dark punchline band per deck; open `2px` top-rule strips elsewhere |
| Gimmicky black censorship / redaction-bar animations | Looks weird on normal analytical labels | Crisp typography or felt-tip highlights |
| Technical basemap / library boilerplate credits | Unnecessary slide clutter | Cite only real empirical, journalistic, or institutional sources |
| Mouse-hover tooltips or clickable micro-widgets | Unused in keyboard-driven live pitches | Drive 100% of reveals via keyboard `[CLICK]` steps |
| "Botsplaining" subtitles & meta-chart notes | Explains your own design choice | State the actual analytical takeaway and units |
| Invented continuous progress bars for qualitative scores | Fake precision (`32%`, `74%` for *"Medium"*) | Discrete ordinal pips (`●○○`, `●●○`, `●●●`) or direct labels |
| Double-encoding the same KPI twice on one slide | Wastes space and dilutes impact | Show each figure once in its strongest visual form |
| Bottom-right presenter notes / roles under names | Clutters audience view | Left-only whisper-quiet `Sources:` line; clean names |
| Generic `Inter` / `Arial` / `Roboto` defaults | Undifferentiated look | Curated display + body pairings tailored to the domain |

---

## 4. Real Media, Logos & Shareable File Weight Budget (`< 3–5 MB`)

A single shareable `.html` file must open instantaneously and travel easily over Slack, Discord, WhatsApp, email, or Notion:
- **Weight targets**: Aim for **`< 2 MB`** on pure vector/Canvas/3D decks and **`< 5 MB`** when embedding real photos, UI screenshots, custom artwork (`image-generator`), or subsetted offline fonts (`qa_and_export.py` warns above `5 MB`).
- **Smart image embedding**: Never base64-encode raw multi-MB PNGs. Pre-resize photos/screenshots to exact display dimensions (max `1920px` wide for full-bleed, `<= 1200px` for plates) and convert via Python (`Pillow` or `sips`) to **WebP (`quality=82`) or JPEG (`quality=84`)** before inlining as `data:image/webp;base64,...` (or `image/jpeg`). Keep crisp UI diagrams/logos as **inline SVG** whenever possible.
- **Editorial framing for photography & product UI**: Pair full-bleed photos with calibrated gradient scrims for guaranteed text contrast; frame product UI captures cleanly (subtle `1px` edge + tight contact shadow or crisp CSS 3D angle, never clunky browser chrome unless intentional).

---

## 5. Macro-Rhythm, Simplification & Word Budgets

- **Zero consecutive identical layouts**: Alternate visual rhythm across slides (*Atmospheric Cover → Wide Spatial Hero → Focused Data Exhibit → Broadcast Quote / Product Demo → Kinetic Diagram → Breathing Statement*).
- **Simplify overloaded slides without leaving empty voids**: Never cram 5–6 widgets onto one slide or recite a laundry list of numbers; when cutting text density on a slide, **scale up the visual hero** (maps, diagrams, typography) proportionally so the canvas stays balanced and never looks hollow.
- **Restrain horizontal divider lines**: Avoid putting `border-bottom` lines between every single row of a short 2–4 item list — use clean vertical spacing (`gap`) and reserve hairlines strictly for major structural boundaries.
- **Visible word budgets**: Cover/Statement `10–35` words · Standard exhibit `40–105` prose words (`<= 12` words/row, max `65ch`) · Comparison boards `<= 115–135` words revealed progressively.

---

## 6. Typography & Perceptual Contrast Engineering

- **Clipping-safe headlines (Chromium fix) & italic overhang**:
  - **NEVER** apply `text-box: trim-both` on `overflow: clip` headlines (shaves serif ascenders `f`, `h`, `l`, `d` in Chromium 133+). Give `.clip-wrap` vertical cushions (`padding-top: 0.16em; margin-top: -0.16em; padding-bottom: 0.18em; margin-bottom: -0.18em;`) and `.odo-slot` `height: 1.22em` (`6%..94%` alpha mask).
  - Add a slight left cushion (`padding-left: 0.08em;`) on inline `<em>` accents inside high-contrast serif display titles/questions so italicized ascenders never collide with the preceding upright word.
- **Print-grade micro-typography**: `font-variant-numeric: lining-nums tabular-nums` on every number/timer; `text-wrap: balance` on headlines; `hanging-punctuation: first last` on pull quotes; true typography (`“ ”`, `’`, `…`, `−`, `×`, `–`) + `&nbsp;` before units (`120&nbsp;ms`, `4.2&nbsp;GB`, `300&nbsp;km`); calibrated small caps (`0.92em`, `+0.04em` tracking) on multi-letter acronyms (`EBITDA`, `CUDA`, `UNSC`).
- **Perceptual contrast (APCA / WCAG AA + projector margin)**:
  - Avoid raw `#000000` on `#ffffff` on light themes (prefer rich carbon on off-white/warm studio surfaces).
  - Verify **every** foreground/muted/accent ink token passes **`>= 4.5:1`** (`APCA |Lc| >= 60`; `>= 75` for fine captions/sources) against **every** surface tint it sits on (including stepped secondary cards!).
  - On dark stages, keep secondary copy and ambient graphic labels bright enough (`>= 0.50` opacity or high-luminance slate) to survive washed-out classroom/conference projectors. Never encode categories by red vs. green alone.
