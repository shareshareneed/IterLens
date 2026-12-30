# 接入自定义训练指标

已有 TensorBoard、CSV、JSONL 或文本日志时，优先用 `iterlens add /path/to/logs`。需要定义主指标和默认曲线时，给对应的 Run 配置 `metrics_profile`。训练程序还没有日志时，可用下面的写入器。自定义文件协议再用插件。

## 用三个样本跑通接入

在 Python 3.10 或更高版本的虚拟环境中，用 Bash 在发行包所在目录执行以下命令。示例新建临时工作区，和已有仪表盘分开。记下 `pwd` 输出的工作目录，方便在另一个终端继续写入。

```bash
python -m pip install ./iterlens-0.4.0-py3-none-any.whl
work="$(mktemp -d)"
cd "$work" || exit 1
pwd
python - <<'PY'
from iterlens import MetricWriter

with MetricWriter("run/metrics.jsonl") as writer:
    for step in range(1, 4):
        writer.log(step, {
            "val/score": step / 10,
            "train/loss": 1 / step,
            "debug/batch_ms": 14 + step,
        })
PY

cat > monitor.yaml <<YAML
plugins: []
cache_dir: ./cache
poll_interval_sec: 2
servers:
  - name: workstation
    ssh_host: local
    runs:
      - path: "$PWD/run"
        source: jsonl
        log_glob: "metrics.jsonl"
        metrics_profile:
          primary: val/score
          direction: max
          pinned: ["train/loss"]
          hidden: ["debug/*"]
        metric_rules:
          - match: "val/score"
            category: other
            canonical_key: validation.score
            label: Validation score
YAML
iterlens start --config monitor.yaml --port 8769
```

