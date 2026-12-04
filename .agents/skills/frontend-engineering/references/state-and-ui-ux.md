# State Management and UI/UX Behavior

Rules for choosing where state lives (React 19, Next.js 15+, Zustand 5, TanStack Query 5; `package.json` wins) and for implementing interaction states, responsive layout, and design tokens.

## Rules & Decisions

### State category decides the tool
| Category | Examples | Tool | Never |
|---|---|---|---|
| Local UI | open/closed, input draft, hover | `useState`, `useReducer` | Lift higher than the lowest common parent |
| Shared client | sidebar, theme, multi-step draft | Zustand (store model) or Jotai (many small atoms) | Put server data here |
| Server cache | API/DB data needing refresh, dedupe, pagination | Server Component fetch + framework cache; TanStack Query on the client | Copy query data into `useState` |
| URL | filters, sort, page, tab, search | `searchParams` (server) or `nuqs` (client) | Mirror it in `useState` |

- Derive, do not store: values computable from props or other state are computed during render (`useMemo` only after measuring).
- Use `useReducer` when several fields change together or next state depends on a transition (submit/error/reset).
- In Next.js App Router, fetch in a Server Component and pass props. Reach for TanStack Query only for post-load client data (infinite scroll, polling, user-specific data unknown at render).
- Context is for low-frequency values (theme, locale, auth user). Every consumer re-renders on any change, so high-frequency state goes to a selector-based store.

### Library traps (verify against the locked version)
| Trap | Effect | Fix |
|---|---|---|
| Zustand 5 selector returns a new object/array (`s => ({a: s.a, b: s.b})`) | Infinite re-render / "Maximum update depth" | Select primitives separately or wrap with `useShallow` |
| Subscribing to the whole store (`useStore()`) | Re-render on every change | Select the smallest slice |
| TanStack Query v5 `isLoading` for first load | `isLoading` = `isPending && isFetching`; disabled queries look idle | Use `isPending` for "no data yet" |
| v4 names in v5 (`cacheTime`, `keepPreviousData`) | Silently ignored or type errors | `gcTime`; `placeholderData: keepPreviousData` |
| Query key omits a parameter | Stale or cross-wired data | Put every variable the `queryFn` uses in `queryKey` |
| Default `staleTime: 0` | Refetch on every mount/focus | Set `staleTime` per data volatility |
| Persisted store read during SSR | Hydration mismatch | Render defaults first, hydrate from storage in an effect or `skipHydration` |
| `searchParams`/`params` used synchronously (Next 15) | Runtime warning or error | `await` them in Server Components |

- Mutations: invalidate the exact query keys on success. Optimistic UI (`useOptimistic`, or Query `onMutate` with rollback) only for low-risk toggles; destructive or billing actions wait for server confirmation.
- Forms: React 19 `useActionState` for server action results; show pending via `useFormStatus` and disable duplicate submit.

### Interaction and screen states
| Control state | Requirement |
|---|---|
| Hover | Wrap in `@media (hover: hover)` so touch taps do not stick |
| Active | Feedback within 100 ms using `transform`/`opacity` |
| Disabled | `disabled` on submit while pending; `aria-disabled="true"` when focus and an explanation must stay reachable |
| Pending | `aria-busy="true"` and label change ("Saving...") to block double submit |
| Focus | `:focus-visible` ring — full a11y rules (contrast, reflow, ARIA, live regions): see `accessibility-and-perf.md` |
| Error | Field errors: `aria-describedby`; banners for form-wide failures. Message announcements: `aria-live="polite"` / `role="alert"`. Full a11y: see `accessibility-and-perf.md` |

| View state | Rule |
|---|---|
| Loading | Delay spinner ~250-300 ms to avoid flash; skeleton matches final dimensions (no CLS) |
| Empty (first run) | Explain what belongs here plus one primary action |
| Empty (filtered) | Show active filters and a one-click reset |
| Error | Preserve input, say what failed safely, offer retry or recovery |
| Permission | `401` redirects to login; `403` shows denial without revealing record details |

### Responsive layout and tokens
- Mobile-first `min-width` queries for page chrome; `@container` (`container-type: inline-size`) for reusable components.
- Reflow at 320 CSS px without two-axis scrolling (wide tables get a labelled overflow wrapper); full reflow a11y: see `accessibility-and-perf.md`. Never set `user-scalable=no` or `maximum-scale=1`.
- Use `100dvh`, not `100vh`, for full-screen mobile layouts.
- Tokens in three tiers: primitive (`--blue-600`) -> semantic (`--color-action`, `--surface-card`) -> optional component (`--button-bg`). Components reference semantic tokens only; themes override semantic tokens on `:root`.
- Keep a named `z-index` scale (`--z-dropdown`, `--z-sticky`, `--z-modal`, `--z-toast`); no `9999`.
- `prefers-color-scheme` follows the OS but cannot be user-overridden; `[data-theme]` needs a toggle and persistence. Support both only if `docs/DESIGN.md` asks.

## Patterns & Pitfalls

```tsx
// Bad: server data mirrored into a client store, then manually synced
const setProducts = useStore((s) => s.setProducts);
useEffect(() => { fetch('/api/products').then(r => r.json()).then(setProducts); }, []);

// Good: server cache owns it; the URL owns the filter
const [q] = useQueryState('q', parseAsString.withDefault(''));
const { data, isPending } = useQuery({ queryKey: ['products', q], queryFn: () => getProducts(q), staleTime: 60_000 });
```

```css
/* Good: token-based, container-aware, motion-safe */
.card { background: var(--surface-card); padding: var(--space-md); transition: transform 150ms ease; }
@container card (min-width: 28rem) { .card { grid-template-columns: auto 1fr; } }
@media (hover: hover) { .card-action:hover { transform: translateY(-1px); } }
@media (prefers-reduced-motion: reduce) { .card { transition: none; } }
```

## Checks

- [ ] Each piece of state has one owner and category; nothing derivable is stored; no server data in client stores.
- [ ] Query keys include all inputs; v5 option names used; selectors return primitives or use `useShallow`.
- [ ] All control and view states exist, with preserved input on error and reflow checked at 320 px.
- [ ] Only semantic tokens in components; motion respects `prefers-reduced-motion`.
