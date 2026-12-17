#!/usr/bin/env python3
"""Unpack a compiled, self-contained /make-wow-slides HTML deck into modular source files.

Reverses ``compile_deck.py`` output into:
- ``deck.json`` and (when present) ``speech.json`` from ``<!-- @wow:meta {...} -->``
- ``tokens.css`` and ``theme.css`` (when non-empty)
- ``slides/<id>.html``, plus ``slides/<id>.css`` (outer ``@scope`` stripped) and
  ``slides/<id>.js`` (outer ``(() => { ... })();`` stripped)
- ``assets/...`` files decoded from stamped ``data-wow-asset`` attributes and
  ``/* @wow:asset ... */`` CSS comments (with strict path-traversal protection)
- any inlined ``vendor-js`` bundles

Also exports ``unpack_html()``, ``safe_resolve_under()``, and ``validate_slide_id()``
for reuse by ``compile_deck.py``.
"""

from __future__ import annotations

import argparse
import base64
import html as html_lib
import json
import re
import sys
from pathlib import Path
from typing import Any

SLIDE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")

META_COMMENT_RE = re.compile(r"<!--\s*@wow:meta\s+(\{[\s\S]*?\})\s*-->")

TOKENS_BLOCK_RE = re.compile(
    r"/\*\s*@wow:begin\s+tokens\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+tokens\s*\*/"
)
OFFLINE_FONTS_BLOCK_RE = re.compile(
    r"/\*\s*@wow:begin\s+offline-fonts\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+offline-fonts\s*\*/"
)
THEME_BLOCK_RE = re.compile(
    r"/\*\s*@wow:begin\s+theme\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+theme\s*\*/"
)
SLIDE_HTML_BLOCK_RE = re.compile(
    r'<!--\s*@wow:begin\s+slide\s+id="([^"]+)"\s*-->\r?\n?([\s\S]*?)\r?\n?<!--\s*@wow:end\s+slide\s*-->'
)
SLIDE_CSS_BLOCK_RE = re.compile(
    r'/\*\s*@wow:begin\s+slide-css\s+id="([^"]+)"\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+slide-css\s*\*/'
)
SLIDE_JS_BLOCK_RE = re.compile(
    r'/\*\s*@wow:begin\s+slide-js\s+id="([^"]+)"\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+slide-js\s*\*/'
)
VENDOR_JS_BLOCK_RE = re.compile(
    r'/\*\s*@wow:begin\s+vendor-js\s+name="([^"]+)"\s*\*/\r?\n?([\s\S]*?)\r?\n?/\*\s*@wow:end\s+vendor-js\s*\*/'
)

CSS_STAMPED_ASSET_RE = re.compile(
    r"""/\*\s*@wow:asset\s+(.+?)\s*\*/\s*url\(\s*(?:"(data:[^"]+)"|'(data:[^']+)'|(data:[^)'"\s]+))\s*\)""",
    re.IGNORECASE,
)
HTML_TAG_OR_COMMENT_RE = re.compile(
    r"""<!--[\s\S]*?-->|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?)(\s*/?)>"""
)
DATA_WOW_ASSET_ATTR_RE = re.compile(
    r"""\s+data-wow-asset\s*=\s*(["'])(.*?)\1""", re.IGNORECASE | re.DOTALL
)
HTML_DATA_URI_ATTR_RE = re.compile(
    r"""(\b(?:src|href|xlink:href)\s*=\s*)(["'])(data:[^"']+)\2""",
    re.IGNORECASE | re.DOTALL,
)
DATA_URI_B64_RE = re.compile(
    r"^data:[^,;]*(?:;[^,;]*)*;base64,([\s\S]*)$", re.IGNORECASE
)
JS_IIFE_RE = re.compile(r"^\s*\(\(\)\s*=>\s*\{\r?\n?([\s\S]*?)\r?\n?\}\)\(\)\s*;?\s*$")


class UnpackError(Exception):
    """Raised when a compiled HTML deck cannot be cleanly unpacked."""


def validate_slide_id(slide_id: str) -> str:
    """Validate that a slide ID is safe for filenames and marker attributes."""
    if not isinstance(slide_id, str) or not SLIDE_ID_RE.match(slide_id):
        raise ValueError(
            f"Invalid slide ID {slide_id!r}: must match {SLIDE_ID_RE.pattern} "
            "(alphanumeric, '_' or '-', starting with alphanumeric)."
        )
    return slide_id


def safe_resolve_under(base_dir: Path, rel_path: str) -> Path:
    """Resolve ``rel_path`` under ``base_dir``, rejecting any traversal outside it."""
    if not rel_path or "\x00" in rel_path:
        raise ValueError(f"Invalid empty or NUL path: {rel_path!r}")
    normalized = rel_path.replace("\\", "/")
    if normalized.startswith(("/", "~")) or re.match(r"^[A-Za-z]:", normalized):
        raise ValueError(f"Path must be relative: {rel_path!r}")
    base_resolved = base_dir.resolve()
    candidate = (base_resolved / normalized).resolve()
    if candidate == base_resolved or not candidate.is_relative_to(base_resolved):
        raise ValueError(
            f"Path escapes target directory ({base_resolved}): {rel_path!r}"
        )
    return candidate


