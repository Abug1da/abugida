import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import abugida from "./eslint-plugin-abugida.mjs";

const NO_ADMIN_PLUGIN_PATHS = [
  {
    name: "better-auth/plugins",
    importNames: ["admin"],
    message: "Use user.additionalFields.role and `bun run admin:grant`, not Better Auth's admin plugin.",
  },
  {
    name: "better-auth/plugins/admin",
    message: "Use user.additionalFields.role and `bun run admin:grant`, not Better Auth's admin plugin.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    plugins: { abugida },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      eqeqeq: ["error", "always"],
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            { from: "package", name: ["test", "describe", "it", "suite"], package: "node:test" },
          ],
        },
      ],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  // Theme token enforcement: pages and components only use theme tokens, never literal colors or bg-highlight.
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "abugida/no-literal-colors": "error",
      "abugida/no-highlight-surface": "error",
    },
  },
  // Admin role is granted only by scripts/admin-grant.ts via src/lib/auth/admin-grant.ts; never use Better Auth's admin plugin.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/auth/admin-grant.ts", "src/**/*.test.ts"],
    rules: {
      "abugida/no-direct-role-mutation": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: NO_ADMIN_PLUGIN_PATHS,
        },
      ],
    },
  },
  // Every /admin page, layout, route, or server action must verify admin role on the server.
  {
    files: ["src/app/admin/**/{page,layout,route,actions}.{ts,tsx}"],
    rules: {
      "abugida/require-admin-guard": "error",
    },
  },
  // Rate limiting only covers /api/auth: pages and components must use authClient or getSession(), not getAuth().api.
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/app/api/auth/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...NO_ADMIN_PLUGIN_PATHS,
            {
              name: "@/lib/auth/server",
              importNames: ["getAuth"],
              message: "Use authClient (/api/auth) so rate limiting applies, or getSession() for server reads.",
            },
            {
              name: "@/lib/auth/config",
              message: "Do not call createAuth directly in app/components; use authClient or getSession().",
            },
          ],
        },
      ],
    },
  },
  // Pure Fidel engine/content/view/seed modules: no database, no React, no Next.js runtime.
  {
    files: [
      "src/lib/fidel/content.ts",
      "src/lib/fidel/engine.ts",
      "src/lib/fidel/steps.ts",
      "src/lib/fidel/view.ts",
      "src/lib/fidel/seed/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...NO_ADMIN_PLUGIN_PATHS,
            { name: "react", message: "Fidel engine/content/view modules must stay pure TypeScript (no React)." },
            { name: "react-dom", message: "Fidel engine/content/view modules must stay pure TypeScript (no React)." },
            { name: "postgres", message: "Fidel engine/content/view modules must stay pure TypeScript (no DB)." },
            { name: "server-only", message: "Fidel engine/content/view modules must stay pure TypeScript." },
          ],
          patterns: [
            { group: ["next", "next/*"], message: "Fidel engine/content/view modules must stay pure TypeScript (no Next.js)." },
            { group: ["drizzle-orm", "drizzle-orm/*"], message: "Fidel engine/content/view modules must stay pure TypeScript (no Drizzle)." },
            { group: ["@/db", "@/db/*", "**/db/*"], message: "Fidel engine/content/view modules must stay pure TypeScript (no DB)." },
          ],
        },
      ],
    },
  },
  // Better Auth config and its dependencies must stay free of `server-only` so `bun run auth:generate` CLI can load them.
  {
    files: [
      "src/lib/auth/config.ts",
      "src/lib/auth/consent.ts",
      "src/lib/auth/email-canonical.ts",
      "src/lib/auth/login-backoff.ts",
      "src/lib/auth/password-policy.ts",
      "src/lib/auth/password-rules.ts",
      "src/lib/email/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...NO_ADMIN_PLUGIN_PATHS,
            {
              name: "server-only",
              message: "Loaded by Better Auth CLI (better-auth.config.ts) outside Next.js; do not import server-only here.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["scripts/**/*.ts"],
    rules: {
      "no-console": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated or local-only:
    ".claude/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
