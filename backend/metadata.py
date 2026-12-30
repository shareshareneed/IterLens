"""Compatibility helpers for metadata comparison."""

import json


def flatten(value, prefix=''):
    result = {}
    if isinstance(value, dict):
        for key, item in value.items():
            result.update(flatten(item, f'{prefix}.{key}' if prefix else str(key)))
    else:
        result[prefix] = value
    return result


def differences(runs):
    flat = {key: flatten(value) for key, value in runs.items()}
    keys = sorted({key for values in flat.values() for key in values})
    return [
        dict(
            key=key,
            values={run: values.get(key) for run, values in flat.items()},
            present={run: key in values for run, values in flat.items()},
        )
        for key in keys
        if len(
            {
                json.dumps([key in values, values.get(key)], sort_keys=True, default=str)
                for values in flat.values()
            }
        )
        > 1
    ]
