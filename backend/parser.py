import struct
from collections import OrderedDict
from pathlib import Path
from typing import Protocol

from .db import Database


class ScalarParser(Protocol):
    source_type: str

    def parse(self, run_id: str, source: str, path: Path) -> int: ...
    def reset(self, run_id: str, source: str, path: Path): ...


class CorruptRecord(OSError):
    def __init__(self, offset, size):
        super().__init__(f'TFRecord checksum failed at byte {offset}')
        self.offset, self.size = offset, size


def check_event_tail(path, offset):
    from tensorboard.compat.tensorflow_stub.pywrap_tensorflow import masked_crc32c

    # TensorBoard silently stops on both CRC errors and partial writes.
    remaining = path.stat().st_size - offset
    if remaining < 12:
        return
    with path.open('rb') as stream:
        stream.seek(offset)
        header = stream.read(12)
    length, crc = struct.unpack('<QI', header)
    if masked_crc32c(header[:8]) != crc:
        # A corrupt length is untrusted. Fetch a bounded block around the break.
        raise CorruptRecord(offset, min(remaining, 64 * 1024))
    if remaining >= 16 + length:
        raise CorruptRecord(offset, 16 + length)


class EventParser:
    source_type = 'tfevents'

    def __init__(self, db: Database):
        self.db = db
        self.readers = OrderedDict()

    def retain(self, paths):
        for path in list(self.readers):
            if path not in paths:
                self.readers.pop(path)

    def reopen(self, path):
        self.readers.pop(str(path), None)

    def reset(self, run_id: str, source: str, path: Path):
        self.reopen(path)
        self.db.clear_file(run_id, source)

    def parse(self, run_id: str, source: str, path: Path) -> int:
        return self.parse_chunk(run_id, source, path)[0]

    def parse_chunk(self, run_id, source, path, limit=None):
        """Return inserted points and the verified offset if yielding before EOF."""
        from tensorboard.backend.event_processing.event_file_loader import (
            RawEventFileLoader,
        )
        from tensorboard.compat.proto.event_pb2 import Event
        from tensorboard.util import tensor_util

        key = str(path)
        if key not in self.readers:
            self.readers[key] = (RawEventFileLoader(key), 0)
        self.readers.move_to_end(key)
        while len(self.readers) > 128:
            self.readers.popitem(last=False)
        reader, offset = self.readers[key]
        rows, count = [], 0
        try:
            for index, record in enumerate(reader.Load(), 1):
                # TFRecord framing is an 8-byte length and two 4-byte CRCs.
                offset += 16 + len(record)
                event = Event.FromString(record)
                for summary in event.summary.value:
                    if summary.HasField('simple_value'):
                        value = summary.simple_value
                    elif summary.HasField('tensor'):
                        array = tensor_util.make_ndarray(summary.tensor)
                        if array.size != 1 or array.dtype.kind not in 'biuf':
                            continue
                        value = array.item()
                    else:
                        continue
                    rows.append((summary.tag, int(event.step), float(value), float(event.wall_time)))
                    if len(rows) >= 5000:
                        count += self.db.insert_points(run_id, source, rows)
                        rows = []
                if limit and index >= limit and offset < path.stat().st_size:
                    count += self.db.insert_points(run_id, source, rows)
                    self.readers[key] = (reader, offset)
                    return count, offset
            count += self.db.insert_points(run_id, source, rows)
        except Exception:
            # Replay after a failed commit; event timestamps make existing points idempotent.
            self.readers.pop(key, None)
            raise
        self.readers[key] = (reader, offset)
        check_event_tail(path, offset)
        return count, None


def make_parser(
    db: Database, source_type: str, patterns=None, step_pattern=None, mode='patterns', registry=None
) -> ScalarParser:
    from .text_parser import (
        CSVParser,
        EmptyParser,
        JSONLParser,
        TextLogParser,
        WandbParser,
    )

    if registry and source_type in registry.parsers:
        return registry.parsers[source_type](db)
    if source_type == 'textlog':
        return TextLogParser(db, patterns=patterns, step_pattern=step_pattern, mode=mode)
    return {
        'tfevents': EventParser,
        'csv': CSVParser,
        'jsonl': JSONLParser,
        'wandb': WandbParser,
        'unrecognized': EmptyParser,
    }[source_type](db)
