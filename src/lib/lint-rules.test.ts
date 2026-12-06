import assert from "node:assert/strict";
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
  const longVariantChain = `${"hover:focus:dark:".repeat(25)}bg-primary`;
  const startedAt = Date.now();
  jsxTester.run("no-literal-colors", abugidaPlugin.rules["no-literal-colors"], {
    valid: [
      { code: `<div className="bg-background text-foreground border-border text-primary bg-primary/10 bg-primary/50 bg-primary/[0.5]" />` },
      { code: `<div className="[&_p]:bg-primary supports-[display:grid]:text-foreground" />` },
      { code: `<div className="${longVariantChain}" />` },
      { code: `<p className={cn("text-muted-foreground", isErr && "text-destructive border-destructive/20")} />` },
      { code: `<div className={cn({ "bg-primary": true, "text-foreground": active })} />` },
      { code: `<div className={clsx({ "bg-background": active })} />` },
      { code: `<div className={twMerge({ "text-primary/50": active })} />` },
      { code: `<div style={{ maxWidth: "40rem", "bg-red-500": "1px" }} />` },
      {
        code: `const v = cva("bg-card text-card-foreground", { variants: { tone: { muted: "bg-muted", "bg-red-500": "bg-card" } } });`,
      },
    ],
    invalid: [
      { code: `<div className="bg-red-500 text-foreground" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="hover:text-slate-600/80" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="[&_p]:bg-red-500" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="supports-[display:grid]:bg-red-500" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="text-white" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={cn("p-2", "bg-[#ff0000]")} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="bg-[#0088cc]/50" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="bg-[#0088cc]/[0.5]" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="text-[oklch(0.5_0.1_20)]" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className="hover:text-[oklch(0.5_0.1_20)]/80" />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={cn({ "bg-red-500": true, "bg-primary": active })} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={clsx({ "bg-[#0088cc]/50": active })} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={twMerge({ "text-white": active })} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={cn(active && { "bg-red-500": true })} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div className={cn([{ "bg-blue-500": active }])} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `<div style={{ color: "#2b2420" }} />`, errors: [{ messageId: "noLiteralColor" }] },
      { code: `const v = cva("bg-emerald-600");`, errors: [{ messageId: "noLiteralColor" }] },
    ],
  });
  assert.ok(Date.now() - startedAt < 2_000, "color rule should finish long variant chains in bounded time");
});

test("abugida/no-highlight-surface: rejects bg-highlight surfaces while allowing non-surface highlight uses", () => {
  const longVariantChain = `${"hover:focus:dark:".repeat(25)}border-highlight`;
  jsxTester.run("no-highlight-surface", abugidaPlugin.rules["no-highlight-surface"], {
    valid: [
      { code: `<div className="border-highlight ring-highlight bg-card" />` },
      { code: `<div className="[&_p]:border-highlight ${longVariantChain}" />` },
      { code: `<div className="bg-primary text-primary-foreground" />` },
      { code: `<div className={cn({ "border-highlight": true, "bg-primary": active })} />` },
      { code: `const v = cva("bg-card", { variants: { tone: { "bg-highlight": "border-highlight" } } });` },
    ],
    invalid: [
      { code: `<div className="bg-highlight" />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className="[&_p]:bg-highlight" />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className={cn("p-2", "hover:bg-highlight/20")} />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className={cn({ "bg-red-500": true, "bg-highlight": active })} />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className={clsx({ "hover:bg-highlight/20": active })} />`, errors: [{ messageId: "noHighlightSurface" }] },
      { code: `<div className={twMerge({ "bg-highlight": true })} />`, errors: [{ messageId: "noHighlightSurface" }] },
    ],
  });
});

test("abugida/no-direct-role-mutation: blocks direct DB writes to role", () => {
  jsxTester.run("no-direct-role-mutation", abugidaPlugin.rules["no-direct-role-mutation"], {
    valid: [
      { code: `db.update(user).set({ emailVerified: true });` },
      { code: `const patch = { emailVerified: true }; db.update(user).set(patch);` },
      { code: `let patch = { name: "Ada" }; db.update(user).set(patch);` },
      { code: `const rows = [{ id: "1", email: "a@example.com" }]; db.insert(user).values(rows);` },
      {
        code: `db.insert(user).values({ id: "1", email: "a@example.com" }).onConflictDoUpdate({ target: user.id, set: { email: "b@example.com" } });`,
      },
      { code: `const isAdmin = session.user.role === "admin";` },
      { code: `const config = { role: { defaultValue: "learner", input: false } };` },
    ],
    invalid: [
      { code: `db.update(user).set({ role: "admin" });`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `db.insert(user).values({ id: "1", role: "admin" });`, errors: [{ messageId: "noDirectRoleMutation" }] },
      {
        code: `db.insert(user).values({ id: "1", email: "a@example.com" }).onConflictDoUpdate({ target: user.id, set: { role: "admin" } });`,
        errors: [{ messageId: "noDirectRoleMutation" }],
      },
      {
        code: `const conflictSet = { role: "admin" }; db.insert(user).values({ id: "1" }).onConflictDoUpdate({ target: user.id, set: conflictSet });`,
        errors: [{ messageId: "noDirectRoleMutation" }],
      },
      {
        code: `const cfg = { target: user.id, set: { role: "admin" } }; db.insert(user).values({ id: "1" }).onConflictDoUpdate(cfg);`,
        errors: [{ messageId: "noDirectRoleMutation" }],
      },
      { code: `const patch = { role: "admin" }; db.update(user).set(patch);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `let patch = { role: "admin" }; db.update(user).set(patch);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `var patch = { role: "admin" }; db.update(user).set(patch);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `let patch; patch = { role: "admin" }; db.update(user).set(patch);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `const row = { id: "1", role: "admin" }; db.insert(user).values(row);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `const rows = [{ id: "1", role: "admin" }]; db.insert(user).values(rows);`, errors: [{ messageId: "noDirectRoleMutation" }] },
      { code: `const patch = { role: "admin" }; db.update(user).set({ ...patch, emailVerified: true });`, errors: [{ messageId: "noDirectRoleMutation" }] },
    ],
  });
});

