"""Bounded read-only probe, sent verbatim through the existing SSH channel. Stdlib only."""

import glob
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys

PATTERNS = (
    'params/*.yaml',
    'params/*.yml',
    'params/*.json',
    'config.yaml',
    'config.yml',
    'config.json',
    'config.toml',
    'args.json',
    '.hydra/config.yaml',
    '.hydra/overrides.yaml',
    'wandb/config.yaml',
    'wandb/run-*/files/config.yaml',
    'FROZEN_CONFIG.json',
    'resolved_config.json',
    'resolved_config.yaml',
)
MAX_BYTES = 1024 * 1024


def process_info(root, spec=None, execution=None):
    spec = spec or {}
    state = execution or {}
    if not state:
        for name in dict.fromkeys([spec.get('state_file') or 'STATUS.json', 'status.json', 'STATE.json']):
            try:
                path = (Path(root) / name).resolve()
                if not path.is_relative_to(Path(root).resolve()) or path.stat().st_size > 65536:
                    continue
                state = json.loads(path.read_text())
                if isinstance(state, dict):
                    break
            except (OSError, ValueError, TypeError):
                continue
    if not isinstance(state, dict):
        state = {}
    pid = state.get('child_pid') or state.get('pid') or state.get('supervisor_pid')
    if not pid and spec.get('cmdline_match'):
        try:
            import threading

            pattern = re.compile(spec['cmdline_match'])
            child = subprocess.Popen(
                ['ps', '-ww', '-eo', 'pid=,args='], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
            )
            timer = threading.Timer(2, child.kill)
            timer.start()
            try:
                for line in child.stdout:
                    parts = line.decode(errors='replace').strip().split(None, 1)
                    if len(parts) != 2 or not parts[0].isdigit():
                        continue
                    candidate, args = parts
                    if int(candidate) != os.getpid() and pattern.search(args):
                        pid = int(candidate)
                        break
            finally:
                timer.cancel()
                if child.poll() is None:
                    child.kill()
                child.wait()
        except (ValueError, OSError, subprocess.SubprocessError, re.error):
            pass
    try:
        pid = int(pid)
        if pid <= 0:
            return {}
        # Field 22 follows the parenthesized comm, which may contain spaces.
        start = Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[19]
        return dict(pid=pid, start=start)
    except (ValueError, TypeError, OSError, IndexError):
        return {}


def output(args, timeout=3):
    try:
        result = subprocess.run(
            args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout, check=True
        )
        return result.stdout.decode(errors='replace').strip() if len(result.stdout) <= 262144 else None
    except (OSError, subprocess.SubprocessError):
        return None


def environment_info(argv=None):
    # Treat the target environment as data: starting its Python runs .pth hooks.
    interpreter = sys.executable
    if (
        argv
        and Path(argv[0]).is_absolute()
        and re.fullmatch(r'python(?:\d+(?:\.\d+)*)?', Path(argv[0]).name)
    ):
        interpreter = argv[0]
    binary = Path(interpreter)
    prefix = binary.parent.parent
    info = dict(hostname=socket.gethostname(), interpreter=interpreter, python=None, torch=None)
    try:
        if binary.resolve() == Path(sys.executable).resolve():
            info['python'] = sys.version.split()[0]
        cfg = prefix / 'pyvenv.cfg'
        if cfg.stat().st_size <= 65536:
            match = re.search(r'^version\s*=\s*([\d.]+)', cfg.read_text(), re.M)
            if match:
                info['python'] = match[1]
    except (OSError, UnicodeError, RuntimeError):
        pass
    for pattern in (
        'lib/python*/site-packages/torch-*.dist-info/METADATA',
        'lib64/python*/site-packages/torch-*.dist-info/METADATA',
    ):
        for index, path in enumerate(prefix.glob(pattern)):
            if index >= 20:
                break
            try:
                with path.open() as stream:
                    header = stream.read(65536)
                match = re.search(r'^Version:\s*(\S+)', header, re.M)
                if match:
                    info['torch'] = match[1]
                    return info
            except (OSError, UnicodeError):
                continue
    return info


