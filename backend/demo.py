"""Generate labelled local TensorBoard and rsl_rl text fixtures, without TensorFlow/PyTorch."""

import argparse
import math
from pathlib import Path
import time

import yaml
from tensorboard.compat.proto.event_pb2 import Event
from tensorboard.compat.proto.summary_pb2 import Summary
from tensorboard.summary.writer.event_file_writer import EventFileWriter


def emit(writer, step, phase, wall):
    writer.add_event(
        Event(
            step=step,
            wall_time=wall,
            summary=Summary(
                value=[
                    Summary.Value(
                        tag='Train/mean_reward',
                        simple_value=40 * (1 - math.exp(-step / 1500)) + math.sin(step / 70 + phase),
                    ),
                    Summary.Value(
                        tag='Loss/value',
                        simple_value=2 / (1 + step / 1000) + 0.1 * math.cos(step / 30 + phase),
                    ),
                    Summary.Value(
                        tag='Policy/entropy', simple_value=0.6 + math.sin(step / 300 + phase) * 0.1
                    ),
                ]
            ),
        )
    )


def text_block(step):
    return (
        f'\x1b[1mLearning iteration {step}/1000000\x1b[0m\n'
        f'Mean reward: {3.5 + (step - 3) * 0.5:.4f}\nMean episode length: {30 + step:.4f}\n'
        f'Value function loss: {1 / (step + 4):.4f}\nSurrogate loss: -0.011\n'
        'Mean action noise std: 0.57\nMean episode rew_tracking_lin_vel: 0.55\n'
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory')
    parser.add_argument('--config', default='config.demo.yaml')
    parser.add_argument('--points', type=int, default=3000)
    parser.add_argument(
        '--follow', action='store_true', help='Append a new step every two seconds until Ctrl-C'
    )
    parser.add_argument(
        '--serve', action='store_true', help='Serve the complete synthetic dashboard with privacy enabled'
    )
    parser.add_argument('--port', type=int, default=8768)
    args = parser.parse_args()
    if args.points < 1:
        parser.error('--points must be positive')
    if args.serve:
        from .demo_workspace import serve

        serve(args.directory or 'mock_data/workspace', args.points, args.port)
        return
    root = Path(args.directory or 'mock_data').resolve()
    writers = []
    text_writer = None
    try:
        for index, server in enumerate(('mock-gpu-a', 'mock-gpu-b')):
            folder = root / server / 'stairs_seed11'
            folder.mkdir(parents=True, exist_ok=True)
            if list(folder.glob('events.out.tfevents.*')):
                parser.error(f'{folder} already has event files; use a fresh --directory')
            writer = EventFileWriter(str(folder))
            writers.append(writer)
            now = time.time()
            for step in range(args.points):
                emit(writer, step, index, now - (args.points - 1 - step) * 0.05)
            writer.flush()
        text_path = root / 'rsl_rl_flat' / 'train.log'
        text_path.parent.mkdir(parents=True, exist_ok=True)
        with text_path.open('x') as text_writer:
            text_writer.write((Path(__file__).with_name('fixtures') / 'rsl_rl.log').read_text())
        text_writer = text_path.open('a')
        config = dict(
            servers=[
                dict(name=name, ssh_host='local', runs=[dict(path=str(root / name / '*'))])
                for name in ('mock-gpu-a', 'mock-gpu-b')
            ],
            poll_interval_sec=2,
            running_threshold_sec=300,
            cache_dir='./cache-demo',
            demo=True,
        )
        config['servers'][0]['runs'].append(
            dict(path=str(text_path.parent), source='textlog', log_glob='train*.log')
        )
        Path(args.config).write_text(yaml.safe_dump(config, allow_unicode=True, sort_keys=False))
        print(
            f'Created two MOCK servers, {args.points:,} event steps each + rsl_rl text run. Config: {args.config}',
            flush=True,
        )
        step = args.points
        text_step = 4
        while args.follow:
            time.sleep(2)
            for i, writer in enumerate(writers):
                emit(writer, step, i, time.time())
                writer.flush()
            text_writer.write(text_block(text_step))
            text_writer.flush()
            text_step += 1
            step += 1
    except KeyboardInterrupt:
        pass
    finally:
        for writer in writers:
            writer.close()
        if text_writer:
            text_writer.close()


if __name__ == '__main__':
    main()
