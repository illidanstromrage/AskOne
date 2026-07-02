#!/usr/bin/env python3
from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "apps" / "docling-parser" / "server.py"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def request_json(
    method: str,
    url: str,
    payload: dict | None = None,
    token: str | None = None,
    timeout: float = 5,
) -> tuple[int, dict]:
    body = None
    headers = {"content-type": "application/json"}
    if token:
        headers["x-askone-internal-token"] = token
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8") or "{}")
            return int(response.status), data
    except urllib.error.HTTPError as exc:
        data = json.loads(exc.read().decode("utf-8") or "{}")
        return int(exc.code), data


def wait_health(base_url: str, deadline: float) -> dict:
    while time.time() < deadline:
        try:
            status, payload = request_json("GET", f"{base_url}/health", timeout=1)
            if status == 200 and payload.get("ok"):
                return payload
        except Exception:
            time.sleep(0.1)
    raise RuntimeError("docling parser health check timed out")


def parse_result_storage_key(payload: dict) -> str:
    return (
        f"projects/{payload['projectId']}/users/{payload['userId']}/"
        f"sessions/{payload['sessionId']}/executions/{payload['executionId']}/"
        f"artifacts/{payload['artifactId']}.json"
    )


def result_path(root: Path, payload: dict) -> Path:
    return root / ".askone-parse" / payload["parseResultStorageKey"]


def wait_result(root: Path, payload: dict, deadline: float) -> dict:
    path = result_path(root, payload)
    while time.time() < deadline:
        if path.exists():
            payload = json.loads(path.read_text(encoding="utf-8"))
            if payload.get("status") in {"FINISHED", "FAILED"}:
                return payload
        time.sleep(0.1)
    raise RuntimeError(f"parse result timed out: {artifact_id}")


def make_artifact(root: Path, user_index: int, session_index: int) -> dict:
    artifact_id = f"art_user{user_index}_session{session_index}"
    filename = f"user{user_index}-session{session_index}.txt"
    storage_key = (
        f"projects/23/users/user-{user_index}/sessions/session-{session_index}/"
        f"executions/unknown/upload/{artifact_id}-{filename}"
    )
    target = root / storage_key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        "\n".join(
            [
                "AskOne concurrent attachment smoke",
                f"user=user-{user_index}",
                f"session=session-{session_index}",
                f"artifact={artifact_id}",
            ]
        ),
        encoding="utf-8",
    )
    return {
        "artifactId": artifact_id,
        "filename": filename,
        "mimeType": "text/plain",
        "projectId": 23,
        "userId": f"user-{user_index}",
        "userEmail": f"user-{user_index}@example.com",
        "sessionId": f"session-{session_index}",
        "executionId": "unknown",
        "messageId": f"message-{user_index}-{session_index}",
        "size": target.stat().st_size,
        "storageKey": storage_key,
    }


def post_parse(base_url: str, token: str, payload: dict) -> tuple[str, int, dict]:
    status, body = request_json("POST", f"{base_url}/parse", payload, token=token)
    return str(payload["artifactId"]), status, body


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--users", type=int, default=3)
    parser.add_argument("--sessions-per-user", type=int, default=2)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--timeout", type=float, default=20)
    parser.add_argument("--keep-root", action="store_true")
    args = parser.parse_args()

    token = "smoke-token"
    port = free_port()
    base_url = f"http://127.0.0.1:{port}"
    artifact_root = Path(tempfile.mkdtemp(prefix="askone-docling-smoke-"))
    env = {
        **os.environ,
        "PORT": str(port),
        "ASKDATA_ARTIFACT_DIR": str(artifact_root),
        "ATTACHMENT_PARSER_TOKEN": token,
        "DOCLING_PARSER_WORKERS": str(args.workers),
        "DOCLING_PARSER_ENGINE": "mock",
        "PYTHONUNBUFFERED": "1",
    }
    process = subprocess.Popen(
        [sys.executable, str(SERVER)],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        health = wait_health(base_url, time.time() + args.timeout)
        if health.get("engine") != "mock":
            raise AssertionError(f"expected mock engine, got {health}")

        invalid_status, invalid_body = request_json(
            "POST",
            f"{base_url}/parse",
            {"artifactId": "bad_token", "storageKey": "x"},
            token="wrong-token",
        )
        if invalid_status != 401:
            raise AssertionError(f"expected invalid token 401, got {invalid_status}: {invalid_body}")

        artifacts = [
            make_artifact(artifact_root, user, session)
            for user in range(1, args.users + 1)
            for session in range(1, args.sessions_per_user + 1)
        ]
        for item in artifacts:
            item["parseResultStorageKey"] = parse_result_storage_key(item)
        bad_path_artifact = {
            "artifactId": "art_path_escape",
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
        }
        bad_path_artifact["parseResultStorageKey"] = parse_result_storage_key(
            bad_path_artifact
        )

        started = time.perf_counter()
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(artifacts) + 1) as pool:
            futures = [
                pool.submit(post_parse, base_url, token, payload)
                for payload in [*artifacts, bad_path_artifact]
            ]
            responses = [future.result(timeout=args.timeout) for future in futures]

        for artifact_id, status, body in responses:
            if status != 202:
                raise AssertionError(f"parse request failed for {artifact_id}: {status} {body}")

        duplicate_id, duplicate_status, duplicate_body = post_parse(
            base_url,
            token,
            artifacts[0],
        )
        if duplicate_status != 202 or duplicate_body.get("status") not in {
            "QUEUED",
            "RUNNING",
            "FINISHED",
        }:
            raise AssertionError(
                f"duplicate enqueue behaved unexpectedly for {duplicate_id}: "
                f"{duplicate_status} {duplicate_body}"
            )

        deadline = time.time() + args.timeout
        results = [wait_result(artifact_root, item, deadline) for item in artifacts]
        bad_result = wait_result(artifact_root, bad_path_artifact, deadline)
        elapsed_ms = int((time.perf_counter() - started) * 1000)

        for item, result in zip(artifacts, results):
            expected = f"artifact={item['artifactId']}"
            if result.get("status") != "FINISHED":
                raise AssertionError(f"expected FINISHED for {item['artifactId']}: {result}")
            if expected not in result.get("markdown", ""):
                raise AssertionError(f"result markdown lost artifact marker: {item['artifactId']}")
            expected_parent = (
                artifact_root
                / ".askone-parse"
                / f"projects/23/users/{item['userId']}/sessions/{item['sessionId']}/executions/{item['executionId']}/artifacts"
            )
            if result_path(artifact_root, item).parent != expected_parent:
                raise AssertionError(f"result path escaped parse root: {item['artifactId']}")

        if bad_result.get("status") != "FAILED":
            raise AssertionError(f"expected escaped storageKey to fail: {bad_result}")

        summary = {
            "ok": True,
            "users": args.users,
            "sessionsPerUser": args.sessions_per_user,
            "validArtifacts": len(artifacts),
            "workers": args.workers,
            "elapsedMs": elapsed_ms,
            "artifactRoot": str(artifact_root),
            "health": health,
            "badPathStatus": bad_result.get("status"),
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0
    finally:
        process.send_signal(signal.SIGTERM)
        try:
            output, _ = process.communicate(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            output, _ = process.communicate(timeout=3)
        if output:
            print("--- docling parser log ---")
            print(output.strip())
        if not args.keep_root:
            shutil.rmtree(artifact_root, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
