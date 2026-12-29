---
description: "使用 Keycloak 登录会话从 OpenBao 读取命名的 KV v2 字段，并配置审计与 SIEM 收集。"
kind: "package-reference"
---

# @deepseek-ai/dsh-credentials-openbao

[English](README.md) | 中文

## 概述

此插件默认关闭。它把当前用户的 Keycloak 登录会话绑定到一个 Mess Harness 会话，向独立的 OpenBao 服务器申请短期令牌，按需读取管理员映射的字段。单用户部署可以继续使用本地凭据。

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

**选择来源**。默认的 `source: local` 使用 [tool-secrets](../tool-secrets/README.zh.md) 的 `references` 和 `ctx.credentials`。要启用 OpenBao，请在受信任的主机配置中启用以下两项。示例使用占位符。省略 `auditFile` 可关闭本地导出。

```yaml
- id: credentials-openbao
  disabled: false
  config:
    address: https://openbao.example
    authMount: jwt
    role: mess-harness
    secrets:
      deploy-token:
        engine: kv-v2
        mount: secret
        path: users/{user}/deploy-token
        field: value
- id: tool-secrets
  disabled: false
  config:
    source: openbao
    auditFile: /example/logs/mess-events.jsonl
```

服务器没有默认地址。提供 HTTPS 源站，需要自定义信任时用 `caFile` 指定公开的 PEM CA 证书。挂载名及路径段只接受字母、数字、下划线、连字符和非开头的点。只有独立的 `{user}` 段可以替换，值来自主机绑定的 `sub`。禁止静态令牌。插件不读取 `BAO_TOKEN` 或 `VAULT_TOKEN`。

