import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { cloudPrefix, usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { audit, readCollection, serialized, writeCollection } from "@/lib/json-db/store";
import {
  assertSafeAttachmentHeader,
  maxAttachments,
  maxFileBytes,
  maxVideoBytes,
  resolveAttachmentMime,
  saveLocalAttachmentFile,
} from "@/lib/uploads/attachments";
import { maxImageBytes, maxPhotos, normalizePhoto, savePhotos } from "@/lib/uploads/images";
import { saveDirectMongoPhotos } from "@/lib/uploads/mongo-images";
import {
  devices,
  type Attachment,
  type CommonFault,
  type Device,
  type FaultGuide,
  type Photo,
} from "@/lib/validation/models";

const MAX_CONTRIBUTE_FILES = 5;
const MAX_TOTAL_BODY_BYTES = 45 * 1024 * 1024;

const contributionPayloadSchema = z.object({
  category: z.enum(["faults", "unlocks"]),
  model: z.string().trim().min(1, "יש להזין או לבחור שם דגם.").max(120),
  device: z.enum(devices),
  faultCode: z.string().trim().max(32).optional().default(""),
  faultTitle: z.string().trim().max(160).optional().default(""),
  details: z.string().trim().max(4000).optional().default(""),
});

export type ContributionResult = {
  guideId: string;
  model: string;
  device: Device;
  category: "faults" | "unlocks";
  createdNewGuide: boolean;
  addedPhotos: number;
  addedAttachments: number;
};

function normModelKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("he");
}

function isImageFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("image/") && type !== "image/svg+xml") return true;
  const name = (file.name || "").toLowerCase();
  return /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif|tiff?)$/.test(name);
}

function isVideoFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("video/")) return true;
  const name = (file.name || "").toLowerCase();
  return /\.(mp4|mov|webm|m4v|3gp)$/.test(name);
}

async function saveDirectBlobPhotos(files: File[]): Promise<Photo[]> {
  const saved: Photo[] = [];
  for (const file of files) {
    if (file.size <= 0 || file.size > maxImageBytes) {
      throw new AppError(400, "יש לבחור תמונות בגודל של עד 20 מ״ב לתמונה.");
    }
    const raw = Buffer.from(await file.arrayBuffer());
    const normalized = await normalizePhoto(raw, file.type, true);
    const id = randomUUID();
    const pathname = `${cloudPrefix}photos/faults/${id}.webp`;
    await put(pathname, normalized, {
      access: "private",
      contentType: "image/webp",
      addRandomSuffix: false,
    });
    saved.push({
      id,
      name: (file.name || "error-codes.jpg").trim().slice(0, 255),
      type: "image/webp",
      bytes: normalized.length,
    });
  }
  return saved;
}

async function saveDirectAttachment(file: File): Promise<Attachment> {
  const kind: "file" | "video" = isVideoFile(file) ? "video" : "file";
  const limit = kind === "video" ? maxVideoBytes : maxFileBytes;
  if (!file.size || file.size > limit) {
    throw new AppError(
      400,
      kind === "video"
        ? "גודל הסרטון חורג מהמותר (עד 100 מ״ב)."
        : "גודל הקובץ חורג מהמותר (עד 25 מ״ב).",
    );
  }
  const id = randomUUID();
  const safeName = (file.name || (kind === "video" ? "video.mp4" : "file.pdf"))
    .trim()
    .slice(0, 255);
  const resolvedType = resolveAttachmentMime(safeName, file.type, kind);
  const bytes = Buffer.from(await file.arrayBuffer());
  assertSafeAttachmentHeader(bytes.subarray(0, 256));

  if (usesBlobStorage()) {
    const pathname = `${cloudPrefix}attachments/faults/${id}`;
    await put(pathname, bytes, {
      access: "private",
      contentType: resolvedType,
      addRandomSuffix: false,
    });
    return { id, name: safeName, type: resolvedType, bytes: bytes.length, kind };
  }

  return saveLocalAttachmentFile(id, file, kind);
}

