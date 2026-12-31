"""Process lifetime, SSH options and safe local log-cache paths."""

import asyncio
import os
import shlex
import signal
import sys
import tempfile
from contextlib import asynccontextmanager, suppress
from dataclasses import replace
from pathlib import Path, PurePosixPath

from .config import Server


async def command(args, timeout, data=None):
    child = await asyncio.create_subprocess_exec(
        *args,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        start_new_session=True,
    )
    try:
        out, err = await asyncio.wait_for(child.communicate(data), timeout)
    except (asyncio.TimeoutError, asyncio.CancelledError):
        if child.returncode is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        await child.communicate()
        raise
    if child.returncode:
        # A remote script failure still proves the host was reachable.
        failure = ConnectionError if args[0] == 'ssh' and child.returncode == 255 else RuntimeError
        raise failure(
            err.decode(errors='replace').strip()[:600] or f'{args[0]} exited {child.returncode}'
        )
    return out


def ssh_args(server: Server):
    args = [
        'ssh',
        '-C',
        '-o',
        'BatchMode=no' if os.environ.get('SSH_ASKPASS') else 'BatchMode=yes',
        '-o',
        'ConnectTimeout=10',
        '-o',
        'ServerAliveInterval=10',
        '-o',
        'ServerAliveCountMax=2',
    ]
    if server.control_path:
        args += ['-o', 'ControlMaster=auto', '-o', 'ControlPersist=60', '-S', server.control_path]
    if os.environ.get('SSH_ASKPASS'):
        args += ['-o', 'NumberOfPasswordPrompts=1']
    if server.ssh_bind_interface:
        state = Path('/sys/class/net') / server.ssh_bind_interface / 'operstate'
        if state.is_file() and state.read_text().strip() == 'up':
            args += ['-B', server.ssh_bind_interface]
    if server.port:
        args += ['-p', str(server.port)]
    return args


@asynccontextmanager
async def ssh_session(server):
    if server.ssh_host == 'local' or os.name != 'posix':
        yield server
        return
    # Short, private path per worker. A changed host, port or binding starts a new worker.
    with tempfile.TemporaryDirectory(prefix='il-', dir='/tmp') as directory:
        worker = replace(server, control_path=directory + '/ssh')
        try:
            yield worker
        finally:
            if os.path.exists(worker.control_path):
                with suppress(OSError, RuntimeError, asyncio.TimeoutError):
                    await command([*ssh_args(worker), '-O', 'exit', worker.ssh_host], 2)


def python_args(server, script):
    flags = ['-I', '-S', '-B', '-c', script]
    if server.ssh_host == 'local':
        return [sys.executable, *flags]
    return [*ssh_args(server), server.ssh_host, shlex.join(['python3', *flags])]


def cache_file(root: Path, relative: str, source_type='tfevents'):
    rel = PurePosixPath(relative)
    if (
        rel.is_absolute()
        or '..' in rel.parts
        or '\0' in relative
        or not rel.name
        or (source_type == 'tfevents' and not rel.name.startswith('events.out.tfevents.'))
    ):
        raise ValueError('Invalid source file path returned by server')
    target = root.joinpath(*rel.parts)
    if target.is_symlink() or not target.resolve().is_relative_to(root.resolve()):
        raise ValueError('Cache path escapes the configured run directory')
    return target


def local_append(remote: Path, cache: Path, files: list, source_type='tfevents'):
    for entry in files:
        target = cache_file(cache, entry['path'], source_type)
        target.parent.mkdir(parents=True, exist_ok=True)
        offset = target.stat().st_size if target.exists() else 0
        remaining = max(0, entry['size'] - offset)
        origin = remote / entry['path']
        if not origin.resolve().is_relative_to(remote.resolve()):
            raise ValueError('Source path escapes run directory')
        with origin.open('rb') as source, target.open('ab') as output:
            source.seek(offset)
            while remaining:
                chunk = source.read(min(1024 * 1024, remaining))
                if not chunk:
                    raise OSError('Source file changed while copying; retrying next poll')
                output.write(chunk)
                remaining -= len(chunk)
            if source_type == 'tfevents':
                output.flush()
                os.fsync(output.fileno())


def repair_block(path, offset, data):
    with path.open('r+b') as cache:
        cache.seek(offset)
        old = cache.read(len(data))
        if len(old) != len(data):
            raise OSError('Cache changed during repair')
        if old == data:
            return False
        cache.seek(offset)
        cache.write(data)
        cache.flush()
        os.fsync(cache.fileno())
        return True


def clear_raw_cache(root: Path, cache_dir: Path):
    if not root.exists():
        return
    if root.is_symlink() or not root.resolve().is_relative_to(cache_dir.resolve()):
        raise ValueError('Refusing cache cleanup outside cache_dir')
    # Keep inodes and persisted cursors: refill on reconnect resumes text parsing, not replay.
    for path in root.rglob('*'):
        if path.is_file() and not path.is_symlink():
            with path.open('wb'):
                pass
