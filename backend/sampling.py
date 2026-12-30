import math
from bisect import bisect_right


def downsample(points: list, limit: int, x_index: int = 0) -> list:
    """Largest-Triangle-Three-Buckets, preserving endpoints and short spikes."""
    n = len(points)
    if limit < 3:
        raise ValueError('limit must be at least 3')
    if n <= limit:
        return points
    width = (n - 2) / (limit - 2)
    selected, anchor = [0], 0
    for i in range(limit - 2):
        lo = int(math.floor((i + 1) * width)) + 1
        hi = min(int(math.floor((i + 2) * width)) + 1, n)
        bucket = points[lo:hi] or [points[-1]]
        average_x = sum(p[x_index] for p in bucket) / len(bucket)
        average_y = sum(p[1] if p[1] is not None else 0 for p in bucket) / len(bucket)
        start = int(math.floor(i * width)) + 1
        end = min(int(math.floor((i + 1) * width)) + 1, n - 1)
        ax, ay = points[anchor][x_index], points[anchor][1]
        ay = 0 if ay is None else ay
        area, candidate = -1.0, start
        for j in range(start, end):
            bx = points[j][x_index]
            by = 0 if points[j][1] is None else points[j][1]
            current = abs((ax - average_x) * (by - ay) - (ax - bx) * (average_y - ay))
            if current > area:
                area, candidate = current, j
        selected.append(candidate)
        anchor = candidate
    selected.append(n - 1)
    gaps = [index for index, p in enumerate(points) if p[1] is None]
    for index in range(1, len(selected)):
        left, right = selected[index - 1 : index + 1]
        next_gap = bisect_right(gaps, left)
        if (
            next_gap < len(gaps)
            and gaps[next_gap] < right
            and points[left][1] is not None
            and points[right][1] is not None
        ):
            # Spend an interior sample on a real gap rather than draw across an outage.
            selected[index if index < len(selected) - 1 else index - 1] = gaps[next_gap]
    return [points[index] for index in selected]