def capture(request):
    root = Path(request['root']).expanduser().resolve()
    up = min(5, max(0, int(request.get('config_search_up', 2))))
    parents = [root, *list(root.parents)[:up]]
    boundary = parents[-1]
    patterns = ([] if request.get('config_files_mode') == 'replace' else list(PATTERNS)) + request.get(
        'config_files', []
    )
    found = {}
    overflow = 0
    for parent in parents:
        for pattern in patterns:
            if Path(pattern).is_absolute():
                continue
            for name in glob.iglob(os.path.join(glob.escape(str(parent)), pattern), recursive=True):
                path = Path(name)
                try:
                    resolved = path.resolve()
                    if (
                        not resolved.is_relative_to(boundary)
                        or not path.is_file()
                        or path.suffix.lower() not in ('.yaml', '.yml', '.json', '.toml')
                    ):
                        continue
                    if str(resolved) in found:
                        continue
                    if len(found) >= 100:
                        overflow += 1
                        break
                    stat = path.stat()
                    relative = os.path.relpath(path, root)
                    item = dict(path=relative, size=stat.st_size)
                    if len(found) >= 20 or stat.st_size > MAX_BYTES:
                        item.update(
                            summary_only=True,
                            reason='file count limit (20)'
                            if len(found) >= 20
                            else 'file size limit (1 MiB)',
                            hash_kind='size/mtime',
                            sha256=hashlib.sha256(
                                f'{stat.st_size}:{stat.st_mtime_ns}'.encode()
                            ).hexdigest(),
                        )
                    else:
                        with path.open('rb') as stream:
                            raw = stream.read(MAX_BYTES + 1)
                        if len(raw) > MAX_BYTES:
                            item.update(
                                summary_only=True,
                                reason='file grew beyond 1 MiB',
                                hash_kind='prefix',
                                sha256=hashlib.sha256(raw).hexdigest(),
                            )
                        else:
                            item.update(
                                raw=raw.decode('utf-8', errors='replace'),
                                sha256=hashlib.sha256(raw).hexdigest(),
                                hash_kind='content',
                            )
                    found[str(resolved)] = item
                except (OSError, ValueError):
                    continue
    process = request.get('process') or process_info(root, request)
    cmdline = None
    argv = None
    if process.get('pid'):
        # Recheck start identity so a recycled PID cannot label this run.
        current = process_info(root, execution={'pid': process['pid']})
        if current == process:
            cmdline = output(['ps', '-ww', '-p', str(process['pid']), '-o', 'args='])
            try:
                with open(f'/proc/{process["pid"]}/cmdline', 'rb') as stream:
                    raw_args = stream.read(MAX_BYTES + 1)
                if len(raw_args) <= MAX_BYTES:
                    argv = [part.decode(errors='replace') for part in raw_args.rstrip(b'\0').split(b'\0')]
            except OSError:
                pass
    repo = request.get('git_repo') or output(
        ['git', '--no-optional-locks', '-C', str(root), 'rev-parse', '--show-toplevel']
    )
    git = {}
    if repo:
        repo = os.path.expanduser(repo)
        for key, args in [
            ('commit', ['rev-parse', 'HEAD']),
            ('branch', ['rev-parse', '--abbrev-ref', 'HEAD']),
            ('title', ['log', '-1', '--format=%s']),
        ]:
            value = output(
                [
                    'git',
                    '--no-pager',
                    '--no-optional-locks',
                    '-c',
                    'core.fsmonitor=false',
                    '-c',
                    'log.showSignature=false',
                    '-C',
                    repo,
                    *args,
                ]
            )
            if value is not None:
                git[key] = value
        # Even `status` can execute repository clean/process filters while hashing files.
        keys = output(['git', '--no-optional-locks', '-C', repo, 'config', '--name-only', '--list'])
        if keys is not None and not any(key.lower().startswith('filter.') for key in keys.splitlines()):
            status = output(
                [
                    'git',
                    '--no-optional-locks',
                    '-c',
                    'core.fsmonitor=false',
                    '-C',
                    repo,
                    'status',
                    '--porcelain',
                    '--untracked-files=all',
                    '--ignore-submodules=dirty',
                ]
            )
            if status is not None:
                git['dirty_files'] = len(status.splitlines())
    environment = environment_info(argv)
    return dict(
        files=list(found.values()),
        omitted_files=overflow,
        cmdline=cmdline,
        argv=argv,
        git=git,
        environment=environment,
        process=process,
    )


def main():
    requests = json.load(sys.stdin)
    gpu = output(['nvidia-smi', '--query-gpu=name,driver_version', '--format=csv,noheader'], 3)
    results = []
    for request in requests:
        try:
            snapshot = capture(request)
            if gpu:
                snapshot['environment']['gpu_driver'] = gpu.splitlines()
            results.append(dict(id=request['id'], snapshot=snapshot))
        except (OSError, ValueError, TypeError) as error:
            results.append(dict(id=request['id'], error=type(error).__name__))
    print(json.dumps(results, allow_nan=False))


if __name__ == '__main__':
    main()
