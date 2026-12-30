"""Generate small real log files for every supported source; never uses a GPU."""

import json
from pathlib import Path
import yaml
from tensorboard.compat.proto.event_pb2 import Event
from tensorboard.compat.proto.summary_pb2 import Summary
from tensorboard.summary.writer.event_file_writer import EventFileWriter


def generate(root):
    root = Path(root).resolve()
    root.mkdir(parents=True, exist_ok=True)
    for name in [
        'rsl_console',
        'rsl_tensorboard',
        'sb3',
        'rl_games',
        'custom_jsonl',
        'unknown_metric',
        'wandb_local',
        'unrecognized',
    ]:
        (root / name).mkdir(exist_ok=True)
    (root / 'rsl_console/train.log').write_text(
        'Learning iteration 1/10\nMean reward: 2.5\nMean episode length: 12\nLearning iteration 2/10\nMean reward: 3.5\nMean episode length: 15\n'
    )
    (root / 'sb3/progress.csv').write_text(
        'time/total_timesteps,rollout/ep_rew_mean,rollout/ep_len_mean,train/value_loss\n100,2.5,12,0.8\n200,3.5,15,0.6\n'
    )
    for name, tag in [('rsl_tensorboard', 'Train/mean_reward'), ('rl_games', 'rewards/step')]:
        writer = EventFileWriter(str(root / name))
        for step in range(1, 4):
            writer.add_event(
                Event(
                    step=step,
                    wall_time=1000 + step,
                    summary=Summary(value=[Summary.Value(tag=tag, simple_value=step + 1.5)]),
                )
            )
        writer.flush()
        writer.close()
    (root / 'custom_jsonl/metrics.jsonl').write_text(
        ''.join(
            json.dumps(dict(step=i, return_value=i + 1.5, loss={'critic': 1 / i})) + '\n'
            for i in range(1, 4)
        )
    )
    (root / 'unknown_metric/metrics.jsonl').write_text(
        ''.join(json.dumps(dict(step=i, quux=i * 2.0)) + '\n' for i in range(1, 4))
    )
    (root / 'wandb_local/wandb').mkdir(exist_ok=True)
    (root / 'wandb_local/wandb/wandb-summary.json').write_text(
        json.dumps({'_step': 3, '_timestamp': 1003, 'mystery_score': 6.5})
    )
    (root / 'wandb_local/wandb/config.yaml').write_text('batch_size: 256\n')
    (root / 'unrecognized/README.txt').write_text('No metrics yet. Logger is disabled.')
    for name, batch in [('rsl_tensorboard', 128), ('sb3', 256)]:
        (root / name / 'params').mkdir(exist_ok=True)
        (root / name / 'params/agent.yaml').write_text(
            yaml.safe_dump({'batch_size': batch, 'learning_rate': 0.001})
        )
    config = dict(
        servers=[dict(name='mock', ssh_host='local', runs=[dict(path=str(root / '*'), source='auto')])],
        cache_dir=str(root / '.cache'),
        demo=True,
    )
    path = root / 'config.yaml'
    path.write_text(yaml.safe_dump(config, sort_keys=False))
    return path


if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument('directory')
    args = parser.parse_args()
    print(generate(args.directory))
