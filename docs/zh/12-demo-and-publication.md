# 演示工作区与公开截图

## 完整合成数据

```bash
.venv/bin/python -m backend.demo --serve --points 100000 --port 8768
```

打开 `http://localhost:8768`。演示包含两条不同配置的运行中实验、历史实验、多GPU服务器、离线服务器、课程等级、对比数据及脱敏字段示例。训练指标、配置、对比、课程、外观和说明页面均可使用，无需SSH。

生成的event、文本和CSV文件经过原有解析器。GPU、进程、Git和环境信息全部为合成值，不探测远端或当前电脑身份；演示数据与真实监控历史隔离。改变点数时通过 `--directory` 指定新的工作区。

## 文档截图

```bash
.venv/bin/python scripts/capture_demo.py --url http://localhost:8768
python scripts/check_public.py
```

截图需要可选的Playwright开发依赖及Chrome/Chromium。脚本确认API处于demo模式，并在每张截图前确认隐私开关已打开。图片清单保存demo/隐私标记和内容摘要；CI拒绝没有有效来源记录的文档图片，修改图片后也必须重新生成记录。目前公开图片均为生成的PNG，没有GIF。

残留脚本检查可发布源码、文档、测试数据、示例配置、图片alt文字和文件名。它遵守本地忽略规则，但不会跳过已跟踪文件。任务专有术语只允许位于可选插件及示例目录。额外姓名通过CI的PRIVATE_NAMES Secret或本机 `--private-name` 提供，不将真实姓名列表写进公开文档。

隐私模式只处理显示，不会清理API响应中的数据，也不能替代鉴权。访问保护见安全章节。
