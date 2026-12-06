import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

// Next.js 16 writes and restores this exact managed block in root AGENTS.md during `next dev`.
const NEXTJS_START_MARKER = "<!-- BEGIN:nextjs-agent-rules -->";
const NEXTJS_END_MARKER = "<!-- END:nextjs-agent-rules -->";
const EXPECTED_NEXTJS_AGENTS_BLOCK = `${NEXTJS_START_MARKER}

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in \`node_modules/next/dist/docs/\` (resolved from this file's directory; in monorepos the \`next\` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by \`next dev\` — verify at \`node_modules/next/dist/server/lib/generate-agent-files.js\`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

${NEXTJS_END_MARKER}`;

function isValidRootAgentsMd(text: string): boolean {
  return text.replace(/\r\n/g, "\n").trim() === EXPECTED_NEXTJS_AGENTS_BLOCK;
}

const CAPS = {
  agentsMd: { maxBytes: 900, maxLines: 12 },
  docsPerFile: { maxBytes: 2_500, maxLines: 45 },
  docsTotalBytes: 4_000,
  prTemplate: { maxBytes: 500, maxLines: 15 },
} as const;

const FORBIDDEN_PATTERNS: Array<{ label: string; test: (relPath: string) => boolean }> = [
  { label: "CLAUDE.md", test: (p) => /(?:^|\/)CLAUDE(?:\.local)?\.md$/i.test(p) },
  { label: "GEMINI.md", test: (p) => /(?:^|\/)GEMINI\.md$/i.test(p) },
  { label: "nested AGENTS.md", test: (p) => /\/AGENTS\.md$/i.test(p) },
  { label: "Cursor rules", test: (p) => p === ".cursorrules" || p.startsWith(".cursor/rules/") },
  { label: ".claude/ agent files", test: (p) => p.startsWith(".claude/") },
  { label: ".agents/ or .agent/ files", test: (p) => p.startsWith(".agents/") || p.startsWith(".agent/") },
  { label: "SKILL.md files", test: (p) => /(?:^|\/)SKILL\.md$/i.test(p) },
  {
    label: "Copilot instructions",
    test: (p) => p === ".github/copilot-instructions.md" || p.startsWith(".github/instructions/"),
  },
  {
    label: "generic agent instruction files",
    test: (p) => /(?:^|\/)(?:\.windsurfrules|\.clinerules|CONVENTIONS\.md|AI\.md)$/i.test(p),
  },
];

function listRepoFiles(repoRoot = REPO_ROOT): string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return out
    .split("\0")
    .filter((filePath) => filePath.length > 0 && fs.existsSync(path.join(repoRoot, filePath)));
}

function lineCount(text: string): number {
  if (text.length === 0) return 0;
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

test("agent-docs guard: no unstructured agent instruction files exist", () => {
  const files = listRepoFiles();
  const violations: string[] = [];

  for (const rel of files) {
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.test(rel)) {
        violations.push(`${rel} (forbidden: ${rule.label}; convert rules to lint/types/tests instead)`);
      }
    }
  }

  assert.deepEqual(violations, [], `Found forbidden agent instruction files:\n${violations.join("\n")}`);
});

test("agent-docs guard: root AGENTS.md contains only the Next.js managed block within cap", () => {
  const agentsPath = path.join(REPO_ROOT, "AGENTS.md");
  if (!fs.existsSync(agentsPath)) return;

  const buf = fs.readFileSync(agentsPath);
  const text = buf.toString("utf8");
  const lines = lineCount(text);

  assert.ok(
    buf.byteLength <= CAPS.agentsMd.maxBytes,
    `AGENTS.md is ${buf.byteLength} bytes (cap: ${CAPS.agentsMd.maxBytes})`,
  );
  assert.ok(lines <= CAPS.agentsMd.maxLines, `AGENTS.md is ${lines} lines (cap: ${CAPS.agentsMd.maxLines})`);

  assert.equal(
    isValidRootAgentsMd(text),
    true,
    "AGENTS.md must match only the unmodified Next.js managed block; encode project rules as lint/types/tests instead.",
  );
});

test("agent-docs guard: docs/**/*.md stays within per-file and total caps", () => {
  const docFiles = listRepoFiles().filter((p) => p.startsWith("docs/") && p.endsWith(".md"));
  let totalBytes = 0;

  for (const rel of docFiles) {
    const buf = fs.readFileSync(path.join(REPO_ROOT, rel));
    const lines = lineCount(buf.toString("utf8"));
    totalBytes += buf.byteLength;

    assert.ok(
      buf.byteLength <= CAPS.docsPerFile.maxBytes,
      `${rel} is ${buf.byteLength} bytes (cap: ${CAPS.docsPerFile.maxBytes}). Convert enforceable rules to code/lint/tests.`,
    );
    assert.ok(
      lines <= CAPS.docsPerFile.maxLines,
      `${rel} is ${lines} lines (cap: ${CAPS.docsPerFile.maxLines}). Keep only irreducible unbuilt scope or decisions.`,
    );
  }

  assert.ok(
    totalBytes <= CAPS.docsTotalBytes,
    `Total docs/**/*.md size is ${totalBytes} bytes (cap: ${CAPS.docsTotalBytes}).`,
  );
});

