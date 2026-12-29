---
name: chat-widgets
description: Turn an ordered explanation into the built-in steps widget and a printable offline poster.
license: Apache-2.0
compatibility: Workspace file access. Offline export uses the locked Mess Harness checkout and local Chromium.
metadata:
  author: mess.systems
  version: "0.1.0"
---

# Build a step viewer

Use a step viewer when readers benefit from moving back and forth. Give each step one action and one consequence. Keep the full explanation available on a single SVG or PNG following [visuals](../visuals/SKILL.md).

Write a UTF-8 JSON file with only these fields.

```json
{"widget":"steps","steps":[{"title":"Review","text":"Check the source against the poster."},{"title":"Export","text":"Save the approved figure."}]}
```

Use 1–12 steps, nonblank titles of at most 100 characters and text of at most 600 characters. Keep strings plain. The viewer supplies navigation and announces changes. Extra properties fail validation.

Call `visual_show` with `kind: widget`, the JSON source and the poster. Check that Previous and Next stop at the ends, that the first step makes sense on replay and that a downloaded poster stands alone.