def _normalize_asset_rel(raw_rel: str) -> str:
    rel = raw_rel.strip().replace("\\", "/")
    while rel.startswith("./"):
        rel = rel[2:]
    if not rel.startswith("assets/"):
        raise UnpackError(f"Asset stamp must reside under 'assets/': {raw_rel!r}")
    return rel


def _decode_data_uri(data_uri: str) -> bytes:
    match = DATA_URI_B64_RE.match(data_uri.strip())
    if not match:
        raise UnpackError("Expected a base64-encoded data URI for stamped asset.")
    compact = re.sub(r"\s+", "", match.group(1))
    try:
        return base64.b64decode(compact, validate=True)
    except ValueError as exc:
        raise UnpackError(f"Invalid base64 payload in stamped asset: {exc}") from exc


class _AssetExtractor:
    """Tracks and extracts base64-inlined assets into ``<out_dir>/assets``."""

    def __init__(self, out_dir: Path) -> None:
        self.out_dir = out_dir
        self.assets_dir = out_dir / "assets"
        self.written: set[str] = set()

    def write(self, raw_rel: str, data_uri: str) -> str:
        rel = _normalize_asset_rel(raw_rel)
        sub_rel = rel[len("assets/") :]
        try:
            dest = safe_resolve_under(self.assets_dir, sub_rel)
        except ValueError as exc:
            raise UnpackError(str(exc)) from exc
        if rel not in self.written:
            payload = _decode_data_uri(data_uri)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(payload)
            self.written.add(rel)
        return rel

    def restore_css(self, css: str) -> str:
        def _repl(match: re.Match[str]) -> str:
            raw_rel = match.group(1)
            data_uri = match.group(2) or match.group(3) or match.group(4) or ""
            rel = self.write(raw_rel, data_uri)
            return f'url("{rel}")'

        return CSS_STAMPED_ASSET_RE.sub(_repl, css)

    def restore_html(self, markup: str) -> str:
        def _repl_tag(match: re.Match[str]) -> str:
            tag_name = match.group(1)
            if tag_name is None:
                return match.group(0)
            attrs = match.group(2) or ""
            closing = match.group(3) or ""
            stamp_m = DATA_WOW_ASSET_ATTR_RE.search(attrs)
            if not stamp_m:
                return match.group(0)
            raw_rel = html_lib.unescape(stamp_m.group(2)).strip()
            uri_m = HTML_DATA_URI_ATTR_RE.search(attrs)
            if not uri_m:
                return match.group(0)
            rel = self.write(raw_rel, uri_m.group(3))
            escaped_rel = html_lib.escape(rel, quote=True)
            updated_attrs = (
                attrs[: uri_m.start()]
                + f'{uri_m.group(1)}"{escaped_rel}"'
                + attrs[uri_m.end() :]
            )
            updated_attrs = DATA_WOW_ASSET_ATTR_RE.sub("", updated_attrs, count=1)
            return f"<{tag_name}{updated_attrs}{closing}>"

        return HTML_TAG_OR_COMMENT_RE.sub(_repl_tag, markup)


def parse_meta_comment(html_text: str) -> dict[str, Any] | None:
    """Parse ``<!-- @wow:meta {...} -->`` from compiled HTML if present."""
    match = META_COMMENT_RE.search(html_text)
    if not match:
        return None
    try:
        data = json.loads(match.group(1))
    except json.JSONDecodeError as exc:
        raise UnpackError(f"Malformed @wow:meta JSON comment: {exc}") from exc
    if not isinstance(data, dict):
        raise UnpackError("@wow:meta payload must be a JSON object.")
    return data


def _unwrap_slide_css(slide_id: str, css_body: str) -> str:
    pattern = re.compile(
        rf'^\s*@scope\s*\(\s*\[data-slide-id\s*=\s*"{re.escape(slide_id)}"\]\s*\)\s*\{{\r?\n?([\s\S]*?)\r?\n?\}}\s*$'
    )
    match = pattern.match(css_body)
    return match.group(1) if match else css_body


def _unwrap_slide_js(js_body: str) -> str:
    match = JS_IIFE_RE.match(js_body)
    return match.group(1) if match else js_body


def _write_if_nonempty(path: Path, text: str) -> bool:
    cleaned = text.strip("\r\n")
    if not cleaned.strip():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(cleaned + "\n", encoding="utf-8")
    return True


