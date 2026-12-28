import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  canEditInventory,
  checkInventoryAvailabilityForAi,
  updateInventoryItem,
} from "@/lib/inventory/service";
import { saveRecord } from "@/lib/json-db/records";
import { readCollection } from "@/lib/json-db/store";
import {
  DEFAULT_MORAN_WHATSAPP_DISPLAY,
  orderStatuses,
  type Order,
  type OrderStatus,
} from "@/lib/orders/schema";
import {
  createCustomerFromOrderForm,
  createOrder,
  decideOrderCreditOrCancel,
  listOrderCustomers,
  listOrdersForUser,
  requestOrderCreditOrCancel,
  updateOrder,
} from "@/lib/orders/service";
import { buildMoranOrderWhatsappUrl } from "@/lib/orders/whatsapp";
import {
  DEFAULT_PICKUP_ADDRESS,
  devices,
  repairStatuses,
  uuid,
  type Customer,
  type PublicUser,
  type Repair,
} from "@/lib/validation/models";
import { matchedAllGroups, normalizeText, tokenizeExpanded } from "./nlp";

export type CrmAiActionProposal =
  | {
      action: "create_order";
      title: string;
      summaryLines: string[];
      payload: {
        modelId: string;
        modelName: string;
        quantity: number;
        agreedUnitPriceAgorot?: number;
        customerId?: string;
        customerName?: string;
        fulfillmentType?: "pickup" | "delivery";
        deliveryAddress?: string;
        notes?: string;
      };
    }
  | {
      action: "update_order_status";
      title: string;
      summaryLines: string[];
      payload: {
        orderId: string;
        orderNumber: string;
        status: OrderStatus;
      };
    }
  | {
      action: "request_order_credit";
      title: string;
      summaryLines: string[];
      payload: {
        orderId: string;
        orderNumber: string;
        type: "credit" | "cancel";
        reason: string;
      };
    }
  | {
      action: "decide_order_credit";
      title: string;
      summaryLines: string[];
      payload: {
        orderId: string;
        orderNumber: string;
        decision: "approved" | "rejected";
        note?: string;
      };
    }
  | {
      action: "create_customer";
      title: string;
      summaryLines: string[];
      payload: {
        customerType: "private" | "store";
        name: string;
        store: string;
        phone: string;
      };
    }
  | {
      action: "update_inventory_quantity";
      title: string;
      summaryLines: string[];
      payload: {
        itemId: string;
        itemName: string;
        previousQuantity: number;
        newQuantity: number;
      };
    }
  | {
      action: "update_repair_status";
      title: string;
      summaryLines: string[];
      payload: {
        repairId: string;
        repairNumber: string;
        status: (typeof repairStatuses)[number];
      };
    }
  | {
      action: "create_fault_opening";
      title: string;
      summaryLines: string[];
      payload: {
        model: string;
        device: (typeof devices)[number];
        unlockInstructions: string;
        summary?: string;
      };
    };

export type CrmAiActionResult = {
  ok: true;
  action: CrmAiActionProposal["action"];
  message: string;
  linkHref?: string;
  linkLabel?: string;
  whatsappUrl?: string;
};

export type OrdersAiOutput = {
  total: number;
  orders: Array<{
    id: string;
    number: string;
    status: OrderStatus;
    createdByName: string;
    customerName: string;
    storeName?: string;
    priority: "normal" | "urgent";
    createdAt: string;
    items: Array<{ modelName: string; quantity: number; agreedUnitPriceAgorot?: number }>;
    creditRequest?: {
      type: "credit" | "cancel";
      reason: string;
      status: "pending" | "approved" | "rejected";
      requestedByName: string;
    };
  }>;
};

export type CustomersAiOutput = {
  total: number;
  customers: Array<{
    id: string;
    name: string;
    store: string;
    phone: string;
    customerType: "private" | "store";
  }>;
};

export type RepairsAiOutput = {
  total: number;
  repairs: Array<{
    id: string;
    number: string;
    model: string;
    device: string;
    serial: string;
    fault: string;
    status: (typeof repairStatuses)[number];
    createdAt: string;
  }>;
};

export type ExecutiveBriefOutput = {
  generatedAt: string;
  newOrders: number;
  inProgressOrders: number;
  pendingCreditRequests: number;
  lowOrOutStockItems: number;
  openRepairs: number;
  todayOrders: number;
};

function isStaffRole(role: PublicUser["role"]): boolean {
  return role === "admin" || role === "employee";
}

