import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { expectedColumnCounts, tableNames } from "../../src/db/schema";

describe("DB Schema", () => {
  it("has all 9 tables", () => {
    expect(tableNames).toHaveLength(9);
    expect(tableNames).toEqual([
      "users",
      "admins",
      "products",
      "free_items",
      "delivery_boys",
      "orders",
      "order_items",
      "cart_items",
      "otp_verifications",
    ]);
  });

  it("has expected column counts matching DB.md", () => {
    const schemaSource = readFileSync("src/db/schema.ts", "utf-8");

    // Split schema into table blocks by finding export const X = pgTable(...)
    const tableRegex = /export const (\w+) = pgTable\(\s*"([^"]+)"/g;
    const blocks: { name: string; sqlName: string; body: string }[] = [];
    let match;

    while ((match = tableRegex.exec(schemaSource)) !== null) {
      const varName = match[1];
      const sqlName = match[2];
      const startIdx = match.index;

      // Find the end: the closing )); of pgTable
      let depth = 0;
      let foundOpen = false;
      let endIdx = startIdx;
      for (let i = startIdx; i < schemaSource.length; i++) {
        if (schemaSource[i] === "(") { depth++; foundOpen = true; }
        if (schemaSource[i] === ")") {
          if (foundOpen && depth === 1) { endIdx = i + 1; break; }
          depth--;
        }
      }

      blocks.push({ name: varName, sqlName, body: schemaSource.substring(startIdx, endIdx) });
    }

    for (const [tableName, expectedCount] of Object.entries(expectedColumnCounts)) {
      const block = blocks.find((b) => b.sqlName === tableName);
      expect(block).toBeDefined();
      if (!block) continue;

      // Count column defs: word: Type(
      // Skip: table) =>, uniqueIndex(, index(, unique(, check(, foreignKey(
      const colMatches = block.body.matchAll(/(\w+):\s*(?!table)(?!uniqueIndex)(?!index)(?!unique)(?!check)(?!foreignKey)\w+\(/g);
      let count = 0;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for (const m of colMatches) {
        count++;
      }

      expect(count).toBe(expectedCount);
    }
  });

  it("users has 10 columns per DB.md", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    // user_id, username, password, full_name, email, phone, address, reset_token_hash, reset_token_expires, session_version
    expect(source).toContain("user_id");
    expect(source).toContain("username");
    expect(source).toContain("password");
    expect(source).toContain("full_name");
    expect(source).toContain("email");
    expect(source).toContain("phone");
    expect(source).toContain("address");
    expect(source).toContain("reset_token_hash");
    expect(source).toContain("reset_token_expires");
    expect(source).toContain("session_version");
    expect(source).toContain('varchar("user_id", { length: 20 })');
    expect(source).toContain('integer("session_version")');
  });

  it("products has numeric(12,2) for money columns", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    expect(source).toContain('decimal("price_per_1000g"');
    expect(source).toContain("{ precision: 12, scale: 2 }");
  });

  it("orders has soft delete columns", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    expect(source).toContain("deleted_at");
    expect(source).toContain("deleted_by");
  });

  it("otp_verifications has hash + salt fields", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    expect(source).toContain("otp_hash");
    expect(source).toContain("otp_salt");
  });

  it("has CHECK constraints on stock and qty columns", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    expect(source).toContain("stock_g_nonneg");
    expect(source).toContain("qty_g_positive");
  });

  it("users.email has a UNIQUE index (FU3 D7)", () => {
    const source = readFileSync("src/db/schema.ts", "utf-8");
    // FU3 D7: email-anchored flows (verify-otp lookup, password-reset/
    // request rows[0]) must never hit duplicate accounts — uniqueIndex,
    // not the old plain index. Migration 0001_warm_xavin applies it.
    expect(source).toContain('uniqueIndex("uq_users_email").on(table.email)');
    expect(source).not.toContain('index("ix_users_email")');
  });
});
