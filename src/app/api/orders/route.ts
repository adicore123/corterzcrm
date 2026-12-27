import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse, verifySameOrigin } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { createOrder, listOrdersForUser } from "@/lib/orders/service";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    const fresh = request.nextUrl.searchParams.get("live") === "1";
    const orders = await listOrdersForUser(user, { fresh });
    return NextResponse.json(
      {
        orders,
        serverTime: new Date().toISOString(),
      },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (error) {
    return safeApiErrorResponse(error, "orders:list");
  }
}

export async function POST(request: NextRequest) {
  try {
    verifySameOrigin(request);
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    await consumeRateLimit(`order-create:${user.id}:${getClientIp(request)}`, 40, 5 * 60_000);
    const order = await createOrder(await request.json(), user);
    return NextResponse.json(order, {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "orders:create");
  }
}
