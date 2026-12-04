# Stack: React and Next.js (App Router)

Rules for React 19 components and Next.js 15/16 App Router UI; the project's lockfile wins, and version-sensitive claims say so. State placement, accessibility, and performance live in the other references.

## Rules & Decisions

### Source of truth and scope
- `package.json` and the lockfile pin React and Next.js versions and win over memory or examples. Node is pinned by `engines` and `.nvmrc` (or `.node-version`); a Node below the framework's minimum fails the build.
- Version-gated behavior is confirmed under the research policy in `AGENTS.md`; an unconfirmed claim keeps `(unverified)`.
- Scope is client-side and rendering concerns only. Route Handlers, Server Actions, caching, and auth: load `backend-engineering`.

### Server vs Client boundary
| The component needs | Make it |
|---|---|
| Event handlers, `useState`/`useEffect`/`useReducer`, browser APIs, context consumers | Client (`'use client'`) |
| Data fetching, secrets-free server work, large dependencies used only to render | Server (default) |
| Both | Server parent that fetches, small client child that interacts |

- `'use client'` makes the file and everything it imports client code. Put it on leaf components; never on `layout.tsx` or on a barrel file.
- A client component may render server components only as `children` or other slot props passed from a server parent; importing one into a client file turns it into client code.
- Props crossing the boundary must be serializable: no functions (except Server Actions), class instances, or symbols.
- Server-only modules, DTO mapping, and secret handling across this boundary: load `backend-engineering` (`stack-nextjs-backend.md`).
- Context providers are client components. Wrap only the subtree that consumes them, with `{children}` passed through so the page stays server-rendered.
- Never keep request data in module-level variables on the server; modules are shared across requests. Use `React.cache` to dedupe a read within one request.
- A third-party component that uses hooks and lacks `'use client'` needs a local wrapper file that declares it.

### Data loading and caching
- Cache and revalidation strategy for fetches and mutations: load `backend-engineering` (`stack-nextjs-backend.md`). In UI code, never assume a result is fresh or cached without checking the locked version.
- Start independent requests together (`Promise.all`, or create promises first and await later); sequential `await` in a Server Component is a waterfall.
- Stream slow parts: wrap them in `<Suspense fallback>` close to the data; `loading.tsx` only covers the segment's page, not its layout.
- After a mutation changes server data, refresh the view from the UI side with `router.refresh()` or rely on the action's revalidation; do not patch fetched data into local state.

### Routing and special files
| File or API | Trap |
|---|---|
| `layout.tsx` | Persists across navigation and does not receive `searchParams`; use `template.tsx` to remount per navigation |
| `error.tsx` | Must be a Client Component; does not catch errors from the `layout` or `template` of the same segment (put it in the parent segment; at the root use `global-error.tsx`, which must render its own `<html>` and `<body>`) |
| `not-found.tsx` | Rendered by `notFound()`; a hand-rolled "not found" component returns status 200 |
| `useSearchParams` | Needs a `<Suspense>` boundary: without one, prerendering a static page fails the build; with one, only that subtree renders on the client |
| Parallel routes `@slot` | Each slot needs `default.tsx`; without it a full-page reload renders 404, and newer versions fail the build |
| `generateMetadata` / `metadata` | Server only; not allowed in files marked `'use client'` |

- Import `useRouter`, `usePathname`, and `useSearchParams` from `next/navigation`, never from `next/router`.
- Modals that need a URL use intercepting routes plus a full-page fallback route.

### `next/link`
- Use `<Link>` for internal navigation (client-side transition, no full reload); external URLs and downloads use a plain `<a>`.
- Prefetching runs in production only, when a link enters the viewport: static routes prefetch fully, dynamic routes up to the nearest `loading.tsx`. Set `prefetch={false}` on long lists and low-value links; it disables both viewport and hover prefetch.
- `scroll={false}` keeps the scroll position for filter, tab, and pagination URL changes.
- Do not wrap an `<a>` in `<Link>`. `legacyBehavior` and `passHref` are deprecated and removed in Next 16; pass `className`, `onClick`, and other anchor props to `<Link>` directly.

### `next/image`
- Give `width` and `height` (static imports infer them) or `fill` inside a parent with a defined size or `aspect-ratio`. Missing dimensions on a remote image (neither `fill` nor a static import) throw an error in development and cause layout shift.
- `fill` and responsive layouts need `sizes`; without it the browser assumes `100vw` and downloads oversized files.
- Mark only the above-the-fold LCP image. `priority` (Next 15 and earlier) preloads it and disables lazy loading; current docs replace it with `preload`, which only adds the preload link, so also set `loading="eager"` or `fetchPriority="high"` (unverified for the locked version). Every other image lazy-loads by default.
- `placeholder="blur"` works automatically for static imports; remote images need a `blurDataURL`.
- Allow-list remote hosts narrowly in `images.remotePatterns`. Output is WebP by default; add AVIF through `images.formats` only after checking encode time and cache size.

