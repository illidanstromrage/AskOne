from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


class FakeResponse:
    status = 200

    def __init__(self, chunks: list[bytes]) -> None:
        self.chunks = chunks

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def read(self, _size: int) -> bytes:
        if not self.chunks:
            return b""
        return self.chunks.pop(0)


class ArtifactSourceResolutionTest(unittest.TestCase):
    def test_downloads_artifact_when_shared_volume_file_is_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            server.ARTIFACT_ROOT = root
            server.DOWNLOAD_ROOT = root / ".askone-downloads"
            payload = {
                "artifactId": "art_1",
                "filename": "report.pdf",
                "storageKey": "projects/23/report.pdf",
                "artifactDownloadUrl": "http://web:3000/api/artifacts/art_1",
                "artifactDownloadHeaders": {
                    "authorization": "Bearer internal-token",
                },
            }

            with patch(
                "server.urllib.request.urlopen",
                return_value=FakeResponse([b"pdf-", b"bytes"]),
            ) as urlopen:
                source = server.resolve_artifact_source(payload)

            request = urlopen.call_args.args[0]
            self.assertEqual(request.full_url, payload["artifactDownloadUrl"])
            self.assertEqual(request.headers["Authorization"], "Bearer internal-token")
            self.assertEqual(source.read_bytes(), b"pdf-bytes")
            self.assertTrue(str(source).startswith(str(server.DOWNLOAD_ROOT)))

    def test_requires_download_url_when_shared_volume_file_is_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            server.ARTIFACT_ROOT = root
            server.DOWNLOAD_ROOT = root / ".askone-downloads"

            with self.assertRaises(FileNotFoundError):
                server.resolve_artifact_source(
                    {
                        "artifactId": "art_1",
                        "filename": "report.pdf",
                        "storageKey": "projects/23/report.pdf",
                    }
                )


class ObservabilityTest(unittest.TestCase):
    def test_normalize_trace_id_keeps_header_values_log_safe(self) -> None:
        self.assertEqual(server.normalize_trace_id(" trace parse/1 "), "trace-parse-1")
        self.assertEqual(server.normalize_trace_id("::::"), "")
        self.assertEqual(len(server.normalize_trace_id("x" * 120)), 80)

    def test_build_log_record_redacts_sensitive_fields(self) -> None:
        record = server.build_log_record(
            "artifact.download",
            level="warning",
            correlationId="trace-1",
            artifactDownloadHeaders={
                "authorization": "Bearer secret",
                "x-correlation-id": "trace-1",
            },
        )

        self.assertEqual(record["service"], "docling-parser")
        self.assertEqual(record["level"], "warning")
        self.assertEqual(record["event"], "artifact.download")
        self.assertEqual(record["correlationId"], "trace-1")
        self.assertEqual(
            record["artifactDownloadHeaders"]["authorization"], "[redacted]"
        )
        self.assertEqual(
            record["artifactDownloadHeaders"]["x-correlation-id"], "trace-1"
        )

    def test_render_prometheus_metrics_exposes_http_and_parser_state(self) -> None:
        registry: dict[str, object] = {}
        server.record_http_metric(
            registry=registry,
            method="POST",
            path="/parse",
            status=202,
            duration_ms=37,
        )

        metrics = server.render_prometheus_metrics(
            registry=registry,
            in_flight=2,
        )

        self.assertIn(
            'askone_http_requests_total{service="docling-parser",method="POST",path="/parse",status="202"} 1',
            metrics,
        )
        self.assertIn(
            'askone_http_request_duration_ms_bucket{service="docling-parser",method="POST",path="/parse",le="50"} 1',
            metrics,
        )
        self.assertIn("askone_docling_in_flight 2", metrics)
        self.assertIn(f"askone_docling_workers {server.WORKERS}", metrics)


if __name__ == "__main__":
    unittest.main()
