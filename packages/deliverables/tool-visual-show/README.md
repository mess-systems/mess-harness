---
description: "Display an offline visual in chat and keep its source and poster with the Session."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-visual-show

English | [中文](README.zh.md)

## Summary

Display an offline visual in chat and keep its source and poster with the Session. Use `present` for a link to a current file. Use `visual_show` when the reader needs the exact version discussed.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The base profile disables this tool by default. Apply this patch in a profile with `tools`, `fs` and `workingDirectory`.

```yaml
- id: tool-visual-show
  disabled: false
  config:
    maxBytes: 524288
```

Write regular files in the Session working directory. Use relative paths without hidden components or a final symbolic link. The combined byte limit defaults to 524288 and accepts integers from 1 to 4194304. A shared source and poster counts once. Only use material suitable for everyone who can read the Session.

When a call succeeds, the configured model receives the manifest and a text receipt as conversation context. Session readers receive the saved source and poster. The plugin has no external destination or telemetry. Set `disabled: true` to stop new calls. Existing Session copies remain readable.

```json
{"version":1,"kind":"svg","title":"Two worktrees share one history","source":"branches.svg","poster":"branches.svg","alt":"Only the reviewed branch merges back into main.","sources":[]}
```

| `kind` | `source` | `poster` |
|---|---|---|
| `svg` | Standalone SVG with a positive `viewBox` and optional CSS animation | Same path |
| `image` | PNG up to 16 megapixels | Same path |
| `diagram` | Mermaid `.mmd` | Pre-rendered SVG |
| `widget` | `.json` with `widget` set to `steps` and 1–12 `steps` containing only `title` and `text` | SVG / PNG |
| `html` | Self-contained UTF-8 `.html` | SVG / PNG |

From the repository root with locked dependencies and local Chromium, run `node --import tsx examples/visual-show/render.mjs`. Set `CHROMIUM_PATH` to use an existing browser. This renders `exports.mmd` to its sibling SVG, checks both examples offline and writes light and dark PNGs under `.dsh-build/visual-exports`. Use `examples/visual-show` as the Session workspace and pass one object from `manifest.json` per call. The four editorial skills there are drafts for separate review.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host resolves files through the Session filesystem, checks the byte budget, SVG references, PNG envelope and widget JSON Schema, then saves the manifest, text source and base64 poster in tool result metadata. Chat displays an image and treats the source and citations as text. Opening the poster in the optional sidebar reads the current workspace file.

HTML starts with the poster. The optional document preview offers sanitized basic mode first. A separate action runs inline scripts in nested opaque frames with `sandbox="allow-scripts"` and a Content Security Policy that blocks network loads and frame navigation. No workspace resolver is attached.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Mermaid](https://mermaid.js.org/config/usage.html)
- [HTML iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)
- [mess.systems design tokens](https://github.com/mess-systems/brand/blob/main/tokens/tokens.css)
- [research-visuals](https://github.com/mess-systems/skills-registry/tree/main/examples/skills-repo/skills/editorial/research-visuals)

<a id="model-experience"></a>
## Model Experience

### visual_show

#### What the model sees

The [tool schema](../../../docs/tool-catalog.md#visual_show) requires all eight fields. Use an empty `sources` array for original work. Success returns a display receipt with the title and alt text.

#### Token effect

The request contains the manifest. The receipt omits file bytes.

#### KV Cache effect

The schema stays fixed while mounted. Each receipt appends to the conversation.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The author must regenerate the diagram after editing Mermaid. Validation checks the SVG independently and cannot establish whether it matches the source. PNG export captures a still frame. Saved copies increase Session size.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