**配置身份与策略**。在 [Keycloak](https://www.keycloak.org/securing-apps/oidc-layers) 中为客户端配置受众，使访问令牌包含 `aud: mess-harness` 和稳定的 `sub`。在 [JWT 认证挂载](https://openbao.org/docs/api/auth/jwt/)上设置发现地址和签发者。以下为两个独立请求的 JSON 请求体。

`POST /v1/auth/jwt/config`

```json
{
  "oidc_discovery_url": "https://identity.example/realms/example",
  "bound_issuer": "https://identity.example/realms/example"
}
```

`POST /v1/auth/jwt/role/mess-harness`

```json
{
  "role_type": "jwt",
  "user_claim": "sub",
  "bound_audiences": ["mess-harness"],
  "token_policies": ["mess-harness"],
  "token_ttl": "5m",
  "token_max_ttl": "15m"
}
```

把以下 [ACL](https://openbao.org/docs/concepts/policies/) 赋给 `mess-harness` 策略。将 `AUTH_ACCESSOR` 替换为实际的 JWT 挂载访问器。仅授予用户自己路径的读取权限。下面显式列出通常由默认策略授予的两个自身操作。

```hcl
path "secret/data/users/{{identity.entity.aliases.AUTH_ACCESSOR.name}}/deploy-token" {
  capabilities = ["read"]
}
path "sys/capabilities-self" {
  capabilities = ["update"]
}
path "auth/token/renew-self" {
  capabilities = ["update"]
}
```

**绑定登录会话**。受信任的主机在登录成功后调用以下接口。`signedIn` 代表部署自己的 OIDC 适配器。部署负责验证用户、授权其访问目标会话并在注销时中止信号。切换用户时重新绑定，或显式调用 `ctx.openbao.logout(session.id)`。没有绑定时列表为空。

```ts
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-credentials-openbao'

interface SignedInUser {
  subject: string
  logoutSignal: AbortSignal
  currentAccessToken(signal: AbortSignal): Promise<string | undefined>
}

export function bindIdentity(ctx: Context, sessionId: SessionId, signedIn: SignedInUser) {
  ctx.openbao.signIn(sessionId, {
    subject: signedIn.subject,
    loggedOut: signedIn.logoutSignal,
    accessToken: signal => signedIn.currentAccessToken(signal),
  })
}
```

**审计**。在 OpenBao 服务器配置中声明[文件审计设备](https://openbao.org/docs/configuration/audit/)。让 Wazuh agent 分别收集此文件和主机的 `auditFile`。确保目录仅授权给相应服务，保留 OpenBao 的默认敏感字段保护。

```hcl
audit "file" "security" {
  options = { file_path = "/example/logs/openbao-audit.jsonl" }
}
```

主机导出默认关闭。启用后每行包含 `product`、`event`、`time`、`user`、`session`、`secret`、`commandHash` 和 `result`。`user` 为主体、`local` 或 `anonymous`。没有已知别名、会话或命令时对应字段为 `null`。摘要为原始命令的 SHA-256 十六进制值。导出内容不含命令原文、令牌或机密值。实际事件名如下。

```text
secret.listed
secret.approval.requested
secret.approval.granted
secret.approval.denied
secret.used
secret.failed
secret.redacted
```

**Wazuh 4.14 示例**。在两台主机各自的 agent 上配置对应的 `localfile`。使用内置的 [JSON 解码器](https://documentation.wazuh.com/4.14/user-manual/ruleset/decoders/json-decoder.html)。

```xml
<ossec_config>
  <localfile>
    <location>/example/logs/mess-events.jsonl</location>
    <log_format>json</log_format>
  </localfile>
  <localfile>
    <location>/example/logs/openbao-audit.jsonl</location>
    <log_format>json</log_format>
  </localfile>
</ossec_config>
```

内置解码器等效于以下 XML，已启用时无需重复安装。将后面的[规则](https://documentation.wazuh.com/4.14/user-manual/ruleset/ruleset-xml-syntax/rules.html)加入管理端，检测同一会话在五分钟内的三次拒绝。

```xml
<decoder name="json">
  <prematch>^{</prematch>
  <plugin_decoder>JSON_Decoder</plugin_decoder>
</decoder>
```

```xml
<group name="mess_harness,">
  <rule id="100210" level="3">
    <decoded_as>json</decoded_as>
    <field name="product">^mess-harness$</field>
    <field name="event" type="pcre2">^secret\.approval\.denied$</field>
    <description>Named credential use denied</description>
  </rule>
  <rule id="100211" level="10" frequency="3" timeframe="300">
    <if_matched_sid>100210</if_matched_sid>
    <same_field>session</same_field>
    <description>Repeated credential denials in one session</description>
  </rule>
</group>
```

移除 `auditFile` 会停止新事件，不会删除历史记录或禁用服务器审计。按部署的保留策略轮换和删除两个日志。Wazuh 为可选收集器。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节</summary>

主机仅向配置的 HTTPS 源站发送登录 JWT 和角色，后续请求携带各会话独立的短期令牌，不跟随重定向。令牌仅保存在内存中，在注销、会话销毁、更换用户或卸载时清除。剩余不超过 30 秒时尝试续期，过期或无法续期时使用新 JWT 登录。无法登录时请重新登录。已启动的命令不会重试。

列表只对映射的路径检查权限。获批后读取指定字段，使用实际取得的值过滤当前命令。其他工具结果仅使用当前用户可读的 KV 数据进行过滤。每次过滤后丢弃值。检查失败时拦截结果，不会回退到本地存储或环境变量。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [OpenBao KV v2](https://openbao.org/docs/api/secret/kv/kv-v2/)
- [OpenBao capabilities](https://openbao.org/docs/api/system/capabilities-self/)
- [OpenBao token API](https://openbao.org/docs/api/auth/token/)

-----

<a id="model-experience"></a>
## 模型体验

### 按名称访问

#### 模型看到什么

本包不添加工具。模型通过 `tool-secrets` 看到获准名称、过滤后的结果或通用错误。

#### Token 影响

名称列表和过滤结果增加对话文本。

#### KV Cache 影响

认证和凭据更换不会重写请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **KV v2** — 不签发动态租约。每次过滤可能访问多个字段，延迟和审计量随可读路径数增加。
- **身份集成** — 部署必须提供已登录的 Keycloak 会话。插件没有独立的浏览器登录界面。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

本地集成测试使用 `bao server -dev -dev-tls` 和临时签名密钥。

</details>
