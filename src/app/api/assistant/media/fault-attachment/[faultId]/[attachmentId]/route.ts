import { NextRequest } from "next/server";
import { safeApiErrorResponse } from "@/lib/api-guard";
import { ASSISTANT_SESSION_COOKIE, verifyAssistantSessionCookie } from "@/lib/assistant/auth";
import { AppError } from "@/lib/errors";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { readMongoDocById } from "@/lib/json-db/mongo-store";
import { readCollection } from "@/lib/json-db/store";
import { serveAttachmentResponse } from "@/lib/uploads/attachments";
import { uuid } from "@/lib/validation/models";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ faultId: string; attachmentId: string }> },
) {
  try {
    const session = await verifyAssistantSessionCookie(
      request.cookies.get(ASSISTANT_SESSION_COOKIE)?.value,
    );
    if (!session) {
      throw new AppError(401, "יש להזין את קוד הגישה לפורטל.");
    }

    const { faultId, attachmentId } = await context.params;
    const safeFaultId = uuid.parse(faultId);
    const safeAttachmentId = uuid.parse(attachmentId);

    const guide = usesMongoStorage()
      ? await readMongoDocById("faults", safeFaultId)
      : (await readCollection("faults")).find((entry) => entry.id === safeFaultId);

    if (!guide) {
      throw new AppError(404, "הקובץ לא נמצא.");
    }

    const attachment = (guide.attachments ?? []).find((item) => item.id === safeAttachmentId);
    if (!attachment) {
      throw new AppError(404, "הקובץ לא נמצא.");
    }

    const forceDownload = request.nextUrl.searchParams.get("download") === "1";
    return await serveAttachmentResponse(attachment, request, forceDownload);
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:media:fault-attachment");
  }
}
