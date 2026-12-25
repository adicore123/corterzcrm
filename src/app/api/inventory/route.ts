import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { createInventoryItem, listInventoryItems } from "@/lib/inventory/service";
import { maxImageBytes } from "@/lib/uploads/images";

export const runtime = "nodejs";
export const maxDuration = 60;
const privateHeaders = { "Cache-Control": "private, no-store" };

async function requireAuth(request: NextRequest) {
  const user = await getUser(request.cookies.get(sessionCookie)?.value);
  if (!user) throw new AppError(401, "יש להיכנס למערכת.");
  return user;
}

async function parseInventoryPayload(request: NextRequest): Promise<{
  value: unknown;
  file?: File;
}> {
  const type = request.headers.get("content-type") ?? "";
  if (/^multipart\/form-data\b/i.test(type)) {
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

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const items = await listInventoryItems(user);
    return NextResponse.json(items, { headers: privateHeaders });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:list");
  }
}

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await requireAuth(request);
    await consumeRateLimit(`inventory:create:${user.id}:${getClientIp(request)}`, 60, 5 * 60_000);
    const { value, file } = await parseInventoryPayload(request);
    const created = await createInventoryItem(value, file, user);
    return NextResponse.json(created, { status: 201, headers: privateHeaders });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:create");
  }
}
