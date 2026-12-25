import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { readMongoDocById } from "@/lib/json-db/mongo-store";
import { readCollection } from "@/lib/json-db/store";
import { requireReadonlyApiKey } from "@/lib/readonly-api/auth";
import { readBlobPhoto } from "@/lib/uploads/blob-images";
import { readPhoto } from "@/lib/uploads/images";
import { readMongoPhoto } from "@/lib/uploads/mongo-images";
import { uuid, type Photo } from "@/lib/validation/models";

export const runtime = "nodejs";

type AllowedKind = "faults" | "models" | "inventory";

function parseKind(raw: string): AllowedKind {
  if (raw === "faults" || raw === "models" || raw === "inventory") return raw;
  throw new AppError(404, "Photo not found.");
}

async function findPhoto(kind: AllowedKind, recordId: string, photoId: string): Promise<Photo | null> {
  if (kind === "inventory") {
    const item = usesMongoStorage()
      ? await readMongoDocById("inventory", recordId)
      : (await readCollection("inventory")).find((entry) => entry.id === recordId);
    return item?.photo?.id === photoId ? item.photo : null;
  }
  if (kind === "faults") {
    const guide = usesMongoStorage()
      ? await readMongoDocById("faults", recordId)
      : (await readCollection("faults")).find((entry) => entry.id === recordId);
    return guide?.photos.find((p) => p.id === photoId) ?? null;
  }
  const model = usesMongoStorage()
    ? await readMongoDocById("models", recordId)
    : (await readCollection("models")).find((entry) => entry.id === recordId);
  return model?.photos.find((p) => p.id === photoId) ?? null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ kind: string; recordId: string; photoId: string }> },
) {
  try {
    const ip = getClientIp(request);
    await consumeRateLimit(`readonly-api:${ip}`, 180, 60_000, "Too many requests.");
    await requireReadonlyApiKey(request);

    const { kind: rawKind, recordId, photoId } = await context.params;
    const kind = parseKind(rawKind);
    const safeRecordId = uuid.parse(recordId);
    const safePhotoId = uuid.parse(photoId);

    const photo = await findPhoto(kind, safeRecordId, safePhotoId);
    if (!photo) throw new AppError(404, "Photo not found.");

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
    return safeApiErrorResponse(error, "readonly:media");
  }
}
