# Connect custom training metrics

If your trainer already writes TensorBoard, CSV, JSONL or supported text logs, start with `iterlens add /path/to/logs`. Set `metrics_profile` on a run to choose its main metric and default charts. Use the writer below to add new scalar logging. For custom formats use a monitor plugin.

## Check a three-point run

Use Bash in the directory containing the wheel with a Python 3.10+ virtual environment active. The example uses a temporary workspace. Keep the printed path for the second terminal.

```bash
python -m pip install ./iterlens-0.4.0-py3-none-any.whl
work="$(mktemp -d)"
cd "$work" || exit 1
pwd
python - <<'PY'
from iterlens import MetricWriter

with MetricWriter("run/metrics.jsonl") as writer:
    for step in range(1, 4):
        writer.log(step, {
            "val/score": step / 10,
            "train/loss": 1 / step,
            "debug/batch_ms": 14 + step,
        })
PY

cat > monitor.yaml <<YAML
plugins: []
cache_dir: ./cache
poll_interval_sec: 2
servers:
  - name: workstation
    ssh_host: local
    runs:
      - path: "$PWD/run"
        source: jsonl
        log_glob: "metrics.jsonl"
        metrics_profile:
          primary: val/score
          direction: max
          pinned: ["train/loss"]
          hidden: ["debug/*"]
        metric_rules:
          - match: "val/score"
            category: other
            canonical_key: validation.score
            label: Validation score
YAML
iterlens start --config monitor.yaml --port 8769
```

Open the [local dashboard](http://localhost:8769), find the run and open its detail page. Look for `val/score` at step 3 with value 0.3 and a training loss chart. Bash expands `$PWD` in this example. Use an absolute directory in a hand-written configuration file.

Leave the page open. In a second terminal activate the same environment, change to the printed directory and execute this Python snippet. The next collection and refresh should show a fourth point with value 0.41. Ctrl+C stops the example server.

```python
from iterlens import MetricWriter

with MetricWriter("run/metrics.jsonl") as writer:
    writer.log(4, {"val/score": 0.41, "train/loss": 0.24})
```

## Log from a training loop

In a separate trainer environment use `python -m pip install --no-deps ./iterlens-0.4.0-py3-none-any.whl`. Install the full dependencies on the monitoring machine. Other languages can append UTF-8 JSONL directly.

- Keep a single `MetricWriter(path)` open per file. Close it at shutdown or use a context manager. In distributed jobs aggregate values on rank zero. Log at the reporting interval to avoid synchronizing GPU values every simulation step.
- `log(step, metrics, wall_time=...)` validates a record before appending one flushed line. Tags can be sampled at different rates. Use integer steps from 0 through 9007199254740991. Continue the counter when resuming. Use a new directory for a new run.
- Pass a nonempty mapping with printable, case-sensitive tags of 1 to 512 characters and finite real scalar values. Booleans, NaN and infinities raise `ValueError`. The reserved keys are `step`, `_step`, `iteration`, `timesteps`, `total_timesteps`, `wall_time` and `_timestamp`.
- Optional `wall_time` is Unix seconds and defaults to the time of writing. External JSONL without timestamps uses collection time. Nested objects in external records flatten to dotted names. Terminate each line with a newline.

## Per-run defaults

| Setting | Behavior |
| --- | --- |
| `metrics_profile.primary` | Exact raw tag. An unobserved tag waits for a sample. Saving a choice in run details overrides it. Clear the field and save to restore the configured default |
| `metrics_profile.direction` | Requires primary. One of `max`, `min` or the default `observe` |
| `metrics_profile.pinned` | Ordered patterns with `*` and `?`. The default board puts the primary metric first and displays up to eight charts |
| `metrics_profile.hidden` | Omit matches from the default board. Samples stay available. Saved layouts take priority |
| `metric_rules` | Run rules precede global rules. First match wins. Set category, display label and canonical key |

Assign the same canonical key only to metrics with compatible units, aggregation and meaning. Check whether the axis counts updates, samples or environment steps. Restart the local monitor after editing YAML. See the metric normalization chapter for supported categories.

## HTTP integration

After the extra sample this single-run example prints `[4, 0.41]`. Use `q` and `offset` on `GET /api/run-list` for larger workspaces. Use the returned ID and URL-encode the raw tag.

```python
import json
from urllib.parse import urlencode
from urllib.request import urlopen

def read(path, **query):
    url = "http://localhost:8769/api/" + path
    with urlopen(url + "?" + urlencode(query), timeout=10) as response:
        return json.load(response)

(run,) = read("run-list")["runs"]
rid = run["id"]
assert read("run-selection", id=rid)[0]["primary"]["tag"] == "val/score"
curve = read(f"runs/{rid}/scalars", tag="val/score", x="step", max_points=1000)
print(curve["points"][-1][:2])
```

- `GET /api/runs/{id}/tags` lists raw tags and descriptors. The first two fields of a curve point hold the chosen horizontal coordinate and value. Check sample counts before computing statistics from a downsampled curve.
- Send `{"tag":"train/loss","direction":"min"}` to `PUT /api/runs/{id}/primary` to save a local preference. Use an observed tag or `{"tag":""}` to clear it.
- The update event on `GET /api/stream` signals a new read. The active tab coalesces updates every five seconds and polls about every fifteen seconds without events. Returning to the foreground or reconnecting also triggers a check. Manual refresh works while automatic refresh is paused. Collection intervals and transfer backlogs add latency.
- Inspect the [local API schema](http://localhost:8769/docs) for other endpoints.

## Monitor plugins

Install an importable `my_metrics` module in the monitoring environment. Add `plugins: [my_metrics]` at the top level. Use `source: scores`, remove the example log glob and metric rule overrides, and write to `values.ndjson`. Enable reviewed code only. It runs with the monitor process permissions.

```python
from iterlens.plugins import JSONLParser, Registry

MONITOR_API_VERSION = 1

def register(registry: Registry):
    registry.register_parser("scores", JSONLParser, log_glob="*.ndjson")
    registry.register_metrics(lambda tag: {
        "category": "other", "canonical_key": "validation.score", "label": "Score"
    } if tag == "val/score" else None)
    registry.register_page("inventory", lambda db, run_id: {"metrics": db.tags(run_id)})
```

For a custom line format, subclass `LineParser`, call `super().__init__(db, {"source":"scores"})`, set `source_type = "scores"` and implement `read_line(line, state, wall)`. Return `[(tag, step, value, time_seconds)]` or an empty list. Keep the incremental cursor in the base class and use JSON-compatible state. A metric resolver returns `None` for unknown tags. A page provider takes the database and run ID and returns JSON data available in Data sources and at `GET /api/runs/{id}/pages/inventory`.

API version 1 accepts legacy modules without a version. Incompatible versions, conflicting parser names and duplicate page names fail at startup. See `examples/plugin.py` and `backend/tests/test_source_integration.py` for an executable example.

## Troubleshooting

- No run visible yet? Check the directory, file glob, permissions and final newline. SSH paths must be absolute on the remote machine.
- Missing main metric? Check the raw tag spelling, configuration level and saved overrides. Check tags before scalars.
- Charts retain the last successful data on read failure and retry on refresh. Check the collection timestamp if a manual refresh leaves the same values. Review reports, logs and screenshots before sharing.
