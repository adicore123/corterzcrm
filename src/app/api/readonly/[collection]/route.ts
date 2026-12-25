import { NextRequest, NextResponse } from "next/server";
import { getClientIp, safeApiErrorResponse } from "@/lib/api-guard";
import {
  matchedAllGroups,
  matchesTokenGroup,
  normalizeText,
  tokenizeExpanded,
} from "@/lib/assistant/nlp";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";
import { checkInventoryAvailabilityForAi } from "@/lib/inventory/service";
import { readCollection } from "@/lib/json-db/store";
import { requireReadonlyApiKey } from "@/lib/readonly-api/auth";

export const runtime = "nodejs";

function parsePagination(request: NextRequest, defaultLimit = 200) {
  const limitRaw = Number(request.nextUrl.searchParams.get("limit") ?? defaultLimit);
  const offsetRaw = Number(request.nextUrl.searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.trunc(limitRaw)), 500) : defaultLimit;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0;
  return { limit, offset };
}

function getSafeFaults(
  guides: Awaited<ReturnType<typeof readCollection<"faults">>>,
  query?: string,
  errorCode?: string,
) {
  const queryGroups = tokenizeExpanded(query);
  const codeNeedle = normalizeText(errorCode ?? "");

  return guides
    .filter((guide) => {
      const hay = normalizeText(
        [
          guide.model,
          guide.device,
          guide.summary,
          guide.unlockInstructions,
          guide.notes,
          ...guide.commonFaults.map((f) => `${f.code} ${f.title} ${f.symptoms} ${f.solution}`),
        ].join(" "),
      );
      if (codeNeedle) {
        const hasCode =
          guide.commonFaults.some((f) => normalizeText(f.code).includes(codeNeedle)) ||
          hay.includes(codeNeedle);
        if (!hasCode) return false;
      }
      if (queryGroups.length > 0 && !matchedAllGroups(queryGroups, hay)) {
        return false;
      }
      return true;
    })
    .map((guide) => ({
      id: guide.id,
      model: guide.model,
      device: guide.device,
      summary: guide.summary,
      unlockInstructions: guide.unlockInstructions,
      notes: guide.notes,
      commonFaults: guide.commonFaults,
      videoLinks: guide.videoLinks,
      photos: guide.photos.map((photo) => ({
        id: photo.id,
        name: photo.name,
        url: `/api/readonly/media/faults/${guide.id}/${photo.id}`,
      })),
      attachments: (guide.attachments ?? []).map((att) => ({
        id: att.id,
        name: att.name,
        kind: att.kind,
        type: att.type,
        bytes: att.bytes,
      })),
      createdAt: guide.createdAt,
      updatedAt: guide.updatedAt,
    }));
}

async function getSafeInventory(query?: string, statusFilter?: string) {
  // Always uses safe AI projection — NEVER exposes costPriceAgorot or warehouse valuation
  const all = await checkInventoryAvailabilityForAi();
  const queryGroups = tokenizeExpanded(query);

  return all
    .filter((item) => {
      if (
        statusFilter &&
        (statusFilter === "in_stock" || statusFilter === "low_stock" || statusFilter === "out_of_stock") &&
        item.status !== statusFilter
      ) {
        return false;
      }
      if (queryGroups.length === 0) return true;
      const hay = normalizeText(item.name);
      return queryGroups.every((group) => matchesTokenGroup(hay, group));
    })
    .map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      status: item.status,
      inStock: item.inStock,
      photoUrl: item.photoId ? `/api/readonly/media/inventory/${item.id}/${item.photoId}` : null,
      updatedAt: item.updatedAt,
    }));
}