### `next/font`
- Fonts are downloaded at build time and self-hosted; the browser sends no request to Google. Use `next/font/google` for Google families and `next/font/local` (WOFF2 in `public/` or colocated) for the rest.
- Call each loader once in a shared module and import the result; every call hosts a separate font instance.
- Apply fonts at the root layout (`<html className={font.variable}>`); a font is scoped to the element it is applied to.
- Use `variable: '--font-sans'` with `font-family: var(--font-sans), system-ui, sans-serif` when several fonts or Tailwind are involved; `className` suits one global font.
- Zero layout shift comes from the automatic size-adjusted fallback (`adjustFontFallback`, on by default); do not turn it off. Variable fonts need no `weight`; static fonts do.

### Hydration safety
- Causes of mismatches: `Date.now()`, `Math.random()`, `typeof window` branches, locale or time-zone formatting that differs between server and browser, and invalid HTML nesting (`<div>` inside `<p>`, nested `<a>`).
- Fix by computing the value in an effect after mount, by `useId` for ids, or by `useSyncExternalStore` with a `getServerSnapshot`. Use `suppressHydrationWarning` only on a single text node such as a timestamp.

### Hooks and effects (React 19)
- An effect is for synchronizing with something outside React. Do not use it to derive values, respond to a click, reset state on a prop change (change the component `key`), or fetch data a Server Component or the query layer can load.
- Never silence `exhaustive-deps`. Move the function inside the effect, or read non-reactive values with `useEffectEvent` (React 19.2+, not available on older locked versions): declare it in the same component as its effect, never list it in deps, never pass it as a prop.
- StrictMode runs render and effects twice in development. Effects must clean up and tolerate being re-run; do not guard with a ref to "run once".
- Change a component's `key` to reset its state; never define a component inside another component (it remounts on every render).
- `ref` is a normal prop in React 19 function components (no `forwardRef`), ref callbacks may return a cleanup, and `<Ctx value={...}>` works as a provider (React 19+; `<Ctx.Provider>` still works).
- `use(promise)` needs a promise created outside render (a Server Component prop or a cached call). A promise created during render suspends forever.
- After an `await` inside `startTransition`, later state updates are no longer part of the transition; wrap them in another `startTransition`.
- A `<form action={fn}>` resets uncontrolled fields after the action finishes. Return the submitted values and feed them back as `defaultValue`, or use controlled inputs.
- With the React Compiler enabled, keep render pure (no mutating props, state, or refs during render) and remove manual `memo`/`useMemo` only when the team agrees.

### TypeScript in components
- Wrap native elements with `React.ComponentProps<'button'>` plus own props instead of `React.FC` or hand-copied prop lists.
- Model variants as discriminated unions, not several optional booleans.

## Patterns & Pitfalls

```tsx
// Bad: importing a server component into a client file turns it into client code
'use client';
import { Stats } from './Stats';              // Stats now ships to the browser
export function Panel() { return <section><Stats /></section>; }

// Good: server parent passes it through as children; Panel stays a small client wrapper
export default function Page() { return <Panel><Stats /></Panel>; }
// Panel.tsx: 'use client'; export function Panel({ children }: { children: React.ReactNode }) { ... }
```

```tsx
// Bad: effect used to derive state (extra render, stale first paint)
useEffect(() => { setFullName(`${first} ${last}`); }, [first, last]);
// Good: derive during render
const fullName = `${first} ${last}`;
```

| Pitfall | Effect | Fix |
|---|---|---|
| Passing a function or class instance as a prop to a client component | Serialization error at runtime | Pass plain data; use a Server Action for mutations |
| Reading `window` or `localStorage` during render | Hydration mismatch or server crash | Read inside an effect or an event handler |
| Awaiting several fetches one after another | Slow first paint | `Promise.all` or separate Suspense boundaries |
| `<Image fill>` without `sizes` or a sized parent | Oversized download or collapsed image | Add `sizes` and an aspect-ratio parent |
| Calling a `next/font` loader in several files | Duplicate font files shipped | One shared module, import the result |

## Checks

- [ ] The production build runs with no Suspense or dynamic-rendering warnings from `useSearchParams` or dynamic APIs.
- [ ] The page loads in development (StrictMode) with no hydration or double-effect console errors.
- [ ] Every `next/image` has dimensions or `fill` + `sizes`; only the LCP image has `priority`/`preload`; fonts load through `next/font` once.
- [ ] Every `'use client'` file needs hooks, handlers, or browser APIs, and sits at the lowest possible level.
