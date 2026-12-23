export const ACCEPT_PHOTO_GALLERY = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/*";
export const MAX_PHOTO_UPLOAD_BYTES = 20 * 1024 * 1024;

const supportedImages = ["image/jpeg", "image/png", "image/webp"];
const compressThresholdBytes = 220 * 1024;
const clientHeicMaxBytes = 10 * 1024 * 1024;

const heicBrands = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "heif",
  "heim",
  "heis",
  "hevm",
  "hevs",
]);

const allowedBlobContentTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/avif",
  "image/gif",
  "image/bmp",
  "image/tiff",
  "image/x-png",
  "application/octet-stream",
]);

export function sanitizeBlobContentType(rawType?: string | null): string {
  const normalized = (rawType || "")
    .split(";")[0]
    .trim()
    .toLowerCase()
    .replace("image/jpg", "image/jpeg")
    .replace("image/pjpeg", "image/jpeg")
    .replace("image/x-heic", "image/heic")
    .replace("image/x-heif", "image/heif");
  if (normalized && allowedBlobContentTypes.has(normalized)) return normalized;
  return "application/octet-stream";
}

export function inferPhotoMimeType(file: File, fromCamera: boolean): string {
  const raw = (file.type || "")
    .split(";")[0]
    .trim()
    .toLowerCase()
    .replace("image/jpg", "image/jpeg")
    .replace("image/pjpeg", "image/jpeg")
    .replace("image/x-heic", "image/heic")
    .replace("image/x-heif", "image/heif");
  if (raw && raw !== "application/octet-stream") return raw;
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".heic")) return "image/heic";
  if (name.endsWith(".heif")) return "image/heif";
  if (name.endsWith(".avif")) return "image/avif";
  if (name.endsWith(".gif")) return "image/gif";
  if (name.endsWith(".bmp")) return "image/bmp";
  if (name.endsWith(".tif") || name.endsWith(".tiff")) return "image/tiff";
  return fromCamera ? "image/jpeg" : "";
}

async function sniffImageMimeFromHeader(file: File): Promise<string> {
  try {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    if (head.length < 4) return "";
    // JPEG: FF D8 FF
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      head.length >= 8
      && head[0] === 0x89
      && head[1] === 0x50
      && head[2] === 0x4e
      && head[3] === 0x47
    ) {
      return "image/png";
    }
    // GIF: GIF8
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38) {
      return "image/gif";
    }
    // WebP: RIFF....WEBP
    if (
      head.length >= 12
      && head[0] === 0x52
      && head[1] === 0x49
      && head[2] === 0x46
      && head[3] === 0x46
      && head[8] === 0x57
      && head[9] === 0x45
      && head[10] === 0x42
      && head[11] === 0x50
    ) {
      return "image/webp";
    }
    // ISO BMFF (HEIC / HEIF / AVIF): ....ftyp<brand>
    if (
      head.length >= 12
      && head[4] === 0x66
      && head[5] === 0x74
      && head[6] === 0x79
      && head[7] === 0x70
    ) {
      const major = String.fromCharCode(head[8], head[9], head[10], head[11]).toLowerCase();
      if (major === "avif" || major === "avis") return "image/avif";
      if (heicBrands.has(major)) return "image/heic";
      const boxLimit = Math.min(head.length, 32);
      for (let offset = 16; offset + 4 <= boxLimit; offset += 4) {
        const brand = String.fromCharCode(
          head[offset],
          head[offset + 1],
          head[offset + 2],
          head[offset + 3],
        ).toLowerCase();
        if (brand === "avif" || brand === "avis") return "image/avif";
        if (heicBrands.has(brand)) return "image/heic";
      }
    }
    return "";
  } catch {
    return "";
  }
}

export async function detectHeicFile(file: File, inferred: string): Promise<boolean> {
  if (inferred === "image/heic" || inferred === "image/heif") return true;
  const sniffed = await sniffImageMimeFromHeader(file);
  return sniffed === "image/heic" || sniffed === "image/heif";
}

type DecodedImage = {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
};

async function decodeClientImage(file: Blob): Promise<DecodedImage> {
  try {
    // Use resizeWidth on large mobile shots (e.g. 48MP/108MP/200MP) to avoid 400MB+ bitmap RAM spikes.
    const bitmap =
      file.size > 1.8 * 1024 * 1024
        ? await createImageBitmap(file, {
            imageOrientation: "from-image",
            resizeWidth: 1920,
            resizeQuality: "high",
          })
            .catch(() => createImageBitmap(file, { imageOrientation: "from-image" }))
            .catch(() => createImageBitmap(file))
        : await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() =>
            createImageBitmap(file),
          );
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image load failed"));
        img.src = url;
        if (typeof img.decode === "function") {
          img.decode().then(resolve, () => undefined);
        }
      });
      return {
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
}

async function compressDecodedBlob(source: Blob, originalName: string): Promise<File> {
  const decoded = await decodeClientImage(source);
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1920 / Math.max(decoded.width, decoded.height, 1));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2d context");
    decoded.draw(context, width, height);
    let blob = await canvasToBlob(canvas, "image/webp", 0.82);
    // Safari does not encode WebP via canvas.toBlob and silently falls back to PNG — fall back to JPEG.
    if (!blob || blob.type !== "image/webp" || blob.size > 4_000_000) {
      blob = await canvasToBlob(canvas, "image/jpeg", 0.82);
    }
    if (blob && blob.size > 4_000_000) {
      blob = await canvasToBlob(canvas, "image/jpeg", 0.72);
    }
    if (!blob || blob.size > MAX_PHOTO_UPLOAD_BYTES) throw new Error("Canvas export failed");
    const ext = blob.type === "image/jpeg" ? ".jpg" : ".webp";
    const baseName = (originalName || "photo").replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], baseName.slice(0, 245) + ext, { type: blob.type });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    decoded.cleanup();
  }
}

export type PreparedClientPhoto = {
  file: File;
  needsServerDecode?: boolean;
};

/**
 * Mobile-safe photo normalization pipeline shared across Repairs, Standards, Models, Faults, and Inventory:
 * - Handles Samsung/iPhone 48MP–200MP camera captures without RAM spikes
 * - Detects HEIC/HEIF via MIME, filename, and ISO BMFF magic bytes (`heic-to/next` + server fallback)
 * - Falls back from WebP to JPEG on iOS Safari
 * - Always snapshots file bytes into an in-memory File so Android content:// handles never expire before submit
 */