test("agent-docs guard: PR template stays concise", () => {
  const prTemplatePath = path.join(REPO_ROOT, ".github/pull_request_template.md");
  if (!fs.existsSync(prTemplatePath)) return;

  const buf = fs.readFileSync(prTemplatePath);
  const lines = lineCount(buf.toString("utf8"));

  assert.ok(
    buf.byteLength <= CAPS.prTemplate.maxBytes,
    `.github/pull_request_template.md is ${buf.byteLength} bytes (cap: ${CAPS.prTemplate.maxBytes})`,
  );
  assert.ok(
    lines <= CAPS.prTemplate.maxLines,
    `.github/pull_request_template.md is ${lines} lines (cap: ${CAPS.prTemplate.maxLines})`,
  );
});

test("agent-docs guard: pattern matcher flags agent instruction files and ignores human-facing docs", () => {
  const isForbidden = (p: string) => FORBIDDEN_PATTERNS.some((rule) => rule.test(p));

  for (const blocked of [
    "CLAUDE.md",
    "src/CLAUDE.md",
    "CLAUDE.local.md",
    "GEMINI.md",
    "packages/app/AGENTS.md",
    ".cursorrules",
    ".cursor/rules/style.mdc",
    ".claude/commands/review.md",
    ".agents/skills/deploy/SKILL.md",
    ".github/copilot-instructions.md",
    ".github/instructions/ts.instructions.md",
    "CONVENTIONS.md",
  ]) {
    assert.equal(isForbidden(blocked), true, `expected ${blocked} to be flagged`);
  }

  for (const allowed of ["README.md", "AGENTS.md", "docs/plans/fidel-v1.md", ".github/pull_request_template.md"]) {
    assert.equal(isForbidden(allowed), false, `expected ${allowed} not to be flagged as forbidden`);
  }
});

test("agent-docs guard: listRepoFiles preserves non-ASCII and whitespace paths with NUL-delimited git output", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abugida-agent-docs-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: tmpDir });
    execFileSync("git", ["config", "core.quotepath", "true"], { cwd: tmpDir });
    const emptyExcludes = path.join(tmpDir, ".git", "empty-excludes");
    fs.writeFileSync(emptyExcludes, "", "utf8");
    execFileSync("git", ["config", "core.excludesFile", emptyExcludes], { cwd: tmpDir });

    const nonAsciiDoc = "docs/ፊደል.md";
    const nonAsciiForbidden = "src/ፊደል/AGENTS.md";
    const spacedDoc = "docs/ leading-space.md";
    const ordinaryDoc = "docs/notes.md";

    for (const rel of [nonAsciiDoc, nonAsciiForbidden, spacedDoc, ordinaryDoc]) {
      const fullPath = path.join(tmpDir, rel);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, "# test\n", "utf8");
    }

    // Track two of them so both --cached and --others paths are exercised.
    execFileSync("git", ["add", nonAsciiDoc, ordinaryDoc], { cwd: tmpDir });

    const files = listRepoFiles(tmpDir);
    assert.ok(files.includes(nonAsciiDoc), `expected ${nonAsciiDoc} in ${JSON.stringify(files)}`);
    assert.ok(files.includes(nonAsciiForbidden), `expected ${nonAsciiForbidden} in ${JSON.stringify(files)}`);
    assert.ok(files.includes(spacedDoc), `expected ${spacedDoc} in ${JSON.stringify(files)}`);
    assert.ok(files.includes(ordinaryDoc), `expected ${ordinaryDoc} in ${JSON.stringify(files)}`);

    assert.equal(
      FORBIDDEN_PATTERNS.some((rule) => rule.test(nonAsciiForbidden)),
      true,
      `expected ${nonAsciiForbidden} to be flagged as forbidden`,
    );
    assert.equal(
      FORBIDDEN_PATTERNS.some((rule) => rule.test(nonAsciiDoc)),
      false,
      `expected ${nonAsciiDoc} not to be flagged as forbidden`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("agent-docs guard: rejects custom instructions inserted inside or outside AGENTS.md managed markers", () => {
  assert.equal(isValidRootAgentsMd(`${EXPECTED_NEXTJS_AGENTS_BLOCK}\n`), true);
  assert.equal(isValidRootAgentsMd(EXPECTED_NEXTJS_AGENTS_BLOCK.replace(/\n/g, "\r\n")), true);

  const injectedInside = EXPECTED_NEXTJS_AGENTS_BLOCK.replace(
    NEXTJS_END_MARKER,
    `Always use tabs.\n\n${NEXTJS_END_MARKER}`,
  );
  assert.equal(isValidRootAgentsMd(injectedInside), false);

  const injectedOutside = `${EXPECTED_NEXTJS_AGENTS_BLOCK}\n\nAlways use tabs.\n`;
  assert.equal(isValidRootAgentsMd(injectedOutside), false);
});
