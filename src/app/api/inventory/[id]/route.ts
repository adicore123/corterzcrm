import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { deleteInventoryItem, updateInventoryItem } from "@/lib/inventory/service";
import { maxImageBytes } from "@/lib/uploads/images";

export const runtime = "nodejs";
export const maxDuration = 60;
const privateHeaders = { "Cache-Control": "private, no-store" };

async function requireAuth(request: NextRequest) {
  const user = await getUser(request.cookies.get(sessionCookie)?.value);
  if (!user) throw new AppError(401, "יש להיכנס למערכת.");
  return user;
}

async function parseUpdatePayload(request: NextRequest): Promise<{
  value: unknown;
  file?: File;
}> {
  const type = request.headers.get("content-type") ?? "";
  if (type.toLowerCase().startsWith("multipart/form-data;")) {
    const contentLength = Number(request.headers.get("content-length"));
    if (contentLength > maxImageBytes + 256 * 1024) {
      throw new AppError(413, "התמונה גדולה מדי. יש לבחור תמונה של עד 20 מ״ב.");
    }
    const formData = await request.formData();
    const rawPayload = formData.get("payload");
    const photoEntry = formData.get("photo");
    if (typeof rawPayload !== "string" || rawPayload.length > 128 * 1024) {
      throw new AppError(400, "לא ניתן לקרוא את הנתונים שנשלחו.");
    }
    const file = photoEntry instanceof File && photoEntry.size > 0 ? photoEntry : undefined;
    try {
      return { value: JSON.parse(rawPayload) as unknown, file };
    } catch {
      throw new AppError(400, "לא ניתן לקרוא את הנתונים שנשלחו.");
    }
  }
  if (/^application\/json(?:;|$)/i.test(type)) {
    try {
      return { value: (await request.json()) as unknown };
    } catch {
      throw new AppError(400, "לא ניתן לקרוא את הנתונים שנשלחו.");
    }
  }
  throw new AppError(415, "פורמט הבקשה אינו נתמך.");
}

async function handleUpdate(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth(request);
    const { id } = await context.params;
    await consumeRateLimit(`inventory:update:${user.id}:${getClientIp(request)}`, 120, 5 * 60_000);
    const { value, file } = await parseUpdatePayload(request);
    const updated = await updateInventoryItem(id, value, file, user);
    return NextResponse.json(updated, { headers: privateHeaders });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:update");
  }
}

export const PUT = handleUpdate;
export const PATCH = handleUpdate;

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth(request);
    const { id } = await context.params;
    const raw = (await request.json().catch(() => ({}))) as unknown;
    const { deletePassword } = z
      .object({
        deletePassword: z
          .string()
          .trim()
          .min(1, "יש להזין סיסמת מחיקה.")
          .max(64, "סיסמת המחיקה ארוכה מדי."),
      })
      .parse(raw);

    await deleteInventoryItem(id, deletePassword, user, `${user.id}:${getClientIp(request)}`);
    return NextResponse.json({ ok: true }, { headers: privateHeaders });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:delete");
  }
}
