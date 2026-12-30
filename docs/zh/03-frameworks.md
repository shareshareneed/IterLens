# 训练框架与日志格式

## 框架与模拟器是两回事

模拟器不决定日志键名。MuJoCo、Genesis、Isaac Gym或Isaac Lab可以搭配不同训练框架；监控器依据实际文件识别，不因名称未知而丢数据。

| 框架 | 已核实的典型指标 | 数据源 |
| --- | --- | --- |
| rsl_rl | Train/mean_reward、Training/mean_reward、Mean reward | TensorBoard或控制台 |
| Stable-Baselines3 | rollout/ep_rew_mean、rollout/ep_len_mean | progress.csv或TensorBoard |
| rl_games | rewards/step、losses/a_loss、episode_lengths/step | TensorBoard |
| skrl | Reward / Total reward (mean)、Loss / Policy loss | TensorBoard |

键名依据[官方rsl_rl日志器](https://github.com/leggedrobotics/rsl_rl/blob/main/rsl_rl/utils/logger.py)、[SB3文档](https://stable-baselines3.readthedocs.io/en/master/common/logger.html)、[rl_games源码](https://github.com/Denys88/rl_games/blob/master/rl_games/common/a2c_common.py)及[skrl源码](https://github.com/Toni-SM/skrl/blob/main/skrl/agents/torch/base.py)核对，版本间允许不同写法。

## mjlab与Genesis

[mjlab runner](https://github.com/mujocolab/mjlab/blob/main/src/mjlab/rl/runner.py)和[Genesis官方locomotion示例](https://github.com/Genesis-Embodied-AI/Genesis/blob/main/examples/locomotion/go2_train.py)使用rsl_rl。登记实际日志目录即可。

```yaml
runs:
  - path: /srv/mjlab/logs/*
    source: auto
    simulator: mjlab
  - path: /srv/genesis/logs/*
    source: auto
    simulator: Genesis
```

## Isaac Gym与Isaac Lab

[IsaacGymEnvs入口](https://github.com/isaac-sim/IsaacGymEnvs/blob/main/isaacgymenvs/train.py)使用rl_games。Isaac Lab可接不同框架；其RewardManager还会输出 `Episode_Reward/<term>`，课程项使用 `Curriculum/` 前缀。

```yaml
runs:
  - path: /srv/isaacgym/runs/*
    source: auto
    simulator: Isaac Gym
  - path: /srv/isaaclab/logs/rsl_rl/*
    source: auto
    simulator: Isaac Lab
```

## MuJoCo与自写日志

下面是使用SB3训练MuJoCo任务的示例，不表示MuJoCo自带SB3日志器。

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

逐行JSON写入 `.jsonl` 即可。CSV支持step或常见timestep列；文本支持iteration和“名称: 数值”块。无显式step的JSONL使用样本序号，文本使用数值块序号，不能当作PPO更新数。

## W&B本地目录

识别本地W&B目录，读取summary、导出的JSONL或TensorBoard。二进制 `.wandb` 历史不解码；summary只代表单次快照，不会伪造历史曲线。
