import { randomUUID } from "node:crypto";
import { requireDeletePassword } from "../auth/session";
import { AppError } from "../errors";
import { usesBlobStorage } from "../json-db/blob-store";
import { usesMongoStorage } from "../json-db/mongo-client";
import { readMongoDocById, stripUndefined } from "../json-db/mongo-store";
import { audit, readCollection, serialized, writeCollection } from "../json-db/store";
import {
  prepareBlobPhotos,
  removeBlobPhotos,
  saveDirectBlobPhotos,
} from "../uploads/blob-images";
import { removePhotos, savePhotos } from "../uploads/images";
import {
  prepareMongoPhotos,
  removeMongoPhotos,
  saveDirectMongoPhotos,
} from "../uploads/mongo-images";
import {
  canDeleteItems,
  uuid,
  type Photo,
  type PublicUser,
  type Role,
} from "../validation/models";
import {
  inventoryCreateInputSchema,
  inventoryItemSchema,
  inventoryUpdateInputSchema,
  type InventoryItem,
} from "./schema";

export function canViewInventory(role: Role): boolean {
  return role === "admin" || role === "employee";
}

export function canEditInventory(role: Role): boolean {
  return role === "admin" || role === "employee";
}

export type SafeInventoryAvailability = {
  id: string;
  name: string;
  quantity: number;
  status: "in_stock" | "low_stock" | "out_of_stock";
  inStock: boolean;
  photoId: string | null;
  updatedAt: string;
};

/**
 * Safe server-side tool entrypoint for internal AI assistants:
 * exposes stock availability, unit count, item name, and optional photoId —
 * NEVER costPriceAgorot or warehouse valuation.
 */
export async function checkInventoryAvailabilityForAi(
  query?: string,
): Promise<SafeInventoryAvailability[]> {
  const items = await readCollection("inventory");
  const cleanQ = (query ?? "").trim().toLocaleLowerCase("he");
  const tokens = cleanQ.split(/\s+/).filter(Boolean);
  const filtered = tokens.length
    ? items.filter((item) => {
        const hay = item.name.toLocaleLowerCase("he");
        return tokens.every((token) => hay.includes(token));
      })
    : items;

  return [...filtered]
    .sort((a, b) => a.name.localeCompare(b.name, "he"))
    .map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      status:
        item.quantity === 0
          ? "out_of_stock"
          : item.quantity <= 2
            ? "low_stock"
            : "in_stock",
      inStock: item.quantity > 0,
      photoId: item.photo?.id ?? null,
      updatedAt: item.updatedAt,
    }));
}

