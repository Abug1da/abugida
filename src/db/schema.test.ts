import assert from "node:assert/strict";
import { test } from "node:test";
import { is, sql } from "drizzle-orm";
import { getTableConfig, PgDialect, PgTable } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";

const dialect = new PgDialect();

function allTables(): PgTable[] {
  return (Object.values(schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable));
}

function sqlString(expr: Parameters<PgDialect["sqlToQuery"]>[0]): string {
  return dialect.sqlToQuery(expr).sql.toLowerCase();
}

test("schema: character has unique (family_id, order) and check constraint order between 1 and 7", () => {
  const cfg = getTableConfig(schema.character);

  const hasFamilyOrderUnique = cfg.uniqueConstraints.some((u) => {
    const cols = u.columns.map((c) => c.name);
    return cols.length === 2 && cols[0] === "family_id" && cols[1] === "order";
  });
  assert.ok(hasFamilyOrderUnique, "character must have unique (family_id, order)");

  const hasOrderCheck = cfg.checks.some((chk) => {
    const text = sqlString(chk.value);
    return text.includes("order") && text.includes("between 1 and 7");
  });
  assert.ok(hasOrderCheck, "character must enforce check(order between 1 and 7)");
});

test("schema: lesson indexes (module, status, position) and never puts a unique constraint on position", () => {
  const cfg = getTableConfig(schema.lesson);

  const posCol = cfg.columns.find((c) => c.name === "position");
  assert.ok(posCol, "lesson.position must exist");
  assert.equal(posCol.isUnique, false, "lesson.position must not be unique (swapping lessons requires non-unique position)");

  for (const u of cfg.uniqueConstraints) {
    assert.ok(
      !u.columns.some((c) => c.name === "position"),
      `lesson unique constraint ${u.name} must not include position`,
    );
  }
  for (const idx of cfg.indexes) {
    const cols = idx.config.columns.map((c) => ("name" in c ? c.name : ""));
    if (idx.config.unique) {
      assert.ok(!cols.includes("position"), `lesson unique index ${idx.config.name} must not include position`);
    }
  }

  const hasQueryIdx = cfg.indexes.some((idx) => {
    const cols = idx.config.columns.map((c) => ("name" in c ? c.name : ""));
    return !idx.config.unique && cols.join(",") === "module,status,position";
  });
  assert.ok(hasQueryIdx, "lesson must have non-unique index on (module, status, position)");

  for (const colName of ["intro_video_id", "intro_video_url", "intro_transcript"]) {
    const col = cfg.columns.find((c) => c.name === colName);
    assert.ok(col, `lesson.${colName} must exist`);
    assert.equal(col.notNull, false, `lesson.${colName} must be nullable`);
  }
});

test("schema: lesson_character has composite PK (lesson_id, character_id) and unique character_id", () => {
  const cfg = getTableConfig(schema.lessonCharacter);

  const hasPk = cfg.primaryKeys.some((pk) => {
    const cols = pk.columns.map((c) => c.name);
    return cols.length === 2 && cols[0] === "lesson_id" && cols[1] === "character_id";
  });
  assert.ok(hasPk, "lesson_character must have PK (lesson_id, character_id)");

  const charCol = cfg.columns.find((c) => c.name === "character_id");
  assert.ok(charCol, "lesson_character.character_id must exist");
  const isUnique =
    charCol.isUnique ||
    cfg.uniqueConstraints.some((u) => u.columns.length === 1 && u.columns[0]?.name === "character_id");
  assert.ok(isUnique, "lesson_character.character_id must be unique (each character belongs to at most one lesson)");
});

test("schema: every user_id foreign key cascades on delete; lesson.updated_by uses set null", () => {
  const userCfg = getTableConfig(schema.user);
  const seenTables = new Set<string>();

  for (const table of allTables()) {
    const cfg = getTableConfig(table);
    for (const fk of cfg.foreignKeys) {
      const ref = fk.reference();
      const targetTable = getTableConfig(ref.foreignTable).name;
      if (targetTable !== userCfg.name) continue;

      const localCols = ref.columns.map((c) => c.name);
      seenTables.add(`${cfg.name}.${localCols.join(",")}`);

      if (cfg.name === "lesson" && localCols.join(",") === "updated_by") {
        assert.equal(fk.onDelete, "set null", "lesson.updated_by must use onDelete: set null");
      } else {
        assert.equal(
          fk.onDelete,
          "cascade",
          `${cfg.name}(${localCols.join(",")}) referencing user must cascade on delete`,
        );
      }
    }
  }

  for (const expected of [
    "character_progress.user_id",
    "lesson_result.user_id",
    "test_session.user_id",
    "session.user_id",
    "account.user_id",
    "lesson.updated_by",
  ]) {
    assert.ok(seenTables.has(expected), `expected foreign key ${expected} to exist`);
  }
});

test("schema: test_session enforces at most one open session per user via partial unique index", () => {
  const cfg = getTableConfig(schema.testSession);

  const partialIdx = cfg.indexes.find((idx) => {
    if (!idx.config.unique || !idx.config.where) return false;
    const cols = idx.config.columns.map((c) => ("name" in c ? c.name : ""));
    const whereSql = sqlString(sql`${idx.config.where}`);
    return cols.join(",") === "user_id" && whereSql.includes("finished_at") && whereSql.includes("is null");
  });
  assert.ok(partialIdx, "test_session must have a partial unique index on (user_id) where finished_at is null");
});

test("schema: user table exposes role (default learner) and terms_accepted_at", () => {
  const cfg = getTableConfig(schema.user);
  const roleCol = cfg.columns.find((c) => c.name === "role");
  assert.ok(roleCol, "user.role must exist (generated via bun run auth:generate)");
  assert.equal(roleCol.default, "learner");

  const termsCol = cfg.columns.find((c) => c.name === "terms_accepted_at");
  assert.ok(termsCol, "user.terms_accepted_at must exist (generated via bun run auth:generate)");
});

test("schema: login_backoff keys by email_hash PK and indexes updated_at for pruning", () => {
  const cfg = getTableConfig(schema.loginBackoff);
  const colNames = cfg.columns.map((c) => c.name);
  assert.deepEqual(colNames, ["email_hash", "failures", "locked_until", "updated_at"]);

  const hashCol = cfg.columns.find((c) => c.name === "email_hash");
  assert.equal(hashCol?.primary, true, "login_backoff.email_hash must be primary key");

  const hasUpdatedIdx = cfg.indexes.some((idx) => {
    const cols = idx.config.columns.map((c) => ("name" in c ? c.name : ""));
    return !idx.config.unique && cols.join(",") === "updated_at";
  });
  assert.ok(hasUpdatedIdx, "login_backoff must index updated_at for nightly pruning");
});
