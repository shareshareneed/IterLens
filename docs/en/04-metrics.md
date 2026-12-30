# Metric normalization and custom rules

## Original observations remain intact

Raw tags and numeric values remain unchanged. Separate descriptors store canonical_key, category and label. Unknown names go to Other metrics and remain plottable.

Priority: Run rules, global rules, plugin/built-in aliases, keyword fallback. Categories: reward, episode_length, loss, entropy, lr, perf, noise, curriculum and other.

## Custom rules

```yaml
metric_rules:
  - match: "my_return"
    category: reward
    canonical_key: reward.mean
    label: Mean return
  - match: "^diagnostic/.*$"
    type: regex
    category: other
```

The default match is a case-insensitive glob. Use `type: regex` or a `re:` prefix for regular expressions. Rule changes do not rewrite original observations.

## Cross-framework comparison

Enable canonical comparison on Compare. A shared canonical_key does not align reward scales, environment counts or Step units. Distinguish updates from transitions.

The hyperparameter difference table reads Run configuration and git metadata and only lists differing fields. Missing is distinct from explicit null.

## Default visibility and curves

The core board starts with up to eight metrics, prioritizing primary training signals. Expand tag groups, search, choose a preset or select individual items. Profile pins and hidden rules still guide selection.

A /time variant is folded only if its suffix-free counterpart exists in the same category. Step/time on the original chart uses that metric's step/wall_time, without merging sources or removing observations. The old metric_rules list remains supported; configure suffixes using:

```yaml
metric_rules:
  duplicate_suffixes: ["/time"] # [] disables duplicate folding
  rules:
    - {match: "my_return", category: reward, canonical_key: reward.mean}
```

Reward, episode length and loss default to EMA 0.6. Each run and the comparison view have independent preferences. Zero disables smoothing. The raw overlay can be hidden separately. Ignore extremes adjusts the y-axis to the 1st–99th percentiles of raw observations with a margin. Outlier counts use each curve's own bounds.

See [Training analysis and evaluation](13-analysis.md).
