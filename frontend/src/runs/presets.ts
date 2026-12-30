export let presets: Record<string, string[]> = {};
export function setBoards(extra: Record<string, string[]>) {
  presets = {
    ...extra,
    训练性能: ['Perf/*', 'Performance/*', '*iteration_time*', '*save_time*'],
    'PPO 诊断': [
      'Loss/value',
      'Loss/surrogate',
      '*kl*',
      '*entropy*',
      '*clip_fraction',
      '*learning_rate',
      '*noise_std',
      '*grad_norm',
    ],
    蒸馏分析: ['Distillation/*', 'Blind5/*', '*teacher*mse*', '*latent*loss*'],
    'AMP 诊断': ['*amp*loss*', '*amp*reward*', '*discriminator*', '*amp*fraction*'],
  };
}
