import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { processAssistantContribution } from "@/lib/assistant/contribute";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    if (!verifySameOrigin(request)) {
      throw new AppError(403, "מקור הבקשה אינו מורשה.");
    }

    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) {
      throw new AppError(401, "יש להיכנס למערכת.");
    }

    const ip = getClientIp(request);
    await consumeRateLimit(`crm-ai-contribute:${user.id}:${ip}`, 30, 15 * 60 * 1000);

    const result = await processAssistantContribution(request, {
      id: user.id,
      name: user.name,
    });

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "crm-ai-contribute");
  }
}
