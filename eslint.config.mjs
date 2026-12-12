/**
 * ESLint configuration for Fresh Picks.
 *
 * Uses eslint-config-next (bundled TypeScript ESLint, Next.js rules,
 * core-web-vitals rules, and the TypeScript parser) — this is the
 * standard Next.js ESLint setup.
 */

import nextConfig from "eslint-config-next";

export default [
  {
    ignores: [
      "node_modules/",
      ".next/",
      "public/",
      "legacy-fresh-picks/",
      ".agents/",
      "docs/",
    ],
  },
  ...nextConfig,
];
