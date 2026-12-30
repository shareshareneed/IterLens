"""Display-only configuration glossary; never changes collected values."""


def entry(zh, en, description_zh, description_en, source='Common training configuration', kind='parameter'):
    return dict(
        zh=dict(label=zh, description=description_zh),
        en=dict(label=en, description=description_en),
        source=source,
        kind=kind,
    )


# These explain parameter roles, not a guarantee that a particular algorithm uses them.
HELP = {
    key: entry(*text)
    for key, text in {
        'seed': (
            '随机种子',
            'Random seed',
            '控制随机初始化和采样；相同种子不保证跨设备逐位一致。',
            'Controls initialization and sampling; not a cross-device determinism guarantee.',
        ),
        'num_envs': (
            '并行环境数',
            'Parallel environments',
            '同时模拟的环境数量；不是训练回合总数。',
            'Number of simultaneous simulation environments, not total episodes.',
        ),
        'num_steps_per_env': (
            '每环境采样步数',
            'Rollout steps per environment',
            '每次rollout在每个环境收集的控制步数；乘实际环境数得到该rollout的transition数。',
            'Control steps collected per environment per rollout; multiply by actual environment count for transitions.',
        ),
        'rollout_steps': (
            'Rollout采样长度',
            'Rollout length',
            '一次采样在每个环境执行的控制步数，不是PPO更新次数。',
            'Control steps per environment per rollout, not PPO updates.',
        ),
        'max_iterations': (
            '目标训练迭代',
            'Target iterations',
            '训练循环的目标迭代；续训时可能是累计终点，不能直接当作新增更新数。',
            'Target loop iteration; on resume this may be an absolute endpoint, not additional updates.',
        ),
        'new_update_budget': (
            '新增更新预算',
            'Additional update budget',
            '本次续训授权的新增更新数，不包含初始化模型已经完成的更新。',
            'Additional updates in this continuation, excluding the starting checkpoint.',
        ),
        'base_completed_updates': (
            '起点已完成更新',
            'Starting completed updates',
            '恢复起点累计完成的更新数。',
            'Updates already completed at the resume boundary.',
        ),
        'save_interval': (
            '模型保存间隔',
            'Checkpoint interval',
            '每隔多少训练迭代保存模型；能否完整恢复取决于实际保存内容。',
            'Iterations between checkpoints; recoverability depends on saved contents.',
        ),
        'device': (
            '计算设备',
            'Compute device',
            '训练或推理使用的设备；不代表已经取得独占资源租约。',
            'Training/inference device; does not establish an exclusive resource lease.',
        ),
        'learning_rate': (
            '学习率',
            'Learning rate',
            '优化器单次更新的步长尺度；这是配置/快照值，自适应学习率可能继续变化。',
            'Optimizer step-size scale in this configuration/snapshot; adaptive schedules can change it later.',
        ),
        'schedule': (
            '学习率调度',
            'Learning-rate schedule',
            '规定学习率保持、衰减或按KL等信号自适应调整的方式。',
            'Selects fixed, decaying or adaptive learning-rate behavior.',
        ),
        'desired_kl': (
            '目标KL散度',
            'Target KL divergence',
            '自适应PPO用于判断新旧策略变化幅度的参考值，不是动作误差。',
            'Reference policy divergence for adaptive PPO, not an action error.',
        ),
        'gamma': (
            '回报折扣系数',
            'Discount factor',
            '决定未来奖励的折扣；接近1通常保留更长时间的回报影响。',
            'Discount applied to future rewards; values near one retain longer-term influence.',
        ),
        'lam': (
            'GAE平滑系数',
            'GAE lambda',
            '优势估计中的偏差与方差折中参数，与gamma共同影响时间信用分配。',
            'Bias/variance tradeoff in generalized advantage estimation, used with gamma.',
        ),
        'num_learning_epochs': (
            '每次更新训练轮数',
            'Learning epochs per update',
            '同一批rollout或监督数据被优化多少轮；含义取决于当前训练算法。',
            'Optimization passes over each batch; interpretation depends on the algorithm.',
        ),
        'num_mini_batches': (
            '小批次划分数',
            'Minibatches per epoch',
            '将一次训练批次分成多少份；不是每份的样本数量。',
            'Number of minibatches, not the number of samples in each.',
        ),
        'clip_param': (
            'PPO策略比例裁剪',
            'PPO ratio clipping',
            '限制PPO代理目标中的新旧策略概率比；不是关节角或动作硬限幅。',
            'Clips the PPO probability-ratio objective, not joint positions or actions.',
        ),
        'entropy_coef': (
            '策略熵系数',
            'Entropy coefficient',
            '控制探索正则在目标中的权重；不等于当前策略实际熵。',
            'Weight of exploration regularization, not the measured policy entropy.',
        ),
        'value_loss_coef': (
            '价值损失系数',
            'Value-loss coefficient',
            '控制Critic价值拟合损失的相对权重。',
            'Relative weight of critic value fitting.',
        ),
        'max_grad_norm': (
            '梯度范数上限',
            'Gradient norm limit',
            '用于梯度裁剪，限制优化更新的数值幅度；不是电机力矩限制。',
            'Gradient clipping threshold, not a motor torque limit.',
        ),
        'use_clipped_value_loss': (
            '价值损失裁剪',
            'Clipped value loss',
            '是否裁剪价值估计更新；属于优化目标设置。',
            'Whether critic updates use a clipped value objective.',
        ),
        'normalize_advantage_per_mini_batch': (
            '小批次优势归一化',
            'Per-minibatch advantage normalization',
            '是否在各小批次内重新归一化优势值。',
            'Whether advantages are normalized separately within each minibatch.',
        ),
        'use_muon': (
            'Muon优化器开关',
            'Muon optimizer',
            '是否使用Muon优化路径；具体覆盖哪些参数以算法实现为准。',
            'Enables the Muon optimization path; parameter coverage is implementation-specific.',
        ),
        'symmetry_augmentation': (
            '对称数据增强',
            'Symmetry augmentation',
            '使用左右镜像等对称变换扩增训练样本，必须匹配观测和动作的真实对称定义。',
            'Augments training with valid observation/action symmetry transformations.',
        ),
        'clip_actions': (
            '动作裁剪范围',
            'Action clipping',
            '限制策略动作输出；不能替代实际关节限位和电机限幅。',
            'Limits policy actions; does not replace physical joint and motor limits.',
        ),
        'check_for_nan': (
            '非有限值检查',
            'Non-finite checks',
            '配置中的数值检查开关；是否覆盖全部物理子步仍需查看实现。',
            'Configured numerical checks; coverage of all physics substeps is implementation-specific.',
        ),
        'resume': (
            '恢复训练开关',
            'Resume training',
            '是否尝试恢复已有训练；完整恢复还需要相容的模型、优化器与计数状态。',
            'Requests resume; full restoration also requires compatible optimizer and counter state.',
        ),
        'load_run': (
            '恢复来源Run',
            'Resume run',
            '从哪个已有Run寻找恢复检查点，不表示本次训练输出目录。',
            'Run searched for a resume checkpoint, not the new output directory.',
        ),
        'load_checkpoint': (
            '恢复检查点',
            'Resume checkpoint',
            '指定恢复的保存点或匹配规则；最终实际加载文件应结合启动记录确认。',
            'Checkpoint name/pattern to load; verify the resolved file in startup records.',
        ),
        'class_name': (
            '实现类',
            'Implementation class',
            '实际构造的Python类或算法入口；具体行为需要查看对应实现。',
            'Python class or algorithm entry point; behavior is defined by its implementation.',
        ),
        'hidden_dims': (
            '隐藏层宽度',
            'Hidden layer widths',
            '网络各隐藏层的神经元数量；列表顺序对应层的先后。',
            'Neuron counts for hidden layers, in layer order.',
        ),
        'activation': (
            '激活函数',
            'Activation function',
            '网络层之间使用的非线性函数。',
            'Nonlinearity used between network layers.',
        ),
        'layer_norm': (
            '层归一化',
            'Layer normalization',
            '是否/在何处使用层归一化；pre_activation等取值同时表示放置位置。',
            'Whether/where layer normalization is used; values can encode placement.',
        ),
        'obs_normalization': (
            '观测归一化',
            'Observation normalization',
            '是否对输入观测做统计归一化；统计量及恢复状态会影响策略输入。',
            'Statistical observation normalization; restored statistics affect policy inputs.',
        ),
        'init_std': (
            '初始动作标准差',
            'Initial action standard deviation',
            '动作分布初始化时的探索噪声；不是训练后的实际噪声。',
            'Initial exploration noise of the action distribution, not its trained value.',
        ),
        'std_type': (
            '标准差参数化',
            'Standard-deviation parameterization',
            '标准差的表示或共享方式，需要结合当前动作分布类解释。',
            'Representation/sharing of standard deviation, defined by the distribution class.',
        ),
        'std': (
            '标准差或核宽度',
            'Standard deviation / kernel width',
            '含义依所在模块：策略中可能是动作噪声，奖励中可能是误差核宽度。',
            'Context-dependent: action noise in a policy or error-kernel width in a reward.',
        ),
        'output_dim': (
            '编码输出维度',
            'Encoder output dimension',
            '该编码器输出特征的维度，不一定等于Actor总输入维度。',
            'Feature size emitted by this encoder, not necessarily total actor input size.',
        ),
        'rnn_hidden_dim': (
            '循环记忆维度',
            'Recurrent hidden size',
            '循环网络隐状态的特征维度。',
            'Feature dimension of the recurrent hidden state.',
        ),
        'history_length': (
            '历史长度',
            'History length',
            '保留的历史观测数量；对应秒数还取决于采样与交接周期。',
            'Number of retained observations; duration depends on sampling/handoff timing.',
        ),
        'append_last_obs': (
            '拼接当前观测',
            'Append current observation',
            '是否在编码特征外额外拼接最近一次原始观测。',
            'Whether the most recent raw observation is appended to encoded features.',
        ),
        'latent_warmup_iterations': (
            '潜变量预热更新数',
            'Latent warmup iterations',
            '表示学习/蒸馏的预热区间，不等于教师PPO预热地形阶段。',
            'Warmup interval for representation/distillation, not necessarily the teacher terrain warmup.',
        ),
        'initialize_student_from_teacher': (
            '教师初始化学生',
            'Initialize student from teacher',
            '是否从教师复制实现允许共享的参数，不代表学生可读取教师特权输入。',
            'Copies shareable teacher parameters; does not grant privileged student inputs.',
        ),
        'frozen_prop_encoder': (
            '冻结本体编码器',
            'Freeze proprioceptive encoder',
            '是否停止更新本体观测编码器；不等于冻结全部视觉或Actor。',
            'Freezes the proprioceptive encoder, not necessarily vision or the actor.',
        ),
        'dt': (
            '仿真时间步长',
            'Simulation timestep',
            '单个物理积分步的时长；控制周期还可能乘以decimation。',
            'Duration of a physics step; control duration may include decimation.',
        ),
        'decimation': (
            '控制降采样倍率',
            'Control decimation',
            '一次控制动作保持多少个物理步。',
            'Number of physics steps for which each control action is held.',
        ),
        'episode_length_s': (
            '回合时长上限',
            'Episode duration limit',
            '单回合的时间上限，达到上限与失败终止应分别统计。',
            'Episode time limit; timeouts and failures should be distinguished.',
        ),
        'action_scale': (
            '动作缩放',
            'Action scale',
            '将策略输出转换为控制目标的缩放系数，具体还取决于默认姿态和动作定义。',
            'Scales policy outputs into control targets, together with the action definition.',
        ),
        'stiffness': (
            '比例刚度',
            'Proportional stiffness',
            '关节/执行器比例控制增益，不是可输出的最大力矩。',
            'Proportional actuator gain, not maximum torque.',
        ),
        'damping': (
            '阻尼增益',
            'Damping gain',
            '关节/执行器速度反馈阻尼系数。',
            'Velocity-feedback damping gain.',
        ),
        'effort_limit': (
            '执行器力限制',
            'Actuator effort limit',
            '配置的执行器力或力矩上限；实际物理限幅需由运行实现确认。',
            'Configured force/torque limit; actual enforcement is implementation-dependent.',
        ),
        'only_positive_rewards': (
            '非负奖励裁剪',
            'Nonnegative reward clipping',
            '若实现启用，将合成奖励裁剪为非负，可能掩盖部分负项贡献。',
            'If implemented/enabled, clips combined reward to nonnegative values.',
        ),
        'weight': (
            '权重',
            'Weight',
            '该模块贡献的乘数；必须结合原始函数的正负、缩放与门控理解。',
            'Contribution multiplier; interpret with raw-function sign, scaling and gates.',
        ),
        'curriculum': (
            '课程设置',
            'Curriculum',
            '控制难度调整规则；不能仅凭配置认定实际课程事件链已生效。',
            'Difficulty progression settings; runtime curriculum events require separate verification.',
        ),
    }.items()
}
