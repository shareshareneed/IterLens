"""Safe config parsing, pre-storage redaction and deterministic configuration comparison."""

import fnmatch
import hashlib
import json
import math
import re
import shlex
from pathlib import Path

import yaml
from .metadata import flatten

try:
    import tomllib
except ImportError:
    import tomli as tomllib

SECRET = re.compile(r'token|key|secret|password|passwd|api|credential', re.I)
RESUME = re.compile(r'resume|load_run|load_checkpoint|checkpoint|pretrained|(?:^|[._])teacher$', re.I)


class ConfigLoader(yaml.SafeLoader):
    pass


def ordinary(loader, node):
    if isinstance(node, yaml.MappingNode):
        return loader.construct_mapping(node, deep=True)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node, deep=True)
    return loader.construct_scalar(node)


ConfigLoader.add_constructor(None, ordinary)


def redact_command(text):
    if not text or ('--' not in text and '=' not in text):
        return text
    if '\n' in text and re.search(r'--[^\s=]*(?:token|key|secret|password|passwd|api)', text, re.I):
        return '***'
    # ps does not preserve argv quoting; redact through the next long option.
    text = re.sub(
        r'(?i)(--[^\s=]*(?:token|key|secret|password|passwd|api)[^\s=]*(?:[ \t]+|=))([^\n]*?)(?=[ \t]+--[A-Za-z]|\n|$)',
        lambda m: m.group(1) + '***',
        text,
    )
    atom = r"""(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s]+)"""
    return re.sub(
        r'(?i)(\b[\w]*(?:TOKEN|KEY|SECRET|PASSWORD|API)[\w]*=)' + atom, lambda m: m.group(1) + '***', text
    )


def redact_argv(args):
    result = []
    skip = False
    for arg in args:
        if skip:
            skip = False
            continue
        if arg.startswith('-') and SECRET.search(arg.split('=', 1)[0]):
            if '=' in arg:
                result.append(arg.split('=', 1)[0] + '=***')
            else:
                result.extend([arg, '***'])
                skip = True
        else:
            result.append(redact_command(arg))
    return shlex.join(result)


def scrub(value, depth=0, seen=None, budget=None):
    seen = set() if seen is None else seen
    budget = [0, 0] if budget is None else budget
    budget[0] += 1
    if depth > 24 or budget[0] > 50000 or budget[1] > 4 * 1024 * 1024:
        return '[structure limit]'
    if isinstance(value, (dict, list, tuple)):
        if id(value) in seen:
            return '[recursive value]'
        seen.add(id(value))
        try:
            if isinstance(value, dict):
                result = {}
                for k, v in list(value.items())[:10000]:
                    key = str(k)
                    budget[1] += len(key)
                    if budget[1] > 4 * 1024 * 1024:
                        result['_truncated'] = '[structure limit]'
                        break
                    result[key] = '***' if SECRET.search(key) else scrub(v, depth + 1, seen, budget)
                return result
            return [scrub(v, depth + 1, seen, budget) for v in value[:10000]]
        finally:
            seen.remove(id(value))
    if isinstance(value, str):
        budget[1] += len(value)
        return '[structure limit]' if budget[1] > 4 * 1024 * 1024 else redact_command(value)
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return str(value)


def parse_file(name, raw):
    try:
        suffix = Path(name).suffix.lower()
        if suffix == '.json':
            parsed = json.loads(raw)
        elif suffix == '.toml':
            parsed = tomllib.loads(raw)
        elif suffix in ('.yaml', '.yml'):
            parsed = yaml.load(raw, Loader=ConfigLoader)
        else:
            return None, 'unsupported file type'
        return scrub(parsed), None
    except Exception as error:
        return None, type(error).__name__


def safe_raw(name, raw, parsed, error):
    if error:
        # Unparseable secret-bearing text cannot be safely preserved verbatim.
        return '*** (unparsed sensitive text omitted)' if SECRET.search(raw) else redact_command(raw)
    try:
        original = tomllib.loads(raw) if name.endswith('.toml') else yaml.load(raw, Loader=ConfigLoader)
        changed = scrub(original) != original
    except Exception:
        changed = True
    return yaml.safe_dump(parsed, allow_unicode=True, sort_keys=False) if changed else redact_command(raw)


