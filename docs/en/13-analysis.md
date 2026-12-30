# Training analysis and evaluation

## Health and performance

Open **Needs attention** to inspect new status changes, slowdowns, numerical problems, low task rates and resource pressure. Acknowledgement is local to the browser. Pauses older than an hour, records without dates and events older than 24 hours appear in history. Multiple alerts can belong to one run. Alerts never control training.

The progress bar follows the reported iteration. The step in **Statistics and notes** marks the last main metric observation. They can differ during ingestion. The compact graph covers the latest 1,000 steps and has its own vertical scale. Mean and standard deviation use the latest two non-overlapping windows of 500 observations.

| Signal | Evidence |
|---|---|
| Regression | The mean worsens by more than 15% of the magnitude of the prior mean, accounting for reward or distillation loss direction |
| Speed | Seconds per step across 100 sampling intervals rise by over 40% |
| Ingestion | Remote log activity is more than five minutes ahead of ingestion, or the main metric trails by more than ten minutes |
| Checkpoints | At least three usable intervals, and a gap of more than twice the recent median between numbered files |
| Resources | Less than 5 GiB available RAM or 10 GiB free disk, projected exhaustion in under 24 hours, or over 98% VRAM use |
| Handoff | Explicit student authorization and no recent student log in the same group 30 minutes after teacher completion |

Check task definitions and sample coverage before interpreting low training rates. Low GPU load does not establish availability. Resource history keeps the last online sample per minute for seven days. Disk refers to the sampled directory's filesystem. Completion estimates extrapolate recent main metric timing including pauses. Incompatible or stale records leave the estimate blank.

The daily report covers the observed step interval over the past 24 hours, recent mean changes, updated held-out files by modification time and active alerts. Step resets are flagged. Use the footer to enable local notifications. Keep this page open with automatic refresh enabled. A daily reminder appears on the first refresh after 8 AM local time. No server information is included.

## Boards and charts

- Core view selects up to eight metrics. Search expands matching groups. Select metrics, add favorites, drag to reorder or use the arrow controls, and choose full width where useful.
- Layouts belong to individual run IDs. The board menu supports explicit defaults for runs of the same type, named templates, JSON import and export, and manual loading of legacy preferences. List filters, pagination, metric searches and zoom persist in this tab.
- Line statistics and exponential smoothing use the original observations in the requested window. Plot sampling comes afterwards. Step mode takes the latest write at each step. Time mode keeps writes in chronological order. Nonfinite samples break the EMA. Rolling windows require complete data. Relative change divides the difference by the magnitude of the preceding mean and is undefined for a zero denominator.
- Open **Interval analysis and export**. Read the zoom range or enter inclusive bounds. Compute A and then B to see the difference between means. Recompute after changing the window or data. Time input uses Unix milliseconds. Raw CSV wall times use seconds.
- Export the statistics or the observations for a single curve. Figures use the current query window and smoothing. Edit the title, units, labels, colors and white background. Choose SVG, 3× PNG or the browser print dialog for a PDF report. Review exported identifiers before sharing.

Disk warnings apply to the sampled filesystem. The monitor matches active runs by server and device, without attributing writes to them. The forecast uses the first and last five-sample medians in up to six hours of observations. It requires at least 31 samples over 30 minutes, a decline in both halves and a net drop of at least 0.05 GiB. A change of device, a gap over five minutes or a gain of at least 0.5 GiB starts a new window.

## Comparing phases

Compare prioritizes shared primary, starred and pinned metrics. Open **Find a metric** to combine space-separated terms, categories and **Shared only**. Each result shows coverage across selected runs. Missing series stay blank. Enter selects a unique match or focuses the first match. Escape returns to the chart. **Chart settings** contains axis and sampling options. The baseline statistics and configuration diff follow the plot.

Select runs and open Compare. Use original steps or timestamps, steps relative to the resume manifest or first main observation, elapsed minutes including interruptions, estimated environment interactions or cumulative budget percentage. Interaction estimates assume a constant product of environment count and rollout length. Adjust the origin and rate when needed. Different reward scales can invalidate direct comparisons.

## Curriculum and lineage

Each terrain row uses a common step for the observed levels. Click any row or press Enter on a terrain button to open its charts. A check marks the selected terrain. Use the dropdown or arrows above the charts to switch terrain. Choose “Back to distribution” to return to the selected row. The median is the first level reaching 50% cumulative share. High levels start at L7. The change uses a complete snapshot exactly 500 steps earlier. Fixed and progressive groups require explicit telemetry. Promotions and demotions cannot be inferred from a net change.

