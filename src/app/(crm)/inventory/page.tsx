import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { authorizedUser } from "@/lib/auth/page";
import { canEditInventory, canViewInventory, listInventoryItems } from "@/lib/inventory/service";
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
  if (!canViewInventory(user.role)) {
    redirect("/dashboard");
  }
  const [items, query] = await Promise.all([listInventoryItems(user), searchParams]);
  if (query.new === "1" && canEditInventory(user.role)) {
    redirect("/inventory/new");
  }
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
      initialQuery={initialQuery}
      initialStock={initialStock}
    />
  );
}
