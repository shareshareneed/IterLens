# 用 iterlens add 添加服务器

## SSH连接

先确认普通SSH能访问目录，不关闭主机指纹校验。SSH别名、IdentityFile和ProxyJump沿用本机配置；远端需要Python 3。

```bash
ssh -p 2222 user@host true
.venv/bin/iterlens add user@host:/srv/runs/experiment --port 2222 --name trainer
```

命令展示数据源、置信度、framework猜测和待写配置，再等待确认。非交互运行只预览，自动登记必须明确使用 `--yes`。路径中的空格、引号、分号不作为命令执行。

## 手动配置与自动发现

```yaml
servers:
  - name: trainer
    ssh_host: trainer
    runs:
      - path: /srv/runs/*
        source: auto
        simulator: MuJoCo
poll_interval_sec: 15
cache_dir: ./cache
```

已登记glob下的新Run会自动发现；不会扫描未知主机。一个目录可识别多种来源，详情页可勾选合并显示，重名指标优先使用当前来源。

同一路径、同一数据源匹配多条登记时，精确目录优先于通配符；通配符中，固定路径前缀更长的规则优先。只有具体程度相同时才沿用登记顺序。因此通用自动发现不会覆盖专用的课程映射或核心指标配置。

## 热加载

修改配置通常无需重启。无效配置保留上一版；更改cache_dir需要重启。服务器名称属于历史缓存命名空间，建议保持稳定。
