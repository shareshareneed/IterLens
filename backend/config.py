import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .metrics import validate_profile, validate_rules
from .plugins import registry_for
from .sniffer import BUILTIN_SOURCES

DEFAULT_STEP_PATTERN = r'Learning iteration\s+(\d+)'


@dataclass(frozen=True)
class RunSource:
    path: str
    source: str = 'tfevents'
    log_glob: str | None = None
    patterns: dict[str, str] | None = None
    step_pattern: str = DEFAULT_STEP_PATTERN
    state_file: str | None = None
    mode: str = 'patterns'
    metrics_profile: dict | None = None
    curriculum: dict | None = None
    metric_rules: tuple = ()
    simulator: str | None = None
    detection: dict | None = None
    literal_path: bool = False
    config_search_up: int = 2
    config_files: tuple = ()
    config_files_mode: str = 'append'
    cmdline_match: str | None = None
    git_repo: str | None = None
    summary_keys: tuple = ()
    diff_pinned: tuple = ()


@dataclass(frozen=True)
class Server:
    name: str
    ssh_host: str
    paths: tuple[str, ...]
    port: int | None = None
    sources: tuple[RunSource, ...] = ()
    ssh_bind_interface: str | None = None
    # Runtime only. A collector owns its socket, never the user's SSH session.
    control_path: str | None = field(default=None, repr=False, compare=False)

    @property
    def run_sources(self):
        return self.sources or tuple(RunSource(path) for path in self.paths)


@dataclass(frozen=True)
class Config:
    servers: tuple[Server, ...]
    cache_dir: Path
    poll_interval_sec: float = 15
    running_threshold_sec: float = 300
    command_timeout_sec: float = 60
    demo: bool = False
    offline_hide_hours: float = 6
    plugins: tuple[str, ...] = ()
    metric_rules: tuple = ()
    auth_token: str | None = None
    ui: dict = field(default_factory=dict)

    @property
    def registry(self):
        return registry_for(self.plugins)


def curriculum_tag(tag: str, pattern: str):
    match = re.fullmatch(pattern, tag)
    if match is None:
        return None
    groups = match.groupdict()
    level = groups.get('level')
    if level is not None and not level.isdigit():
        return None
    return dict(
        terrain=groups.get('terrain') or '总体地形', level=int(level) if level is not None else None
    )


def _snapshot_options(run, raw):
    extra = {
        key: run.get(key, raw.get(key, default))
        for key, default in dict(
            config_search_up=2,
            config_files=[],
            config_files_mode='append',
            cmdline_match=None,
            git_repo=None,
            summary_keys=[],
            diff_pinned=[],
        ).items()
    }
    if type(extra['config_search_up']) is not int or not 0 <= extra['config_search_up'] <= 5:
        raise ValueError('config_search_up must be 0–5')
    for key in ('config_files', 'summary_keys', 'diff_pinned'):
        if (
            not isinstance(extra[key], list)
            or len(extra[key]) > 50
            or any(not isinstance(x, str) or not x or '\0' in x or len(x) > 1024 for x in extra[key])
        ):
            raise ValueError(f'{key} must be a bounded string list')
        extra[key] = tuple(extra[key])
    if any(Path(pattern).is_absolute() for pattern in extra['config_files']):
        raise ValueError('config_files patterns must be relative')
    if extra['config_files_mode'] not in ('append', 'replace'):
        raise ValueError('config_files_mode must be append or replace')
    for key in ('cmdline_match', 'git_repo'):
        if extra[key] is not None and (
            not isinstance(extra[key], str) or '\0' in extra[key] or len(extra[key]) > 4096
        ):
            raise ValueError(f'invalid {key}')
    if extra['cmdline_match']:
        try:
            re.compile(extra['cmdline_match'])
        except re.error as error:
            raise ValueError('invalid cmdline_match regex') from error
    return extra


