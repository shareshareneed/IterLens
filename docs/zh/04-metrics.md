# 指标归一化与自定义规则

## 原始记录不变

数据库保留原始tag和数值，另存canonical_key、category和显示label。陌生名称归入“其他指标”，仍可画曲线。

优先级为：Run规则、全局规则、插件与内置别名、关键词兜底。分类包含reward、episode_length、loss、entropy、lr、perf、noise、curriculum、other。

## 自定义规则

```yaml
metric_rules:
  - match: "my_return"
    category: reward
    canonical_key: reward.mean
    label: Mean return
  - match: "^diagnostic/.*$"
    type: regex
    category: other
```

默认match是忽略大小写的通配符，也可用 `re:` 前缀指定正则。规则变更不改写原始样本。

## 跨框架对比

在对比页启用“按标准指标跨框架对比”。canonical_key只说明指标含义近似对应，不会对齐Reward尺度、环境数量或Step单位。更新数与transition数必须分别解释。

超参差异表读取Run目录配置和git信息，只列不同项；缺失不等于显式null。

## 默认显示与曲线

Run 页默认在核心看板中选择至多八项，优先展示训练主指标。可按 tag 前缀展开分组、搜索、选择专项模板或勾选单项。固定项与隐藏规则仍可用于筛选候选指标。

只有存在同类别的无后缀指标时，`/time`变体才折叠到其他指标。原图的Step/时间切换读取同一原始指标的step/wall_time，不拼接两个来源、不删除重复项。配置可改后缀；旧的metric_rules列表仍兼容：

```yaml
metric_rules:
  duplicate_suffixes: ["/time"] # []禁用
  rules:
    - {match: "my_return", category: reward, canonical_key: reward.mean}
```

Reward、episode length 和 loss 默认 EMA 为 0.6，可按 Run 单独保存，显式设置 0 可关闭平滑。原始曲线可单独隐藏。对比页使用独立的 EMA 设置。「忽略极端值」只调整纵轴，范围采用查询窗口中原始记录的第 1 和第 99 百分位并留白。超出量程的点数按每条曲线独立统计。

更多统计口径与操作见[训练分析与测评](13-analysis.md)。
