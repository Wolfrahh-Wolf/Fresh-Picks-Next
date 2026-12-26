---
name: mcp-builder
description: "Use when designing, building, or evaluating Model Context Protocol (MCP) servers in Python (FastMCP) or TypeScript (MCP SDK)."
---

# MCP Server Builder

Guides building, structuring, securing, and evaluating Model Context Protocol (MCP) servers in Python (FastMCP) or Node/TypeScript (MCP SDK).

## When to use

- Creating an MCP server to expose external APIs, local tools, or structured resources to LLM agents.
- Writing MCP evaluation harnesses using bundled `scripts/evaluation.py` and `scripts/connections.py`.

## Do not use for

- Standard REST/GraphQL API design without MCP: load `api-engineering`.
- General backend services: load `backend-engineering`.

## References

Open only what the task needs.

| Read | When |
|---|---|
| [references/mcp-builder-guide.md](references/mcp-builder-guide.md) | End-to-end 4-phase workflow (Research, Implement, Review, Evaluate) |
| [references/mcp-best-practices.md](references/mcp-best-practices.md) | Naming, tool design, pagination, errors, and transport rules |
| [references/python-mcp-server.md](references/python-mcp-server.md) | Python FastMCP implementation guide |
| [references/node-mcp-server.md](references/node-mcp-server.md) | Node/TypeScript MCP SDK implementation guide |
| [references/node-mcp-server-v2.md](references/node-mcp-server-v2.md) | Node/TypeScript MCP SDK v2 implementation guide |
| [references/evaluation.md](references/evaluation.md) | Writing and running MCP tool evaluation suites (`scripts/`) |

## Standards

- Follow the phased workflow and tool-design rules in `mcp-builder/mcp-builder-guide.md` and `mcp-builder/mcp-best-practices.md`.
- Validate all inputs with strict schemas (Pydantic/Zod), return actionable error messages, and never expose secrets or destructive defaults.

## Verification

- [ ] MCP server builds, registers tools cleanly, and handles invalid inputs safely.
- [ ] Evaluation harness passes against realistic read-only/task questions.
