"""Enable with plugins: [examples.plugin]."""

from iterlens.plugins import JSONLParser, Registry

MONITOR_API_VERSION = 1


def register(registry: Registry):
    registry.register_parser('custom_jsonl', JSONLParser, log_glob='*.ndjson')
    registry.register_metrics(
        lambda tag: dict(canonical_key='experiment.accuracy', category='other', label='Accuracy')
        if tag == 'my_accuracy'
        else None
    )
    registry.register_page('metric_inventory', lambda db, run_id: {'metrics': db.tags(run_id)})
