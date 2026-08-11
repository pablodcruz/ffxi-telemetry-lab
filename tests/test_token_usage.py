import json
from pathlib import Path

import pyarrow.parquet as pq

from ffxi_telemetry.token_usage import sample_token_usage


def _write_usage(source_root: Path) -> None:
    path = source_root / "runtime/agent-usage.json"
    path.parent.mkdir(parents=True)
    path.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "model": "ChatGPT 5.6 Sol",
                "samples": [
                    {"sampled_at_ms": 1_700_000_000_000, "cumulative_tokens": 100_000},
                    {"sampled_at_ms": 1_700_000_600_000, "cumulative_tokens": 180_000},
                ],
            }
        ),
        encoding="utf-8",
    )


def test_token_usage_samples_are_idempotent_private_bronze_events(
    tmp_path: Path,
    monkeypatch,
) -> None:
    source_root = tmp_path / "source"
    data_dir = tmp_path / "data"
    source_root.mkdir()
    _write_usage(source_root)
    monkeypatch.setattr("ffxi_telemetry.token_usage.observed_head", lambda _: "abc123")

    first = sample_token_usage(source_root, data_dir)
    second = sample_token_usage(source_root, data_dir)

    assert first["written_rows"] == 2
    assert second["written_rows"] == 0
    assert second["duplicate_rows"] == 2
    parquet_paths = list((data_dir / "bronze/source=agent_usage").rglob("*.parquet"))
    assert len(parquet_paths) == 1
    rows = pq.ParquetFile(parquet_paths[0]).read().to_pylist()
    assert {row["event_type"] for row in rows} == {"token_usage_sample"}
    assert all(row["agent_id"] is None and row["lease_id"] is None for row in rows)
    payload = json.loads(rows[0]["raw_json"])
    assert payload["measurement_quality"] == "measured_checkpoint"
    assert "agent_id" not in payload


def test_token_usage_missing_or_malformed_source_is_non_blocking(tmp_path: Path) -> None:
    source_root = tmp_path / "source"
    data_dir = tmp_path / "data"
    source_root.mkdir()

    missing = sample_token_usage(source_root, data_dir)
    assert missing["source_status"] == "unavailable"

    path = source_root / "runtime/agent-usage.json"
    path.parent.mkdir(parents=True)
    path.write_text("{partial", encoding="utf-8")
    malformed = sample_token_usage(source_root, data_dir)
    assert malformed["written_rows"] == 0
