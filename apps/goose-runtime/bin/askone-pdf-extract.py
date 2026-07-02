#!/opt/askone-python/bin/python
"""Extract text from a PDF inside the AskOne Goose runtime."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def normalize_text(value: str) -> str:
    return "\n".join(line.rstrip() for line in value.replace("\r\n", "\n").replace("\r", "\n").splitlines()).strip()


def extract_pdf_text(path: Path, max_pages: int, max_chars: int) -> dict:
    try:
        import pypdfium2 as pdfium
    except Exception as exc:  # pragma: no cover - depends on runtime image
        return {
            "status": "ERROR",
            "parser": "pypdfium2",
            "error": f"pypdfium2 is not available: {exc}",
            "path": str(path),
        }

    if not path.exists():
        return {
            "status": "ERROR",
            "parser": "pypdfium2",
            "error": "file does not exist",
            "path": str(path),
        }

    pages = []
    total_chars = 0
    truncated = False

    try:
        pdf = pdfium.PdfDocument(str(path))
        page_count = len(pdf)
        for index in range(min(page_count, max_pages)):
            page = pdf[index]
            textpage = page.get_textpage()
            text = normalize_text(textpage.get_text_bounded())
            remaining = max_chars - total_chars
            if remaining <= 0:
                truncated = True
                break
            if len(text) > remaining:
                text = text[:remaining].rstrip()
                truncated = True
            pages.append(
                {
                    "page": index + 1,
                    "charCount": len(text),
                    "text": text,
                }
            )
            total_chars += len(text)
            if truncated:
                break
    except Exception as exc:
        return {
            "status": "ERROR",
            "parser": "pypdfium2",
            "error": str(exc),
            "path": str(path),
        }

    return {
        "status": "FINISHED",
        "parser": "pypdfium2",
        "path": str(path),
        "pageCount": page_count,
        "pagesRead": len(pages),
        "charCount": total_chars,
        "truncated": truncated or page_count > max_pages,
        "pages": pages,
    }


def format_markdown(result: dict) -> str:
    if result.get("status") != "FINISHED":
        return json.dumps(result, ensure_ascii=False, indent=2)
    header = [
        f"PDF: {Path(result.get('path', '')).name}",
        f"Parser: {result.get('parser')}",
        f"Pages: {result.get('pagesRead')}/{result.get('pageCount')}",
        f"Characters: {result.get('charCount')}",
        f"Truncated: {result.get('truncated')}",
        "",
    ]
    body = []
    for page in result.get("pages", []):
        body.extend(
            [
                f"## Page {page.get('page')}",
                page.get("text") or "[No text extracted]",
                "",
            ]
        )
    return "\n".join(header + body).strip()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf_path")
    parser.add_argument("--max-pages", type=int, default=20)
    parser.add_argument("--max-chars", type=int, default=24000)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    result = extract_pdf_text(
        Path(args.pdf_path),
        max(1, args.max_pages),
        max(1000, args.max_chars),
    )
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_markdown(result))
    return 0 if result.get("status") == "FINISHED" else 1


if __name__ == "__main__":
    sys.exit(main())
