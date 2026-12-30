# Three-minute quick start

## Install the release

Install the IterLens wheel in a Python 3.10+ virtual environment. The browser UI is included.

```bash
python -m pip install ./iterlens-0.4.0-py3-none-any.whl
iterlens demo
```

Explore synthetic experiments and evaluation results at http://localhost:8768. The temporary workspace is removed on exit. Run `iterlens start` in a writable workspace, then `iterlens add /path/to/logs` in another terminal in the same directory. Review the detected sources before confirming.

Use Ctrl K or ⌘ K to search by all terms. Set a primary metric and direction on the run page. Favorites, groups and recent runs are browser-local. Private mode skips recent visits. Compare uses up to 1000 raw observations per run in a common interval. Check sample counts, configuration and events when investigating a regression.

## An installed workspace

Open http://localhost:8765. History is stored locally; remote collection is read-only over SSH and never controls training.

```bash
cd iterlens
.venv/bin/iterlens add user@host:/srv/training/run --config config.yaml
```

Review the detected sources and enter `y` to confirm. Open a Run from the overview to inspect curves. Empty directories can be registered; the UI explains why they are not recognized yet.

## Start from source

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m pip install -e . --no-deps
npm --prefix frontend ci
npm --prefix frontend run build
cp config.example.yaml config.yaml
.venv/bin/python -m backend --config config.yaml
```

Requires Python 3.10+, Node 18+ and OpenSSH. No local GPU, PyTorch or TensorFlow is required. The backend serves the built frontend.

## Next steps

See [adding servers](02-servers.md) and [appearance](05-themes.md). Begin with a few relevant Runs before monitoring large directory trees.
