#!/usr/bin/env python3
"""Deterministic QA gate, 16:9 Chrome PDF export, and PNG contact renderer for /make-wow-slides.

Runs:
1. Shareable file-weight check (warns above --max-mb, default 5.0 MB).
2. Anti-slop & structure gate (em-dashes, pipes, middle dots, slide word counts excluding
   temporary [data-overlay="1"] overlays, SVG <13px font floor, unused SVG <defs> IDs,
   duplicate HTML attributes, </script> count, dead/gimmick identifiers, framed map SVG
   preserveAspectRatio="...meet" letterbox hazard, unbounded <mask maskUnits="userSpaceOnUse">,
   missing @media print [mask] strip, and macOS Metal GPU clip-path transition hard gate).
3. Optional speech parity audit (--speech speech_data.json): slide count match, exact
   data-steps == clicks match per slide, per-slide WPM & total spoken time budget.
4. Theme-agnostic WCAG 2.1 contrast check: auto-discovers light & dark surface/text :root
   CSS hex tokens on any palette (light, dark, editorial, keynote, brand DA).
5. JavaScript syntax verification via `node --check` on outer <script> and extracted
   inner Presenter View <script> (if present).
6. Exact 16:9 vector PDF export via headless Chrome (`--print-to-pdf`) + per-page 1440x810pt
   verification + true macOS Quartz `page.draw` PNG renders + cross-engine Quartz vs PDFium
   diff & PDF rasterization audit + live ultrawide & 16:10 screenshots.

Usage:
  uv run --no-project python -B qa_and_export.py \
    --html /path/to/deck.html \
    --pdf /path/to/deck.pdf \
    --speech /path/to/speech_data.json \
    --out-dir /path/to/scratch/qa
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "google-chrome",
    "chromium",
]


def find_chrome() -> str | None:
    for c in CHROME_CANDIDATES:
        if Path(c).exists():
            return c
        found = shutil.which(c)
        if found:
            return found
    return None


def rel_luminance(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(ch * 2 for ch in h)
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast_ratio(c1: str, c2: str) -> float:
    l1, l2 = sorted([rel_luminance(c1), rel_luminance(c2)], reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


def strip_overlay_blocks(html: str) -> str:
    """Remove balanced temporary overlay/ghost HTML blocks (data-overlay='1', q-takeover, *-ghost)."""
    open_pat = re.compile(
        r'<(?P<tag>div|aside|article|figure)\b[^>]*(?:data-overlay="1"|class="[^"]*(?:sheet-ghost|data-right-ghost|q-takeover)[^"]*")[^>]*>',
        re.I,
    )
    out: list[str] = []
    pos = 0
    while True:
        m = open_pat.search(html, pos)
        if not m:
            out.append(html[pos:])
            break
        out.append(html[pos : m.start()])
        tag = m.group("tag")
        pair_pat = re.compile(rf"</?{tag}\b[^>]*>", re.I)
        depth = 1
        cur = m.end()
        while depth > 0:
            tm = pair_pat.search(html, cur)
            if not tm:
                cur = len(html)
                break
            depth += -1 if tm.group(0).startswith("</") else 1
            cur = tm.end()
        pos = cur
    return "".join(out)


def extract_media_print_css(css: str) -> str:
    """Extract all balanced @media print { ... } rule bodies from CSS."""
    chunks: list[str] = []
    for m in re.finditer(r"@media\s+print\b[^{]*\{", css, re.I):
        depth = 1
        pos = m.end()
        while pos < len(css) and depth > 0:
            ch = css[pos]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            pos += 1
        chunks.append(css[m.end() : pos - 1])
    return "\n".join(chunks)


def discover_contrast_pairs(html: str) -> list[tuple[str, str, str, str]]:
    """Auto-discover light & dark foreground/background hex pairs from :root CSS variables."""
    style_m = re.search(r"<style[^>]*>([\s\S]*?)</style>", html, re.I)
    css = style_m.group(1) if style_m else html
    root_m = re.search(r":root\s*\{([^}]+)\}", css)
    scope = root_m.group(1) if root_m else css
    tokens = dict(re.findall(r"(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)\b", scope))
    if not tokens:
        return []

    bg_re = re.compile(r"^--(bg|paper|surface|canvas|card|dark-bg|bg-dark|navy|obsidian|stage-dark)(?:-[a-z0-9-]+)?$")
    dark_prefix_re = re.compile(r"^--(dark|navy|night|obsidian|inv|on-dark)-")
    fg_re = re.compile(r"(?:^--(fg|text|ink|muted|dark-fg|dark-text|dark-ink|navy-ink|navy-soft|navy-muted|navy-gold|on-dark-)|-(?:ink|text|fg|muted|soft)$)")

    light_bgs: dict[str, str] = {}
    dark_bgs: dict[str, str] = {}
    light_fgs: dict[str, str] = {}
    dark_fgs: dict[str, str] = {}

    # Detect whether the deck's primary canvas (--bg or --paper) is itself dark
    primary_bg_key = next((k for k in ("--bg", "--paper", "--canvas", "--surface") if k in tokens), None)
    primary_is_dark = bool(primary_bg_key and rel_luminance(tokens[primary_bg_key]) < 0.18)

    for k, hx in tokens.items():
        lum = rel_luminance(hx)
        if bg_re.match(k) and not re.search(r"-(ink|text|fg|muted|soft|gold|rule|border)$", k):
            if lum >= 0.45:
                light_bgs[k] = hx
            elif lum <= 0.18:
                dark_bgs[k] = hx
        elif fg_re.search(k) and not re.search(r"-(rule|border|bg|wash|glow)$", k):
            is_dark_token = bool(dark_prefix_re.match(k)) or (primary_is_dark and lum > 0.30)
            if is_dark_token and lum > 0.20:
                dark_fgs[k] = hx
            elif not is_dark_token and lum < 0.35:
                light_fgs[k] = hx

    pairs: list[tuple[str, str, str, str]] = []
    # Check all light-mode inks against primary light bg (+ secondary stepped surface if present)
    primary_light = next((k for k in ("--paper", "--bg", "--canvas", "--surface") if k in light_bgs), next(iter(light_bgs), None))
    stepped_light = next((k for k in ("--paper-step", "--surface-alt", "--surface-2", "--card") if k in light_bgs and k != primary_light), None)
    if primary_light:
        for fk, fhx in light_fgs.items():
            pairs.append((fk, fhx, primary_light, light_bgs[primary_light]))
            if stepped_light and ("muted" in fk or "soft" in fk):
                pairs.append((fk, fhx, stepped_light, light_bgs[stepped_light]))

    # Check all dark-mode inks against primary dark bg
    primary_dark = next((k for k in ("--dark-bg", "--navy", "--obsidian", "--bg", "--surface") if k in dark_bgs), next(iter(dark_bgs), None))
    if primary_dark:
        for fk, fhx in dark_fgs.items():
            pairs.append((fk, fhx, primary_dark, dark_bgs[primary_dark]))

    return pairs


def audit_html(
    html: str,
    file_size_bytes: int,
    max_mb: float,
    extra_banned: list[str],
    speech: list[dict] | None,
) -> tuple[int, list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    size_mb = file_size_bytes / (1024 * 1024)
    if size_mb > max_mb:
        warnings.append(
            f"HTML size {size_mb:.2f} MB exceeds {max_mb:.1f} MB shareability target (compress embedded images to WebP/JPEG or trim font subsets)."
        )

    sections = re.findall(r"<section\b([^>]*)>([\s\S]*?)</section>", html)
    slide_count = len(sections)
    if slide_count == 0:
        errors.append("No <section> slides found in HTML.")
        return 0, errors, warnings

    if speech is not None and len(speech) != slide_count:
        errors.append(f"Slide/speech count mismatch: {slide_count} HTML slides vs {len(speech)} speech entries.")

    script_closes = len(re.findall(r"</script>", html, re.I))
    if script_closes > 1:
        warnings.append(f"Found {script_closes} literal </script> tags (ensure nested Presenter View uses <\\/script>).")

    print(f"\n=== 1. SLIDE-BY-SLIDE AUDIT ({slide_count} slides) ===")
    all_visible = []
    total_spoken_sec = 0

    for idx, (attrs, body) in enumerate(sections, 1):
        sid_m = re.search(r'data-slide-id="([^"]+)"', attrs)
        sid = sid_m.group(1) if sid_m else f"slide-{idx:02d}"
        steps_m = re.search(r'data-steps="([^"]+)"', attrs)
        steps = int(steps_m.group(1)) if steps_m else 0

        clean_body = re.sub(r"<!--[\s\S]*?-->", "", body)
        base_body = strip_overlay_blocks(clean_body)
        no_svg = re.sub(r"<svg[\s\S]*?</svg>", " ", base_body)
        no_src = re.sub(r'<div class="s-source"[\s\S]*?</div>', " ", no_svg)
        prose_words = len(re.sub(r"<[^>]+>", " ", no_src).split())
        all_visible.append(re.sub(r"<[^>]+>", " ", re.sub(r"<defs[\s\S]*?</defs>", "", clean_body)))

        tiny_fonts = [
            float(m.group(1))
            for m in re.finditer(r'font-size[=:]"?([0-9.]+)(?:px)?', clean_body)
            if float(m.group(1)) < 13.0
        ]

        flags = []
        if prose_words > 150:
            flags.append(f"HIGH_WORDS({prose_words})")
            warnings.append(f"S{idx:02d} [{sid}]: {prose_words} base prose words (>150 budget).")
        if tiny_fonts:
            flags.append(f"TINY_FONTS({len(tiny_fonts)}: min {min(tiny_fonts)}px)")
            warnings.append(f"S{idx:02d} [{sid}]: {len(tiny_fonts)} SVG font-size < 13px (min {min(tiny_fonts)}px).")

        wpm_str = ""
        if speech is not None and idx - 1 < len(speech):
            sp = speech[idx - 1]
            sp_clicks = int(sp.get("clicks", 0))
            if sp_clicks != steps:
                errors.append(f"S{idx:02d} [{sid}]: data-steps={steps} != speech clicks={sp_clicks}.")
            dur_sec = max(1, int(sp.get("durationSec", 45)))
            total_spoken_sec += dur_sec
            sp_words = len(" ".join(sp.get("paragraphs", [])).split())
            wpm = sp_words / (dur_sec / 60.0)
            wpm_str = f" | {wpm:5.1f} WPM ({sp.get('duration', '')})"
            if wpm > 165:
                flags.append(f"FAST_SPEECH({wpm:.0f}wpm)")
                warnings.append(f"S{idx:02d} [{sid}]: speech pacing {wpm:.1f} WPM (>165 WPM).")

        flag_str = " | " + ", ".join(flags) if flags else ""
        print(f"  S{idx:02d} [{sid:20s}] steps={steps} | prose={prose_words:3d}w{wpm_str}{flag_str}")

    if speech is not None and total_spoken_sec > 0:
        print(f"  Total spoken budget: {total_spoken_sec // 60}:{total_spoken_sec % 60:02d}")

    joined_visible = "\n".join(all_visible)

    print("\n=== 2. ANTI-SLOP, MAP PRECISION & DEAD-CODE GATE ===")
    slop_counts = {
        "em_dash (—)": joined_visible.count("—"),
        "pipe (|)": joined_visible.count("|"),
        "middle_dot (·)": joined_visible.count("·"),
    }
    for term in extra_banned:
        slop_counts[f"banned({term})"] = len(re.findall(re.escape(term), joined_visible, re.I))

    for k, v in slop_counts.items():
        if v > 0:
            errors.append(f"Slop gate hit: {k} = {v} occurrence(s) in visible slide text.")
    print("  Visible text slop counts:", slop_counts)

    # Framed SVG maps using preserveAspectRatio="xMidYMid meet" risk flat letterbox color strips
    map_blocks = re.findall(r'<div class="map-frame[^"]*"[\s\S]*?<svg\b([^>]*)>', html)
    meet_maps = [attrs for attrs in map_blocks if re.search(r'preserveAspectRatio="[^"]*meet"', attrs)]
    if meet_maps:
        warnings.append(
            f"{len(meet_maps)} framed map SVG(s) use preserveAspectRatio='...meet' (risk of visible letterbox color strips; match viewBox ratio & use 'xMidYMid slice')."
        )
        print(f"  [WARN] Framed map SVGs using 'meet': {len(meet_maps)}")
    elif map_blocks:
        print(f"  Framed map SVGs checked ({len(map_blocks)}): 0 'meet' letterbox hazards")

    # Unused SVG <defs> IDs
    defs_ids = re.findall(r'<(?:marker|linearGradient|radialGradient|pattern|mask|clipPath)\s+id="([^"]+)"', html)
    unused_defs = [did for did in defs_ids if len(re.findall(r"url\(#" + re.escape(did) + r"\)", html)) == 0]
    if unused_defs:
        warnings.append(f"Unused SVG <defs> IDs: {unused_defs}")
        print(f"  [WARN] Unused SVG defs: {unused_defs}")
    else:
        print("  SVG <defs> IDs: 0 unused")

    # Unwanted leftover/gimmick identifiers
    dead_hits = sorted(set(re.findall(r"\b(?:screen-mask|toggleMotion|applyMask|qa-tip|redact-box)\b", html)))
    if dead_hits:
        warnings.append(f"Leftover unwanted/gimmick identifiers detected: {dead_hits}")
        print(f"  [WARN] Unwanted/dead identifiers: {dead_hits}")
    else:
        print("  Dead/gimmick identifiers: 0")

    # Duplicate attributes on opening tags (excluding <script> and <style>)
    markup_only = re.sub(r"<script[\s\S]*?</script>", "", html)
    markup_only = re.sub(r"<style[\s\S]*?</style>", "", markup_only)
    dup_tags = 0
    for tag in re.findall(r"<[a-zA-Z][^>]*>", markup_only):
        attrs_list = re.findall(r"\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=", tag)
        if len(attrs_list) != len(set(attrs_list)):
            dup_tags += 1
    if dup_tags:
        errors.append(f"Found {dup_tags} HTML/SVG tag(s) with duplicate attributes.")
    else:
        print("  Duplicate HTML/SVG attributes: 0")

    if re.search(r"text-box\s*:\s*trim", html):
        warnings.append("CSS `text-box: trim*` detected — verify serif ascenders (f, h, l) are not clipped in Chromium.")

    # SVG <mask maskUnits="userSpaceOnUse"> must declare explicit x, y, width, height (else non-zero viewBoxes clip mid-canvas)
    unbounded_masks: list[str] = []
    for m in re.finditer(r"<mask\b([^>]*)>", markup_only, re.I):
        attrs = m.group(1)
        if re.search(r'maskUnits\s*=\s*"userSpaceOnUse"', attrs, re.I):
            missing = [a for a in ("x", "y", "width", "height") if not re.search(rf"\b{a}\s*=", attrs, re.I)]
            if missing:
                mid_m = re.search(r'id="([^"]+)"', attrs)
                unbounded_masks.append(f"{mid_m.group(1) if mid_m else 'unnamed'}(missing {','.join(missing)})")
    if unbounded_masks:
        errors.append(
            f"SVG <mask maskUnits='userSpaceOnUse'> missing explicit x/y/width/height bounds ({unbounded_masks}) — clips lines on non-zero viewBox maps in Chrome/PDFium."
        )
    else:
        print("  SVG mask bounds (userSpaceOnUse): OK")

    # HARD GATE: macOS Apple Silicon Chromium/Brave Metal GPU tile bug on animated clip-path slide transitions
    style_m = re.search(r"<style[^>]*>([\s\S]*?)</style>", html, re.I)
    style_css = style_m.group(1) if style_m else ""

    # SVG mask="url(#...)" should be stripped in @media print to prevent blurry Quartz/Preview pattern rasters & PDF bloat
    uses_svg_mask = bool(re.search(r'\bmask\s*=\s*"url\(#', markup_only, re.I))
    if uses_svg_mask:
        print_css = extract_media_print_css(style_css)
        if not re.search(r"\bmask\s*:\s*none\b", print_css, re.I):
            has_pattern = bool(re.search(r"<pattern\b", markup_only, re.I))
            msg = (
                "SVG mask='url(#...)' used without `[mask] { mask: none !important; }` in @media print "
                "(causes blurry/pixelated pattern hatching in macOS Preview/Quartz and ~25% PDF raster bloat)."
            )
            if has_pattern:
                errors.append(msg)
            else:
                warnings.append(msg)
        else:
            print("  Print SVG mask strip (@media print): OK")
    if re.search(r"will-change\s*:[^;{}]*clip-path", style_css, re.I):
        errors.append(
            "CSS `will-change: ... clip-path` detected — triggers 512x256 GPU tile glitches on macOS Chromium/Brave Metal; use pure `transform` + `opacity` slide transitions."
        )
    bad_kf = [
        m.group(1)
        for m in re.finditer(r"@keyframes\s+([a-zA-Z0-9_-]+)\s*\{([\s\S]*?)\n\}", style_css)
        if re.search(r"clip-path\s*:\s*(?:inset\([^)]*--bleed|circle\()", m.group(2), re.I)
    ]
    if bad_kf:
        errors.append(
            f"Slide transition @keyframes using bleed/circle clip-path ({bad_kf}) — causes macOS Metal GPU tile artifacts; replace with pure GPU `translate3d`/`scale` + `opacity`."
        )
    else:
        print("  Metal GPU transition safety (zero slide clip-path): OK")

    # Generic auto-discovered WCAG contrast check
    pairs = discover_contrast_pairs(html)
    if pairs:
        print("\n=== 3. WCAG CONTRAST CHECK (auto-discovered :root tokens) ===")
        for fk, fhx, bk, bhx in pairs:
            ratio = contrast_ratio(fhx, bhx)
            status = "PASS" if ratio >= 4.5 else "FAIL (<4.5)"
            print(f"  {fk:16s} ({fhx}) on {bk:14s} ({bhx}): {ratio:5.2f}:1 [{status}]")
            if ratio < 4.5:
                warnings.append(f"Contrast FAIL ({ratio:.2f}:1): {fk} on {bk}")

    return slide_count, errors, warnings


def check_javascript(html: str, out_dir: Path) -> list[str]:
    errors: list[str] = []
    node = shutil.which("node")
    if not node:
        print("\n=== 4. JS SYNTAX CHECK ===\n  [SKIP] `node` not installed.")
        return errors

    print("\n=== 4. JS SYNTAX CHECK (node --check) ===")
    scripts = re.findall(r"<script(?:\s[^>]*)?>([\s\S]*?)</script>", html)
    if not scripts:
        print("  No inline <script> blocks found.")
        return errors

    for idx, js in enumerate(scripts, 1):
        js_path = out_dir / f"_check_outer_{idx}.js"
        js_path.write_text(js, encoding="utf-8")
        res = subprocess.run([node, "--check", str(js_path)], capture_output=True, text=True)
        if res.returncode != 0:
            errors.append(f"Outer <script> #{idx} JS syntax error:\n{res.stderr.strip()}")
        else:
            print(f"  Outer <script> #{idx}: OK")

        inner_m = re.search(r"<script>([\s\S]*?)<\\/script>", js)
        if inner_m:
            raw_inner = inner_m.group(1)
            sanitized = re.sub(r"\$\{[^}]+\}", "0", raw_inner).replace("\\\\", "\\")
            inner_path = out_dir / f"_check_presenter_{idx}.js"
            inner_path.write_text(sanitized, encoding="utf-8")
            res_in = subprocess.run([node, "--check", str(inner_path)], capture_output=True, text=True)
            if res_in.returncode != 0:
                errors.append(f"Inner Presenter <script> #{idx} JS syntax error:\n{res_in.stderr.strip()}")
            else:
                print(f"  Inner Presenter <script> #{idx}: OK")

    return errors


def export_pdf_and_render(
    html_path: Path,
    pdf_path: Path,
    out_dir: Path,
    expected_slides: int,
    skip_live: bool,
    skip_cross_pdf: bool,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    chrome = find_chrome()
    if not chrome:
        errors.append("Headless Chrome/Chromium not found for PDF export.")
        return errors, warnings

    print("\n=== 5. CHROME 16:9 VECTOR PDF EXPORT & DUAL-ENGINE QA RENDERS ===")
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    file_url = html_path.resolve().as_uri()

    with tempfile.TemporaryDirectory(prefix="slides-chrome-") as user_data:
        cmd = [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--user-data-dir={user_data}",
            "--virtual-time-budget=4500",
            "--no-pdf-header-footer",
            f"--print-to-pdf={pdf_path.resolve()}",
            file_url,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0 or not pdf_path.exists():
            errors.append(f"Chrome PDF export failed:\n{res.stderr.strip()}")
            return errors, warnings

    print(f"  Exported PDF: {pdf_path} ({pdf_path.stat().st_size / 1024:.1f} KB)")

    png_dir = out_dir / "pdf_pngs"
    quartz_rendered = False
    swift = shutil.which("swift")
    if swift:
        png_dir.mkdir(parents=True, exist_ok=True)
        swift_code = f"""
