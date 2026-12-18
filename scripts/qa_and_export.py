#!/usr/bin/env python3
"""Deterministic QA gate, 16:9 browser PDF export, and PNG contact renderer for /make-wow-slides.

Runs:
1. Shareable file-weight check (warns above --max-mb, default 5.0 MB) and raw embedded
   base64 PNG bloat check (warns above 100 KB decoded per PNG).
2. Anti-slop & structure gate on balanced <section> slides (ignoring <script>/<style>/
   comments, preferring class="slide" sections when present): HTML-entity-unescaped
   em-dashes, pipes (skippable via --allow-pipes), and middle dots excluding <code>,
   <pre>, <defs>, <script>, <style>, and .math blocks; slide word counts excluding
   temporary [data-overlay="1"] overlays; missing/duplicate data-slide-id checks;
   SVG <text>/<tspan> <13px (px/unitless) font floor; unused SVG <defs> IDs; duplicate
   HTML attributes; </script> count; dead/gimmick identifiers; framed map SVG
   preserveAspectRatio="...meet" letterbox hazard; unbounded <mask maskUnits="userSpaceOnUse">;
   all-<style> (comment-stripped) checks for @media print [mask] strip and SVG text halo
   stroke strip (prevents Chrome /Type3 font PDF.js blob corruption),
   prefers-reduced-motion coverage, macOS Metal GPU clip-path transitions (via balanced
   @keyframes parsing), and hardcoded numeric slide-index calls in inline JS.
3. Optional speech parity audit (--speech speech_data.json): slide count match, exact
   data-steps == clicks match per slide, per-slide WPM & total spoken time budget.
4. Theme-agnostic WCAG 2.1 + APCA-W3 (0.0.98G-4g) contrast check: merges all :root blocks
   across all <style> tags, supporting #rgb/#rgba/#rrggbb/#rrggbbaa, rgb()/rgba(),
   hsl()/hsla(), and oklch(), compositing alpha in [0.85, 1.0) and skipping < 0.85.
5. JavaScript syntax verification via `node --check` (and `node --input-type=module
   --check` for type="module") on inline JS <script> blocks (skipping `src` and non-JS
   `type` values) plus extracted inner Presenter View <script> (if present).
6. Exact 16:9 vector PDF export via headless Chrome/Chromium/Brave/Edge (`--print-to-pdf`),
   per-page 1440x810pt verification, and PNG renders via macOS Swift/Quartz `page.draw`
   (with cross-engine Quartz vs PDFium diff, raster XObject, and /Type3 font audit) or
   cross-platform pypdf/pypdfium2 fallback (also selectable via --skip-quartz), plus live
   ultrawide & 16:10 screenshots.

Usage:
  uv run --no-project python -B qa_and_export.py \
    --html /path/to/deck.html \
    --pdf /path/to/deck.pdf \
    --speech /path/to/speech_data.json \
    --out-dir /path/to/scratch/qa
"""

from __future__ import annotations

import argparse
import colorsys
import html as html_lib
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "google-chrome",
    "chromium",
    "brave-browser",
    "microsoft-edge",
    "msedge",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
]

RGB = tuple[float, float, float]
RGBA = tuple[float, float, float, float]

_ALPHA_MIN_OPAQUE = 0.85
_PNG_BLOAT_BYTES = 100 * 1024
_VOID_HTML_TAGS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)
_VISIBLE_SKIP_TAGS = frozenset({"code", "pre", "defs", "script", "style"})
_JS_SCRIPT_TYPES = frozenset(
    {"", "text/javascript", "application/javascript", "module"}
)
_HEX_COLOR_RE = re.compile(r"^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$")
_FUNC_COLOR_RE = re.compile(r"^(rgba?|hsla?|oklch)\(([^()]+)\)$")
_HUE_RE = re.compile(r"^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|rad|grad|turn)?$")
_SVG_PX_SIZE_RE = re.compile(
    r"^\s*(\d+(?:\.\d+)?|\.\d+)\s*(?:px)?\s*(?:!important)?\s*$",
    re.IGNORECASE,
)
_STYLE_FONT_SIZE_RE = re.compile(r"(?:^|;)\s*font-size\s*:\s*([^;]+)", re.IGNORECASE)
_PNG_DATA_URI_RE = re.compile(
    r"data:image/png;base64,([A-Za-z0-9+/=\r\n]+)", re.IGNORECASE
)
_HARDCODED_SLIDE_IDX_RE = re.compile(
    r"\bcreate(?:Route|FX|Scene|Chart|Map|Globe|[A-Z]\w*Canvas)\s*\(\s*\d+"
    r"|\bslides\s*\[\s*[1-9]\d*\s*\]"
)


def find_chrome() -> str | None:
    for c in CHROME_CANDIDATES:
        if Path(c).exists():
            return c
        found = shutil.which(c)
        if found:
            return found
    return None


def _clamp(value: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, value))


def _line_offsets(text: str) -> list[int]:
    """Return 0-based start offset of each 1-based line (matching HTMLParser.getpos)."""
    offsets = [0]
    pos = text.find("\n")
    while pos != -1:
        offsets.append(pos + 1)
        pos = text.find("\n", pos + 1)
    return offsets


def _attrs_to_dict(attrs: list[tuple[str, str | None]]) -> dict[str, str]:
    return {k.lower(): (v if v is not None else "") for k, v in attrs}


class _TagSpanExtractor(HTMLParser):
    """Extract balanced top-level element inner HTML slices using exact source offsets."""

    def __init__(self, source: str, target_tag: str, *, nested: bool = False) -> None:
        super().__init__(convert_charrefs=False)
        self._source = source
        self._offsets = _line_offsets(source)
        self._target = target_tag.lower()
        self._nested = nested
        self._depth = 0
        self._open_attrs: dict[str, str] | None = None
        self._body_start = 0
        self.elements: list[tuple[dict[str, str], str]] = []

    def _cur_offset(self) -> int:
        line, col = self.getpos()
        return self._offsets[line - 1] + col

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != self._target:
            return
        if self._depth == 0:
            start_text = self.get_starttag_text() or ""
            self._open_attrs = _attrs_to_dict(attrs)
            self._body_start = self._cur_offset() + len(start_text)
            self._depth = 1
        elif self._nested:
            self._depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() != self._target or self._depth == 0:
            return
        self._depth -= 1
        if self._depth == 0 and self._open_attrs is not None:
            end_offset = self._cur_offset()
            body = (
                self._source[self._body_start : end_offset]
                if end_offset >= self._body_start
                else ""
            )
            self.elements.append((self._open_attrs, body))
            self._open_attrs = None

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == self._target and self._depth == 0:
            self.elements.append((_attrs_to_dict(attrs), ""))


def _extract_tag_spans(
    html: str, target_tag: str, *, nested: bool = False
) -> list[tuple[dict[str, str], str]]:
    parser = _TagSpanExtractor(html, target_tag, nested=nested)
    parser.feed(html)
    parser.close()
    return parser.elements


def extract_sections(html: str) -> list[tuple[dict[str, str], str]]:
    """Extract balanced top-level <section> slides, preferring class='slide' if present."""
    sections = _extract_tag_spans(html, "section", nested=True)
    slide_sections = [
        item for item in sections if "slide" in item[0].get("class", "").split()
    ]
    return slide_sections if slide_sections else sections


def strip_css_comments(css: str) -> str:
    """Remove CSS /* ... */ block comments."""
    return re.sub(r"/\*[\s\S]*?\*/", " ", css)


def extract_style_css(html: str) -> str:
    """Concatenate all <style> block contents and strip CSS comments."""
    return strip_css_comments(
        "\n".join(body for _, body in _extract_tag_spans(html, "style"))
    )


