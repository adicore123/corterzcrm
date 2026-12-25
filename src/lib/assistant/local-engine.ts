import { randomUUID } from "node:crypto";
import { createUIMessageStream, type UIMessage } from "ai";
import {
  runSearchCatalogModels,
  runSearchFaultGuides,
  runSearchInventoryStock,
  type CatalogModelSearchOutput,
  type FaultGuideSearchOutput,
  type InventorySearchOutput,
} from "./tools";

export type LocalToolInvocation =
  | {
      toolName: "searchFaultGuides";
      input: { query?: string; modelName?: string; errorCode?: string };
      output: FaultGuideSearchOutput;
    }
  | {
      toolName: "searchInventoryStock";
      input: { query?: string };
      output: InventorySearchOutput;
    }
  | {
      toolName: "searchCatalogModels";
      input: { query?: string; device?: string };
      output: CatalogModelSearchOutput;
    };

export type LocalAssistantReply = {
  text: string;
  toolCalls: LocalToolInvocation[];
};

const STOP_WORDS = new Set([
  "מה",
  "מי",
  "איך",
  "איפה",
  "האם",
  "יש",
  "אין",
  "אילו",
  "איזה",
  "כמה",
  "של",
  "על",
  "את",
  "לי",
  "לו",
  "לנו",
  "לכם",
  "בבקשה",
  "תן",
  "תראה",
  "תציג",
  "הצג",
  "אפשר",
  "רוצה",
  "לדעת",
  "לגבי",
  "בקשר",
  "כל",
  "הכל",
  "כרגע",
  "במאגר",
  "במערכת",
  "במחסן",
  "במלאי",
  "מלאי",
  "המלאי",
  "פריטים",
  "פריט",
  "יחידות",
  "יחידה",
  "קוד",
  "קודי",
  "קודים",
  "תקלה",
  "תקלות",
  "נפוצה",
  "נפוצות",
  "הנפוצים",
  "הנפוצות",
  "שגיאה",
  "שגיאות",
  "דגם",
  "דגמים",
  "הדגם",
  "הדגמים",
  "לדגם",
  "בדגם",
  "בקטלוג",
  "קטלוג",
  "מפרט",
  "טכני",
  "מחיר",
  "מחירון",
  "הוראות",
  "פתיחת",
  "פתיחה",
  "פותחים",
  "לפתוח",
  "הגבלה",
  "ההגבלה",
  "תמונה",
  "תמונות",
  "שלח",
  "תשלח",
  "קורטז",
  "cortez",
  "הסוכן",
  "סוכן",
  "וכמה",
  "ומה",
  "זה",
  "זאת",
  "הוא",
  "היא",
  "הם",
]);

const SENSITIVE_PATTERN =
  /(מחיר\s*עלות|מחירי\s*עלות|עלות\s*קני|שווי\s*מחסן|שווי\s*מלאי|פרטי\s*לקוח|טלפון\s*של\s*לקוח|רשימת\s*לקוחות|לקוחות\s*של|הזמנות\s*של|כרטיסי\s*תיקון|סיסמ|password|costprice)/i;

const GREETING_PATTERN =
  /^(היי|הי|שלום|אהלן|בוקר\s*טוב|ערב\s*טוב|מה\s*קורה|מה\s*נשמע|עזרה|help|hi|hello)[!?.?\s]*$/i;

const FAULT_INTENT_PATTERN =
  /(תקל|קוד|שגיא|פתיח|פותח|לפתוח|הגבל|מהירות|ביטול\s*הגבל|להוריד\s*הגבל|איפוס|מהבהב|לא\s*עובד|לא\s*נוסע|לא\s*נדלק|סרטון|אבחון|בעי)/i;

const UNLOCK_INTENT_PATTERN = /(פתיח|פותח|לפתוח|הגבל|מהירות|ביטול\s*הגבל|להוריד\s*הגבל)/i;

