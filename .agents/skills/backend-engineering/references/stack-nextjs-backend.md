# Stack: Next.js Backend (App Router)

Server-side App Router rules for Route Handlers, Server Actions, caching, Data Access Layer (DAL), auth boundaries, and runtime selection (assumes Next.js 15+; `package.json` wins).

## Rules & Decisions

### Caching defaults (Next.js 15+ breaking shift)
- `fetch()`, `GET` Route Handlers, and Client Router Cache are **uncached (`no-store` / `staleTime: 0`) by default**—never assume Next.js 14 `force-cache` behavior.
- Choose one explicit strategy per query: `no-store` (live or user-scoped), `next: { revalidate: N }` (ISR), or `next: { tags: ['tag'] }` + `revalidateTag('tag')` on mutation.
- Never cache responses that read `cookies()` or `headers()` for a specific user; keep user-scoped reads dynamic.

### Async dynamic APIs (mandatory in 15+)
- `cookies()`, `headers()`, `draftMode()`, `params`, and `searchParams` are **async**—always `await` them before accessing properties.

### Route Handlers vs. Server Actions
| Need | Use | Why |
|---|---|---|
| Internal UI form or mutation | Server Action (`'use server'`) | Works with React transitions + `revalidateTag` / `redirect` |
| Webhooks, external consumers, custom HTTP statuses, streaming | Route Handler (`app/api/*/route.ts`) | Full control over HTTP verbs, status codes, headers, raw body |

### Runtime selection (`nodejs` vs. `edge`)
- Default to `nodejs` (`export const runtime = 'nodejs'`). Required for DB connection pools, Argon2/bcrypt, Prisma, and Node core APIs.
- Use `edge` only for stateless header/geo routing or lightweight `middleware.ts`; never run DB queries or heavy crypto in Edge middleware.

### Trust boundaries & Data Access Layer (DAL)
- **Every `'use server'` function is a public HTTP POST endpoint.** Never rely on UI hiding or `middleware.ts` alone—authenticate, authorize, and validate (`zod`) inside every Server Action and Route Handler.
- Isolate DB queries and secret reads behind a `server-only` DAL (`import 'server-only'`) that returns explicit DTOs—never return raw ORM rows to Client Components (prevents accidental PII/secret serialization across the RSC boundary).

## Patterns & Pitfalls

### Server Action with auth, Zod validation, and tag invalidation
```ts
'use server';
import { z } from 'zod';
import { revalidateTag } from 'next/cache';
import { requireUser } from '@/lib/dal/auth';

const Input = z.object({ id: z.string().uuid(), price: z.number().int().positive() });

export async function updatePrice(raw: unknown) {
  const user = await requireUser('admin'); // verifies session + role inside action
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'Invalid input' };

  await db.product.update({ where: { id: parsed.data.id }, data: { price: parsed.data.price } });
  revalidateTag('products');
  return { ok: true };
}
```

### Route Handler (`nodejs`, async `params`, safe JSON & timeout)
```ts
// app/api/orders/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/dal/auth';

export const runtime = 'nodejs';
const PatchBody = z.object({ status: z.enum(['cancelled']) });

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ title: 'Unauthorized', status: 401 }, { status: 401 });

  const { id } = await ctx.params; // async in Next.js 15+
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ title: 'Malformed JSON', status: 400 }, { status: 400 });
  }
  const parsed = PatchBody.safeParse(body);
  if (!parsed.success) return NextResponse.json({ title: 'Validation failed', status: 422 }, { status: 422 });

  const updated = await cancelOrder(id, user.id, { signal: AbortSignal.timeout(5000) });
  return updated ? NextResponse.json(updated) : NextResponse.json({ title: 'Not found', status: 404 }, { status: 404 });
}
```

| Pitfall | Effect | Fix |
|---|---|---|
| Calling `redirect()` or `notFound()` inside `try/catch` | `catch` swallows Next's internal `NEXT_REDIRECT` throw | Call `redirect()` **outside** `try/catch` (or rethrow `isRedirectError`) |
| `new Pool()` / `new PrismaClient()` at module top level in dev | Exhausts DB connections on Next.js HMR reloads | Cache client singleton on `globalThis` in non-production |
| Relying solely on `middleware.ts` for auth (CVE-2025-29927 risk) | Bypassed if middleware is skipped or action is called directly | Re-verify session + permissions inside every Action, Route Handler, and DAL call |
| Passing full ORM models from Server Component to Client Component | Leaks password hashes, tokens, or internal columns in RSC payload | Map to minimal DTOs inside `server-only` DAL functions |
| Putting secrets in `NEXT_PUBLIC_*` env vars | Inlined into client JS bundle at build time | Keep secrets unprefixed; read only in `server-only` modules |

## Checks

- [ ] Verify Next.js version in `package.json` via `context7` (`revalidateTag`, `after`, async `cookies()`/`params`).
- [ ] Every Server Action, Route Handler, and DAL function enforces authn, authz, and Zod validation.
- [ ] Server-only DB/secret modules import `'server-only'`; no `redirect()` trapped inside `try/catch`.
