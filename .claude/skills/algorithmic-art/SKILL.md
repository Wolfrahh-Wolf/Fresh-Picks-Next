---
name: algorithmic-art
description: "Use when creating original generative or algorithmic art with p5.js, seeded randomness, flow fields, particle systems, and interactive parameter controls."
---

# Algorithmic Art (p5.js)

Creates original, reproducible generative artwork using p5.js with seeded randomness, interactive parameter exploration, and bundled HTML/JS starter `templates/`.

## When to use

- Building generative art, flow fields, particle systems, noise fields, or interactive p5.js visual sketches.

## Do not use for

- Static print posters/covers as `.png`/`.pdf`: load `canvas-design`.
- Product web UIs or dashboards: load `frontend-design` or `web-artifacts-builder`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/algorithmic-art-guide.md](references/algorithmic-art-guide.md) | Complete algorithmic philosophy, p5.js architecture, seeded randomness, and interactive viewer guide (`templates/`) |

## Standards

- Follow the philosophy-first and seeded-randomness workflow in `algorithmic-art/algorithmic-art-guide.md`.
- Start from `templates/viewer.html` and `templates/generator_template.js` for consistent interactive parameter controls and seed navigation.
- Create original generative systems; never copy existing artists' works.

## Verification

- [ ] Sketch renders cleanly in browser with zero console errors.
- [ ] Changing seeds and parameters deterministically updates the artwork.
