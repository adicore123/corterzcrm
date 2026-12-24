import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { authorizedUser } from "@/lib/auth/page";
import { AppError } from "@/lib/errors";
import { canEditInventory, getInventoryItem } from "@/lib/inventory/service";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { uuid } from "@/lib/validation/models";
import { InventoryItemForm } from "../../inventory-item-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "עריכת פריט במלאי" };

export default async function EditInventoryItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await authorizedUser();
  if (!canEditInventory(user.role)) {
    redirect("/inventory");
  }

  const { id } = await params;
  if (!uuid.safeParse(id).success) {
    notFound();
  }

  const item = await getInventoryItem(id).catch((error: unknown) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });

  return <InventoryItemForm item={item} cloudUploads={usesBlobStorage()} />;
}
