import { randomUUID } from "node:crypto";
import { createUIMessageStream, type UIMessage } from "ai";
import { readCollection } from "@/lib/json-db/store";
import type { OrderStatus } from "@/lib/orders/schema";
import type { PublicUser, repairStatuses } from "@/lib/validation/models";
import {
  getCustomersForAi,
  getExecutiveBriefForAi,
  getOrdersForAi,
  getRepairsForAi,
  type CrmAiActionProposal,
  type CustomersAiOutput,
  type ExecutiveBriefOutput,
  type OrdersAiOutput,
  type RepairsAiOutput,
} from "./crm-actions";
import { runLocalAssistant, type LocalToolInvocation } from "./local-engine";
import { runSearchCatalogModels, runSearchInventoryStock } from "./tools";

export type CrmToolInvocation =
  | LocalToolInvocation
  | { toolName: "proposeAction"; input: Record<string, never>; output: CrmAiActionProposal }
  | { toolName: "crmOrders"; input: Record<string, unknown>; output: OrdersAiOutput }
  | { toolName: "crmCustomers"; input: Record<string, unknown>; output: CustomersAiOutput }
  | { toolName: "crmRepairs"; input: Record<string, unknown>; output: RepairsAiOutput }
  | { toolName: "executiveBrief"; input: Record<string, never>; output: ExecutiveBriefOutput };

export type CrmAssistantReply = {
  text: string;
  toolCalls: CrmToolInvocation[];
};

function extractLatestUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user" || !Array.isArray(m.parts)) continue;
    return m.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join(" ")
      .trim();
  }
  return "";
}

function isStaff(role: PublicUser["role"]): boolean {
  return role === "admin" || role === "employee";
}

function parseOrderStatusFromText(text: string): OrderStatus | undefined {
  if (/מוכנ/i.test(text)) return "מוכנה לאיסוף/משלוח";
  if (/סופק|נמסר|הושלמ/i.test(text)) return "סופקה";
  if (/בטיפול|טיפול|הכנה/i.test(text)) return "בטיפול";
  if (/בוטל|בטל/i.test(text)) return "בוטלה";
  if (/חדש/i.test(text)) return "חדשה";
  return undefined;
}

function parseRepairStatusFromText(text: string): (typeof repairStatuses)[number] | undefined {
  if (/הסתיים|סיימ|מוכן|גמור/i.test(text)) return "הסתיים";
  if (/בטיפול|טיפול/i.test(text)) return "בטיפול";
  if (/התקבל/i.test(text)) return "התקבל";
  return undefined;
}

