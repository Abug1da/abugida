// One-off migration script for moving lesson audio URLs from Cloudinary to Cloudflare R2
// (https://media.theabugida.org/audio/). Idempotent; safe to delete after production migration.
//
// Usage:
//   bun scripts/rewrite-audio-urls.ts                         # dry run (default)
//   bun scripts/rewrite-audio-urls.ts --apply --backup=<path> # back up eligible rows and update in one tx
//   bun scripts/rewrite-audio-urls.ts --revert=<backup.json>  # restore backed-up rows still pointing at R2
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { character } from "../src/db/schema";
import audioSeed from "../src/lib/fidel/seed/audio.json" with { type: "json" };
import { scriptDb } from "./env";

const R2_PREFIX = "https://media.theabugida.org/audio/";
const CLOUDINARY_RE = /^https:\/\/res\.cloudinary\.com\/dc6jadrue\/video\/upload\/v\d+\/([^/]+\.mp3)$/;

type Mode =
  | { kind: "dry-run" }
  | { kind: "apply"; backupPath: string }
  | { kind: "revert"; backupPath: string };

interface BackupEntry {
  id: string;
  audio_url: string;
}

function usage(): never {
  console.error(
    [
      "usage:",
      "  bun scripts/rewrite-audio-urls.ts",
      "  bun scripts/rewrite-audio-urls.ts --apply --backup=<path>",
      "  bun scripts/rewrite-audio-urls.ts --revert=<backup.json>",
    ].join("\n"),
  );
  process.exit(1);
}

function parseArgs(argv: string[]): Mode {
  let apply = false;
  let backupPath: string | undefined;
  let revertPath: string | undefined;

  for (const arg of argv) {
    if (arg === "--apply") {
      apply = true;
    } else if (arg.startsWith("--backup=")) {
      const value = arg.slice("--backup=".length).trim();
      if (!value) usage();
      backupPath = value;
    } else if (arg.startsWith("--revert=")) {
      const value = arg.slice("--revert=".length).trim();
      if (!value) usage();
      revertPath = value;
    } else {
      console.error(`unknown argument: ${arg}`);
      usage();
    }
  }

  if (revertPath !== undefined) {
    if (apply || backupPath !== undefined) {
      console.error("--revert cannot be combined with --apply or --backup");
      usage();
    }
    return { kind: "revert", backupPath: revertPath };
  }

  if (apply) {
    if (!backupPath) {
      console.error("--apply requires --backup=<path>");
      usage();
    }
    return { kind: "apply", backupPath };
  }

  if (backupPath !== undefined) {
    console.error("--backup can only be used with --apply");
    usage();
  }

  return { kind: "dry-run" };
}

function buildR2Basenames(): Set<string> {
  const basenames = new Set<string>();
  for (const url of Object.values(audioSeed as Record<string, string>)) {
    if (typeof url === "string" && url.startsWith(R2_PREFIX)) {
      const basename = url.slice(R2_PREFIX.length);
      if (basename && !basename.includes("/")) {
        basenames.add(basename);
      }
    }
  }
  return basenames;
}

function targetR2Url(audioUrl: string | null, r2Basenames: Set<string>): string | null {
  if (!audioUrl) return null;
  const match = CLOUDINARY_RE.exec(audioUrl);
  if (!match) return null;
  const basename = match[1];
  if (!r2Basenames.has(basename)) return null;
  return `${R2_PREFIX}${basename}`;
}

function isAlreadyMigrated(audioUrl: string | null, r2Basenames: Set<string>): boolean {
  if (!audioUrl || !audioUrl.startsWith(R2_PREFIX)) return false;
  return r2Basenames.has(audioUrl.slice(R2_PREFIX.length));
}

