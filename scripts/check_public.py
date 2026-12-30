"""Fail on private identifiers in publishable files, including documentation and fixtures."""
import argparse
from contextlib import contextmanager
from dataclasses import dataclass
import os
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile


# Escapes let the policy scan its own source without exempting this file or its tests.
RULES = [
    ('private key', re.compile(r'-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----'), False),
    ('personal path', re.compile(r'/data/\x70rivate-user', re.I), False),
    ('provider identifier', re.compile(r'\x70rivate-provider', re.I), False),
    ('privileged account', re.compile(r'\x72oot@', re.I), False),
    ('account identifier', re.compile(r'\x70rivate-user', re.I), False),
    ('IPv4 literal', re.compile(r'\d+\.\d+\.\d+\.\d+'), False),
    ('task identifier', re.compile(r'\x70rivate-task', re.I), True),
]


@dataclass(frozen=True)
class Finding:
    path: str
    line: int
    rule: str


@contextmanager
def git_context(root):
    probe = subprocess.run(['git', '-C', str(root), 'rev-parse', '--show-toplevel'],
                           capture_output=True, text=True)
    if probe.returncode == 0:
        yield ['git', '-C', str(root)]
    else:
        # A source archive has no index; use Git's ignore semantics without initializing it.
        with tempfile.TemporaryDirectory(prefix='monitor-public-scan-') as temp:
            subprocess.run(['git', 'init', '--quiet', temp], check=True)
            yield ['git', '-C', str(root), '--git-dir', str(Path(temp)/'.git'), '--work-tree', str(root)]


def source_files(root):
    with git_context(Path(root).resolve()) as git:
        data = subprocess.check_output([*git, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'])
    return sorted({Path(os.fsdecode(name)) for name in data.split(b'\0') if name})


def private_file(path):
    name = path.name.lower()
    return (
        path.parts[0] in {'cache', 'artifacts', 'diagnostics', '.venv'}
        or 'node_modules' in path.parts
        or name in {'.env', 'id_rsa', 'id_ed25519', 'config.demo.yaml'}
        or (name.startswith('.env.') and name != '.env.example')
        or (len(path.parts) == 1 and (name == 'config.yaml' or name.startswith('config.yaml.')))
        or name.endswith(('.local.yaml', '.local.yml', '.key', '.pem', '.p12', '.bak', '.pt', '.pth',
                          '.ckpt', '.onnx', '.safetensors', '.db'))
        or '.sqlite' in name
    )


def scan(root, private_names=(), *, files=None):
    root = Path(root).resolve()
    rules = RULES + [('private name', re.compile(re.escape(name), re.I), False)
                     for name in private_names if name.strip()]
    findings = []
    files = source_files(root) if files is None else files
    for relative in files:
        path = root/relative
        if not path.exists() and not path.is_symlink():
            continue  # A tracked deletion has no publishable content.
        if private_file(relative):
            findings.append(Finding(relative.as_posix(), 0, 'local data or credential file'))
            continue
        allowed_task = relative.parts[0] in ('plugins', 'examples')
        texts = [(0, relative.as_posix())]
        if path.is_symlink():
            texts.append((1, os.readlink(path)))
        elif path.is_file():
            try:
                text = path.read_text(encoding='utf-8')
            except UnicodeError:
                text = ''  # Still check binary filenames; image alt text is ordinary Markdown.
            texts.extend(enumerate(text.splitlines(), 1))
        for line, text in texts:
            for label, pattern, task_only in rules:
                if not (task_only and allowed_task) and pattern.search(text):
                    findings.append(Finding(relative.as_posix(), line, label))
    return findings + check_doc_media(root, files)


def check_doc_media(root, files=None):
    """Only demo+privacy captures with matching image bytes may appear in public docs."""
    manifest = root/'docs/assets/captures.json'
    captures = json.loads(manifest.read_text()) if manifest.exists() else {}
    findings = []
    for relative in (source_files(root) if files is None else files):
        if relative.suffix.lower() != '.md' or not (relative.parts[0]=='docs' or relative.name=='README.md'):
            continue
        path = root/relative
        if not path.is_file():
            continue
        for line, text in enumerate(path.read_text().splitlines(),1):
            urls = re.findall(r'!\[[^\]]*\]\(([^\s)]+)',text) + re.findall(r'<img\b[^>]*\bsrc=["\']([^"\']+)',text)
            for url in urls:
                if not re.search(r'\.(?:png|gif|jpe?g|webp)(?:[#?].*)?$',url,re.I):
                    continue
                image = (path.parent/url).resolve()
                if not image.is_relative_to(root):
                    findings.append(Finding(relative.as_posix(),line,'unverifiable documentation image'))
                    continue
                record = captures.get(image.relative_to(root).as_posix(),{})
                valid = record.get('demo') is True and record.get('privacy') is True and image.is_file()
                if not valid or hashlib.sha256(image.read_bytes()).hexdigest()!=record.get('sha256'):
                    findings.append(Finding(relative.as_posix(),line,'documentation image requires demo+privacy provenance'))
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--private-name', action='append', default=[])
    args = parser.parse_args()
    names = args.private_name + [n.strip() for n in re.split(r'[\n,]', os.getenv('PRIVATE_NAMES', '')) if n.strip()]
    findings = scan(args.root, names)
    for item in findings:
        # Report the location, never echo a detected private value into CI logs.
        location = item.path
        for _, pattern, _ in RULES:
            location = pattern.sub('[redacted]',location)
        for name in names:
            location = re.sub(re.escape(name),'[redacted]',location,flags=re.I)
        print(f'{location}:{item.line}: {item.rule}')
    if findings:
        print(f'FAIL: {len(findings)} public-source privacy violations')
        raise SystemExit(1)
    print('PASS: public source, docs, examples, fixtures and image alt text')


if __name__ == '__main__':
    main()
