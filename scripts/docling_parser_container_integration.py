#!/usr/bin/env python3
from __future__ import annotations

import argparse
import concurrent.futures
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def run_docker_exec(container: str, *args: str, timeout: int = 60) -> str:
    result = subprocess.run(
        ["docker", "exec", container, *args],
        check=True,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    return result.stdout


def request_json(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    token: str | None = None,
    timeout: float = 10,
) -> tuple[int, dict[str, Any]]:
    body = None
    headers = {"content-type": "application/json"}
    if token:
        headers["x-askone-internal-token"] = token
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with OPENER.open(request, timeout=timeout) as response:
            return int(response.status), json.loads(response.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        return int(exc.code), json.loads(exc.read().decode("utf-8") or "{}")


def wait_health(base_url: str, timeout: float) -> dict[str, Any]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            status, payload = request_json("GET", f"{base_url}/health", timeout=2)
            if status == 200 and payload.get("ok"):
                return payload
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError("docling parser health check timed out")


def create_artifacts(container: str, users: int, sessions_per_user: int) -> list[dict[str, Any]]:
    code = f"""
import json
from pathlib import Path
from docx import Document

root = Path('/data/askone-registered-artifacts')
artifacts = []

def pdf_escape(text):
    return text.replace('\\\\', '\\\\\\\\').replace('(', '\\\\(').replace(')', '\\\\)')

def write_pdf(path, lines):
    stream_lines = ['BT', '/F1 16 Tf', '72 740 Td']
    for idx, line in enumerate(lines):
        if idx:
            stream_lines.append('0 -24 Td')
        stream_lines.append(f'({{pdf_escape(line)}}) Tj')
    stream_lines.append('ET')
    stream = '\\n'.join(stream_lines).encode('utf-8')
    objects = [
        b'1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n',
        b'2 0 obj\\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\\nendobj\\n',
        b'3 0 obj\\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\\nendobj\\n',
        b'4 0 obj\\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\\nendobj\\n',
        b'5 0 obj\\n<< /Length ' + str(len(stream)).encode('ascii') + b' >>\\nstream\\n' + stream + b'\\nendstream\\nendobj\\n',
    ]
    data = bytearray(b'%PDF-1.4\\n')
    offsets = [0]
    for obj in objects:
        offsets.append(len(data))
        data.extend(obj)
    xref = len(data)
    data.extend(f'xref\\n0 {{len(objects) + 1}}\\n'.encode('ascii'))
    data.extend(b'0000000000 65535 f \\n')
    for offset in offsets[1:]:
        data.extend(f'{{offset:010d}} 00000 n \\n'.encode('ascii'))
    data.extend(f'trailer\\n<< /Size {{len(objects) + 1}} /Root 1 0 R >>\\nstartxref\\n{{xref}}\\n%%EOF\\n'.encode('ascii'))
    path.write_bytes(data)

for user in range(1, {users} + 1):
    for session in range(1, {sessions_per_user} + 1):
        artifact_id = f'art_docling_user{{user}}_session{{session}}'
        filename = f'{{artifact_id}}.docx'
        storage_key = f'projects/23/users/user-{{user}}/sessions/session-{{session}}/executions/e-integration/upload/{{filename}}'
        target = root / storage_key
        target.parent.mkdir(parents=True, exist_ok=True)
        doc = Document()
        doc.add_heading('AskOne Docling integration smoke', level=1)
        doc.add_paragraph(f'user-marker=user-{{user}}')
        doc.add_paragraph(f'session-marker=session-{{session}}')
        doc.add_paragraph(f'artifact-marker={{artifact_id}}')
        doc.save(target)
        artifacts.append({{
            'artifactId': artifact_id,
            'filename': filename,
            'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'size': target.stat().st_size,
            'storageKey': storage_key,
            'expectedMarkers': [f'user-marker=user-{{user}}', f'session-marker=session-{{session}}', f'artifact-marker={{artifact_id}}'],
        }})

artifact_id = 'art_docling_pdf_user1_session_pdf'
filename = f'{{artifact_id}}.pdf'
storage_key = f'projects/23/users/user-1/sessions/session-pdf/executions/e-integration/upload/{{filename}}'
target = root / storage_key
target.parent.mkdir(parents=True, exist_ok=True)
write_pdf(target, [
    'AskOne PDF integration smoke',
    'user-marker=user-1',
    'session-marker=session-pdf',
    f'artifact-marker={{artifact_id}}',
])
artifacts.append({{
    'artifactId': artifact_id,
    'filename': filename,
    'mimeType': 'application/pdf',
    'size': target.stat().st_size,
    'storageKey': storage_key,
    'expectedMarkers': ['AskOne PDF integration smoke', 'user-marker=user-1', 'session-marker=session-pdf', f'artifact-marker={{artifact_id}}'],
}})

print(json.dumps(artifacts, ensure_ascii=False))
"""
    output = run_docker_exec(container, "python", "-c", code, timeout=120)
    return json.loads(output)


def enrich_parse_scope(payload: dict[str, Any]) -> dict[str, Any]:
    parts = Path(payload["storageKey"]).parts
    def after(name: str, fallback: str) -> str:
        try:
            return parts[parts.index(name) + 1]
        except Exception:
            return fallback

    payload.setdefault("projectId", int(after("projects", "23")))
    payload.setdefault("userId", after("users", "unknown"))
    payload.setdefault("userEmail", f"{payload['userId']}@example.com")
    payload.setdefault("sessionId", after("sessions", "unknown"))
    payload.setdefault("executionId", after("executions", "unknown"))
    payload.setdefault("messageId", f"message-{payload['artifactId']}")
    payload.setdefault(
        "parseResultStorageKey",
        (
            f"projects/{payload['projectId']}/users/{payload['userId']}/"
            f"sessions/{payload['sessionId']}/executions/{payload['executionId']}/"
            f"artifacts/{payload['artifactId']}.json"
        ),
    )
    return payload


def read_result(container: str, artifact: dict[str, Any], timeout: int = 15) -> dict[str, Any] | None:
    result_key = artifact["parseResultStorageKey"]
    code = (
        "import json; "
        "from pathlib import Path; "
        f"p=Path('/data/askone-registered-artifacts/.askone-parse/{result_key}'); "
        "print(p.read_text(encoding='utf-8') if p.exists() else '')"
    )
    output = run_docker_exec(container, "python", "-c", code, timeout=timeout)
    if not output.strip():
        return None
    return json.loads(output)


def wait_result(container: str, artifact: dict[str, Any], timeout: float) -> dict[str, Any]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        result = read_result(container, artifact)
        if result and result.get("status") in {"FINISHED", "FAILED"}:
            return result
        time.sleep(1)
    raise RuntimeError(f"parse result timed out: {artifact['artifactId']}")


def post_parse(base_url: str, token: str, payload: dict[str, Any]) -> tuple[str, int, dict[str, Any]]:
    status, body = request_json("POST", f"{base_url}/parse", payload, token=token, timeout=15)
    return str(payload["artifactId"]), status, body


def normalize_markdown(markdown: str) -> str:
    return markdown.replace("\\_", "_")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:3400")
    parser.add_argument("--container", default="wren-askdata-docling-parser-1")
    parser.add_argument("--token", default="dev-internal-token-change-me")
    parser.add_argument("--users", type=int, default=2)
    parser.add_argument("--sessions-per-user", type=int, default=2)
    parser.add_argument("--timeout", type=float, default=180)
    args = parser.parse_args()

    health = wait_health(args.base_url, 30)
    artifacts = [
        enrich_parse_scope(item)
        for item in create_artifacts(args.container, args.users, args.sessions_per_user)
    ]

    invalid_status, _ = request_json(
        "POST",
        f"{args.base_url}/parse",
        {"artifactId": "art_invalid_token", "storageKey": "x"},
        token="wrong-token",
    )
    if invalid_status != 401:
        raise AssertionError(f"expected invalid token 401, got {invalid_status}")

    bad_path = {
        "artifactId": "art_docling_path_escape",
        "filename": "escape.txt",
        "mimeType": "text/plain",
        "projectId": 23,
        "userId": "bad-user",
        "userEmail": "bad-user@example.com",
        "sessionId": "bad-session",
        "executionId": "unknown",
        "messageId": "bad-message",
        "size": 1,
        "storageKey": "../escape.txt",
        "parseResultStorageKey": "projects/23/users/bad-user/sessions/bad-session/executions/unknown/artifacts/art_docling_path_escape.json",
    }

    started = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(artifacts) + 1) as pool:
        responses = list(
            pool.map(
                lambda payload: post_parse(args.base_url, args.token, payload),
                [*artifacts, bad_path],
            )
        )

    for artifact_id, status, body in responses:
        if status != 202:
            raise AssertionError(f"parse request failed for {artifact_id}: {status} {body}")

    results = [wait_result(args.container, artifact, args.timeout) for artifact in artifacts]
    bad_result = wait_result(args.container, bad_path, args.timeout)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    for artifact, result in zip(artifacts, results):
        if result.get("status") != "FINISHED":
            raise AssertionError(f"expected FINISHED for {artifact['artifactId']}: {result}")
        markdown = normalize_markdown(result.get("markdown") or "")
        missing_markers = [marker for marker in artifact["expectedMarkers"] if marker not in markdown]
        if missing_markers:
            raise AssertionError(
                f"missing markers for {artifact['artifactId']}: {missing_markers}\\n{markdown[:1000]}"
            )

    if bad_result.get("status") != "FAILED":
        raise AssertionError(f"expected escaped storageKey to fail: {bad_result}")

    print(
        json.dumps(
            {
                "ok": True,
                "health": health,
                "users": args.users,
                "sessionsPerUser": args.sessions_per_user,
                "validArtifacts": len(artifacts),
                "elapsedMs": elapsed_ms,
                "badPathStatus": bad_result.get("status"),
                "finishedArtifacts": [result["artifactId"] for result in results],
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