import Foundation
import PDFKit
import AppKit

let pdfUrl = URL(fileURLWithPath: {json.dumps(str(pdf_path.resolve()))})
let outDir = {json.dumps(str(png_dir.resolve()))}
guard let doc = PDFDocument(url: pdfUrl) else {{ fputs("Cannot open PDF\\n", stderr); exit(2) }}
print("PDF_PAGES=\\(doc.pageCount)")
var badPages: [String] = []
for i in 0..<doc.pageCount {{
    guard let page = doc.page(at: i) else {{ continue }}
    let b = page.bounds(for: .mediaBox)
    if abs(b.width - 1440) > 2 || abs(b.height - 810) > 2 {{
        badPages.append(String(format: "p%02d(%.1fx%.1f)", i + 1, b.width, b.height))
    }}
    let w = max(1, Int(b.width.rounded()))
    let h = max(1, Int(b.height.rounded()))
    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    ), let ctx = NSGraphicsContext(bitmapImageRep: rep) else {{ continue }}
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = ctx
    let cg = ctx.cgContext
    cg.setFillColor(NSColor.white.cgColor)
    cg.fill(CGRect(x: 0, y: 0, width: w, height: h))
    page.draw(with: .mediaBox, to: cg)
    NSGraphicsContext.restoreGraphicsState()
    guard let png = rep.representation(using: .png, properties: [:]) else {{ continue }}
    let fname = String(format: "%@/p%02d.png", outDir, i + 1)
    try! png.write(to: URL(fileURLWithPath: fname))
}}
if !badPages.isEmpty {{
    print("BAD_SIZES=" + badPages.joined(separator: ","))
}}
"""
        res_sw = subprocess.run([swift, "-e", swift_code], capture_output=True, text=True)
        if res_sw.returncode != 0:
            errors.append(f"Swift Quartz PDF render failed:\n{res_sw.stderr.strip()}")
        else:
            quartz_rendered = True
            out_txt = res_sw.stdout.strip()
            print("  " + out_txt.replace("\n", " | "))
            m_pages = re.search(r"PDF_PAGES=(\d+)", out_txt)
            if m_pages and int(m_pages.group(1)) != expected_slides:
                errors.append(
                    f"PDF page count mismatch: got {m_pages.group(1)} pages, expected {expected_slides} slides."
                )
            if "BAD_SIZES=" in out_txt:
                errors.append(f"Non-16:9 PDF page size detected: {out_txt}")
            print(f"  Rendered true Quartz PNGs: {png_dir}/p01.png .. p{expected_slides:02d}.png")

    if not skip_cross_pdf:
        uv_bin = shutil.which("uv")
        if uv_bin:
            qdiff_dir = out_dir / "pdf_qdiff"
            cross_script = f"""
