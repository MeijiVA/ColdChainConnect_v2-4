import type { RequestHandler } from "express";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import { generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  refreshToken,
  signMfaChallenge,
  verifyMfaChallenge,
} from "../auth";
import type {
  LoginRequest,
  LoginResponse,
  LogoutResponse,
  MfaChallengeResponse,
  MfaSetupResponse,
  MfaVerifyRequest,
} from "@shared/api";
import { MIN_PASSWORD_LENGTH } from "../../shared/api";
import { sendTooManyAttempts } from "../utils";
import type { AuthRequest } from "../middleware/auth";
import { loginIpLimiter, loginLimiter, mfaLimiter } from "../middleware/rate-limit";
import { logAction } from "../middleware/audit-logger";

function signInDatabaseError(operation: string, action: string, error: unknown) {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  const message = cause instanceof Error
    ? cause.message.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, "[redacted database URL]")
    : "No database error details available";
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  console.error(`Sign-in database error (${operation}):`, { message, code });
  const guidance = code === "28P01"
    ? "The database rejected its connection credentials. Contact an administrator."
    : "Please try again later.";
  return `Sign-in database error while ${action}. ${guidance}`;
}

export const handleLogin: RequestHandler<{}, LoginResponse | object> = async (
  req,
  res
) => {
  const { username, password } = req.body as LoginRequest;

  if (!username || !password) {
    return res.status(400).json({ error: "Username and password required" });
  }

  const ip = req.ip ?? "unknown";
  const userKey = `user:${String(username).trim().toLowerCase()}`;
  const wait = Math.max(loginLimiter.retryAfter(userKey), loginIpLimiter.retryAfter(ip));
  if (wait > 0) return sendTooManyAttempts(res, wait, "failed sign-in attempts");

  try {
    if (!process.env.DATABASE_URL) {
      // Demo login must be switched on explicitly and never in production:
      // a missing env var on a real server must not mean "everyone is admin".
      const demoAllowed = process.env.DEMO_MODE === "true" && process.env.NODE_ENV !== "production";
      if (!demoAllowed) {
        return res.status(503).json({ error: "Sign-in is unavailable: the server has no database configured." });
      }
      const token = signToken({
        userId: "demo-" + username,
        username: username,
        role: "admin",
      });

      return res.json({
        token,
        user: {
          id: "demo-" + username,
          username: username,
          role: "admin",
        },
      } as LoginResponse);
    }

    let user: typeof users.$inferSelect | undefined;
    try {
      user = await db.query.users.findFirst({
        where: eq(users.username, username),
      });
    } catch (error) {
      return res.status(503).json({ error: signInDatabaseError("account lookup", "looking up the account", error) });
    }

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      loginLimiter.recordFailure(userKey);
      loginIpLimiter.recordFailure(ip);
      return res.status(401).json({ error: "Invalid credentials" });
    }
    loginLimiter.reset(userKey);

    if (user.is_archived) {
      return res.status(403).json({ error: "This account has been archived. Contact an administrator." });
    }

    if (!user.mfa_required) {
      const token = signToken({ userId: user.id, username: user.username, role: user.role });
      return res.json({
        token,
        user: { id: user.id, username: user.username, role: user.role, module_permissions: user.module_permissions },
      } as LoginResponse);
    }

    res.json({
      mfa: user.mfa_enabled ? "verify" : "setup",
      challenge_token: signMfaChallenge(user.id),
    } as MfaChallengeResponse);
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const handleMfaSetup: RequestHandler = async (req, res) => {
  const { challenge_token } = req.body as { challenge_token?: string };
  const userId = challenge_token ? verifyMfaChallenge(challenge_token) : null;
  if (!userId) {
    return res.status(401).json({ error: "Sign-in expired. Please log in again." });
  }

  try {
    let user: typeof users.$inferSelect | undefined;
    try {
      user = await db.query.users.findFirst({ where: eq(users.id, userId) });
    } catch (error) {
      return res.status(503).json({ error: signInDatabaseError("MFA setup account lookup", "loading MFA setup", error) });
    }
    if (!user) return res.status(401).json({ error: "Sign-in expired. Please log in again." });
    if (!user.mfa_required) return res.status(403).json({ error: "MFA is not required for this account" });
    if (user.mfa_enabled) {
      return res.status(400).json({ error: "MFA is already enabled for this account" });
    }

    const secret = generateSecret();
    const otpauth_url = generateURI({
      issuer: "Cold Chain Connect",
      label: user.username,
      secret,
    });
    const qr_data_url = await QRCode.toDataURL(otpauth_url);

    try {
      await db.update(users).set({ mfa_secret: secret }).where(eq(users.id, userId));
    } catch (error) {
      return res.status(503).json({ error: signInDatabaseError("MFA setup secret save", "saving MFA setup", error) });
    }

    res.json({ secret, otpauth_url, qr_data_url } as MfaSetupResponse);
  } catch (error) {
    console.error("MFA setup error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const handleMfaVerify: RequestHandler = async (req, res) => {
  const { challenge_token, code } = req.body as MfaVerifyRequest;
  const userId = challenge_token ? verifyMfaChallenge(challenge_token) : null;
  if (!userId) {
    return res.status(401).json({ error: "Sign-in expired. Please log in again." });
  }
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Enter the 6-digit code from your authenticator app" });
  }

  const mfaKey = `mfa:${userId}`;
  const wait = mfaLimiter.retryAfter(mfaKey);
  if (wait > 0) return sendTooManyAttempts(res, wait, "wrong codes");

  try {
    let user: typeof users.$inferSelect | undefined;
    try {
      user = await db.query.users.findFirst({ where: eq(users.id, userId) });
    } catch (error) {
      return res.status(503).json({ error: signInDatabaseError("MFA verification account lookup", "loading MFA verification", error) });
    }
    if (!user) {
      mfaLimiter.recordFailure(mfaKey);
      return res.status(401).json({ error: "Sign-in expired. Please log in again." });
    }
    if (!user.mfa_secret) {
      return res.status(400).json({ error: "MFA is not set up for this account" });
    }

    const result = await verify({ secret: user.mfa_secret, token: code });
    if (!result.valid) {
      mfaLimiter.recordFailure(mfaKey);
      return res.status(401).json({ error: "Invalid code. Check your authenticator app and try again." });
    }
    mfaLimiter.reset(mfaKey);

    if (!user.mfa_enabled) {
      try {
        await db.update(users).set({ mfa_enabled: true }).where(eq(users.id, userId));
      } catch (error) {
        return res.status(503).json({ error: signInDatabaseError("MFA activation", "activating MFA", error) });
      }
    }

    const token = signToken({
      userId: user.id,
      username: user.username,
      role: user.role,
    });

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        module_permissions: user.module_permissions,
      },
    } as LoginResponse);
  } catch (error) {
    console.error("MFA verify error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const handleLogout: RequestHandler<{}, LogoutResponse> = (_req, res) => {
  res.json({ message: "Logged out successfully" });
};

export const handleRefresh: RequestHandler = (req: AuthRequest, res) => {
  if (!req.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const newToken = signToken(req.user);
  res.json({ token: newToken });
};

/**
 * PATCH /api/users/:userId/password
 * Admin-only: update the password_hash for any user account.
 * Used by the Drivers page when editing a driver's login credentials.
 */
export const updateUserPassword: RequestHandler = async (req: AuthRequest, res) => {
  const { userId } = req.params;
  const { password } = req.body;

  if (!password || typeof password !== "string" || password.trim().length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const password_hash = await hashPassword(password);

    await db
      .update(users)
      .set({ password_hash })
      .where(eq(users.id, userId));

    await logAction(req.user!.userId, "update", "user_password", userId);
    res.json({ message: "Password updated successfully" });
  } catch (error) {
    console.error("Password update error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

/**
 * POST /api/users/:userId/mfa/reset
 * Admin-only: clear a user's authenticator enrollment so they set up MFA again at next login.
 */
export const resetUserMfa: RequestHandler = async (req: AuthRequest, res) => {
  const { userId } = req.params;

  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    await db
      .update(users)
      .set({ mfa_enabled: false, mfa_secret: null })
      .where(eq(users.id, userId));

    if (req.user) {
      await logAction(
        req.user.userId,
        "update",
        "user_mfa",
        userId,
        { mfa_enabled: user.mfa_enabled },
        { mfa_enabled: false }
      );
    }

    res.json({ id: user.id, username: user.username, mfa_enabled: false });
  } catch (error) {
    console.error("MFA reset error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
