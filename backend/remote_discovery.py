"""Read-only discovery sent with the stdlib sniffer to a local or SSH Python process."""

import csv
import glob
import hashlib
import os
import re
import subprocess
import time
from pathlib import Path

DEFAULT_GLOBS = {
    'csv': '*.csv',
    'jsonl': '*.jsonl',
    'wandb': '**/wandb-summary.json',
    'unrecognized': '__no_metrics__',
}
EXTENSIONS = {
    'textlog': ('.log', '.txt'),
    'csv': ('.csv',),
    'jsonl': ('.jsonl',),
    'wandb': ('wandb-summary.json',),
}


def _fail(error):
    raise error


def _files(root, spec, source_type):
    files = []
    if source_type == 'tfevents':
        locations = os.walk(root, onerror=_fail)
    else:
        log_pattern = os.path.expanduser(spec.get('log_glob') or DEFAULT_GLOBS.get(source_type, '*.log'))
        if not os.path.isabs(log_pattern):
            log_pattern = os.path.join(glob.escape(root), log_pattern)
        elif log_pattern.startswith(root.rstrip('/') + '/'):
            log_pattern = glob.escape(root) + log_pattern[len(root) :]
        matches = sorted(set(glob.glob(log_pattern, recursive=True)))
        locations = (
            (os.path.dirname(os.path.abspath(p)), [], [os.path.basename(p)])
            for p in matches
            if os.path.commonpath([root, os.path.abspath(p)]) == root
        )
    checkpoints = []
    for directory, dirs, names in locations:
        if source_type == 'tfevents' and spec.get('_exclude'):
            dirs[:] = [name for name in dirs if os.path.join(directory, name) not in spec['_exclude']]
        dirs.sort()
        for name in sorted(names):
            if source_type == 'tfevents' and not name.startswith('events.out.tfevents.'):
                match = re.fullmatch(r'(?:model|checkpoint|teacher|student)_u?([0-9]{1,10})[.]pt', name)
                if match and (directory == root or os.path.basename(directory) == 'checkpoints'):
                    checkpoints.append(int(match[1]))
                continue
            path = os.path.join(directory, name)
            try:
                stat = os.stat(path)
                if not os.path.isfile(path) or os.path.commonpath([root, os.path.realpath(path)]) != root:
                    continue
                if spec.get('log_glob') == '**/*':
                    if source_type in EXTENSIONS and not name.lower().endswith(EXTENSIONS[source_type]):
                        continue
                with open(path, 'rb') as f:
                    head = (
                        hashlib.sha256(f.read(64)).hexdigest()
                        if source_type == 'tfevents' and stat.st_size >= 64
                        else ''
                    )
                files.append(
                    dict(
                        path=os.path.relpath(path, root),
                        size=stat.st_size,
                        mtime_ns=stat.st_mtime_ns,
                        identity=f'{stat.st_dev}:{stat.st_ino}:{head}',
                    )
                )
            except FileNotFoundError:
                continue
    return files, sorted(set(checkpoints))[-200:]


def _run(root, spec, detection, read_execution, process_info, discovery_metadata):
    source_type = spec.get('source', 'tfevents')
    config_index = spec['_config_index']
    if not os.path.isdir(root):
        return dict(
            path=root,
            name=os.path.basename(root) or root,
            files=[],
            source_type='unrecognized',
            config_index=config_index,
            execution=None,
            metadata=dict(
                framework='unknown',
                simulator=spec.get('simulator'),
                detection=detection,
                hyperparameters={},
                git_commit=None,
            ),
        )
    files, checkpoints = _files(root, spec, source_type)
    execution = read_execution(root, spec)
    process = process_info(root, spec, execution)
    if execution:
        execution.pop('pid', None)
    return dict(
        path=root,
        name=spec.get('_name') or os.path.basename(root) or root,
        files=files,
        source_type=source_type,
        config_index=config_index,
        execution=execution,
        config_process=process,
        parser_mode=spec.get('mode', 'patterns'),
        plugin_metadata=discovery_metadata(root, spec),
        fixed_name=bool(spec.get('_name')),
        metadata=dict(
            checkpoint_steps=checkpoints,
            framework=detection['framework'],
            simulator=spec.get('simulator') or detection['simulator'],
            detection=detection,
        ),
    )


def _nested(result):
    # A registered child owns its events. An empty parent is just a container.
    events = {row['path']: row for row in result.values() if row['source_type'] == 'tfevents'}
    parents = {}
    covered = {}
    for path, run in events.items():
        for ancestor in Path(path).parents:
            parent = str(ancestor)
            if parent in events:
                parents.setdefault(path, events[parent])
                covered.setdefault(parent, set()).update(
                    os.path.join(path, f['path']) for f in run['files']
                )
    for path, run in events.items():
        if path in covered:
            run['files'] = [f for f in run['files'] if os.path.join(path, f['path']) not in covered[path]]
            if not run['files']:
                result.pop((path, 'tfevents'))
                continue
        if path in parents and not run.get('fixed_name'):
            run['name'] = parents[path]['name'] + ' / ' + run['name']


