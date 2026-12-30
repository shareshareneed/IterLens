# IterLens · 迭镜

[中文接入指南](docs/INTEGRATION.zh.md) · [Connect your trainer](docs/INTEGRATION.md) · [User guide](docs/README.md)

Monitor training in real time and compare experiments across machines. IterLens reads local logs or collects them over SSH and keeps their history in a local SQLite database. You can compare metrics, resource usage, configuration changes and evaluations in your browser. The collector needs only read access and installs no remote service.

## Bring your own metrics

The [中文接入教程](docs/zh/14-integration.md) and [integration tutorial](docs/en/14-integration.md) include a runnable local workspace and HTTP checks. The same chapter ships in the dashboard under Guide.

```python
from iterlens import MetricWriter

with MetricWriter("run/metrics.jsonl") as writer:
    writer.log(1, {"train/loss": 0.26, "val/score": 0.84})
```

The writer uses only the standard library. The monitor handles file discovery, history and HTTP reads. Choose a primary tag and visible charts per run with `metrics_profile`. Reviewed Python extensions use `iterlens.plugins` API version 1. Installation and core monitoring work without plugins.

## Install a release

In a Python 3.10+ virtual environment, install the downloaded wheel and try a temporary dashboard.

```bash
python -m pip install ./iterlens-0.4.0-py3-none-any.whl
iterlens demo
```