def unpack_html(
    html_text: str,
    out_dir: Path,
    *,
    overwrite: bool = False,
) -> Path:
    """Extract a compiled ``/make-wow-slides`` HTML string into ``out_dir``.

    Returns the resolved ``out_dir`` path. Raises ``FileExistsError`` if
    ``out_dir`` already contains files and ``overwrite`` is False.
    """
    target = Path(out_dir).resolve()
    if target.exists():
        if not target.is_dir():
            raise UnpackError(f"Output path exists and is not a directory: {target}")
        if any(target.iterdir()) and not overwrite:
            raise FileExistsError(
                f"Output directory is not empty: {target} (pass --overwrite to overwrite)."
            )
    target.mkdir(parents=True, exist_ok=True)

    meta = parse_meta_comment(html_text)
    if meta is None:
        raise UnpackError(
            "Missing <!-- @wow:meta {...} --> comment; input does not look like a compiled Option-D deck."
        )

    deck_data = meta.get("deck")
    if not isinstance(deck_data, dict):
        raise UnpackError("@wow:meta comment is missing a valid 'deck' object.")

    (target / "deck.json").write_text(
        json.dumps(deck_data, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    speech_data = meta.get("speech")
    if speech_data:
        (target / "speech.json").write_text(
            json.dumps(speech_data, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    extractor = _AssetExtractor(target)

    # Restore offline font binaries into assets/ without polluting tokens.css.
    fonts_m = OFFLINE_FONTS_BLOCK_RE.search(html_text)
    if fonts_m:
        extractor.restore_css(fonts_m.group(1))

    tokens_m = TOKENS_BLOCK_RE.search(html_text)
    if tokens_m:
        _write_if_nonempty(
            target / "tokens.css", extractor.restore_css(tokens_m.group(1))
        )

    theme_m = THEME_BLOCK_RE.search(html_text)
    if theme_m:
        _write_if_nonempty(
            target / "theme.css", extractor.restore_css(theme_m.group(1))
        )

    slides_dir = target / "slides"
    slides_dir.mkdir(parents=True, exist_ok=True)

    slide_count = 0
    for match in SLIDE_HTML_BLOCK_RE.finditer(html_text):
        try:
            sid = validate_slide_id(match.group(1))
        except ValueError as exc:
            raise UnpackError(str(exc)) from exc
        restored = extractor.restore_html(match.group(2))
        _write_if_nonempty(slides_dir / f"{sid}.html", restored)
        slide_count += 1

    if slide_count == 0:
        raise UnpackError(
            'No <!-- @wow:begin slide id="..." --> markers found in HTML.'
        )

    for match in SLIDE_CSS_BLOCK_RE.finditer(html_text):
        try:
            sid = validate_slide_id(match.group(1))
        except ValueError as exc:
            raise UnpackError(str(exc)) from exc
        unwrapped = _unwrap_slide_css(sid, match.group(2))
        restored = extractor.restore_css(unwrapped)
        _write_if_nonempty(slides_dir / f"{sid}.css", restored)

    for match in SLIDE_JS_BLOCK_RE.finditer(html_text):
        try:
            sid = validate_slide_id(match.group(1))
        except ValueError as exc:
            raise UnpackError(str(exc)) from exc
        unwrapped = _unwrap_slide_js(match.group(2))
        _write_if_nonempty(slides_dir / f"{sid}.js", unwrapped)

    for match in VENDOR_JS_BLOCK_RE.finditer(html_text):
        rel_name = match.group(1).strip()
        try:
            dest = safe_resolve_under(target, rel_name)
        except ValueError as exc:
            raise UnpackError(f"Unsafe vendor-js path {rel_name!r}: {exc}") from exc
        _write_if_nonempty(dest, match.group(2))

    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Unpack a compiled /make-wow-slides HTML deck into a modular source directory."
    )
    parser.add_argument(
        "--html", required=True, help="Path to compiled <Name>.html deck"
    )
    parser.add_argument(
        "--out-dir", required=True, help="Destination modular deck directory"
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Allow unpacking into a non-empty destination directory",
    )
    args = parser.parse_args(argv)

    html_path = Path(args.html).resolve()
    if not html_path.is_file():
        print(f"ERROR: HTML file not found: {html_path}", file=sys.stderr)
        return 1

    try:
        html_text = html_path.read_text(encoding="utf-8")
        out_dir = unpack_html(html_text, Path(args.out_dir), overwrite=args.overwrite)
    except (UnpackError, FileExistsError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    slides_html = (
        sorted((out_dir / "slides").glob("*.html"))
        if (out_dir / "slides").exists()
        else []
    )
    assets_files = (
        [p for p in (out_dir / "assets").rglob("*") if p.is_file()]
        if (out_dir / "assets").exists()
        else []
    )
    has_speech = (out_dir / "speech.json").is_file()
    print(
        f"Unpacked {html_path.name} -> {out_dir} "
        f"({len(slides_html)} slide(s), {len(assets_files)} asset(s), "
        f"speech={'yes' if has_speech else 'no'})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
