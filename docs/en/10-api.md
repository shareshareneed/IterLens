# API reference

## Query endpoints

| Path | Purpose |
| --- | --- |
| GET /api/overview | Server and Run overview |
| GET /api/runs | Run list |
| GET /api/runs/{id}/tags | Raw metrics and canonical descriptors |
| GET /api/runs/{id}/scalars | Scalar curves |
| GET /api/compare/metadata | Hyperparameter differences |
| GET /api/runs/{id}/pages/{name} | Plugin data |
| GET /api/ui-config | Default theme and language |
| GET /api/stream | SSE update notifications |

```bash
curl 'http://localhost:8765/api/runs'
curl -H 'Authorization: Bearer YOUR_TOKEN' \
  'http://localhost:8765/api/overview'
```

## Curve parameters

scalars accepts tag, x=step or time, and max_points (3–100000). Each returned point is `[step, value_or_null, wall_time]`. NaN/Inf appear as gaps while original records remain. Step plots show the last value at a repeated step; time plots retain resumed writes.

## Documentation routes

This guide uses `/guide`; interactive FastAPI documentation remains at `/docs`. They do not overwrite one another. The server DELETE endpoint only hides local state and manages local cache. It never deletes remote files or stops training.

See [configuration collection and comparison](11-configuration.md) for snapshot, config comparison and local-note APIs. A config comparison accepts at most 20 Runs per request and returns an explicit error beyond that limit.

## Research records and model inventory

- `GET /api/models?summary=true` returns inventory and notes without trial payloads. The `indexed` flag indicates a screening index that can include pending records.
- `GET /api/models` reads local inventory, experiment notes, research records and enabled evaluation snapshots on demand. Snapshot reads are limited to 12,000,000 JSON characters. A positive `omitted` count means incomplete ranking coverage.
- `GET /api/runs/{id}/lab` includes a saved `study` if present and optional plugin `suggested_targets`.
- `PUT /api/runs/{id}/study` replaces the notes in a local study and preserves selection goals. Send its current `revision`, initially 0. A conflict returns 409. Each of `objective, baseline, changes, expected, conclusion, next` accepts up to 1,000 characters. Use `open, met, partial, missed` for `outcome`. The `targets` list accepts 40 strings and `keep` accepts 200 nonnegative step numbers. Request limit is 64 KiB. This operation leaves training and weights untouched.
- Send only `revision` and `goals` to the same endpoint to replace goals and preserve notes. Both edits share the revision. An empty list clears goals. Each of the eight possible goals has a unique `name`, `source` (`paired` or `local`), `protocol`, `panel` (case fingerprint), `task`, `baseline` (run ID followed by `@` and step), `minimum` (1 through 50000) and 1 to 12 ordered `metrics`. Use empty strings for unselected task and baseline. Each metric carries `name`, boolean `lower`, and numeric or null `limit` and `drop`. A nonnegative `drop` requires a baseline.
