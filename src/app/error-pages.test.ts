import assert from "node:assert/strict";
import fs from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { getErrorDigest } from "../lib/error-digest.ts";

interface ResolveContext {
  parentURL?: string;
}

interface ResolveResult {
  url: string;
  shortCircuit?: boolean;
}

interface LoadResult {
  format: string;
  source: string | ArrayBuffer | ArrayBufferView;
  shortCircuit?: boolean;
}

type RegisterHooksFn = (hooks: {
  resolve?: (
    specifier: string,
    context: ResolveContext,
    nextResolve: (specifier: string, context?: ResolveContext) => ResolveResult,
  ) => ResolveResult;
  load?: (
    url: string,
    context: Record<string, unknown>,
    nextLoad: (url: string, context?: Record<string, unknown>) => LoadResult,
  ) => LoadResult;
}) => void;

const registerHooks = (nodeModule as unknown as { registerHooks: RegisterHooksFn }).registerHooks;

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const SRC_ROOT = path.join(REPO_ROOT, "src");

const recordedButtonClicks = new Map<string, () => void>();

// Expose collector to the virtual jsx-runtime module below.
(globalThis as Record<string, unknown>).__abugidaRecordOnClick = (label: string, fn: () => void) => {
  recordedButtonClicks.set(label, fn);
};

function resolveLocalFile(basePath: string): string | null {
  const candidates = [
    basePath,
    `${basePath}.tsx`,
    `${basePath}.ts`,
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.ts"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

const VIRTUAL_JSX_URL = pathToFileURL(path.join(SRC_ROOT, "__virtual__/jsx-runtime.mjs")).href;
const VIRTUAL_FONT_URL = pathToFileURL(path.join(SRC_ROOT, "__virtual__/next-font-google.mjs")).href;
const VIRTUAL_LINK_URL = pathToFileURL(path.join(SRC_ROOT, "__virtual__/next-link.mjs")).href;
const VIRTUAL_IMAGE_URL = pathToFileURL(path.join(SRC_ROOT, "__virtual__/next-image.mjs")).href;
const VIRTUAL_CSS_URL = pathToFileURL(path.join(SRC_ROOT, "__virtual__/empty.css.mjs")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "virtual-test-jsx/jsx-runtime") {
      return { url: VIRTUAL_JSX_URL, shortCircuit: true };
    }
    if (specifier === "next/font/google") {
      return { url: VIRTUAL_FONT_URL, shortCircuit: true };
    }
      if (specifier === "next/link") {
      return { url: VIRTUAL_LINK_URL, shortCircuit: true };
    }
    if (specifier === "next/image") {
      return { url: VIRTUAL_IMAGE_URL, shortCircuit: true };
    }
    if (specifier.endsWith(".css")) {
      return { url: VIRTUAL_CSS_URL, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const target = resolveLocalFile(path.join(SRC_ROOT, specifier.slice(2)));
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const target = resolveLocalFile(path.resolve(parentDir, specifier));
      if (target) return { url: pathToFileURL(target).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === VIRTUAL_JSX_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          import { Fragment, jsx as realJsx, jsxs as realJsxs } from "react/jsx-runtime";
          function wrap(fn) {
            return (type, props, key) => {
              if (props && typeof props.onClick === "function" && typeof props.children === "string") {
                globalThis.__abugidaRecordOnClick(props.children, props.onClick);
              }
              return fn(type, props, key);
            };
          }
          export { Fragment };
          export const jsx = wrap(realJsx);
          export const jsxs = wrap(realJsxs);
        `,
      };
    }
    if (url === VIRTUAL_FONT_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          const font = (opts) => ({ variable: opts?.variable ?? "--font-mock" });
          export const Hanken_Grotesk = font;
          export const Yeseva_One = font;
          export const Noto_Sans_Ethiopic = font;
          export const Noto_Serif_Ethiopic = font;
        `,
      };
    }
    if (url === VIRTUAL_LINK_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          import React from "react";
          export default function Link({ href, children, ...rest }) {
            return React.createElement("a", { href: typeof href === "string" ? href : String(href), ...rest }, children);
          }
        `,
      };
    }
      if (url === VIRTUAL_IMAGE_URL) {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          import React from "react";
          export default function Image(props) {
            return React.createElement("img", props);
          }
        `,
      };
    }
    if (url === VIRTUAL_CSS_URL) {
      return { format: "module", shortCircuit: true, source: "export {};" };
    }
    if (url.startsWith("file:") && url.endsWith(".tsx")) {
      const filePath = fileURLToPath(url);
      const source = fs.readFileSync(filePath, "utf8");
      const transpiled = ts.transpileModule(source, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "virtual-test-jsx",
        },
      });
      return { format: "module", shortCircuit: true, source: transpiled.outputText };
    }
    return nextLoad(url, context);
  },
});

const { default: NotFound, metadata: notFoundMetadata } = await import("./not-found.tsx");
const { default: ErrorPage } = await import("./error.tsx");
const { default: GlobalError } = await import("./global-error.tsx");

function renderWithHandlers(element: React.ReactElement) {
  recordedButtonClicks.clear();
  const html = renderToStaticMarkup(element);
  return { html, buttonClicks: new Map(recordedButtonClicks) };
}

