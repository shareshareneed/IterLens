"""Resolve the summary fields used by run cards, history and comparisons."""

from collections import defaultdict
from math import isfinite

from .schema import placeholders

ALIASES = {
    'mean_reward': ['Mean reward', 'Mean total reward', 'Train/mean_reward'],
    'mean_episode_length': ['Mean episode length', 'Train/mean_episode_length'],
}
CANONICAL = {'reward.mean': 'mean_reward', 'episode_length.mean': 'mean_episode_length'}
DISTILL_TASKS = ('rod_hurdle', 'stepping_stones')
TIMING_TAGS = (
    'Perf/iteration_seconds', 'Performance/iteration_seconds',
    'Perf/iteration_compute_seconds', 'Perf/iteration_wait_seconds',
    'Perf/total_iter_time', 'Perf/collection_time', 'Perf/learning_time',
)


def iteration_timing(meta, raw):
    if meta.get('iteration_seconds') is not None:
        return
    values = {
        tag: raw[tag] for tag in TIMING_TAGS
        if tag in raw and raw[tag]['value'] is not None
        and isfinite(raw[tag]['value']) and raw[tag]['value'] >= 0
    }
    wall = values.get('Perf/iteration_seconds') or values.get('Performance/iteration_seconds')
    if wall and wall['value'] > 0:
        meta.update(iteration_seconds=wall['value'], iteration_timing_step=wall['step'])
        for field in ('iteration_compute_seconds', 'iteration_wait_seconds'):
            part = values.get('Perf/' + field)
            if part and part['step'] == wall['step']:
                meta[field] = part['value']
        return

    # RSL's total_iter_time excludes deliberate sleeps and checkpoint writes.
    compute = values.get('Perf/iteration_compute_seconds') or values.get('Perf/total_iter_time')
    if not compute:
        collect, learn = values.get('Perf/collection_time'), values.get('Perf/learning_time')
        if not collect or not learn or collect['step'] != learn['step']:
            return
        compute = dict(step=collect['step'], value=collect['value'] + learn['value'])
    if 0 < compute['value'] < float('inf'):
        meta.update(iteration_compute_seconds=compute['value'], iteration_timing_step=compute['step'])


def page_summaries(con, ids, aliases):
    names = {key: tags + aliases.get(key, []) for key, tags in ALIASES.items()}
    tags = [tag for group in names.values() for tag in group]
    tags.append('Distillation/loss')
    tags.extend(TIMING_TAGS)
    tags.extend(f'Passage/{task}/{field}' for task in DISTILL_TASKS for field in ('passes', 'episodes'))
    raw = defaultdict(dict)
    for rid, tag, step, value in con.execute(
        f"""
            SELECT run_id,tag,step,value FROM latest
            WHERE run_id IN ({placeholders(ids)}) AND tag IN ({placeholders(tags)})""",
        (*ids, *tags),
    ):
        raw[rid][tag] = dict(tag=tag, step=step, value=value)
    summaries = {rid: {} for rid in ids}
    for rid in ids:
        for key, candidates in names.items():
            for tag in candidates:
                if tag in raw[rid]:
                    summaries[rid][key] = raw[rid][tag]
                    break
    # Built-in and plugin spellings win. Canonical aliases fall back to most recent wall time.
    missing = [rid for rid in ids if len(summaries[rid]) < len(names)]
    if missing:
        fallback = {}
        for rid, tag, step, value, canonical in con.execute(
            f"""
                SELECT l.run_id,l.tag,l.step,l.value,m.canonical_key
                FROM latest l JOIN metric_descriptors m USING(run_id,tag)
                WHERE l.run_id IN ({placeholders(missing)}) AND m.canonical_key IN ({placeholders(CANONICAL)})
                ORDER BY l.wall_time DESC,l.tag""",
            (*missing, *CANONICAL),
        ):
            fallback.setdefault((rid, canonical), dict(tag=tag, step=step, value=value))
        for rid in missing:
            for canonical, key in CANONICAL.items():
                if (rid, canonical) in fallback:
                    summaries[rid].setdefault(key, fallback[rid, canonical])
    return summaries, raw


def distillation(db, con, run, execution, raw):
    # Opt-in legacy profile. Ordinary training keeps its canonical reward summaries.
    if 'Distillation/*' not in (run.get('metrics_profile') or {}).get('pinned', []):
        return {}
    loss = raw.get('Distillation/loss')
    if not loss:
        return {}
    summary = {'distillation_loss': loss}
    for key in DISTILL_TASKS:
        passed, episodes = (raw.get(f'Passage/{key}/{field}') for field in ('passes', 'episodes'))
        # Counters can arrive in separate commits.
        if (
            passed
            and episodes
            and passed['step'] == episodes['step']
            and None not in (passed['value'], episodes['value'])
            and episodes['value'] > 0
            and 0 <= passed['value'] <= episodes['value']
        ):
            summary[key] = dict(step=passed['step'], passed=passed['value'], episodes=episodes['value'])
    meta = run['metadata']
    if execution.get('framework') and meta.get('framework') in (None, 'unknown'):
        meta['framework'] = execution['framework']
    started, stamp = execution.get('started_at'), execution.get('time')
    if started and stamp and stamp >= started:
        meta.setdefault('elapsed_seconds', stamp - started)
    step, target = meta.get('iteration'), meta.get('total_iterations')
    if step is not None and target and step > 0:
        window, _ = db.read_points(con, run['id'], loss['tag'], 'step', end=step, tail=21)
        if len(window) >= 2 and window[-1][2] > window[0][2]:
            seconds = (window[-1][2] - window[0][2]) / (window[-1][0] - window[0][0])
            meta.setdefault('iteration_seconds', seconds)
            if run['status'] == 'running' and step <= target and step - window[-1][0] <= 3:
                meta.setdefault('eta_seconds', (target - step) * seconds)
                meta.setdefault('updated_at', stamp or window[-1][2])
    return summary
