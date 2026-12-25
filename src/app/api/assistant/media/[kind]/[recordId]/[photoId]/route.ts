import { NextRequest, NextResponse } from "next/server";
import { safeApiErrorResponse } from "@/lib/api-guard";
import { ASSISTANT_SESSION_COOKIE, verifyAssistantSessionCookie } from "@/lib/assistant/auth";
import { AppError } from "@/lib/errors";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { readMongoDocById } from "@/lib/json-db/mongo-store";
import { readCollection } from "@/lib/json-db/store";
import { readBlobPhoto } from "@/lib/uploads/blob-images";
import { readPhoto } from "@/lib/uploads/images";
import { readMongoPhoto } from "@/lib/uploads/mongo-images";
import { uuid, type Photo } from "@/lib/validation/models";

export const runtime = "nodejs";

type AllowedKind = "faults" | "models" | "inventory";

function parseAllowedKind(raw: string): AllowedKind {
  if (raw === "faults" || raw === "models" || raw === "inventory") {
    return raw;
  }
  throw new AppError(404, "התמונה לא נמצאה.");
}

async function findRecordPhoto(kind: AllowedKind, recordId: string, photoId: string): Promise<Photo | null> {
  if (kind === "inventory") {
    const item = usesMongoStorage()
      ? await readMongoDocById("inventory", recordId)
      : (await readCollection("inventory")).find((entry) => entry.id === recordId);
    if (!item?.photo || item.photo.id !== photoId) return null;
    return item.photo;
  }

  if (kind === "faults") {
    const guide = usesMongoStorage()
      ? await readMongoDocById("faults", recordId)
      : (await readCollection("faults")).find((entry) => entry.id === recordId);
    if (!guide) return null;
    return guide.photos.find((p) => p.id === photoId) ?? null;
  }

  const model = usesMongoStorage()
    ? await readMongoDocById("models", recordId)
    : (await readCollection("models")).find((entry) => entry.id === recordId);
  if (!model) return null;
  return model.photos.find((p) => p.id === photoId) ?? null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ kind: string; recordId: string; photoId: string }> },
) {
  try {
    const session = await verifyAssistantSessionCookie(
      request.cookies.get(ASSISTANT_SESSION_COOKIE)?.value,
    );
    if (!session) {
      throw new AppError(401, "יש להזין את קוד הגישה לפורטל.");
    }

    const { kind: rawKind, recordId, photoId } = await context.params;
    const kind = parseAllowedKind(rawKind);
    const safeRecordId = uuid.parse(recordId);
    const safePhotoId = uuid.parse(photoId);

    const photo = await findRecordPhoto(kind, safeRecordId, safePhotoId);
    if (!photo) {
      throw new AppError(404, "התמונה לא נמצאה.");
    }

    const body = usesMongoStorage()
      ? await readMongoPhoto(kind, photo.id)
      : usesBlobStorage()
        ? await readBlobPhoto(kind, photo.id)
        : new Uint8Array(await readPhoto(kind, photo.id));

    return new NextResponse(body, {
      headers: {
        "Content-Type": photo.type,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:media");
  }
}