def _source(run, name, raw, registry):
    if (
        not isinstance(run, dict)
        or not isinstance(run.get('path'), str)
        or not run['path']
        or '\0' in run['path']
    ):
        raise ValueError(f'{name}: runs must contain at least one path')
    if run.get('simulator') is not None and not isinstance(run['simulator'], str):
        raise ValueError(f'{name}: simulator must be a string')
    source = run.get('source', 'tfevents')
    if not isinstance(source, str) or (source not in BUILTIN_SOURCES and source not in registry.parsers):
        raise ValueError(f'{name}: unsupported source {source!r}')
    patterns = run.get('patterns')
    if patterns is not None and (
        not isinstance(patterns, dict)
        or any(not isinstance(k, str) or not isinstance(v, str) for k, v in patterns.items())
    ):
        raise ValueError(f'{name}: patterns must map tag names to regular expressions')
    step_pattern = run.get('step_pattern', DEFAULT_STEP_PATTERN)
    if not isinstance(step_pattern, str):
        raise ValueError(f'{name}: invalid step pattern')
    for pattern in [step_pattern, *(patterns or {}).values()]:
        try:
            compiled = re.compile(pattern)
        except (TypeError, re.error) as error:
            raise ValueError(f'{name}: invalid regular expression: {error}') from error
        if compiled.groups < 1:
            raise ValueError(f'{name}: each pattern needs capture group 1')
    log_glob = run.get('log_glob', registry.parser_globs.get(source))
    if log_glob is not None and (not isinstance(log_glob, str) or not log_glob or '\0' in log_glob):
        raise ValueError(f'{name}: invalid log_glob')
    state_file = run.get('state_file')
    if state_file is not None and (
        not isinstance(state_file, str)
        or not state_file
        or '\0' in state_file
        or Path(state_file).is_absolute()
        or '..' in Path(state_file).parts
    ):
        raise ValueError(f'{name}: state_file must be a relative path within the run')
    mode = run.get('mode', 'patterns')
    if mode not in ('patterns', 'auto'):
        raise ValueError(f'{name}: mode must be patterns or auto')
    profile = validate_profile(run.get('metrics_profile'))
    curriculum = run.get('curriculum')
    if curriculum is not None:
        if not isinstance(curriculum, dict) or not isinstance(curriculum.get('tag_pattern'), str):
            raise ValueError(f'{name}: curriculum requires tag_pattern')
        try:
            re.compile(curriculum['tag_pattern'])
        except re.error as error:
            raise ValueError(f'{name}: invalid curriculum pattern: {error}') from error
        for validate in registry.validators:
            validate(curriculum)

    return RunSource(
        path=run['path'],
        source=source,
        log_glob=log_glob,
        patterns=patterns,
        step_pattern=step_pattern,
        state_file=state_file,
        mode=mode,
        metrics_profile=profile,
        curriculum=curriculum,
        metric_rules=tuple(validate_rules(run.get('metric_rules', []))),
        simulator=run.get('simulator'),
        detection=run.get('detection'),
        literal_path=bool(run.get('literal_path', False)),
        **_snapshot_options(run, raw),
    )


def _server(item, raw, registry):
    if not isinstance(item, dict) or not all(key in item for key in ('name', 'ssh_host')):
        raise ValueError('Each server requires name and ssh_host')
    name, host = str(item['name']), str(item['ssh_host'])
    if not name or name in ('.', '..') or '/' in name or '\\' in name or '\0' in name:
        raise ValueError(f'Invalid server name: {name!r}')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.@:\[\]-]*', host):
        raise ValueError('ssh_host must be an SSH alias or user@hostname, without shell options')
    runs = item.get('runs')
    if not isinstance(runs, list) or not runs:
        raise ValueError(f'{name}: runs must contain at least one path')
    sources = tuple(_source(run, name, raw, registry) for run in runs)
    port = item.get('port')
    if port is not None and (type(port) is not int or not 1 <= port <= 65535):
        raise ValueError(f'{name}: invalid SSH port')
    interface = item.get('ssh_bind_interface')
    if interface is not None and (
        not isinstance(interface, str) or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}', interface)
    ):
        raise ValueError(f'{name}: invalid ssh_bind_interface')
    return Server(
        name=name,
        ssh_host=host,
        paths=tuple(r.path for r in sources),
        port=port,
        sources=sources,
        ssh_bind_interface=interface,
    )


def _ui(raw, duplicate_suffixes):
    ui = raw.get('ui', {})
    if not isinstance(ui, dict):
        raise ValueError('ui must be an object')
    ui = dict(
        ui,
        privacy_default=raw.get('privacy_default', ui.get('privacy_default', False)),
        duplicate_suffixes=duplicate_suffixes,
    )
    if not isinstance(ui['privacy_default'], bool):
        raise ValueError('privacy_default must be a boolean')
    default = ui.get('default_theme', {})
    if (
        not isinstance(default, dict)
        or default.get('preset', 'aurora') not in (
            'aurora', 'mono', 'solar', 'contrast', 'tide', 'clay', 'iris', 'glacier',
            'grove', 'flare', 'volt', 'vector', 'alloy', 'frost',
        )
        or default.get('mode', 'dark') not in ('dark', 'light')
    ):
        raise ValueError('ui.default_theme requires a supported preset and mode')
    if ui.get('language', 'zh') not in ('zh', 'en'):
        raise ValueError('ui.language must be zh or en')
    if 'diff_pinned' in raw:
        if not isinstance(raw['diff_pinned'], list) or any(
            not isinstance(x, str) for x in raw['diff_pinned']
        ):
            raise ValueError('diff_pinned must be a string list')
        ui['diff_pinned'] = raw['diff_pinned']
    return ui