打开 [本地示例](http://localhost:8769)，从 Run 列表进入实验。验证主指标是 `val/score`，Step 3 显示 0.3。默认看板同时显示训练损失。新增实验时为它创建新的目录。在配置文件直接写绝对路径，示例中的 `$PWD` 由 Bash 展开。

保持详情页打开。在另一个终端激活同一虚拟环境，切到上面的工作目录，运行下面的 Python 代码。等采集和刷新完成，第 4 个点应为 0.41。按 Ctrl+C 可停止示例服务。

```python
from iterlens import MetricWriter

with MetricWriter("run/metrics.jsonl") as writer:
    writer.log(4, {"val/score": 0.41, "train/loss": 0.24})
```

## 从训练循环写入

若训练进程使用独立环境，只需在该环境执行 `python -m pip install --no-deps ./iterlens-0.4.0-py3-none-any.whl`。监控端照常安装完整依赖。也可以用其他语言直接追加 UTF-8 JSONL 文件。

- 让主进程持有一个 `MetricWriter(path)`，训练开始时打开，结束时退出上下文或调用 `close()`。每个文件只用一个写入者。分布式训练通常只让 rank 0 写汇总值。
- 调用 `log(step, metrics, wall_time=...)`，每次调用校验整条记录并追加一行，换行时刷出。每个标签允许有自己的采样频率。按所需频率记录，避免每个 GPU 物理步都同步取值。
- `step` 为 0 到 9007199254740991 的整数。建议持续递增，续训沿用累计步数。新实验从零计数时使用新目录，避免混合历史。
- `metrics` 是非空映射。标签为 1 到 512 个可打印字符，区分大小写。保留字段为 `step`、`_step`、`iteration`、`timesteps`、`total_timesteps`、`wall_time` 和 `_timestamp`。指标值用有限实数，张量先聚合成标量。布尔、NaN 和无穷值会触发 `ValueError`。
- `wall_time` 可选，为 Unix 秒，缺省用写入时刻。外部 JSONL 若省略时间，解析器使用采集时间。外部 JSONL 可以嵌套对象，层级以点连接。一个完整行以换行符结束。

## 让每组实验显示不同的指标

| 字段 | 生效方式 |
| --- | --- |
| `metrics_profile.primary` | 精确原始标签。尚未写入时保留目标、等待数值。详情中手工保存的选择优先。清空并保存后恢复配置 |
| `metrics_profile.direction` | 需同时设置 primary。可选 `max`、`min`、`observe`，默认仅观察 |
| `metrics_profile.pinned` | 默认看板优先显示这些标签，按模式顺序匹配，支持 `*` 和 `?`。主指标在前，默认最多八张图 |
| `metrics_profile.hidden` | 从默认看板中排除，保留原始样本。已保存的个人布局优先 |
| `metric_rules` | Run 级优先于全局配置。按顺序匹配，`category` 指定分组，`label` 指定显示名，`canonical_key` 用于跨框架对比 |

只给同一语义、单位、聚合窗口和方向的指标分配相同规范键。启用规范键对比前核对横轴，尤其要区分环境步、迭代和样本数。修改 YAML 后重启本地监控进程。更详细的分类选项见「指标归一化与自定义规则」。

## 通过 HTTP 读取

以下代码针对上面的单实验工作区。完成追加后应输出 `[4, 0.41]`。实际项目用 `GET /api/run-list` 的 `q`、`offset` 分页查找目标，按返回的 ID 读取。带斜杠、空格或加号的原始标签需做查询参数编码。

```python
import json
from urllib.parse import urlencode
from urllib.request import urlopen

def read(path, **query):
    url = "http://localhost:8769/api/" + path
    with urlopen(url + "?" + urlencode(query), timeout=10) as response:
        return json.load(response)

(run,) = read("run-list")["runs"]
rid = run["id"]
assert read("run-selection", id=rid)[0]["primary"]["tag"] == "val/score"
curve = read(f"runs/{rid}/scalars", tag="val/score", x="step", max_points=1000)
print(curve["points"][-1][:2])
```

- `GET /api/runs/{id}/tags` 返回标签和指标描述。曲线 `points` 中前两项是所选横轴与值。需要原始统计时先核对点数，显示曲线有采样上限。
- `PUT /api/runs/{id}/primary` 发送 `{"tag":"train/loss","direction":"min"}` 设置本地偏好，发 `{"tag":""}` 清除。使用已采集的原始标签。
- `GET /api/stream` 的 update 事件提示重新读取。前台页面每 5 秒合并更新，无事件时约 15 秒轮询。浏览器回到前台或网络恢复时重新检查。暂停自动刷新时可手动更新。采集周期、传输积压也会影响延迟。
- 更多请求和响应结构见 [本地 API 文档](http://localhost:8769/docs)。示例仅用本机接口。

## 扩展监控端

把下面的代码放进监控环境中可以导入的 `my_metrics` Python 模块。顶层设置 `plugins: [my_metrics]`，将对应 Run 的 `source` 设为 `scores`，移除示例中的 `log_glob` 和 `metric_rules` 覆盖，改写 `values.ndjson`。插件以本地进程权限运行，只启用经过审阅的模块。

```python
from iterlens.plugins import JSONLParser, Registry

MONITOR_API_VERSION = 1

def register(registry: Registry):
    registry.register_parser("scores", JSONLParser, log_glob="*.ndjson")
    registry.register_metrics(lambda tag: {
        "category": "other", "canonical_key": "validation.score", "label": "Score"
    } if tag == "val/score" else None)
    registry.register_page("inventory", lambda db, run_id: {"metrics": db.tags(run_id)})
```

只处理特殊文件时可继承 `LineParser`。构造函数调用 `super().__init__(db, {"source":"scores"})`，定义 `source_type = "scores"`，实现 `read_line(line, state, wall)`，返回 `[(tag, step, value, time_seconds)]` 或空列表。保留基类的增量游标，状态须可 JSON 序列化。无法识别的标签映射返回 `None`。页面提供函数接收数据库和实验 ID，输出可序列化对象，在数据来源中展开或请求 `GET /api/runs/{id}/pages/inventory`。

扩展接口版本为 1，旧插件可省略版本。版本冲突、解析器名称冲突、重复注册页面会在启动时报告。基础接入无需启用插件。源码中的 `examples/plugin.py` 和 `backend/tests/test_source_integration.py` 提供可执行示例。

## 常见问题

- 没有实验时先检查目录、文件名匹配、读权限和完整换行。在 SSH 配置中使用远程主机可见的绝对路径。
- 有曲线却没有目标值时，检查原始标签大小写、配置层级和手工覆盖。排查时先看 tags，再看 scalars。
- 详情页出现读取错误时会保留最近成功的图，后续刷新会重试。可先手动刷新，再检查服务器采集时间。分享截图、日志和日报前检查敏感信息。
