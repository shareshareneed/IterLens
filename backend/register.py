"""Register a training SSH endpoint locally; the collector hot-loads config.yaml."""

import argparse
import fcntl
import json
import os
import tempfile
from pathlib import Path

import yaml

from .config import load_config
from .sniffer import BUILTIN_SOURCES


def register(config_file, name, ssh_host, port, sources):
    path = Path(config_file).expanduser().resolve()
    with path.with_suffix(path.suffix + '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        raw = yaml.safe_load(path.read_text())
        servers = raw.get('servers', [])
        server = next((s for s in servers if s['ssh_host'] == ssh_host and s.get('port') == port), None)
        if server is None:
            if any(s['name'] == name for s in servers):
                raise ValueError('Server name already belongs to another SSH endpoint; use a new name')
            server = dict(name=name, ssh_host=ssh_host, runs=[])
            if port is not None:
                server['port'] = port
            servers.append(server)
        for source in sources:
            existing = next(
                (
                    r
                    for r in server['runs']
                    if r['path'] == source['path']
                    and r.get('source', 'tfevents') == source.get('source', 'tfevents')
                ),
                None,
            )
            if existing is None:
                server['runs'].append(source)
            else:
                existing.update(source)
        raw['servers'] = servers
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                mode='w', dir=path.parent, suffix='.yaml', delete=False
            ) as output:
                temporary = Path(output.name)
                yaml.safe_dump(raw, output, allow_unicode=True, sort_keys=False)
                output.flush()
                os.fsync(output.fileno())
            load_config(temporary)
            os.chmod(temporary, path.stat().st_mode & 0o777)
            os.replace(temporary, path)
        finally:
            if temporary:
                temporary.unlink(missing_ok=True)
    return dict(server=server['name'], sources=len(server['runs']), config=str(path), remote_modified=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', default=str(Path(__file__).resolve().parent.parent / 'config.yaml'))
    parser.add_argument('--name', required=True)
    parser.add_argument('--ssh-host', required=True)
    parser.add_argument('--port', type=int)
    parser.add_argument(
        '--path', action='append', required=True, help='Run directory or glob; repeat for multiple roots'
    )
    parser.add_argument(
        '--source',
        default='tfevents',
        help='Built-in format (' + ', '.join(sorted(BUILTIN_SOURCES)) + ') or enabled plugin parser',
    )
    parser.add_argument('--log-glob')
    parser.add_argument('--state-file')
    parser.add_argument(
        '--curriculum-pattern', help='Course tag regex with named terrain and optional level groups'
    )
    args = parser.parse_args()
    sources = []
    for path in args.path:
        item = dict(path=path, source=args.source)
        if args.source == 'textlog':
            item['mode'] = 'auto'
        if args.log_glob:
            item['log_glob'] = args.log_glob
        if args.state_file:
            item['state_file'] = args.state_file
        if args.curriculum_pattern:
            item['curriculum'] = {'tag_pattern': args.curriculum_pattern}
        sources.append(item)
    try:
        result = register(args.config, args.name, args.ssh_host, args.port, sources)
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
