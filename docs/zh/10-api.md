# API参考

## 查询接口

| 路径 | 用途 |
| --- | --- |
| GET /api/overview | 服务器与Run总览 |
| GET /api/runs | Run列表 |
| GET /api/runs/{id}/tags | 原始指标及标准描述 |
| GET /api/runs/{id}/scalars | 标量曲线 |
| GET /api/compare/metadata | 超参差异 |
| GET /api/runs/{id}/pages/{name} | 插件数据 |
| GET /api/ui-config | 默认主题与语言 |
| GET /api/stream | SSE更新通知 |

```bash
curl 'http://localhost:8765/api/runs'
curl -H 'Authorization: Bearer YOUR_TOKEN' \
  'http://localhost:8765/api/overview'
```

## 曲线参数

scalars使用tag、x=step或time、max_points（3–100000）。返回points为 `[step, value_or_null, wall_time]`。NaN/Inf显示断点，原始记录保留。Step图同一步显示最后值，时间图保留恢复写入记录。

## 文档入口

本说明使用 `/guide`，FastAPI交互接口文档仍在 `/docs`，两者互不覆盖。DELETE服务器接口只执行本地隐藏和缓存整理，不删除远程文件，也不停止训练。

训练配置版本、配置对比与备注接口见[训练配置采集与对比](11-configuration.md)。配置对比单次最多20个Run；超限返回明确错误。

## 研究记录与模型库

- `GET /api/models?summary=true` 只取清单和已有记录。布尔字段 `indexed` 表示有筛查索引，可能包含未完成记录。响应不含逐回合数据。
- `GET /api/models` 按需读取本地实验清单、实验说明、研究记录和已启用插件的开发筛查快照。筛查缓存读取总量上限为 12,000,000 个 JSON 字符。`omitted` 大于零时，榜单覆盖不完整。
- `GET /api/runs/{id}/lab` 的 `study` 为已保存记录，缺失时初始版本是 0。`suggested_targets` 来自可选插件。
- `PUT /api/runs/{id}/study` 替换本机研究记录中的笔记部分，保留选优目标。请求带上当前 `revision`，冲突返回 409。字段包括 `objective, baseline, changes, expected, conclusion, next`，每项最多 1,000 字符。`outcome` 支持 `open, met, partial, missed`。`targets` 最多 40 个字符串，`keep` 最多 200 个非负整数。请求上限 64 KiB。该接口不修改远端任务或模型。
- 同一接口只传 `revision` 和 `goals` 时单独替换选优目标，保留笔记。两种写入共用版本号。空数组清空目标。最多 8 项，每项包含唯一的 `name`、`source`（`paired` 或 `local`）、`protocol`、`panel`（样本集合指纹）、`task`、`baseline`（实验 ID 加 `@` 和轮次）、`minimum`（1 至 50000）和按优先级排列的 `metrics`。不限专项或基线时对应值为空字符串。每项目标含 1 至 12 个指标，每个指标有 `name`、`lower` 布尔值、`limit` 和 `drop`。后两者为数字或 `null`，只有设置基线后才可填写非负的 `drop`。
