import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { authorizedUser } from "@/lib/auth/page";
import { canEditInventory } from "@/lib/inventory/service";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { InventoryItemForm } from "../inventory-item-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "פריט חדש במלאי" };

export default async function NewInventoryItemPage() {
  const user = await authorizedUser();
  if (!canEditInventory(user.role)) {
    redirect("/inventory");
  }

  return <InventoryItemForm cloudUploads={usesBlobStorage()} />;
}
