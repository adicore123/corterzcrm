import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  gateway,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { NextRequest } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { ASSISTANT_SESSION_COOKIE, verifyAssistantSessionCookie } from "@/lib/assistant/auth";
import { ASSISTANT_SYSTEM_PROMPT, assistantTools } from "@/lib/assistant/tools";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 60;

const DEFAULT_ASSISTANT_MODEL = "google/gemini-3.8-flash";
const MAX_HISTORY_MESSAGES = 24;

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const session = await verifyAssistantSessionCookie(
      request.cookies.get(ASSISTANT_SESSION_COOKIE)?.value,
    );
    if (!session) {
      throw new AppError(401, "פג תוקף החיבור לפורטל. יש להזין את קוד הגישה מחדש.");
    }

    const ip = getClientIp(request);
    await consumeRateLimit(
      `assistant-chat:${ip}`,
      30,
      10 * 60_000,
      "בוצעו יותר מדי פניות בזמן קצר. יש להמתין מספר דקות.",
    );

    const body = (await request.json().catch(() => null)) as { messages?: unknown } | null;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      throw new AppError(400, "לא התקבלה הודעה תקינה.");
    }

    const recentMessages = (body.messages as UIMessage[]).slice(-MAX_HISTORY_MESSAGES);
    const modelId = process.env.CORTEZ_ASSISTANT_MODEL?.trim() || DEFAULT_ASSISTANT_MODEL;

    const result = streamText({
      model: gateway(modelId),
      system: ASSISTANT_SYSTEM_PROMPT,
      messages: await convertToModelMessages(recentMessages),
      tools: assistantTools,
      stopWhen: isStepCount(5),
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream }),
    });
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:chat");
  }
}
