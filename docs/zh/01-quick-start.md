# 三分钟快速开始

## 使用发行包

在 Python 3.10 或更高版本的虚拟环境中安装 IterLens（迭镜）。安装包已包含网页界面。

```bash
python -m pip install ./iterlens-0.4.0-py3-none-any.whl
iterlens demo
```

打开 http://localhost:8768 体验合成实验和测评。退出后演示数据自动清理。接入自己的训练时，在可写的工作目录执行 `iterlens start`，再从同一目录的另一个终端运行 `iterlens add /path/to/logs`。确认识别结果后等待自动采集。

按 Ctrl K 或 ⌘ K 搜索实验，多个词按同时匹配筛选。进入详情可设置主指标和优化方向。收藏、分组和最近访问保存在当前浏览器，隐私模式下不记录最近访问。对比页从公共区间内为每组最多取最近 1000 个原始采样点计算均值。负向变化提示需要结合样本数、配置和事件复核。

## 已安装的工作区

打开 http://localhost:8765 。监控器在本地保存历史，通过SSH只读采集，不控制训练。

```bash
cd iterlens
.venv/bin/iterlens add user@host:/srv/training/run --config config.yaml
```

查看探测结果并输入 `y` 确认。打开总览，点击Run查看曲线。空目录也能登记，页面会说明暂未识别的原因。

## 从源码启动

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m pip install -e . --no-deps
npm --prefix frontend ci
npm --prefix frontend run build
cp config.example.yaml config.yaml
.venv/bin/python -m backend --config config.yaml
```

需要Python 3.10+、Node 18+和OpenSSH。本地不需要PyTorch、GPU或TensorFlow。前端构建后由后端托管。

## 下一步

阅读[添加服务器](02-servers.md)和[外观与配色](05-themes.md)。先配置少量相关Run，再扩大监控范围。
