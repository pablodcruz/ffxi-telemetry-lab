from __future__ import annotations

import datetime as dt
import hashlib
import json
from pathlib import Path
from typing import Dict, Optional

from .git_provenance import observed_head
from .identity import deterministic_event_id
from .sink import ParquetBronzeSink

TOKEN_USAGE_RELATIVE_PATH = "runtime/agent-usage.json"
MAX_TOKEN_USAGE_BYTES = 1024 * 1024


def _read_stable_json(path: Path) -> Optional[Dict[str, object]]:
    try:
        before = path.stat()
        if before.st_size <= 0 or before.st_size > MAX_TOKEN_USAGE_BYTES or path.is_symlink():
            return None
        raw = path.read_bytes()
        after = path.stat()
    except (FileNotFoundError, PermissionError, OSError):
        return None
    if (
        before.st_ino != after.st_ino
        or before.st_size != after.st_size
        or before.st_mtime_ns != after.st_mtime_ns
        or len(raw) != before.st_size
    ):
        return None
    try:
        payload = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def _valid_non_negative_integer(value: object) -> Optional[int]:
    if isinstance(value, bool):
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return parsed if parsed >= 0 else None


def _usage_rows(source_root: Path) -> list[Dict[str, object]]:
    usage_path = source_root / TOKEN_USAGE_RELATIVE_PATH
    payload = _read_stable_json(usage_path)
    if payload is None or payload.get("schema_version") != 1:
        return []

    model = str(payload.get("model") or "unknown").strip()[:40] or "unknown"
    samples = payload.get("samples")
    if not isinstance(samples, list):
        return []

    ingested_at = dt.datetime.now(dt.timezone.utc)
    source_git_sha = observed_head(source_root)
    rows: list[Dict[str, object]] = []
    seen_timestamps: set[int] = set()
    for sample in samples:
        if not isinstance(sample, dict):
            continue
        sampled_at_ms = _valid_non_negative_integer(sample.get("sampled_at_ms"))
        cumulative_tokens = _valid_non_negative_integer(sample.get("cumulative_tokens"))
        if sampled_at_ms is None or cumulative_tokens is None or sampled_at_ms in seen_timestamps:
            continue
        try:
            event_time = dt.datetime.fromtimestamp(
                sampled_at_ms / 1000,
                tz=dt.timezone.utc,
            )
        except (OverflowError, OSError, ValueError):
            continue
        if event_time > ingested_at + dt.timedelta(minutes=5):
            continue

        public_safe_payload = {
            "schema_version": 1,
            "sampled_at_ms": sampled_at_ms,
            "cumulative_tokens": cumulative_tokens,
            "model": model,
            "measurement_quality": "measured_checkpoint",
        }
        canonical = json.dumps(public_safe_payload, sort_keys=True, separators=(",", ":"))
        raw_bytes = canonical.encode("utf-8")
        event_id = deterministic_event_id(
            TOKEN_USAGE_RELATIVE_PATH,
            sampled_at_ms,
            raw_bytes,
        )
        rows.append(
            {
                "event_id": event_id,
                "event_time": event_time,
                "ingested_at": ingested_at,
                "source": "agent_usage",
                "source_file": TOKEN_USAGE_RELATIVE_PATH,
                "source_line_number": sampled_at_ms,
                "event_type": "token_usage_sample",
                "schema_version": 1,
                "agent_id": None,
                "lease_id": None,
                "source_git_sha": source_git_sha,
                "git_sha_provenance": (
                    "observed_at_ingestion" if source_git_sha else "unavailable"
                ),
                "source_fingerprint_sha256": hashlib.sha256(raw_bytes).hexdigest(),
                "collector_session_id": f"token-usage-{ingested_at.strftime('%Y%m%d')}",
                "raw_json": canonical,
            }
        )
        seen_timestamps.add(sampled_at_ms)
    return rows


def sample_token_usage(source_root: Path, data_dir: Path) -> Dict[str, object]:
    rows = _usage_rows(source_root)
    if not rows:
        return {
            "source_status": "unavailable",
            "source_samples": 0,
            "written_rows": 0,
            "duplicate_rows": 0,
        }

    sink = ParquetBronzeSink(data_dir)
    existing_ids = sink.existing_event_ids()
    new_rows = [row for row in rows if row["event_id"] not in existing_ids]
    written = sink.write_events(
        new_rows,
        f"token-usage-{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S')}",
    )
    return {
        "source_status": "measured_checkpoint",
        "source_samples": len(rows),
        "written_rows": written,
        "duplicate_rows": len(rows) - written,
    }
