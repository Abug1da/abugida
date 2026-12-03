import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveDbSsl } from "./ssl.ts";

test("resolveDbSsl: disables TLS for localhost, loopback, Docker hosts, and Unix sockets", () => {
  assert.equal(resolveDbSsl("postgres://abugida:abugida@localhost:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@sub.localhost:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@127.0.0.1:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@127.0.1.1:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@[::1]:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@postgres:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@host.docker.internal:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@db.local:5432/abugida"), false);
  assert.equal(resolveDbSsl("postgres:///abugida?host=/var/run/postgresql"), false);
});

test("resolveDbSsl: preserves prefer on Railway internal network", () => {
  assert.equal(resolveDbSsl("postgres://postgres:secret@postgres.railway.internal:5432/railway"), "prefer");
  assert.equal(resolveDbSsl("postgresql://postgres:secret@POSTGRES.RAILWAY.INTERNAL:5432/railway"), "prefer");
});

test("resolveDbSsl: requires TLS on public/remote hosts including Railway public proxy", () => {
  assert.equal(resolveDbSsl("postgres://postgres:secret@monorail.proxy.rlwy.net:12345/railway"), "require");
  assert.equal(resolveDbSsl("postgres://user:pass@db.example.com:5432/abugida"), "require");
  assert.equal(resolveDbSsl("postgres://user:pass@127.example.com:5432/abugida"), "require");
  assert.equal(resolveDbSsl("postgres://user:pass@203.0.113.10:5432/abugida"), "require");
});

test("resolveDbSsl: defers to explicit sslmode or ssl query parameters in the URL", () => {
  assert.equal(resolveDbSsl("postgres://user:pass@monorail.proxy.rlwy.net:12345/railway?sslmode=verify-full"), undefined);
  assert.equal(resolveDbSsl("postgres://user:pass@db.example.com:5432/abugida?sslmode=disable"), undefined);
  assert.equal(resolveDbSsl("postgres://abugida:abugida@localhost:5432/abugida?sslmode=require"), undefined);
  assert.equal(resolveDbSsl("postgres://user:pass@db.example.com:5432/abugida?ssl=require"), undefined);
  // Empty parameter falls back to host detection
  assert.equal(resolveDbSsl("postgres://user:pass@db.example.com:5432/abugida?sslmode="), "require");
});

test("resolveDbSsl: fails closed on unparseable URLs", () => {
  assert.equal(resolveDbSsl("not a url"), "require");
});
