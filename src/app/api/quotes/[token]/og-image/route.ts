import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { getClientIp } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError } from "@/lib/errors";
import { getProposalHeroCutoutUrl } from "@/lib/catalog/coastal-assets";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { catalogModels } from "@/lib/json-db/queries";
import { quoteByToken } from "@/lib/quotes/service";
import { readBlobPhoto } from "@/lib/uploads/blob-images";
import { isHeicBuffer, normalizePhoto, readPhoto } from "@/lib/uploads/images";
import { readMongoPhoto } from "@/lib/uploads/mongo-images";
import type { CatalogModel } from "@/lib/validation/models";

export const dynamic = "force-dynamic";

type CachedOgEntry = {
  bytes: Uint8Array;
  expiresAt: number;
};

const OG_CACHE_MAX = 40;
const OG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const ogGlobal = globalThis as typeof globalThis & {
  cortezOgPngCache?: Map<string, CachedOgEntry>;
};
const ogPngCache = (ogGlobal.cortezOgPngCache ??= new Map());

function modelOgCacheKey(model: CatalogModel): string {
  return `${model.id}|${model.updatedAt}|${model.photos[0]?.id ?? ""}|${model.imageUrl ?? ""}`;
}

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024;

function isAllowedRemoteCatalogUrl(raw: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "cortez.co.il" && parsed.pathname.startsWith("/wp-content/uploads/")) {
    return parsed;
  }
  return null;
}

async function fetchSafeRemoteImage(rawUrl: string): Promise<Buffer | null> {
  let target = isAllowedRemoteCatalogUrl(rawUrl);
  if (!target) return null;

  for (let hop = 0; hop < 2; hop++) {
    const res = await fetch(target.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { Accept: "image/*" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      let nextUrl: URL;
      try {
        nextUrl = new URL(loc, target);
      } catch {
        return null;
      }
      const validated = isAllowedRemoteCatalogUrl(nextUrl.toString());
      if (!validated) return null;
      target = validated;
      continue;
    }
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ct.startsWith("image/")) return null;
    if (Number(res.headers.get("content-length")) > MAX_REMOTE_IMAGE_BYTES) return null;

    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.length;
        if (total > MAX_REMOTE_IMAGE_BYTES) {
          await reader.cancel().catch(() => undefined);
          return null;
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    if (total === 0) return null;
    return Buffer.concat(chunks.map((c) => Buffer.from(c)));
  }
  return null;
}

async function readSafePublicFile(relativeWebPath: string): Promise<Buffer | null> {
  if (!relativeWebPath.startsWith("/")) return null;
  const publicRoot = path.resolve(process.cwd(), "public");
  const cleanRel = relativeWebPath.split("?")[0]?.split("#")[0] ?? "";
  const resolved = path.resolve(publicRoot, "." + cleanRel);
  if (resolved !== publicRoot && !resolved.startsWith(publicRoot + path.sep)) {
    return null;
  }
  try {
    return await readFile(resolved);
  } catch {
    return null;
  }
}

async function loadOriginalCatalogImageBytes(model: CatalogModel): Promise<Buffer | null> {
  // 1. Prefer custom CRM-uploaded model photo ONLY when the model is published
  if (model.published !== false && model.photos.length > 0) {
    const firstPhoto = model.photos[0];
    try {
      const data = usesMongoStorage()
        ? await readMongoPhoto("models", firstPhoto.id)
        : usesBlobStorage()
          ? await readBlobPhoto("models", firstPhoto.id)
          : new Uint8Array(await readPhoto("models", firstPhoto.id));
      const arrayBuf = await new Response(data).arrayBuffer();
      if (arrayBuf.byteLength > 0) {
        return Buffer.from(arrayBuf);
      }
    } catch {
      // Fall through to official catalog imageUrl
    }
  }

  // 2. Original catalog image (strictly allowlisted cortez.co.il uploads or safe /public path)
  const primaryUrl = model.imageUrl?.trim() || model.galleryUrls?.[0]?.trim();
  if (primaryUrl) {
    if (primaryUrl.startsWith("https://") || primaryUrl.startsWith("http://")) {
      try {
        const buf = await fetchSafeRemoteImage(primaryUrl);
        if (buf && buf.length > 0) return buf;
      } catch {
        // Fall through to local catalog exhibit
      }
    } else if (primaryUrl.startsWith("/")) {
      const localBuf = await readSafePublicFile(primaryUrl);
      if (localBuf && localBuf.length > 0) return localBuf;
    }
  }

  // 3. Offline / fallback to local catalog studio exhibit image
  const exhibitPath = getProposalHeroCutoutUrl(model);
  if (exhibitPath && exhibitPath.startsWith("/")) {
    return await readSafePublicFile(exhibitPath);
  }

  return null;
}

/**
 * Serves the authentic original catalog image of the quoted model as a high-resolution PNG
 * for direct WhatsApp sharing, with bounded LRU memory caching so repeat quotes for the same
 * model return in <1ms without re-fetching or re-encoding via sharp.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    await consumeRateLimit(`quote-og:${getClientIp(request)}`, 60, 60_000);
  } catch (err) {
    if (err instanceof AppError) {
      return new NextResponse(err.message, { status: err.status });
    }
  }
  const { token } = await context.params;
  const quote = await quoteByToken(token);
  if (!quote) {
    return new NextResponse("Not found", { status: 404 });
  }

  const models = await catalogModels();
  const model =
    models.find((m) => m.id === quote.modelId)
    ?? models.find(
      (m) => m.name.toLocaleLowerCase("he") === quote.modelName.toLocaleLowerCase("he"),
    );

  if (!model) {
    return new NextResponse("Model not found", { status: 404 });
  }

  const cacheKey = modelOgCacheKey(model);
  const hit = ogPngCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    // Refresh LRU order
    ogPngCache.delete(cacheKey);
    ogPngCache.set(cacheKey, hit);
    return new NextResponse(Buffer.from(hit.bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  }

  try {
    const rawBytes = await loadOriginalCatalogImageBytes(model);
    if (!rawBytes) {
      return new NextResponse("Image not found", { status: 404 });
    }

    const decodedInput = isHeicBuffer(rawBytes)
      ? await normalizePhoto(rawBytes, "image/heic", true)
      : rawBytes;

    const pngBuffer = await sharp(decodedInput, { failOn: "none" })
      .rotate()
      .resize({
        width: 1200,
        height: 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#FFFFFF" })
      .png({ quality: 95, compressionLevel: 4 })
      .toBuffer();

    const bytes = new Uint8Array(pngBuffer);
    if (ogPngCache.size >= OG_CACHE_MAX) {
      const oldestKey = ogPngCache.keys().next().value;
      if (oldestKey) ogPngCache.delete(oldestKey);
    }
    ogPngCache.set(cacheKey, {
      bytes,
      expiresAt: Date.now() + OG_CACHE_TTL_MS,
    });

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return new NextResponse("Error generating image", { status: 500 });
  }
}
