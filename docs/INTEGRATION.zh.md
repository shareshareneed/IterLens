# 把训练接入 IterLens（迭镜）

[自定义指标接口与完整示例](zh/14-integration.md)

[English](INTEGRATION.md) · [安装](../README.md) · [指标规则](zh/04-metrics.md) · [模型库](zh/13-analysis.md)

在源码根目录完成安装和前端构建后，按下面的例子试一次。已经有 TensorBoard、CSV、JSONL 或训练日志的项目可以直接登记原目录。监控器通过文件读取数据，训练进程不依赖监控器。

## 用两条数据验证接入

在空的示例目录运行一次。下面的命令只创建本地示例和一份单独的监控配置。

```bash
mkdir -p artifacts/quickstart/run
printf '%s\n' '{"step":1,"my_return":2}' '{"step":2,"my_return":3}' \
  > artifacts/quickstart/run/metrics.jsonl
.venv/bin/iterlens add artifacts/quickstart/run --config artifacts/quickstart/config.yaml --yes
.venv/bin/python -m backend --config artifacts/quickstart/config.yaml --port 8769
```

打开 [实验列表](http://localhost:8769/#/runs)，进入 `run`，找到 `my_return`。两个点的值依次为 2 和 3。在另一个终端追加一行，等待采集及浏览器刷新，确认曲线出现第 3 个点。

```bash
printf '%s\n' '{"step":3,"my_return":4}' >> artifacts/quickstart/run/metrics.jsonl
```

接真实日志时，使用 `.venv/bin/iterlens add /path/to/run --config config.yaml` 查看识别结果并确认。非交互运行默认只预览。远端地址可写成 `trainer:/srv/runs/experiment-1`，其中 `trainer` 是已配置的 SSH 别名。请使用只读权限。

## 明确指定来源和指标含义

在本机以绝对路径登记每次训练的目录。下面是一份独立的 YAML 示例，路径请换成自己的。`cache_dir` 的相对路径以配置文件所在目录为基准。

```yaml
cache_dir: ./cache
servers:
  - name: workstation
    ssh_host: local
    runs:
      - path: /srv/runs/*
        source: jsonl
        log_glob: metrics.jsonl
        config_search_up: 0
        metric_rules:
          - match: my_return
            category: reward
            canonical_key: reward.mean
            label: Mean return
```

- 每行写一个 JSON 对象并以换行结束。使用非负整数 `step` 和数值指标。可选的 `wall_time` 为 Unix 秒数。未结束的一行会留到下次采集。
- `source: auto` 会扫描内置格式。一个目录有多个来源时，每个来源独立保存进度。已知文件名时，指定格式和 `log_glob` 可以缩小扫描范围。
- 按单次训练规则、全局规则、插件、内置别名、关键词的顺序匹配。原始标签和数值保留。相同的标准名称仍需核实奖励尺度、采样协议与横轴单位。
- 修改配置后监控器会重新读取。无效配置保留上一次有效设置。更换 `cache_dir` 或修改插件 Python 源码后需要重启监控服务。
- `/api/run-list` 提供实验 ID，`/api/runs/{id}/tags` 返回标签和映射，`/api/runs/{id}/scalars?tag=my_return` 返回曲线。可在 `/docs` 查看接口和参数。

## 接入自定义格式

以 [examples/plugin.py](../examples/plugin.py) 为例。在配置顶层启用 `plugins: [examples.plugin]`，把单次训练的 `source` 改成 `custom_jsonl`，去掉示例里的 `log_glob` 和 `metric_rules`。写入一个 `values.ndjson` 文件，每行形如 `{"step":1,"my_accuracy":0.75}`。打开实验详情的“数据来源”，展开 `metric_inventory`，能看到 `experiment.accuracy` 和 `Accuracy`。

| 需要调整的内容 | 对应入口 |
|---|---|
| 文件后缀或解析规则 | `register_parser(name, factory, log_glob=...)`，工厂接收本机数据库。现有的按行解析器处理游标和未完成的行 |
| 标签映射 | `register_metrics(resolver)`，未匹配时返回 `None` |
| 额外数据 | `register_page(name, provider)`，接收 `db, run_id` 并返回可序列化的数据 |
| 运行状态、课程或专项测评 | 参见 [Registry](../backend/plugins.py) 的可选字段。缺省安装不需要这些插件 |

配置文件可以加载可执行 Python。只启用已审核的模块。插件里的远端探测代码也需要遵循只读约定。请将密钥放在日志和配置快照搜索范围外。浏览器的隐私开关只控制显示，公开源码前还需检查实际文件。

## 可选的外部选模接口

每个实验可以有自己的规则。在「测评与记录」展开「接入外部选模」获取当前实验的模板。把模板、指标方向、样本范围和不可退步的底线交给 Agent。由独立工具完成计算，在开发集上筛选。面板按提供的顺序显示候选和依据。独立测试集留作确认。

可以实现自己的 `register_page("selection", provider)`。监控器向可信插件传入 `db, run_id`，通过 `GET /api/runs/{id}/pages/selection` 读取结果。没有配置该实验时返回 `None`。已有其他插件时将新模块追加到 `plugins`，保留原来的列表。

也可以使用[只读文件示例](../examples/selection.py)。在监控服务的环境中设置 `ITERLENS_SELECTION_DIR` 为受信任的本地目录，将 `examples.selection` 加入插件列表。首次设置环境变量后重启监控服务。外部程序在这个目录先写临时文件，再原子替换 `<run_id>.json`。文件最大 64 KiB，内容不含密钥、路径或可执行代码。

```json
{
  "version": 1,
  "run_id": "REPLACE_WITH_RUN_ID",
  "split": "dev",
  "protocol": "accuracy-latency-v2",
  "objective": "Minimize latency at accuracy >= 0.95",
  "candidates": [
    {"step": 2400, "reason": "0.962 accuracy, 16 ms p95 latency"}
  ]
}
```

将示例中的 ID 换成当前实验 ID。只接受版本 1 和 `dev`。候选最多 20 个，编号为互不重复的非负安全整数。协议、目标和理由各为 1 至 500 个字符。空数组表示没有达标候选。未列入权重清单的保存点会标注待核实。打开测评页时读取，训练产生新数据时更新，也可以点击「刷新实验记录」。面板不部署或删除模型。

## 代码导航与验收

| 数据经过的环节 | 文件 |
|---|---|
| 组装服务、热重载、实时通知 | `backend/app.py`、`runtime.py`、`api/` |
| 格式识别、目录发现、文件传输 | `backend/sniffer.py`、`remote_discovery.py`、`transport.py` |
| 采集、断点、配置快照 | `backend/collector.py`、`parser.py`、`text_parser.py`、`run_config.py` |
| 存储、指标映射、列表、曲线 | `backend/db.py`、`schema.py`、`metrics.py`、`overview.py`、`summary.py`、`series.py` |
| 训练证据、研究记录和选优 | `backend/lab.py`、`research.py`、`frontend/src/analysis/` |
| 浏览器路由、偏好、概览、详情与图表 | `frontend/src/app/`、`overview/`、`runs/`、`charts/` |
| 公共控件、数据接口、样式 | `frontend/src/components/`、`lib/`、`styles/` |

安装开发依赖并构建前端后，运行 [测试命令](../README.md#checks)。`frontend/scripts/verify-generic.py` 在临时目录中启动本地服务，读取八类样例并验证跨框架对比。自定义插件的最小回归用例见 [test_source_integration.py](../backend/tests/test_source_integration.py)。
