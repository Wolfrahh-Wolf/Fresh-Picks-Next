/**
 * ESLint flat configuration for Fresh Picks.
 *
 * Replaces eslint-config-next (which depends on @rushstack/eslint-patch,
 * incompatible with ESLint 9 flat config) with direct plugin usage.
 */

import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import importPlugin from "eslint-plugin-import";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactPlugin from "eslint-plugin-react";
import reactHooksPlugin from "eslint-plugin-react-hooks";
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

  // Base JS recommended rules
  js.configs.recommended,

  // React + React Hooks recommended rules
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: {
      react: reactPlugin,
      "react-hooks": reactHooksPlugin,
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactHooksPlugin.configs.recommended.rules,
    },
    settings: {
      react: {
        version: "detect",
      },
    },
  },

  // JSX-a11y recommended rules with Next.js overrides
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: {
      "jsx-a11y": jsxA11y,
    },
    rules: {
      ...jsxA11y.configs.recommended.rules,
      "jsx-a11y/alt-text": [
        "warn",
        { elements: ["img"], img: ["Image"] },
      ],
      "jsx-a11y/aria-props": "warn",
      "jsx-a11y/aria-proptypes": "warn",
      "jsx-a11y/aria-unsupported-elements": "warn",
      "jsx-a11y/role-has-required-aria-props": "warn",
      "jsx-a11y/role-supports-aria-props": "warn",
    },
  },

  // Import rules (Next.js convention)
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: {
      import: importPlugin,
    },
    rules: {
      "import/no-anonymous-default-export": "warn",
    },
    settings: {
      "import/parsers": {
        "@typescript-eslint/parser": [".ts", ".mts", ".cts", ".tsx", ".d.ts"],
      },
      "import/resolver": {
        node: { extensions: [".js", ".jsx", ".ts", ".tsx"] },
        typescript: { alwaysTryTypes: true },
      },
    },
  },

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
    },
  },

  // Next.js plugin rules
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: {
      "@next/next": nextPlugin,
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      // Next.js convention: suppress React default export warnings
      "react/no-unknown-property": "off",
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "react/jsx-no-target-blank": "off",
    },
  },

  // Environment globals (browser + Node.js)
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    languageOptions: {
      globals: {
        ...browser,
        ...node,
        ...commonjs,
        JSX: "readonly",
        React: "readonly",
      },
    },
  },
];

export default eslintConfig;