test("abugida/require-admin-guard: requires server-side admin check per entrypoint and forbids 'use client'", () => {
  jsxTester.run("require-admin-guard", abugidaPlugin.rules["require-admin-guard"], {
    valid: [
      { code: `export default async function Page() { await requireAdmin(); return <main />; }` },
      { code: `export const metadata = { title: "Admin" }; export default async function Page() { await requireAdmin(); return <main />; }` },
      { code: `export async function saveLesson() { const v = await getViewer(); if (!v?.isAdmin) throw new Error(); }` },
      { code: `export async function GET() { if (session.user.role !== "admin") return new Response(null, { status: 403 }); }` },
      { code: `export async function GET() { if (!viewer || !viewer.isAdmin) return new Response(null, { status: 403 }); return Response.json({}); }` },
      { code: `export async function GET() { if (!(viewer && viewer.isAdmin)) return new Response(null, { status: 403 }); return Response.json({}); }` },
      { code: `export async function GET() { if (viewer.isAdmin) { return Response.json({}); } else { throw new Error("Forbidden"); } }` },
      { code: `export default async function Page() { const v = await getViewer(); if (!v?.isAdmin) redirect("/"); return <main />; }` },
      { code: `export async function GET() { const isAdmin = session.user.role === "admin"; if (!isAdmin) return new Response(null, { status: 403 }); return Response.json({}); }` },
      { code: `export async function GET() { await requireAdmin(); return Response.json({}); } export async function POST() { await assertAdmin(); return Response.json({}); }` },
      { code: `export async function saveLesson() { await requireAdmin(); } export async function deleteLesson() { if (!viewer?.isAdmin) throw new Error(); }` },
      { code: `async function ensureAdmin() { await requireAdmin(); } export async function GET() { await ensureAdmin(); } export async function POST() { await ensureAdmin(); }` },
      { code: `function ensureAdmin() { return requireAdmin(); } export async function GET() { await ensureAdmin(); return Response.json({}); }` },
      { code: `async function getAdmin() { return await requireAdmin(); } export async function GET() { const admin = await getAdmin(); return Response.json({ id: admin.id }); }` },
      { code: `async function checkAdmin() { if (session.user.role !== "admin") return new Response(null, { status: 403 }); return null; } export async function GET() { const denied = await checkAdmin(); if (denied) return denied; return Response.json({}); }` },
      { code: `export async function GET() { try { await requireAdmin(); } catch { return new Response(null, { status: 403 }); } return Response.json({}); }` },
      { code: `export async function GET() { if (flag) { await requireAdmin(); } else { await assertAdmin(); } return Response.json({}); }` },
      { code: `export const POST = async () => { await requireAdmin(); return Response.json({}); };` },
      { code: `async function GET() { await requireAdmin(); } export { GET };` },
    ],
    invalid: [
      { code: `export default async function Page() { return <main />; }`, errors: [{ messageId: "missingAdminCheck" }] },
      {
        code: `"use client"; export default function Page() { if (!viewer.isAdmin) return null; return <main />; }`,
        errors: [{ messageId: "noClientEntry" }],
      },
      {
        code: `export async function GET() { await requireAdmin(); return Response.json({}); } export async function POST() { return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function saveLesson() { await requireAdmin(); } export async function deleteLesson() { return { ok: true }; }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { return Response.json({}); } export async function POST() { return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }, { messageId: "missingAdminCheck" }],
      },
      {
        code: `async function ensureAdmin() { await requireAdmin(); } export async function GET() { await ensureAdmin(); } export async function POST() { return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export default async function Page() { await requireAdmin; return <main />; }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { const fn = assertAdmin; return Response.json({ ok: Boolean(fn) }); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export default function Page() { const ok = viewer.isAdmin; return <main>{ok}</main>; }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { const isAdmin = session.user.role === "admin"; return Response.json({ isAdmin }); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export default async function Page() { if (viewer.isAdmin) { console.log("admin"); } return <main />; }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export default async function Page() { if (!viewer.isAdmin) {} return <main />; }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { if (viewer.isAdmin) { return new Response(null, { status: 403 }); } return Response.json(secret); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { if (!viewer.isAdmin && featureEnabled) { return new Response(null, { status: 403 }); } return Response.json(secret); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { if (flag) { await requireAdmin(); } return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { flag && requireAdmin(); return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function POST() { await deleteAllUsers(); await requireAdmin(); return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { const rows = await db.select().from(users); await requireAdmin(); return Response.json(rows); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: "export async function POST() { const r = await sql`DELETE FROM users`; await requireAdmin(); return Response.json(r); }",
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { (await deleteAllUsers() && viewer.isAdmin) || redirect("/"); return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { try { await requireAdmin(); } catch {} return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `async function ensureAdmin() { await requireAdmin(); } export async function GET() { { async function ensureAdmin() {} await ensureAdmin(); } return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `async function checkAdmin() { if (session.user.role !== "admin") return new Response(null, { status: 403 }); } export async function GET() { await checkAdmin(); return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `async function checkAdmin() { if (session.user.role !== "admin") return new Response(null, { status: 403 }); return null; } export async function GET() { const denied = await checkAdmin(); if (!denied) return denied; return Response.json(protectedData); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { await requireAdmin(); return Response.json({}); } export { POST } from "./handlers";`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export { POST } from "./handlers";`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export * from "./handlers";`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `import { POST } from "./handlers"; export async function GET() { await requireAdmin(); return Response.json({}); } export { POST };`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function saveLesson() { await requireAdmin(); } export const deleteUser = wrap(async () => db.delete(users));`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function saveLesson() { await requireAdmin(); } const b = wrap(x); export { b };`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `export async function GET() { const fn = () => requireAdmin(); return Response.json({ fn }); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
      {
        code: `requireAdmin(); export async function GET() { return Response.json({}); }`,
        errors: [{ messageId: "missingAdminCheck" }],
      },
    ],
  });
});
