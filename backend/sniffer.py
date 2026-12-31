"""Small read-only source detector; usable remotely with the standard library only."""

import csv
import glob
import json
import os
import re
from pathlib import Path

BUILTIN_SOURCES = ('tfevents', 'textlog', 'csv', 'jsonl', 'wandb', 'auto', 'unrecognized')


def detected_spec(kind):
    # Non-event sources discovered recursively are filtered by extension during collection.
    spec = {'source': kind}
    if kind not in ('tfevents', 'unrecognized'):
        spec['log_glob'] = '**/*'
    if kind == 'textlog':
        spec['mode'] = 'auto'
    return spec


def sniff(directory, simulator=None):
    try:
        root = Path(directory).expanduser().resolve()
    except (OSError, ValueError, RuntimeError):
        return dict(
            recognized=False,
            sources=[],
            framework='unknown',
            simulator=simulator,
            reason='Directory cannot be resolved',
            suggestions=['Check path and read permissions'],
        )
    if not root.is_dir():
        return dict(
            recognized=False,
            sources=[],
            framework='unknown',
            simulator=simulator,
            reason='Directory is missing or inaccessible',
            suggestions=['Check path and read permissions'],
        )
    files = []
    for count, path in enumerate(root.rglob('*')):
        if len(files) >= 512 or count >= 4096:
            break
        if len(path.relative_to(root).parts) > 4:
            continue
        if path.is_file() and path.resolve().is_relative_to(root):
            files.append(path)
    sources = {}
    blob = str(root).lower()

    def add(kind, path, confidence, reason):
        row = sources.setdefault(kind, dict(source=kind, confidence=confidence, files=[], reason=reason))
        row['confidence'] = max(row['confidence'], confidence)
        row['files'].append(str(path.relative_to(root)))

    for path in files:
        name = path.name.lower()
        if name.startswith('events.out.tfevents.'):
            add('tfevents', path, 0.99, 'TensorBoard event filename')
        try:
            if path.stat().st_size > 0 and (
                name.startswith('events.out.tfevents.')
                or path.suffix.lower() in ('.csv', '.jsonl', '.log', '.txt', '.yaml', '.yml', '.json')
            ):
                with path.open('rb') as f:
                    text = f.read(65536).decode('utf-8', errors='replace')
                blob += '\n' + text.lower()
            else:
                text = ''
        except OSError:
            continue
        if name.endswith('.csv'):
            try:
                header = next(csv.reader(text.splitlines()))
                if any(
                    h in header
                    for h in [
                        'step',
                        'time/total_timesteps',
                        'timesteps',
                        'total_timesteps',
                        'iteration',
                        '_step',
                    ]
                ):
                    add(
                        'csv',
                        path,
                        0.98 if name == 'progress.csv' else 0.9,
                        'CSV with a recognized step column',
                    )
            except (StopIteration, csv.Error):
                pass
        if name.endswith('.jsonl'):
            try:
                values = [json.loads(line) for line in text.splitlines()[:3] if line.strip()]
                if values and any(
                    isinstance(x, dict) and any(isinstance(v, (int, float)) for v in x.values())
                    for x in values
                ):
                    add('jsonl', path, 0.95, 'Line-delimited JSON metric objects')
            except ValueError:
                pass
        if name.endswith(('.log', '.txt')) and (
            re.search(r'iteration\s*[:= ]*\d+', text, re.I)
            or re.search(r'^\s*[^:\n]+:\s*[-+]?\d+(?:\.\d+)?', text, re.M)
        ):
            add('textlog', path, 0.85, 'Iteration or numeric name:value records')
        if name == 'wandb-summary.json':
            add('wandb', path, 0.9, 'W&B local summary; historical binary streams are not decoded')
        if name.endswith('.wandb') or name == 'wandb-metadata.json':
            add(
                'wandb',
                path,
                0.99,
                'W&B offline directory; use exported JSONL, summary or TensorBoard for curves',
            )
    framework = 'unknown'
    signatures = [
        ('sb3', ['rollout/ep_rew_mean', 'stable_baselines3', 'stable-baselines3']),
        ('rl_games', ['losses/a_loss', 'rewards/step', 'rl_games']),
        ('skrl', ['reward / total reward', 'loss / policy loss', 'skrl']),
        ('rsl_rl', ['learning iteration', 'train/mean_reward', 'rsl_rl']),
    ]
    for name, tokens in signatures:
        if any(token in blob for token in tokens):
            framework = name
            break
    if not simulator:
        for label, tokens in [
            ('Isaac Lab', ['isaaclab', 'isaac_lab']),
            ('Isaac Gym', ['isaacgym', 'isaac_gym']),
            ('Genesis', ['genesis']),
            ('mjlab', ['mjlab']),
            ('MuJoCo', ['mujoco']),
        ]:
            if any(t in blob for t in tokens):
                simulator = label
                break
    return dict(
        recognized=bool(sources),
        sources=list(sources.values()),
        framework=framework,
        simulator=simulator,
        reason=None if sources else 'No supported metric file signature found',
        suggestions=[]
        if sources
        else [
            'Check whether the logger is enabled and flushed',
            'Try the run subdirectory, or set source/log_glob explicitly',
        ],
    )


def _priority(spec):
    path = os.path.expanduser(spec['path'])
    prefix = path.split('*', 1)[0].split('?', 1)[0].split('[', 1)[0]
    return (bool(spec.get('literal_path')) or not glob.has_magic(path), len(prefix))


def resolve_sources(specs, errors=None):
    """Prefer explicit registrations. Scan each root once, even for mixed log formats."""
    pending = [dict(spec, _config_index=spec.get('_config_index', i)) for i, spec in enumerate(specs)]
    pending.sort(key=_priority, reverse=True)
    registered = {(spec['path'], spec.get('source', 'tfevents')) for spec in pending}
    seen = set()
    detections = {}
    for spec in pending:
        path = os.path.expanduser(spec['path'])
        literal = spec.get('literal_path')
        for match in [path] if literal else sorted(glob.glob(path)):
            kind = spec.get('source', 'tfevents')
            auto = kind in ('auto', 'unrecognized')
            root = os.path.realpath(match)
            key = (root, kind)
            if key in seen:
                continue
            seen.add(key)
            probe = (root, spec.get('simulator'))
            try:
                if not Path(match).is_dir() and not (auto and literal):
                    continue
                if probe not in detections:
                    detections[probe] = sniff(*probe)
            except OSError as error:
                if errors is None:
                    raise
                errors[root] = type(error).__name__ + ' (errno %s)' % error.errno
                continue
            detection = detections[probe]
            if auto:
                # Explicit formats run first. Expand only the still-unclaimed ones.
                for found in detection['sources']:
                    pair = (root, found['source'])
                    if pair not in registered:
                        registered.add(pair)
                        pending.append(
                            dict(spec, path=root, literal_path=True, **detected_spec(found['source']))
                        )
                if detection['recognized']:
                    continue
                spec = dict(spec, source='unrecognized')
            yield root, spec, detection