export async function prepareClientImage(
  file: File,
  fromCamera = false,
): Promise<PreparedClientPhoto | null> {
  if (file.size <= 0) return null;
  let inferred = inferPhotoMimeType(file, fromCamera);
  const sniffed = await sniffImageMimeFromHeader(file);
  if (sniffed && (!inferred || sniffed === "image/heic" || sniffed === "image/avif")) {
    inferred = sniffed;
  }

  const isHeic = inferred === "image/heic" || inferred === "image/heif";
  if (isHeic) {
    if (file.size <= clientHeicMaxBytes) {
      try {
        const { heicTo } = await import("heic-to/next");
        const converted = await heicTo({ blob: file, type: "image/jpeg", quality: 0.86 });
        const blob = Array.isArray(converted) ? converted[0] : converted;
        if (blob) {
          const compressed = await compressDecodedBlob(blob, file.name || "photo.heic");
          return { file: compressed };
        }
      } catch {
        // Fall through to server-side HEIC decoding.
      }
    }
    if (file.size <= MAX_PHOTO_UPLOAD_BYTES) {
      const buffer = await file.arrayBuffer().catch(() => null);
      if (!buffer) return null;
      return {
        file: new File([buffer], file.name || "photo.heic", { type: "image/heic" }),
        needsServerDecode: true,
      };
    }
    return null;
  }

  const supported = supportedImages.includes(inferred);
  if (!fromCamera && supported && file.size <= compressThresholdBytes) {
    // Snapshot bytes immediately so Android content:// handles remain readable until submit.
    const buffer = await file.arrayBuffer().catch(() => null);
    if (!buffer) return null;
    return {
      file: new File([buffer], file.name || "photo.jpg", {
        type: sanitizeBlobContentType(inferred),
      }),
    };
  }
  if (!supported && !inferred.startsWith("image/")) return null;
  try {
    return { file: await compressDecodedBlob(file, file.name || "photo") };
  } catch {
    if (file.size <= MAX_PHOTO_UPLOAD_BYTES) {
      const buffer = await file.arrayBuffer().catch(() => null);
      if (!buffer) return null;
      return {
        file: new File([buffer], file.name || "photo.jpg", {
          type: sanitizeBlobContentType(inferred),
        }),
      };
    }
    return null;
  }
}
