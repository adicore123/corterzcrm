import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { executeCrmAiAction } from "@/lib/assistant/crm-actions";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");

    await consumeRateLimit(
      `crm-ai-exec:${user.id}:${getClientIp(request)}`,
      30,
      5 * 60_000,
      "בוצעו יותר מדי פעולות בזמן קצר. יש להמתין מספר דקות.",
    );

    const result = await executeCrmAiAction(await request.json(), user);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "crm-ai:execute");
  }
}