def iter_inline_js_scripts(html: str) -> list[tuple[str, str]]:
    """Return (script_type, body) for inline JS <script> blocks (skipping src/non-JS)."""
    scripts: list[tuple[str, str]] = []
    for attrs, body in _extract_tag_spans(html, "script"):
        if "src" in attrs:
            continue
        script_type = attrs.get("type", "").strip().lower().split(";", 1)[0].strip()
        if script_type in _JS_SCRIPT_TYPES:
            scripts.append((script_type, body))
    return scripts


def _parse_svg_px_font_size(raw: str) -> float | None:
    """Return numeric size only for explicit px or unitless SVG font-size values."""
    m = _SVG_PX_SIZE_RE.match(raw)
    return float(m.group(1)) if m else None


class _SvgTinyFontParser(HTMLParser):
    """Collect explicit px/unitless font-size values < 13 on SVG <text>/<tspan>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._svg_depth = 0
        self.tiny_fonts: list[float] = []

    def _inspect_text_attrs(self, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = _attrs_to_dict(attrs)
        raw_val: str | None = None
        style = attr_map.get("style", "")
        if style:
            matches = _STYLE_FONT_SIZE_RE.findall(style)
            if matches:
                raw_val = matches[-1]
        if raw_val is None and "font-size" in attr_map:
            raw_val = attr_map["font-size"]
        if raw_val is not None:
            size = _parse_svg_px_font_size(raw_val)
            if size is not None and size < 13.0:
                self.tiny_fonts.append(size)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower == "svg":
            self._svg_depth += 1
        elif self._svg_depth > 0 and lower in ("text", "tspan"):
            self._inspect_text_attrs(attrs)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "svg" and self._svg_depth > 0:
            self._svg_depth -= 1

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._svg_depth > 0 and tag.lower() in ("text", "tspan"):
            self._inspect_text_attrs(attrs)


def find_tiny_svg_fonts(html_fragment: str) -> list[float]:
    """Return px/unitless font-size values < 13.0 inside SVG <text>/<tspan> elements."""
    parser = _SvgTinyFontParser()
    parser.feed(html_fragment)
    parser.close()
    return parser.tiny_fonts


class _VisibleTextParser(HTMLParser):
    """Extract unescaped visible text, skipping code/pre/defs/script/style and .math."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self._stack: list[tuple[str, bool]] = []
        self._skip_depth = 0
        self._chunks: list[str] = []

    def _should_skip(self, tag: str, attrs: list[tuple[str, str | None]]) -> bool:
        if tag in _VISIBLE_SKIP_TAGS:
            return True
        for k, v in attrs:
            if k.lower() == "class" and v and "math" in v.split():
                return True
        return False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if self._skip_depth == 0:
            self._chunks.append(" ")
        if lower in _VOID_HTML_TAGS:
            return
        is_skip = self._should_skip(lower, attrs)
        self._stack.append((lower, is_skip))
        if is_skip:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        for i in range(len(self._stack) - 1, -1, -1):
            if self._stack[i][0] == lower:
                for _, was_skip in self._stack[i:]:
                    if was_skip:
                        self._skip_depth -= 1
                del self._stack[i:]
                break
        if self._skip_depth == 0:
            self._chunks.append(" ")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._skip_depth == 0:
            self._chunks.append(" ")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(data)

    def handle_entityref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        if self._skip_depth == 0:
            self._chunks.append(f"&#{name};")

    def get_text(self) -> str:
        return html_lib.unescape("".join(self._chunks))


def extract_visible_text(html_fragment: str) -> str:
    """Extract HTML-unescaped visible text excluding code, pre, defs, script, style, .math."""
    parser = _VisibleTextParser()
    parser.feed(html_fragment)
    parser.close()
    return parser.get_text()


def _parse_alpha(token: str) -> float:
    tok = token.strip()
    val = float(tok[:-1]) / 100.0 if tok.endswith("%") else float(tok)
    return _clamp(val, 0.0, 1.0)


def _parse_hue_deg(token: str) -> float | None:
    m = _HUE_RE.match(token.strip())
    if not m:
        return None
    val = float(m.group(1))
    unit = m.group(2)
    if unit == "turn":
        val *= 360.0
    elif unit == "rad":
        val *= 180.0 / math.pi
    elif unit == "grad":
        val *= 0.9
    return val % 360.0


def _split_color_args(inner: str) -> tuple[list[str], str | None] | None:
    if "/" in inner:
        left, right = inner.split("/", 1)
        if "/" in right:
            return None
        channels = left.split()
        alpha = right.strip()
        return (channels, alpha) if len(channels) == 3 and alpha else None
    if "," in inner:
        parts = [p.strip() for p in inner.split(",")]
        if len(parts) == 3 and all(parts):
            return parts, None
        if len(parts) == 4 and all(parts):
            return parts[:3], parts[3]
        return None
    parts = inner.split()
    return (parts, None) if len(parts) == 3 else None


def _lin_to_srgb(channel: float) -> float:
    c = _clamp(channel, 0.0, 1.0)
    if c <= 0.0031308:
        return 12.92 * c
    return 1.055 * (c ** (1.0 / 2.4)) - 0.055


def parse_css_color(raw: str) -> RGBA | None:
    """Parse CSS hex, rgb()/rgba(), hsl()/hsla(), or oklch() to (r, g, b, a) with RGB in 0..255."""
    s = re.sub(r"\s*!important\s*$", "", raw.strip().lower())
    hm = _HEX_COLOR_RE.match(s)
    if hm:
        h = hm.group(1)
        if len(h) in (3, 4):
            h = "".join(ch * 2 for ch in h)
        r = float(int(h[0:2], 16))
        g = float(int(h[2:4], 16))
        b = float(int(h[4:6], 16))
        a = int(h[6:8], 16) / 255.0 if len(h) == 8 else 1.0
        return (r, g, b, a)

    fm = _FUNC_COLOR_RE.match(s)
    if not fm:
        return None
    fn, inner = fm.group(1), fm.group(2)
    split = _split_color_args(inner)
    if split is None:
        return None
    channels, alpha_tok = split
    try:
        alpha = _parse_alpha(alpha_tok) if alpha_tok is not None else 1.0
        if fn in ("rgb", "rgba"):
            vals = [
                _clamp(
                    float(t[:-1]) * 2.55 if t.endswith("%") else float(t), 0.0, 255.0
                )
                for t in channels
            ]
            return (vals[0], vals[1], vals[2], alpha)
        if fn in ("hsl", "hsla"):
            hue = _parse_hue_deg(channels[0])
            if hue is None:
                return None
            sat = _clamp(float(channels[1].removesuffix("%")) / 100.0, 0.0, 1.0)
            lit = _clamp(float(channels[2].removesuffix("%")) / 100.0, 0.0, 1.0)
            r, g, b = colorsys.hls_to_rgb(hue / 360.0, lit, sat)
            return (r * 255.0, g * 255.0, b * 255.0, alpha)
        if fn == "oklch":
            l_tok, c_tok, h_tok = channels
            l_val = _clamp(
                float(l_tok[:-1]) / 100.0 if l_tok.endswith("%") else float(l_tok),
                0.0,
                1.0,
            )
            c_val = max(
                0.0,
                float(c_tok[:-1]) / 100.0 * 0.4
                if c_tok.endswith("%")
                else float(c_tok),
            )
            hue = _parse_hue_deg(h_tok)
            if hue is None:
                return None
            h_rad = math.radians(hue)
            a_ok = c_val * math.cos(h_rad)
            b_ok = c_val * math.sin(h_rad)
            l_ = l_val + 0.3963377774 * a_ok + 0.2158037573 * b_ok
            m_ = l_val - 0.1055613458 * a_ok - 0.0638541728 * b_ok
            s_ = l_val - 0.0894841775 * a_ok - 1.2914855480 * b_ok
            l3, m3, s3 = l_ * l_ * l_, m_ * m_ * m_, s_ * s_ * s_
            r_lin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
            g_lin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
            b_lin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3
            return (
                _lin_to_srgb(r_lin) * 255.0,
                _lin_to_srgb(g_lin) * 255.0,
                _lin_to_srgb(b_lin) * 255.0,
                alpha,
            )
    except ValueError:
        return None
    return None


