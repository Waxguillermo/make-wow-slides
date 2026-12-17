# Oral Script, Time-Budget & Teleprompter Craft

Read this reference whenever the presentation includes a spoken script (`speech_data.json`), Presenter View teleprompter notes, or a multi-speaker rehearsal plan. These rules keep live delivery effortless, natural, and strictly within budget.

---

## 1. Realistic Time Budget (Always Reserve Q&A Margin!)

- **Never fill 100% of the slot with pure speech**: If the hard limit is `20 minutes max including Q&A`, target **`14:00–15:00` of spoken delivery** (leaving `~5:00` clean for Q&A, speaker handoffs, and natural pauses). General rule: **`spoken_target ≈ 0.72–0.75 × total_slot_with_QA`**.
- **Calm WPM pacing**: Target **`135–155 WPM`** per slide in `speech_data.json` so the Presenter View auto-teleprompter scrolls smoothly and lets animations (broadcast overlays, 3D camera moves, dataviz reveals) land before the speaker moves on.
- **Strict `[CLICK]` parity**: Every slide's HTML `data-steps` must match `clicks` in `speech_data.json` (`qa_and_export.py --speech` enforces this automatically).

---

## 2. Natural Classroom / Executive Register (Zero Stage-Direction Cringe)

- **Dive straight into the subject**: Cut ceremonial filler and mechanical handoff politeness (*"Good afternoon everyone"*, *"Hello everyone"*, *"Thank you [Name]"*, *"Over to [Name]"*). Open immediately with the hook, and bridge between speakers using pure **editorial topic transitions** (Speaker A closes on the bridge concept; Speaker B opens by picking up that exact concept).
- **Zero meta-TV or meta-slide commentary**: Even when using *Quotidien*-style broadcast article animations visually, **never** narrate camera mechanics (*"Follow the camera on the article"*, *"Watch what gets highlighted"*, *"Clear the overlay"*, *"Full screen"*). Talk directly to the audience (*"Look at the November report..."*, *"Start with..."*, *"Compare that with..."*), and avoid stiff announced formulas (*"Here is the headline question..."*).
- **Omit the current year on current-year dates**: When speaking in the current year about events from the same year, say *"November 5"* — never repeat the current year in every sentence. Keep explicit years only for past/future contrast (`2023`, `2025`, `2027`) or official document IDs.

---

## 3. Anti-Stumble Teleprompter Hygiene

- **Spell out complex numbers, decimals, and technical codes in words** inside `speech_data.json` while keeping crisp digits on the **visual slide**:
  - Visual slide shows `1,338`, `$9.4B`, `75.8%`, `ISO 27001`, `SEC Rule 10b-5` → Teleprompter reads **`one thousand three hundred and thirty-eight`** (or **`roughly thirteen hundred`**), **`nine point four billion dollars`**, **`seventy-five point eight percent`**, **`I-S-O twenty-seven-zero-zero-one`**.
- **Zero "laundry lists of numbers"**: Never turn a slide into a recited spreadsheet. Pick **1–2 anchor figures** that carry the insight and let the visual slide handle secondary labels (do not read aloud five map labels or every column of a table).
- **Speaker-adapted language level**: In multi-speaker decks (especially when presenting in a second language), calibrate vocabulary and sentence length per speaker — for teammates less comfortable in the presentation language, write **short crisp sentences (10–16 words max), direct everyday verbs, and zero tongue-twisters**, preserving 100% of the analytical rigor.
- **Exact parity with external docs**: If speaker scripts also live in Notion or another shared document, keep `speech_data.json` and the shared doc synchronized on every edit.
