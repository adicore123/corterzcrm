import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { ASSISTANT_SESSION_COOKIE, verifyAssistantSessionCookie } from "@/lib/assistant/auth";
import { processAssistantContribution } from "@/lib/assistant/contribute";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    if (!verifySameOrigin(request)) {
      throw new AppError(403, "מקור הבקשה אינו מורשה.");
    }

    const sessionCookieValue = request.cookies.get(ASSISTANT_SESSION_COOKIE)?.value;
    const session = await verifyAssistantSessionCookie(sessionCookieValue);
    if (!session) {
      throw new AppError(401, "נדרש קוד גישה תקף כדי להעלות מידע למאגר.");
    }

    const ip = getClientIp(request);
    await consumeRateLimit(`assistant-contribute:${ip}`, 20, 15 * 60 * 1000);

    const result = await processAssistantContribution(request, {
      id: "assistant-portal",
      name: "סוכן (פורטל AI)",
    });

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "assistant-contribute");
  }
}
