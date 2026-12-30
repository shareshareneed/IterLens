"""Raw metric names never change. Only explicitly equivalent metrics share canonical keys."""

import fnmatch
import re

from iterlens import MAX_TAG_LENGTH

# Queries join runs r to optional per-run overrides p.
PRIMARY_TAG_SQL = "COALESCE(p.tag, json_extract(r.settings, '$.metrics_profile.primary'))"

CATEGORIES = {'reward', 'episode_length', 'loss', 'entropy', 'lr', 'perf', 'noise', 'curriculum', 'other'}
# Sources read 2026-11-26. Each alias carries its upstream source, exposed in /tags.
RSL = 'https://github.com/leggedrobotics/rsl_rl/blob/main/rsl_rl/utils/logger.py'
RSL_OLD = 'https://github.com/leggedrobotics/rsl_rl/blob/v2.3.3/rsl_rl/runners/on_policy_runner.py'
SB3 = 'https://stable-baselines3.readthedocs.io/en/master/common/logger.html'
GAMES = 'https://github.com/Denys88/rl_games/blob/master/rl_games/common/a2c_common.py'
SKRL = 'https://github.com/Toni-SM/skrl/blob/main/skrl/agents/torch/'
ALIASES = {}


def aliases(names, canonical, category, source):
    for name in names:
        ALIASES[name.casefold()] = dict(canonical_key=canonical, category=category, source=source)


# rsl_rl TensorBoard and console (also used by Genesis and mjlab runners).
aliases(
    ['Train/mean_reward', 'Training/mean_reward', 'Mean reward', 'Mean total reward'],
    'reward.mean',
    'reward',
    RSL,
)
aliases(
    ['Train/mean_episode_length', 'Training/mean_episode_length', 'Mean episode length'],
    'episode_length.mean',
    'episode_length',
    RSL,
)
aliases(['Perf/total_fps', 'Performance/steps_per_second', 'Steps per second'], 'perf.fps', 'perf', RSL)
aliases(['Perf/collection time', 'Performance/collection_time'], 'perf.collection_seconds', 'perf', RSL)
aliases(['Perf/learning_time', 'Performance/learning_time'], 'perf.learning_seconds', 'perf', RSL)
aliases(['Policy/mean_noise_std', 'Mean action noise std'], 'noise.action_std', 'noise', RSL_OLD)
aliases(
    ['Loss/value_function', 'Value function loss', 'Mean value_function loss'],
    'loss.value',
    'loss',
    RSL_OLD,
)
aliases(['Loss/surrogate', 'Surrogate loss', 'Mean surrogate loss'], 'loss.policy', 'loss', RSL_OLD)
aliases(['Loss/learning_rate'], 'lr.learning_rate', 'lr', RSL_OLD)
# Confirmed legacy spellings use the pinned legacy runner source, not current logger.py.
aliases(['Train/mean_reward', 'Mean reward', 'Mean total reward'], 'reward.mean', 'reward', RSL_OLD)
aliases(
    ['Train/mean_episode_length', 'Mean episode length'], 'episode_length.mean', 'episode_length', RSL_OLD
)
aliases(['Perf/total_fps'], 'perf.fps', 'perf', RSL_OLD)
aliases(['Perf/collection time'], 'perf.collection_seconds', 'perf', RSL_OLD)
aliases(['Perf/learning_time'], 'perf.learning_seconds', 'perf', RSL_OLD)
# Isaac Lab reward_manager.py emits Episode_Reward/<term>; curriculum_manager.py emits Curriculum/<term>.
# These families are categorized below without conflating distinct task reward components.
# IsaacGymEnvs/train.py uses rl_games; Genesis/go2_train.py and mjlab/rl/runner.py use rsl_rl.
# MuJoCo itself defines no PPO scalar namespace: its surrounding training framework determines aliases.
# Stable-Baselines3 logger documentation: evaluation metrics intentionally remain separate.
aliases(['rollout/ep_rew_mean'], 'reward.mean', 'reward', SB3)
aliases(['eval/mean_reward'], 'reward.eval_mean', 'reward', SB3)
aliases(['rollout/ep_len_mean'], 'episode_length.mean', 'episode_length', SB3)
aliases(['eval/mean_ep_length'], 'episode_length.eval_mean', 'episode_length', SB3)
aliases(['train/value_loss'], 'loss.value', 'loss', SB3)
aliases(['train/policy_gradient_loss'], 'loss.policy', 'loss', SB3)
aliases(['train/loss'], 'loss.total', 'loss', SB3)
aliases(['train/entropy_loss'], 'entropy.loss', 'entropy', SB3)
aliases(['train/learning_rate'], 'lr.learning_rate', 'lr', SB3)
aliases(['train/std'], 'noise.action_std', 'noise', SB3)
aliases(['train/approx_kl'], 'loss.approx_kl', 'loss', SB3)
aliases(['time/fps'], 'perf.fps', 'perf', SB3)
# rl_games: /iter and /time tags use different x units; never silently merge them with /step.
aliases(['rewards/step'], 'reward.mean', 'reward', GAMES)
aliases(['episode_lengths/step'], 'episode_length.mean', 'episode_length', GAMES)
aliases(['losses/a_loss'], 'loss.policy', 'loss', GAMES)
aliases(['losses/c_loss'], 'loss.value', 'loss', GAMES)
aliases(['losses/entropy'], 'entropy.policy', 'entropy', GAMES)
aliases(['info/last_lr'], 'lr.learning_rate', 'lr', GAMES)
aliases(['info/kl'], 'loss.approx_kl', 'loss', GAMES)
aliases(['performance/step_inference_rl_update_fps'], 'perf.fps', 'perf', GAMES)
# skrl agent base tracking_data and PPO.track_data calls.
aliases(['Reward / Total reward (mean)'], 'reward.mean', 'reward', SKRL + 'base.py')
aliases(['Episode / Total timesteps (mean)'], 'episode_length.mean', 'episode_length', SKRL + 'base.py')
aliases(['Loss / Policy loss'], 'loss.policy', 'loss', SKRL + 'ppo/ppo.py')
aliases(['Loss / Value loss'], 'loss.value', 'loss', SKRL + 'ppo/ppo.py')
aliases(['Loss / Entropy loss'], 'entropy.loss', 'entropy', SKRL + 'ppo/ppo.py')
aliases(['Policy / Standard deviation'], 'noise.action_std', 'noise', SKRL + 'ppo/ppo.py')
aliases(['Learning / Learning rate'], 'lr.learning_rate', 'lr', SKRL + 'ppo/ppo.py')


