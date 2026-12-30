# Troubleshooting

## No Runs or an unrecognized directory

Check SSH, paths and permissions. Is logging enabled and flushed? Does the directory contain events, CSV, JSONL or console text? Preview detection with `iterlens add /path/to/logs`. Unknown metric names are never discarded merely because they are unfamiliar.

## Curves are not updating

Check auto-refresh, server errors, writer flushing and SSH timeouts. A browser refresh does not imply new remote data. Initial large-file synchronization takes time.

## Duplicate experiments and multiple sources

Explicit child Runs own their event files; empty parent containers do not count twice. Different sources in one directory remain independent Runs and can be merged in details.

## One hundred thousand points

The viewer keeps Canvas, LTTB, no point symbols and disabled chart animations. EMA changes only display. Concurrent visible charts, hardware and browser affect responsiveness. GPU utilization alone is not a performance benchmark.

## Low curriculum levels

Distinguish logging delay and snapshot intervals from training issues. The monitor neither repairs curriculum logic nor certifies its correctness; investigate the trainer when necessary.
