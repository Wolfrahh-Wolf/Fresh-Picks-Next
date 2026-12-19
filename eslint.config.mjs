/**
 * ESLint flat configuration for Fresh Picks.
 *
 * Uses eslint-config-next/core-web-vitals as the base config to get ESLint 10
 * compatibility patches for eslint-plugin-react, eslint-plugin-import, etc.
 * Custom TypeScript rules are layered on top.
 */

import nextConfig from "eslint-config-next/core-web-vitals";
import tseslint from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import pkg from "globals";
const { browser, node, commonjs } = pkg;

const eslintConfig = [
  {
    ignores: [
      "node_modules/",
      ".next/",
      "public/",
      "legacy-fresh-picks/",
      ".agents/",
      "docs/",
      "next-env.d.ts",
    ],
  },
  ...nextConfig,

  // TypeScript files: use @typescript-eslint parser and plugin
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint,
      parserOptions: {
        projectService: true,
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_+", varsIgnorePattern: "^_" },
      ],
    },
  },

  // Test files: ignore unused function arguments (common in mock pool functions)
  {
    files: ["tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { args: "none", varsIgnorePattern: "^_" }],
    },
  },
];

export default eslintConfig;