export async function listInventoryItems(actor?: PublicUser): Promise<InventoryItem[]> {
  if (actor && !canViewInventory(actor.role)) {
    throw new AppError(403, "לחשבון סוכן אין הרשאת גישה לניהול המלאי.");
  }
  const items = await readCollection("inventory");
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getInventoryItem(id: string, actor?: PublicUser): Promise<InventoryItem> {
  if (actor && !canViewInventory(actor.role)) {
    throw new AppError(403, "לחשבון סוכן אין הרשאת גישה לניהול המלאי.");
  }
  const safeId = uuid.parse(id);
  if (usesMongoStorage()) {
    const doc = await readMongoDocById("inventory", safeId);
    if (!doc) throw new AppError(404, "פריט המלאי לא נמצא.");
    return doc;
  }
  const items = await readCollection("inventory");
  const found = items.find((item) => item.id === safeId);
  if (!found) throw new AppError(404, "פריט המלאי לא נמצא.");
  return found;
}

async function readActiveActor(userId: string) {
  if (usesMongoStorage()) {
    const doc = await readMongoDocById("users", userId);
    return doc && !doc.disabled ? doc : undefined;
  }
  return (await readCollection("users")).find((user) => user.id === userId && !user.disabled);
}

async function storeIncomingPhoto(
  file: File | undefined,
  stagedPhoto: { id: string; name: string } | undefined,
  actorId: string,
): Promise<Photo | undefined> {
  if (stagedPhoto) {
    if (usesMongoStorage()) {
      const saved = await prepareMongoPhotos("inventory", actorId, [stagedPhoto]);
      return saved[0];
    }
    if (usesBlobStorage()) {
      const saved = await prepareBlobPhotos("inventory", actorId, [stagedPhoto]);
      return saved[0];
    }
  }
  if (!file) return undefined;
  if (usesMongoStorage()) {
    const saved = await saveDirectMongoPhotos("inventory", [file]);
    return saved[0];
  }
  if (usesBlobStorage()) {
    const saved = await saveDirectBlobPhotos("inventory", [file]);
    return saved[0];
  }
  const saved = await savePhotos("inventory", [file]);
  return saved[0];
}

async function cleanupPhoto(photo: Photo | undefined) {
  if (!photo) return;
  if (usesMongoStorage()) {
    await removeMongoPhotos("inventory", [photo]);
  } else if (usesBlobStorage()) {
    await removeBlobPhotos("inventory", [photo]);
  } else {
    await removePhotos("inventory", [photo]);
  }
}

export async function createInventoryItem(
  raw: unknown,
  file: File | undefined,
  actor: PublicUser,
): Promise<InventoryItem> {
  if (!canEditInventory(actor.role)) {
    throw new AppError(403, "אין הרשאה להוסיף פריטים במלאי.");
  }
  const input = inventoryCreateInputSchema.parse(raw);
  const rawCost = input.costPriceAgorot !== undefined ? input.costPriceAgorot : input.costPriceShekels;
  const costPriceAgorot = rawCost === null || rawCost === undefined ? undefined : rawCost;

  const uploadedPhoto = await storeIncomingPhoto(file, input.stagedPhoto, actor.id);

  try {
    return await serialized(async () => {
      const active = await readActiveActor(actor.id);
      if (!active) throw new AppError(401, "יש להיכנס למערכת.");

      const items = await readCollection("inventory");
      if (input.requestId) {
        const existing = items.find((item) => item.id === input.requestId);
        if (existing) {
          await cleanupPhoto(uploadedPhoto);
          return existing;
        }
      }

      const now = new Date().toISOString();
      const record: InventoryItem = stripUndefined(
        inventoryItemSchema.parse({
          id: input.requestId ?? randomUUID(),
          name: input.name,
          costPriceAgorot,
          quantity: input.quantity,
          photo: uploadedPhoto,
          createdBy: active.id,
          createdByName: active.name,
          createdAt: now,
          updatedAt: now,
        }),
      );

      await writeCollection("inventory", [record, ...items]);
      await audit(active.id, "create", "inventory", record.id);
      return record;
    }, "inventory");
  } catch (error) {
    await cleanupPhoto(uploadedPhoto);
    throw error;
  }
}

export async function updateInventoryItem(
  id: string,
  raw: unknown,
  file: File | undefined,
  actor: PublicUser,
): Promise<InventoryItem> {
  if (!canEditInventory(actor.role)) {
    throw new AppError(403, "אין הרשאה לעדכן פריטים במלאי.");
  }
  const safeId = uuid.parse(id);
  const input = inventoryUpdateInputSchema.parse(raw);

  const uploadedPhoto = await storeIncomingPhoto(file, input.stagedPhoto, actor.id);

  let replacedPhoto: Photo | undefined;
  try {
    const updated = await serialized(async () => {
      const active = await readActiveActor(actor.id);
      if (!active) throw new AppError(401, "יש להיכנס למערכת.");

      const items = await readCollection("inventory");
      const index = items.findIndex((item) => item.id === safeId);
      if (index === -1) throw new AppError(404, "פריט המלאי לא נמצא.");

      const current = items[index];
      let nextPhoto = current.photo;
      if (uploadedPhoto) {
        replacedPhoto = current.photo;
        nextPhoto = uploadedPhoto;
      } else if (input.removePhoto && current.photo) {
        replacedPhoto = current.photo;
        nextPhoto = undefined;
      }

      let nextCost = current.costPriceAgorot;
      if (input.costPriceAgorot !== undefined) {
        nextCost = input.costPriceAgorot === null ? undefined : input.costPriceAgorot;
      } else if (input.costPriceShekels !== undefined) {
        nextCost = input.costPriceShekels === null ? undefined : input.costPriceShekels;
      }

      const record: InventoryItem = stripUndefined(
        inventoryItemSchema.parse({
          ...current,
          name: input.name ?? current.name,
          costPriceAgorot: nextCost,
          quantity: input.quantity ?? current.quantity,
          photo: nextPhoto,
          updatedAt: new Date().toISOString(),
        }),
      );

      const nextItems = [...items];
      nextItems[index] = record;
      await writeCollection("inventory", nextItems);
      await audit(active.id, "update", "inventory", record.id);
      return record;
    }, "inventory");

    if (replacedPhoto) {
      await cleanupPhoto(replacedPhoto);
    }
    return updated;
  } catch (error) {
    await cleanupPhoto(uploadedPhoto);
    throw error;
  }
}

export async function deleteInventoryItem(
  id: string,
  deletePassword: string,
  actor: PublicUser,
  rateLimitScope: string,
): Promise<void> {
  if (!canDeleteItems(actor.role)) {
    throw new AppError(403, "אין הרשאה למחיקת פריטים מהמלאי.");
  }
  await requireDeletePassword(deletePassword, rateLimitScope);
  const safeId = uuid.parse(id);

  let removedPhoto: Photo | undefined;
  await serialized(async () => {
    const active = await readActiveActor(actor.id);
    if (!active) throw new AppError(401, "יש להיכנס למערכת.");

    const items = await readCollection("inventory");
    const target = items.find((item) => item.id === safeId);
    if (!target) throw new AppError(404, "פריט המלאי לא נמצא.");

    removedPhoto = target.photo;
    await writeCollection(
      "inventory",
      items.filter((item) => item.id !== safeId),
    );
    await audit(active.id, "delete", "inventory", safeId);
  }, "inventory");

  if (removedPhoto) {
    await cleanupPhoto(removedPhoto);
  }
}
