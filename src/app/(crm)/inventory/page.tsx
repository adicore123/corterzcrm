import type { Metadata } from "next";
import { authorizedUser } from "@/lib/auth/page";
import { canEditInventory, listInventoryItems } from "@/lib/inventory/service";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { canDeleteItems } from "@/lib/validation/models";
import { InventoryWorkspace } from "./inventory-workspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ניהול מלאי" };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await authorizedUser();
  const [items, query] = await Promise.all([listInventoryItems(), searchParams]);
  const initialOpenNew = query.new === "1" && canEditInventory(user.role);
  const initialQuery = typeof query.q === "string" ? query.q : "";
  const initialStock =
    query.stock === "in" || query.stock === "low" || query.stock === "out"
      ? query.stock
      : "all";

  return (
    <InventoryWorkspace
      initialItems={items}
      canEdit={canEditInventory(user.role)}
      canDelete={canDeleteItems(user.role)}
      cloudUploads={usesBlobStorage()}
      initialOpenNew={initialOpenNew}
      initialQuery={initialQuery}
      initialStock={initialStock}
    />
  );
}
