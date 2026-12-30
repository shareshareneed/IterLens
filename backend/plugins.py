"""Trusted, explicitly enabled extensions; no filesystem auto-discovery or implicit imports."""

import importlib
import re
from dataclasses import dataclass, field
from functools import lru_cache

from .sniffer import BUILTIN_SOURCES

API_VERSION = 1


@dataclass
class Registry:
    parsers: dict = field(default_factory=dict)
    parser_globs: dict = field(default_factory=dict)
    metric_rules: list = field(default_factory=list)
    page_providers: dict = field(default_factory=dict)
    summary_aliases: dict = field(default_factory=dict)
    enrichers: list = field(default_factory=list)
    state_reader_source: str = ''
    discovery_metadata_source: str = ''
    validators: list = field(default_factory=list)
    terrain_labels_zh: dict = field(default_factory=dict)
    curriculum_resolver: object = None
    course_analysis: object = None
    config_help: dict = field(default_factory=dict)
    workspaces: dict = field(default_factory=dict)
    objectives: dict = field(default_factory=dict)
    experiment_prefixes: list = field(default_factory=list)
    health: object = None
    evidence: object = None
    evaluation_source: str = ''
    target_hints: object = None
    config_patterns: list = field(default_factory=list)
    status: object = field(default=lambda state: state)
    progress: object = field(default=lambda state: state.get('completed_updates'))

    def register_parser(self, name, factory, *, log_glob=None):
        """The factory receives the local Database. A run may override the file glob."""
        if not isinstance(name, str) or not name.strip() or name in BUILTIN_SOURCES or name in self.parsers:
            raise ValueError(f'Invalid or duplicate parser: {name!r}')
        if not callable(factory) or (log_glob is not None and not isinstance(log_glob, str)):
            raise ValueError('Expected a parser factory and optional log glob')
        self.parsers[name] = factory
        self.parser_globs[name] = log_glob

    def register_metrics(self, resolver):
        if not callable(resolver):
            raise ValueError('Expected a metric resolver')
        self.metric_rules.append(resolver)

    def register_page(self, name, provider):
        if (not isinstance(name, str) or not name.strip() or '/' in name or name in ('.', '..')
                or name in self.page_providers or not callable(provider)):
            raise ValueError(f'Invalid or duplicate page provider: {name!r}')
        self.page_providers[name] = provider


@lru_cache(maxsize=16)
def registry_for(names=()):
    registry = Registry()
    for name in names:
        if not re.fullmatch(r'[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*', name):
            raise ValueError('Plugin must be a trusted Python module name')
        try:
            module = importlib.import_module(name)
            if getattr(module, 'MONITOR_API_VERSION', 1) != API_VERSION:
                raise ValueError(f'Incompatible plugin API version: {name}')
            module.register(registry)
        except (ImportError, AttributeError) as error:
            raise ValueError(f'Unable to load plugin {name}: {error}') from error
    return registry