test("getErrorDigest: returns trimmed non-empty digest and ignores non-string or missing values", () => {
  const withDigest = Object.assign(new Error("secret database error"), { digest: "  err_abc123  " });
  assert.equal(getErrorDigest(withDigest), "err_abc123");

  assert.equal(getErrorDigest(new Error("secret without digest")), null);
  assert.equal(getErrorDigest({ digest: "   " }), null);
  assert.equal(getErrorDigest({ digest: 12345 }), null);
  assert.equal(getErrorDigest("raw thrown string"), null);
  assert.equal(getErrorDigest(null), null);
  assert.equal(getErrorDigest(undefined), null);
});

test("not-found.tsx: renders branded 404 with metadata and links home and to lessons", () => {
  assert.equal(notFoundMetadata.title, "Page not found");

  const { html } = renderWithHandlers(React.createElement(NotFound));
  assert.match(html, /<main\b/);
  assert.match(html, />404</);
  assert.match(html, /<h1[^>]*>Page not found<\/h1>/);
  assert.match(html, /<a[^>]*href="\/"[^>]*>Go home<\/a>/);
  assert.match(html, /<a[^>]*href="\/lessons"[^>]*>Go to lessons<\/a>/);
});

test("error.tsx: renders retry button and navigation links without leaking error message or stack", () => {
  const secretMessage = "postgres://user:pass@db.internal:5432/prod relation missing";
  const err = Object.assign(new Error(secretMessage), {
    stack: "Error: secret\n    at loadLesson (/app/src/lib/fidel/data.ts:42:11)",
  });

  let resetCalls = 0;
  const { html, buttonClicks } = renderWithHandlers(
    React.createElement(ErrorPage, {
      error: err,
      reset: () => {
        resetCalls++;
      },
    }),
  );

  assert.match(html, /<main\b/);
  assert.match(html, /<button[^>]*type="button"[^>]*>Try again<\/button>/);
  assert.match(html, /<a[^>]*href="\/"[^>]*>Go home<\/a>/);
  assert.match(html, /<a[^>]*href="\/lessons"[^>]*>Go to lessons<\/a>/);
  assert.doesNotMatch(html, /postgres:\/\//);
  assert.doesNotMatch(html, /relation missing/);
  assert.doesNotMatch(html, /loadLesson/);
  assert.doesNotMatch(html, /Reference:/);

  const tryAgain = buttonClicks.get("Try again");
  assert.ok(tryAgain, "expected Try again button onClick handler");
  tryAgain();
  assert.equal(resetCalls, 1);
});

test("error.tsx: prefers Next.js retry prop when provided and shows only error digest", () => {
  const err = Object.assign(new Error("SENSITIVE_CLIENT_MESSAGE"), { digest: "NEXT_DIGEST_98765" });

  let resetCalls = 0;
  let retryCalls = 0;
  const { html, buttonClicks } = renderWithHandlers(
    React.createElement(ErrorPage, {
      error: err,
      reset: () => {
        resetCalls++;
      },
      retry: () => {
        retryCalls++;
      },
    }),
  );

  assert.match(html, /Reference:/);
  assert.match(html, /NEXT_DIGEST_98765/);
  assert.doesNotMatch(html, /SENSITIVE_CLIENT_MESSAGE/);

  const tryAgain = buttonClicks.get("Try again");
  assert.ok(tryAgain, "expected Try again button onClick handler");
  tryAgain();
  assert.equal(retryCalls, 1);
  assert.equal(resetCalls, 0);
});

test("error.tsx: handles non-Error thrown values safely without leaking them", () => {
  const { html } = renderWithHandlers(
    React.createElement(ErrorPage, {
      error: "LEAKED_RAW_STRING_TOKEN",
      reset: () => {},
    }),
  );

  assert.doesNotMatch(html, /LEAKED_RAW_STRING_TOKEN/);
  assert.doesNotMatch(html, /Reference:/);
});

test("global-error.tsx: renders html/body shell, branded header/footer, retry button, digest, and no error message", () => {
  const err = Object.assign(new Error("ROOT_LAYOUT_INTERNAL_SECRET"), { digest: "GLOBAL_DIGEST_42" });

  let resetCalls = 0;
  const { html, buttonClicks } = renderWithHandlers(
    React.createElement(GlobalError, {
      error: err,
      reset: () => {
        resetCalls++;
      },
    }),
  );

  assert.match(html, /^<html lang="en"/);
  assert.match(html, /<body\b/);
  assert.match(html, /<title>Something went wrong · Abugida<\/title>/);
  assert.match(html, /<header\b/);
  assert.match(html, /Abugida/);
  assert.match(html, /አቡጊዳ/);
  assert.match(html, /<footer\b/);
  assert.match(html, /<button[^>]*type="button"[^>]*>Try again<\/button>/);
  assert.match(html, /<a[^>]*href="\/"[^>]*>Go home<\/a>/);
  assert.match(html, /<a[^>]*href="\/lessons"[^>]*>Go to lessons<\/a>/);
  assert.match(html, /GLOBAL_DIGEST_42/);
  assert.doesNotMatch(html, /ROOT_LAYOUT_INTERNAL_SECRET/);

  const tryAgain = buttonClicks.get("Try again");
  assert.ok(tryAgain, "expected Try again button onClick handler");
  tryAgain();
  assert.equal(resetCalls, 1);
});
