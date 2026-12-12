import type { RequestHandler } from "express";
import { db } from "../db";
import { createBackupZip } from "../services/backup";

export const downloadBackup: RequestHandler = async (_req, res) => {
  try {
    const generatedAt = new Date().toISOString();
    const zip = await createBackupZip(db, generatedAt);
    const filename = `backup-${generatedAt.slice(0, 10)}.zip`;

    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(Buffer.from(zip));
  } catch (error) {
    console.error("Error creating backup:", error);
    res.status(500).json({ error: "Failed to create backup" });
  }
};