def composite_over(fg: RGBA, bg: RGB) -> RGB:
    """Alpha-composite foreground RGBA (RGB in 0..255, alpha in 0..1) over opaque bg RGB."""
    a = _clamp(fg[3], 0.0, 1.0)
    if a >= 1.0:
        return (fg[0], fg[1], fg[2])
    inv = 1.0 - a
    return (
        fg[0] * a + bg[0] * inv,
        fg[1] * a + bg[1] * inv,
        fg[2] * a + bg[2] * inv,
    )


def rel_luminance_rgb(rgb: RGB) -> float:
    """Compute WCAG 2.1 relative luminance for sRGB channels in 0..255."""
    lin = []
    for raw_c in rgb:
        c = _clamp(raw_c / 255.0, 0.0, 1.0)
        lin.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def rel_luminance(color: str) -> float:
    """Compute WCAG 2.1 relative luminance for a CSS color string."""
    parsed = parse_css_color(color)
    if parsed is None:
        raise ValueError(f"Unsupported CSS color: {color!r}")
    return rel_luminance_rgb((parsed[0], parsed[1], parsed[2]))


def contrast_ratio_rgb(rgb1: RGB, rgb2: RGB) -> float:
    """Compute WCAG 2.1 contrast ratio for two opaque sRGB tuples in 0..255."""
    l1, l2 = sorted([rel_luminance_rgb(rgb1), rel_luminance_rgb(rgb2)], reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


def contrast_ratio(c1: str, c2: str) -> float:
    """Compute WCAG 2.1 contrast ratio for two CSS colors (compositing c1 over c2)."""
    p1 = parse_css_color(c1)
    p2 = parse_css_color(c2)
    if p1 is None or p2 is None:
        raise ValueError(f"Unsupported CSS color pair: {c1!r}, {c2!r}")
    bg = (p2[0], p2[1], p2[2])
    return contrast_ratio_rgb(composite_over(p1, bg), bg)


def apca_contrast(text_rgb: RGB, bg_rgb: RGB) -> float:
    """Compute APCA-W3 (0.0.98G-4g) Lc contrast for sRGB text & background in 0..255."""

    def _srgb_to_y(rgb: RGB) -> float:
        r = _clamp(rgb[0] / 255.0, 0.0, 1.0)
        g = _clamp(rgb[1] / 255.0, 0.0, 1.0)
        b = _clamp(rgb[2] / 255.0, 0.0, 1.0)
        y = 0.2126729 * (r**2.4) + 0.7151522 * (g**2.4) + 0.0721750 * (b**2.4)
        return y + (0.022 - y) ** 1.414 if y < 0.022 else y

    txt_y = _srgb_to_y(text_rgb)
    bg_y = _srgb_to_y(bg_rgb)
    if abs(bg_y - txt_y) < 0.0005:
        return 0.0
    if bg_y > txt_y:
        sapc = (bg_y**0.56 - txt_y**0.57) * 1.14
        return 0.0 if sapc < 0.1 else (sapc - 0.027) * 100.0
    sapc = (bg_y**0.65 - txt_y**0.62) * 1.14
    return 0.0 if sapc > -0.1 else (sapc + 0.027) * 100.0


def strip_overlay_blocks(html: str) -> str:
    """Remove balanced temporary overlay/ghost HTML blocks (data-overlay='1', q-takeover, *-ghost)."""
    open_pat = re.compile(
        r'<(?P<tag>div|aside|article|figure)\b[^>]*(?:data-overlay="1"|class="[^"]*(?:sheet-ghost|data-right-ghost|q-takeover)[^"]*")[^>]*>',
        re.IGNORECASE,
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
        pair_pat = re.compile(rf"</?{tag}\b[^>]*>", re.IGNORECASE)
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


def extract_balanced_blocks(
    css: str,
    pattern: str | re.Pattern[str],
) -> list[tuple[re.Match[str], str]]:
    """Return (match, body) pairs for balanced `{ ... }` blocks opened by `pattern`."""
    compiled = (
        pattern
        if isinstance(pattern, re.Pattern)
        else re.compile(pattern, re.IGNORECASE)
    )
    blocks: list[tuple[re.Match[str], str]] = []
    for m in compiled.finditer(css):
        depth = 1
        pos = m.end()
        in_quote: str | None = None
        while pos < len(css) and depth > 0:
            ch = css[pos]
            if in_quote:
                if ch == "\\" and pos + 1 < len(css):
                    pos += 2
                    continue
                if ch == in_quote:
                    in_quote = None
            elif ch in ("'", '"'):
                in_quote = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            pos += 1
        if depth == 0:
            blocks.append((m, css[m.end() : pos - 1]))
    return blocks


def extract_media_print_css(css: str) -> str:
    """Extract all balanced @media print { ... } rule bodies from CSS."""
    return "\n".join(
        body for _, body in extract_balanced_blocks(css, r"@media\s+print\b[^{]*\{")
    )


def extract_keyframes_blocks(css: str) -> list[tuple[str, str]]:
    """Extract all (name, body) pairs for balanced @keyframes blocks from CSS."""
    return [
        (m.group(1), body)
        for m, body in extract_balanced_blocks(
            css, r"@(?:-webkit-)?keyframes\s+[\"']?([a-zA-Z0-9_-]+)[\"']?\s*\{"
        )
    ]


def discover_contrast_pairs(html: str) -> list[tuple[str, str, str, str]]:
    """Auto-discover light & dark foreground/background color pairs across all :root blocks."""
    css = extract_style_css(html) or strip_css_comments(html)
    root_blocks = [body for _, body in extract_balanced_blocks(css, r":root\s*\{")]
    scope = "\n".join(root_blocks) if root_blocks else css

    tokens: dict[str, tuple[str, RGBA]] = {}
    for name, raw_val in re.findall(r"(--[a-z0-9-]+)\s*:\s*([^;{}]+)", scope):
        cleaned = " ".join(raw_val.split())
        parsed = parse_css_color(cleaned)
        if parsed is None:
            continue
        if parsed[3] < _ALPHA_MIN_OPAQUE:
            tokens.pop(name, None)
            continue
        tokens[name] = (cleaned, parsed)
    if not tokens:
        return []

    bg_re = re.compile(
        r"^--(bg|paper|surface|canvas|card|dark-bg|bg-dark|navy|obsidian|stage-dark)(?:-[a-z0-9-]+)?$"
    )
    dark_prefix_re = re.compile(r"^--(dark|navy|night|obsidian|inv|on-dark)-")
    fg_re = re.compile(
        r"(?:^--(fg|text|ink|muted|dark-fg|dark-text|dark-ink|navy-ink|navy-soft|navy-muted|navy-gold|on-dark-)|-(?:ink|text|fg|muted|soft)$)"
    )

    light_bgs: dict[str, str] = {}
    dark_bgs: dict[str, str] = {}
    light_fgs: dict[str, str] = {}
    dark_fgs: dict[str, str] = {}

    # Detect whether the deck's primary canvas (--bg or --paper) is itself dark
    primary_bg_key = next(
        (k for k in ("--bg", "--paper", "--canvas", "--surface") if k in tokens), None
    )
    primary_is_dark = bool(
        primary_bg_key and rel_luminance_rgb(tokens[primary_bg_key][1][:3]) < 0.18
    )

    for k, (raw, rgba) in tokens.items():
        lum = rel_luminance_rgb(rgba[:3])
        if bg_re.match(k) and not re.search(
            r"-(ink|text|fg|muted|soft|gold|rule|border)$", k
        ):
            if lum >= 0.45:
                light_bgs[k] = raw
            elif lum <= 0.18:
                dark_bgs[k] = raw
        elif fg_re.search(k) and not re.search(r"-(rule|border|bg|wash|glow)$", k):
            is_dark_token = bool(dark_prefix_re.match(k)) or (
                primary_is_dark and lum > 0.30
            )
            if is_dark_token and lum > 0.20:
                dark_fgs[k] = raw
            elif not is_dark_token and lum < 0.35:
                light_fgs[k] = raw

    pairs: list[tuple[str, str, str, str]] = []
    # Check all light-mode inks against primary light bg (+ secondary stepped surface if present)
    primary_light = next(
        (k for k in ("--paper", "--bg", "--canvas", "--surface") if k in light_bgs),
        next(iter(light_bgs), None),
    )
    stepped_light = next(
        (
            k
            for k in ("--paper-step", "--surface-alt", "--surface-2", "--card")
            if k in light_bgs and k != primary_light
        ),
        None,
    )
    if primary_light:
        for fk, fraw in light_fgs.items():
            pairs.append((fk, fraw, primary_light, light_bgs[primary_light]))
            if stepped_light and ("muted" in fk or "soft" in fk):
                pairs.append((fk, fraw, stepped_light, light_bgs[stepped_light]))

    # Check all dark-mode inks against primary dark bg
    primary_dark = next(
        (
            k
            for k in ("--dark-bg", "--navy", "--obsidian", "--bg", "--surface")
            if k in dark_bgs
        ),
        next(iter(dark_bgs), None),
    )
    if primary_dark:
        for fk, fraw in dark_fgs.items():
            pairs.append((fk, fraw, primary_dark, dark_bgs[primary_dark]))

    return pairs


def audit_html(
    html: str,
    file_size_bytes: int,
    max_mb: float,
    extra_banned: list[str],
    speech: list[dict] | None,
    allow_pipes: bool = False,
    total_slot_sec: int | None = None,
) -> tuple[int, list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    size_mb = file_size_bytes / (1024 * 1024)
    if size_mb > max_mb:
        warnings.append(
            f"HTML size {size_mb:.2f} MB exceeds {max_mb:.1f} MB shareability target (compress embedded images to WebP/JPEG or trim font subsets)."
        )

    bloated_png_kb: list[float] = []
    for png_m in _PNG_DATA_URI_RE.finditer(html):
        compact = re.sub(r"[\r\n]+", "", png_m.group(1)).rstrip("=")
        decoded_bytes = (len(compact) * 3) // 4
        if decoded_bytes > _PNG_BLOAT_BYTES:
            bloated_png_kb.append(decoded_bytes / 1024.0)
    if bloated_png_kb:
        warnings.append(
            f"Found {len(bloated_png_kb)} embedded base64 PNG(s) > 100 KB "
            f"(largest {max(bloated_png_kb):.1f} KB); convert to WebP/JPEG or compress."
        )

    sections = extract_sections(html)
    slide_count = len(sections)
    if slide_count == 0:
        errors.append("No <section> slides found in HTML.")
        return 0, errors, warnings

    if speech is not None and len(speech) != slide_count:
        errors.append(
            f"Slide/speech count mismatch: {slide_count} HTML slides vs {len(speech)} speech entries."
        )

    script_closes = len(re.findall(r"</script>", html, re.IGNORECASE))
    if script_closes > 1:
        warnings.append(
            f"Found {script_closes} literal </script> tags (ensure nested Presenter View uses <\\/script>)."
        )

    print(f"\n=== 1. SLIDE-BY-SLIDE AUDIT ({slide_count} slides) ===")
    all_visible: list[str] = []
    missing_slide_ids: list[str] = []
    seen_slide_ids: list[str] = []
    total_spoken_sec = 0

    for idx, (attrs, body) in enumerate(sections, 1):
        raw_sid = attrs.get("data-slide-id", "").strip()
        if raw_sid:
            sid = raw_sid
            seen_slide_ids.append(raw_sid)
        else:
            sid = f"slide-{idx:02d}"
            missing_slide_ids.append(f"S{idx:02d}")
        steps_raw = attrs.get("data-steps", "").strip()
        try:
            steps = int(steps_raw) if steps_raw else 0
        except ValueError:
            steps = 0

        clean_body = re.sub(r"<!--[\s\S]*?-->", "", body)
        base_body = strip_overlay_blocks(clean_body)
        no_svg = re.sub(r"<svg[\s\S]*?</svg>", " ", base_body)
        no_src = re.sub(r'<div class="s-source"[\s\S]*?</div>', " ", no_svg)
        prose_words = len(re.sub(r"<[^>]+>", " ", no_src).split())
        all_visible.append(extract_visible_text(body))

        tiny_fonts = find_tiny_svg_fonts(clean_body)

        flags = []
        if prose_words > 150:
            flags.append(f"HIGH_WORDS({prose_words})")
            warnings.append(
                f"S{idx:02d} [{sid}]: {prose_words} base prose words (>150 budget)."
            )
        if tiny_fonts:
            flags.append(f"TINY_FONTS({len(tiny_fonts)}: min {min(tiny_fonts)}px)")
            warnings.append(
                f"S{idx:02d} [{sid}]: {len(tiny_fonts)} SVG font-size < 13px (min {min(tiny_fonts)}px)."
            )

        wpm_str = ""
        if speech is not None and idx - 1 < len(speech):
            sp = speech[idx - 1]
            sp_clicks = int(sp.get("clicks", 0))
            if sp_clicks != steps:
                errors.append(
                    f"S{idx:02d} [{sid}]: data-steps={steps} != speech clicks={sp_clicks}."
                )
            dur_sec = max(1, int(sp.get("durationSec", 45)))
            total_spoken_sec += dur_sec
            sp_words = len(" ".join(sp.get("paragraphs", [])).split())
            wpm = sp_words / (dur_sec / 60.0)
            wpm_str = f" | {wpm:5.1f} WPM ({sp.get('duration', '')})"
            if wpm > 165:
                flags.append(f"FAST_SPEECH({wpm:.0f}wpm)")
                warnings.append(
                    f"S{idx:02d} [{sid}]: speech pacing {wpm:.1f} WPM (>165 WPM)."
                )

        flag_str = " | " + ", ".join(flags) if flags else ""
        print(
            f"  S{idx:02d} [{sid:20s}] steps={steps} | prose={prose_words:3d}w{wpm_str}{flag_str}"
        )

    if missing_slide_ids:
        warnings.append(
            f"Slide(s) missing `data-slide-id`: {', '.join(missing_slide_ids)}."
        )
    dup_slide_ids = sorted(
        sid for sid, cnt in Counter(seen_slide_ids).items() if cnt > 1
    )
    if dup_slide_ids:
        errors.append(
            f"Duplicate `data-slide-id` value(s): {', '.join(dup_slide_ids)}."
        )

    if speech is not None and total_spoken_sec > 0:
        budget = f"{total_spoken_sec // 60}:{total_spoken_sec % 60:02d}"
        if total_slot_sec is not None and total_slot_sec > 0:
            margin = total_slot_sec - total_spoken_sec
            sign = "+" if margin >= 0 else "-"
            abs_m = abs(margin)
            slot = f"{total_slot_sec // 60}:{total_slot_sec % 60:02d}"
            print(
                f"  Total spoken budget: {budget} "
                f"(slot {slot}, Q&A margin {sign}{abs_m // 60}:{abs_m % 60:02d})"
            )
            if margin < 0:
                warnings.append(
                    f"Total spoken budget ({budget}) exceeds totalSlotSec ({slot}) "
                    f"by {abs_m // 60}:{abs_m % 60:02d}."
                )
        else:
            print(f"  Total spoken budget: {budget}")

    joined_visible = "\n".join(all_visible)

    print("\n=== 2. ANTI-SLOP, MAP PRECISION & DEAD-CODE GATE ===")
    slop_counts = {"em_dash (—)": joined_visible.count("—")}
    if not allow_pipes:
        slop_counts["pipe (|)"] = joined_visible.count("|")
    slop_counts["middle_dot (·)"] = joined_visible.count("·")
    for term in extra_banned:
        slop_counts[f"banned({term})"] = len(
            re.findall(re.escape(term), joined_visible, re.IGNORECASE)
        )

    for k, v in slop_counts.items():
        if v > 0:
            errors.append(
                f"Slop gate hit: {k} = {v} occurrence(s) in visible slide text."
            )
    print("  Visible text slop counts:", slop_counts)

    # Framed SVG maps using preserveAspectRatio="xMidYMid meet" risk flat letterbox color strips
    map_blocks = re.findall(r'<div class="map-frame[^"]*"[\s\S]*?<svg\b([^>]*)>', html)
    meet_maps = [
        attrs
        for attrs in map_blocks
        if re.search(r'preserveAspectRatio="[^"]*meet"', attrs)
    ]
    if meet_maps:
        warnings.append(
            f"{len(meet_maps)} framed map SVG(s) use preserveAspectRatio='...meet' (risk of visible letterbox color strips; match viewBox ratio & use 'xMidYMid slice')."
        )
        print(f"  [WARN] Framed map SVGs using 'meet': {len(meet_maps)}")
    elif map_blocks:
        print(
            f"  Framed map SVGs checked ({len(map_blocks)}): 0 'meet' letterbox hazards"
        )

    # Unused SVG <defs> IDs
    defs_ids = re.findall(
        r'<(?:marker|linearGradient|radialGradient|pattern|mask|clipPath)\s+id="([^"]+)"',
        html,
    )
    unused_defs = [
        did
        for did in defs_ids
        if len(re.findall(r"url\(#" + re.escape(did) + r"\)", html)) == 0
    ]
    if unused_defs:
        warnings.append(f"Unused SVG <defs> IDs: {unused_defs}")
        print(f"  [WARN] Unused SVG defs: {unused_defs}")
    else:
        print("  SVG <defs> IDs: 0 unused")

    # Unwanted leftover/gimmick identifiers
    dead_hits = sorted(
        set(
            re.findall(
                r"\b(?:screen-mask|toggleMotion|applyMask|qa-tip|redact-box)\b", html
            )
        )
    )
    if dead_hits:
        warnings.append(f"Leftover unwanted/gimmick identifiers detected: {dead_hits}")
        print(f"  [WARN] Unwanted/dead identifiers: {dead_hits}")
    else:
        print("  Dead/gimmick identifiers: 0")

    # Duplicate attributes on opening tags (excluding <script> and <style>)
    markup_only = re.sub(r"<script[\s\S]*?</script>", "", html, flags=re.IGNORECASE)
    markup_only = re.sub(
        r"<style[\s\S]*?</style>", "", markup_only, flags=re.IGNORECASE
    )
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
        warnings.append(
            "CSS `text-box: trim*` detected — verify serif ascenders (f, h, l) are not clipped in Chromium."
        )

    # SVG <mask maskUnits="userSpaceOnUse"> must declare explicit x, y, width, height (else non-zero viewBoxes clip mid-canvas)
    unbounded_masks: list[str] = []
    for m in re.finditer(r"<mask\b([^>]*)>", markup_only, re.IGNORECASE):
        attrs_str = m.group(1)
        if re.search(r'maskUnits\s*=\s*"userSpaceOnUse"', attrs_str, re.IGNORECASE):
            missing = [
                a
                for a in ("x", "y", "width", "height")
                if not re.search(rf"\b{a}\s*=", attrs_str, re.IGNORECASE)
            ]
            if missing:
                mid_m = re.search(r'id="([^"]+)"', attrs_str)
                unbounded_masks.append(
                    f"{mid_m.group(1) if mid_m else 'unnamed'}(missing {','.join(missing)})"
                )
    if unbounded_masks:
        errors.append(
            f"SVG <mask maskUnits='userSpaceOnUse'> missing explicit x/y/width/height bounds ({unbounded_masks}) — clips lines on non-zero viewBox maps in Chrome/PDFium."
        )
    else:
        print("  SVG mask bounds (userSpaceOnUse): OK")

    # Inspect ALL <style> blocks with CSS comments stripped
    style_css = extract_style_css(html)
    print_css = extract_media_print_css(style_css)

    # SVG mask="url(#...)" should be stripped in @media print to prevent blurry Quartz/Preview pattern rasters & PDF bloat
    uses_svg_mask = bool(re.search(r'\bmask\s*=\s*"url\(#', markup_only, re.IGNORECASE))
    if uses_svg_mask:
        if not re.search(r"\bmask\s*:\s*none\b", print_css, re.IGNORECASE):
            has_pattern = bool(re.search(r"<pattern\b", markup_only, re.IGNORECASE))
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

    # SVG text halo strokes (paint-order: stroke / stroke on <text>/<tspan>) must be stripped in @media print
    # to avoid Chrome emitting dilated /Type3 fonts that corrupt in PDF.js (Firefox, Google Drive, Notion).
    uses_svg_text_stroke = bool(
        re.search(r"\bpaint-order\s*:\s*[^;{}]*\bstroke\b", style_css, re.IGNORECASE)
    )
    if not uses_svg_text_stroke:
        for tm in re.finditer(r"<(?:text|tspan)\b([^>]*)>", markup_only, re.IGNORECASE):
            tattrs = tm.group(1)
            if re.search(
                r'\bdata-print-stroke\s*=\s*["\']1["\']', tattrs, re.IGNORECASE
            ):
                continue
            sm = re.search(r'\bstroke\s*=\s*["\']([^"\']+)["\']', tattrs, re.IGNORECASE)
            if sm and sm.group(1).strip().lower() not in ("none", "transparent"):
                uses_svg_text_stroke = True
                break
            st_m = re.search(
                r'\bstyle\s*=\s*["\']([^"\']+)["\']', tattrs, re.IGNORECASE
            )
            if st_m and (
                re.search(
                    r"\bpaint-order\s*:\s*[^;]*\bstroke\b", st_m.group(1), re.IGNORECASE
                )
                or re.search(
                    r"(?<![-\w])stroke\s*:\s*(?!none\b|transparent\b)[^;\s]+",
                    st_m.group(1),
                    re.IGNORECASE,
                )
            ):
                uses_svg_text_stroke = True
                break
    if uses_svg_text_stroke:
        if not re.search(r"\bstroke\s*:\s*none\b", print_css, re.IGNORECASE):
            errors.append(
                "SVG text stroke / `paint-order: stroke` used without disabling `stroke: none !important` in @media print "
                "(causes Chrome to emit dilated /Type3 halo fonts that render as dark blobs in PDF.js / Firefox / Drive / Notion)."
            )
        else:
            print("  Print SVG text halo strip (@media print): OK")

    # Reduced-motion accessibility invariant
    uses_motion = bool(
        re.search(
            r"@(?:-webkit-)?keyframes\b|(?<![-\w])(?:animation|transition)(?:-[a-z-]+)?\s*:",
            style_css,
            re.IGNORECASE,
        )
    )
    if uses_motion and not re.search(
        r"\bprefers-reduced-motion\b", style_css, re.IGNORECASE
    ):
        warnings.append(
            "CSS uses @keyframes/animation/transition without referencing `prefers-reduced-motion`."
        )
        print("  [WARN] Motion CSS missing `prefers-reduced-motion` guard")
    elif uses_motion:
        print("  Reduced-motion guard (prefers-reduced-motion): OK")

    # HARD GATE: macOS Apple Silicon Chromium/Brave Metal GPU tile bug on animated clip-path slide transitions
    if re.search(r"will-change\s*:[^;{}]*clip-path", style_css, re.IGNORECASE):
        errors.append(
            "CSS `will-change: ... clip-path` detected — triggers 512x256 GPU tile glitches on macOS Chromium/Brave Metal; use pure `transform` + `opacity` slide transitions."
        )
    bad_kf = [
        name
        for name, kf_body in extract_keyframes_blocks(style_css)
        if re.search(
            r"clip-path\s*:\s*(?:inset\([^;{}]*--bleed|circle\()",
            kf_body,
            re.IGNORECASE,
        )
    ]
    if bad_kf:
        errors.append(
            f"Slide transition @keyframes using bleed/circle clip-path ({bad_kf}) — causes macOS Metal GPU tile artifacts; replace with pure GPU `translate3d`/`scale` + `opacity`."
        )
    else:
        print("  Metal GPU transition safety (zero slide clip-path): OK")

    # CSS Cascade 5: !important inside @layer theme/slide overrides unlayered @media print !important
    layered_important: list[str] = []
    for layer_m, layer_body in extract_balanced_blocks(
        style_css, re.compile(r"@layer\s+(?:theme|slide)\s*\{", re.IGNORECASE)
    ):
        hits = len(re.findall(r"!\s*important\b", layer_body, re.IGNORECASE))
        if hits:
            layer_name = layer_m.group(0).split()[1].rstrip("{").lower()
            layered_important.append(f"@layer {layer_name} ({hits})")
    if layered_important:
        warnings.append(
            f"`!important` inside {', '.join(layered_important)} — under CSS Cascade 5, "
            "layered `!important` overrides unlayered `@media print` `!important` rules."
        )
        print(f"  [WARN] Layered !important: {', '.join(layered_important)}")

    # Hardcoded numeric slide-index calls in inline JS
    idx_hits: list[str] = []
    for _, js_body in iter_inline_js_scripts(html):
        idx_hits.extend(m.group(0) for m in _HARDCODED_SLIDE_IDX_RE.finditer(js_body))
    if idx_hits:
        sample = ", ".join(list(dict.fromkeys(idx_hits))[:5])
        warnings.append(
            f"Hardcoded numeric slide-index call(s) in inline JS ({len(idx_hits)} hit(s): {sample}) — key by `data-slide-id` instead."
        )
        print(f"  [WARN] Hardcoded slide-index JS hits: {len(idx_hits)} ({sample})")
    else:
        print("  Hardcoded slide-index JS calls: 0")

    # Generic auto-discovered WCAG 2.1 + APCA-W3 contrast check
    pairs = discover_contrast_pairs(html)
    if pairs:
        print("\n=== 3. WCAG & APCA CONTRAST CHECK (auto-discovered :root tokens) ===")
        for fk, fraw, bk, braw in pairs:
            fg_rgba = parse_css_color(fraw)
            bg_rgba = parse_css_color(braw)
            if fg_rgba is None or bg_rgba is None:
                continue
            bg_rgb: RGB = (bg_rgba[0], bg_rgba[1], bg_rgba[2])
            fg_rgb = composite_over(fg_rgba, bg_rgb)
            ratio = contrast_ratio_rgb(fg_rgb, bg_rgb)
            lc = apca_contrast(fg_rgb, bg_rgb)
            wcag_ok = ratio >= 4.5
            apca_ok = abs(lc) >= 60.0
            if wcag_ok and apca_ok:
                status = "PASS"
            else:
                reasons = []
                if not wcag_ok:
                    reasons.append("WCAG<4.5")
                if not apca_ok:
                    reasons.append("|Lc|<60")
                status = f"FAIL ({', '.join(reasons)})"
            print(
                f"  {fk:16s} ({fraw}) on {bk:14s} ({braw}): "
                f"{ratio:5.2f}:1 | APCA Lc {lc:+6.1f} [{status}]"
            )
            if not (wcag_ok and apca_ok):
                warnings.append(
                    f"Contrast FAIL ({ratio:.2f}:1, APCA Lc {lc:+.1f}): {fk} on {bk}"
                )

    return slide_count, errors, warnings


def check_javascript(html: str, out_dir: Path) -> list[str]:
    errors: list[str] = []
    node = shutil.which("node")
    if not node:
        print("\n=== 4. JS SYNTAX CHECK ===\n  [SKIP] `node` not installed.")
        return errors

    print("\n=== 4. JS SYNTAX CHECK (node --check) ===")
    scripts = iter_inline_js_scripts(html)
    if not scripts:
        print("  No inline JS <script> blocks found.")
        return errors

    for idx, (script_type, js) in enumerate(scripts, 1):
        if not js.strip():
            continue
        is_module = script_type == "module"
        label = (
            f"Outer <script type='module'> #{idx}"
            if is_module
            else f"Outer <script> #{idx}"
        )
        if is_module:
            res = subprocess.run(
                [node, "--input-type=module", "--check"],
                input=js,
                check=False,
                capture_output=True,
                text=True,
            )
        else:
            js_path = out_dir / f"_check_outer_{idx}.js"
            js_path.write_text(js, encoding="utf-8")
            res = subprocess.run(
                [node, "--check", str(js_path)],
                check=False,
                capture_output=True,
                text=True,
            )
        if res.returncode != 0:
            errors.append(f"{label} JS syntax error:\n{res.stderr.strip()}")
        else:
            print(f"  {label}: OK")

        inner_m = re.search(r"<script>([\s\S]*?)<\\/script>", js)
        if inner_m:
            raw_inner = inner_m.group(1)
            sanitized = re.sub(r"\$\{[^}]+\}", "0", raw_inner).replace("\\\\", "\\")
            inner_path = out_dir / f"_check_presenter_{idx}.js"
            inner_path.write_text(sanitized, encoding="utf-8")
            res_in = subprocess.run(
                [node, "--check", str(inner_path)],
                check=False,
                capture_output=True,
                text=True,
            )
            if res_in.returncode != 0:
                errors.append(
                    f"Inner Presenter <script> #{idx} JS syntax error:\n{res_in.stderr.strip()}"
                )
            else:
                print(f"  Inner Presenter <script> #{idx}: OK")

        opt_d_m = re.search(
            r'const\s+__WOW_PRESENTER_JS__\s*=\s*("(?:\\.|[^"\\])*")',
            js,
        )
        if opt_d_m:
            raw_json_str = opt_d_m.group(1).replace("<\\/", "</")
            try:
                presenter_js = json.loads(raw_json_str)
            except json.JSONDecodeError as exc:
                errors.append(
                    f"Option-D Presenter JS string #{idx} JSON decode error: {exc}"
                )
            else:
                if isinstance(presenter_js, str) and presenter_js.strip():
                    opt_d_path = out_dir / f"_check_wow_presenter_{idx}.js"
                    opt_d_path.write_text(presenter_js, encoding="utf-8")
                    res_d = subprocess.run(
                        [node, "--check", str(opt_d_path)],
                        check=False,
                        capture_output=True,
                        text=True,
                    )
                    if res_d.returncode != 0:
                        errors.append(
                            f"Option-D Presenter JS #{idx} syntax error:\n{res_d.stderr.strip()}"
                        )
                    else:
                        print(f"  Option-D Presenter JS #{idx}: OK")

    return errors


def export_pdf_and_render(
    html_path: Path,
    pdf_path: Path,
    out_dir: Path,
    expected_slides: int,
    skip_live: bool,
    skip_cross_pdf: bool,
    skip_quartz: bool = False,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    chrome = find_chrome()
    if not chrome:
        errors.append("Headless Chrome/Chromium/Brave/Edge not found for PDF export.")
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
        res = subprocess.run(cmd, check=False, capture_output=True, text=True)
        if res.returncode != 0 or not pdf_path.exists():
            errors.append(f"Chrome PDF export failed:\n{res.stderr.strip()}")
            return errors, warnings

    print(f"  Exported PDF: {pdf_path} ({pdf_path.stat().st_size / 1024:.1f} KB)")

    png_dir = out_dir / "pdf_pngs"
    quartz_rendered = False
    swift = (
        shutil.which("swift")
        if (not skip_quartz and sys.platform == "darwin")
        else None
    )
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
    do {{
        try png.write(to: URL(fileURLWithPath: fname))
    }} catch {{
        fputs("Failed to write \\(fname): \\(error)\\n", stderr)
        exit(3)
    }}
}}
if !badPages.isEmpty {{
    print("BAD_SIZES=" + badPages.joined(separator: ","))
}}
"""
        res_sw = subprocess.run(
            [swift, "-e", swift_code], check=False, capture_output=True, text=True
        )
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
            print(
                f"  Rendered true Quartz PNGs: {png_dir}/p01.png .. p{expected_slides:02d}.png"
            )

    need_fallback = not quartz_rendered
    do_cross_audit = not skip_cross_pdf
    if need_fallback or do_cross_audit:
        uv_bin = shutil.which("uv")
        if uv_bin:
            if need_fallback:
                png_dir.mkdir(parents=True, exist_ok=True)
            qdiff_dir = out_dir / "pdf_qdiff"
            need_qdiff = quartz_rendered and do_cross_audit
            cross_script = f"""
import json, pathlib
from pypdf import PdfReader
import pypdfium2 as pdfium
from PIL import Image
{"import numpy as np" if need_qdiff else ""}

pdf_path = pathlib.Path({str(pdf_path.resolve())!r})
png_dir = pathlib.Path({str(png_dir.resolve())!r})
qdiff_dir = pathlib.Path({str(qdiff_dir.resolve())!r})
quartz_ok = {quartz_rendered!r}
do_cross = {do_cross_audit!r}

reader = PdfReader(str(pdf_path))
doc = pdfium.PdfDocument(str(pdf_path))
raster_errors = [0]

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
            try:
                imgs.append((int(obj.get("/Width") or 0), int(obj.get("/Height") or 0)))
            except (KeyError, TypeError, ValueError, AttributeError):
                raster_errors[0] += 1
        for k, v in obj.items():
            if k == "/Parent":
                continue
            try:
                resolved = v.get_object() if hasattr(v, "get_object") else v
            except (KeyError, TypeError, ValueError, AttributeError):
                raster_errors[0] += 1
                continue
            imgs.extend(find_images(resolved, seen))
    return imgs

def find_type3_fonts(obj, seen=None):
    if seen is None:
        seen = set()
    count = 0
    if hasattr(obj, "indirect_reference") and obj.indirect_reference:
        oid = obj.indirect_reference.idnum
        if oid in seen:
            return 0
        seen.add(oid)
    if isinstance(obj, dict):
        if obj.get("/Subtype") == "/Type3":
            count += 1
        for k, v in obj.items():
            if k == "/Parent":
                continue
            try:
                resolved = v.get_object() if hasattr(v, "get_object") else v
            except (KeyError, TypeError, ValueError, AttributeError):
                raster_errors[0] += 1
                continue
            count += find_type3_fonts(resolved, seen)
    return count

bad_sizes = []
report = []
for i, page in enumerate(reader.pages):
    pno = i + 1
    if not quartz_ok:
        box = page.mediabox
        w = abs(float(box.width))
        h = abs(float(box.height))
        if abs(w - 1440) > 2 or abs(h - 810) > 2:
            bad_sizes.append(f"p{{pno:02d}}({{w:.1f}}x{{h:.1f}})")
        im_p = doc[i].render(scale=1.0).to_pil().convert("RGB")
        im_p.save(png_dir / f"p{{pno:02d}}.png")

    resources = page.get("/Resources", {{}})
    rasters = len(find_images(resources)) if do_cross else None
    type3_fonts = find_type3_fonts(resources) if do_cross else None
    qp_pct = None
    qp_diff_path = None
    if quartz_ok and do_cross:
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
    report.append({{"page": pno, "rasters": rasters, "type3_fonts": type3_fonts, "qp_pct": qp_pct, "qp_diff": qp_diff_path}})

doc.close()
payload = {{
    "page_count": len(reader.pages),
    "bad_sizes": bad_sizes,
    "pages": report,
    "raster_errors": raster_errors[0],
}}
print("CROSS_PDF_JSON=" + json.dumps(payload))
"""
            uv_cmd = [
                uv_bin,
                "run",
                "--no-project",
                "--with",
                "pypdf",
                "--with",
                "pypdfium2",
                "--with",
                "pillow",
            ]
            if need_qdiff:
                uv_cmd.extend(["--with", "numpy"])
            uv_cmd.extend(["python", "-B", "-c", cross_script])
            res_x = subprocess.run(uv_cmd, check=False, capture_output=True, text=True)
            m_json = re.search(r"CROSS_PDF_JSON=(\{.*\})", res_x.stdout)
            if res_x.returncode == 0 and m_json:
                payload = json.loads(m_json.group(1))
                rows = payload["pages"]
                if need_fallback:
                    page_count = int(payload["page_count"])
                    bad_sizes = payload["bad_sizes"]
                    summary_parts = [f"PDF_PAGES={page_count}"]
                    if bad_sizes:
                        summary_parts.append("BAD_SIZES=" + ",".join(bad_sizes))
                    print("  " + " | ".join(summary_parts) + " (pypdf/PDFium)")
                    if page_count != expected_slides:
                        errors.append(
                            f"PDF page count mismatch: got {page_count} pages, expected {expected_slides} slides."
                        )
                    if bad_sizes:
                        errors.append(
                            f"Non-16:9 PDF page size detected: {', '.join(bad_sizes)}"
                        )
                    if page_count > 0:
                        print(
                            f"  Rendered PDFium PNGs: {png_dir}/p01.png .. p{page_count:02d}.png"
                        )
                if do_cross_audit:
                    raster_vals = [
                        r["rasters"] for r in rows if r["rasters"] is not None
                    ]
                    max_rasters = max(raster_vals, default=0)
                    type3_vals = [
                        r["type3_fonts"]
                        for r in rows
                        if r.get("type3_fonts") is not None
                    ]
                    max_type3 = max(type3_vals, default=0)
                    qp_vals = [r["qp_pct"] for r in rows if r["qp_pct"] is not None]
                    if need_qdiff:
                        max_qp = max(qp_vals, default=0.0)
                        print(
                            f"  Cross-engine PDF audit (Quartz vs PDFium + pypdf): max Q-P diff(>45)={max_qp:.2f}%, max raster XObjects/page={max_rasters}, max /Type3 fonts/page={max_type3}"
                        )
                    else:
                        print(
                            f"  PDF vector/raster audit (pypdf): max raster XObjects/page={max_rasters}, max /Type3 fonts/page={max_type3}"
                        )
                    for r in rows:
                        if r["rasters"] is not None and r["rasters"] >= 12:
                            warnings.append(
                                f"PDF P{r['page']:02d}: {r['rasters']} rasterized /Image XObjects (check angled CSS gradients or SVG masks breaking pure vector PDF)."
                            )
                        if r.get("type3_fonts") and r["type3_fonts"] > 0:
                            warnings.append(
                                f"PDF P{r['page']:02d}: {r['type3_fonts']} /Type3 font(s) detected (check SVG text strokes / `paint-order: stroke` or macOS `system-ui` variable fonts; dilated /Type3 halo fonts risk blob rendering in PDF.js / Firefox / Google Drive / Notion)."
                            )
                        if r["qp_diff"]:
                            warnings.append(
                                f"PDF P{r['page']:02d}: Quartz vs PDFium divergence {r['qp_pct']:.2f}% (>0.50%) — inspect {r['qp_diff']}."
                            )
                    if payload.get("raster_errors", 0) > 0:
                        warnings.append(
                            f"PDF raster audit skipped {payload['raster_errors']} unreadable object reference(s)."
                        )
            elif need_fallback:
                detail = res_x.stderr.strip()
                suffix = f": {detail}" if detail else ""
                warnings.append(
                    f"PDF verification/render fallback failed (pypdf/pypdfium2 unavailable or errored){suffix}"
                )
                print(
                    "  [WARN] PDF fallback verification unavailable (pypdf/pypdfium2 not resolved)."
                )
            else:
                print(
                    "  [SKIP] Cross-engine Quartz vs PDFium audit unavailable (pypdf/pypdfium2 not resolved)."
                )
        elif need_fallback:
            warnings.append(
                "PDF page count, 16:9 dimensions, and PNG renders were not verified (neither Swift/Quartz nor `uv` is available)."
            )
            print(
                "  [WARN] Cannot verify PDF: neither Swift/Quartz nor `uv` is available."
            )

    if not skip_live:
        live_dir = out_dir / "live_pngs"
        live_dir.mkdir(parents=True, exist_ok=True)
        for label, size in [("s01_ultrawide", "1680,840"), ("s01_1610", "1440,900")]:
            shot = live_dir / f"{label}.png"
            with tempfile.TemporaryDirectory(prefix="slides-live-") as user_data:
                res_live = subprocess.run(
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
                    check=False,
                    capture_output=True,
                    text=True,
                )
            if res_live.returncode != 0 or not shot.exists():
                detail = res_live.stderr.strip()
                suffix = f" ({detail})" if detail else ""
                warnings.append(
                    f"Live viewport screenshot failed ({label}, {size}, exit {res_live.returncode}){suffix}."
                )
                print(f"  [WARN] Live viewport screenshot failed ({label}, {size})")
            else:
                print(f"  Live viewport check ({size}): {shot}")

    return errors, warnings


def main() -> None:
    parser = argparse.ArgumentParser(
        description="QA gate & 16:9 PDF exporter for /make-wow-slides"
    )
    parser.add_argument(
        "--html", required=True, help="Path to built standalone HTML presentation"
    )
    parser.add_argument(
        "--pdf", help="Output path for 16:9 vector PDF (defaults to <html_stem>.pdf)"
    )
    parser.add_argument(
        "--speech", help="Optional path to speech_data.json for step & WPM parity"
    )
    parser.add_argument(
        "--out-dir", required=True, help="Scratch directory for QA artifacts & PNGs"
    )
    parser.add_argument(
        "--max-mb",
        type=float,
        default=5.0,
        help="Shareable HTML weight warning threshold in MB",
    )
    parser.add_argument(
        "--ban", action="append", default=[], help="Extra case-insensitive banned words"
    )
    parser.add_argument(
        "--allow-pipes",
        action="store_true",
        help="Skip pipe (|) check in anti-slop gate",
    )
    parser.add_argument(
        "--skip-pdf", action="store_true", help="Run static/JS audits only"
    )
    parser.add_argument(
        "--skip-live", action="store_true", help="Skip live ultrawide/16:10 screenshots"
    )
    parser.add_argument(
        "--skip-cross-pdf",
        action="store_true",
        help="Skip Quartz vs PDFium diff & PDF raster audit (still runs pypdf/PDFium fallback when Quartz is skipped)",
    )
    parser.add_argument(
        "--skip-quartz",
        action="store_true",
        help="Skip macOS Swift/Quartz PDF renderer and use pypdf/pypdfium2 fallback",
    )
    args = parser.parse_args()

    html_path = Path(args.html).resolve()
    if not html_path.exists():
        print(f"ERROR: HTML file not found: {html_path}", file=sys.stderr)
        sys.exit(1)

    html = html_path.read_text(encoding="utf-8")
    size_bytes = html_path.stat().st_size

    speech: list[dict] | None = None
    speech_warnings: list[str] = []
    total_slot_sec: int | None = None
    if args.speech:
        speech_path = Path(args.speech).resolve()
        if not speech_path.exists():
            print(f"ERROR: speech JSON not found: {speech_path}", file=sys.stderr)
            sys.exit(1)
        raw_speech = json.loads(speech_path.read_text(encoding="utf-8"))
        if isinstance(raw_speech, list):
            speech = raw_speech
        elif isinstance(raw_speech, dict):
            slot_val = raw_speech.get("totalSlotSec")
            if isinstance(slot_val, (int, float)) and not isinstance(slot_val, bool):
                total_slot_sec = int(slot_val)
            slides_val = raw_speech.get("slides")
            if isinstance(slides_val, list):
                speech = slides_val
            else:
                by_id = (
                    slides_val
                    if isinstance(slides_val, dict)
                    else {
                        k: v
                        for k, v in raw_speech.items()
                        if k != "totalSlotSec" or isinstance(v, dict)
                    }
                )
                sections = extract_sections(html)
                html_ids: list[str] = []
                aligned: list[dict] = []
                missing_ids: list[str] = []
                for idx, (attrs, _) in enumerate(sections, 1):
                    sid = attrs.get("data-slide-id", "").strip()
                    if sid:
                        html_ids.append(sid)
                    entry = by_id.get(sid) if sid else None
                    if isinstance(entry, dict):
                        aligned.append(entry)
                    else:
                        missing_ids.append(sid or f"S{idx:02d}")
                        steps_raw = attrs.get("data-steps", "").strip()
                        aligned.append(
                            {
                                "id": sid or f"slide-{idx:02d}",
                                "clicks": int(steps_raw) if steps_raw.isdigit() else 0,
                                "durationSec": 45,
                                "paragraphs": [],
                            }
                        )
                unknown_ids = [k for k in by_id if k not in set(html_ids)]
                if missing_ids:
                    speech_warnings.append(
                        f"Speech JSON missing entry for slide(s): {', '.join(missing_ids)}."
                    )
                if unknown_ids:
                    speech_warnings.append(
                        f"Speech JSON contains unknown slide ID(s): {', '.join(unknown_ids)}."
                    )
                speech = aligned
        else:
            print("ERROR: speech JSON must be a list or an object.", file=sys.stderr)
            sys.exit(1)

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    pdf_path = Path(args.pdf).resolve() if args.pdf else html_path.with_suffix(".pdf")

    print(f"Auditing {html_path.name} ({size_bytes / 1024:.1f} KB)")

    slide_count, errors, warnings = audit_html(
        html,
        size_bytes,
        args.max_mb,
        args.ban,
        speech,
        allow_pipes=args.allow_pipes,
        total_slot_sec=total_slot_sec,
    )
    warnings = speech_warnings + warnings
    errors.extend(check_javascript(html, out_dir))
    if not args.skip_pdf and slide_count > 0:
        pdf_errs, pdf_warns = export_pdf_and_render(
            html_path,
            pdf_path,
            out_dir,
            slide_count,
            args.skip_live,
            args.skip_cross_pdf,
            skip_quartz=args.skip_quartz,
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