function isSameLocalDay(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export async function getOrdersForAi(
  actor: PublicUser,
  filters?: { status?: OrderStatus; query?: string; pendingCreditOnly?: boolean },
): Promise<OrdersAiOutput> {
  const all = await listOrdersForUser(actor, { fresh: true });
  const groups = tokenizeExpanded(filters?.query);

  const filtered = all.filter((o) => {
    if (filters?.status && o.status !== filters.status) return false;
    if (filters?.pendingCreditOnly && o.creditRequest?.status !== "pending") return false;
    if (groups.length === 0) return true;
    const hay = normalizeText(
      [
        o.number,
        o.createdByName,
        o.customerName,
        o.storeName ?? "",
        o.status,
        ...o.items.map((i) => i.modelName),
      ].join(" "),
    );
    return matchedAllGroups(groups, hay);
  });

  return {
    total: filtered.length,
    orders: filtered.slice(0, 12).map((o) => ({
      id: o.id,
      number: o.number,
      status: o.status,
      createdByName: o.createdByName,
      customerName: o.customerName,
      storeName: o.storeName,
      priority: o.priority,
      createdAt: o.createdAt,
      items: o.items.map((i) => ({
        modelName: i.modelName,
        quantity: i.quantity,
        agreedUnitPriceAgorot: i.agreedUnitPriceAgorot,
      })),
      creditRequest: o.creditRequest
        ? {
            type: o.creditRequest.type,
            reason: o.creditRequest.reason,
            status: o.creditRequest.status,
            requestedByName: o.creditRequest.requestedByName,
          }
        : undefined,
    })),
  };
}

export async function getCustomersForAi(
  actor: PublicUser,
  query?: string,
): Promise<CustomersAiOutput> {
  const scoped = await listOrderCustomers(actor);
  const groups = tokenizeExpanded(query);
  const filtered = groups.length
    ? scoped.filter((c) => {
        const hay = normalizeText(`${c.name} ${c.store} ${c.phone}`);
        return matchedAllGroups(groups, hay);
      })
    : scoped;

  return {
    total: filtered.length,
    customers: filtered.slice(0, 12).map((c: Customer) => ({
      id: c.id,
      name: c.name,
      store: c.store,
      phone: c.phone,
      customerType: c.customerType ?? (c.store && c.store !== "פרטי" ? "store" : "private"),
    })),
  };
}

export async function getRepairsForAi(
  actor: PublicUser,
  filters?: { status?: (typeof repairStatuses)[number]; query?: string },
): Promise<RepairsAiOutput> {
  if (!isStaffRole(actor.role)) {
    throw new AppError(403, "צפייה וניהול תיקוני מעבדה זמינים למנהלים ולצוות המשרד בלבד.");
  }
  const all = await readCollection("repairs");
  const groups = tokenizeExpanded(filters?.query);
  const filtered = all
    .filter((r: Repair) => {
      if (filters?.status && r.status !== filters.status) return false;
      if (groups.length === 0) return true;
      const hay = normalizeText(`${r.number} ${r.model} ${r.device} ${r.serial} ${r.fault} ${r.status}`);
      return matchedAllGroups(groups, hay);
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    total: filtered.length,
    repairs: filtered.slice(0, 12).map((r) => ({
      id: r.id,
      number: r.number,
      model: r.model,
      device: r.device,
      serial: r.serial,
      fault: r.fault,
      status: r.status,
      createdAt: r.createdAt,
    })),
  };
}

export async function getExecutiveBriefForAi(actor: PublicUser): Promise<ExecutiveBriefOutput> {
  if (!isStaffRole(actor.role)) {
    throw new AppError(403, "תמונת מצב מנהל זמינה למנהלים ולצוות המשרד בלבד.");
  }
  const [orders, inv, repairs] = await Promise.all([
    listOrdersForUser(actor, { fresh: true }),
    checkInventoryAvailabilityForAi(),
    readCollection("repairs"),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    newOrders: orders.filter((o) => o.status === "חדשה").length,
    inProgressOrders: orders.filter(
      (o) => o.status === "בטיפול" || o.status === "מוכנה לאיסוף/משלוח",
    ).length,
    pendingCreditRequests: orders.filter((o) => o.creditRequest?.status === "pending").length,
    lowOrOutStockItems: inv.filter((i) => i.status === "low_stock" || i.status === "out_of_stock")
      .length,
    openRepairs: repairs.filter((r) => r.status !== "הסתיים").length,
    todayOrders: orders.filter((o) => o.status !== "בוטלה" && isSameLocalDay(o.createdAt)).length,
  };
}

const executeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_order"),
    payload: z.object({
      modelId: uuid,
      modelName: z.string().max(120).optional(),
      quantity: z.number().int().min(1).max(10_000),
      agreedUnitPriceAgorot: z.number().int().nonnegative().max(100_000_000_000).optional(),
      customerId: uuid.optional(),
      customerName: z.string().trim().max(120).optional(),
      fulfillmentType: z.enum(["pickup", "delivery"]).default("pickup"),
      deliveryAddress: z.string().trim().max(300).optional(),
      notes: z.string().trim().max(2000).optional(),
    }),
  }),
  z.object({
    action: z.literal("update_order_status"),
    payload: z.object({
      orderId: uuid,
      orderNumber: z.string().optional(),
      status: z.enum(orderStatuses),
    }),
  }),
  z.object({
    action: z.literal("request_order_credit"),
    payload: z.object({
      orderId: uuid,
      orderNumber: z.string().optional(),
      type: z.enum(["credit", "cancel"]),
      reason: z.string().trim().min(2).max(600),
    }),
  }),
  z.object({
    action: z.literal("decide_order_credit"),
    payload: z.object({
      orderId: uuid,
      orderNumber: z.string().optional(),
      decision: z.enum(["approved", "rejected"]),
      note: z.string().trim().max(400).optional(),
    }),
  }),
  z.object({
    action: z.literal("create_customer"),
    payload: z.object({
      customerType: z.enum(["private", "store"]),
      name: z.string().trim().min(1).max(120),
      store: z.string().trim().max(120).default(""),
      phone: z.string().trim().min(7).max(32),
    }),
  }),
  z.object({
    action: z.literal("update_inventory_quantity"),
    payload: z.object({
      itemId: uuid,
      itemName: z.string().optional(),
      newQuantity: z.number().int().min(0).max(1_000_000),
    }),
  }),
  z.object({
    action: z.literal("update_repair_status"),
    payload: z.object({
      repairId: uuid,
      repairNumber: z.string().optional(),
      status: z.enum(repairStatuses),
    }),
  }),
  z.object({
    action: z.literal("create_fault_opening"),
    payload: z.object({
      model: z.string().trim().min(1).max(120),
      device: z.enum(devices),
      unlockInstructions: z.string().trim().min(3).max(4000),
      summary: z.string().trim().max(1000).optional(),
    }),
  }),
]);

