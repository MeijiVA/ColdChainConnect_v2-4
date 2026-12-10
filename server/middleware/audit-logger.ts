import type { Response } from "express";
import { randomUUID } from "crypto";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { audit_logs, users } from "../db/schema";
import type { AuthRequest } from "./auth";

export async function logAction(
  userId: string,
  action: string,
  resourceType: string,
  resourceId?: string,
  beforeState?: Record<string, unknown>,
  afterState?: Record<string, unknown>
) {
  try {
    // Skip if no database
    if (!process.env.DATABASE_URL || !db.insert) {
      return;
    }

    const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
    await db.insert(audit_logs).values({
      id: randomUUID(),
      user_id: userId,
      role: user?.role ?? null,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      before_state: beforeState ? JSON.stringify(beforeState) : null,
      after_state: afterState ? JSON.stringify(afterState) : null,
    });
  } catch (error) {
    console.error("Failed to log action:", error);
  }
}

export async function auditLogMiddleware(
  req: AuthRequest,
  res: Response,
  next: () => void
) {
  if (!req.user) {
    return next();
  }

  const originalJson = res.json;
  res.json = function (data: any) {
    if (["POST", "PATCH", "DELETE"].includes(req.method) && req.user) {
      const resourceType = req.path.split("/")[2] || "unknown";
      logAction(
        req.user.userId,
        req.method.toLowerCase(),
        resourceType,
        req.params.id,
        undefined,
        data
      ).catch(console.error);
    }
    return originalJson.call(this, data);
  };

  next();
}