function getSafeModels(
  models: Awaited<ReturnType<typeof readCollection<"models">>>,
  query?: string,
  device?: string,
  maxPrice?: number,
) {
  const queryGroups = tokenizeExpanded(query);
  const deviceNorm = normalizeText(device ?? "");

  return models
    .filter((model) => {
      if (deviceNorm && normalizeText(model.device) !== deviceNorm) return false;
      if (typeof maxPrice === "number" && (typeof model.msrp !== "number" || model.msrp > maxPrice)) {
        return false;
      }
      if (queryGroups.length === 0) return true;
      const hay = normalizeText(
        [
          model.name,
          model.device,
          model.summary ?? "",
          model.publicDescription ?? "",
          ...(model.specs ?? []).map((s) => `${s.label} ${s.value}`),
        ].join(" "),
      );
      return matchedAllGroups(queryGroups, hay);
    })
    .map((model) => ({
      id: model.id,
      name: model.name,
      device: model.device,
      summary: model.summary ?? model.publicDescription ?? "",
      msrp: model.msrp ?? null,
      dimensions: model.dimensions ?? "",
      foldedDimensions: model.foldedDimensions ?? "",
      metrics: model.metrics ?? null,
      specs: model.specs ?? [],
      photos:
        model.photos.length > 0
          ? model.photos.map((photo) => ({
              id: photo.id,
              name: photo.name,
              url: `/api/readonly/media/models/${model.id}/${photo.id}`,
            }))
          : model.imageUrl
            ? [{ id: `img-${model.id}`, name: model.name, url: model.imageUrl }]
            : [],
      updatedAt: model.updatedAt,
    }));
}

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ collection: string }> },
) {
  try {
    const ip = getClientIp(request);
    await consumeRateLimit(`readonly-api:${ip}`, 120, 60_000, "Too many requests. Please slow down.");
    await requireReadonlyApiKey(request);

    const { collection } = await context.params;
    const q = request.nextUrl.searchParams.get("q") ?? undefined;
    const errorCode = request.nextUrl.searchParams.get("errorCode") ?? undefined;
    const status = request.nextUrl.searchParams.get("status") ?? undefined;
    const device = request.nextUrl.searchParams.get("device") ?? undefined;
    const maxPriceParam = request.nextUrl.searchParams.get("maxPrice");
    const maxPrice = maxPriceParam && Number.isFinite(Number(maxPriceParam)) ? Number(maxPriceParam) : undefined;
    const { limit, offset } = parsePagination(request);

    if (collection === "all") {
      const [rawFaults, safeInventory, rawModels] = await Promise.all([
        readCollection("faults"),
        getSafeInventory(q, status),
        readCollection("models"),
      ]);
      const safeFaults = getSafeFaults(rawFaults, q, errorCode);
      const safeModels = getSafeModels(rawModels, q, device, maxPrice);

      return NextResponse.json(
        {
          readOnly: true,
          generatedAt: new Date().toISOString(),
          counts: {
            faults: safeFaults.length,
            inventory: safeInventory.length,
            models: safeModels.length,
          },
          faults: safeFaults,
          inventory: safeInventory,
          models: safeModels,
        },
        { headers: HEADERS },
      );
    }

    if (collection === "faults") {
      const rawFaults = await readCollection("faults");
      const all = getSafeFaults(rawFaults, q, errorCode);
      return NextResponse.json(
        {
          readOnly: true,
          collection: "faults",
          total: all.length,
          limit,
          offset,
          items: all.slice(offset, offset + limit),
        },
        { headers: HEADERS },
      );
    }

    if (collection === "inventory") {
      const all = await getSafeInventory(q, status);
      return NextResponse.json(
        {
          readOnly: true,
          collection: "inventory",
          total: all.length,
          limit,
          offset,
          items: all.slice(offset, offset + limit),
        },
        { headers: HEADERS },
      );
    }

    if (collection === "models") {
      const rawModels = await readCollection("models");
      const all = getSafeModels(rawModels, q, device, maxPrice);
      return NextResponse.json(
        {
          readOnly: true,
          collection: "models",
          total: all.length,
          limit,
          offset,
          items: all.slice(offset, offset + limit),
        },
        { headers: HEADERS },
      );
    }

    throw new AppError(404, "Collection not available in read-only API.");
  } catch (error) {
    return safeApiErrorResponse(error, "readonly:collection");
  }
}
