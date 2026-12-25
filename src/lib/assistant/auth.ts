import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { hashPassword, requireAdmin, requireDeletePassword } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { audit, readCollection, serialized, writeCollection } from "@/lib/json-db/store";
import { assistantPinSchema, type PublicUser } from "@/lib/validation/models";

const derive = promisify(scrypt);

export const ASSISTANT_SESSION_COOKIE = "cortez_assistant_session";
export const ASSISTANT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const DEFAULT_ASSISTANT_PIN = process.env.CORTEZ_ASSISTANT_PIN?.trim() || "5252";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function constantTimeEquals(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

async function checkScryptHash(candidate: string, hash: string): Promise<boolean> {
  const parts = hash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expected] = parts;
  if (!salt || !expected) return false;
  const actual = (await derive(candidate, salt, 64)) as Buffer;
  const expectedBuf = Buffer.from(expected, "hex");
  if (actual.length !== expectedBuf.length) return false;
  return timingSafeEqual(actual, expectedBuf);
}

function getSigningSecret(portalToken: string, pinHashOrDefault: string): Buffer {
  const envPepper =
    process.env.CORTEZ_ASSISTANT_SECRET?.trim() ||
    process.env.MONGODB_URI?.trim() ||
    "cortez-assistant-portal-v1";
  return createHash("sha256")
    .update(`cortez-assistant:${portalToken}:${pinHashOrDefault}:${envPepper}`)
    .digest();
}

export async function ensureAssistantPortalToken(): Promise<string> {
  const existing = await readCollection("settings");
  if (existing.assistantPortalToken) return existing.assistantPortalToken;
  const generated = randomBytes(24).toString("base64url");
  return serialized(async () => {
    const settings = await readCollection("settings");
    if (settings.assistantPortalToken) return settings.assistantPortalToken;
    await writeCollection("settings", {
      ...settings,
      assistantPortalToken: generated,
      updatedAt: new Date().toISOString(),
    });
    return generated;
  }, "auth");
}

export async function rotateAssistantPortalToken(actor: PublicUser): Promise<string> {
  requireAdmin(actor);
  const generated = randomBytes(24).toString("base64url");
  return serialized(async () => {
    const active = (await readCollection("users")).find(
      (item) => item.id === actor.id && !item.disabled && item.role === "admin",
    );
    if (!active) throw new AppError(403, "פעולה זו זמינה למנהלי מערכת בלבד.");
    const settings = await readCollection("settings");
    await writeCollection("settings", {
      ...settings,
      assistantPortalToken: generated,
      updatedAt: new Date().toISOString(),
    });
    await audit(actor.id, "assistant-portal-token-rotate", "settings", "assistant-portal");
    return generated;
  }, "auth");
}

export async function isValidAssistantPortalToken(candidate: string): Promise<boolean> {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 96) return false;
  const settings = await readCollection("settings");
  if (!settings.assistantPortalToken) return false;
  return constantTimeEquals(trimmed, settings.assistantPortalToken);
}

export async function verifyAssistantPin(candidate: string): Promise<boolean> {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const settings = await readCollection("settings");
  if (settings.assistantPinHash) {
    return checkScryptHash(trimmed, settings.assistantPinHash);
  }
  return constantTimeEquals(trimmed, DEFAULT_ASSISTANT_PIN);
}

export async function changeAssistantPin(
  deletePassword: string,
  newPin: string,
  actor: PublicUser,
  clientIp = "local",
): Promise<{ ok: true }> {
  requireAdmin(actor);
  await requireDeletePassword(deletePassword, `${actor.id}:${clientIp}`);
  const validPin = assistantPinSchema.parse(newPin);
  const assistantPinHash = await hashPassword(validPin);

  return serialized(async () => {
    const active = (await readCollection("users")).find(
      (item) => item.id === actor.id && !item.disabled && item.role === "admin",
    );
    if (!active) throw new AppError(403, "פעולה זו זמינה למנהלי מערכת בלבד.");
    const settings = await readCollection("settings");
    await writeCollection("settings", {
      ...settings,
      assistantPinHash,
      updatedAt: new Date().toISOString(),
    });
    await audit(actor.id, "assistant-pin-change", "settings", "assistant-pin");
    return { ok: true };
  }, "auth");
}

export async function createAssistantSessionCookieValue(portalToken: string): Promise<string> {
  const settings = await readCollection("settings");
  if (!settings.assistantPortalToken || !constantTimeEquals(portalToken, settings.assistantPortalToken)) {
    throw new AppError(404, "קישור הפורטל אינו תקין.");
  }
  const pinMaterial = settings.assistantPinHash ?? `default:${DEFAULT_ASSISTANT_PIN}`;
  const exp = Date.now() + ASSISTANT_SESSION_TTL_MS;
  const nonce = randomBytes(12).toString("base64url");
  const payload = `${exp}.${nonce}`;
  const sig = createHmac("sha256", getSigningSecret(settings.assistantPortalToken, pinMaterial))
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export async function verifyAssistantSessionCookie(
  cookieValue: string | undefined,
  expectedToken?: string,
): Promise<{ ok: true; token: string } | null> {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 3) return null;
  const [expRaw, nonce, sig] = parts;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= Date.now() || !nonce || !sig) return null;

  const settings = await readCollection("settings");
  const currentToken = settings.assistantPortalToken;
  if (!currentToken) return null;
  if (expectedToken && !constantTimeEquals(expectedToken, currentToken)) {
    return null;
  }

  const pinMaterial = settings.assistantPinHash ?? `default:${DEFAULT_ASSISTANT_PIN}`;
  const payload = `${expRaw}.${nonce}`;
  const expectedSig = createHmac("sha256", getSigningSecret(currentToken, pinMaterial))
    .update(payload)
    .digest("base64url");

  if (!constantTimeEquals(sig, expectedSig)) return null;
  return { ok: true, token: currentToken };
}
