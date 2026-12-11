import nextJsPlugin from "@next/eslint-plugin-next";

/** @type {import("eslint").Linter.FlatConfig[]} */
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
  {
    plugins: {
      "@next/next": nextJsPlugin,
    },
    rules: {
      ...nextJsPlugin.configs.recommended.rules,
      ...nextJsPlugin.configs["core-web-vitals"].rules,
    },
  },
];
