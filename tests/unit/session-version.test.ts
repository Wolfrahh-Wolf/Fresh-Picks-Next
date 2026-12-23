/**
 * Unit tests for src/lib/session-version.ts (FU3 commit 2a)
 *
 * Covers the § B2 cache contract:
 * - Key schema `sess:ver:<table>:<subject_id>` (users + admins)
 * - HIT → verdict from cache, NO DB read, NO refill
 * - MISS → DB read + best-effort SETEX(60s) + verdict
 * - GET failure → fail-open DB read + log (never throws → no 503)
 * - Corrupt cache value → DB read + overwrite refill
 * - SET failure → noop (logged), verdict still returned
 * - Missing subject row → never current, no refill
 * - DEL hook → exact key; DEL failure → noop (logged), never throws
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mock state (hoisted so vi.mock factories can close over it) ───────────

const redisState = vi.hoisted(() => ({
  get: vi.fn(),
  setex: vi.fn(),
  del: vi.fn(),
  ensureConnected: vi.fn(),
}));

const dbState = vi.hoisted(() => ({
  queries: [] as string[],
  rows: [] as Array<{ session_version: number }>,
}));

vi.mock("@/lib/redis", () => ({
  ensureConnected: redisState.ensureConnected,
  default: {
    get: redisState.get,
    setex: redisState.setex,
    del: redisState.del,
  },
}));

vi.mock("@/db", () => ({
  default: Object.assign(
    async function pool(strings: TemplateStringsArray, ..._vals: unknown[]) {
      dbState.queries.push(strings[0] ?? "");
      return dbState.rows;
    },
    { begin: vi.fn(), on: vi.fn(), end: vi.fn() }
  ),
}));

import {
  isSessionVersionCurrent,
  isSessionPayloadCurrent,
  delSessionVersionKey,
  sessionVersionKey,
  SESSION_VERSION_TTL_SECONDS,
} from "@/lib/session-version";

// ── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  redisState.get.mockReset();
  redisState.get.mockResolvedValue(null);
  redisState.setex.mockReset();
  redisState.setex.mockResolvedValue("OK");
  redisState.del.mockReset();
  redisState.del.mockResolvedValue(1);
  redisState.ensureConnected.mockReset();
  redisState.ensureConnected.mockResolvedValue(undefined);
  dbState.queries = [];
  dbState.rows = [];
});

// ── Tests ──────────────────────────────────────────────────────────────────

describe("sessionVersionKey", () => {
  it("builds the exact sess:ver:<table>:<subject_id> schema", () => {
    expect(sessionVersionKey("users", "U0001")).toBe("sess:ver:users:U0001");
    expect(sessionVersionKey("admins", "A0001")).toBe("sess:ver:admins:A0001");
  });
});

describe("isSessionVersionCurrent — cache HIT", () => {
  it("returns the verdict from the cached value without touching the DB", async () => {
    redisState.get.mockResolvedValue("3");

    expect(await isSessionVersionCurrent("users", "U0001", 3)).toBe(true);
    expect(await isSessionVersionCurrent("users", "U0001", 4)).toBe(false);

    expect(dbState.queries).toHaveLength(0);
    expect(redisState.setex).not.toHaveBeenCalled();
  });

  it("reads the exact key for the table + subject", async () => {
    redisState.get.mockResolvedValue("7");

    await isSessionVersionCurrent("admins", "A0001", 7);

    expect(redisState.get).toHaveBeenCalledWith("sess:ver:admins:A0001");
  });
});

describe("isSessionVersionCurrent — cache MISS", () => {
  it("reads the DB, refills with SETEX 60s, and compares", async () => {
    redisState.get.mockResolvedValue(null);
    dbState.rows = [{ session_version: 5 }];

    expect(await isSessionVersionCurrent("users", "U0001", 5)).toBe(true);
    expect(await isSessionVersionCurrent("users", "U0001", 6)).toBe(false);

    expect(dbState.queries.join(" ")).toContain("FROM users");
    expect(redisState.setex).toHaveBeenCalledWith(
      "sess:ver:users:U0001",
      60,
      "5"
    );
    expect(SESSION_VERSION_TTL_SECONDS).toBe(60);
  });

  it("queries the admins table for admin subjects", async () => {
    redisState.get.mockResolvedValue(null);
    dbState.rows = [{ session_version: 2 }];

    expect(await isSessionVersionCurrent("admins", "A0001", 2)).toBe(true);

    expect(dbState.queries.join(" ")).toContain("FROM admins");
    expect(redisState.setex).toHaveBeenCalledWith(
      "sess:ver:admins:A0001",
      60,
      "2"
    );
  });
});

describe("isSessionVersionCurrent — Redis failure (fail-open, ADR-0004:28)", () => {
  it("GET failure: degrades to the DB read and never throws (no 503)", async () => {
    redisState.get.mockRejectedValue(new Error("ECONNREFUSED"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbState.rows = [{ session_version: 9 }];

    await expect(
      isSessionVersionCurrent("users", "U0001", 9)
    ).resolves.toBe(true);

    expect(dbState.queries.join(" ")).toContain("FROM users");
    // Best-effort refill still attempted after the DB read.
    expect(redisState.setex).toHaveBeenCalledWith(
      "sess:ver:users:U0001",
      60,
      "9"
    );
    errSpy.mockRestore();
  });

  it("corrupt cached value: falls through to the DB and overwrites on refill", async () => {
    redisState.get.mockResolvedValue("not-a-number");
    dbState.rows = [{ session_version: 1 }];

    expect(await isSessionVersionCurrent("users", "U0001", 1)).toBe(true);

    expect(redisState.setex).toHaveBeenCalledWith(
      "sess:ver:users:U0001",
      60,
      "1"
    );
  });

  it("SET failure: noop (logged) and the verdict is still returned", async () => {
    redisState.get.mockResolvedValue(null);
    redisState.setex.mockRejectedValue(new Error("write failed"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbState.rows = [{ session_version: 4 }];

    await expect(
      isSessionVersionCurrent("users", "U0001", 4)
    ).resolves.toBe(true);

    errSpy.mockRestore();
  });
});

describe("isSessionVersionCurrent — missing subject", () => {
  it("returns false when the subject row is gone, with no refill", async () => {
    redisState.get.mockResolvedValue(null);
    dbState.rows = [];

    expect(await isSessionVersionCurrent("users", "U9999", 0)).toBe(false);

    expect(redisState.setex).not.toHaveBeenCalled();
  });
});

describe("delSessionVersionKey — mandatory bump hook", () => {
  it("DELs the exact key", async () => {
    await delSessionVersionKey("users", "U0001");

    expect(redisState.del).toHaveBeenCalledWith("sess:ver:users:U0001");
  });

  it("DEL failure: noop (logged), never throws", async () => {
    redisState.del.mockRejectedValue(new Error("ECONNREFUSED"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      delSessionVersionKey("admins", "A0001")
    ).resolves.toBeUndefined();

    errSpy.mockRestore();
  });
});

// ── FU3 commit 2b: payload-shaped wrapper ──────────────────────────────────

describe("isSessionPayloadCurrent — role→table mapping", () => {
  const basePayload = {
    subject_id: "U0001",
    role: "user" as const,
    session_version: 5,
    exp: "2099-01-01T00:00:00.000Z",
  };

  it("maps role \"user\" to the users table and its cache key", async () => {
    redisState.get.mockResolvedValue("5");

    expect(await isSessionPayloadCurrent(basePayload)).toBe(true);

    expect(redisState.get).toHaveBeenCalledWith("sess:ver:users:U0001");
    expect(dbState.queries).toHaveLength(0);
  });

  it("maps role \"admin\" to the admins table and its cache key", async () => {
    redisState.get.mockResolvedValue("7");

    expect(
      await isSessionPayloadCurrent({
        ...basePayload,
        subject_id: "A0001",
        role: "admin",
        session_version: 7,
      })
    ).toBe(true);

    expect(redisState.get).toHaveBeenCalledWith("sess:ver:admins:A0001");
    expect(dbState.queries).toHaveLength(0);
  });

  it("propagates a stale verdict (cookie version ≠ cached version)", async () => {
    redisState.get.mockResolvedValue("9");

    expect(await isSessionPayloadCurrent(basePayload)).toBe(false);
  });
});
