import { NextRequest, NextResponse } from "next/server";
import { safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { getUser, requireAdmin, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { rotateReadonlyApiKey } from "@/lib/readonly-api/auth";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    requireAdmin(user);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.action !== "rotate-key") {
      throw new AppError(400, "פעולה לא נתמכת.");
    }

    const apiKey = await rotateReadonlyApiKey(user);
    return NextResponse.json({ apiKey });
  } catch (error) {
    return safeApiErrorResponse(error, "readonly:settings");
  }
}
