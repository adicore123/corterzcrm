import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import {
  ASSISTANT_SESSION_COOKIE,
  ASSISTANT_SESSION_TTL_MS,
  createAssistantSessionCookieValue,
  isValidAssistantPortalToken,
  verifyAssistantPin,
} from "@/lib/assistant/auth";
import { clearRateLimit, consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const ip = getClientIp(request);
    const bucketKey = `assistant-pin:${ip}`;

    await consumeRateLimit(
      bucketKey,
      6,
      15 * 60_000,
      "בוצעו יותר מדי ניסיונות כניסה שגויים. יש להמתין 15 דקות ולנסות שוב.",
    );

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const pin = typeof body?.pin === "string" ? body.pin.trim() : "";

    if (!token || !(await isValidAssistantPortalToken(token))) {
      throw new AppError(404, "הקישור אינו תקף או שפג תוקפו.");
    }
    if (!pin) {
      throw new AppError(400, "יש להזין קוד גישה.");
    }

    const pinValid = await verifyAssistantPin(pin);
    if (!pinValid) {
      throw new AppError(401, "קוד הגישה שגוי.");
    }

    await clearRateLimit(bucketKey);
    const cookieValue = await createAssistantSessionCookieValue(token);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ASSISTANT_SESSION_COOKIE, cookieValue, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.floor(ASSISTANT_SESSION_TTL_MS / 1000),
    });
    return response;
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:auth:post");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(ASSISTANT_SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return response;
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:auth:delete");
  }
}
