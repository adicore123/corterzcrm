import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { audit, readCollection, serialized, writeCollection } from "@/lib/json-db/store";
import type { PublicUser } from "@/lib/validation/models";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function constantTimeEquals(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

function generateKey(): string {
  return `crtz_ro_${randomBytes(24).toString("base64url")}`;
}

export async function ensureReadonlyApiKey(): Promise<string> {
  const existing = await readCollection("settings");
  if (existing.readonlyApiKey) return existing.readonlyApiKey;
  const generated = generateKey();
  return serialized(async () => {
    const settings = await readCollection("settings");
    if (settings.readonlyApiKey) return settings.readonlyApiKey;
    await writeCollection("settings", {
      ...settings,
      readonlyApiKey: generated,
      updatedAt: new Date().toISOString(),
    });
    return generated;
  }, "auth");
}

export async function rotateReadonlyApiKey(actor: PublicUser): Promise<string> {
  requireAdmin(actor);
  const generated = generateKey();
  return serialized(async () => {
    const active = (await readCollection("users")).find(
      (item) => item.id === actor.id && !item.disabled && item.role === "admin",
    );
    if (!active) throw new AppError(403, "פעולה זו זמינה למנהלי מערכת בלבד.");
    const settings = await readCollection("settings");
    await writeCollection("settings", {
      ...settings,
      readonlyApiKey: generated,
      updatedAt: new Date().toISOString(),
    });
    await audit(actor.id, "readonly-api-key-rotate", "settings", "readonly-api");
    return generated;
  }, "auth");
}

export function extractReadonlyApiKey(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) return token;
  }
  const headerKey = request.headers.get("x-api-key")?.trim();
  if (headerKey) return headerKey;
  return null;
}

export async function requireReadonlyApiKey(request: NextRequest): Promise<void> {
  const candidate = extractReadonlyApiKey(request);
  if (!candidate || candidate.length < 24 || candidate.length > 128) {
    throw new AppError(401, "Missing or invalid API key. Send Authorization: Bearer <API_KEY>.");
  }
  const settings = await readCollection("settings");
  const expected = settings.readonlyApiKey;
  if (!expected || !constantTimeEquals(candidate, expected)) {
    throw new AppError(401, "Invalid API key.");
  }
}