def validate_profile(profile):
    """Optional defaults for the overview and the initial metric board."""
    if profile is None:
        return None
    keys = {'pinned', 'hidden', 'primary', 'direction'}
    if not isinstance(profile, dict) or profile.keys() - keys:
        raise ValueError('Invalid metrics_profile keys')
    for key in ('pinned', 'hidden'):
        values = profile.get(key, [])
        if not isinstance(values, list) or any(not isinstance(v, str) for v in values):
            raise ValueError(f'metrics_profile.{key} must be a list of strings')
    if 'primary' in profile or 'direction' in profile:
        tag = profile.get('primary')
        if not isinstance(tag, str) or not tag.strip() or len(tag) > MAX_TAG_LENGTH:
            raise ValueError('metrics_profile.primary requires a nonempty raw tag')
        if profile.get('direction', 'observe') not in ('min', 'max', 'observe'):
            raise ValueError('metrics_profile.direction must be min, max or observe')
    return profile


def validate_rules(rules):
    if not isinstance(rules, (list, tuple)):
        raise ValueError('metric_rules must be a list')
    for rule in rules:
        if (
            not isinstance(rule, dict)
            or not isinstance(rule.get('match'), str)
            or rule.get('category') not in CATEGORIES
        ):
            raise ValueError('metric_rules require match and a supported category')
        if rule.get('type', 'glob') not in ('glob', 'regex'):
            raise ValueError('metric rule type must be glob or regex')
        if rule.get('type') == 'regex' or rule['match'].startswith('re:'):
            try:
                re.compile(rule['match'].removeprefix('re:'))
            except re.error as error:
                raise ValueError(f'Invalid metric rule regex: {error}') from error
        for key in ('label', 'canonical_key'):
            if key in rule and not isinstance(rule[key], str):
                raise ValueError('Metric labels and keys must be strings')
    return rules


def normalize(tag, rules=(), plugin_rules=()):
    raw_key = 'raw.' + tag

    def result(category, canonical=raw_key, label=tag, source='keyword fallback'):
        return dict(canonical_key=canonical, category=category, label=label, source=source)

    for rule in rules:
        pattern = rule['match']
        match = (
            re.search(pattern.removeprefix('re:'), tag, re.I)
            if rule.get('type') == 'regex' or pattern.startswith('re:')
            else fnmatch.fnmatchcase(tag.casefold(), pattern.casefold())
        )
        if match:
            base = ALIASES.get(tag.casefold(), {})
            return result(
                rule['category'],
                rule.get('canonical_key', base.get('canonical_key', raw_key)),
                rule.get('label', tag),
                'user rule',
            )
    for resolve in plugin_rules:
        value = resolve(tag)
        if value is not None:
            return {**result('other', source='plugin'), **value}
    if tag.casefold() in ALIASES:
        return {**ALIASES[tag.casefold()], 'label': tag}
    name = tag.casefold()
    if name.startswith('episode_reward/'):
        return result(
            'reward',
            source='https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/managers/reward_manager.py',
        )
    if name.startswith('curriculum/'):
        return result(
            'curriculum',
            source='https://github.com/isaac-sim/IsaacLab/blob/main/source/isaaclab/isaaclab/managers/curriculum_manager.py',
        )
    for category, pattern in [
        ('curriculum', r'curriculum|terrain.*level'),
        ('episode_length', r'len|length|surviv'),
        ('entropy', r'entropy'),
        ('lr', r'learning.?rate|(?:^|[/ _])lr(?:$|[/ _])'),
        ('loss', r'loss|(?:^|[/ _])kl(?:$|[/ _])'),
        ('reward', r'rew|return'),
        ('perf', r'fps|steps.per.second|throughput|collection.time|learning.time'),
        ('noise', r'noise|std|standard.deviation'),
    ]:
        if re.search(pattern, name):
            return result(category)
    return result('other')
