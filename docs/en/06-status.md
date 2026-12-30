# States and progress

## Log activity does not establish success

Without a state adapter, running means the selected log was modified within the threshold. Finished means writing stopped, not that training succeeded. Offline means collection failed, not that remote training stopped.

| State | Meaning |
| --- | --- |
| running | Fresh logs or adapter-reported progress |
| stalled | Reported running but dead PID or stale information |
| completed | Adapter reports the update budget completed |
| paused / queued | Adapter reports pause or waiting |
| unrecognized | No readable log signature yet |

## Recently ended runs

The overview always shows recent endings, newest first, with up to six runs from the last seven days. Switch to 24 hours, 30 days or all time. Completed runs are separated from paused, failed and stopped-writing runs. “Recently completed” and “View all” open the sorted full list, where experiment notes and tags are searchable.

Times use the collected terminal-state timestamp when available. Otherwise they are explicitly labeled “Last log”; ingestion time or silence is not treated as evidence of completion. Confirmed historical completions remain visible when a server goes offline, with an offline label. Progress and notes are existing monitor data, not evidence of evaluation success.

## Progress bars

Bars require actual completed counts and a total budget from the source. Student supervised updates are not PPO updates. Log-provided ETA is only an estimate.

## Time axes

TensorBoard uses event timestamps. Plain text generally uses approximate collection time; an initial historical import clusters timestamps around import. Prefer Step for historical console trends.
