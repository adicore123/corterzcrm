import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { authorizedUser } from "@/lib/auth/page";
import { readCollection } from "@/lib/json-db/store";
import { DEFAULT_MORAN_WHATSAPP_DISPLAY } from "@/lib/orders/schema";
import { listOrdersForUser } from "@/lib/orders/service";
import { DEFAULT_PICKUP_ADDRESS } from "@/lib/validation/models";
import { LiveOrdersBoard } from "./live-orders-board";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "לוח הזמנות לייב | מורן" };

export default async function MoranLiveOrdersPage() {
  const user = await authorizedUser();
  if (user.role === "agent") {
    redirect("/orders");
  }

  const [orders, settings] = await Promise.all([
    listOrdersForUser(user, { fresh: true }),
    readCollection("settings"),
  ]);

  const moranPhone = settings.ordersWhatsappPhone ?? DEFAULT_MORAN_WHATSAPP_DISPLAY;
  const pickupAddress = settings.pickupAddress ?? DEFAULT_PICKUP_ADDRESS;

  return (
    <LiveOrdersBoard
      initialOrders={orders}
      moranPhone={moranPhone}
      pickupAddress={pickupAddress}
    />
  );
}
