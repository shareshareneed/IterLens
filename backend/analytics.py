"""Statistics are calculated on the query's unsampled points. Gaps reset the EMA."""

import math
from bisect import bisect_left, bisect_right
from statistics import fmean, pstdev

from .sampling import downsample


def describe(points, coord=0):
    valid = [p for p in points if p[1] is not None]
    if not valid:
        return None
    values = [p[1] for p in valid]
    mean = fmean(values)
    xs = [p[coord] for p in valid]
    center = fmean(xs)
    ss = sum((x - center) ** 2 for x in xs)
    ordered = sorted(values)

    def percentile(q):
        pos = q * (len(values) - 1)
        a = int(pos)
        return ordered[a] + (ordered[math.ceil(pos)] - ordered[a]) * (pos - a)

    lo, hi = percentile(0.01), percentile(0.99)
    margin = max((hi - lo) * 0.08, abs(lo) * 0.01, 1e-9)
    low, high = lo - margin, hi + margin
    best = best_step = None
    # Do not splice across nulls to claim a complete 500-sample window.
    total = consecutive = 0
    for i, (step, value, _) in enumerate(points):
        if value is None:
            total = consecutive = 0
            continue
        total += value
        consecutive += 1
        if consecutive > 500:
            total -= points[i - 500][1]
        if consecutive >= 500 and (best is None or total / 500 > best):
            best, best_step = total / 500, step

    def window(rows, n):
        return fmean(p[1] for p in rows) if len(rows) == n and all(p[1] is not None for p in rows) else None

    recent, prior = window(points[-500:], 500), window(points[-1000:-500], 500)
    change = (recent - prior) / abs(prior) * 100 if recent is not None and prior else None
    return dict(
        n=len(valid),
        latest=points[-1][1],
        previous=points[-2][1] if len(points) > 1 else None,
        first=points[0][coord],
        last=points[-1][coord],
        mean=mean,
        std=math.sqrt(fmean((v - mean) ** 2 for v in values)),
        min=ordered[0],
        max=ordered[-1],
        p05=percentile(0.05),
        p50=percentile(0.5),
        p95=percentile(0.95),
        slope=sum((x - center) * (v - mean) for x, v in zip(xs, values)) / ss if ss else None,
        avg100=window(points[-100:], 100),
        avg500=recent,
        prior500=prior,
        relative=change,
        peak500=best,
        peakStep=best_step,
        low=low,
        high=high,
        clipped=bisect_left(ordered, low) + len(values) - bisect_right(ordered, high),
    )


def analysis(points, drawn, coord, retention):
    result = dict(stats=describe(points, coord))
    if retention and len(points) > len(drawn):
        # downsample returns references to original rows, including any null gap markers.
        smoothed = []
        prev = None
        for point in points:
            value = point[1]
            prev = value if prev is None or value is None else prev * retention + value * (1 - retention)
            if point is drawn[len(smoothed)]:
                smoothed.append(prev)
                if len(smoothed) == len(drawn):
                    break
        result['smooth'] = smoothed
    return result


def seconds_per_step(window):
    if len(window) != 101 or any(a[2] > b[2] for a, b in zip(window, window[1:])):
        return None
    span = window[-1][2] - window[0][2]
    steps = window[-1][0] - window[0][0]
    if steps > 0 and span > 0 and math.isfinite(span):
        return span / steps


