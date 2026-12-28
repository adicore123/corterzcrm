import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { NextRequest } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { createCrmAssistantStream } from "@/lib/assistant/crm-engine";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");

    await consumeRateLimit(
      `crm-ai-chat:${user.id}:${getClientIp(request)}`,
      60,
      10 * 60_000,
      "בוצעו יותר מדי פניות בזמן קצר. יש להמתין מספר דקות.",
    );

    const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      throw new AppError(400, "לא התקבלה הודעה תקינה.");
    }

    const recentMessages = (body.messages as UIMessage[]).slice(-24);
    return createUIMessageStreamResponse({
      stream: createCrmAssistantStream(recentMessages, user),
    });
  } catch (error) {
    return safeApiErrorResponse(error, "crm-ai:chat");
  }
}