Check two or more terrain rows to overlay their mean-level series. The highest occupied level describes the snapshot only. Mean differences require complete snapshots exactly 500 and 1,000 steps earlier. Plateau watch checks the trailing range of raw means across at most 2,000 steps. A range under 0.05 for 500 steps is flagged. Gaps over 50 steps break the streak. Quotas and level caps can also yield a flat trace.

Stair maneuvers separate fixed review slots from progressive ones. Historical reconstruction requires a verified allocation and matching totals. Window rates divide new successes by new episodes in (start, end]. Only unambiguous integer counts are used. Missing boundaries, gaps over 25 steps, resets and empty intervals are labeled separately. The plugin prefers training scalars and can fill missing history from update logs matched to a committed checkpoint. Training counters and independent evaluations are separate.

**Training history** in **Evaluation and records** shows the resume path, manifest solver and hash, available parent differences, and a timeline of configuration captures and gaps. A unique path is required to follow a parent. The chain is limited to 12 links. No weight file is opened. Check discrepancies between notes, configuration and inferred metadata. A gap alone cannot establish an interruption.

## Selecting checkpoints

Use a configured local plugin or import the JSON format shown on the page. Data stays in page memory. The run ID must match. The limit is 8 MB and 50,000 episodes. Use dev1, dev2 or test, binary success and optional binary clean flags. A distinct trial string can distinguish repeated independent trials.

Use development splits for selection and held-out trials for confirmation. Filter terrain, level and speed. Choose a baseline, minimum count and optional clean-success requirement. For multiple terrains, set a protected terrain and maximum drop in percentage points. Comparisons require matching scenes. Rates are episode-weighted and Wilson 95% intervals assume independent trials. Repeated layouts may reduce effective sample size. The highest observed rate alone does not demonstrate superiority.

The matrix and the results table apply the same comparison for each terrain and split. The default minimum is 10 episodes with zero percentage points of tolerated decline. Missing or unmatched evidence is labeled. An observed drop beyond tolerance is a regression. Acceptance uses a separate optional success-rate threshold. Shortlisting requires a win, sufficient paired evidence, retention on both target and protected terrain, and meeting any threshold. An empty cell only indicates no indexed results for these filters.

The optional robot evaluation plugin checks paired screen results against the export, plan digest, robot profile, scenes and seeds. Checkpoints are ranked within one protocol by obstacle completions, flat controls, fewest combined position and velocity violation frames, then clean completions. Each quantity counts once per affected 5 ms frame including controls. A dash marks missing limit records. Select a model for episode evidence. These cached development screens do not establish full coverage or hardware readiness.

Select a checkpoint to inspect reasons and episodes. Local video playback requires manual file selection. A matching filename does not verify contents.

## Revisiting an analysis

The overview compares visible stages across visits in this browser. It lists new checkpoint and screen IDs. A verified, progressing successor can move an earlier interruption to history. Use the metric toolbar to pin up to three charts to a run card. The course table can sort by mean, change, advanced share or narrow span. Automatic alignment accounts for unequal starting steps and known differences in samples per update.

Copy analysis link saves view settings in the URL fragment. Share only within the same monitor and with authorized readers. Privacy mode hides the action. Imported episodes and videos stay local. Chart zoom and recent windows follow live data. Export a fixed interval for reproducibility.

## Selection, regression review and extension estimates

Open **Evaluation and records**. **Evaluation results** lists the last five non-reference development screens by step. Counts cover main episodes. See the detailed view for any additional protection cases. Coverage counts only evaluated checkpoints from the listed inventory. Incomplete and invalid records are separate. Expand **Detailed analysis and ranking** or **Inspect development ranking and changes** for diagnostics. Select **Estimate budget** for time estimates.

**Connect an external selector** provides a template for this run. Choose **Copy instructions for an agent** to copy it with the integration requirements. Privacy mode substitutes a placeholder for the ID and hides the copy action. Give it and the experiment goals to an agent to build a development-set selection tool. The monitor displays the given candidates and reasons in order. See `docs/INTEGRATION.md` for a provider example.

 The development leader follows the current evaluation protocol. The latest evaluated checkpoint is paired with the leader, or with its predecessor when it leads. Losses and gains are listed separately. Case changes describe observations. A failure label alone cannot establish the cause of a regression. Held-out results are ordered by checkpoint and excluded from selection and extension guidance.

For a task-independent comparison, use **Import evaluation JSON** and substitute the displayed run ID. The browser keeps the file on this page and accepts at most 8 MB and 50,000 scores. It checks the run ID, split, numbers and matching case sets. The producer is responsible for model identity, protocol and split provenance.

