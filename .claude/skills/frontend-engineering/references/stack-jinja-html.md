# Stack: Jinja2 and Server-Rendered HTML

Rules for Jinja2 (3.x) templates rendered by Flask or FastAPI/Starlette, plain HTML/CSS/JS, and HTMX-style partials (the project's lockfile wins on versions).

## Rules & Decisions

### Escaping and injection
- Flask autoescapes only `.html`, `.htm`, `.xml`, `.xhtml`, `.svg` templates. A raw `jinja2.Environment()` defaults to `autoescape=False`; set `autoescape=select_autoescape()` or `True` explicitly. Verify framework defaults for the locked version.
- Never apply `|safe` or `Markup()` to request- or database-derived text. Sanitize with an allowlist library (for example `nh3`) first, and mark safe in one named helper, not inline.
- Autoescaping covers HTML text and quoted attributes only. Quote every attribute (`class="{{ c }}"`), validate URL schemes before `href`/`src` (`javascript:` passes escaping), and never put variables inside `<script>`, `<style>`, or `on*=` handlers.
- Pass data to JS with `|tojson`: `<script type="application/json" id="boot">{{ data|tojson }}</script>`, then `JSON.parse(el.textContent)`. In attributes use single-quoted values with `|tojson`.
- Server-side template injection: never call `render_template_string()` or `Template()` with user input, and never build template names from input. If end users author templates, use `jinja2.sandbox.SandboxedEnvironment`.
- Inline scripts need a CSP nonce from a context processor (`csp_nonce`); do not weaken CSP with `unsafe-inline`.

### Structure
| Need | Use | Rule |
|---|---|---|
| Shared page shell | `{% extends "base.html" %}` | Must be the first tag; define `{% block head %}`, `content`, `scripts` in the base |
| Extend a parent block | `{{ super() }}` | Else the override replaces the parent content |
| Repeated markup with args | `{% macro card(item) %}` in `components/*.html` | Import with `{% from "components/card.html" import card %}` |
| Static fragment | `{% include "partials/nav.html" %}` | Included templates see the current context |
| Variable in a loop reused after it | `{% set ns = namespace(total=0) %}` | `{% set %}` inside `for` does not leak out |

- Imported macros do not see the caller's context unless imported `with context`; pass what they need as arguments.
- A `{% block %}` inside a `for` loop cannot read the loop variable unless declared `{% block x scoped %}`.
- Set `trim_blocks=True`, `lstrip_blocks=True` on the environment; use `{%- -%}` only where whitespace is semantic (inline text).
- Use `StrictUndefined` in development and test so a typo fails instead of rendering empty. Keep the production setting a documented choice.

### Logic placement
- Templates render; routes and services compute. Pass prepared view-models (flat dicts or dataclasses), not ORM sessions or lazy relationships. Lazy loads inside a loop are an N+1 hidden in the template.
- Limit template logic to conditionals, loops, and formatting filters. Register custom filters for dates, money, and pluralization once; never format inline per template.
- Build links with `url_for(...)` and static assets with a versioned or hashed URL so caches invalidate on deploy.

### Forms and mutations
- Every state-changing form carries a CSRF token (`{{ csrf_token() }}` with Flask-WTF, or an equivalent hidden field); verify the exact mechanism for the locked version.
- POST success returns `303` redirect to a GET (Post/Redirect/Get). Validation failure re-renders the same template with errors, preserved input, and status `400`/`422`, never `200`.
- Field errors render next to the input with `aria-describedby`; a summary at the top is optional, not a substitute. Generate unique ids in loops: `id="qty-{{ loop.index }}"`.
- File inputs need `enctype="multipart/form-data"`, and the template shows size and type limits that match the server.

### HTMX-style partials
| Case | Rule |
|---|---|
| Same URL returns a full page or a fragment | Branch on the `HX-Request` header and add `Vary: HX-Request` to the response |
| Validation errors (4xx) | htmx does not swap 4xx/5xx by default; configure response handling or return `200` with the error fragment (verify for the locked htmx 1.x/2.x) |
| Fragment swaps | Return a stable container with a fixed `id` so focus and `aria-live` regions survive the swap |
| After swap | Move focus deliberately (`hx-on::after-swap`) when the user's context changes |

- Progressive enhancement: a form must work as a plain POST with JavaScript disabled; HTMX only upgrades it.

### Internationalization and dates
- Use `jinja2.ext.i18n` with `{% trans %}` blocks; never concatenate translated fragments (word order differs), pass variables into one `{% trans name=user.name %}` block.
- Store timestamps in UTC and format in a filter using the viewer's locale and time zone. Emit `<time datetime="2026-11-30T09:00:00Z">` so the machine value stays exact.
- Declare `<html lang="...">` from the active locale; mark inline foreign phrases with their own `lang`.

## Patterns & Pitfalls

```jinja
{# Bad: unescaped user text, unquoted attribute, user-controlled URL scheme #}
<a href={{ profile.website }} title={{ profile.name }}>{{ profile.bio|safe }}</a>

{# Good: escaped, quoted, scheme validated in the route (profile.safe_website is http/https only) #}
<a href="{{ profile.safe_website }}" title="{{ profile.name }}">{{ profile.bio }}</a>
```

```jinja
{# Bad: total resets after the loop #}
{% set total = 0 %}{% for i in items %}{% set total = total + i.price %}{% endfor %}{{ total }}
{# Good #}
{% set ns = namespace(total=0) %}{% for i in items %}{% set ns.total = ns.total + i.price %}{% endfor %}{{ ns.total }}
```

| Pitfall | Effect | Fix |
|---|---|---|
| `\|safe` on a "trusted" DB field | Stored XSS | Sanitize on write or render, then mark safe in one helper |
| Dict/attribute lookup on missing key with default `Undefined` | Blank output hides bugs | `StrictUndefined` in dev/test; `\|default` only where intended |
| Business rules in `{% if %}` chains | Duplicated, untested logic | Compute a flag in the route or service |
| Full-page HTML cached for an HTMX fragment URL | Wrong content shown | `Vary: HX-Request` or separate URLs |
| Inline `<style>` and `onclick=` | Blocked by strict CSP, hard to reuse | External CSS, `addEventListener`, nonce for unavoidable inline |

## Checks

- [ ] Autoescape is on for every template type; no `|safe`, `render_template_string`, or `Template(...)` on request data.
- [ ] POST forms have CSRF tokens, Post/Redirect/Get, and re-render with preserved input and an error status.
- [ ] No ORM lazy loads or queries inside template loops; macros receive explicit arguments.
- [ ] HTMX responses set `Vary: HX-Request` where one URL serves two shapes; forms still work without JavaScript.
