from __future__ import annotations

import json
import multiprocessing as mp
import os
import re
import sys
import threading
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from queue import Empty
from typing import Any


ARTIFACT_ROOT = Path(
    os.environ.get("ASKDATA_ARTIFACT_DIR", "/data/askone-registered-artifacts")
).resolve()
PARSE_ROOT = ARTIFACT_ROOT / ".askone-parse"
DOWNLOAD_ROOT = ARTIFACT_ROOT / ".askone-downloads"
PORT = int(os.environ.get("PORT", "3400"))
MAX_REQUEST_BYTES = int(os.environ.get("DOCLING_PARSER_MAX_REQUEST_BYTES", "1048576"))
MAX_MARKDOWN_CHARS = int(
    os.environ.get("DOCLING_PARSER_MAX_MARKDOWN_CHARS", "60000")
)
TIMEOUT_SECONDS = int(os.environ.get("DOCLING_PARSER_TIMEOUT_SECONDS", "180"))
WORKERS = max(1, int(os.environ.get("DOCLING_PARSER_WORKERS", "1")))
IMAGE_WORKERS = max(1, int(os.environ.get("DOCLING_PARSER_IMAGE_WORKERS", "1")))
ENGINE = os.environ.get("DOCLING_PARSER_ENGINE", "docling").strip().lower()
TOKEN = os.environ.get("ATTACHMENT_PARSER_TOKEN") or os.environ.get(
    "INTERNAL_MCP_TOKEN"
)

executor = ThreadPoolExecutor(max_workers=WORKERS)
image_executor = ThreadPoolExecutor(max_workers=IMAGE_WORKERS)
print_lock = threading.Lock()
rapidocr_lock = threading.RLock()
rapidocr_engine: Any | None = None
in_flight_lock = threading.Lock()
in_flight_artifacts: set[str] = set()

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
SECRET_FIELD_RE = re.compile(
    r"authorization|api[-_]?key|token|secret|password|credential|cookie",
    re.IGNORECASE,
)
HTTP_DURATION_BUCKETS_MS = [
    50,
    100,
    250,
    500,
    1000,
    2500,
    5000,
    10000,
    30000,
    60000,
    300000,
    900000,
]
metrics_lock = threading.Lock()
metrics_registry: dict[str, Any] = {}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_trace_id(value: Any) -> str:
    normalized = re.sub(r"[^a-zA-Z0-9_.:-]+", "-", str(value or "").strip())
    normalized = re.sub(r"[_.:-]{2,}", "-", normalized)
    normalized = re.sub(r"^[_.:-]+|[_.:-]+$", "", normalized)
    return normalized[:80]


def create_trace_id() -> str:
    return f"req_{int(time.time() * 1000):x}_{uuid.uuid4().hex[:10]}"