```json
{
  "run_id": "demo",
  "protocol": "validation-v1",
  "metric": "error",
  "direction": "min",
  "split": "dev",
  "scores": [
    {"step": 100, "case": "A", "value": 0.3},
    {"step": 100, "case": "B", "value": 0.5},
    {"step": 200, "case": "A", "value": 0.2},
    {"step": 200, "case": "B", "value": 0.6}
  ]
}
```

Use one metric, protocol and split per file. Every step has one finite value for each case ID. Cases carry equal weight. Here the mean stays flat while A improves and B declines. Set direction to `min` or `max` and split to `dev` or `test`. Trusted plugins can return the complete object above in the `scores` field of the existing `evidence` hook. Specialized adapters own their ranking criteria.

Extension guidance checks the latest three distinct observations and several historical windows within the protocol. Check for newer unevaluated saves, missing evidence, failed guards and declining cases first. Two consecutive improvements with the latest checkpoint at the top can warrant a short extension and retest. This heuristic does not predict future gains. Closely spaced checkpoints may be correlated.

Extra steps add to the original target. Timing uses manual input, then run metadata, then elapsed time divided by steps over the last 100 primary metric intervals. That fallback needs monotonic timestamps, gaps under ten minutes and a final step within three updates of progress. A missing target allows only the additional time estimate. The calculator leaves training and scheduling untouched.

## Model library

Open **Models** to inspect the inventory. Expand **Selection tools** to choose a run, select a cohort or import scores. No cross-run ranking is selected by default. Each checkpoint belongs to a run and a step. The library separates protocols and exact case sets. A registered checkpoint name is evidence of a listing only. The collector keeps up to 200 step numbers. Historical evaluations can outlive files. Check the actual artifact and hash before reuse.

For generic tasks, import one development score file per run and metric, following the example above. The optional version field is `version: 1`. Case IDs must include the relevant scene, seed and repetition. Change protocol IDs when the dataset or conditions change. The library merges metrics by run and step only within the same protocol and case set. Conflicting directions, unknown runs, duplicates and held-out files reject the import and preserve previous results. The page accepts 24 files up to 8 MB combined, with 2,000 checkpoints and 12 metrics per imported group.

Move a metric up to prioritize it. Set a minimum for maximization, a maximum for minimization or a permitted decline relative to a protected baseline. Use original units. Zero forbids any decline and blank fields impose no limit. Without thresholds the list is a ranking only. Pareto membership requires complete measurements and no eligible alternative at least as good on all criteria and better on one. Search and stage filters affect display only. Changing the task resets the page rules and retains flat controls. CSV includes all filtered rows, goals, decisions, priorities, thresholds and baseline.

Choose a run in **Ranking scope** or follow **Rank by run goals** from the evaluation page. Save up to eight named goals per run. Only its checkpoints compete. Other runs may supply a specific baseline from the same protocol and cases. For example, prioritize latency and allow zero accuracy loss against a baseline. Add a second goal prioritizing accuracy to see both choices. Each card shows the first metric’s value. Ties use all ranked metrics.

Uncheck a metric to display it without ranking or thresholding it. Required cases and metrics in the study still apply. Missing requirements, unavailable baselines or an empty eligible set leave the goal without a leader. Confirm name hints manually. A baseline in free text never selects a checkpoint. For unmeasured goals, record objectives and retention intent or import custom development scores.

Table deltas are candidate minus baseline in original units. Switching tasks resets the draft. Global rules and unsaved edits are temporary. Saving a goal stores the rules and a fingerprint of case identities. Manual scores and individual cases stay in the tab. Reimport development files with matching protocol, cases, metric names and directions to restore the ranking. Open via localhost or HTTPS for browser fingerprint support.

## Targets, diagnostics and research records

The local monitor stores the optional research record in SQLite separately from notes. Record objectives, baselines, changes, expected outcomes, conclusions, next steps and retention intent. A retention mark does not protect files. Copy drafts before refreshing after a revision conflict. Keep credentials out of these records.

Enter required task IDs exactly as used by the evaluation. Generic scores accept case IDs and metric names. Name hints need confirmation. A matched name alone cannot establish adequate evidence. Compare paired changes by terrain, level, speed or seed. Deltas are candidate minus baseline. Limit frames on different axes can overlap. Recorded reasons, configuration changes and log gaps help investigation without establishing causality. The review report follows the default comparison. Export custom pair changes separately.

Progress windows span 500, 1,000, 2,000 and 5,000 updates. Paired robot screens retain the later of adjacent steps for trends. Endpoint changes require three observations covering at least 80% of the window. This heuristic does not guarantee independence. Enter the GPU count and mean seconds per step for an estimated directional gain per GPU hour. Review different hardware, stages or interruptions separately.
