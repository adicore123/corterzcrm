import { NextRequest, NextResponse } from "next/server";
import { safeApiErrorResponse } from "@/lib/api-guard";
import { getUser, sessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { buildInventoryExcelBuffer } from "@/lib/inventory/excel";
import { canViewInventory, listInventoryItems } from "@/lib/inventory/service";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser(request.cookies.get(sessionCookie)?.value);
    if (!user) throw new AppError(401, "יש להיכנס למערכת.");
    if (!canViewInventory(user.role)) {
      throw new AppError(403, "לחשבון סוכן אין הרשאת ייצוא למלאי.");
    }

    const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLocaleLowerCase("he");
    const stock = request.nextUrl.searchParams.get("stock") ?? "all";

    let items = await listInventoryItems(user);
    if (stock === "in") items = items.filter((item) => item.quantity > 2);
    else if (stock === "low") items = items.filter((item) => item.quantity > 0 && item.quantity <= 2);
    else if (stock === "out") items = items.filter((item) => item.quantity === 0);

    if (q) {
      items = items.filter((item) => item.name.toLocaleLowerCase("he").includes(q));
    }

    const buffer = buildInventoryExcelBuffer(items);
    const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(new Date());
    const filename = `cortez-inventory-${stamp}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return safeApiErrorResponse(error, "inventory:export");
  }
}
