# Training configuration collection and comparison

## Read-only collection

The existing SSH channel searches the Run directory and two ancestors by default (config_search_up: 2). It does not execute training project code, open pkl/pt files or deserialize weights.

Defaults include params/*.yaml/yml/json, config.yaml/yml/json/toml, args.json, .hydra/config.yaml and overrides.yaml, wandb/run-*/files/config.yaml, FROZEN_CONFIG.json and resolved_config.json/yaml. Progress files such as STATUS are not treated as hyperparameters.

```yaml
servers:
  - name: training-node
    ssh_host: user@host
    runs:
      - path: /srv/training/runs/*/student
        config_search_up: 2
        config_files: ["extra/*.toml", "experiment.json"]
        config_files_mode: append # replace searches only custom patterns
        git_repo: /srv/training/source
        cmdline_match: 'python.*train.py.*unique-run-name'
        summary_keys: [seed, num_envs, algorithm.learning_rate]
        diff_pinned: ["rewards.*.weight", "algorithm.learning_rate"]
```

These fields may also be top-level defaults; per-Run settings win. Search depth is 0–5. File globs cannot escape the search boundary; non-config suffixes, including pkl, are always excluded. replace disables default patterns, not ancestor search. Each file is limited to 1MiB, each Run to 20 full files. Oversized/excess files retain size/path/reason summaries, capped at 100 entries. Oversized fingerprints use size/mtime and are labelled accordingly.

## Parsing, redaction and versions

A SafeLoader subclass handles unknown YAML tags as ordinary mappings, lists or scalars, without importing Python objects. JSON and TOML are parsed normally. Dictionaries are flattened into dot paths; arrays remain JSON values. The common top-level config envelope is unwrapped in the merged view; remaining wrapper fields, including teacher paths/hashes, are retained as run_metadata.*. Nearest-first, first-discovered fields win collisions; individual files retain their own view.

Values whose keys contain token, key, secret, password, passwd, api or credential are replaced with *** before database storage. The same --command options and TOKEN= assignments are redacted. Plaintext config is not copied into local raw-log caches. Ordinary source text is retained; sensitive files use labelled safe rewritten text. Non-sensitive parse failures retain source; failed sensitive text is withheld when it cannot be safely redacted.

Checks run initially, every five minutes or on PID/start-time change, independently of scalar collection. Each Run is captured and committed separately so a timeout does not discard its neighbors. Unchanged checks update timestamps without new versions. Config, command or Git changes create versions, retaining history. Monitor restarts do not duplicate identical versions. State-file PIDs are preferred for ps args; cmdline_match is a fallback and should uniquely identify a Run.

The recorded Python path identifies an environment, but is never executed. Python/Torch versions are read from environment metadata where available; unknown layouts leave fields empty. Without git_repo, the repository is detected from the Run directory. Git reads commit, branch, latest subject and dirty-entry count only, without diff or index refresh. Repositories with configured external filters omit the dirty count because even git status may execute those filters. Compatibility metadata uses the same redacted snapshots; configuration is no longer read again during every discovery poll. Previously stored sensitive records are not automatically deleted; the overview also scrubs old metadata before returning it.

Privacy mode also masks paths, IPs, hosts and users in source/tree, clipboard, tooltips and CSV/Markdown exports. It is presentation privacy: APIs retain redacted but non-anonymized metadata.

## UI and API

Run → Configuration shows command, Git, seed, resume sources, environment, file tabs and searchable config sections. Select versions to inspect additions, changes and removals. Notes and tags write only to the local run_note table and appear on Runs and overview cards. summary_keys is empty by default; at most three configured fields are shown.

Reward configuration lists recorded terms, coefficients, purpose, activation conditions and source files. Runtime startup records take precedence over same-name static settings. The monitor neither multiplies by dt again nor sums coefficients or treats them as measured contributions. Zero means zero directly weighted contribution; direction also depends on raw function values. Distillation runs explicitly distinguish environment rewards from supervision losses. Missing rewards are not reconstructed from scalar curves.

The parameter tree has bilingual explanations, searchable by description; comparisons also show field help. Generic entries describe parameter roles without confirming that an implementation uses them. Optional plugin entries name their reference implementation. Unknown fields remain visible with an explicit unavailable-description label. Plugins can provide config_help entries and config_patterns for extra saved configuration files; config_files_mode: replace opts out of those extra defaults. Capture-policy changes trigger an immediate refresh. Explanations are display-only and do not change training settings, weights or objectives.

Compare defaults to differing fields, distinguishes missing from null, groups sections and supports a selected baseline. Numeric ratios require a finite nonzero denominator. Important fields rank first; diff_pinned customizes order. Legends show three changes with all changes in the tooltip. CSV/Markdown exports respect current filtering and privacy; CSV protects against spreadsheet formulas.

- GET /api/runs/{id}/config: current snapshot, versions and note; version=N selects history.
- GET /api/compare/config?run_ids=a,b: field values, presence, difference flags and versions.
- PUT /api/runs/{id}/note: text is one line up to 500 characters; tags allows ten strings of up to 40 characters.

Only run_config and run_note tables are added. Original scalars remain unchanged. Remote configuration mutation and online editing are not provided.

Ordinary YAML aliases expand normally. Recursive references, depth beyond 24, over 50,000 nodes or over 4MiB of expanded text use explicit structure-limit markers and safely rewritten source, avoiding alias expansion attacks. Parsing runs in a worker thread, keeping the API event loop responsive.