Open [the demo](http://localhost:8768) to compare two synthetic runs and their evaluation cases. In a writable workspace run `iterlens start` to create a blank dashboard. Use `iterlens add /path/to/logs` from that same directory to connect your own logs. The wheel includes the browser interface. To build both release files from clean source, install setuptools and the frontend dependencies and run `python -m scripts.build_release`.

## Run from a source checkout

Use Python 3.10+, Node 18+ and npm on Linux. Remote collection also uses OpenSSH and Python 3 on the remote host. The collector can use rsync when available. You can run the dashboard on a CPU-only laptop.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e .
npm --prefix frontend ci
npm --prefix frontend run build
.venv/bin/iterlens demo
```

Open the [local demo](http://localhost:8768). It generates synthetic data with privacy mode enabled and needs no SSH settings. To monitor a real run, open another terminal in this directory and replace the example path with the directory that contains your logs.

```bash
.venv/bin/iterlens add /path/to/run --config config.yaml
.venv/bin/iterlens start --config config.yaml
```

Review the detected sources and confirm before starting the service. The [dashboard](http://localhost:8765) and [API reference](http://localhost:8765/docs) use the same port. [config.example.yaml](config.example.yaml) shows explicit rules. The editable installation serves the frontend from this checkout.

For development, run `npm --prefix frontend run dev` with the backend on port 8765. See the [code map](docs/INTEGRATION.md#code-map-and-validation) for the React, FastAPI, parser and plugin entry points.

## Catching up after a disconnect

The collector uses spare time before the next scheduled poll to rotate through unfinished transfers on each host. The read-only SSH fallback appends up to two 2 MiB chunks per turn. TensorBoard parsing can publish complete events before the download finishes and yields after 50,000 records per file. An incomplete event waits for the remaining bytes. Other formats keep their existing complete-download parsing behavior.

The status file and curriculum snapshots can show newer steps than the scalar curves during catch-up. A service restart keeps cached bytes and replays event records with duplicate suppression. Leave the monitor running while it catches up.

## Discover a run with `iterlens add`

```bash
.venv/bin/iterlens add user@host:/srv/training/run --config config.yaml
# Equivalent without installing the console entry point:
.venv/bin/python -m iterlens add user@host:/srv/training/run --config config.yaml
# Optional: --port 2222 --name node-a --simulator MuJoCo
```

The command reads the directory, prints each detected source, confidence, framework guess and proposed configuration, then asks for confirmation. In a non-interactive terminal it is preview-only unless explicitly passed `--yes`. Adding only writes local configuration. Local paths are supported as well. Paths added by the CLI are literal, so spaces, quotes and shell metacharacters do not turn into commands. Manually configured `path` globs keep the old glob behavior.

Sources:

| Source | Detection / reading |
|---|---|
| TensorBoard | `events.out.tfevents.*`; scalar and single-element numeric tensor events |
| CSV | `step` or common timestep columns, including SB3 `progress.csv` |
| JSONL | numeric objects, nested numeric fields flattened; `step`, `_step`, `iteration`, timestep keys |
| Console text | iteration lines and numeric `name: value` blocks; existing patterns mode and auto mode |
| W&B local | directory/datastore signature, local `wandb-summary.json`, exported JSONL and TensorBoard |
| Unrecognized | retained in the run list with a reason and troubleshooting suggestions |

One directory may have multiple sources. Each keeps its original stable run ID and independent parsing cursor. The Run page can optionally combine same-directory sources; duplicate raw tag names prefer the current source rather than double-counting them. `source: auto` discovers source types on subsequent scans. Unrecognized directories are probed again, so enabling a logger later makes them usable without losing history.

W&B binary `.wandb` history is **recognized but not decoded**; export history as JSONL or enable TensorBoard. A summary is a single snapshot, never a fabricated historical curve. JSONL without a step uses the sample ordinal; text without an explicit iteration uses numeric blocks separated by blank lines. These fallback axes are not PPO updates.

The detector guesses `rsl_rl`, `sb3`, `rl_games`, `skrl` or `unknown`; the framework guess is informational, not a prerequisite for reading metrics. Simulator labels are optional, explicitly overridable, or inferred from directory/config evidence (Isaac Lab/Gym, Genesis, mjlab, MuJoCo). Uncertain labels remain null. Detection reads bounded file samples and cannot identify every framework/version reliably.

## Metric normalization without losing original names

The `points` table, original tag names, scalar values, primary keys and existing scalar API are unchanged. A separate `metric_descriptors` table stores each raw tag's `canonical_key`, `category`, `label`, and rule source. Old rows are classified lazily; no history replay or destructive migration is required.

Priority:

1. Run-level `metric_rules`, then global `metric_rules`.
2. Explicit plugin aliases, then sourced built-in aliases.
3. Keyword fallback; unmatched tags are always `other` and remain queryable/plottable.

Supported categories: `reward`, `episode_length`, `loss`, `entropy`, `lr`, `perf`, `noise`, `curriculum`, `other`.

```yaml
metric_rules:
  - match: "experiment/*return*"       # case-insensitive glob
    category: reward
    canonical_key: reward.mean
    label: Experiment return
  - match: "^custom_loss/.*$"
    type: regex                      # or prefix match with re:
    category: loss
    label: Custom loss
```

Changing rules reclassifies descriptors without rewriting raw samples. An unrecognized metric name never causes data loss. Run pages group metrics by category. On Compare, enable “按标准指标跨框架对比” to select shared canonical keys; raw-tag comparison remains available. Reward components and evaluation returns are not silently conflated with mean training return; time/iteration aliases with a different x-axis keep distinct keys. **Matching canonical names does not align reward scales or update-vs-transition units.**

Alias spellings were checked against official source/docs, not inferred from framework names. Each alias exposes its source URL in `/tags`:

- [rsl_rl current logger](https://github.com/leggedrobotics/rsl_rl/blob/main/rsl_rl/utils/logger.py) and [pinned v2.3.3 runner](https://github.com/leggedrobotics/rsl_rl/blob/v2.3.3/rsl_rl/runners/on_policy_runner.py): `Training/mean_reward`, `Train/mean_reward`, `Mean reward`, episode length, performance, losses and noise.
- [SB3 logger](https://stable-baselines3.readthedocs.io/en/master/common/logger.html): `rollout/ep_rew_mean`, `rollout/ep_len_mean`, `train/value_loss`, entropy loss, learning rate, standard deviation and `time/fps`.
- [rl_games](https://github.com/Denys88/rl_games/blob/master/rl_games/common/a2c_common.py): `rewards/step`, `episode_lengths/step`, `losses/a_loss`, `losses/c_loss`, entropy, KL and learning rate.
- [skrl agent](https://github.com/Toni-SM/skrl/blob/main/skrl/agents/torch/base.py) and [PPO](https://github.com/Toni-SM/skrl/blob/main/skrl/agents/torch/ppo/ppo.py): `Reward / Total reward (mean)`, `Episode / Total timesteps (mean)`, `Loss / Policy loss`, value/entropy loss, standard deviation and learning rate.
- [Isaac Lab rewards](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/managers/reward_manager.py) and [curriculum](https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/managers/curriculum_manager.py): `Episode_Reward/<term>` and `Curriculum/<term>`.
- [IsaacGymEnvs](https://github.com/isaac-sim/IsaacGymEnvs/blob/main/isaacgymenvs/train.py) uses rl_games; [Genesis locomotion](https://github.com/Genesis-Embodied-AI/Genesis/blob/main/examples/locomotion/go2_train.py) and [mjlab runner](https://github.com/mujocolab/mjlab/blob/main/src/mjlab/rl/runner.py) use rsl_rl. MuJoCo is a simulator and does not itself define a common PPO metric namespace; its training framework determines the names.

## Run metadata and differences

Best-effort reads of `params/*.yaml`, `config.yaml`, local W&B config and git HEAD/ref are added to run metadata. Broken, absent, oversized or unreadable files are ignored. YAML is parsed locally if remote Python has no PyYAML. Common credential keys are redacted; this is not a guarantee that every possible secret name can be recognized. Do not put secrets in experiment metadata.

Compare includes “训练配置差异”: flatten configuration fields and list only keys whose values or presence differ. Missing values show `—`; a missing parameter is distinguished from an explicit null. Framework, simulator and git commit are visible on the Run page.

## Optional plugins

Nothing is imported from a plugin unless explicitly enabled in trusted local configuration:

```yaml
plugins: [examples.plugin]
```

The [sample plugin](examples/plugin.py) registers a parser, an alias and a read-only page. A custom parser can reuse the existing JSONL reader with a different file extension.

```python
from iterlens.plugins import JSONLParser

def register(registry):
    registry.register_parser('custom_jsonl', JSONLParser, log_glob='*.ndjson')
```

In a run definition, set `source: custom_jsonl` to select this parser. The [integration guide](docs/INTEGRATION.md) shows the full example.

Parsers implement `parse(run_id, source, path) -> count` and `reset(run_id, source, path)`, and persist original numeric observations with `db.insert_points`. They can reuse the existing incremental line reader. Extra data pages are exposed at `/api/runs/{id}/pages/{name}` and rendered in expandable sections on the existing Run page. See executable `examples/plugin.py`.

**Models** opens a lightweight inventory. **Selection tools** compares checkpoints across runs within a chosen protocol and matched case set. For decisions specific to one run, [connect an external selector](docs/INTEGRATION.md#optional-external-checkpoint-selection) or see the [中文接入说明](docs/INTEGRATION.zh.md#可选的外部选模接口). Import development scores from several registered runs to combine metrics with different objective directions. Choose priorities, thresholds or a baseline and export the filtered table. The optional research record stores decisions on this monitor. See the [analysis guide](docs/en/13-analysis.md) or [中文说明](docs/zh/13-analysis.md).

Execution-state formats are adapter-specific. Plugins may supply a standalone `state_reader_source` function named `read_execution(root, spec)`, a progress accessor, status mapping, config validators and async collection enrichers. These are trusted Python integrations, **not sandboxed untrusted extensions**.

Plugins may also add `registry.config_patterns` (relative saved-config globs, disabled by `config_files_mode: replace`) and `registry.config_help` (field suffix → bilingual label/description/source; optional `kind: reward` and `reward_name`). The Run configuration page uses these alongside the generic glossary to explain parameters and list recorded reward coefficients. Unknown fields remain visible without invented definitions; descriptions do not alter collected values or training behavior. See the [configuration guide](docs/en/11-configuration.md).

A deployment can supply its own execution-state reader, curriculum mapping and evaluation adapter. The core runs with `plugins: []`. Extensions that read training checkpoints must be explicitly enabled and limited to trusted inputs and interpreters. The standard log readers do not deserialize model weights.

## Security and access

- Default bind remains `localhost:8765`.
- Optional `auth_token` in local config protects API routes, static frontend assets and API docs. Login exchanges the token for an HttpOnly/SameSite=Strict session cookie; API clients may use `Authorization: Bearer TOKEN`. SSE uses the same authenticated cookie. Tokens are not put in URLs.
- Use an SSH tunnel or a TLS reverse proxy for remote access; token auth is not transport encryption. No accounts/roles or brute-force rate limiter are implemented.
- Remote Python is shell-quoted; paths/globs are JSON stdin values. rsync uses `--protect-args`. Files escaping a configured run through symlinks are not ingested. SSH host-key verification is never disabled.
- All remote access is read-only by implementation; SSH credentials may still possess broader permissions. For stronger isolation, use a dedicated read-only account.
- The UI's remove action only hides the server and clears its local raw cache; historical SQLite scalars and remote files remain intact.

## Stable behavior retained

SSH/rsync incremental collection, truncation/rotation handling, SQLite WAL, restart deduplication, NaN/Inf gaps, same-step latest display, existing GET endpoints, SSE plus polling fallback, chart zoom/EMA and offline history are retained. Config is hot-reloaded; invalid config keeps the last active version, changing `cache_dir` requires restart. Alerts and [checkpoint decision support](docs/en/13-analysis.md) run without remote training control or model deployment.

On slow links, SSH compression and verified 2 MiB append batches let interrupted downloads resume from the last completed batch. In normal collection, the collector polls active run paths each cycle and refreshes the full directory catalog every four polling intervals. It rotates through historical log work after active ingestion, and curriculum checkpoints are read by a separate background task. Run details show the remote log's modification time and the last successful local scalar insertion independently.

Configuration probes run in the background and save each Run separately. Reload and shutdown drain in-flight writes before replacing a collector. TensorBoard events stream in batches of at most 5,000 scalar values, with at most 128 open readers; evicted readers replay idempotently when needed. CSV text columns are ignored; malformed complete rows are counted in the reader cursor and logged without row contents, while valid later rows continue. Downsampling retains gaps instead of drawing through NaN/Inf outages. Comparison charts isolate failed sources and recover independently.

Tag statistics are updated in the raw insert transaction and aggregated across sources. Existing SQLite histories are indexed one run at a time in the background. Until each run is indexed, its metrics use the legacy on-demand aggregation. The sampled response cache is bounded to 64 entries and 200,000 points. A cold full-history curve still scans its own series. The default chart limit is 10,000 points, with 100,000 available explicitly.

The browser uses `/api/dashboard` for active runs, recent outcomes and GPU status, `/api/run-list` for paginated history, and `/api/run-selection` for explicitly selected run IDs. The existing `/api/overview` and `/api/runs` remain available for integrations that need the full catalog. Scalar requests support `start`/`end`, `window`, and `tail`. Reuse a response `version` for the same query to receive an unchanged marker; whole-history Step queries may also supply the last step as `after` for strictly forward additions. `/api/runs/{id}/scalar-batch` groups the curriculum's visible series into a bounded request. All raw history remains in SQLite.

## Checks

After installing the editable package and building the frontend, run the same checks used by CI. The two browser checks use local fixtures. They can use Chrome, Chromium or the Playwright browser installation.

```bash
.venv/bin/python -m pip install -r backend/requirements-dev.txt
.venv/bin/python scripts/check_public.py
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 .venv/bin/python -m pytest backend/tests plugins -q
npm --prefix frontend test
npm --prefix frontend run build
# If no system Chrome or Chromium is available, install a browser once
# .venv/bin/python -m playwright install chromium
.venv/bin/python frontend/scripts/verify-generic.py
.venv/bin/python scripts/check_chart_recovery.py
```

The multi-source check covers TensorBoard, console logs, CSV, JSONL, an unknown metric, a local W&B summary, an unrecognized directory and cross-framework configuration comparison. The chart check verifies failure recovery, zoom and two 100,000-point curves. Pass `--dist /path/to/build` to either browser check to use another frontend build.

## Synthetic demo

Use `.venv/bin/python -m backend.demo --serve --points 100000 --port 8768` for a larger dataset. The demo includes live runs, differing configurations, an offline server, curriculum distributions and redaction examples. Use `--directory` to select a fresh workspace.

For public documentation, generate images only from the demo with privacy enabled.

```bash
.venv/bin/python scripts/capture_demo.py --url http://localhost:8768
.venv/bin/python scripts/check_public.py
```

The capture script checks the workspace and privacy toggle and records image digests in `docs/assets/captures.json`. The privacy check verifies those digests.

### Public-source privacy gate

`scripts/check_public.py` checks publishable source, file names, docs, example configuration, fixtures and image alt text. The built-in rules catch private keys, selected local files, IPv4 literals and sample identifiers. Configure your own private identifiers with `--private-name` before sharing code. Localhost examples use the hostname rather than an address literal.

The checker includes tracked files even when they match ignore rules. Ignored local caches, virtual environments and private runtime configuration remain local and are not publication inputs. It also works in a source archive without initializing a repository. Additional personal names can be supplied through the repository's **PRIVATE_NAMES** Actions secret (comma- or newline-separated), or `--private-name` locally. Detected values are never echoed into CI logs. Dependency integrity strings use JSON escapes only where needed; their decoded checksum values are unchanged.

### Demo gallery

All views below use synthetic data with privacy enabled.

| View | Dark | Light |
| --- | --- | --- |
| Overview | ![Synthetic overview, dark mode, privacy enabled](docs/assets/demo-overview-dark.png) | ![Synthetic overview, light mode, privacy enabled](docs/assets/demo-overview-light.png) |
| Training metrics | ![Synthetic run curves, dark mode, privacy enabled](docs/assets/demo-run-dark.png) | ![Synthetic run curves, light mode, privacy enabled](docs/assets/demo-run-light.png) |
| Curriculum | ![Synthetic curriculum, dark mode, privacy enabled](docs/assets/demo-curriculum-dark.png) | ![Synthetic curriculum, light mode, privacy enabled](docs/assets/demo-curriculum-light.png) |
| Configuration | ![Synthetic configuration, dark mode, privacy enabled](docs/assets/demo-config-dark.png) | ![Synthetic configuration, light mode, privacy enabled](docs/assets/demo-config-light.png) |
| Comparison | ![Synthetic comparison, dark mode, privacy enabled](docs/assets/demo-compare-dark.png) | ![Synthetic comparison, light mode, privacy enabled](docs/assets/demo-compare-light.png) |

Keep credentials, caches, models, experiment outputs and private configuration out of any shared archive. Review the source list and license before publishing.

See [Contributing](CONTRIBUTING.md), [Code of conduct](CODE_OF_CONDUCT.md), [Security](SECURITY.md) and [Changes](CHANGELOG.md). IterLens uses [Apache-2.0](LICENSE). See [NOTICE](NOTICE) and the packaged third-party credits.

## Appearance and built-in guide

Open **Appearance** in the header to preview Grove, Flare, Volt, Vector, Alloy, Frost, Tide, Clay, Iris, Glacier, Aurora, Mono, Solar and High contrast in either light or dark mode. All 33 color tokens are editable, including eight chart colors and tooltip colors. Import/export validated theme JSON, reset a preset, use the accessible palette or override a Run's stable color. Text contrast checks warn below 4.5:1 without blocking customization. Local browser preferences take precedence over defaults:

```yaml
ui:
  default_theme: {preset: aurora, mode: dark}
  language: zh
```

The interface supports Chinese and English, with saved browser choices. `/guide` serves the built-in documentation; FastAPI `/docs` is unchanged. The same [Chinese](docs/zh/01-quick-start.md) and [English](docs/en/01-quick-start.md) Markdown files under `docs/` are rendered on GitHub and bundled by Vite. The guide has chapter navigation, content search, section anchors and code copying. Markdown rendering uses react-markdown/remark-gfm without enabling raw HTML. Both the guide and settings are loaded on demand.

Chart theme changes patch colors, grid and tooltip styles without re-fetching scalars, recreating chart instances or rebuilding data arrays. Canvas, LTTB and disabled chart animations remain. GPU utilization is rendered as an SVG dial. Reduced-motion preferences disable live-dot breathing.

Static assets with build hashes can be cached by the browser. HTML entry points revalidate to discover new builds. Existing tabs can keep using their previous assets if those files remain available during a deployment.

### Training configuration snapshots

Run → Configuration adds read-only file discovery (two ancestors by default), tolerant safe YAML/JSON/TOML parsing, pre-storage secret redaction, version history, launch/Git/environment summaries and local notes. Compare adds grouped field differences, baselines, ratios, legend chips and CSV/Markdown export. No training configuration can be edited remotely. See [the shared guide](docs/en/11-configuration.md) ([中文](docs/zh/11-configuration.md)); the same chapter is available at `/#/guide/11-configuration`. Original scalar collection and samples remain intact.