def load_config(filename: str | Path) -> Config:
    path = Path(filename).expanduser().resolve()
    raw = yaml.safe_load(path.read_text())
    if not isinstance(raw, dict) or not isinstance(raw.get('servers'), list):
        raise ValueError('config.yaml requires a servers list')
    if not isinstance(raw.get('plugins', []), list) or any(
        not isinstance(x, str) for x in raw.get('plugins', [])
    ):
        raise ValueError('plugins must be a list of trusted Python module names')
    plugin_names = tuple(raw.get('plugins', []))
    registry = registry_for(plugin_names)
    rule_config = raw.get('metric_rules', [])
    duplicate_suffixes = ['/time']
    if isinstance(rule_config, dict):
        duplicate_suffixes = rule_config.get('duplicate_suffixes', duplicate_suffixes)
        rule_config = rule_config.get('rules', [])
    if not isinstance(duplicate_suffixes, list) or any(
        not isinstance(x, str) or not x or len(x) > 100 for x in duplicate_suffixes
    ):
        raise ValueError('metric_rules.duplicate_suffixes must be a list of nonempty suffix strings')
    global_rules = tuple(validate_rules(rule_config))
    token = raw.get('auth_token')
    if token is not None and (not isinstance(token, str) or not token):
        raise ValueError('auth_token must be a nonempty string')
    ui = _ui(raw, duplicate_suffixes)
    servers = []
    names = set()
    for item in raw['servers']:
        server = _server(item, raw, registry)
        if server.name in names:
            raise ValueError(f'Duplicate server name: {server.name}')
        names.add(server.name)
        servers.append(server)
    cache = Path(raw.get('cache_dir', './cache')).expanduser()
    if not cache.is_absolute():
        cache = path.parent / cache
    intervals = {
        name: float(raw.get(name, default))
        for name, default in [
            ('poll_interval_sec', 15),
            ('running_threshold_sec', 300),
            ('command_timeout_sec', 60),
        ]
    }
    if any(not math.isfinite(v) or v <= 0 for v in intervals.values()):
        raise ValueError('Intervals and timeouts must be positive')
    hide_hours = float(raw.get('offline_hide_hours', 6))
    if not math.isfinite(hide_hours) or hide_hours < 0:
        raise ValueError('offline_hide_hours must be finite and nonnegative')
    return Config(
        tuple(servers),
        cache.resolve(),
        **intervals,
        demo=bool(raw.get('demo', False)),
        offline_hide_hours=hide_hours,
        plugins=plugin_names,
        metric_rules=global_rules,
        auth_token=token,
        ui=ui,
    )


def run_status(
    last_event_time: float | None,
    now: float,
    threshold: float,
    online: bool = True,
    present: bool = True,
    execution: dict | None = None,
    progress=None,
    status_resolver=None,
) -> str:
    if not online:
        return 'offline'
    if not present:
        return 'finished'
    if execution is not None:
        if execution.get('error'):
            return 'state_error'
        state = (status_resolver or (lambda state: state))(str(execution.get('status', '')).upper())
        if state == 'COMPLETED':
            target, step = (
                execution.get('target_updates'),
                (progress or (lambda state: state.get('completed_updates')))(execution),
            )
            if target is not None and (step is None or step < target):
                return 'state_error'
            return 'completed'
        if state == 'FAILED':
            return 'failed'
        if state in ('PAUSED', 'STOPPED'):
            return 'paused'
        if state == 'BLOCKED':
            return 'blocked'
        if state.startswith('WAITING') or state == 'QUEUED':
            return 'queued'
        if state in ('RUNNING', 'COLLECTING', 'OPTIMIZING', 'CHECKPOINTING', 'PREFLIGHT', 'INITIALIZING'):
            if execution.get('process_alive') is False:
                return 'stalled'
            last = last_event_time if last_event_time is not None else execution.get('time')
            return 'running' if last is not None and now - last <= threshold else 'stalled'
        return 'unknown'
    if last_event_time is None:
        return 'no_events'
    return 'running' if now - last_event_time <= threshold else 'finished'