export async function processAssistantContribution(
  request: NextRequest,
  actor: { id: string; name: string },
): Promise<ContributionResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new AppError(415, "יש לשלוח את הנתונים כטופס קבצים.");
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_TOTAL_BODY_BYTES) {
    throw new AppError(413, "הקבצים גדולים מדי. ניתן להעלות עד 45 מ״ב בפעם אחת.");
  }

  const formData = await request.formData();
  const rawPayload = formData.get("payload");
  if (typeof rawPayload !== "string" || rawPayload.length > 64 * 1024) {
    throw new AppError(400, "חסרים פרטי שיוך (דגם, סוג כלי וסיווג).");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawPayload);
  } catch {
    throw new AppError(400, "לא ניתן לקרוא את פרטי השיוך שנשלחו.");
  }

  const parsed = contributionPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? "יש למלא דגם, סוג כלי וסיווג.");
  }
  const input = parsed.data;

  const rawFiles = formData.getAll("files").filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (rawFiles.length > MAX_CONTRIBUTE_FILES) {
    throw new AppError(400, `ניתן להעלות עד ${MAX_CONTRIBUTE_FILES} קבצים בפעם אחת.`);
  }

  const hasTextContent = Boolean(input.faultTitle || input.faultCode || input.details);
  if (rawFiles.length === 0 && !hasTextContent) {
    throw new AppError(400, "יש לצרף לפחות תמונה, קובץ או טקסט הוראות/תקלה.");
  }

  const imageFiles = rawFiles.filter(isImageFile);
  const attachmentFiles = rawFiles.filter((f) => !isImageFile(f));

  // Save incoming media before mutating the collection
  let uploadedPhotos: Photo[] = [];
  if (imageFiles.length > 0) {
    if (usesBlobStorage()) {
      uploadedPhotos = await saveDirectBlobPhotos(imageFiles);
    } else if (usesMongoStorage()) {
      uploadedPhotos = await saveDirectMongoPhotos("faults", imageFiles);
    } else {
      uploadedPhotos = await savePhotos("faults", imageFiles);
    }
  }

  const uploadedAttachments: Attachment[] = [];
  for (const file of attachmentFiles) {
    uploadedAttachments.push(await saveDirectAttachment(file));
  }

  const result = await serialized(async () => {
    const allFaults = await readCollection("faults");
    const targetKey = normModelKey(input.model);
    const existing = allFaults.find((g) => normModelKey(g.model) === targetKey);
    const now = new Date().toISOString();

    const mergedPhotos = [...(existing?.photos ?? []), ...uploadedPhotos];
    if (mergedPhotos.length > maxPhotos) {
      throw new AppError(400, `לדגם זה כבר יש ${existing?.photos.length ?? 0} תמונות (המקסימום הוא ${maxPhotos}).`);
    }

    const mergedAttachments = [...(existing?.attachments ?? []), ...uploadedAttachments];
    if (mergedAttachments.length > maxAttachments) {
      throw new AppError(400, `לדגם זה כבר יש ${existing?.attachments.length ?? 0} קבצים (המקסימום הוא ${maxAttachments}).`);
    }

    const nextCommonFaults: CommonFault[] = [...(existing?.commonFaults ?? [])];
    let nextUnlockInstructions = existing?.unlockInstructions ?? "";
    let nextNotes = existing?.notes ?? "";

    if (input.category === "faults") {
      if (input.faultTitle || input.faultCode) {
        nextCommonFaults.push({
          id: randomUUID(),
          code: input.faultCode,
          title: input.faultTitle || `קוד תקלה ${input.faultCode}`,
          severity: "נפוצה",
          symptoms: "",
          solution: input.details,
        });
      } else if (input.details) {
        nextNotes = nextNotes ? `${nextNotes}\n\n${input.details}` : input.details;
      }
    } else if (input.details) {
      nextUnlockInstructions = nextUnlockInstructions
        ? `${nextUnlockInstructions}\n\n${input.details}`
        : input.details;
    }

    const updatedGuide: FaultGuide = existing
      ? {
          ...existing,
          device: existing.device || input.device,
          unlockInstructions: nextUnlockInstructions,
          commonFaults: nextCommonFaults,
          notes: nextNotes,
          photos: mergedPhotos,
          attachments: mergedAttachments,
          updatedAt: now,
        }
      : {
          id: randomUUID(),
          device: input.device,
          model: input.model,
          summary:
            input.category === "unlocks"
              ? `הוראות פתיחת הגבלה — ${input.model}`
              : `תקלות נפוצות וטבלת קודים — ${input.model}`,
          unlockInstructions: nextUnlockInstructions,
          commonFaults: nextCommonFaults,
          videoLinks: [],
          notes: nextNotes,
          photos: mergedPhotos,
          attachments: mergedAttachments,
          createdAt: now,
          updatedAt: now,
        };

    const nextList = existing
      ? allFaults.map((g) => (g.id === existing.id ? updatedGuide : g))
      : [...allFaults, updatedGuide];

    await writeCollection("faults", nextList);
    await audit(
      actor.id,
      existing ? "ai.contribute.update" : "ai.contribute.create",
      "faults",
      `${updatedGuide.id} (${updatedGuide.model} · ${input.category})`,
    );

    return {
      guideId: updatedGuide.id,
      model: updatedGuide.model,
      device: updatedGuide.device,
      category: input.category,
      createdNewGuide: !existing,
      addedPhotos: uploadedPhotos.length,
      addedAttachments: uploadedAttachments.length,
    } satisfies ContributionResult;
  });

  return result;
}
