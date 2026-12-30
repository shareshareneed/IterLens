# 训练配置采集与对比

## 只读采集

沿用现有SSH通道，在Run目录及上两层（默认config_search_up: 2）查找配置。不执行训练项目代码，不打开或反序列化pkl、pt或其他权重。

默认位置包括params/*.yaml、*.yml、*.json，config.yaml/yml/json/toml、args.json、.hydra/config.yaml与overrides.yaml、wandb/run-*/files/config.yaml、FROZEN_CONFIG.json、resolved_config.json/yaml。不会把STATUS等进度文件混入训练超参。

```yaml
servers:
  - name: training-node
    ssh_host: user@host
    runs:
      - path: /srv/training/runs/*/student
        config_search_up: 2
        config_files: ["extra/*.toml", "experiment.json"]
        config_files_mode: append # replace则仅查指定模式
        git_repo: /srv/training/source
        cmdline_match: 'python.*train.py.*unique-run-name'
        summary_keys: [seed, num_envs, algorithm.learning_rate]
        diff_pinned: ["rewards.*.weight", "algorithm.learning_rate"]
```

上述字段也可放在顶层作为默认值，Run条目优先。config_search_up允许0–5层；模式是文件glob，绝对路径及越过搜索边界的匹配会忽略，始终排除pkl等非配置后缀。默认追加模式；replace只关闭默认文件模式，不关闭向上查找。

每文件最多1MiB，每Run最多读取20个文件；超限只保留路径、大小和摘要原因，最多列100个摘要。大文件摘要使用size/mtime指纹，界面会说明，不冒充完整内容哈希。

## 解析、脱敏与版本

YAML使用SafeLoader派生的宽容加载器。未知!!python标签转成普通映射、列表或字符串，绝不导入或执行对应Python对象；JSON与TOML正常解析。保留文件视图并展平字典为点号键，列表作为JSON值。常见的顶层config包装在合并视图中解包，其余包装字段保留为run_metadata.*（包括教师路径和哈希）；同名字段由距离Run最近、最先发现的文件优先提供，单文件页仍保留各自内容。

键名包含token、key、secret、password、passwd、api或credential（不区分大小写）的值替换为***。启动命令中的同类--参数和TOKEN=等环境赋值也会脱敏。脱敏发生在入库前，不把明文配置同步到本地文件缓存。普通原文保持不变；含敏感字段的原文安全重写并标记。解析失败的普通文件保留原文；无法安全辨识敏感字段的失败文本不保存可能泄漏的原文。

首次、每五分钟或PID/启动时间变化时在后台检查，不阻塞标量采集。各Run独立探测并提交，一个超时不会丢弃其他Run的结果。内容未变化只更新检查时间；配置、命令或Git摘要变化才新增版本，旧版本保留。重启监控器不会重复生成相同版本。状态文件有PID时优先读取ps args；无PID可用cmdline_match，匹配应尽可能唯一。

记录的Python路径只用于定位环境，不启动该解释器。Python/Torch版本尽量从环境描述文件读取，未知布局留空。未指定git_repo时，从Run目录自动定位Git仓库。Git只读取commit、分支、最近提交标题和未提交条目数，不取diff、不刷新index；仓库配置了外部filter时不读取未提交数，因为git status也可能执行这些filter。兼容元数据复用同一份脱敏快照，不再每轮发现目录时重复读取配置。历史敏感记录不自动删除，总览返回旧元数据时也会再次脱敏。

隐私模式额外打码绝对路径、IP、主机名及用户名，包含配置树、原文、复制、tooltip、CSV和Markdown。它是展示隐私；API仍返回已脱敏但未匿名化的路径等元数据。

## 页面使用

Run的“配置”标签展示命令、Git、seed、续训来源、环境快照、分文件配置树和版本。可搜索、复制键值、切换原文，查看相对上一版本的增删改。备注和标签只写本地run_note表，并显示在Run和总览卡片中；远端文件不变。summary_keys默认不显示，只显示指定的前三个有效字段。

“奖励函数配置”单独展示记录到的奖励项、原始权重、作用、生效条件和来源文件。运行启动快照中的权重优先于同名静态配置；监控器不重乘dt、不求和，也不把权重当作实际测得的贡献。0表示直接加权贡献为0；正负方向还要结合原始函数。蒸馏训练额外提示：环境奖励不等于学生正在优化的监督损失。没有记录的奖励显示缺失，不从日志曲线反推配置。

参数树增加中英文说明列，支持按说明搜索（例如“学习率”“力矩”），对比表也显示字段解释。通用说明是参数角色的参考，不保证任意实现均启用该字段；专用说明由可选插件提供，并标注参考实现。未知字段明确显示“尚未收录说明”，仍保留原键值。插件可提供config_help词条和config_patterns额外配置文件；config_files_mode: replace会禁止这些额外默认文件。采集策略改变后立即重查，不必等待五分钟。所有解释仅用于展示，不修改训练配置、权重或目标。

对比页默认展开差异表，只显示不同项；缺失与显式null区分。可选基准Run、显示全部字段、按顶层分组，并显示有限且分母非零的数值倍数。重要字段优先，diff_pinned可指定顺序。图例最多展示三个变化，悬停显示全部；CSV/Markdown导出使用当前筛选和隐私状态。CSV防止单元格被当作公式执行。

## API

- GET /api/runs/{id}/config：当前快照、版本列表和备注；version=N读取历史。
- GET /api/compare/config?run_ids=a,b：合并字段、存在标记、差异标记及版本。
- PUT /api/runs/{id}/note：JSON对象，text为最多500字单行，tags为最多十个、每个40字的标签。

SQLite只新增run_config和run_note表，原始标量不变。不支持远程修改或在线编辑训练配置。

普通YAML别名会正常展开；递归引用、深度超过24、节点超过50,000或展开文本超过4MiB会使用结构限额标记，并安全重写原文，避免别名膨胀。解析在线程中执行，不阻塞API事件循环。