export async function runCrmAssistant(
  messages: UIMessage[],
  actor: PublicUser,
): Promise<CrmAssistantReply> {
  const text = extractLatestUserText(messages);
  const staff = isStaff(actor.role);

  if (!text) {
    return {
      text: `שלום ${actor.name}! איך אפשר לעזור?`,
      toolCalls: [],
    };
  }

  // 1. Executive Brief (Staff / Admin)
  if (/(תמונת\s*מצב|סיכום\s*(?:היום|יומי|מנהל)|דוח\s*יומי|מה\s*מצב\s*העסק)/i.test(text)) {
    if (!staff) {
      return {
        text: "תמונת מצב מנהל זמינה לצוות המשרד ולמנהלים בלבד. תוכל לשאול אותי *„מה מצב ההזמנות שלי?”* או לפתוח הזמנה מהירה.",
        toolCalls: [],
      };
    }
    const brief = await getExecutiveBriefForAi(actor);
    return {
      text: `תמונת מצב חיה להיום:\n• הזמנות חדשות ממתינות: ${brief.newOrders}\n• הזמנות בטיפול/מוכנות: ${brief.inProgressOrders}\n• בקשות זיכוי/ביטול ממתינות: ${brief.pendingCreditRequests}\n• פריטים במלאי נמוך/אזל: ${brief.lowOrOutStockItems}\n• תיקוני מעבדה פתוחים: ${brief.openRepairs}`,
      toolCalls: [
        { toolName: "executiveBrief", input: {}, output: brief },
        {
          toolName: "suggestFollowUps",
          input: {},
          output: {
            prompts: [
              "תראה הזמנות חדשות",
              "בקשות זיכוי ממתינות",
              "מה אזל או במלאי נמוך כרגע?",
              "תיקונים פתוחים במעבדה",
            ],
          },
        },
      ],
    };
  }

  // 2. Decide Credit/Cancel Request (Staff / Admin)
  const ordNumberMatch = text.match(/\b(ORD-\d{4}-\d{4,})\b/i);
  if (ordNumberMatch && /(אשר|לאשר|תאשר|דחה|לדחות|תדחה).*(זיכוי|ביטול|בקש)/i.test(text)) {
    if (!staff) {
      return {
        text: "אישור או דחיית בקשות זיכוי/ביטול זמינים למנהלים ולצוות המשרד בלבד.",
        toolCalls: [],
      };
    }
    const ordNum = ordNumberMatch[1].toUpperCase();
    const ordersRes = await getOrdersForAi(actor, { query: ordNum });
    const target = ordersRes.orders.find((o) => o.number.toUpperCase() === ordNum);
    if (!target) {
      return { text: `לא מצאתי הזמנה מספר ${ordNum}.`, toolCalls: [] };
    }
    const decision: "approved" | "rejected" = /(דחה|לדחות|תדחה)/i.test(text) ? "rejected" : "approved";
    const verb = decision === "approved" ? "אישור" : "דחיית";
    const proposal: CrmAiActionProposal = {
      action: "decide_order_credit",
      title: `${verb} בקשת זיכוי/ביטול — ${target.number}`,
      summaryLines: [
        `הזמנה: ${target.number} (סוכן: ${target.createdByName})`,
        `פעולה: ${verb} הבקשה`,
        ...(target.creditRequest ? [`סיבת הבקשה: ${target.creditRequest.reason}`] : []),
      ],
      payload: {
        orderId: target.id,
        orderNumber: target.number,
        decision,
      },
    };
    return {
      text: `הכנתי עבורך ${verb} בקשה עבור הזמנה ${target.number}. לחץ „אישור וביצוע” בכרטיס למטה כדי להשלים:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 3. Request Credit / Cancel on an Order (Agent or Staff)
  if (ordNumberMatch && /(בקשת?\s*(?:זיכוי|ביטול)|תבקש\s*(?:זיכוי|ביטול)|זיכוי\s*על|לבטל\s*את)/i.test(text)) {
    const ordNum = ordNumberMatch[1].toUpperCase();
    const ordersRes = await getOrdersForAi(actor, { query: ordNum });
    const target = ordersRes.orders.find((o) => o.number.toUpperCase() === ordNum);
    if (!target) {
      return { text: `לא מצאתי הזמנה מספר ${ordNum} בהזמנות שלך.`, toolCalls: [] };
    }
    const reqType: "credit" | "cancel" = /ביטול|לבטל/i.test(text) ? "cancel" : "credit";
    const reasonMatch = text.match(/(?:סיבה|בגלל|עקב|:)\s*(.+)$/);
    const reason = reasonMatch?.[1]?.trim() || (reqType === "cancel" ? "בקשת ביטול מהסוכן" : "בקשת זיכוי מהסוכן");
    const proposal: CrmAiActionProposal = {
      action: "request_order_credit",
      title: `הגשת בקשת ${reqType === "cancel" ? "ביטול" : "זיכוי"} — ${target.number}`,
      summaryLines: [
        `הזמנה: ${target.number}`,
        `סוג בקשה: ${reqType === "cancel" ? "ביטול הזמנה" : "זיכוי"}`,
        `סיבה: ${reason}`,
      ],
      payload: {
        orderId: target.id,
        orderNumber: target.number,
        type: reqType,
        reason,
      },
    };
    return {
      text: `הכנתי בקשת ${reqType === "cancel" ? "ביטול" : "זיכוי"} להזמנה ${target.number}. אשר בכרטיס למטה כדי לשלוח למשרד:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 4. Update Order Status (Staff / Admin)
  if (ordNumberMatch && /(עדכן|תעדכן|העבר|תעביר|סמן|שנה|סטטוס)/i.test(text)) {
    if (!staff) {
      return { text: "עדכון סטטוס הזמנה זמין לצוות המשרד ולמנהלים בלבד.", toolCalls: [] };
    }
    const ordNum = ordNumberMatch[1].toUpperCase();
    const nextStatus = parseOrderStatusFromText(text);
    if (!nextStatus) {
      return {
        text: `לאיזה סטטוס להעביר את ${ordNum}? (למשל: „תעביר ${ordNum} לבטיפול” / „למוכנה לאיסוף” / „לסופקה”)`,
        toolCalls: [],
      };
    }
    const ordersRes = await getOrdersForAi(actor, { query: ordNum });
    const target = ordersRes.orders.find((o) => o.number.toUpperCase() === ordNum);
    if (!target) {
      return { text: `לא מצאתי הזמנה מספר ${ordNum}.`, toolCalls: [] };
    }
    const proposal: CrmAiActionProposal = {
      action: "update_order_status",
      title: `עדכון סטטוס הזמנה — ${target.number}`,
      summaryLines: [
        `הזמנה: ${target.number} (סוכן: ${target.createdByName})`,
        `סטטוס נוכחי: ${target.status}`,
        `סטטוס חדש: ${nextStatus}`,
      ],
      payload: {
        orderId: target.id,
        orderNumber: target.number,
        status: nextStatus,
      },
    };
    return {
      text: `הכנתי עדכון סטטוס עבור ${target.number} ל-„${nextStatus}”. לחץ אישור בכרטיס למטה:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 5. Create Quick Order from Chat (All Roles)
  if (/(תזמין|הזמן|פתח\s*הזמנה|הזמנה\s*חדשה|רוצה\s*להזמין)/i.test(text)) {
    const priceMatch = text.match(/(?:ב-?|מחיר\s*|₪)\s*(\d{3,6})/);
    const qtyMatch = text.match(/(?:כמות\s*|×|x\s*)(\d{1,3})|(\d{1,2})\s*(?:יח|יחידות)/i);
    const quantity = Number(qtyMatch?.[1] ?? qtyMatch?.[2] ?? 1) || 1;
    const explicitPrice = priceMatch ? Number(priceMatch[1]) : undefined;

    const cleanModelQuery = text
      .replace(/(תזמין|הזמן|פתח\s*הזמנה|הזמנה\s*חדשה|רוצה\s*להזמין|לי|את|של|דגם|כמות\s*\d+|\d+\s*יח\S*|ב-?\s*\d{3,6}|מחיר\s*\d{3,6}|ש״ח|שח|₪)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanModelQuery) {
      return {
        text: "איזה דגם תרצה להזמין ובאיזה מחיר?\nלדוגמה: *„תזמין לי MAX 6 ב-6800”* או *„הזמנה חדשה סופרה 4 כמות 2 ב-5200”*",
        toolCalls: [],
      };
    }

    const foundModels = await runSearchCatalogModels({ query: cleanModelQuery });
    const model = foundModels.models[0];
    if (!model) {
      return {
        text: `לא מצאתי דגם תואם ל-„${cleanModelQuery}” בקטלוג. נסה לכתוב את שם הדגם (למשל MAX 6, SUPRA 4, 10X).`,
        toolCalls: [],
      };
    }

    const unitShekels = explicitPrice ?? model.msrp ?? undefined;
    const agreedUnitPriceAgorot =
      unitShekels !== undefined ? Math.round(unitShekels * 100) : undefined;

    const proposal: CrmAiActionProposal = {
      action: "create_order",
      title: `פתיחת הזמנה מהירה — ${model.name}`,
      summaryLines: [
        `דגם: ${model.name} (${model.device})`,
        `כמות: ${quantity} יח׳`,
        unitShekels !== undefined
          ? `מחיר ליחידה: ₪${unitShekels.toLocaleString("he-IL")}${quantity > 1 ? ` (סה״כ ₪${(unitShekels * quantity).toLocaleString("he-IL")})` : ""}`
          : "מחיר: לפי מחירון",
        `סוכן מזמין: ${actor.name}`,
      ],
      payload: {
        modelId: model.id,
        modelName: model.name,
        quantity,
        agreedUnitPriceAgorot,
        fulfillmentType: "pickup",
      },
    };
    return {
      text: `הכנתי הזמנה מהירה עבור ${model.name}. בדוק את הפרטים בכרטיס למטה ולחץ „אישור וביצוע” (לאחר האישור תקבל גם כפתור שליחה מיידית למורן בוואטסאפ):`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 6. Create Customer from Chat (All Roles)
  if (/(פתח\s*לקוח|תפתח\s*לקוח|לקוח\s*חדש|הוסף\s*לקוח)/i.test(text)) {
    const phoneMatch = text.match(/(\+?\d[\d\s-]{7,14}\d)/);
    if (!phoneMatch) {
      return {
        text: "כדי לפתוח לקוח חדש, ציין שם וטלפון.\nלדוגמה: *„פתח לקוח חדש יוסי לוי 052-1234567”* או *„לקוח חדש חנות אופני העיר דני 054-7654321”*",
        toolCalls: [],
      };
    }
    const phone = phoneMatch[1].trim();
    const isStore = /חנות|עסק/i.test(text);
    const remainder = text
      .replace(phoneMatch[0], " ")
      .replace(/(פתח\s*לקוח|תפתח\s*לקוח|לקוח\s*חדש|הוסף\s*לקוח|חנות|עסק|טלפון|:|,)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const name = remainder || "לקוח חדש";
    const store = isStore ? name : "";
    const proposal: CrmAiActionProposal = {
      action: "create_customer",
      title: `פתיחת לקוח חדש — ${name}`,
      summaryLines: [
        `שם: ${name}`,
        `סוג: ${isStore ? "חנות / עסק" : "לקוח פרטי"}`,
        `טלפון: ${phone}`,
      ],
      payload: {
        customerType: isStore ? "store" : "private",
        name,
        store,
        phone,
      },
    };
    return {
      text: "הכנתי כרטיס לקוח חדש. אשר למטה כדי לשמור אותו במאגר:",
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 7. Update Inventory Quantity from Chat (Staff / Admin)
  if (/(תעדכן\s*(?:ב?מלאי|כמות)|עדכן\s*(?:ב?מלאי|כמות)|תוריד\s*\d+|הורד\s*\d+|תוסיף\s*\d+\s*ל|הוסף\s*\d+\s*ל)/i.test(text)) {
    if (!staff) {
      return {
        text: "עדכון כמויות מלאי זמין לצוות המשרד ולמנהלים בלבד. תוכל לשאול אותי כמה יחידות יש במלאי מכל פריט.",
        toolCalls: [],
      };
    }
    const decMatch = text.match(/(?:תוריד|הורד|הפחת)\s*(\d+)\s*(?:יח\S*\s*)?(?:מ-?|של\s*)?(.+)$/i);
    const incMatch = text.match(/(?:תוסיף|הוסף)\s*(\d+)\s*(?:יח\S*\s*)?(?:ל-?|למלאי\s*)?(.+)$/i);
    const setMatch = text.match(/(?:תעדכן|עדכן)\s*(?:ב?מלאי|כמות)?\s*(.+?)\s*(?:ל-?|לכמות\s*)(\d+)/i);

    let itemQuery = "";
    let mode: "set" | "inc" | "dec" = "set";
    let deltaOrTarget = 0;

    if (decMatch) {
      mode = "dec";
      deltaOrTarget = Number(decMatch[1]);
      itemQuery = decMatch[2].replace(/במלאי/g, "").trim();
    } else if (incMatch) {
      mode = "inc";
      deltaOrTarget = Number(incMatch[1]);
      itemQuery = incMatch[2].replace(/במלאי/g, "").trim();
    } else if (setMatch) {
      mode = "set";
      itemQuery = setMatch[1].replace(/במלאי/g, "").trim();
      deltaOrTarget = Number(setMatch[2]);
    }

    if (!itemQuery) {
      return {
        text: "איזה פריט לעדכן ולכמה יחידות?\nלדוגמה: *„תעדכן מלאי בקר 48V ל-10”* או *„תוריד 2 מבקר 48V”*",
        toolCalls: [],
      };
    }

    const foundInv = await runSearchInventoryStock({ query: itemQuery });
    const item = foundInv.items[0];
    if (!item) {
      return { text: `לא מצאתי פריט תואם ל-„${itemQuery}” במלאי.`, toolCalls: [] };
    }

    const newQuantity =
      mode === "dec"
        ? Math.max(0, item.quantity - deltaOrTarget)
        : mode === "inc"
          ? item.quantity + deltaOrTarget
          : Math.max(0, deltaOrTarget);

    const proposal: CrmAiActionProposal = {
      action: "update_inventory_quantity",
      title: `עדכון כמות במלאי — ${item.name}`,
      summaryLines: [
        `פריט: ${item.name}`,
        `כמות נוכחית: ${item.quantity} יח׳`,
        `כמות חדשה: ${newQuantity} יח׳`,
      ],
      payload: {
        itemId: item.id,
        itemName: item.name,
        previousQuantity: item.quantity,
        newQuantity,
      },
    };
    return {
      text: `הכנתי עדכון מלאי עבור „${item.name}” (${item.quantity} → ${newQuantity} יח׳). לחץ אישור כדי לעדכן:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 8. Update Repair Status (Staff / Admin)
  const repMatch = text.match(/\b(REP-\d{4,})\b/i);
  if (repMatch && /(עדכן|תעדכן|העבר|תעביר|סמן|שנה|סטטוס)/i.test(text)) {
    if (!staff) {
      return { text: "עדכון כרטיסי תיקון מעבדה זמין לצוות המשרד ולמנהלים בלבד.", toolCalls: [] };
    }
    const repNum = repMatch[1].toUpperCase();
    const nextStatus = parseRepairStatusFromText(text);
    if (!nextStatus) {
      return { text: `לאיזה סטטוס להעביר את ${repNum}? (התקבל / בטיפול / הסתיים)`, toolCalls: [] };
    }
    const repairs = await readCollection("repairs");
    const target = repairs.find((r) => r.number.toUpperCase() === repNum);
    if (!target) {
      return { text: `לא מצאתי תיקון מספר ${repNum}.`, toolCalls: [] };
    }
    const proposal: CrmAiActionProposal = {
      action: "update_repair_status",
      title: `עדכון סטטוס תיקון — ${target.number}`,
      summaryLines: [
        `תיקון: ${target.number} (${target.model})`,
        `סטטוס נוכחי: ${target.status}`,
        `סטטוס חדש: ${nextStatus}`,
      ],
      payload: {
        repairId: target.id,
        repairNumber: target.number,
        status: nextStatus,
      },
    };
    return {
      text: `הכנתי עדכון סטטוס לתיקון ${target.number} ל-„${nextStatus}”. לחץ אישור בכרטיס למטה:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 9. Add New Unlock Guide / Opening from Chat (Staff / Admin)
  if (/(תוסיף\s*פתיח|הוסף\s*פתיח|פתיחה\s*חדשה\s*ל)/i.test(text)) {
    if (!staff) {
      return { text: "הוספת מדריך פתיחה מהצ׳אט זמינה למנהלים ולצוות המשרד בלבד.", toolCalls: [] };
    }
    const splitMatch = text.match(/(?:לדגם|ל-?|עבור)\s*([^:]+):\s*(.+)$/);
    if (!splitMatch) {
      return {
        text: "כדי להוסיף פתיחה חדשה, כתוב בפורמט:\n*„תוסיף פתיחה לדגם MAX 9: נכנסים +/-, קוד 6581, P8=100”*",
        toolCalls: [],
      };
    }
    const model = splitMatch[1].trim();
    const unlockInstructions = splitMatch[2].trim();
    const device = /קורקינט/i.test(text) ? "קורקינט חשמלי" : "אופניים חשמליים";
    const proposal: CrmAiActionProposal = {
      action: "create_fault_opening",
      title: `הוספת מדריך פתיחה — ${model}`,
      summaryLines: [`דגם: ${model} (${device})`, `הוראות: ${unlockInstructions}`],
      payload: { model, device, unlockInstructions },
    };
    return {
      text: `הכנתי מדריך פתיחה חדש עבור „${model}”. לחץ אישור כדי לשמור במאגר התקלות והפתיחות:`,
      toolCalls: [{ toolName: "proposeAction", input: {}, output: proposal }],
    };
  }

  // 10. Read Queries: Orders / Pending Credit Requests
  if (/(הזמנות|הזמנה|זיכוי|זיכויים|מרלוג)/i.test(text)) {
    const pendingCreditOnly = /זיכוי|זיכויים/i.test(text);
    const statusFilter = pendingCreditOnly ? undefined : parseOrderStatusFromText(text);
    const ordersRes = await getOrdersForAi(actor, {
      status: statusFilter,
      pendingCreditOnly,
      query: ordNumberMatch?.[1],
    });
    const heading = pendingCreditOnly
      ? ordersRes.total > 0
        ? `נמצאו ${ordersRes.total} בקשות זיכוי/ביטול ממתינות לאישור:`
        : "אין כרגע בקשות זיכוי או ביטול ממתינות."
      : ordersRes.total > 0
        ? `נמצאו ${ordersRes.total} הזמנות${statusFilter ? ` בסטטוס „${statusFilter}”` : ""}:`
        : "לא נמצאו הזמנות תואמות.";
    return {
      text: heading,
      toolCalls: [
        {
          toolName: "crmOrders",
          input: { status: statusFilter, pendingCreditOnly },
          output: ordersRes,
        },
        {
          toolName: "suggestFollowUps",
          input: {},
          output: {
            prompts: staff
              ? ["תן לי תמונת מצב היום", "בקשות זיכוי ממתינות", "תזמין MAX 6 ב-6800"]
              : ["תזמין MAX 6 ב-6800", "איך פותחים הגבלה במקס 6?", "אילו פריטים יש במלאי?"],
          },
        },
      ],
    };
  }

  // 11. Read Queries: Customers (RBAC-scoped)
  if (/(לקוחות|חפש\s*לקוח|רשימת\s*לקוחות)/i.test(text)) {
    const q = text
      .replace(/(לקוחות|חפש\s*לקוח|רשימת\s*לקוחות|שלי|תראה|לי|את|כל)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const custRes = await getCustomersForAi(actor, q || undefined);
    return {
      text:
        custRes.total > 0
          ? `נמצאו ${custRes.total} לקוחות:`
          : "לא נמצאו לקוחות תואמים במאגר שלך.",
      toolCalls: [{ toolName: "crmCustomers", input: { query: q }, output: custRes }],
    };
  }

  // 12. Read Queries: Repairs (Staff / Admin only)
  if (/(תיקונים|תיקון|מעבדה)/i.test(text) || Boolean(repMatch)) {
    if (!staff) {
      return {
        text: "צפייה בתיקוני מעבדה זמינה לצוות המשרד ולמנהלים בלבד. תוכל לשאול אותי על תקלות נפוצות ופתיחות הגבלה של כל דגם!",
        toolCalls: [],
      };
    }
    const statusFilter = parseRepairStatusFromText(text);
    const repRes = await getRepairsForAi(actor, {
      status: statusFilter,
      query: repMatch?.[1],
    });
    return {
      text:
        repRes.total > 0
          ? `נמצאו ${repRes.total} כרטיסי תיקון במעבדה:`
          : "לא נמצאו כרטיסי תיקון תואמים.",
      toolCalls: [{ toolName: "crmRepairs", input: { status: statusFilter }, output: repRes }],
    };
  }

  // 13. Fallback to our super-genius knowledge engine (faults, 21 unlocks, inventory stock, catalog, comparisons)
  return runLocalAssistant(messages);
}

export function createCrmAssistantStream(messages: UIMessage[], actor: PublicUser) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const reply = await runCrmAssistant(messages, actor);

      for (const call of reply.toolCalls) {
        const toolCallId = `crm-${randomUUID()}`;
        writer.write({
          type: "tool-input-available",
          toolCallId,
          toolName: call.toolName,
          input: call.input,
        });
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: call.output,
        });
      }

      const textId = `text-${randomUUID()}`;
      writer.write({ type: "text-start", id: textId });
      writer.write({ type: "text-delta", id: textId, delta: reply.text });
      writer.write({ type: "text-end", id: textId });
    },
  });
}
