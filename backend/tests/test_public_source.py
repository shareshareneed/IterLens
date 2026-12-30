import subprocess
import hashlib
import json
import sys
from pathlib import Path
from scripts.check_public import scan, source_files


def write(root, name, text):
    path = root/name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def test_docs_alt_fixtures_and_case_insensitive_terms(tmp_path):
    address = '.'.join(map(str, [192, 0, 2, 10]))
    write(tmp_path, 'docs/view.md', f'![Server {address}](image.png)')
    write(tmp_path, 'backend/fixtures/sample.log', '/data/' + ('private-' + 'user'))
    write(tmp_path, 'docs/name.txt', ('PRIVATE-' + 'PROVIDER'))
    findings = scan(tmp_path)
    assert {'docs/view.md', 'backend/fixtures/sample.log', 'docs/name.txt'} <= {f.path for f in findings}


def test_only_task_terms_are_allowed_in_plugin_and_example(tmp_path):
    term = ('PRIVATE-' + 'TASK')
    write(tmp_path, 'plugins/lab/README.md', term)
    write(tmp_path, 'examples/lab/config.yaml', term.lower())
    assert scan(tmp_path) == []
    write(tmp_path, 'docs/plugin.md', term)
    write(tmp_path, 'plugins/lab/private.txt', 'ro' + 'ot@host')
    write(tmp_path, 'examples-other/readme.md', term)
    assert {f.path for f in scan(tmp_path)} == {'docs/plugin.md', 'plugins/lab/private.txt', 'examples-other/readme.md'}


def test_ignored_runtime_is_skipped_but_tracked_content_is_checked(tmp_path):
    write(tmp_path, '.gitignore', 'cache/\n*.local.yaml\n')
    write(tmp_path, 'cache/private.log', 'ro' + 'ot@host')
    write(tmp_path, 'config.local.yaml', 'ro' + 'ot@host')
    assert scan(tmp_path) == []  # Also works in an uninitialized source checkout.
    subprocess.run(['git', 'init', '--quiet', str(tmp_path)], check=True)
    subprocess.run(['git', '-C', str(tmp_path), 'add', '-f', 'config.local.yaml'], check=True)
    assert [f.path for f in scan(tmp_path)] == ['config.local.yaml']
    assert all(not p.as_posix().startswith('cache/') for p in source_files(tmp_path))


def test_reject_private_files_and_key_blocks_even_if_tracked(tmp_path):
    files = ['.env.local', 'config.yaml', 'diagnostics/note.txt', 'model.pt', 'run.sqlite3-wal']
    for name in files + ['.env.example']:
        write(tmp_path, name, 'value')
    write(tmp_path, 'notes.md', '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----')
    assert {f.path for f in scan(tmp_path)} == {*files, 'notes.md'}


def test_private_names_and_filenames(tmp_path):
    write(tmp_path, 'docs/profile.txt', 'Example Researcher')
    assert scan(tmp_path) == []
    assert scan(tmp_path, ['Example Researcher'])[0].rule == 'private name'
    token = ('private-' + 'user')
    write(tmp_path, f'docs/{token}.txt', 'clean')
    assert any(f.line == 0 for f in scan(tmp_path))
    command=Path(__file__).resolve().parents[2]/'scripts/check_public.py'
    result=subprocess.run([sys.executable,str(command),'--root',str(tmp_path)],capture_output=True,text=True)
    assert result.returncode==1 and token not in result.stdout.lower()


def test_doc_capture_requires_demo_privacy_and_matching_image(tmp_path):
    write(tmp_path,'README.md','![Synthetic dashboard](docs/assets/demo.png)')
    image=tmp_path/'docs/assets/demo.png'
    image.parent.mkdir(parents=True)
    image.write_bytes(b'\x89PNG\r\n')
    assert any('provenance' in f.rule for f in scan(tmp_path))
    record=dict(demo=True,privacy=True,sha256=hashlib.sha256(image.read_bytes()).hexdigest())
    write(tmp_path,'docs/assets/captures.json',json.dumps({'docs/assets/demo.png':record}))
    assert scan(tmp_path)==[]
    image.write_bytes(b'changed')
    assert any('provenance' in f.rule for f in scan(tmp_path))


def test_archive_scan_from_ignored_subdirectory(tmp_path, monkeypatch):
    write(tmp_path, '.gitignore', 'artifacts/\n')
    write(tmp_path, 'README.md', 'Example Researcher')
    write(tmp_path, 'artifacts/report.txt', 'private')
    monkeypatch.chdir(tmp_path / 'artifacts')
    assert [item.path for item in scan(tmp_path, ['Example Researcher'])] == ['README.md']
