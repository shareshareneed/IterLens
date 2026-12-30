"""Incremental complete-line readers. Text log wall_time is collection time, not training time."""

import csv
import json
import math
import sys
from pathlib import Path
import re
import time
import logging

from iterlens import STEP_KEYS, TIME_KEYS

from .config import DEFAULT_STEP_PATTERN
from .db import Database


ANSI = re.compile(r'\x1b\[[0-?]*[ -/]*[@-~]')
log = logging.getLogger(__name__)
NUMBER = r'[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|[-+]?(?:nan|inf)'
DEFAULT_PATTERNS = {
    'Iteration': DEFAULT_STEP_PATTERN,
    'Mean reward': rf'Mean(?: total)? reward:\s*({NUMBER})',
    'Mean episode length': rf'Mean episode length:\s*({NUMBER})',
    'Value function loss': rf'(?:Mean )?value[_ ]function loss:\s*({NUMBER})',
    'Surrogate loss': rf'(?:Mean )?surrogate loss:\s*({NUMBER})',
    'Mean action noise std': rf'Mean action noise std:\s*({NUMBER})',
}
REWARD_PATTERN = re.compile(rf'(?P<tag>Mean episode rew_[\w./-]+):\s*(?P<value>{NUMBER})', re.IGNORECASE)
BLOCK = re.compile(r'Learning iteration\s+(\d+)\s*/\s*(\d+)', re.IGNORECASE)
AUTO_SCALAR = re.compile(rf'^\s*(?P<tag>[^:]+?):\s*(?P<value>{NUMBER})\s*$', re.IGNORECASE)


def duration_seconds(value):
    value = value.strip()
    days = re.match(r'^(\d+)\s+days?,?\s*', value, re.IGNORECASE)
    base = int(days[1]) * 86400 if days else 0
    if days:
        value = value[days.end() :]
    if ':' in value:
        parts = value.split(':')
        if len(parts) not in (2, 3):
            return None
        try:
            values = [float(p) for p in parts]
            if any(v < 0 or not math.isfinite(v) for v in values) or any(v >= 60 for v in values[1:]):
                return None
            return base + sum(v * 60 ** (len(values) - i - 1) for i, v in enumerate(values))
        except ValueError:
            return None
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*s?', value, re.IGNORECASE)
    return base + float(match[1]) if match else None


class LineParser:
    def __init__(self, db: Database, settings):
        self.db, self.settings = db, settings

    def reset(self, run_id, source, path):
        # Rotation resets the cursor, while already collected text/CSV history stays visible.
        self.db.clear_reader(run_id, source)

    def parse(self, run_id: str, source: str, path: Path) -> int:
        state = self.db.load_reader(run_id, source) or {}
        with path.open('rb') as reader:
            stat = path.stat()
            identity = f'{stat.st_dev}:{stat.st_ino}'
            if (
                state.get('identity') != identity
                or state.get('settings') != self.settings
                or stat.st_size < state.get('size', 0)
            ):
                state = {'offset': 0, 'step': None}
            reader.seek(state['offset'])
            rows, wall = [], time.time()
            while True:
                start = reader.tell()
                line = reader.readline()
                if not line or not line.endswith(b'\n'):
                    reader.seek(start)
                    break
                line = ANSI.sub('', line.decode('utf-8', errors='replace')).rstrip('\r\n')
                try:
                    rows.extend(self.read_line(line, state, wall))
                except (ValueError, OverflowError, csv.Error) as error:
                    if self.source_type != 'csv' or 'header' not in state or not state.get('step_column'):
                        raise
                    state['skipped_rows'] = state.get('skipped_rows', 0) + 1
                    # Do not log row contents, which may contain credentials.
                    log.warning(
                        'Skipping invalid CSV row in %s at byte %s: %s', source, start, type(error).__name__
                    )
            state.update(
                offset=reader.tell(),
                size=max(stat.st_size, reader.tell()),
                identity=identity,
                settings=self.settings,
            )
        # Cursor and scalars commit together: a restart cannot replay lines with a new wall_time.
        return self.db.insert_points(
            run_id, source, rows, reader_state=state, metadata=state.get('metadata')
        )