import json, pathlib
from pypdf import PdfReader
import pypdfium2 as pdfium
import numpy as np
from PIL import Image

pdf_path = pathlib.Path({str(pdf_path.resolve())!r})
png_dir = pathlib.Path({str(png_dir.resolve())!r})
qdiff_dir = pathlib.Path({str(qdiff_dir.resolve())!r})
quartz_ok = {quartz_rendered!r}

reader = PdfReader(str(pdf_path))
doc = pdfium.PdfDocument(str(pdf_path))

def find_images(obj, seen=None):
    if seen is None:
        seen = set()
    imgs = []
    if hasattr(obj, "indirect_reference") and obj.indirect_reference:
        oid = obj.indirect_reference.idnum
        if oid in seen:
            return imgs
        seen.add(oid)
    if isinstance(obj, dict):
        if obj.get("/Subtype") == "/Image":
            imgs.append((int(obj.get("/Width") or 0), int(obj.get("/Height") or 0)))
        for k, v in obj.items():
            if k == "/Parent":
                continue
            try:
                imgs.extend(find_images(v.get_object() if hasattr(v, "get_object") else v, seen))
            except Exception:
                pass
    return imgs

report = []
for i, page in enumerate(reader.pages):
    pno = i + 1
    imgs = find_images(page.get("/Resources", {{}}))
    qp_pct = None
    qp_diff_path = None
    if quartz_ok:
        q_file = png_dir / f"p{{pno:02d}}.png"
        if q_file.exists():
            im_q = Image.open(q_file).convert("RGB")
            im_p = doc[i].render(scale=1.0).to_pil().convert("RGB")
            if im_p.size != im_q.size:
                im_p = im_p.resize(im_q.size)
            diff = np.abs(np.asarray(im_q, dtype=np.int16) - np.asarray(im_p, dtype=np.int16))
            qp_pct = round(float((diff.max(axis=2) > 45).mean() * 100.0), 3)
            if qp_pct > 0.50:
                qdiff_dir.mkdir(parents=True, exist_ok=True)
                amp = np.clip(diff.astype(np.float32) * 5.0, 0, 255).astype(np.uint8)
                out_f = qdiff_dir / f"qp_{{pno:02d}}.png"
                Image.fromarray(amp).save(out_f)
                qp_diff_path = str(out_f)
    report.append({{"page": pno, "rasters": len(imgs), "qp_pct": qp_pct, "qp_diff": qp_diff_path}})

