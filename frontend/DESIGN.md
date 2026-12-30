# 训练控制台：视觉方案

目标是让研究人员迅速判断机器是否在线、训练是否在写入，以及不同 run 的指标差异。

## Tokens

- 深色背景：页面 `#0B1018`、卡片 `#111923`、悬浮 `#1A2533`；边框 `#263142`。
- 文字：主文字 `#E8EEF7`、次文字 `#A4B2C5`、辅助文字 `#748399`；强调蓝 `#6BAFF0`。
- 状态：running 绿、stalled 琥珀、finished 灰蓝、offline 红；状态保持 API 原义，不新建训练终止判定。
- 浅色主题采用相同 token 名和层级。八色曲线参考 Okabe–Ito，用 run ID 稳定选色；同时保留文字标签识别。
- Inter 正文 12–14px、标题 24px；JetBrains Mono 用于数值、step、ID 和坐标轴，启用 tabular-nums。字体本地打包。
- 间距 4/8/12/16/24/32px，圆角 4/8/12px；细边框，无卡片重阴影、背景模糊或装饰渐变。

## 布局

```text
64px 导航 │ 工作区 / 当前页面                     同步 / 刷新 / 主题
         ├ 总览：在线服务器 │ running │ GPU 均值 │ 最近采集
         │       服务器状态卡 / GPU 条形仪表
         │       搜索 + 状态筛选 / run 表格 + reward 趋势
         ├ 详情：轴 / EMA / 点数 / 同步 / 更新时间（粘性工具栏）
         │       可折叠 tag 导航 │ 1–3 列图表网格
         └ 对比：指标 / 共用工具栏
                 对比曲线主体   │ 固定 run 图例 / 显隐 / 高亮
```

全部左对齐，表头和数值列对齐；窄屏折为单列。保留当前标签分组、选择和刷新行为。

## 图表和性能边界

继续使用 ECharts Canvas、LTTB 和可视区域加载。主线宽 1.8px，叠加的原始线宽 1px，透明度 28%。平滑只影响显示。标题显示原始最新值及相对前一点的变化。关联十字线按 x 值同步。

平均等级曲线默认跟随主题强调色，优先使用用户指定的实验颜色或自定义图表色 6。主线宽 2px，末尾圆点标出最新绘制的值。

LV0–LV9 按编号取色，相邻等级交错使用不同明度和色相，切换地形和补入新等级时保持原有颜色。图例、色带上沿和柱顶使用同一等级色。色带内部降低填充强度，柱身混入卡片底色。高对比主题保留实色柱和较强的色带填充。悬停时突出对应等级和提示框中的读数。柱顶显示数量，空间不足时自动隐藏重叠标签。

run 表格只对可见、有指标的行读取现有标量 API。sparkline 展示返回曲线末段 32 个采样点，不改原始值；API 可能已降采样，不声称它们是原始逐步样本。动画仅限状态点和交互反馈，遵循 prefers-reduced-motion。

## 参考与落地

- [W&B line plots](https://docs.wandb.ai/models/app/features/panels/line-plot/)：run 列表、分组指标、跨 run 对比。
- [Aim](https://aimstack.io/)：紧凑的实验筛选与曲线工作区。
- [Grafana dashboard controls](https://grafana.com/docs/grafana/latest/dashboards/use-dashboards/)：集中工具栏、面板网格、图例显隐。
- [Linear](https://linear.app/features)：克制的导航、细分隔与文字层级。
- [shadcn/ui 手动安装](https://ui.shadcn.com/docs/installation/manual)：只引入 Button、Card、Badge、Input；原生 select/checkbox 保持轻量和键盘可用。

本轮只修改 frontend/；六张验收截图和前端验收记录写入 artifacts/ui/。后端、API、解析和训练逻辑保持原样。

## 已完成的浏览器验收

`npm --prefix frontend run build`；从项目根目录执行 `.venv/bin/python frontend/scripts/verify-ui.py`，依赖本机已有 Chrome、Playwright 和 8766 端口的双服务器 mock。

六张亮／暗截图为 `artifacts/ui/{overview,run,compare}-{dark,light}.png`，详细结果在 `artifacts/ui/verification.json`。通过搜索／筛选、图例显隐／高亮、固定 run 颜色、同 x 十字线、EMA 双层、加载骨架、离线过期提示与减少动画偏好检查；1280px 和 640px 下无页面横向溢出，浏览器无未捕获错误。

固定数据、暂停自动刷新时，三条各 100,000 点曲线同时叠加原始线与 EMA，滚轮交互帧间隔中位数 16.7ms、P95 16.8ms（本机 headless Chrome 实测，不是所有设备的保证）。

仍保留的既有边界：2 秒 mock 刷新可能比 100,000 点完整请求更快，原有请求取消机制会造成重复加载。可先暂停刷新或降低显示点数；本轮按范围限制没有更改此数据请求流程。reward sparkline 的 32 点来自现有接口返回采样，不保证是连续原始 step。
