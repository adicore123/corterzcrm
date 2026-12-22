import { z } from "zod";
import { photoSchema, uuid } from "../validation/models";

const nonNegativeMoney = z.number().int().nonnegative().max(100_000_000_000);

export const inventoryItemSchema = z.object({
  id: uuid,
  name: z
    .string()
    .trim()
    .min(1, "יש להזין שם פריט.")
    .max(160, "שם הפריט ארוך מדי."),
  costPriceAgorot: nonNegativeMoney,
  quantity: z.number().int().min(0, "הכמות חייבת להיות 0 או יותר.").max(1_000_000, "הכמות גבוהה מדי."),
  photo: photoSchema.optional(),
  createdBy: uuid,
  createdByName: z.string().trim().min(1).max(120),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type InventoryItem = z.infer<typeof inventoryItemSchema>;

const shekelsInput = z
  .union([z.number(), z.string()])
  .transform((raw) => {
    if (typeof raw === "number") return raw;
    const cleaned = raw.trim().replace(/,/g, "");
    return cleaned === "" ? Number.NaN : Number(cleaned);
  })
  .refine((val) => Number.isFinite(val) && val >= 0 && val <= 10_000_000, {
    message: "יש להזין מחיר עלות תקין (0 ומעלה).",
  })
  .transform((val) => Math.round(val * 100));

const quantityInput = z
  .union([z.number(), z.string()])
  .transform((raw) => {
    if (typeof raw === "number") return raw;
    const cleaned = raw.trim();
    return cleaned === "" ? Number.NaN : Number(cleaned);
  })
  .refine((val) => Number.isInteger(val) && val >= 0 && val <= 1_000_000, {
    message: "יש להזין כמות שלמה תקינה (0 ומעלה).",
  });

export const inventoryCreateInputSchema = z.object({
  requestId: uuid.optional(),
  name: z
    .string()
    .trim()
    .min(1, "יש להזין שם פריט.")
    .max(160, "שם הפריט ארוך מדי."),
  costPriceShekels: shekelsInput.optional(),
  costPriceAgorot: nonNegativeMoney.optional(),
  quantity: quantityInput,
  stagedPhoto: z.object({ id: uuid, name: z.string().max(255) }).optional(),
}).refine(
  (value) => value.costPriceShekels !== undefined || value.costPriceAgorot !== undefined,
  { message: "יש להזין מחיר עלות.", path: ["costPriceShekels"] },
);

export const inventoryUpdateInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "יש להזין שם פריט.")
    .max(160, "שם הפריט ארוך מדי.")
    .optional(),
  costPriceShekels: shekelsInput.optional(),
  costPriceAgorot: nonNegativeMoney.optional(),
  quantity: quantityInput.optional(),
  removePhoto: z.boolean().optional(),
  stagedPhoto: z.object({ id: uuid, name: z.string().max(255) }).optional(),
});

export function inventoryPhotoUrl(itemId: string, photoId: string): string {
  return `/api/inventory/${itemId}/photo/${photoId}`;
}

export function inventoryItemTotalAgorot(item: Pick<InventoryItem, "costPriceAgorot" | "quantity">): number {
  return item.costPriceAgorot * item.quantity;
}
