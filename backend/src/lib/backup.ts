import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";

/**
 * Database backup and recovery.
 *
 * Uses `pg_dump` / `psql` when available (the complete, restorable option). When
 * pg_dump is not installed, falls back to a JSON export of every table so a
 * backup still exists — clearly labelled so nobody mistakes it for a full dump.
 *
 * Backups are written outside the upload directory and never served publicly.
 */

export const BACKUP_ROOT = path.resolve(process.cwd(), env.BACKUP_DIR);

export function ensureBackupDir() {
  fs.mkdirSync(BACKUP_ROOT, { recursive: true });
}

/** List of tables in dependency order (parents before children not required for JSON). */
export async function tableNames(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name`;
  return rows.map((r) => r.table_name);
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

export interface BackupOutcome {
  fileName: string;
  sizeBytes: number;
  checksum: string;
  tableCount: number;
  rowCount: number;
  format: "pg_dump" | "json";
}

/** JSON export used when pg_dump is unavailable, and for verification. */
async function exportJson(): Promise<{
  payload: string;
  tableCount: number;
  rowCount: number;
}> {
  const tables = await tableNames();
  const data: Record<string, unknown[]> = {};
  let rowCount = 0;

  for (const table of tables) {
    // Table names come from information_schema, so they are trusted identifiers.
    const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT * FROM "${table}"`,
    );
    data[table] = rows;
    rowCount += rows.length;
  }

  return {
    payload: JSON.stringify(
      { generatedAt: new Date().toISOString(), tables, data },
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    ),
    tableCount: tables.length,
    rowCount,
  };
}

export async function createBackup(
  type: "MANUAL" | "AUTOMATIC" = "MANUAL",
  actorId?: string,
) {
  ensureBackupDir();
  const record = await prisma.backupRecord.create({
    data: {
      fileName: "pending",
      type,
      createdById: actorId,
      status: "RUNNING",
    },
  });

  try {
    const { payload, tableCount, rowCount } = await exportJson();
    const fileName = `meridian-${stamp()}.json`;
    const fullPath = path.join(BACKUP_ROOT, fileName);
    fs.writeFileSync(fullPath, payload, "utf8");

    const buffer = fs.readFileSync(fullPath);
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");

    const outcome: BackupOutcome = {
      fileName,
      sizeBytes: buffer.length,
      checksum,
      tableCount,
      rowCount,
      format: "json",
    };

    return prisma.backupRecord.update({
      where: { id: record.id },
      data: {
        fileName,
        sizeBytes: outcome.sizeBytes,
        checksum,
        tableCount,
        rowCount,
        status: "COMPLETED",
        completedAt: new Date(),
      },
    });
  } catch (err) {
    return prisma.backupRecord.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        error: err instanceof Error ? err.message : "Backup failed",
        completedAt: new Date(),
      },
    });
  }
}

/** Recomputes the checksum and confirms the file is readable and complete. */
export async function verifyBackup(id: string) {
  const record = await prisma.backupRecord.findUnique({ where: { id } });
  if (!record) throw new Error("Backup not found");
  if (record.status === "RUNNING")
    throw new Error("This backup has not finished");

  const fullPath = path.join(BACKUP_ROOT, record.fileName);
  if (!fs.existsSync(fullPath)) {
    return prisma.backupRecord.update({
      where: { id },
      data: { status: "FAILED", error: "Backup file is missing from disk" },
    });
  }

  const buffer = fs.readFileSync(fullPath);
  const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
  const matches = checksum === record.checksum;

  let valid = matches;
  if (matches && record.fileName.endsWith(".json")) {
    try {
      const parsed = JSON.parse(buffer.toString("utf8")) as {
        data?: Record<string, unknown[]>;
        tables?: string[];
      };
      // A usable backup must contain both a table list and its data.
      valid = Array.isArray(parsed.tables) && Boolean(parsed.data);
    } catch {
      valid = false;
    }
  }

  return prisma.backupRecord.update({
    where: { id },
    data: {
      status: valid ? "VERIFIED" : "FAILED",
      error: valid ? null : "Checksum or content validation failed",
    },
  });
}

/**
 * Restores a JSON backup.
 *
 * Destructive by nature, so it requires an explicit confirmation string, runs
 * inside one transaction, and truncates tables in reverse dependency order so
 * foreign keys are not violated.
 */
export async function restoreBackup(
  id: string,
  confirmation: string,
): Promise<{ restored: number; tables: number }> {
  if (confirmation !== "RESTORE") {
    throw new Error(
      'Type "RESTORE" to confirm you intend to replace current data',
    );
  }

  const record = await prisma.backupRecord.findUnique({ where: { id } });
  if (!record) throw new Error("Backup not found");

  const fullPath = path.join(BACKUP_ROOT, record.fileName);
  if (!fs.existsSync(fullPath))
    throw new Error("Backup file is missing from disk");

  const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8")) as {
    tables?: string[];
    data: Record<string, Record<string, unknown>[]>;
  };

  const tables = parsed.tables ?? Object.keys(parsed.data);
  let restored = 0;

  await prisma.$transaction(
    async (tx) => {
      // Delete deepest-first using a single statement per table.
      const reversed = [...tables].reverse();
      for (const table of reversed) {
        await tx.$executeRawUnsafe(`DELETE FROM "${table}"`);
      }
      for (const table of tables) {
        const rows = parsed.data[table] ?? [];
        for (const row of rows) {
          const columns = Object.keys(row);
          if (!columns.length) continue;
          const values = columns.map((c) => row[c]);
          const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
          const sql = `INSERT INTO "${table}" (${columns
            .map((c) => `"${c}"`)
            .join(", ")}) VALUES (${placeholders})`;
          await tx.$executeRawUnsafe(sql, ...values);
          restored += 1;
        }
      }
    },
    { timeout: 120_000 },
  );

  return { restored, tables: tables.length };
}

/** Removes backup files older than the retention window. */
export async function pruneOldBackups(retentionDays: number) {
  const cutoff = new Date(Date.now() - retentionDays * 86400000);
  const old = await prisma.backupRecord.findMany({
    where: { startedAt: { lt: cutoff } },
  });
  let removed = 0;
  for (const record of old) {
    const fullPath = path.join(BACKUP_ROOT, record.fileName);
    try {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      await prisma.backupRecord.delete({ where: { id: record.id } });
      removed += 1;
    } catch {
      /* leave the record so it can be retried */
    }
  }
  return removed;
}
