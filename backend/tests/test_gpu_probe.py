"""GPU command failures must survive SSH discovery without hiding other data."""
import io
import json
import subprocess
import sys

import pytest

from backend.collector import DISCOVER


@pytest.mark.parametrize('stdout,stderr,detail', [
    ('Failed to initialize NVML: Driver/library version mismatch\nNVML library version: 595.112\n', '', 'Driver/library version mismatch'),
    ('', 'Permission denied', 'Permission denied'),
    ('', '', 'no diagnostic output'),
])
def test_gpu_error_preserves_stdout_and_return_code(monkeypatch, capsys, stdout, stderr, detail):
    monkeypatch.setattr(sys, 'stdin', io.StringIO('[]'))
    monkeypatch.setattr(subprocess, 'run', lambda *args, **kwargs:
                        subprocess.CompletedProcess(args[0], 18, stdout, stderr))
    exec(DISCOVER, {'__name__': 'remote_probe'})
    result = json.loads(capsys.readouterr().out)
    assert result['runs'] == [] and result['gpu_csv'] == ''
    assert 'exited 18' in result['gpu_error'] and detail in result['gpu_error']