def snapshot_request(row, settings, config_patterns):
    """The order of these fields is part of the persisted restart key."""
    fields = ('config_search_up', 'config_files', 'config_files_mode', 'cmdline_match', 'git_repo')
    options = {name: getattr(settings, name) for name in fields}
    profile = json.dumps([*options.values(), config_patterns], sort_keys=True)
    process = row.get('config_process', {})
    restart = json.dumps(process, sort_keys=True) + ':' + hashlib.sha256(profile.encode()).hexdigest()
    if settings.config_files_mode == 'append':
        options['config_files'] = [*settings.config_files, *config_patterns]
    return dict(id=row['id'], root=row['path'], process=process, restart_key=restart, **options)


def prepare_snapshot(snapshot):
    result = scrub({k: v for k, v in snapshot.items() if k not in ('files', 'argv')})
    if snapshot.get('argv'):
        result['cmdline'] = redact_argv(snapshot['argv'])
    files = []
    flat = {}
    sources = {}
    # Probe order is nearest-first, so a run's own config wins over parent defaults.
    for item in snapshot.get('files', [])[:100]:
        row = {k: v for k, v in item.items() if k != 'raw'}
        if 'raw' in item:
            parsed, error = parse_file(item['path'], item['raw'])
            safe = safe_raw(item['path'], item['raw'], parsed, error)
            row.update(
                parsed=parsed,
                flat=(flatten(parsed) if isinstance(parsed, dict) else {Path(item['path']).stem: parsed})
                if not error
                else {},
                error=error,
                raw=safe,
                raw_redacted=safe != item['raw'],
            )
            # Unwrap the common frozen-config envelope, without changing per-file views.
            payload = (
                {**parsed['config'], 'run_metadata': {k: v for k, v in parsed.items() if k != 'config'}}
                if isinstance(parsed, dict) and isinstance(parsed.get('config'), dict)
                else parsed
            )
            for key, value in (
                (flatten(payload) if isinstance(payload, dict) else {Path(item['path']).stem: payload})
                if not error
                else {}
            ).items():
                if key not in flat:
                    flat[key] = value
                    sources[key] = item['path']
        files.append(row)
    result.update(files=files, flat=flat, sources=sources)
    result['resume'] = {
        k: v for k, v in flat.items() if RESUME.search(k) and v is not None and v is not False and v != ''
    }
    result['seed'] = {k: v for k, v in flat.items() if re.search(r'(?:^|[._])seed$', k, re.I)}
    return result


def fingerprint(snapshot):
    # Environment and PID are context; only actual config/command/git changes create versions.
    identity = {k: snapshot.get(k) for k in ('cmdline', 'git', 'omitted_files')}
    try:
        identity['cmdline'] = shlex.split(identity['cmdline']) if identity['cmdline'] else None
    except ValueError:
        pass
    identity['files'] = [
        {key: row.get(key) for key in ('path', 'sha256', 'size', 'hash_kind', 'summary_only')}
        for row in snapshot.get('files', [])
    ]
    return hashlib.sha256(
        json.dumps(identity, sort_keys=True, ensure_ascii=False, allow_nan=False).encode()
    ).hexdigest()


def important(key, pinned=()):
    for index, pattern in enumerate(pinned):
        if fnmatch.fnmatchcase(key.lower(), pattern.lower()):
            return index
    base = len(pinned)
    for index, pattern in enumerate(
        (
            r'learning_rate|(?:^|\.)lr$',
            r'num_envs',
            r'(?:^|[._])seed$',
            r'reward.*(?:weight|scale)|(?:weight|scale).*reward',
            r'curriculum|terrain',
        )
    ):
        if re.search(pattern, key, re.I):
            return base + index
    return base + 10


def compare_configs(configs, pinned=()):
    flat = {run: config.get('flat', {}) for run, config in configs.items()}
    keys = sorted(
        {key for values in flat.values() for key in values}, key=lambda k: (important(k, pinned), k)
    )
    return [
        dict(
            key=key,
            section=key.split('.')[0],
            important=important(key, pinned) < len(pinned) + 10,
            different=len(
                {json.dumps([key in values, values.get(key)], sort_keys=True) for values in flat.values()}
            )
            > 1,
            values={run: values.get(key) for run, values in flat.items()},
            present={run: key in values for run, values in flat.items()},
        )
        for key in keys
    ]
