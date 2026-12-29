---
description: "在对话中显示离线图示，并在 Session 中保存源文件和预览图。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-visual-show

[English](README.md) | 中文

## 概述

在对话中显示离线图示，并在 Session 中保存源文件和预览图。 用 `present` 提供当前文件的链接。读者需要查看讨论时的版本时，使用 `visual_show`。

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

基础配置默认禁用此工具。在提供 `tools`、`fs` 和 `workingDirectory` 的配置中应用以下补丁。

```yaml
- id: tool-visual-show
  disabled: false
  config:
    maxBytes: 524288
```

在 Session 工作目录写入普通文件。使用相对路径，不含隐藏路径段，且最后一段不能是符号链接。总字节数上限默认为 524288，可设为 1 到 4194304 之间的整数。同一个源文件和预览图只计一次。文件内容应适合所有能读取该 Session 的人查看。

调用成功后，配置的模型在对话上下文中收到清单和文本回执。Session 读者可以查看保存的源文件和预览图。插件不连接外部服务，也不发送遥测数据。设置 `disabled: true` 可停止新调用。现有的 Session 副本仍可读取。

```json
{"version":1,"kind":"svg","title":"Two worktrees share one history","source":"branches.svg","poster":"branches.svg","alt":"Only the reviewed branch merges back into main.","sources":[]}
```

| `kind` | `source` | `poster` |
|---|---|---|
| `svg` | 独立 SVG，`viewBox` 宽高为正，可使用 CSS 动画 | 同一路径 |
| `image` | 最多 1600 万像素的 PNG | 同一路径 |
| `diagram` | Mermaid `.mmd` | 预先渲染的 SVG |
| `widget` | `.json` 文件，`widget` 为 `steps`，`steps` 中有 1 至 12 项，每项只包含 `title` 和 `text` | SVG / PNG |
| `html` | 独立的 UTF-8 `.html` 文件 | SVG / PNG |

在仓库根目录安装锁定的依赖和本地 Chromium 后运行 `node --import tsx examples/visual-show/render.mjs`。可用 `CHROMIUM_PATH` 指定已有浏览器。脚本将 `exports.mmd` 渲染为同目录的 SVG，离线检查两个示例，并在 `.dsh-build/visual-exports` 下生成浅色和深色 PNG。将 `examples/visual-show` 作为 Session 工作目录，每次调用传入 `manifest.json` 中的一个对象。该目录下的四个编辑技能是等待单独评审的草案。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Host 通过 Session 文件系统解析文件，检查字节上限、SVG 引用、PNG 文件头尾和组件 JSON Schema。工具结果元数据保存清单、源文本和 base64 预览图。对话使用图片元素显示预览图，并以文本显示源码和引用。在可选侧栏中打开预览图时，读取当前工作区文件。

HTML 默认只显示预览图。可选的文档预览先提供经过清理的基础模式。用户单独确认后，内联脚本在使用 `sandbox="allow-scripts"` 的嵌套不透明来源框架中运行。内容安全策略阻止网络加载和框架跳转。框架无法解析工作区文件。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [Mermaid](https://mermaid.js.org/config/usage.html)
- [HTML iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)
- [mess.systems 设计令牌](https://github.com/mess-systems/brand/blob/main/tokens/tokens.css)
- [research-visuals](https://github.com/mess-systems/skills-registry/tree/main/examples/skills-repo/skills/editorial/research-visuals)

<a id="model-experience"></a>
## 模型体验

### visual_show

#### 模型看到的内容

[工具 schema](../../../docs/tool-catalog.zh.md#visual_show) 要求填写全部八个字段。原创内容的 `sources` 使用空数组。成功时返回包含标题和替代文本的显示回执。

#### Token 影响

请求包含清单。回执不含文件字节。

#### KV Cache 影响

挂载期间 schema 保持不变。每次回执追加到对话末尾。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 修改 Mermaid 后，作者必须重新生成图示。验证过程独立检查 SVG，无法判断它与源文件是否一致。PNG 导出仅捕获静态画面。保留副本会增加 Session 大小。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
