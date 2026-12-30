# 安全与远程访问

## SSH转发

默认只监听localhost。不要直接把无鉴权服务暴露到公网。

```bash
ssh -L 8765:localhost:8765 user@monitor-host
```

浏览器访问本机8765。读取权限取决于SSH账户；监控器只读实现不等于账户本身被限制为只读。

## 可选token

```yaml
auth_token: "replace-with-a-long-random-token"
```

启用后页面、API和说明入口都需要鉴权。浏览器登录获得HttpOnly、SameSite=Strict cookie；API可用Bearer。不要把token放在URL中。公网访问还需要TLS或SSH隧道。

## 插件与元数据

插件是可信Python代码，不是沙箱。配置读取会过滤常见凭据字段，但不能保证识别所有秘密名称。不要把密钥放在训练元数据中。发布源码时排除私有配置、缓存、凭据和权重。

## 隐私模式

顶栏开关对总览、Run、对比、课程、说明页、tooltip、复制与前端导出统一打码。保留路径末两级和IP前两段；服务器用稳定匿名名区分。偏好保存在localStorage，新浏览器的默认值可设置：

```yaml
privacy_default: true
```

这是展示隐私，不是数据访问控制：原始数据、API响应、浏览器开发者工具与本地缓存保持原样。外部说明链接在隐私模式下禁用，复制的示例命令需恢复真实地址才能执行。分享截图前仍应确认自定义实验名称中没有未识别的个人信息；远程访问继续使用token与SSH转发。
