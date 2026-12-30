"""Training-side API. Importing the writer requires only the Python standard library."""

import json
import math
import time
from collections.abc import Mapping
from numbers import Integral, Real
from pathlib import Path

__all__ = ['MetricWriter']

STEP_KEYS = ('step', '_step', 'iteration', 'timesteps', 'total_timesteps')
TIME_KEYS = ('wall_time', '_timestamp')
MAX_TAG_LENGTH = 512
MAX_STEP = 2**53 - 1


def _scalar(value, name: str) -> float:
    if isinstance(value, Real) and not isinstance(value, bool):
        try:
            number = float(value)
            if math.isfinite(number):
                return number
        except OverflowError:
            pass
    raise ValueError(f'{name} must be a finite scalar')


class MetricWriter:
    """Append one flushed JSON object per log call. Use one writer per file."""

    def __init__(self, path: str | Path):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        self._file = path.open('a', encoding='utf-8', buffering=1)

    def log(self, step: int, metrics: Mapping[str, Real], *, wall_time: float | None = None) -> None:
        """Record raw scalar tags at a nonnegative step. Times are Unix seconds."""
        if isinstance(step, bool) or not isinstance(step, Integral) or not 0 <= step <= MAX_STEP:
            raise ValueError(f'step must be an integer between 0 and {MAX_STEP}')
        if not isinstance(metrics, Mapping) or not metrics:
            raise ValueError('metrics must be a nonempty mapping')
        if wall_time is None:
            wall_time = time.time()
        row = {'step': int(step), 'wall_time': _scalar(wall_time, 'wall_time')}
        for tag, value in metrics.items():
            if (not isinstance(tag, str) or not tag.strip() or len(tag) > MAX_TAG_LENGTH
                    or tag in STEP_KEYS or tag in TIME_KEYS or not tag.isprintable()):
                raise ValueError(f'Invalid or reserved metric tag: {tag!r}')
            row[tag] = _scalar(value, tag)
        self._file.write(json.dumps(row, allow_nan=False, ensure_ascii=False) + '\n')

    def close(self) -> None:
        self._file.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
