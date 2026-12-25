---
name: frontend-design
description: "Use when designing distinctive, intentional visual UI direction, typography, color palettes, motion, and non-templated layouts for web interfaces."
---

# Frontend Visual Design

Establishes intentional aesthetic direction, typography, color systems, spatial composition, and motion so new or reshaped web UI avoids generic templated defaults.

## When to use

- Designing a new web UI, landing page, dashboard, or reshaping an existing interface's visual identity.
- Making deliberate choices about typography, color contrast, spacing, composition, and micro-interactions.

## Do not use for

- React/Next.js state, routing, data fetching, or performance mechanics: load `frontend-engineering`.
- Multi-component bundled HTML artifact scaffolding: load `web-artifacts-builder`.
- Reusable slide/doc color themes alone: load `theme-factory`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/visual-design-guide.md](references/visual-design-guide.md) | Complete aesthetic direction, typography, color, layout, motion, and anti-cliche checklist |

## Standards

- Follow the aesthetic planning and execution principles in `frontend-design/visual-design-guide.md`.
- Commit to a cohesive visual direction before writing styles; preserve existing design systems when editing established products.
- Pair with `frontend-engineering` for accessibility (contrast, focus states, reduced motion) and performance.

## Verification

- [ ] Typography, palette, spacing, and hierarchy reflect a deliberate aesthetic direction.
- [ ] No generic placeholder visuals or unstyled template defaults remain.
- [ ] Contrast, readability, and responsive layout verified visually.
