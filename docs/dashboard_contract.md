# Dashboard contract

## Audience and decision

The default view is for stream viewers and project contributors who want to
know whether the autonomous agent is progressing and whether combat,
navigation, and MCP control are reliable. Operators use the same app locally
with a current DuckDB database; the public deployment uses a reviewed aggregate
snapshot.

## Metric roles

- Hero: completed fights, MCP operations and success, collision probes, and
  malformed row count.
- Progression: daily fight activity, milestone events, EXP, and gil. EXP and
  gil trends use consecutive state-observer counter deltas only.
- Token economy: measured token burn plus outcome efficiency only for periods
  where cumulative checkpoints overlap EXP, gil, or fight observations.
- Combat: engagement mix, rejection rate, target-cycle errors, action counts,
  and latency distributions.
- Navigation: collision probes, relocations, transitions, nudges, failures, and
  retries. Teleport operations are labeled as a proxy.
- Data quality: source coverage, uniqueness, event-time completeness,
  quarantine, and latest-session reconciliation.
- NM watch: 20 curated lottery NMs with artwork, pinned script defaults, direct
  map state when available, and explicit unknown or stale states otherwise.

## Visual map

| Section | Question | Visual | Grain | Palette |
| --- | --- | --- | --- | --- |
| Progression | Is autonomous activity moving over time? | Marked line | Day | Blue |
| Milestones | When were goals achieved? | Marked line | Day | Gold |
| EXP velocity | Is leveling pace improving? | Small-multiple bars | Hour/day/week | Violet |
| Gil velocity | Is earning pace improving? | Small-multiple bars | Hour/day/week | Gold |
| Token economy | Is autonomous output becoming more token-efficient? | KPI cards + bars | Hour/day/week | Lime/gold |
| Combat | What is the proactive/reactive mix? | Stacked bar | Day and mode | Blue/gold |
| Navigation | Which navigation signals dominate? | Grouped bar | Day and event | Five-category |
| MCP | Which operations dominate control volume? | Ranked horizontal bar | Operation | Blue |
| NM watch | Which tracked NMs are spawned, primed, blocked, or lottery-open? | Horizontal snap carousel | Latest hourly observation | Status palette |

All charts use a zero baseline for count comparisons, explicit titles, quiet
grid lines, and non-color labels or ordering. The public extract excludes raw
payloads, agent IDs, lease IDs, full Git SHAs, targets, and row-level records.
It also excludes absolute cumulative token counters; only checkpoint deltas,
elapsed time, rates, and same-period efficiency ratios are public.

NM status priority is `spawned`, `primed`, `cooldown_blocked`,
`lottery_open`, then `unknown`. Observations older than two hours are displayed
as unknown while retaining the previous state only as explicitly stale context.
Script defaults are not presented as effective private-server settings unless a
direct observation confirms them.

EXP/hour and gil/hour are weighted rates:

`sum(counter delta) / sum(active elapsed-time delta) * 3600`

Hourly rates are never added together. Day and week views recompute the rate
from their aggregate numerator and denominator. The same buckets also expose
the period total. Minute grain is intentionally local-only because short combat
bursts make it too volatile for the public progression view. Intervals are
excluded when counters reset, active time is non-positive, or the observer gap
exceeds 75 minutes. The threshold admits the scheduled hourly sample with
reasonable scheduling jitter while excluding missed runs. Visible dates use
America/New_York boundaries.

Token/hour is similarly weighted:

`sum(cumulative token delta) / sum(elapsed checkpoint seconds) * 3600`

Intervals longer than six hours are excluded as unattended gaps. Counter
resets and non-positive intervals are excluded.
Tokens per fight and tokens per 1,000 EXP or gil are calculated only from the
same hour, day, or week bucket. No cross-period interpolation is published.
