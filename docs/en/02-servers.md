# Add servers with iterlens add

## SSH connectivity

First verify ordinary SSH access. Keep host-key verification enabled. SSH aliases, IdentityFile and ProxyJump use the local OpenSSH configuration. Remote hosts need Python 3.

```bash
ssh -p 2222 user@host true
.venv/bin/iterlens add user@host:/srv/runs/experiment --port 2222 --name trainer
```

The command previews source types, confidence, framework guesses and proposed configuration before asking for confirmation. Non-interactive use is preview-only unless `--yes` is explicitly supplied. Spaces, quotes and semicolons in paths are treated as data.

## Manual configuration and discovery

When registrations overlap for the same directory and source, an exact directory wins over globs. Among globs, the longer literal path prefix wins; equal specificity preserves registration order. Generic discovery therefore does not override a run's dedicated curriculum mapping or metrics profile.

```yaml
servers:
  - name: trainer
    ssh_host: trainer
    runs:
      - path: /srv/runs/*
        source: auto
        simulator: MuJoCo
poll_interval_sec: 15
cache_dir: ./cache
```

New Runs under registered globs are discovered automatically; unknown hosts are never scanned. A directory can contain multiple sources. Run details can merge them; duplicate raw tags prefer the current source.

## Hot reload

Most configuration changes need no restart. Invalid changes keep the last active configuration; changing cache_dir requires a restart. Keep server names stable because they identify cache namespaces.