const INVENTORY_INTENT_PATTERN =
  /(מלאי|יחידות|כמה\s*יש|נשאר|אזל|מחסן|חלקי\s*חילוף|פריטים?\s*במלאי|זמין\s*במלאי|זמינות)/i;

const MODEL_INTENT_PATTERN =
  /(קטלוג|מפרט|מחירון|מחיר|טווח|משקל|מידות|קיפול|דגמים|אופניים|קורקינט)/i;

function extractMessageText(message: UIMessage): string {
  if (!Array.isArray(message.parts)) return "";
  return message.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join(" ")
    .trim();
}

function extractErrorCode(text: string): string | undefined {
  const alphaCode = text.match(/\b([EeFf]\s*-?\s*\d{1,3}|ERR\s*-?\s*\d{1,3})\b/);
  if (alphaCode) {
    return alphaCode[1].replace(/[\s-]+/g, "").toUpperCase();
  }
  const hebrewCode = text.match(/(?:קוד|שגיאה|תקלה)\s*(?:מספר\s*)?([A-Za-z]?\d{1,3})\b/);
  if (hebrewCode) {
    return hebrewCode[1].toUpperCase();
  }
  return undefined;
}

function stripHebrewPrefix(token: string): string {
  // Strip common single-letter Hebrew prefixes attached with hyphen (e.g. ב-MAX, ל-X3, של-MAX)
  const hyphen = token.match(/^[בלמהושכ]-(.+)$/);
  if (hyphen) return hyphen[1];
  return token;
}