class TextLogParser(LineParser):
    source_type = 'textlog'

    def __init__(self, db, patterns=None, step_pattern=None, mode='patterns'):
        self.patterns = {
            tag: re.compile(pattern, re.IGNORECASE)
            for tag, pattern in (patterns or DEFAULT_PATTERNS).items()
        }
        self.step = re.compile(step_pattern or DEFAULT_STEP_PATTERN, re.IGNORECASE)
        self.default = not patterns
        self.mode = mode
        settings = dict(source=self.source_type, patterns=patterns, step_pattern=step_pattern)
        if mode == 'auto':
            settings['mode'] = mode
        super().__init__(db, settings)

    def read_line(self, line, state, wall):
        if match := BLOCK.search(line):
            state['step'] = int(match[1])
            state['implicit_step'] = False
            state.setdefault('metadata', {}).update(
                iteration=int(match[1]), total_iterations=int(match[2]), updated_at=wall
            )
        if match := self.step.search(line):
            state['step'] = int(match.group(1))
            state['implicit_step'] = False
        if self.mode == 'auto':
            generic = re.match(r'^\s*(?:iteration|step)\s*[:= ]\s*(\d+)', line, re.I)
            if generic:
                state['step'] = int(generic[1])
                state['implicit_step'] = False
            if not line.strip():
                state['next_block'] = True
            if state['step'] is None and AUTO_SCALAR.fullmatch(line):
                state['step'] = 0
                state['implicit_step'] = True
            elif (
                state.get('implicit_step')
                and state.pop('next_block', False)
                and AUTO_SCALAR.fullmatch(line)
            ):
                state['step'] += 1
        if state['step'] is None:
            return []
        if match := re.match(r'^\s*(ETA|Time elapsed|Iteration time):\s*(.*)', line, re.IGNORECASE):
            key = {
                'eta': 'eta_seconds',
                'time elapsed': 'elapsed_seconds',
                'iteration time': 'iteration_seconds',
            }[match[1].lower()]
            value = match[2]
            if key == 'iteration_seconds':
                first = re.match(r'(\d+(?:\.\d+)?)\s*s', value)
                seconds = float(first[1]) if first else None
            else:
                seconds = duration_seconds(value)
            if seconds is not None:
                state.setdefault('metadata', {}).update({key: seconds, 'updated_at': wall})
            if self.mode == 'auto':
                return []
        if self.mode == 'auto':
            match = AUTO_SCALAR.fullmatch(line)
            return [(match['tag'].strip(), state['step'], float(match['value']), wall)] if match else []
        rows = [
            (tag, state['step'], float(match.group(1)), wall)
            for tag, pattern in self.patterns.items()
            if (match := pattern.search(line))
        ]
        if self.default and (match := REWARD_PATTERN.search(line)):
            rows.append((match['tag'], state['step'], float(match['value']), wall))
        return rows


class CSVParser(LineParser):
    source_type = 'csv'

    def __init__(self, db):
        super().__init__(db, dict(source=self.source_type))

    def read_line(self, line, state, wall):
        if not line.strip():
            return []
        values = next(csv.reader([line]))
        if 'header' not in state:
            state['header'] = [s.lstrip('\ufeff').strip() for s in values]
            candidates = (
                'step',
                'time/total_timesteps',
                'total_timesteps',
                'timesteps',
                'iteration',
                '_step',
            )
            state['step_column'] = next((k for k in candidates if k in state['header']), None)
            if not state['step_column']:
                raise ValueError('CSV requires a step or total-timesteps column')
            return []
        if len(values) != len(state['header']):
            raise ValueError('CSV row length does not match its header')
        data = dict(zip(state['header'], values))
        raw_step = data.pop(state.get('step_column', 'step'))
        if not raw_step.strip():
            return []
        numeric_step = float(raw_step)
        if not math.isfinite(numeric_step) or numeric_step < 0 or int(numeric_step) != numeric_step:
            raise ValueError('CSV step must be a nonnegative integer')
        step = int(numeric_step)
        timestamp = float(data.pop('wall_time', '') or wall)
        if not math.isfinite(timestamp):
            raise ValueError('CSV wall_time must be finite')
        rows = []
        for tag, value in data.items():
            if not value.strip():
                continue
            try:
                rows.append((tag, step, float(value), timestamp))
            except ValueError:
                continue  # Text metadata is not a scalar metric.
        return rows


class JSONLParser(LineParser):
    source_type = 'jsonl'

    def __init__(self, db):
        super().__init__(db, dict(source='jsonl'))

    def read_line(self, line, state, wall):
        from .metadata import flatten

        if not line.strip():
            return []
        try:
            data = json.loads(line)
        except ValueError:
            return []
        if not isinstance(data, dict):
            return []
        step = next((data[k] for k in STEP_KEYS if k in data), None)
        if step is None:
            state['row_index'] = state.get('row_index', 0) + 1
            step = state['row_index']
        if (type(step) not in (int, float) or not 0 <= step < 2**63 or int(step) != step):
            return []
        timestamp = next((data[k] for k in TIME_KEYS if k in data), wall)
        if type(timestamp) not in (int, float) or not abs(timestamp) <= sys.float_info.max:
            timestamp = wall
        return [
            (tag, int(step), float(value), timestamp)
            for tag, value in flatten(data).items()
            if tag and tag not in STEP_KEYS and tag not in TIME_KEYS
            and (type(value) is float or (type(value) is int and abs(value) <= sys.float_info.max))
        ]


class WandbParser:
    source_type = 'wandb'

    def __init__(self, db):
        self.db = db

    def reset(self, run_id, source, path):
        self.db.clear_file(run_id, source)

    def parse(self, run_id, source, path):
        from .metadata import flatten

        # W&B .wandb is a binary datastore, not JSON. Never fabricate historical samples.
        if path.name != 'wandb-summary.json':
            return 0
        data = json.loads(path.read_text())
        if not isinstance(data, dict):
            return 0
        step = data.get('_step', 0)
        if not isinstance(step, (int, float)) or not math.isfinite(step):
            return 0
        wall = data.get('_timestamp', path.stat().st_mtime)
        if not isinstance(wall, (int, float)) or not math.isfinite(wall):
            wall = path.stat().st_mtime
        rows = [
            (k, int(step), float(v), wall)
            for k, v in flatten(data).items()
            if not k.startswith('_') and isinstance(v, (int, float)) and not isinstance(v, bool)
        ]
        return self.db.insert_points(run_id, source, rows)


class EmptyParser:
    def __init__(self, db):
        pass

    def reset(self, *args):
        pass

    def parse(self, *args):
        return 0