function parseBackupFile(path: string, r2Basenames: Set<string>): Array<BackupEntry & { expectedR2Url: string }> {
  const raw = readFileSync(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`backup file is not valid JSON: ${path}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`backup file must contain a JSON array: ${path}`);
  }
  const seen = new Set<string>();
  return parsed.map((item, index) => {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof (item as Record<string, unknown>).id !== "string" ||
      typeof (item as Record<string, unknown>).audio_url !== "string"
    ) {
      throw new Error(`invalid backup entry at index ${index}`);
    }
    const { id, audio_url } = item as BackupEntry;
    if (seen.has(id)) {
      throw new Error(`duplicate id in backup file: ${id}`);
    }
    seen.add(id);
    const expectedR2Url = targetR2Url(audio_url, r2Basenames);
    if (!expectedR2Url) {
      throw new Error(`backup entry for ${id} does not map to a known R2 URL`);
    }
    return { id, audio_url, expectedR2Url };
  });
}

async function main() {
  const mode = parseArgs(process.argv.slice(2));
  const r2Basenames = buildR2Basenames();
  if (r2Basenames.size === 0) {
    throw new Error("no R2 audio URLs found in src/lib/fidel/seed/audio.json");
  }

  if (mode.kind === "revert") {
    const entries = parseBackupFile(mode.backupPath, r2Basenames);
    const db = scriptDb();

    const { reverted, skipped } = await db.transaction(async (tx) => {
      let revertedCount = 0;
      let skippedCount = 0;
      for (const entry of entries) {
        const updated = await tx
          .update(character)
          .set({ audioUrl: entry.audio_url })
          .where(and(eq(character.id, entry.id), eq(character.audioUrl, entry.expectedR2Url)))
          .returning({ id: character.id });
        if (updated.length === 1) {
          revertedCount += 1;
        } else {
          skippedCount += 1;
        }
      }
      return { reverted: revertedCount, skipped: skippedCount };
    });

    console.log(`revert: backup_entries=${entries.length} reverted=${reverted} skipped=${skipped}`);
    process.exit(0);
  }

  if (mode.kind === "apply" && existsSync(mode.backupPath)) {
    throw new Error(`backup path already exists; refusing to overwrite: ${mode.backupPath}`);
  }

  const db = scriptDb();
  const rows = await db
    .select({ id: character.id, audioUrl: character.audioUrl })
    .from(character)
    .orderBy(asc(character.id));

  const eligible: Array<{ id: string; audioUrl: string; targetUrl: string }> = [];
  let alreadyMigrated = 0;
  const untouchedIds: string[] = [];

  for (const row of rows) {
    const nextUrl = targetR2Url(row.audioUrl, r2Basenames);
    if (nextUrl && row.audioUrl !== null) {
      eligible.push({ id: row.id, audioUrl: row.audioUrl, targetUrl: nextUrl });
    } else if (isAlreadyMigrated(row.audioUrl, r2Basenames)) {
      alreadyMigrated += 1;
    } else {
      untouchedIds.push(row.id);
    }
  }

  if (mode.kind === "dry-run") {
    console.log(`dry-run: eligible=${eligible.length} already_migrated=${alreadyMigrated} untouched=${untouchedIds.length}`);
    console.log(`untouched ids (${untouchedIds.length}): ${untouchedIds.length ? untouchedIds.join(", ") : "(none)"}`);
    process.exit(0);
  }

  const backupPayload: BackupEntry[] = eligible.map((row) => ({
    id: row.id,
    audio_url: row.audioUrl,
  }));
  mkdirSync(dirname(mode.backupPath), { recursive: true });
  writeFileSync(mode.backupPath, `${JSON.stringify(backupPayload, null, 2)}\n`, { encoding: "utf8", flag: "wx" });

  const updatedCount = await db.transaction(async (tx) => {
    let count = 0;
    for (const row of eligible) {
      const updated = await tx
        .update(character)
        .set({ audioUrl: row.targetUrl })
        .where(and(eq(character.id, row.id), eq(character.audioUrl, row.audioUrl)))
        .returning({ id: character.id });
      count += updated.length;
    }
    if (count !== eligible.length) {
      throw new Error(`expected to update ${eligible.length} rows, updated ${count}; rolling back`);
    }
    return count;
  });

  console.log(
    `apply: updated=${updatedCount} already_migrated=${alreadyMigrated} untouched=${untouchedIds.length} backup=${mode.backupPath}`,
  );
  process.exit(0);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "unexpected error";
  console.error(`rewrite-audio-urls: ${message}`);
  process.exit(1);
});