def assign_run_gpus(runs, gpu_csv):
    inventory = {
        row[6].strip(): int(row[0])
        for row in csv.reader(gpu_csv.splitlines())
        if len(row) == 7 and row[0].strip().isdigit() and row[6].strip().startswith('GPU-')
    }
    candidates = []
    for run in runs:
        run['metadata']['gpu_assignment'] = None
        process = run.get('config_process') or {}
        state = run.get('execution') or {}
        if (
            inventory
            and process.get('pid')
            and (not state or state.get('status', '').upper() in ('RUNNING', 'TRAINING', 'CHECKPOINTING'))
        ):
            candidates.append((run, process))
    if not candidates:
        return
    by_pid = {}
    try:
        query = subprocess.run(
            ['nvidia-smi', '--query-compute-apps=pid,gpu_uuid', '--format=csv,noheader,nounits'],
            capture_output=True,
            text=True,
            timeout=3,
            check=True,
        )
        for row in csv.reader(query.stdout.splitlines()):
            if len(row) == 2 and row[0].strip().isdigit() and row[1].strip() in inventory:
                by_pid.setdefault(int(row[0]), set()).add(row[1].strip())
    except (OSError, subprocess.SubprocessError):
        pass
    for run, process in candidates:
        pid = process['pid']
        root = Path('/proc') / str(pid)
        try:
            stat = (root / 'stat').read_text().rsplit(')', 1)[1].split()
            if stat[0] in ('Z', 'X') or stat[19] != process['start']:
                continue
            stamp = (run.get('execution') or {}).get('time')
            if stamp:
                # An old state file can refer to a PID already reused by another run.
                boot = next(
                    int(s.split()[1])
                    for s in Path('/proc/stat').read_text().splitlines()
                    if s.startswith('btime ')
                )
                if boot + int(stat[19]) / os.sysconf('SC_CLK_TCK') > stamp + 2:
                    continue
        except (OSError, IndexError, ValueError, StopIteration):
            continue
        try:
            with (root / 'environ').open('rb') as f:
                env = f.read(1024 * 1024).split(b'\0')
            mask = next(
                (
                    item.partition(b'=')[2].decode('ascii', 'replace')
                    for item in env
                    if item.startswith(b'CUDA_VISIBLE_DEVICES=')
                ),
                None,
            )
        except OSError:
            mask = None
        used = by_pid.get(pid, set())
        devices = set(mask.split(',')) if mask is not None else set()
        if devices == {'0'} and len(inventory) == 1:
            devices = set(inventory)
        visible = devices if devices and devices <= inventory.keys() else set()
        if mask in ('', '-1'):
            continue
        if used and (not visible or used <= visible):
            uuids, source = used, 'compute'
        elif visible:
            uuids, source = visible, 'visible'
        else:
            continue
        run['metadata']['gpu_assignment'] = dict(indices=sorted(inventory[u] for u in uuids), source=source)


def _gpu_probe():
    gpu_csv = ''
    gpu_error = None
    try:
        p = subprocess.run(
            [
                'nvidia-smi',
                '--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,uuid',
                '--format=csv,noheader,nounits',
            ],
            capture_output=True,
            text=True,
            timeout=8,
        )
        if p.returncode:
            detail = (p.stderr.strip() or p.stdout.strip())[:300]
            gpu_error = f'nvidia-smi exited {p.returncode}: ' + (detail or 'no diagnostic output')
        else:
            gpu_csv = p.stdout
    except (FileNotFoundError, subprocess.TimeoutExpired) as e:
        gpu_error = type(e).__name__ + ': nvidia-smi unavailable'
    return gpu_csv, gpu_error


def _host(runs):
    host = {}
    try:
        with open('/proc/meminfo') as stream:
            for line in stream:
                if line.startswith('MemAvailable:'):
                    host['available_gib'] = round(int(line.split()[1]) / 1048576, 2)
                    break
    except (OSError, ValueError, IndexError):
        pass
    try:
        root = runs[0]['path'] if runs else os.getcwd()
        fs = os.statvfs(root)
        host['disk_gib'] = round(fs.f_bavail * fs.f_frsize / 1073741824, 2)
        host['disk_root'] = root
        for run in runs:
            try:
                run['metadata']['disk_device'] = str(os.stat(run['path']).st_dev)
            except OSError:
                pass
        host['disk_device'] = str(os.stat(root).st_dev)
        mount = os.path.realpath(root)
        while not os.path.ismount(mount):
            parent = os.path.dirname(mount)
            if parent == mount:
                break
            mount = parent
        host['disk_mount'] = mount
    except OSError:
        pass
    return host


def discover(sources, read_execution, process_info, discovery_metadata, errors=None):
    result = {}
    if errors is None:
        errors = {}
    for root, spec, detection in sources:
        try:
            row = _run(root, spec, detection, read_execution, process_info, discovery_metadata)
        except OSError as error:
            errors[root] = type(error).__name__ + ' (errno %s)' % error.errno
            continue
        result[root, row['source_type']] = row
    _nested(result)
    runs = list(result.values())
    gpu_csv, gpu_error = _gpu_probe()
    assign_run_gpus(runs, gpu_csv)
    host = _host(runs)
    return dict(runs=runs, now=time.time(), gpu_csv=gpu_csv, gpu_error=gpu_error, host=host, source_errors=errors)
