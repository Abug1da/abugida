import { test } from "node:test";
import { RuleTester } from "eslint";
import abugidaPlugin from "../../eslint-plugin-abugida.mjs";

const jsxTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

test("abugida/no-literal-colors: allows theme tokens and rejects palette or arbitrary literal colors", () => {
  jsxTester.run("no-literal-colors", abugidaPlugin.rules["no-literal-colors"], {
    valid: [
      { code: `<div className="bg-background text-foreground border-border text-primary bg-primary/10" />` },
      { code: `<p className={cn("text-muted-foreground", isErr && "text-destructive border-destructive/20")} />` },
      { code: `<div style={{ maxWidth: "40rem" }} />` },
      { code: `const v = cva("bg-card text-card-foreground", { variants: { tone: { muted: "bg-muted" } } });` },
    ],
    invalid: [
      { code: `<div className="bg-red-500 text-foreground" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="hover:text-slate-600/80" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="text-white" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={cn("p-2", "bg-[#ff0000]")} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="text-[oklch(0.5_0.1_20)]" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div style={{ color: "#2b2420" }} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `const v = cva("bg-emerald-600");`, errors: [{ messageId: "noLiteralColor" }] },
    ],
  });
});

test("abugida/no-highlight-surface: rejects bg-highlight surfaces while allowing non-surface highlight uses", () => {
  jsxTester.run("no-highlight-surface", abugidaPlugin.rules["no-highlight-surface"], {
    valid: [
      { code: `<div className="border-highlight ring-highlight bg-card" />` },
      { code: `<div className="bg-primary text-primary-foreground" />` },
    ],
    invalid: [
      { code: `<div className="bg-highlight" />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className={cn("p-2", "hover:bg-highlight/20")} />`, errors: [{ messageId: "noHighlightSurface" }] },
    ],
  });
});

test("abugida/no-direct-role-mutation: blocks direct DB writes to role", () => {
  jsxTester.run("no-direct-role-mutation", abugidaPlugin.rules["no-direct-role-mutation"], {
    valid: [
      { code: `db.update(user).set({ emailVerified: true });` },
      { code: `const isAdmin = session.user.role === "admin";` },
      { code: `const config = { role: { defaultValue: "learner", input: false } };` },
    ],
    invalid: [
      { code: `db.update(user).set({ role: "admin" });`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `db.insert(user).values({ id: "1", role: "admin" });`, errors: [{ messageId: "noDirectRoleMutation" }] },
    ],
  });
});

test("abugida/require-admin-guard: requires server-side admin check and forbids 'use client'", () => {
  jsxTester.run("require-admin-guard", abugidaPlugin.rules["require-admin-guard"], {
    valid: [
      { code: `export default async function Page() { await requireAdmin(); return <main />; }` },
      { code: `export async function saveLesson() { const v = await getViewer(); if (!v?.isAdmin) throw new Error(); }` },
      { code: `export async function GET() { if (session.user.role !== "admin") return new Response(null, { status: 403 }); }` },
    ],
    invalid: [
      { code: `export default async function Page() { return <main />; }`, errors: [{ messageId: "missingAdminCheck" }] },
      {
        code: `"use client"; export default function Page() { const ok = viewer.isAdmin; return <main>{ok}</main>; }`,
        errors: [{ messageId: "noClientEntry" }],
      },
    ],
  });
});