def redact_log_fields(value: Any, key: str = "") -> Any:
    if SECRET_FIELD_RE.search(key):
        return "[redacted]"
    if isinstance(value, BaseException):
        return {"type": type(value).__name__, "message": str(value)}
    if isinstance(value, dict):
        return {
            str(field): redact_log_fields(field_value, str(field))
            for field, field_value in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [redact_log_fields(item) for item in value]
    return value


def build_log_record(event: str, level: str = "info", **fields: Any) -> dict[str, Any]:
    return {
        "ts": now_iso(),
        "service": "docling-parser",
        "level": level,
        "event": event,
        **redact_log_fields(fields),
    }


def log(event: str, **fields: Any) -> None:
    record = build_log_record(event, **fields)
    with print_lock:
        print(json.dumps(record, ensure_ascii=False), flush=True)


def normalize_metric_path(value: Any) -> str:
    return str(value or "/").split("?", 1)[0] or "/"


def metric_key(labels: dict[str, Any]) -> tuple[tuple[str, str], ...]:
    return tuple((str(key), str(value)) for key, value in labels.items())


def record_http_metric(
    *,
    registry: dict[str, Any] | None = None,
    method: str,
    path: str,
    status: int,
    duration_ms: int | float,
) -> None:
    target = registry if registry is not None else metrics_registry
    requests = target.setdefault("http_requests", {})
    durations = target.setdefault("http_duration_ms", {})
    labels = {
        "service": "docling-parser",
        "method": str(method or "UNKNOWN").upper(),
        "path": normalize_metric_path(path),
        "status": str(status or 0),
    }
    key = metric_key(labels)
    requests[key] = requests.get(key, 0) + 1

    duration_labels = {
        "service": labels["service"],
        "method": labels["method"],
        "path": labels["path"],
    }
    duration_key = metric_key(duration_labels)
    item = durations.setdefault(
        duration_key,
        {"labels": duration_labels, "count": 0, "sum": 0.0, "buckets": {}},
    )
    value = float(duration_ms or 0)
    item["count"] += 1
    item["sum"] += value
    for bucket in HTTP_DURATION_BUCKETS_MS:
        if value <= bucket:
            item["buckets"][str(bucket)] = item["buckets"].get(str(bucket), 0) + 1
    item["buckets"]["+Inf"] = item["buckets"].get("+Inf", 0) + 1


def escape_metric_label(value: Any) -> str:
    return (
        str(value)
        .replace("\\", "\\\\")
        .replace('"', '\\"')
        .replace("\n", "\\n")
    )


def format_metric_labels(labels: dict[str, Any]) -> str:
    return ",".join(
        f'{key}="{escape_metric_label(value)}"' for key, value in labels.items()
    )


def render_prometheus_metrics(
    *,
    registry: dict[str, Any] | None = None,
    in_flight: int = 0,
) -> str:
    source = registry if registry is not None else metrics_registry
    lines = [
        "# HELP askone_http_requests_total Total HTTP requests by service, method, path and status.",
        "# TYPE askone_http_requests_total counter",
    ]
    for key, value in source.setdefault("http_requests", {}).items():
        labels = dict(key)
        lines.append(
            f"askone_http_requests_total{{{format_metric_labels(labels)}}} {value}"
        )
    lines.extend(
        [
            "# HELP askone_http_request_duration_ms HTTP request duration in milliseconds.",
            "# TYPE askone_http_request_duration_ms histogram",
        ]
    )
    for item in source.setdefault("http_duration_ms", {}).values():
        labels = item["labels"]
        for bucket in [*HTTP_DURATION_BUCKETS_MS, "+Inf"]:
            lines.append(
                "askone_http_request_duration_ms_bucket"
                f"{{{format_metric_labels({**labels, 'le': str(bucket)})}}} "
                f"{item['buckets'].get(str(bucket), 0)}"
            )
        lines.append(
            f"askone_http_request_duration_ms_sum{{{format_metric_labels(labels)}}} {item['sum']}"
        )
        lines.append(
            f"askone_http_request_duration_ms_count{{{format_metric_labels(labels)}}} {item['count']}"
        )
    lines.extend(
        [
            "# HELP askone_docling_in_flight Current Docling parse jobs in flight.",
            "# TYPE askone_docling_in_flight gauge",
            f"askone_docling_in_flight {in_flight}",
            "# HELP askone_docling_workers Configured Docling document workers.",
            "# TYPE askone_docling_workers gauge",
            f"askone_docling_workers {WORKERS}",
            "# HELP askone_docling_image_workers Configured Docling image workers.",
            "# TYPE askone_docling_image_workers gauge",
            f"askone_docling_image_workers {IMAGE_WORKERS}",
        ]
    )
    return "\n".join(lines) + "\n"


def safe_id(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_.-]", "-", value or "artifact")[:120]


def legacy_parse_result_path(artifact_id: str) -> Path:
    PARSE_ROOT.mkdir(parents=True, exist_ok=True)
    return PARSE_ROOT / f"{safe_id(artifact_id)}.json"


def parse_result_path(artifact_id: str, storage_key: str | None = None) -> Path:
    PARSE_ROOT.mkdir(parents=True, exist_ok=True)
    if storage_key:
        path = (PARSE_ROOT / storage_key).resolve()
        if not str(path).startswith(f"{PARSE_ROOT}{os.sep}"):
            raise ValueError("parseResultStorageKey escapes parse root")
        return path
    return legacy_parse_result_path(artifact_id)


def write_result(
    artifact_id: str, result: dict[str, Any], storage_key: str | None = None
) -> None:
    path = parse_result_path(artifact_id, storage_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_suffix(".json.tmp")
    temp_path.write_text(
        json.dumps(result, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    temp_path.replace(path)


def read_result(artifact_id: str, storage_key: str | None = None) -> dict[str, Any] | None:
    paths = [parse_result_path(artifact_id, storage_key)]
    if storage_key:
        paths.append(legacy_parse_result_path(artifact_id))
    for path in paths:
        if not path.exists():
            continue
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
    return None


def artifact_path(storage_key: str) -> Path:
    source = (ARTIFACT_ROOT / storage_key).resolve()
    if not str(source).startswith(f"{ARTIFACT_ROOT}{os.sep}"):
        raise ValueError("storageKey escapes artifact root")
    return source


def download_artifact(payload: dict[str, Any], target: Path) -> Path:
    url = str(payload.get("artifactDownloadUrl") or "").strip()
    if not url:
        raise FileNotFoundError(f"artifact file not found: {target}")
    headers = payload.get("artifactDownloadHeaders") or {}
    if not isinstance(headers, dict):
        headers = {}
    trace = {
        "correlationId": normalize_trace_id(headers.get("x-correlation-id", "")),
        "requestId": normalize_trace_id(headers.get("x-request-id", "")),
    }
    request = urllib.request.Request(
        url,
        headers={str(key): str(value) for key, value in headers.items() if value},
        method="GET",
    )
    DOWNLOAD_ROOT.mkdir(parents=True, exist_ok=True)
    suffix = Path(str(payload.get("filename") or target.name)).suffix
    local_path = (DOWNLOAD_ROOT / f"{safe_id(str(payload.get('artifactId') or target.stem))}{suffix}").resolve()
    if not str(local_path).startswith(f"{DOWNLOAD_ROOT}{os.sep}"):
        raise ValueError("download path escapes artifact download root")
    log(
        "artifact.download.started",
        artifactId=str(payload.get("artifactId") or ""),
        url=url,
        artifactDownloadHeaders=headers,
        **{key: value for key, value in trace.items() if value},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        if getattr(response, "status", 200) >= 400:
            raise RuntimeError(f"artifact download failed: HTTP {response.status}")
        with local_path.open("wb") as output:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                output.write(chunk)
    log(
        "artifact.download.finished",
        artifactId=str(payload.get("artifactId") or ""),
        path=str(local_path),
        **{key: value for key, value in trace.items() if value},
    )
    return local_path


def resolve_artifact_source(payload: dict[str, Any]) -> Path:
    source = artifact_path(str(payload.get("storageKey") or ""))
    if source.exists():
        return source
    return download_artifact(payload, source)


def truncate_markdown(markdown: str) -> tuple[str, bool]:
    if len(markdown) <= MAX_MARKDOWN_CHARS:
        return markdown, False
    return markdown[:MAX_MARKDOWN_CHARS], True


def is_image_payload(payload: dict[str, Any], source: Path) -> bool:
    mime_type = str(payload.get("mimeType") or "").lower()
    return mime_type.startswith("image/") or source.suffix.lower() in IMAGE_EXTENSIONS


def is_image_request(payload: dict[str, Any]) -> bool:
    mime_type = str(payload.get("mimeType") or "").lower()
    filename = str(payload.get("filename") or "")
    return mime_type.startswith("image/") or Path(filename).suffix.lower() in IMAGE_EXTENSIONS


def rapidocr_model_dir() -> Path:
    return Path(
        os.environ.get(
            "RAPIDOCR_TORCH_MODEL_DIR",
            "/opt/docling-cache/docling/models/RapidOcr/torch/PP-OCRv4",
        )
    )


def get_rapidocr_engine() -> Any:
    global rapidocr_engine
    with rapidocr_lock:
        if rapidocr_engine is not None:
            return rapidocr_engine

        from rapidocr import RapidOCR
        from rapidocr.utils.typings import EngineType

        model_dir = rapidocr_model_dir()
        params = {
            "Det.engine_type": EngineType.TORCH,
            "Cls.engine_type": EngineType.TORCH,
            "Rec.engine_type": EngineType.TORCH,
            "Det.model_path": model_dir / "det" / "ch_PP-OCRv4_det_mobile.pth",
            "Cls.model_path": model_dir / "cls" / "ch_ptocr_mobile_v2.0_cls_mobile.pth",
            "Rec.model_path": model_dir / "rec" / "ch_PP-OCRv4_rec_mobile.pth",
        }
        rapidocr_engine = RapidOCR(params=params)
        return rapidocr_engine


def extract_rapidocr_lines(output: Any) -> tuple[list[str], list[float]]:
    txts = getattr(output, "txts", None)
    scores = getattr(output, "scores", None)
    if txts is None and isinstance(output, (list, tuple)) and output:
        candidate = output[0]
        if isinstance(candidate, (list, tuple)):
            lines: list[str] = []
            confidences: list[float] = []
            for item in candidate:
                if not isinstance(item, (list, tuple)) or len(item) < 2:
                    continue
                value = item[1]
                if isinstance(value, (list, tuple)) and value:
                    text = str(value[0] or "").strip()
                    if text:
                        lines.append(text)
                        if len(value) > 1:
                            try:
                                confidences.append(float(value[1]))
                            except Exception:
                                pass
            return lines, confidences
    lines = [str(text or "").strip() for text in (txts or []) if str(text or "").strip()]
    confidences: list[float] = []
    for score in scores or []:
        try:
            confidences.append(float(score))
        except Exception:
            pass
    return lines, confidences


def run_image_ocr(source: Path) -> dict[str, Any]:
    with rapidocr_lock:
        output = get_rapidocr_engine()(str(source))
    lines, scores = extract_rapidocr_lines(output)
    average_score = sum(scores) / len(scores) if scores else None
    markdown = "\n".join(["# 图片 OCR 文本", "", *lines]).strip() if lines else ""
    markdown, truncated = truncate_markdown(markdown)
    warnings = [] if lines else ["RapidOCR 未从图片中识别到文本。"]
    return {
        "ok": True,
        "markdown": markdown,
        "truncated": truncated,
        "charCount": len(markdown),
        "lines": lines,
        "scores": scores,
        "averageScore": average_score,
        "warnings": warnings,
        "imageOcr": {
            "engine": "rapidocr",
            "textCount": len(lines),
            "averageScore": average_score,
        },
    }


def merge_image_ocr_result(
    docling_result: dict[str, Any], ocr_result: dict[str, Any]
) -> dict[str, Any]:
    warnings = list(docling_result.get("warnings") or [])
    if not ocr_result.get("ok"):
        warnings.append(str(ocr_result.get("error") or "image OCR failed"))
        return {**docling_result, "warnings": warnings}

    lines = ocr_result.get("lines") or []
    if not lines:
        warnings.extend(ocr_result.get("warnings") or ["RapidOCR 未从图片中识别到文本。"])
        return {**docling_result, "warnings": warnings}

    markdown = str(ocr_result.get("markdown") or "")
    return {
        **docling_result,
        "ok": True,
        "markdown": markdown,
        "truncated": bool(ocr_result.get("truncated")),
        "charCount": int(ocr_result.get("charCount") or len(markdown)),
        "warnings": warnings,
        "imageOcr": {
            "engine": "rapidocr",
            "textCount": len(lines),
            "averageScore": ocr_result.get("averageScore"),
        },
    }


def parse_with_best_engine(payload: dict[str, Any], source: Path) -> dict[str, Any]:
    if is_image_payload(payload, source) and ENGINE not in {"mock", "plain"}:
        try:
            return run_image_ocr(source)
        except Exception as exc:
            docling_result = run_docling(source)
            return merge_image_ocr_result(
                docling_result,
                {"ok": False, "error": f"image OCR fallback failed: {exc}"},
            )
    return run_docling(source)


def convert_with_docling(source: str, result_queue: mp.Queue) -> None:
    try:
        from docling.document_converter import DocumentConverter

        converter = DocumentConverter()
        result = converter.convert(source)
        markdown = result.document.export_to_markdown()
        markdown, truncated = truncate_markdown(markdown)
        result_queue.put(
            {
                "ok": True,
                "markdown": markdown,
                "truncated": truncated,
                "charCount": len(markdown),
            }
        )
    except Exception as exc:  # pragma: no cover - exercised in container runtime
        result_queue.put({"ok": False, "error": str(exc)})


def convert_with_mock(source: Path) -> dict[str, Any]:
    content = source.read_bytes()[:65536]
    text = content.decode("utf-8", errors="replace")
    markdown, truncated = truncate_markdown(
        "\n".join(
            [
                "# Mock Parsed Attachment",
                "",
                f"Source: {source.name}",
                "",
                text,
            ]
        )
    )
    return {
        "ok": True,
        "markdown": markdown,
        "truncated": truncated,
        "charCount": len(markdown),
    }


def run_docling(source: Path) -> dict[str, Any]:
    if ENGINE in {"mock", "plain"}:
        return convert_with_mock(source)

    result_queue: mp.Queue = mp.Queue(maxsize=1)
    process = mp.Process(
        target=convert_with_docling,
        args=(str(source), result_queue),
        daemon=True,
    )
    process.start()
    process.join(TIMEOUT_SECONDS)
    if process.is_alive():
        process.terminate()
        process.join(5)
        return {"ok": False, "error": f"timeout after {TIMEOUT_SECONDS}s"}
    try:
        return result_queue.get_nowait()
    except Empty:
        return {"ok": False, "error": "docling worker returned no result"}


def process_artifact(payload: dict[str, Any]) -> None:
    artifact_id = str(payload.get("artifactId") or "")
    filename = str(payload.get("filename") or "attachment")
    parse_result_storage_key = str(payload.get("parseResultStorageKey") or "")
    started_at = now_iso()
    try:
        source = resolve_artifact_source(payload)
        write_result(
            artifact_id,
            {
                "artifactId": artifact_id,
                "filename": filename,
                "status": "RUNNING",
                "parser": "docling",
                "startedAt": started_at,
                "projectId": payload.get("projectId"),
                "userId": payload.get("userId"),
                "userEmail": payload.get("userEmail"),
                "sessionId": payload.get("sessionId"),
                "executionId": payload.get("executionId"),
                "messageId": payload.get("messageId"),
                "parseResultStorageKey": parse_result_storage_key or None,
                "progress": {
                    "stage": "starting",
                    "message": "Docling 解析任务已开始。",
                    "updatedAt": now_iso(),
                },
                "warnings": [],
            },
            parse_result_storage_key,
        )
        log("parse started", artifactId=artifact_id, file=filename)
        write_result(
            artifact_id,
            {
                "artifactId": artifact_id,
                "filename": filename,
                "status": "RUNNING",
                "parser": "docling",
                "startedAt": started_at,
                "projectId": payload.get("projectId"),
                "userId": payload.get("userId"),
                "userEmail": payload.get("userEmail"),
                "sessionId": payload.get("sessionId"),
                "executionId": payload.get("executionId"),
                "messageId": payload.get("messageId"),
                "parseResultStorageKey": parse_result_storage_key or None,
                "progress": {
                    "stage": "converting",
                    "message": (
                        "RapidOCR 正在识别图片文字。"
                        if is_image_payload(payload, source)
                        else "Docling 正在解析正文、表格和 OCR 内容。"
                    ),
                    "updatedAt": now_iso(),
                },
                "warnings": [],
            },
            parse_result_storage_key,
        )
        result = parse_with_best_engine(payload, source)
        if not result.get("ok"):
            raise RuntimeError(result.get("error") or "docling parse failed")

        write_result(
            artifact_id,
            {
                "artifactId": artifact_id,
                "filename": filename,
                "status": "FINISHED",
                "parser": "docling",
                "projectId": payload.get("projectId"),
                "userId": payload.get("userId"),
                "userEmail": payload.get("userEmail"),
                "sessionId": payload.get("sessionId"),
                "executionId": payload.get("executionId"),
                "messageId": payload.get("messageId"),
                "parseResultStorageKey": parse_result_storage_key or None,
                "markdown": result.get("markdown") or "",
                "extracted": bool(result.get("markdown")),
                "truncated": bool(result.get("truncated")),
                "charCount": result.get("charCount", 0),
                "warnings": result.get("warnings") or [],
                "imageOcr": result.get("imageOcr"),
                "startedAt": started_at,
                "finishedAt": now_iso(),
            },
            parse_result_storage_key,
        )
        log("parse finished", artifactId=artifact_id, file=filename)
    except Exception as exc:
        write_result(
            artifact_id,
            {
                "artifactId": artifact_id,
                "filename": filename,
                "status": "FAILED",
                "parser": "docling",
                "projectId": payload.get("projectId"),
                "userId": payload.get("userId"),
                "userEmail": payload.get("userEmail"),
                "sessionId": payload.get("sessionId"),
                "executionId": payload.get("executionId"),
                "messageId": payload.get("messageId"),
                "parseResultStorageKey": parse_result_storage_key or None,
                "markdown": "",
                "extracted": False,
                "truncated": False,
                "warnings": [str(exc)],
                "startedAt": started_at,
                "finishedAt": now_iso(),
            },
            parse_result_storage_key,
        )
        log("parse failed", artifactId=artifact_id, error=str(exc))


def enqueue_parse(payload: dict[str, Any]) -> str:
    artifact_id = str(payload.get("artifactId") or "")
    if not artifact_id:
        raise ValueError("artifactId is required")
    if not payload.get("storageKey"):
        raise ValueError("storageKey is required")
    parse_result_storage_key = str(payload.get("parseResultStorageKey") or "")

    existing = read_result(artifact_id, parse_result_storage_key)
    if existing and existing.get("status") == "FINISHED":
        return str(existing.get("status"))
    with in_flight_lock:
        if (
            existing
            and existing.get("status") in {"QUEUED", "RUNNING"}
            and artifact_id in in_flight_artifacts
        ):
            return str(existing.get("status"))
        in_flight_artifacts.add(artifact_id)

    write_result(
        artifact_id,
        {
            "artifactId": artifact_id,
            "filename": payload.get("filename") or "attachment",
            "status": "QUEUED",
            "parser": "docling",
            "queuedAt": now_iso(),
            "projectId": payload.get("projectId"),
            "userId": payload.get("userId"),
            "userEmail": payload.get("userEmail"),
            "sessionId": payload.get("sessionId"),
            "executionId": payload.get("executionId"),
            "messageId": payload.get("messageId"),
            "parseResultStorageKey": parse_result_storage_key or None,
            "progress": {
                "stage": "queued",
                "message": "Docling 解析任务已入队。",
                "updatedAt": now_iso(),
            },
            "warnings": [],
        },
        parse_result_storage_key,
    )
    target_executor = image_executor if is_image_request(payload) else executor
    target_executor.submit(run_artifact_job, payload)
    return "QUEUED"


def run_artifact_job(payload: dict[str, Any]) -> None:
    artifact_id = str(payload.get("artifactId") or "")
    try:
        process_artifact(payload)
    finally:
        with in_flight_lock:
            in_flight_artifacts.discard(artifact_id)


class Handler(BaseHTTPRequestHandler):
    server_version = "AskOneDoclingParser/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        log("http.server", client=self.client_address[0], message=format % args)

    def observability(self) -> dict[str, Any]:
        if not hasattr(self, "_observability"):
            request_id = (
                normalize_trace_id(self.headers.get("x-request-id", ""))
                or create_trace_id()
            )
            correlation_id = (
                normalize_trace_id(self.headers.get("x-correlation-id", ""))
                or request_id
            )
            self._observability = {
                "startedAt": time.time(),
                "requestId": request_id,
                "correlationId": correlation_id,
            }
        return self._observability

    def log_request_finished(self, status: int) -> None:
        observability = self.observability()
        if observability.get("logged"):
            return
        observability["logged"] = True
        duration_ms = round((time.time() - observability["startedAt"]) * 1000)
        with metrics_lock:
            record_http_metric(
                method=self.command,
                path=self.path,
                status=status,
                duration_ms=duration_ms,
            )
        log(
            "http.request",
            correlationId=observability["correlationId"],
            requestId=observability["requestId"],
            method=self.command,
            path=self.path,
            statusCode=status,
            durationMs=duration_ms,
            client=self.client_address[0],
            userAgent=self.headers.get("user-agent", ""),
        )

    def write_json(self, status: int, payload: dict[str, Any]) -> None:
        observability = self.observability()
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.send_header("x-correlation-id", observability["correlationId"])
        self.send_header("x-request-id", observability["requestId"])
        self.end_headers()
        self.wfile.write(body)
        self.log_request_finished(status)

    def write_text(self, status: int, body: str, content_type: str) -> None:
        observability = self.observability()
        payload = body.encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(payload)))
        self.send_header("x-correlation-id", observability["correlationId"])
        self.send_header("x-request-id", observability["requestId"])
        self.end_headers()
        self.wfile.write(payload)
        self.log_request_finished(status)

    def authorized(self) -> bool:
        if not TOKEN:
            return True
        return self.headers.get("x-askone-internal-token") == TOKEN

    def do_GET(self) -> None:
        if self.path == "/metrics":
            with in_flight_lock:
                in_flight_count = len(in_flight_artifacts)
            with metrics_lock:
                metrics = render_prometheus_metrics(in_flight=in_flight_count)
            self.write_text(
                200,
                metrics,
                "text/plain; version=0.0.4; charset=utf-8",
            )
            return
        if self.path == "/health":
            with in_flight_lock:
                in_flight_count = len(in_flight_artifacts)
            self.write_json(
                200,
                {
                    "ok": True,
                    "parser": "docling",
                    "engine": ENGINE,
                    "workers": WORKERS,
                    "imageWorkers": IMAGE_WORKERS,
                    "inFlight": in_flight_count,
                    "artifactRoot": str(ARTIFACT_ROOT),
                },
            )
            return
        self.write_json(404, {"ok": False, "message": "not found"})

    def do_POST(self) -> None:
        if self.path != "/parse":
            self.write_json(404, {"ok": False, "message": "not found"})
            return
        if not self.authorized():
            self.write_json(401, {"ok": False, "message": "invalid token"})
            return

        content_length = int(self.headers.get("content-length") or "0")
        if content_length > MAX_REQUEST_BYTES:
            self.write_json(413, {"ok": False, "message": "request too large"})
            return
        try:
            raw = self.rfile.read(content_length)
            payload = json.loads(raw.decode("utf-8") or "{}")
            status = enqueue_parse(payload)
            self.write_json(202, {"ok": True, "status": status})
        except Exception as exc:
            self.write_json(400, {"ok": False, "message": str(exc)})


def main() -> None:
    PARSE_ROOT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    log(
        "server started",
        port=PORT,
        workers=WORKERS,
        engine=ENGINE,
        artifactRoot=str(ARTIFACT_ROOT),
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log("server stopped")
        server.shutdown()
        executor.shutdown(wait=False, cancel_futures=True)
        sys.exit(0)


if __name__ == "__main__":
    main()