print("CROSS_PDF_JSON=" + json.dumps(report))
"""
            res_x = subprocess.run(
                [
                    uv_bin,
                    "run",
                    "--no-project",
                    "--with",
                    "pypdf",
                    "--with",
                    "pypdfium2",
                    "--with",
                    "pillow",
                    "--with",
                    "numpy",
                    "python",
                    "-B",
                    "-c",
                    cross_script,
                ],
                capture_output=True,
                text=True,
            )
            m_json = re.search(r"CROSS_PDF_JSON=(\[.*\])", res_x.stdout)
            if res_x.returncode == 0 and m_json:
                rows = json.loads(m_json.group(1))
                max_rasters = max((r["rasters"] for r in rows), default=0)
                qp_vals = [r["qp_pct"] for r in rows if r["qp_pct"] is not None]
                max_qp = max(qp_vals, default=0.0)
                print(
                    f"  Cross-engine PDF audit (Quartz vs PDFium + pypdf): max Q-P diff(>45)={max_qp:.2f}%, max raster XObjects/page={max_rasters}"
                )
                for r in rows:
                    if r["rasters"] >= 12:
                        warnings.append(
                            f"PDF P{r['page']:02d}: {r['rasters']} rasterized /Image XObjects (check angled CSS gradients or SVG masks breaking pure vector PDF)."
                        )
                    if r["qp_diff"]:
                        warnings.append(
                            f"PDF P{r['page']:02d}: Quartz vs PDFium divergence {r['qp_pct']:.2f}% (>0.50%) — inspect {r['qp_diff']}."
                        )
            else:
                print("  [SKIP] Cross-engine Quartz vs PDFium audit unavailable (pypdf/pypdfium2 not resolved).")

    if not skip_live:
        live_dir = out_dir / "live_pngs"
        live_dir.mkdir(parents=True, exist_ok=True)
        for label, size in [("s01_ultrawide", "1680,840"), ("s01_1610", "1440,900")]:
            shot = live_dir / f"{label}.png"
            with tempfile.TemporaryDirectory(prefix="slides-live-") as user_data:
                subprocess.run(
                    [
                        chrome,
                        "--headless=new",
                        "--disable-gpu",
                        "--no-sandbox",
                        f"--user-data-dir={user_data}",
                        "--virtual-time-budget=3500",
                        f"--window-size={size}",
                        "--hide-scrollbars",
                        f"--screenshot={shot.resolve()}",
                        file_url,
                    ],
                    capture_output=True,
                    text=True,
                )
            if shot.exists():
                print(f"  Live viewport check ({size}): {shot}")

    return errors, warnings


def main() -> None:
    parser = argparse.ArgumentParser(description="QA gate & 16:9 PDF exporter for /make-wow-slides")
    parser.add_argument("--html", required=True, help="Path to built standalone HTML presentation")
    parser.add_argument("--pdf", help="Output path for 16:9 vector PDF (defaults to <html_stem>.pdf)")
    parser.add_argument("--speech", help="Optional path to speech_data.json for step & WPM parity")
    parser.add_argument("--out-dir", required=True, help="Scratch directory for QA artifacts & PNGs")
    parser.add_argument("--max-mb", type=float, default=5.0, help="Shareable HTML weight warning threshold in MB")
    parser.add_argument("--ban", action="append", default=[], help="Extra case-insensitive banned words")
    parser.add_argument("--skip-pdf", action="store_true", help="Run static/JS audits only")
    parser.add_argument("--skip-live", action="store_true", help="Skip live ultrawide/16:10 screenshots")
    parser.add_argument("--skip-cross-pdf", action="store_true", help="Skip Quartz vs PDFium diff & PDF raster audit")
    args = parser.parse_args()

    html_path = Path(args.html).resolve()
    if not html_path.exists():
        print(f"ERROR: HTML file not found: {html_path}", file=sys.stderr)
        sys.exit(1)

    speech = None
    if args.speech:
        speech_path = Path(args.speech).resolve()
        if not speech_path.exists():
            print(f"ERROR: speech JSON not found: {speech_path}", file=sys.stderr)
            sys.exit(1)
        speech = json.loads(speech_path.read_text(encoding="utf-8"))

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    pdf_path = Path(args.pdf).resolve() if args.pdf else html_path.with_suffix(".pdf")

    html = html_path.read_text(encoding="utf-8")
    size_bytes = html_path.stat().st_size
    print(f"Auditing {html_path.name} ({size_bytes / 1024:.1f} KB)")

    slide_count, errors, warnings = audit_html(html, size_bytes, args.max_mb, args.ban, speech)
    errors.extend(check_javascript(html, out_dir))
    if not args.skip_pdf and slide_count > 0:
        pdf_errs, pdf_warns = export_pdf_and_render(
            html_path, pdf_path, out_dir, slide_count, args.skip_live, args.skip_cross_pdf
        )
        errors.extend(pdf_errs)
        warnings.extend(pdf_warns)

    print("\n=== SUMMARY ===")
    if warnings:
        print(f"Warnings ({len(warnings)}):")
        for w in warnings:
            print(f"  - {w}")
    if errors:
        print(f"FAILED with {len(errors)} error(s):")
        for e in errors:
            print(f"  [ERR] {e}")
        sys.exit(1)
    print(f"ALL GATES PASSED ({slide_count} slides, {len(warnings)} warning(s)).")


if __name__ == "__main__":
    main()
