import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "./errors";

function firstIpFromList(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const first = headerValue.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

export function getClientIp(request: NextRequest | Request): string {
  // On Vercel, x-vercel-forwarded-for is overwritten at the edge and cannot be spoofed by clients.
  const vercelIp = firstIpFromList(request.headers.get("x-vercel-forwarded-for"));
  if (vercelIp) return vercelIp;

  if (process.env.VERCEL === "1") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);
    const forwarded = firstIpFromList(request.headers.get("x-forwarded-for"));
    if (forwarded) return forwarded;
  } else {
    // Outside Vercel, prefer right-most proxy hop in x-forwarded-for over client-controlled left-most entry
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const lastHop = parts[parts.length - 1];
      if (lastHop) return lastHop.slice(0, 64);
    }
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);
  }
  return "local";
}

function normalizeHostOnly(rawHost: string): string {
  return rawHost.trim().toLowerCase().replace(/:\d+$/, "");
}

function isTrustedForwardedHost(rawHost: string | undefined): boolean {
  if (!rawHost) return false;
  // On Vercel infrastructure, x-forwarded-host is set by Vercel's edge router.
  if (process.env.VERCEL === "1") return true;

  const clean = normalizeHostOnly(rawHost);
  if (!clean || /[^a-z0-9.-]/.test(clean)) return false;

  if (clean === "localhost" || clean === "127.0.0.1") return true;
  if (clean === "cortez.co.il" || clean.endsWith(".cortez.co.il")) return true;
  if (clean.endsWith(".vercel.app")) return true;

  const envHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ];
  for (const envHost of envHosts) {
    if (envHost && normalizeHostOnly(envHost) === clean) return true;
  }
  if (process.env.CORTEZ_ORIGIN) {
    try {
      if (normalizeHostOnly(new URL(process.env.CORTEZ_ORIGIN).host) === clean) return true;
    } catch {
      // ignore malformed env
    }
  }
  return false;
}

/**
 * Resolves a trusted public origin from server configuration (never from untrusted client Host headers)
 * for OpenGraph and external metadata links.
 */
export function resolveSafePublicOrigin(): string | null {
  if (process.env.CORTEZ_ORIGIN) {
    try {
      return new URL(process.env.CORTEZ_ORIGIN).origin;
    } catch {
      // fall through
    }
  }
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (prodHost && /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(prodHost)) {
    return `https://${prodHost}`;
  }
  return null;
}

export function verifySameOrigin(request: NextRequest): string {
  const originHeader = request.headers.get("origin");
  if (!originHeader || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError(403, "מקור הבקשה אינו מורשה.");
  }

  let actualOrigin: string;
  try {
    actualOrigin = new URL(originHeader).origin;
  } catch {
    throw new AppError(403, "מקור הבקשה אינו מורשה.");
  }

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const safeProto =
    forwardedProto === "https" || forwardedProto === "http" ? `${forwardedProto}:` : null;
  const protocol =
    process.env.VERCEL === "1"
      ? "https:"
      : safeProto ?? request.nextUrl.protocol;

  const allowedOrigins = new Set<string>();
  if (process.env.CORTEZ_ORIGIN) {
    try {
      allowedOrigins.add(new URL(process.env.CORTEZ_ORIGIN).origin);
    } catch {
      // Ignore malformed env value
    }
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const candidates = [
    isTrustedForwardedHost(forwardedHost) ? forwardedHost : undefined,
    request.headers.get("host")?.trim(),
    request.nextUrl.host,
  ];
  for (const host of candidates) {
    if (!host) continue;
    try {
      allowedOrigins.add(new URL(`${protocol}//${host}`).origin);
    } catch {
      // Ignore malformed host header
    }
  }

  if (!allowedOrigins.has(actualOrigin)) {
    throw new AppError(403, "מקור הבקשה אינו מורשה.");
  }
  return actualOrigin;
}

export function safeApiErrorResponse(
  error: unknown,
  routeLabel: string,
  headers: Record<string, string> = { "Cache-Control": "private, no-store" },
) {
  if (error instanceof AppError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers });
  }
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const message =
      issue?.code === "invalid_value" || issue?.code === "invalid_type"
        ? "אחד השדות חסר או מכיל ערך לא תקין."
        : issue?.message;
    return NextResponse.json(
      { error: message ?? "הנתונים שנשלחו אינם תקינים." },
      { status: 400, headers },
    );
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "מבנה הבקשה (JSON) אינו תקין." }, { status: 400, headers });
  }

  const errorId = randomUUID().slice(0, 8);
  console.error(`[cortez][${routeLabel}][err:${errorId}] Unhandled API error`, {
    name: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
  });
  return NextResponse.json(
    { error: "אירעה שגיאה בשרת. יש לנסות שוב או לפנות למנהל המערכת.", errorId },
    { status: 500, headers },
  );
}
