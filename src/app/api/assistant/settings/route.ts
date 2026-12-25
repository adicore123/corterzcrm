import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { changeAssistantPin, rotateAssistantPortalToken } from "@/lib/assistant/auth";
import { getUser, requireAdmin, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";

export async function PATCH(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    requireAdmin(user);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      throw new AppError(400, "בקשה לא תקינה.");
    }

    if (body.action === "rotate-token") {
      const token = await rotateAssistantPortalToken(user);
      return NextResponse.json({ token });
    }

    if (body.action === "change-pin") {
      const deletePassword = typeof body.deletePassword === "string" ? body.deletePassword : "";
      const newPin = typeof body.newPin === "string" ? body.newPin : "";
      await changeAssistantPin(deletePassword, newPin, user, getClientIp(request));
      return NextResponse.json({ ok: true });
    }

    throw new AppError(400, "פעולה לא נתמכת.");
  } catch (error) {
    return safeApiErrorResponse(error, "assistant:settings");
  }
}
