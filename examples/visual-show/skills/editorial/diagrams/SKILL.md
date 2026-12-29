---
name: diagrams
description: Use Mermaid to explain a dependency or process as an offline SVG with a matching editable source.
license: Apache-2.0
compatibility: Workspace file access. Offline export uses the locked Mess Harness checkout and local Chromium.
metadata:
  author: mess.systems
  version: "0.1.0"
---

# Render a Mermaid diagram

Start with a short `flowchart LR` in a workspace `.mmd` file. Use one verb per edge where the relationship is ambiguous. Keep branches separate and use the palette from [visuals](../visuals/SKILL.md). Omit actions, initialization directives, HTML labels, links, front matter and external assets.

Run `node --import tsx examples/visual-show/render.mjs path/to/flow.mmd` from the locked Mess Harness checkout. The renderer writes the sibling `flow.svg` and replaces it on subsequent runs. Use a new stem to protect hand-edited files. It uses Mermaid 11.17.2 locally with strict security and native SVG labels. Fix parse errors, overflow or rejected references in the source and render again.

Review the light and dark PNGs, compare every edge with the source, then call `visual_show` with `kind: diagram`, `source: flow.mmd` and `poster: flow.svg` relative to the session workspace. Repeat the render after each edit.
