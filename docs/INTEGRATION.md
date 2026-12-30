# Connect your training run to IterLens

[Custom metrics API and tutorial](en/14-integration.md)

[中文](INTEGRATION.zh.md) · [Installation](../README.md) · [Metric rules](en/04-metrics.md) · [Model selection](en/13-analysis.md)

Build the frontend once from the project root. If the trainer already writes TensorBoard events, CSV, JSONL or console logs, point the monitor at those files. The trainer runs independently of the monitor.

## Check the integration with two samples

Use a fresh example directory. The commands below create local files and a separate monitor configuration.

```bash
mkdir -p artifacts/quickstart/run
printf '%s\n' '{"step":1,"my_return":2}' '{"step":2,"my_return":3}' \
  > artifacts/quickstart/run/metrics.jsonl
.venv/bin/iterlens add artifacts/quickstart/run --config artifacts/quickstart/config.yaml --yes
.venv/bin/python -m backend --config artifacts/quickstart/config.yaml --port 8769
```

Open [Runs](http://localhost:8769/#/runs), select `run` and find `my_return`. The first two points should be 2 and 3. Append a third point in another terminal and wait for the next collection and browser refresh.

```bash
printf '%s\n' '{"step":3,"my_return":4}' >> artifacts/quickstart/run/metrics.jsonl
```

For a real run, use `.venv/bin/iterlens add /path/to/run --config config.yaml` and review the detected sources before confirming. A non-interactive invocation defaults to preview. Use `trainer:/srv/runs/experiment-1` for a remote directory, with `trainer` configured as a read-only SSH alias.

## Specify the source and metric semantics

Use an absolute run path. The example below is a standalone configuration. Relative cache paths resolve against the configuration file's directory.

```yaml
cache_dir: ./cache
servers:
  - name: workstation
    ssh_host: local
    runs:
      - path: /srv/runs/*
        source: jsonl
        log_glob: metrics.jsonl
        config_search_up: 0
        metric_rules:
          - match: my_return
            category: reward
            canonical_key: reward.mean
            label: Mean return
```

- End each JSON object with a newline. Use an integer `step` greater than or equal to zero and numeric metrics. Optional `wall_time` uses Unix seconds. A partial final line waits for the next collection.
- `source: auto` discovers built-in formats. Each source in a directory has its own cursor. Use an explicit format and `log_glob` to narrow scanning when the file layout is known.
- Rules apply in this order — run, global, plugin, built-in alias, then keyword fallback. The monitor retains raw names and values. Check reward scales, protocols and step units before comparing matching canonical names.
- A configuration change triggers a reload. Invalid configuration leaves the last working settings active. Changing `cache_dir` or editing a plugin's Python code requires a monitor restart.
- Find run IDs at `/api/run-list`. Inspect aliases at `/api/runs/{id}/tags` and samples at `/api/runs/{id}/scalars?tag=my_return`. Visit `/docs` for the API schema.

## Add a custom format

Try the included [example plugin](../examples/plugin.py). Set `plugins: [examples.plugin]` at the top level and `source: custom_jsonl` on the run. Remove the `log_glob` and `metric_rules` overrides. Write a line such as `{"step":1,"my_accuracy":0.75}` to `values.ndjson`. In the run's data sources, expand `metric_inventory` to see `experiment.accuracy` and `Accuracy`.

| Change | Extension point |
|---|---|
| File pattern or parser | `register_parser(name, factory, log_glob=...)`. The factory receives the local database. Reuse a line parser for cursors and incomplete lines |
| Metric mapping | `register_metrics(resolver)`. Return `None` for unhandled tags |
| Additional data | `register_page(name, provider)`. The provider takes `db, run_id` and returns JSON-compatible data |
| Status, curriculum or evaluation | See the optional fields in [Registry](../backend/plugins.py). Basic collection needs no plugins |

Plugin configuration loads executable Python. Enable reviewed modules only and keep remote probes read-only. Keep secrets outside logs and configuration search paths. Browser privacy controls affect presentation. Check the actual files before sharing source.

## Optional external checkpoint selection

Each run can use its own rule. Under **Evaluation and records**, expand **Connect an external selector** for a template with the run ID. Give an agent the template, metric directions, cases and retention limits. Keep scoring outside the monitor and reserve held-out data for confirmation.

A trusted plugin can register `register_page("selection", provider)`. Its callback accepts `db, run_id`. The UI reads `GET /api/runs/{id}/pages/selection` and shows the supplied order and reasons. Return `None` for runs without a rule.

To use the [read-only example](../examples/selection.py), set `ITERLENS_SELECTION_DIR` to a trusted local directory in the monitor environment. Add `examples.selection` to the existing plugin list and restart the monitor after configuring the environment. Publish reports by atomically replacing `<run_id>.json` from a temporary file in that directory. The example accepts up to 64 KiB. Keep secrets, paths and executable code out of reports.

```json
{
  "version": 1,
  "run_id": "REPLACE_WITH_RUN_ID",
  "split": "dev",
  "protocol": "accuracy-latency-v2",
  "objective": "Minimize latency at accuracy >= 0.95",
  "candidates": [
    {"step": 2400, "reason": "0.962 accuracy, 16 ms p95 latency"}
  ]
}
```

Replace the ID with the actual run ID. Use version 1, split `dev` and up to 20 distinct non-negative safe integer steps. Protocol, objective and reasons each require 1–500 characters. An empty list means no candidates qualified. Unlisted checkpoints are marked unconfirmed. Reports load on the evaluation page, on new training data, or with a manual record refresh. The monitor never deploys or deletes models.

## Code map and validation

| Responsibility | Files |
|---|---|
| Service composition, reloads and events | `backend/app.py`, `runtime.py`, `api/` |
| Detection, file discovery and transfer | `backend/sniffer.py`, `remote_discovery.py`, `transport.py` |
| Collection, cursors and configuration snapshots | `backend/collector.py`, `parser.py`, `text_parser.py`, `run_config.py` |
| Storage, aliases, list views and charts | `backend/db.py`, `schema.py`, `metrics.py`, `overview.py`, `summary.py`, `series.py` |
| Evidence, records and checkpoint ranking | `backend/lab.py`, `research.py`, `frontend/src/analysis/` |
| Browser routing, preferences, overview, run detail and charts | `frontend/src/app/`, `overview/`, `runs/`, `charts/` |
| Shared controls, API client and styles | `frontend/src/components/`, `lib/`, `styles/` |

After building the frontend, run the [checks](../README.md#checks). `frontend/scripts/verify-generic.py` starts a temporary local service, reads eight fixtures and checks cross-framework comparison. See [test_source_integration.py](../backend/tests/test_source_integration.py) for a minimal plugin regression test.
