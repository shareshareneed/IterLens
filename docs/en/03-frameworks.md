# Frameworks and log formats

## Frameworks are not simulators

A simulator does not define metric names. MuJoCo, Genesis, Isaac Gym and Isaac Lab may use different trainers. Detection follows actual files; unfamiliar names never discard numeric observations.

| Framework | Confirmed example metrics | Source |
| --- | --- | --- |
| rsl_rl | Train/mean_reward, Training/mean_reward, Mean reward | TensorBoard or console |
| Stable-Baselines3 | rollout/ep_rew_mean, rollout/ep_len_mean | progress.csv or TensorBoard |
| rl_games | rewards/step, losses/a_loss, episode_lengths/step | TensorBoard |
| skrl | Reward / Total reward (mean), Loss / Policy loss | TensorBoard |

Verified against the official [rsl_rl logger](https://github.com/leggedrobotics/rsl_rl/blob/main/rsl_rl/utils/logger.py), [SB3 documentation](https://stable-baselines3.readthedocs.io/en/master/common/logger.html), [rl_games source](https://github.com/Denys88/rl_games/blob/master/rl_games/common/a2c_common.py) and [skrl source](https://github.com/Toni-SM/skrl/blob/main/skrl/agents/torch/base.py). Spellings vary by version.

## mjlab and Genesis

The [mjlab runner](https://github.com/mujocolab/mjlab/blob/main/src/mjlab/rl/runner.py) and [official Genesis locomotion example](https://github.com/Genesis-Embodied-AI/Genesis/blob/main/examples/locomotion/go2_train.py) use rsl_rl. Register the actual logging directories.

```yaml
runs:
  - path: /srv/mjlab/logs/*
    source: auto
    simulator: mjlab
  - path: /srv/genesis/logs/*
    source: auto
    simulator: Genesis
```

## Isaac Gym and Isaac Lab

The [IsaacGymEnvs entry point](https://github.com/isaac-sim/IsaacGymEnvs/blob/main/isaacgymenvs/train.py) uses rl_games. Isaac Lab supports multiple trainers; its reward manager also emits `Episode_Reward/<term>`, with curriculum metrics under `Curriculum/`.

```yaml
runs:
  - path: /srv/isaacgym/runs/*
    source: auto
    simulator: Isaac Gym
  - path: /srv/isaaclab/logs/rsl_rl/*
    source: auto
    simulator: Isaac Lab
```

## MuJoCo and custom logs

This example uses SB3 for a MuJoCo task; MuJoCo itself does not provide an SB3 logger.

```yaml
runs:
  - path: /srv/mujoco/training
    source: csv
    log_glob: progress.csv
    simulator: MuJoCo
```

```json
{"step": 100, "return": 23.5, "loss": {"critic": 0.08}}
```

Write one object per `.jsonl` line. CSV supports step and common timestep columns. Text supports iteration lines and numeric name:value blocks. Without explicit steps, JSONL uses sample ordinals and text uses block ordinals; these are not PPO update counts.

## Local W&B directories

Local directories are detected and summaries, exported JSONL or TensorBoard can be read. Binary `.wandb` history is not decoded. A summary is one snapshot, never fabricated historical data.
