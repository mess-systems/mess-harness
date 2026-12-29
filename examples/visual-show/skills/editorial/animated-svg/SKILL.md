---
name: animated-svg
description: Use CSS inside a standalone SVG to explain a transition while preserving an accessible static blog figure.
license: Apache-2.0
compatibility: Workspace file access. Offline export uses the locked Mess Harness checkout and local Chromium.
metadata:
  author: mess.systems
  version: "0.1.0"
---

# Animate a path

Sketch the beginning and end as labeled points on one path. Use the palette and contrast rules in [visuals](../visuals/SKILL.md). Set dimensions and a matching `viewBox`, leave padding for strokes and labels, and include `title` and `desc`.

Draw a quiet path and overlay a short dash in the signal color. Set `pathLength="1000"`, animate `stroke-dashoffset` with CSS keyframes, and leave a pause at each end. Under `prefers-reduced-motion: reduce`, remove the animation and show the complete highlighted route. Keep labels fixed. Omit scripts, event handlers, SMIL, embedded HTML, links and remote assets.

From the Mess Harness checkout run `node --import tsx examples/visual-show/render.mjs path/to/poster.svg` on the workspace SVG. Fix any failures and inspect the two PNGs in `.dsh-build/visual-exports`. Review the animation through an image element and check that the still makes sense by itself. Call `visual_show` with `kind: svg` and the same file for source and poster.
