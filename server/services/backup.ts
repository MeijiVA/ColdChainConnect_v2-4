import { getTableName, is } from "drizzle-orm";
import { PgColumn, PgDatabase, PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { strToU8, unzipSync, zipSync } from "fflate";
import * as schema from "../db/schema";

type AppDb = PgDatabase<any, typeof schema>;

export const LOCKED_PASSWORD_HASH = "!restore-password-reset-required";

const EXCLUDED_COLUMNS: Record<string, string[]> = {
  users: ["password_hash", "mfa_secret"],
};

const USER_SECRET_COLUMNS = ["password_hash", "mfa_secret", "mfa_enabled"];

export interface RestoreResult {
  restored: Record<string, number>;
  ignoredFiles: string[];
}

export class BackupError extends Error {}

function schemaTables(): PgTable[] {
  return (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable));
}

function tablesInDependencyOrder(tables: PgTable[]): PgTable[] {
  const byName = new Map(tables.map((table) => [getTableName(table), table]));
  const ordered: PgTable[] = [];
  const visited = new Set<string>();

  const visit = (name: string) => {
    if (visited.has(name)) return;
    visited.add(name);
    const table = byName.get(name)!;
    for (const foreignKey of getTableConfig(table).foreignKeys) {
      const parent = getTableName(foreignKey.reference().foreignTable);
      if (parent !== name && byName.has(parent)) visit(parent);
    }
    ordered.push(table);
  };

  for (const name of byName.keys()) visit(name);
  return ordered;
}

function columnsOf(table: PgTable): [string, PgColumn][] {
  return Object.entries(table).filter((entry): entry is [string, PgColumn] => is(entry[1], PgColumn));
}

export async function createBackupZip(db: AppDb, generatedAt: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const counts: Record<string, number> = {};

  for (const table of schemaTables()) {
    const name = getTableName(table);
    const excluded = new Set(EXCLUDED_COLUMNS[name] ?? []);
    const rows = await db.select().from(table);
    const sanitized = rows.map((row) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => !excluded.has(key))),
    );

    files[`${name}.json`] = strToU8(JSON.stringify(sanitized, null, 2));
    counts[name] = sanitized.length;
  }

  files["manifest.json"] = strToU8(JSON.stringify({ generated_at: generatedAt, tables: counts }, null, 2));
  return zipSync(files, { level: 6 });
}

function parseJsonFile<T>(file: Uint8Array | undefined, label: string): T {
  if (!file) throw new BackupError(`Backup is missing ${label}.`);
  try {
    return JSON.parse(new TextDecoder().decode(file)) as T;
  } catch {
    throw new BackupError(`Backup ${label} is not valid JSON.`);
  }
}

function toDriverValue(column: PgColumn, value: unknown): unknown {
  if (column.columnType === "PgTimestamp" && typeof value === "string") return new Date(value);
  return value;
}

/**
 * Merges a backup into the database inside one transaction. Existing rows are updated and rows
 * missing from the backup are left alone, so nothing is wiped. Password hashes and MFA secrets are
 * never read from the backup; a user missing from the database is created with a locked password
 * that must be reset.
 */
export async function restoreBackupZip(db: AppDb, zip: Uint8Array): Promise<RestoreResult> {
  const files = unzipSync(zip);
  const manifest = parseJsonFile<{ tables?: unknown }>(files["manifest.json"], "manifest.json");
  if (!manifest || typeof manifest.tables !== "object" || manifest.tables === null) {
    throw new BackupError("Backup manifest has no table list.");
  }

  const tables = schemaTables();
  const known = new Set(tables.map((table) => getTableName(table)));
  const ignoredFiles = Object.keys(files).filter(
    (file) => file.endsWith(".json") && file !== "manifest.json" && !known.has(file.slice(0, -5)),
  );
  const restored: Record<string, number> = {};

  await db.transaction(async (tx) => {
    for (const table of tablesInDependencyOrder(tables)) {
      const name = getTableName(table);
      const file = files[`${name}.json`];
      if (!file) continue;

      const rows = parseJsonFile<Record<string, unknown>[]>(file, `${name}.json`);
      const columns = columnsOf(table);
      const primaryKeys = columns.filter(([, column]) => column.primary);
      const primaryKeyNames = primaryKeys.map(([key]) => key);
      const excluded = new Set(EXCLUDED_COLUMNS[name] ?? []);
      const keepOnConflict = name === "users" ? new Set(USER_SECRET_COLUMNS) : new Set<string>();

      for (const row of rows) {
        const values: Record<string, unknown> = {};
        for (const [key, column] of columns) {
          if (!(key in row) || excluded.has(key)) continue;
          values[key] = toDriverValue(column, row[key]);
        }

        if (name === "users") {
          Object.assign(values, { password_hash: LOCKED_PASSWORD_HASH, mfa_enabled: false, mfa_secret: null });
        }

        const conflictSet = Object.fromEntries(
          Object.entries(values).filter(([key]) => !primaryKeyNames.includes(key) && !keepOnConflict.has(key)),
        );

        const insert = tx.insert(table).values(values as never);
        const target = primaryKeys.map(([, column]) => column);
        if (Object.keys(conflictSet).length > 0) {
          await insert.onConflictDoUpdate({ target, set: conflictSet as never });
        } else {
          await insert.onConflictDoNothing({ target });
        }
        restored[name] = (restored[name] ?? 0) + 1;
      }
    }
  });

  return { restored, ignoredFiles };
}
