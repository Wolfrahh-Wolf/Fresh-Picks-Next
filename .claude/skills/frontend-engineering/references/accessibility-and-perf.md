# Accessibility and Performance

Delta rules for WCAG 2.2 AA implementation and Core Web Vitals work on web UI; framework-neutral, with Next.js specifics called out (locked versions win).

## Rules & Decisions

### Native first
| Want | Use | Not |
|---|---|---|
| Action | `<button type="button">` | `<div onClick>` |
| Navigation | `<a href>` | `<span onClick>` |
| Modal | `<dialog>` with `showModal()` | Hand-rolled `div role="dialog"` |
| Landmarks and headings | `<nav>`, `<main>`, `<h1>`-`<h6>` in order | `<div class="nav">`, `<p class="title">` |
| Option groups | `<fieldset>` + `<legend>` | Visually grouped labels |
| Data table | `<table>` with `<th scope>` | CSS grid without headers |

- `showModal()` gives focus trapping, Escape-to-close, and an inert background for free; with a custom dialog, set `inert` on the page behind it and `aria-modal="true"`.
- ARIA adds semantics, not behavior. A `role="button"` on a `div` still needs `tabindex="0"` plus Enter and Space handlers.
- `aria-label` never replaces a missing visible label; add the label and tie it with `htmlFor`/`id`. `aria-hidden="true"` hides decorative icons and never goes on a focusable element.

### Keyboard and focus
- DOM order equals visual order; CSS `order` or `row-reverse` reordering breaks tab sequence (WCAG 2.4.3).
- Custom widget keys: tabs and listboxes use arrow keys; menus use arrows, Escape, Enter; dialogs Tab-cycle and Escape-close. No keyboard traps except an open modal.
- Never `outline: none` without a `:focus-visible` indicator (>= 3:1 contrast). WCAG 2.2 SC 2.4.11: a focused element must not be fully hidden by sticky headers, cookie banners, or chat widgets; add `scroll-padding-top` for sticky headers.
- Move focus programmatically: into a dialog on open and back to the trigger on close; to the new page `<h1>` (`tabIndex={-1}`) after client-side route changes; after an HTMX or inline swap only when context changed.
- Live regions (`aria-live="polite"`, `role="status"`) must exist in the DOM before their text changes. Use `assertive`/`role="alert"` only for time-critical errors.

### WCAG 2.2 additions that get missed
| SC | Rule |
|---|---|
| 2.5.8 Target size | Pointer targets >= 24x24 CSS px (prefer 44x44 on touch); grow hit area with padding |
| 2.5.7 Dragging | Every drag action has a single-pointer alternative (buttons, menu) |
| 3.3.7 Redundant entry | Do not make users re-type data already given in the same flow; prefill or offer selection |
| 3.3.8 Accessible authentication | No cognitive test (memorizing, transcribing) at login; allow paste and password managers (`autocomplete`) |
| 1.4.10 Reflow | Usable at 320 CSS px without two-axis scroll |
| 1.4.1 Use of color | Pair color with an icon, text, or pattern (red border alone is not an error indicator) |

- Contrast: 4.5:1 normal text; 3:1 large text (>= 24 px, or 18.66 px bold), icons, input borders, and focus rings. Check gradients and text over images manually.
- Forms: visible `<label>`, `autocomplete` tokens on personal fields, errors linked by `aria-describedby` and set `aria-invalid="true"`; do not rely on placeholder text as the label.
- Automated tools (axe, Lighthouse) catch only part of the issues. Always add a keyboard-only pass and one screen-reader pass for new widgets.

### Core Web Vitals (p75, field data)
| Metric | Good | Poor | First suspects |
|---|---|---|---|
| LCP | <= 2.5 s | > 4.0 s | TTFB > 600 ms, late-discovered or lazy hero image, render-blocking CSS/JS |
| INP | <= 200 ms | > 500 ms | Long tasks > 50 ms, heavy handlers, large DOM, third-party scripts |
| CLS | <= 0.1 | > 0.25 | Missing image dimensions, late fonts, content injected above, layout-property animations |

- Order of evidence: field data (Search Console / CrUX) -> PageSpeed Insights -> DevTools Performance trace -> Lighthouse CI as a PR gate. Do not optimize a metric already Good; fix the worst first.
- LCP: never `loading="lazy"` on the LCP image; add `fetchpriority="high"`. Framework image and font components: load `stack-react-nextjs.md`. Preload CSS background or dynamically chosen LCP images.
- INP: split long tasks (`scheduler.yield()` is Chromium-only, fall back to `setTimeout`), wrap non-urgent updates in `startTransition`, virtualize lists (`@tanstack/react-virtual`) past ~1,500 DOM nodes, and load third parties with `next/script` `lazyOnload` or a click-to-load facade.
- CLS: reserve space for images, embeds, and ads; use self-hosted fonts with `font-display: optional` or a size-adjusted fallback; animate only `transform` and `opacity`.
- Bundle: analyze before and after adding a dependency (`@next/bundle-analyzer`, `source-map-explorer`); dynamic-import heavy, below-the-fold, or client-only widgets; prefer ESM libraries for tree shaking; set a size budget (`size-limit`) that fails CI.
- Rendering cost: `React.memo`/`useMemo` only after the profiler shows a cost; fix state placement and list keys first. `content-visibility: auto` with `contain-intrinsic-size` for long offscreen sections.

### Loading strategy
| Resource | Strategy |
|---|---|
| Critical CSS | Inline or keep small; defer the rest with `media` swap or per-route CSS |
| Scripts | `defer` by default; `async` only for independent scripts; remove unused tags |
| Below-the-fold images | `loading="lazy"` + `decoding="async"` with dimensions |
| Fonts | Self-host WOFF2, subset, preload only the one critical face |
| Same-origin next navigation | Prefetch on intent (hover/viewport), not for every link |
| Repeat visits | Hashed asset filenames with `Cache-Control: immutable`; short-lived HTML |

## Patterns & Pitfalls

```tsx
// Bad: no keyboard, no role, no name, lazy LCP image without size
<div className="btn" onClick={save}><img src="/save.svg" /></div>
<img src="/hero.webp" loading="lazy" />

// Good
<button type="button" onClick={save}><img src="/save.svg" alt="" aria-hidden="true" />Save</button>
<img src="/hero.webp" alt="Dashboard overview" width="1200" height="600" fetchpriority="high" />
```

| Pitfall | Effect | Fix |
|---|---|---|
| Focus not restored after dialog close | Keyboard user lands at page top | Save trigger ref, refocus on close |
| `aria-live` region mounted together with its message | Not announced | Render the empty region first, update text later |
| Hover-only menus or tooltips | Unreachable by keyboard and touch | Open on focus and click; Escape dismisses |
| Optimizing from a lab score on a fast laptop | Misses real p75 regressions | Throttle CPU/network; use field data |

## Checks

- [ ] Keyboard-only pass completed; focus visible, restored after overlays, and not obscured by sticky UI.
- [ ] Contrast, target size, and reflow at 320 px verified; color is never the only signal.
- [ ] Before/after LCP, INP, CLS (or the tool used) recorded; bundle delta checked for new dependencies.
