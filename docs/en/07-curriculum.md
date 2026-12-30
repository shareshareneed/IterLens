# Optional curriculum plugin

## Curriculum metrics in logs

Configure tag_pattern to enable the curriculum tab. The generic monitor assumes no terrain categories or physical meaning for difficulty levels.

```yaml
curriculum:
  tag_pattern: '^terrain_level_(?P<terrain>.+)_(?P<level>\d+)$'
```

Means, level histories and latest distributions come from recorded data. Means alone cannot reconstruct a missing distribution. Curriculum levels are not independent evaluation success rates.

With the laboratory compatibility plugin enabled, the Run page reports a data issue when collected curriculum metrics lack a mapping, or the configured `tag_pattern` matches none of the collected metrics. Empty logs are not flagged. This diagnostic does not pause remote training.

## Checkpoint snapshots

The laboratory compatibility plugin can read trusted complete checkpoints. Generic installations disable this by default; explicitly enable both the plugin and checkpoint_enabled. The interpreter must support weights_only=True; unsafe pickle fallback is never used.

```yaml
plugins: [plugins.my_lab]
```

See `examples/` for fields and category ordering. Reading still consumes CPU, RAM and disk I/O. Do not enable it for unknown checkpoints. Snapshot intervals are not per-update telemetry.

Curriculum curves with fewer than 50 points use steps and point markers. Mean plots have constrained width; distribution plots label the actual snapshot step and sampled level count. Plugin-specific notes render only for an enabled curriculum page plugin.

Level trends default to 0–100% stacked area shares from valid per-level counts at the same step. Raw counts remain selectable. Missing levels or zero totals leave gaps; mean-only logs do not fabricate distributions.

Curriculum patterns match the whole tag. The optional terrain plugin resolves explicit aliases to one series family per terrain. Ordinary descent, high descent, and open stairs have separate entries. When split statistics exist, the combined descent alias is hidden from the metric selectors. Raw series remain queryable by tag.
