import { NextRequest, NextResponse } from "next/server";
import { safeApiErrorResponse } from "@/lib/api-guard";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { canViewInventory, getInventoryItem } from "@/lib/inventory/service";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { readBlobPhoto } from "@/lib/uploads/blob-images";
import { readPhoto } from "@/lib/uploads/images";
import { readMongoPhoto } from "@/lib/uploads/mongo-images";
import { uuid } from "@/lib/validation/models";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; photoId: string }> },
) {
  try {
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    if (!canViewInventory(user.role)) {
      throw new AppError(403, "לחשבון סוכן אין הרשאת גישה לתמונות המלאי.");
    }

    const { id, photoId } = await context.params;
    const item = await getInventoryItem(id, user);
    const parsedPhotoId = uuid.parse(photoId);
    if (!item.photo || item.photo.id !== parsedPhotoId) {
      throw new AppError(404, "התמונה לא נמצאה.");
    }

    const body = usesMongoStorage()
      ? await readMongoPhoto("inventory", item.photo.id)
      : usesBlobStorage()
        ? await readBlobPhoto("inventory", item.photo.id)
        : new Uint8Array(await readPhoto("inventory", item.photo.id));

    return new NextResponse(body, {
      headers: {
        "Content-Type": item.photo.type,
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:photo");
  }
}
