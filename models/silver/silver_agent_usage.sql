select
    event_id,
    event_time as sampled_at,
    cast(event_time as date) as sample_date,
    json_extract_string(raw_json, '$.model') as model,
    try_cast(json_extract_string(raw_json, '$.cumulative_tokens') as bigint)
        as cumulative_tokens,
    coalesce(
        json_extract_string(raw_json, '$.measurement_quality'),
        'measured_checkpoint'
    ) as measurement_quality,
    source_git_sha,
    git_sha_provenance
from {{ source('bronze', 'bronze_events') }}
where source = 'agent_usage'
  and event_type = 'token_usage_sample'