def pulse(db, con, run, now):
    """One indexed tail per active run. A sample is not necessarily one update."""
    summary = run['summary']
    main = run.get('primary') or summary.get('distillation_loss') or summary.get('mean_reward')
    meta = run['metadata']
    result = {'signals': []}
    if db.registry.health:
        result['signals'] = db.registry.health(con, run['id'])
    saves = meta.get('checkpoint_steps') or []
    if len(saves) >= 4 and meta.get('iteration') is not None:
        from statistics import median

        gaps = [b - a for a, b in zip(saves, saves[1:]) if b - a > 1]
        if len(gaps) >= 3 and meta['iteration'] - saves[-1] > max(10, 2 * median(gaps[-6:])):
            result['signals'].append('save')
    if not main:
        return result
    rows, _ = db.read_points(con, run['id'], main['tag'], 'step', tail=1001)
    if not rows:
        return result
    run['trend'] = [p[:2] for p in downsample([p for p in rows if p[0] > rows[-1][0] - 1000], 160)]
    result.update(tag=main['tag'], step=rows[-1][0], wall=rows[-1][2], samples=len(rows))
    if any(p[1] is None for p in rows[-100:]):
        result['signals'].append('nonfinite')
    if (
        run['source_type'] == 'tfevents'
        and run.get('last_event_time')
        and run['last_event_time'] - rows[-1][2] > 600
    ):
        result['signals'].append('stale')
    for tag in ('Loss/value', 'Loss/surrogate', 'Loss/value_function'):
        latest = con.execute(
            'SELECT step,value FROM latest WHERE run_id=? AND tag=?', (run['id'], tag)
        ).fetchone()
        if not latest or abs(latest[0] - rows[-1][0]) > 5:
            continue
        if latest[1] is None:
            result['loss_tag'] = tag
            result['signals'].append('invalid_loss')
            break
        window, _ = db.read_points(con, run['id'], tag, 'step', tail=101)
        if len(window) == 101 and all(p[1] is not None for p in window):
            values = [abs(p[1]) for p in window[:-1]]
            if abs(latest[1]) > max(5 * fmean(values), fmean(values) + 6 * pstdev(values), 1e-6):
                result['loss_tag'] = tag
                result['signals'].append('spike')
                break

    def average(window):
        if len(window) == 500 and all(p[1] is not None for p in window):
            return fmean(p[1] for p in window)

    if len(rows) >= 500:
        result.update(avg=average(rows[-500:]), prior=average(rows[-1000:-500]))
        if result['avg'] is not None and result['prior'] is not None:
            result.update(
                sd=pstdev(p[1] for p in rows[-500:]), priorSd=pstdev(p[1] for p in rows[-1000:-500])
            )
            sign = {'min': 1, 'max': -1, 'observe': 0}.get(
                run.get('direction'), 1 if 'distillation_loss' in summary else -1
            )
            if sign * (result['avg'] - result['prior']) > max(abs(result['prior']) * 0.15, 1e-6):
                result['signals'].append('regression')

    current = seconds_per_step(rows[-101:])
    previous = seconds_per_step(rows[-201:-100])
    if current and run['source_type'] == 'tfevents':
        result.update(seconds=current, priorSeconds=previous)
        if previous and current > previous * 1.4:
            result['signals'].append('slow')
        step = meta.get('iteration')
        target = meta.get('total_iterations')
        # The status file may advance while the last metrics batch is still being ingested.
        age = now - rows[-1][2]
        if (
            step is not None
            and target
            and step < target
            and -30 <= age < max(current * 5, 300)
            and -3 <= step - rows[-1][0] <= max(3, (age + 30) / current)
        ):
            result['finish'] = now + (target - step) * current
    return result


def disk_forecast(samples):
    """Use a continuous tail on one filesystem, in minutes, newest first."""
    from statistics import median

    if not samples:
        return {}
    now, host = samples[0]
    device, root = host.get('disk_device'), host.get('disk_root')
    if not root or host.get('disk_gib') is None:
        return {}
    series = []
    for minute, h in samples:
        free = h.get('disk_gib')
        other = h.get('disk_device')
        same = other == device if device or other else h.get('disk_root') == root
        if not same or free is None or not math.isfinite(free) or free < 0:
            break
        if series and (series[-1][0] - minute > 5 or series[-1][1] - free >= 0.5):
            break
        series.append((minute, free))
    minutes = now - series[-1][0] if series else 0
    if len(series) < 31 or minutes < 30:
        return {'disk_minutes': minutes}
    middle = len(series) // 2
    latest, mid, old = [
        median(v for _, v in block) for block in (series[:5], series[middle - 2 : middle + 3], series[-5:])
    ]
    if not old > mid > latest or old - latest < 0.05:
        return dict(disk_minutes=minutes, disk_trend='unstable')
    rate = (old - latest) * 60 / (series[2][0] - series[-3][0])
    return dict(disk_minutes=minutes, disk_rate=rate, disk_hours=host['disk_gib'] / rate)
