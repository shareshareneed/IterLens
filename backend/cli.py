"""Start IterLens, try a demo, or register a log directory."""

import argparse
from contextlib import suppress
import asyncio
import inspect
import json
import re
import sys
from pathlib import Path

from .config import Server
from .register import register
from .sniffer import detected_spec, sniff
from .transport import command, python_args


def endpoint(value):
    if ':/' not in value:
        return 'local', str(Path(value).expanduser().resolve())
    host, path = value.split(':', 1)
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.@-]*', host) or not path.startswith('/'):
        raise ValueError('Use user@host:/absolute/path or a local path')
    return host, path


async def probe(host, path, port=None, simulator=None):
    if host == 'local':
        return sniff(path, simulator)
    script = (
        'from pathlib import Path\nimport json,csv,re,sys\n'
        + inspect.getsource(sniff)
        + '\nr=json.load(sys.stdin);print(json.dumps(sniff(r["path"],r.get("simulator"))))'
    )
    server = Server('probe', host, (path,), port=port)
    data = await command(
        python_args(server, script), 60, json.dumps(dict(path=path, simulator=simulator)).encode()
    )
    return json.loads(data)


def main(argv=None):
    parser = argparse.ArgumentParser(prog='iterlens', description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    start = sub.add_parser('start', help='Start the local dashboard')
    start.add_argument('--config', default='config.yaml')
    start.add_argument('--port', type=int, default=8765)
    demo = sub.add_parser('demo', help='Start an isolated synthetic dashboard')
    demo.add_argument('--port', type=int, default=8768)
    add = sub.add_parser('add')
    add.add_argument('location')
    add.add_argument('--port', type=int)
    add.add_argument('--name')
    add.add_argument('--simulator')
    add.add_argument('--yes', action='store_true')
    add.add_argument('--config', default='config.yaml')
    args = parser.parse_args(argv)
    if args.action == 'demo':
        from tempfile import TemporaryDirectory
        from .demo_workspace import serve

        with TemporaryDirectory() as folder, suppress(KeyboardInterrupt):
            serve(str(Path(folder) / 'workspace'), 3000, args.port)
        return
    if args.action == 'start':
        from .__main__ import main as serve

        path = Path(args.config).expanduser()
        if not path.exists():
            with path.open('x') as f:
                f.write('servers: []\ncache_dir: ./cache\n')
        with suppress(KeyboardInterrupt):
            serve(['--config', str(path), '--port', str(args.port)])
        return
    host, path = endpoint(args.location)
    detection = asyncio.run(probe(host, path, args.port, args.simulator))
    sources = []
    for found in detection['sources'] or [{'source': 'unrecognized'}]:
        item = dict(path=path, **detected_spec(found['source']), detection=detection, literal_path=True)
        if args.simulator and detection['recognized']:
            item['simulator'] = args.simulator
        sources.append(item)
    print(
        json.dumps(
            dict(endpoint=args.location, detection=detection, will_monitor=sources),
            ensure_ascii=False,
            indent=2,
        )
    )
    if not args.yes:
        if not sys.stdin.isatty():
            print('Preview only. Run interactively to confirm, or explicitly pass --yes.')
            return
        if input('Add these sources? [y/N] ').strip().lower() not in ('y', 'yes'):
            return
    target = Path(args.config).expanduser().resolve()
    if not target.exists():
        target.write_text('servers: []\ncache_dir: ./cache\n')
    name = args.name or re.sub(r'[^A-Za-z0-9_.-]', '-', host)
    result = register(target, name, host, args.port, sources)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
