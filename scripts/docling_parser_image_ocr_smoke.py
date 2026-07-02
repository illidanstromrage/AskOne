#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import subprocess
import time
import urllib.request
from pathlib import Path
from typing import Any


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def run_docker_exec(container: str, *args: str, timeout: int = 60) -> str:
    result = subprocess.run(
        ["docker", "exec", container, *args],
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"docker exec failed: returncode={result.returncode}\n"
            f"stdout={result.stdout}\nstderr={result.stderr}"
        )
    return result.stdout


def request_json(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    token: str | None = None,
    timeout: float = 10,
) -> tuple[int, dict[str, Any]]:
    headers = {"content-type": "application/json"}
    if token:
        headers["x-askone-internal-token"] = token
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    with OPENER.open(request, timeout=timeout) as response:
        return int(response.status), json.loads(response.read().decode("utf-8") or "{}")


def create_image_artifact(container: str) -> dict[str, Any]:
    code = """
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path('/data/askone-registered-artifacts')
artifact_id = 'art_docling_image_ocr_smoke'
storage_key = (
    'projects/23/users/user-image/sessions/session-image/'
    'executions/e-image/upload/image-ocr-smoke.png'
)
target = root / storage_key
target.parent.mkdir(parents=True, exist_ok=True)
image = Image.new('RGB', (900, 260), 'white')
draw = ImageDraw.Draw(image)
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 44)
except Exception:
    font = ImageFont.load_default()
draw.text((40, 48), 'AskOne image OCR smoke', fill='black', font=font)
draw.text((40, 126), 'Upload Attachment Menu', fill='black', font=font)
image.save(target)
print(json.dumps({
    'artifactId': artifact_id,
    'filename': 'image-ocr-smoke.png',
    'mimeType': 'image/png',
    'size': target.stat().st_size,
    'storageKey': storage_key,
    'projectId': 23,
    'userId': 'user-image',
    'userEmail': 'user-image@example.com',
    'sessionId': 'session-image',
    'executionId': 'e-image',
    'messageId': 'message-image',
    'parseResultStorageKey': (
        'projects/23/users/user-image/sessions/session-image/'
        'executions/e-image/artifacts/art_docling_image_ocr_smoke.json'
    ),
}, ensure_ascii=False))
"""
    return json.loads(run_docker_exec(container, "python", "-c", code, timeout=60))


def read_result(container: str, parse_result_storage_key: str) -> dict[str, Any] | None:
    code = (
        "import json; "
        "from pathlib import Path; "
        f"p=Path('/data/askone-registered-artifacts/.askone-parse/{parse_result_storage_key}'); "
        "print(p.read_text(encoding='utf-8') if p.exists() else '')"
    )
    output = run_docker_exec(container, "python", "-c", code, timeout=30)
    if not output.strip():
        return None
    return json.loads(output)


def wait_result(container: str, parse_result_storage_key: str, timeout: float) -> dict[str, Any]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        result = read_result(container, parse_result_storage_key)
        if result and result.get("status") in {"FINISHED", "FAILED"}:
            return result
        time.sleep(1)
    raise RuntimeError("image OCR parse result timed out")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:3400")
    parser.add_argument("--container", default="wren-askdata-docling-parser-1")
    parser.add_argument("--token", default="dev-internal-token-change-me")
    parser.add_argument("--timeout", type=float, default=120)
    args = parser.parse_args()

    artifact = create_image_artifact(args.container)
    status, body = request_json(
        "POST",
        f"{args.base_url}/parse",
        artifact,
        token=args.token,
        timeout=15,
    )
    if status != 202:
        raise AssertionError(f"parse request failed: {status} {body}")

    result = wait_result(args.container, artifact["parseResultStorageKey"], args.timeout)
    markdown = result.get("markdown") or ""
    if result.get("status") != "FINISHED":
        raise AssertionError(f"expected FINISHED: {result}")
    if "AskOne" not in markdown or "Upload" not in markdown:
        raise AssertionError(f"expected OCR text in markdown: {markdown[:1000]}")

    print(
        json.dumps(
            {
                "ok": True,
                "artifactId": artifact["artifactId"],
                "status": result.get("status"),
                "imageOcr": result.get("imageOcr"),
                "markdownPreview": markdown[:200],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
