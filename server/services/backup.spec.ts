import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { strToU8, unzipSync, zipSync } from "fflate";
import { verifyPassword } from "../auth";
import { customers, users } from "../db/schema";
import { createTestDb, seedUsers, type TestDb, type TestDbHandle } from "../test/test-db";
import { createBackupZip, LOCKED_PASSWORD_HASH, restoreBackupZip } from "./backup";

const decode = (file: Uint8Array) => new TextDecoder().decode(file);

let handle: TestDbHandle;
let db: TestDb;

beforeAll(async () => {
  handle = await createTestDb();
  db = handle.db;
  await seedUsers(db);
});

afterAll(() => handle.close());

describe("backup", () => {
  it("leaves password hashes and MFA secrets out of every file", async () => {
    await db
      .update(users)
      .set({ mfa_secret: "TOPSECRET-MFA", mfa_enabled: true })
      .where(eq(users.id, "test-admin"));

    const files = unzipSync(await createBackupZip(db, new Date().toISOString()));
    const userRows = JSON.parse(decode(files["users.json"])) as Record<string, unknown>[];
    const admin = userRows.find((row) => row.id === "test-admin");

    expect(admin).toBeDefined();
    expect(admin).not.toHaveProperty("password_hash");
    expect(admin).not.toHaveProperty("mfa_secret");
    expect(admin).toHaveProperty("mfa_enabled", true);
    for (const file of Object.values(files)) {
      expect(decode(file)).not.toContain("TOPSECRET-MFA");
      expect(decode(file)).not.toContain("not-a-real-hash");
    }
  });
});

describe("restore", () => {
  it("reverts edited rows, keeps rows added later, and never overwrites stored secrets", async () => {
    await db.insert(customers).values({ id: "cust-restore-1", store_name: "Original Store", location: "Depot A" });
    const backup = await createBackupZip(db, new Date().toISOString());

    await db.update(customers).set({ store_name: "Edited Store" }).where(eq(customers.id, "cust-restore-1"));
    await db.insert(customers).values({ id: "cust-restore-2", store_name: "Added Later", location: "Depot B" });
    await db.update(users).set({ mfa_secret: "CURRENT-MFA" }).where(eq(users.id, "test-admin"));

    const result = await restoreBackupZip(db, backup);

    const [restoredCustomer] = await db.select().from(customers).where(eq(customers.id, "cust-restore-1"));
    expect(restoredCustomer.store_name).toBe("Original Store");
    expect(restoredCustomer.created_at).toBeInstanceOf(Date);
    const [later] = await db.select().from(customers).where(eq(customers.id, "cust-restore-2"));
    expect(later.store_name).toBe("Added Later");
    expect(result.restored.customers).toBeGreaterThanOrEqual(1);

    const [admin] = await db.select().from(users).where(eq(users.id, "test-admin"));
    expect(admin.mfa_secret).toBe("CURRENT-MFA");
    expect(admin.password_hash).toBe("not-a-real-hash");
  });

  it("ignores password and secret columns carried by an older backup", async () => {
    const legacy = zipSync({
      "manifest.json": strToU8(JSON.stringify({ tables: { users: 1 } })),
      "users.json": strToU8(
        JSON.stringify([{ id: "test-agent", username: "test_agent", password_hash: "attacker-hash", mfa_secret: "attacker-secret" }]),
      ),
    });

    await restoreBackupZip(db, legacy);

    const [agent] = await db.select().from(users).where(eq(users.id, "test-agent"));
    expect(agent.password_hash).toBe("not-a-real-hash");
    expect(agent.mfa_secret).toBeNull();
  });

  it("recreates a missing user with a locked password and no MFA", async () => {
    await db.insert(users).values({ id: "test-returning", username: "returning_user", password_hash: "old-hash", role: "staff" });
    const backup = await createBackupZip(db, new Date().toISOString());
    await db.delete(users).where(eq(users.id, "test-returning"));

    await restoreBackupZip(db, backup);

    const [returning] = await db.select().from(users).where(eq(users.id, "test-returning"));
    expect(returning.username).toBe("returning_user");
    expect(returning.role).toBe("staff");
    expect(returning.password_hash).toBe(LOCKED_PASSWORD_HASH);
    expect(returning.mfa_enabled).toBe(false);
    expect(await verifyPassword("anything", returning.password_hash)).toBe(false);
  });

  it("rejects an archive without a manifest and changes nothing", async () => {
    const before = await db.select().from(customers);
    const archive = zipSync({ "customers.json": strToU8("[]") });

    await expect(restoreBackupZip(db, archive)).rejects.toThrow("Backup is missing manifest.json.");
    expect(await db.select().from(customers)).toHaveLength(before.length);
  });

  it("reports files for tables the schema does not know", async () => {
    const archive = zipSync({
      "manifest.json": strToU8(JSON.stringify({ tables: {} })),
      "legacy_table.json": strToU8("[]"),
    });

    const result = await restoreBackupZip(db, archive);

    expect(result.ignoredFiles).toEqual(["legacy_table.json"]);
  });
});
