import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { readCollection } from "@/lib/json-db/store";
import { requireReadonlyApiKey } from "@/lib/readonly-api/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    await consumeRateLimit(`readonly-api:${ip}`, 120, 60_000, "Too many requests. Please slow down.");
    await requireReadonlyApiKey(request);

    const [faults, inventory, models] = await Promise.all([
      readCollection("faults"),
      readCollection("inventory"),
      readCollection("models"),
    ]);

    return NextResponse.json(
      {
        readOnly: true,
        scope: "assistant-safe",
        generatedAt: new Date().toISOString(),
        collections: {
          faults: faults.length,
          inventory: inventory.length,
          models: models.length,
        },
        endpoints: {
          all: "/api/readonly/all",
          faults: "/api/readonly/faults",
          inventory: "/api/readonly/inventory",
          models: "/api/readonly/models",
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Robots-Tag": "noindex",
        },
      },
    );
  } catch (error) {
    return safeApiErrorResponse(error, "readonly:index");
  }
}
