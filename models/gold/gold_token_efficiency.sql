with ordered_samples as (
    select
        event_id,
        sampled_at,
        model,
        cumulative_tokens,
        lag(sampled_at) over sample_order as previous_sampled_at,
        lag(cumulative_tokens) over sample_order as previous_cumulative_tokens
    from {{ ref('silver_agent_usage') }}
    where cumulative_tokens is not null
    window sample_order as (order by sampled_at, event_id)
),
valid_intervals as (
    select
        previous_sampled_at as interval_start,
        sampled_at as interval_end,
        model,
        date_diff('second', previous_sampled_at, sampled_at) as elapsed_seconds,
        cumulative_tokens - previous_cumulative_tokens as tokens_consumed
    from ordered_samples
    where previous_sampled_at is not null
      and date_diff('second', previous_sampled_at, sampled_at) between 1 and 21600
      and cumulative_tokens >= previous_cumulative_tokens
),
bucketed_tokens as (
    select
        'hour' as period_grain,
        date_trunc('hour', interval_end) as period_start,
        interval_start,
        interval_end,
        model,
        elapsed_seconds,
        tokens_consumed
    from valid_intervals
    union all
    select
        'day' as period_grain,
        date_trunc('day', interval_end) as period_start,
        interval_start,
        interval_end,
        model,
        elapsed_seconds,
        tokens_consumed
    from valid_intervals
    union all
    select
        'week' as period_grain,
        date_trunc('week', interval_end) as period_start,
        interval_start,
        interval_end,
        model,
        elapsed_seconds,
        tokens_consumed
    from valid_intervals
),
token_periods as (
    select
        period_grain,
        period_start,
        max(model) as model,
        min(interval_start) as first_sample_at,
        max(interval_end) as last_sample_at,
        sum(elapsed_seconds)::bigint as elapsed_seconds,
        sum(tokens_consumed)::bigint as tokens_consumed,
        sum(tokens_consumed) * 3600.0 / nullif(sum(elapsed_seconds), 0)
            as tokens_per_hour,
        count(*)::bigint as observed_intervals
    from bucketed_tokens
    group by period_grain, period_start
),
progression_periods as (
    select
        tokens.period_grain,
        tokens.period_start,
        sum(progress.exp_earned_delta)::bigint as exp_earned,
        sum(progress.gil_earned_delta)::bigint as gil_earned
    from token_periods tokens
    join {{ ref('gold_progression_velocity') }} progress
      on progress.metric_quality = 'observed_delta'
     and progress.previous_observed_at >= tokens.first_sample_at
     and progress.observed_at <= tokens.last_sample_at
    group by tokens.period_grain, tokens.period_start
),
fight_periods as (
    select
        tokens.period_grain,
        tokens.period_start,
        count(*)::bigint as completed_fights
    from token_periods tokens
    join {{ ref('silver_fights') }} fights
      on fights.event_time >= tokens.first_sample_at
     and fights.event_time <= tokens.last_sample_at
    group by tokens.period_grain, tokens.period_start
)
select
    tokens.period_grain,
    tokens.period_start,
    case tokens.period_grain
        when 'hour' then tokens.period_start + interval 1 hour
        when 'day' then tokens.period_start + interval 1 day
        else tokens.period_start + interval 7 day
    end as period_end,
    case tokens.period_grain
        when 'hour' then tokens.period_start + interval 1 hour <= current_timestamp
        when 'day' then tokens.period_start + interval 1 day <= current_timestamp
        else tokens.period_start + interval 7 day <= current_timestamp
    end as is_complete,
    tokens.model,
    tokens.first_sample_at,
    tokens.last_sample_at,
    tokens.elapsed_seconds,
    tokens.tokens_consumed,
    tokens.tokens_per_hour,
    progression.exp_earned,
    progression.gil_earned,
    fights.completed_fights,
    tokens.tokens_consumed * 1000.0 / nullif(progression.exp_earned, 0)
        as tokens_per_1000_exp,
    tokens.tokens_consumed * 1000.0 / nullif(progression.gil_earned, 0)
        as tokens_per_1000_gil,
    tokens.tokens_consumed * 1.0 / nullif(fights.completed_fights, 0)
        as tokens_per_fight,
    progression.exp_earned * 100000.0 / nullif(tokens.tokens_consumed, 0)
        as exp_per_100k_tokens,
    progression.gil_earned * 100000.0 / nullif(tokens.tokens_consumed, 0)
        as gil_per_100k_tokens,
    tokens.observed_intervals,
    case
        when progression.exp_earned is not null or progression.gil_earned is not null
            then 'measured_with_progression_overlap'
        when fights.completed_fights is not null
            then 'measured_with_fight_overlap'
        else 'measured_checkpoint_delta'
    end as metric_quality
from token_periods tokens
left join progression_periods progression
    using (period_grain, period_start)
left join fight_periods fights
    using (period_grain, period_start)
