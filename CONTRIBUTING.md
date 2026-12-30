# Contributing to IterLens

Read the [integration guide](docs/INTEGRATION.md) or [中文接入教程](docs/zh/14-integration.md) first. Use a temporary workspace and synthetic logs. Start with a failing test for a bug or a minimal example for a new format.

## Where a change belongs

| Concern | Source | Contract |
| --- | --- | --- |
| Trainer output | `iterlens/__init__.py` | Keep the writer dependency-free and check complete JSONL records |
| File discovery and parsing | `backend/sniffer.py`, `backend/text_parser.py` | Preserve raw tags, timestamps and partial records across restarts |
| Project extensions | `iterlens/plugins.py`, `examples/plugin.py` | Explicit registration. Keep project-specific imports and defaults out of core |
| History and reads | `backend/db.py`, `backend/overview.py`, `backend/api/` | Keep IDs, existing API shapes and saved choices stable |
| Navigation and refresh | `frontend/src/app/`, `frontend/src/lib/useRead.ts` | Respect pause, retry failed reads and drop responses to obsolete queries |
| Views and charts | `frontend/src/overview/`, `runs/`, `charts/`, `analysis/` under `frontend/src` | Use shared theme tokens, keyboard controls and translated labels |

For changes to API version 1 keep existing clients working and test the old examples. Discuss breaking changes in an issue, document a migration path, and update the version before merging. Include both English and Chinese guide chapters for user-visible changes.

## Local checks

Use Python 3.10+ in a virtual environment, Git, Node.js and npm. From the checkout run the following commands. Install Chromium with `python -m playwright install chromium` if Chrome or Chromium is unavailable.

```bash
python -m pip install -r backend/requirements-dev.txt
npm --prefix frontend ci
python -m pytest backend/tests plugins -q
npm --prefix frontend test
npm --prefix frontend run build
python frontend/scripts/verify-generic.py
python scripts/check_chart_recovery.py
python scripts/check_public.py
```

A pull request should explain the user-visible behavior, tests performed, compatibility and remaining risks. For UI changes test narrow screens, keyboard focus, light and dark themes and both languages. Use only synthetic screenshots with privacy mode enabled. Follow the [conduct](CODE_OF_CONDUCT.md) and [private reporting](SECURITY.md) guidelines.

## Release checklist

1. Align the version in `pyproject.toml`, installation examples, and [changelog](CHANGELOG.md). Review changed dependencies and notices.
2. Run the checks above in a clean checkout. Inspect the release file list for data, credentials, identifiers and generated files. Review history separately before publishing an existing repository.
3. Run `python -m scripts.build_release`. Verify with `(cd dist && sha256sum -c SHA256SUMS)`, `tar -tzf dist/*-source.tar.gz` and `python -m zipfile -l dist/*.whl`.
4. Install the wheel outside the checkout and run the [three-point tutorial](docs/en/14-integration.md). Verify an additional point appears without reloading. Check the writer in an environment with no runtime dependencies.
5. Release only reviewed artifacts. Store real configurations and rollback copies outside the release.
