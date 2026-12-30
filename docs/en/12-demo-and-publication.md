# Demo workspace and public captures

## Complete synthetic workspace

```bash
.venv/bin/python -m backend.demo --serve --points 100000 --port 8768
```

Open `http://localhost:8768`. Two live runs use different configurations. The workspace also includes historical runs, multiple GPUs, an offline server, curriculum levels, comparison data and sample private fields. Run metrics, configuration, comparison, curriculum, appearance and guide pages all work without SSH.

Real event, text and CSV parsers read generated fixture files. GPU, process, Git and environment information are synthetic; the fixture never probes a remote server or the current computer's identity. Demo data is isolated from normal monitoring history. Use a fresh `--directory` when changing the fixture point count.

## Documentation capture

```bash
.venv/bin/python scripts/capture_demo.py --url http://localhost:8768
python scripts/check_public.py
```

Capture needs the optional Playwright development package and Chrome/Chromium. It verifies the demo API and forces privacy mode before saving. The image manifest records demo/privacy provenance and content digests. CI rejects documentation images without valid provenance, including later edits that do not update their capture record. All current public images are generated PNG captures; no GIFs are shipped.

The scanner checks publishable files, documentation, fixtures, example configuration, image alt text and file names. It honors local ignore rules without exempting tracked files. Task-specific terms remain in optional plugins and examples. Add personal names through the PRIVATE_NAMES CI secret or local `--private-name`; never put private name lists into public documentation.

Privacy mode masks display only; it does not remove information from API responses or replace authentication. See Security for access controls.
