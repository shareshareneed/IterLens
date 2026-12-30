"""Build a source bundle and an installable dashboard with a fresh UI."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from zipfile import ZipFile

from .check_public import scan, source_files


def frontend_notices(frontend):
    """Carry upstream notices for the runtime dependency tree, including bundled fonts."""
    lock = json.loads((frontend / 'package-lock.json').read_text())
    for name, meta in sorted(lock['packages'].items()):
        if not name or meta.get('dev'):
            continue
        folder = (frontend / name).resolve()
        if not folder.is_relative_to((frontend / 'node_modules').resolve()):
            raise ValueError('Dependency outside node_modules')
        manifest = json.loads((folder / 'package.json').read_text())
        if manifest['version'] != meta['version']:
            raise ValueError(f'Run npm ci to install the locked version of {name}')
        files = [p for p in folder.iterdir() if p.name.lower().split('.')[0] in {'license', 'notice'}]
        if not files:
            raise ValueError(f'Missing third-party license for {name}')
        files.extend((folder / 'licenses').glob('LICENSE*'))
        yield f"{manifest['name']} {manifest['version']}\n"
        for path in sorted(files):
            if not path.resolve().is_relative_to(folder) or not path.is_file():
                raise ValueError(f'Unexpected license path for {name}')
            yield path.read_text(encoding='utf-8').strip() + '\n'


def public_metadata(info):
    info.uid = info.gid = 0
    info.uname = info.gname = ''
    info.pax_headers.clear()
    return info


def build(root, output):
    files = source_files(root)
    issues = scan(root, files=files)
    if issues:
        raise SystemExit(issues)
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        stage = Path(work)
        source = []
        for name in files:
            path = root / name
            if name in (Path('.venv'), Path('frontend/node_modules')):
                continue
            if path.is_symlink():
                raise ValueError(f'Symlink in release: {name}')
            if not path.is_file():
                continue
            source.append(name)
            if (
                name.parts[0] in {'backend', 'iterlens', 'examples', 'plugins', 'pyproject.toml', 'README.md', 'LICENSE', 'NOTICE'}
                and 'tests' not in name.parts
            ):
                (stage / name).parent.mkdir(exist_ok=True, parents=True)
                shutil.copyfile(path, stage / name)
        web = stage / 'backend/web'
        subprocess.run(
            ['npm', 'run', 'build', '--', '--outDir', str(web)], cwd=root / 'frontend', check=True
        )
        notices = web / 'assets/third-party-notices.txt'
        notices.write_text('\n'.join(frontend_notices(root / 'frontend')), encoding='utf-8')
        subprocess.run(
            [sys.executable, '-c', 'from setuptools.build_meta import build_wheel; build_wheel("dist")'],
            cwd=stage,
            check=True,
        )
        (wheel,) = (stage / 'dist').glob('*.whl')
        with ZipFile(wheel) as z:
            for name in ['backend/web/index.html', 'backend/fixtures/rsl_rl.log', 'backend/cli.py',
                         'iterlens/__init__.py', 'iterlens/__main__.py', 'iterlens/plugins.py',
                         'backend/web/assets/third-party-notices.txt']:
                z.getinfo(name)
            for license_file in ('LICENSE', 'NOTICE'):
                if not any(n.endswith('.dist-info/licenses/' + license_file) for n in z.namelist()):
                    raise ValueError(f'Missing {license_file} in distribution')
            if not any(n.startswith('backend/web/assets/') and n.endswith('.js') for n in z.namelist()):
                raise ValueError('Missing dashboard assets')
        archive = wheel.with_name(wheel.name.split('-py3-')[0] + '-source.tar.gz')
        with tarfile.open(archive, 'w:gz') as out:
            for name in source:
                out.add(root / name, arcname=Path('iterlens') / name,
                        recursive=False, filter=public_metadata)
        with tarfile.open(archive) as check:
            if any(m.uid or m.gid or m.uname or m.gname for m in check):
                raise ValueError('Source archive contains local ownership metadata')
        with (output / 'SHA256SUMS').open('w') as manifest:
            for path in (wheel, archive):
                print(shutil.copyfile(path, output / path.name))
                print(hashlib.sha256(path.read_bytes()).hexdigest(), path.name, sep='  ', file=manifest)


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    build(root, Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'dist')
