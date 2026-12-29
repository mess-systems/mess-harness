---
name: visuals
description: Choose a static chart, animated SVG, Mermaid diagram or step viewer for a verified claim in chat or a blog post.
license: Apache-2.0
compatibility: Workspace file access. Offline export uses the locked Mess Harness checkout and local Chromium.
metadata:
  author: mess.systems
  version: "0.1.0"
---

# Choose a visual

Write one sentence that readers should remember. If the sentence or a small table already conveys the point, keep it as text. Keep unknown values out of the figure.

- For quantities, timelines and comparisons, follow [research-visuals](https://github.com/mess-systems/skills-registry/tree/main/examples/skills-repo/skills/editorial/research-visuals). Preserve units, baseline and source dates.
- For motion along a path, use [animated-svg](../animated-svg/SKILL.md). Show the entire route in the still.
- For dependencies and handoffs, use [diagrams](../diagrams/SKILL.md).
- For a reader-controlled sequence, use [chat-widgets](../chat-widgets/SKILL.md).

Use [mess.systems tokens](https://github.com/mess-systems/brand/blob/main/tokens/tokens.css). Use paper `#FAF9F6` with ink `#111418`, reverse them in dark mode and mark one meaningful change in `#B5341A` or `#FF7A5C` respectively. Use locally available IBM Plex Sans with a system font fallback. Label the elements in English and check both themes with motion reduced.

Save the files inside the session workspace. Call `visual_show` once per visual using `version: 1`, `kind`, a short `title`, relative `source` and `poster` paths, `alt` that states the takeaway and `sources` containing only public citations. Use `[]` for original work. For `svg` and PNG (`image`) use the same path twice. Keep the combined files within 524288 bytes unless configured otherwise. The session keeps a copy, so omit private data from every field and file.

If the tool is unavailable, open the poster in the existing sidebar and supply the workspace filenames. Report what you actually checked. A text-only model can report the renderer's XML, resource, size and bounds checks and leave a visual review to a reader.
