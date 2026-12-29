---
description: "为一次经批准的 shell 命令配置命名凭据，了解 Mess Harness 会对哪些工具输出做脱敏处理。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-secrets

[English](README.md) | 中文

## 概述

向 agent（智能体）提供 `secret://deploy-token` 这样的名称，供一次经批准的命令使用。命令通过 `MESS_SECRET` 获取值，模型在已识别的回显处看到的是名称。此功能默认关闭。只批准你信任并愿意向其提供凭据的命令和程序。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本地模式（默认或 `source: local`）在具备 shell、工作目录、工具和凭据提供方的 profile 中启用 `tool-secrets`。无头 profile 还需要启用 `credentials` 配置行。参照[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-tool-secrets)把各个公开别名映射到已有的凭据引用。值由提供方保管。

```yaml
- id: tool-secrets
  disabled: false
  config:
    references:
      deploy-token: EXAMPLE_DEPLOY_TOKEN
```

别名以小写字母开头，可包含小写字母、数字和连字符。`list_secrets` 只列出已配置的别名。把完整名称和直接读取 `MESS_SECRET` 的命令传给 `run_with_secret`。批准单次使用前，请核对名称、命令和工作目录。名称未知、值缺失或无法获得批准都会阻止执行。如果 shell 报告结果未知，请先检查命令的实际影响，再决定是否重试。

使用 `source: openbao` 时，另行启用 [OpenBao 来源](../credentials-openbao/README.zh.md)，由主机绑定 Keycloak 会话。该模式忽略本地映射，按用户权限列出名称，未登录时返回空列表。调用失败时不回退到本地。

默认关闭安全事件导出。配置绝对路径 `auditFile` 后，主机将用户、会话、公开名称、命令摘要、时间和结果写入 JSON Lines 文件，供 SIEM 收集。移除此选项会停止导出并保留已有文件。目标不可写时调用失败，操作可能已经执行。参阅 [Wazuh 规则示例](../credentials-openbao/README.zh.md#use-this-package)。配置的模型通过正常对话历史接收工具名、命令、别名和过滤后的结果。本地会话日志还会记录审批决定。禁用配置行即可移除两个工具和结果过滤器。凭据和已有会话历史会保留。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

[工具](src/index.ts)在本地通过 `describe` 发现名称，在 OpenBao 中通过权限检查发现名称，获批后再解析所选引用。前台 shell 继承会话的文件策略，两个流只在内存中捕获，并丢弃被截断的流。工具按命令实际收到的值过滤两个输出流，即使凭据在执行中发生变化也会生效。会话日志和下一次模型请求使用同一份结果。

[结果过滤器](src/redaction.ts)在本地检查映射值。OpenBao 模式下，当前命令的过滤器只使用执行时的值。其他工具的结果只读取当前用户有权读取的 KV 字段，过滤后立即丢弃。在注册表重新渲染结构化值之前，过滤器会将完整匹配项替换为公开名称。它能识别原值、反转文本、Base64、Base64url、十六进制和常见的 URL 编码。

对于长度至少为 16 个 UTF-16 码元的值，过滤器还会检查输出中是否残留原值中任意连续 12 个码元。匹配时会拦截整个工具结果。不安全的诊断信息和元数据也会触发拦截。查找失败时，未经检查的结果不会发布，但操作可能已经生效。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [凭据引用](../credentials/README.zh.md)与[本地存储](../credentials-local/README.zh.md)
- [单次审批](../../interaction/user-approval/README.zh.md)
- [Shell 输出和时限](../../shell/shell/README.zh.md)

-----

<a id="model-experience"></a>
## 模型体验

### 机密名称与命令

#### 模型看到什么

[工具目录](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-secrets)定义了两个工具的 schema。列举操作返回名称的 JSON 数组。命令返回过滤后的 stdout、可选的 `[stderr]`、状态及超时或沙箱提示。被截断的流显示为 `[output omitted: capture limit exceeded]`。如果过滤器拦截了结果，模型会收到警告，提示在重试前检查操作的实际效果。

#### Token 影响

每个可见 schema 都会增加一条固定声明。名称和有长度限制的输出会在调用历史中增加文本。拒绝执行会增加一条错误消息。

#### KV Cache 影响

工具结果追加到已有前缀之后。启用或禁用工具会改变工具声明。轮换凭据值不会修改先前的消息。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **命令信任**——程序及其子进程可以读取、转换该值，写入文件或发送数据。文件沙箱无法向已批准的进程隔离凭据。
- **匹配限制**——短片段、非常规编码和多种变换的组合可能绕过过滤。无关字符串若含有相同的长片段，也可能触发拦截。过滤器不会清理用户输入，也无法移除程序已经写入的数据。请勿在提示词和命令参数中包含机密。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
