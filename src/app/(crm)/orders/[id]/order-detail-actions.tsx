"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requestJson } from "@/lib/client-api";
import { orderStatuses, type Order, type OrderStatus } from "@/lib/orders/schema";
import type { Role } from "@/lib/validation/models";

export function OrderDetailActions({
  order,
  userRole,
  whatsappHref,
}: {
  order: Order;
  userRole: Role;
  whatsappHref: string;
}) {
  const router = useRouter();
  const isStaff = userRole === "admin" || userRole === "employee";
  const [status, setStatus] = useState<OrderStatus>(order.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function updateStatus(nextStatus: OrderStatus) {
    setError("");
    setBusy(true);
    try {
      const updated = await requestJson<Order>(`/api/orders/${order.id}`, "PATCH", {
        status: nextStatus,
      });
      setStatus(updated.status);
      startTransition(() => router.refresh());
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAgentCancel() {
    if (!window.confirm(`לבטל את הזמנה ${order.number}?`)) return;
    await updateStatus("בוטלה");
  }

  return (
    <div className="detail-actions no-print">
      <a
        href={whatsappHref}
        target="_blank"
        rel="noopener noreferrer"
        className="button detail-wa-btn"
      >
        <MessageCircle size={16} aria-hidden /> שליחה למורן בוואטסאפ
      </a>

      {isStaff && (
        <label className="order-inline-status-label">
          <span>סטטוס טיפול:</span>
          <select
            aria-label={`שינוי סטטוס עבור ${order.number}`}
            value={status}
            disabled={busy}
            onChange={(e) => updateStatus(e.target.value as OrderStatus)}
          >
            {orderStatuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>
      )}

      {!isStaff && status === "חדשה" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={handleAgentCancel}
        >
          ביטול הזמנה
        </Button>
      )}

      {error && (
        <p role="alert" className="error-message" style={{ width: "100%" }}>
          {error}
        </p>
      )}
    </div>
  );
}