export async function executeCrmAiAction(
  raw: unknown,
  actor: PublicUser,
): Promise<CrmAiActionResult> {
  const parsed = executeActionSchema.parse(raw);

  switch (parsed.action) {
    case "create_order": {
      const p = parsed.payload;
      const order: Order = await createOrder(
        {
          customerId: p.customerId,
          customerName: p.customerName,
          fulfillmentType: p.fulfillmentType,
          deliveryAddress: p.deliveryAddress,
          priority: "normal",
          notes: p.notes ?? "",
          items: [
            {
              modelId: p.modelId,
              quantity: p.quantity,
              agreedUnitPriceAgorot: p.agreedUnitPriceAgorot,
            },
          ],
        },
        actor,
      );
      const settings = await readCollection("settings");
      const moranPhone = settings.ordersWhatsappPhone ?? DEFAULT_MORAN_WHATSAPP_DISPLAY;
      const pickupAddress = settings.pickupAddress ?? DEFAULT_PICKUP_ADDRESS;
      const whatsappUrl = buildMoranOrderWhatsappUrl(order, moranPhone, pickupAddress);
      return {
        ok: true,
        action: "create_order",
        message: `ההזמנה #${order.number} נשמרה במערכת! אפשר לשלוח עכשיו למורן בוואטסאפ.`,
        linkHref: `/orders/${order.id}`,
        linkLabel: `פתיחת הזמנה ${order.number}`,
        whatsappUrl,
      };
    }

    case "update_order_status": {
      if (!isStaffRole(actor.role)) {
        throw new AppError(403, "עדכון סטטוס הזמנה זמין לצוות המשרד ולמנהלים בלבד.");
      }
      const updated = await updateOrder(
        parsed.payload.orderId,
        { status: parsed.payload.status },
        actor,
      );
      return {
        ok: true,
        action: "update_order_status",
        message: `הזמנה #${updated.number} עודכנה לסטטוס „${updated.status}”.`,
        linkHref: `/orders/${updated.id}`,
        linkLabel: `פתיחת הזמנה ${updated.number}`,
      };
    }

    case "request_order_credit": {
      const updated = await requestOrderCreditOrCancel(
        parsed.payload.orderId,
        { type: parsed.payload.type, reason: parsed.payload.reason },
        actor,
      );
      const kindHe = parsed.payload.type === "cancel" ? "ביטול" : "זיכוי";
      return {
        ok: true,
        action: "request_order_credit",
        message: `בקשת ${kindHe} עבור הזמנה #${updated.number} נשלחה לאישור המשרד.`,
        linkHref: `/orders/${updated.id}`,
        linkLabel: `צפייה בהזמנה ${updated.number}`,
      };
    }

    case "decide_order_credit": {
      const updated = await decideOrderCreditOrCancel(
        parsed.payload.orderId,
        { decision: parsed.payload.decision, note: parsed.payload.note },
        actor,
      );
      const verb = parsed.payload.decision === "approved" ? "אושרה" : "נדחתה";
      return {
        ok: true,
        action: "decide_order_credit",
        message: `בקשת הזיכוי/ביטול להזמנה #${updated.number} ${verb} בהצלחה.`,
        linkHref: `/orders/${updated.id}`,
        linkLabel: `פתיחת הזמנה ${updated.number}`,
      };
    }

    case "create_customer": {
      const customer = await createCustomerFromOrderForm(parsed.payload, actor);
      return {
        ok: true,
        action: "create_customer",
        message: `הלקוח „${customer.name}”${customer.store ? ` (${customer.store})` : ""} נשמר במאגר הלקוחות.`,
        linkHref: `/customers/${customer.id}`,
        linkLabel: "פתיחת כרטיס לקוח",
      };
    }

    case "update_inventory_quantity": {
      if (!canEditInventory(actor.role)) {
        throw new AppError(403, "עדכון כמות במלאי זמין למנהלים ולצוות המשרד בלבד.");
      }
      const updated = await updateInventoryItem(
        parsed.payload.itemId,
        { quantity: parsed.payload.newQuantity },
        undefined,
        actor,
      );
      return {
        ok: true,
        action: "update_inventory_quantity",
        message: `המלאי של „${updated.name}” עודכן ל-${updated.quantity} יח׳.`,
        linkHref: "/inventory",
        linkLabel: "מעבר לניהול מלאי",
      };
    }

    case "update_repair_status": {
      if (!isStaffRole(actor.role)) {
        throw new AppError(403, "עדכון סטטוס תיקון זמין לצוות המעבדה ולמנהלים בלבד.");
      }
      const repairs = await readCollection("repairs");
      const current = repairs.find((r) => r.id === parsed.payload.repairId);
      if (!current) throw new AppError(404, "כרטיס התיקון לא נמצא.");
      await saveRecord(
        "repairs",
        current.id,
        {
          device: current.device,
          model: current.model,
          modelId: current.modelId,
          serial: current.serial,
          customerId: current.customerId,
          fault: current.fault,
          work: current.work,
          status: parsed.payload.status,
          keptPhotos: current.photos.map((p) => p.id),
        },
        [],
        actor,
      );
      return {
        ok: true,
        action: "update_repair_status",
        message: `תיקון #${current.number} (${current.model}) עודכן לסטטוס „${parsed.payload.status}”.`,
        linkHref: `/repairs/${current.id}`,
        linkLabel: `פתיחת תיקון ${current.number}`,
      };
    }

    case "create_fault_opening": {
      if (!isStaffRole(actor.role)) {
        throw new AppError(403, "הוספת מדריך פתיחה מהצ׳אט זמינה למנהלים ולצוות המשרד בלבד.");
      }
      const saved = await saveRecord(
        "faults",
        undefined,
        {
          device: parsed.payload.device,
          model: parsed.payload.model,
          summary: parsed.payload.summary ?? `מדריך פתיחת הגבלה — ${parsed.payload.model}`,
          unlockInstructions: parsed.payload.unlockInstructions,
          commonFaults: [],
          videoLinks: [],
          notes: "",
        },
        [],
        actor,
      );
      return {
        ok: true,
        action: "create_fault_opening",
        message: `מדריך הפתיחה עבור „${parsed.payload.model}” נשמר וזמין מיד לכל הצוות ולבוט!`,
        linkHref: `/faults/${saved.id}`,
        linkLabel: "פתיחת מדריך התקלות",
      };
    }
  }
}