function extractKeywords(text: string, errorCode?: string): string[] {
  const cleaned = text
    .replace(/[?!.,:;"'()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const rawTokens = cleaned.split(" ").map(stripHebrewPrefix).filter(Boolean);
  const codeNorm = errorCode?.toLowerCase();

  return rawTokens.filter((token) => {
    const lower = token.toLocaleLowerCase("he");
    if (lower.length < 2 && !/^\d+$/.test(lower)) return false;
    if (codeNorm && lower === codeNorm) return false;
    if (STOP_WORDS.has(lower)) return false;
    return true;
  });
}

async function smartSearchFaults(
  keywords: string[],
  errorCode?: string,
  allFallback = false,
): Promise<{ input: { query?: string; modelName?: string; errorCode?: string }; output: FaultGuideSearchOutput }> {
  const query = keywords.join(" ").trim() || undefined;
  const primaryInput = { query, errorCode };
  let output = await runSearchFaultGuides(primaryInput);

  if (output.totalMatches === 0 && keywords.length > 1) {
    // Try each keyword individually (e.g. model name mixed with extra words)
    for (const kw of keywords) {
      const attempt = await runSearchFaultGuides({ modelName: kw, errorCode });
      if (attempt.totalMatches > 0) {
        return { input: { modelName: kw, errorCode }, output: attempt };
      }
      const attemptQuery = await runSearchFaultGuides({ query: kw, errorCode });
      if (attemptQuery.totalMatches > 0) {
        return { input: { query: kw, errorCode }, output: attemptQuery };
      }
    }
  }

  if (output.totalMatches === 0 && errorCode) {
    const codeOnly = await runSearchFaultGuides({ errorCode });
    if (codeOnly.totalMatches > 0) {
      return { input: { errorCode }, output: codeOnly };
    }
  }

  if (output.totalMatches === 0 && allFallback) {
    output = await runSearchFaultGuides({});
    return { input: {}, output };
  }

  return { input: primaryInput, output };
}

async function smartSearchInventory(
  keywords: string[],
  allFallback = false,
): Promise<{ input: { query?: string }; output: InventorySearchOutput }> {
  const query = keywords.join(" ").trim() || undefined;
  let output = await runSearchInventoryStock({ query });

  if (output.totalMatches === 0 && keywords.length > 1) {
    for (const kw of keywords) {
      if (kw.length < 2) continue;
      const attempt = await runSearchInventoryStock({ query: kw });
      if (attempt.totalMatches > 0) {
        return { input: { query: kw }, output: attempt };
      }
    }
  }

  if (output.totalMatches === 0 && allFallback) {
    output = await runSearchInventoryStock({});
    return { input: {}, output };
  }

  return { input: { query }, output };
}

async function smartSearchModels(
  keywords: string[],
  allFallback = false,
): Promise<{ input: { query?: string }; output: CatalogModelSearchOutput }> {
  const query = keywords.join(" ").trim() || undefined;
  let output = await runSearchCatalogModels({ query });

  if (output.totalMatches === 0 && keywords.length > 1) {
    for (const kw of keywords) {
      if (kw.length < 2) continue;
      const attempt = await runSearchCatalogModels({ query: kw });
      if (attempt.totalMatches > 0) {
        return { input: { query: kw }, output: attempt };
      }
    }
  }

  if (output.totalMatches === 0 && allFallback) {
    output = await runSearchCatalogModels({});
    return { input: {}, output };
  }

  return { input: { query }, output };
}

function summarizeFaults(output: FaultGuideSearchOutput, focusUnlock: boolean): string {
  if (output.guides.length === 0) {
    return "לא מצאתי מדריך תקלות תואם לשאלה הזו במאגר.";
  }

  const lines: string[] = [];
  const totalPhotos = output.guides.reduce((sum, g) => sum + g.photos.length, 0);

  if (output.guides.length === 1) {
    const g = output.guides[0];
    lines.push(`מצאתי את מדריך התקלות עבור ${g.model} (${g.device}):`);
    if (g.summary) lines.push(g.summary);
    if (focusUnlock && g.unlockInstructions) {
      lines.push(`\nהוראות פתיחת הגבלה — ${g.model}:\n${g.unlockInstructions}`);
    } else if (g.commonFaults.length > 0) {
      lines.push(`\nנמצאו ${g.commonFaults.length} תקלות רלוונטיות (מוצגות בפירוט בכרטיסייה למטה):`);
      for (const f of g.commonFaults.slice(0, 5)) {
        const codePart = f.code ? `[${f.code}] ` : "";
        const solPart = f.solution ? ` — פתרון: ${f.solution}` : "";
        lines.push(`• ${codePart}${f.title}${solPart}`);
      }
      if (g.unlockInstructions) {
        lines.push(`\nהוראות פתיחת הגבלה:\n${g.unlockInstructions}`);
      }
    } else if (g.unlockInstructions) {
      lines.push(`\nהוראות פתיחת הגבלה:\n${g.unlockInstructions}`);
    }
  } else {
    const unlockGuides = focusUnlock
      ? output.guides.filter((g) => Boolean(g.unlockInstructions.trim()))
      : [];
    if (focusUnlock && unlockGuides.length > 0) {
      lines.push(`מצאתי הוראות פתיחת הגבלה עבור ${unlockGuides.length} דגמים מתאימים:`);
      for (const g of unlockGuides.slice(0, 3)) {
        lines.push(`\n${g.model} (${g.device}):\n${g.unlockInstructions}`);
      }
    } else {
      lines.push(`מצאתי ${output.totalMatches} מדריכי תקלות מתאימים במאגר:`);
      for (const g of output.guides.slice(0, 6)) {
        const unlockNote = g.unlockInstructions ? ` · כולל הוראות פתיחת הגבלה` : "";
        lines.push(`• ${g.model} (${g.device}) — ${g.commonFaults.length} תקלות${unlockNote}`);
      }
    }
  }

  if (totalPhotos > 0) {
    lines.push(`\nצירפתי כאן ${totalPhotos} תמונות מהמאגר — אפשר ללחוץ על כל תמונה להגדלה.`);
  }

  return lines.join("\n");
}

function summarizeInventory(output: InventorySearchOutput): string {
  if (output.items.length === 0) {
    return "לא נמצאו פריטים תואמים במלאי.";
  }
  const statusHe: Record<string, string> = {
    in_stock: "במלאי",
    low_stock: "מלאי נמוך",
    out_of_stock: "אזל מהמלאי",
  };
  const lines: string[] = [
    output.totalMatches === 1
      ? `מצאתי את הפריט במלאי:`
      : `נמצאו ${output.totalMatches} פריטים במלאי:`,
  ];
  for (const item of output.items.slice(0, 10)) {
    lines.push(`• ${item.name} — ${item.quantity} יח׳ (${statusHe[item.status] ?? item.status})`);
  }
  const withPhotos = output.items.filter((i) => Boolean(i.photoUrl)).length;
  if (withPhotos > 0) {
    lines.push(`\nצירפתי את תמונות הפריטים מהמלאי בכרטיסיות למטה.`);
  }
  return lines.join("\n");
}

function summarizeModels(output: CatalogModelSearchOutput): string {
  if (output.models.length === 0) {
    return "לא נמצאו דגמים תואמים בקטלוג.";
  }
  const lines: string[] = [
    output.totalMatches === 1
      ? `מצאתי את הדגם בקטלוג:`
      : `נמצאו ${output.totalMatches} דגמים בקטלוג:`,
  ];
  for (const m of output.models.slice(0, 6)) {
    const price = typeof m.msrp === "number" ? ` · מחירון ₪${m.msrp.toLocaleString("he-IL")}` : "";
    lines.push(`• ${m.name} (${m.device})${price}`);
  }
  const totalPhotos = output.models.reduce((sum, m) => sum + m.photos.length, 0);
  if (totalPhotos > 0) {
    lines.push(`\nתמונות הדגמים והמפרט מוצגות בכרטיסיות למטה.`);
  }
  return lines.join("\n");
}

export async function runLocalAssistant(messages: UIMessage[]): Promise<LocalAssistantReply> {
  const userMessages = messages.filter((m) => m.role === "user");
  const latestText = extractMessageText(userMessages[userMessages.length - 1] ?? { id: "", role: "user", parts: [] });

  if (!latestText) {
    return {
      text: "אפשר לשאול אותי על קודי תקלה של כל דגם, הוראות פתיחת הגבלה, זמינות וכמות יחידות במלאי או מפרט דגמים.",
      toolCalls: [],
    };
  }

  if (SENSITIVE_PATTERN.test(latestText)) {
    return {
      text: "בפורטל הסוכנים אין גישה למחירי עלות, שווי מחסן, פרטי לקוחות או כרטיסי תיקון פרטיים.\nאפשר לשאול אותי חופשי על תקלות נפוצות וקודי שגיאה, הוראות פתיחת הגבלה, כמות יחידות במלאי וקטלוג הדגמים (כולל תמונות).",
      toolCalls: [],
    };
  }

  if (GREETING_PATTERN.test(latestText)) {
    const [faults, inv, models] = await Promise.all([
      runSearchFaultGuides({}),
      runSearchInventoryStock({}),
      runSearchCatalogModels({}),
    ]);
    return {
      text: `שלום! אני הסוכן החכם של Cortez.\nכרגע זמינים אצלי במאגר ${faults.totalMatches} מדריכי תקלות, ${inv.totalMatches} פריטי מלאי ו-${models.totalMatches} דגמים בקטלוג.\n\nאפשר לשאול אותי למשל:\n• מה קודי התקלה של דגם מסוים?\n• כמה יחידות יש במלאי מפריט מסוים?\n• איך פותחים הגבלה בדגם?\n• מה המפרט והמחיר של דגם?`,
      toolCalls: [],
    };
  }

  const errorCode = extractErrorCode(latestText);
  let keywords = extractKeywords(latestText, errorCode);

  // Carry over model/item context from previous user turn if the current question has no specific keywords
  if (keywords.length === 0 && !errorCode && userMessages.length >= 2) {
    const prevText = extractMessageText(userMessages[userMessages.length - 2]);
    const prevKeywords = extractKeywords(prevText);
    if (prevKeywords.length > 0 && prevKeywords.length <= 3) {
      keywords = prevKeywords;
    }
  }

  const wantsFaults = Boolean(errorCode) || FAULT_INTENT_PATTERN.test(latestText);
  const wantsUnlock = UNLOCK_INTENT_PATTERN.test(latestText);
  const wantsInventory = INVENTORY_INTENT_PATTERN.test(latestText);
  const wantsModels = MODEL_INTENT_PATTERN.test(latestText);

  const toolCalls: LocalToolInvocation[] = [];
  const sections: string[] = [];

  if (wantsFaults && !wantsInventory) {
    const res = await smartSearchFaults(keywords, errorCode, keywords.length === 0);
    toolCalls.push({ toolName: "searchFaultGuides", input: res.input, output: res.output });
    sections.push(summarizeFaults(res.output, wantsUnlock));
  } else if (wantsInventory && !wantsFaults) {
    const res = await smartSearchInventory(keywords, keywords.length === 0);
    toolCalls.push({ toolName: "searchInventoryStock", input: res.input, output: res.output });
    sections.push(summarizeInventory(res.output));
  } else if (wantsModels && !wantsFaults && !wantsInventory) {
    const res = await smartSearchModels(keywords, keywords.length === 0);
    toolCalls.push({ toolName: "searchCatalogModels", input: res.input, output: res.output });
    sections.push(summarizeModels(res.output));
  } else {
    // Broad or combined question: search all 3 domains in parallel
    const [faultRes, invRes, modelRes] = await Promise.all([
      smartSearchFaults(keywords, errorCode, false),
      smartSearchInventory(keywords, false),
      smartSearchModels(keywords, false),
    ]);

    if (faultRes.output.totalMatches > 0) {
      toolCalls.push({ toolName: "searchFaultGuides", input: faultRes.input, output: faultRes.output });
      sections.push(summarizeFaults(faultRes.output, wantsUnlock));
    }
    if (invRes.output.totalMatches > 0) {
      toolCalls.push({ toolName: "searchInventoryStock", input: invRes.input, output: invRes.output });
      sections.push(summarizeInventory(invRes.output));
    }
    if (modelRes.output.totalMatches > 0) {
      toolCalls.push({ toolName: "searchCatalogModels", input: modelRes.input, output: modelRes.output });
      sections.push(summarizeModels(modelRes.output));
    }
  }

  // If nothing matched at all, show helpful list of what IS in the system
  if (sections.length === 0 || (toolCalls.length === 1 && sections[0]?.startsWith("לא "))) {
    const [allFaults, allInv, allModels] = await Promise.all([
      runSearchFaultGuides({}),
      runSearchInventoryStock({}),
      runSearchCatalogModels({}),
    ]);
    const hints: string[] = [];
    if (allFaults.guides.length > 0) {
      hints.push(`מדריכי תקלות קיימים: ${allFaults.guides.map((g) => g.model).join(" · ")}`);
    }
    if (allInv.items.length > 0) {
      hints.push(`דוגמאות מהמלאי: ${allInv.items.slice(0, 6).map((i) => i.name).join(" · ")}`);
    }
    if (allModels.models.length > 0) {
      hints.push(`דגמים בקטלוג: ${allModels.models.slice(0, 6).map((m) => m.name).join(" · ")}`);
    }
    const baseMsg = sections[0] || "לא מצאתי התאמה מדויקת במאגר לשאלה הזו.";
    return {
      text: hints.length > 0
        ? `${baseMsg}\n\nאפשר לנסות לשאול לפי אחד השמות הקיימים במערכת:\n${hints.map((h) => `• ${h}`).join("\n")}`
        : baseMsg,
      toolCalls: toolCalls.filter((tc) => {
        if (tc.toolName === "searchFaultGuides") return tc.output.totalMatches > 0;
        if (tc.toolName === "searchInventoryStock") return tc.output.totalMatches > 0;
        return tc.output.totalMatches > 0;
      }),
    };
  }

  return {
    text: sections.join("\n\n"),
    toolCalls,
  };
}

export function createLocalAssistantStream(messages: UIMessage[]) {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const reply = await runLocalAssistant(messages);

      for (const call of reply.toolCalls) {
        const toolCallId = `local-${randomUUID()}`;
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
