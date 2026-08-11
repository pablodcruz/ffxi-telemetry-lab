"use client";

import { useMemo, useState } from "react";

export type TokenGrain = "hour" | "day" | "week";

export type TokenUsageSummaryRow = {
  model: string;
  measurement_quality: string;
  sample_count: number;
  first_sample_at: string | null;
  last_sample_at: string | null;
  observed_seconds: number;
  tokens_consumed: number;
  tokens_per_hour: number | null;
};

export type TokenEfficiencyRow = {
  period_grain: TokenGrain;
  period_start: string;
  period_end: string;
  is_complete: boolean;
  model: string;
  elapsed_seconds: number;
  tokens_consumed: number;
  tokens_per_hour: number;
  exp_earned: number | null;
  gil_earned: number | null;
  completed_fights: number | null;
  tokens_per_1000_exp: number | null;
  tokens_per_1000_gil: number | null;
  tokens_per_fight: number | null;
  exp_per_100k_tokens: number | null;
  gil_per_100k_tokens: number | null;
  observed_intervals: number;
  metric_quality: string;
};

export type TokenEfficiencySnapshot = {
  datasets: {
    token_usage_summary: TokenUsageSummaryRow[];
    token_efficiency: TokenEfficiencyRow[];
  };
};

const grains: Array<{ value: TokenGrain; label: string }> = [
  { value: "hour", label: "Hour" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
];

function number(value: number | null, fallback = "Collecting") {
  if (value === null || !Number.isFinite(value)) return fallback;
  return Math.round(value).toLocaleString("en-US");
}

function compact(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "Collecting";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return Math.round(value).toLocaleString("en-US");
}

function dateFromSnapshot(value: string) {
  return new Date(value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
}

function periodLabel(value: string, grain: TokenGrain) {
  const date = dateFromSnapshot(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  const day = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/New_York",
  });
  if (grain === "week") return `Week of ${day}`;
  if (grain === "day") return day;
  return `${day} · ${date.toLocaleTimeString("en-US", {
    hour: "numeric",
    timeZone: "America/New_York",
  })}`;
}

function checkpointLabel(value: string | null) {
  if (!value) return "No checkpoint yet";
  const date = dateFromSnapshot(value);
  if (Number.isNaN(date.getTime())) return "Checkpoint time unavailable";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });
}

export function TokenEfficiencyPanel({
  snapshot,
}: {
  snapshot: TokenEfficiencySnapshot;
}) {
  const [grain, setGrain] = useState<TokenGrain>("hour");
  const summary = snapshot.datasets.token_usage_summary[0] ?? null;
  const selected = useMemo(
    () =>
      snapshot.datasets.token_efficiency.filter(
        (row) => row.period_grain === grain,
      ),
    [grain, snapshot.datasets.token_efficiency],
  );
  const latest = selected.at(-1) ?? null;
  const maximum = Math.max(...selected.map((row) => row.tokens_per_hour), 1);
  const measured = summary?.measurement_quality === "measured_checkpoint_delta";
  const hasOutcomeOverlap = selected.some(
    (row) =>
      row.exp_per_100k_tokens !== null ||
      row.gil_per_100k_tokens !== null ||
      row.tokens_per_fight !== null,
  );

  return (
    <section className="velocity-panel token-panel" id="efficiency" aria-labelledby="token-title">
      <div className="velocity-heading">
        <div>
          <span className="kicker">AI token economy</span>
          <h3 id="token-title">More autonomous progress per token.</h3>
          <p>
            Private cumulative checkpoints become public aggregate deltas. Absolute
            counters and raw usage rows never leave the local analytics pipeline.
          </p>
        </div>
        <div className="grain-control" aria-label="Token usage time grain">
          {grains.map((option) => (
            <button
              aria-pressed={grain === option.value}
              key={option.value}
              onClick={() => setGrain(option.value)}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`velocity-freshness ${measured ? "" : "is-stale"}`} role="status">
        <i aria-hidden="true" />
        <strong>{measured ? "Measured checkpoints" : "Awaiting checkpoints"}</strong>
        <span>
          {summary
            ? `${summary.sample_count} samples · last ${checkpointLabel(summary.last_sample_at)}`
            : "Token data is optional and never blocks gameplay."}
        </span>
      </div>

      <div className="velocity-kpis token-kpis">
        <div>
          <span>Measured token burn</span>
          <strong>{compact(summary?.tokens_per_hour ?? null)}/h</strong>
          <small>{summary?.model ?? "model unavailable"}</small>
        </div>
        <div>
          <span>Measured token delta</span>
          <strong>{compact(summary?.tokens_consumed ?? null)}</strong>
          <small>{number(summary?.observed_seconds ? summary.observed_seconds / 60 : null)} minutes covered</small>
        </div>
        <div>
          <span>Latest tokens per fight</span>
          <strong>{number(latest?.tokens_per_fight ?? null, "No overlap")}</strong>
          <small>same-period measured fights only</small>
        </div>
        <div>
          <span>Latest EXP per 100K tokens</span>
          <strong>{number(latest?.exp_per_100k_tokens ?? null, "No overlap")}</strong>
          <small>appears when observer coverage overlaps</small>
        </div>
      </div>

      {selected.length ? (
        <article className="velocity-chart velocity-token token-chart">
          <div className="velocity-chart-head">
            <div>
              <span>Measured checkpoint deltas · {grain}</span>
              <strong>Tokens per elapsed hour</strong>
            </div>
            <i aria-hidden="true" />
          </div>
          <div
            className="velocity-bars"
            role="img"
            aria-label={`Token burn across ${selected.length} measured ${grain} periods`}
          >
            {selected.map((row) => {
              const height = Math.max((row.tokens_per_hour / maximum) * 100, 4);
              return (
                <div className="velocity-point" key={`${row.period_grain}-${row.period_start}`}>
                  <span className="velocity-value">{compact(row.tokens_per_hour)}/h</span>
                  <div className="velocity-track">
                    <div className="velocity-fill" style={{ height: `${height}%` }} />
                  </div>
                  <span className="velocity-period">{periodLabel(row.period_start, row.period_grain)}</span>
                  <small>{compact(row.tokens_consumed)} measured</small>
                </div>
              );
            })}
          </div>
        </article>
      ) : (
        <div className="velocity-empty">
          <strong>Collecting the first measured {grain}.</strong>
          <span>Add two cumulative checkpoints with positive elapsed time.</span>
        </div>
      )}

      <div className="token-efficiency-note">
        <span>{hasOutcomeOverlap ? "Efficiency available" : "Efficiency collecting"}</span>
        <p>
          Tokens per fight, tokens per 1,000 EXP or gil, and outcomes per 100K
          tokens are published only when their measured periods overlap. Missing
          overlap is shown honestly rather than estimated.
        </p>
      </div>
    </section>
  );
}
