"""Optional read-only bridge from an external selector. See docs/INTEGRATION.md."""

import json
import os
import re
from pathlib import Path

from fastapi import HTTPException


def selection(db, run_id):
    root = os.environ.get('ITERLENS_SELECTION_DIR')
    if not root or not re.fullmatch(r'[a-zA-Z0-9_-]{1,128}', run_id):
        return None
    path = Path(root) / f'{run_id}.json'
    try:
        if path.is_symlink() or not path.is_file():
            return None
        with path.open('rb') as stream:
            payload = stream.read(65537)
        if len(payload) <= 65536:
            data = json.loads(payload)
            if (isinstance(data, dict) and data.get('run_id') == run_id
                    and data.get('split') == 'dev' and data.get('version') == 1):
                return data
    except FileNotFoundError:
        return None
    except (ValueError, OSError, RecursionError):
        pass
    raise HTTPException(422, 'Invalid selection report')


def register(registry):
    registry.register_page('selection', selection)
