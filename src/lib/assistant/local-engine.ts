import { randomUUID } from "node:crypto";
import { createUIMessageStream, type UIMessage } from "ai";
import {
  extractComparisonPair,
  extractMaxBudgetShekels,
  extractMentionedComponents,
  stripHebrewPrefix,
} from "./nlp";
import {
  runCompareCatalogModels,
  runSearchCatalogModels,
  runSearchFaultGuides,
  runSearchInventoryStock,
  type CatalogModelSearchOutput,
  type FaultGuideSearchOutput,
  type InventorySearchOutput,
  type ModelComparisonOutput,
} from "./tools";

export type FollowUpsOutput = {
  prompts: string[];
};

export type LocalToolInvocation =
  | {
      toolName: "searchFaultGuides";
      input: { query?: string; modelName?: string; errorCode?: string };
      output: FaultGuideSearchOutput;
    }
  | {
      toolName: "searchInventoryStock";
      input: { query?: string; status?: "in_stock" | "low_stock" | "out_of_stock" };
      output: InventorySearchOutput;
    }
  | {
      toolName: "searchCatalogModels";
      input: {
        query?: string;
        device?: string;
        maxPrice?: number;
        sortBy?: "name" | "price_asc" | "price_desc" | "range_desc" | "weight_asc";
      };
      output: CatalogModelSearchOutput;
    }
  | {
      toolName: "compareCatalogModels";
      input: { leftQuery: string; rightQuery: string };
      output: ModelComparisonOutput;
    }
  | {
      toolName: "suggestFollowUps";
      input: Record<string, never>;
      output: FollowUpsOutput;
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
  "שלו",
  "שלה",
  "שלהם",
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
  "עולה",
  "הוראות",
  "פתיחת",
  "פתיחה",
  "פותחים",
  "לפתוח",
  "הגבלה",
  "ההגבלה",
  "תמונה",
  "תמונות",
  "סרטון",
  "סרטונים",
  "קובץ",
  "קבצים",
  "מדריך",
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
  "הכי",
  "מומלץ",
  "מומלצים",
  "מתאים",
  "טוב",
  "טובים",
  "זול",
  "יקר",
  "ארוך",
  "קל",
  "חזק",
  "עד",
  "מתחת",
  "תקציב",
  "שח",
  "ש״ח",
  "שקל",
  "שקלים",
  "אזל",
  "אזלו",
  "נמוך",
  "חסר",
  "חסרים",
  "זמין",
  "זמינים",
  "חלקי",
  "חילוף",
  "חלקים",
]);

const SENSITIVE_PATTERN =
  /(מחיר\s*עלות|מחירי\s*עלות|עלות\s*קני|שווי\s*מחסן|שווי\s*מלאי|פרטי\s*לקוח|טלפון\s*של\s*לקוח|רשימת\s*לקוחות|לקוחות\s*של|הזמנות\s*של|כרטיסי\s*תיקון|סיסמ|password|costprice)/i;

const GREETING_PATTERN =
  /^(היי|הי|שלום|אהלן|בוקר\s*טוב|ערב\s*טוב|מה\s*קורה|מה\s*נשמע|עזרה|help|hi|hello)[!?.?\s]*$/i;

const FAULT_INTENT_PATTERN =
  /(תקל|קוד|שגיא|פתיח|פותח|לפתוח|הגבל|מהירות|ביטול\s*הגבל|להוריד\s*הגבל|איפוס|מהבהב|לא\s*עובד|לא\s*נוסע|לא\s*נדלק|סרטון|אבחון|בעי|מדריך|הערות)/i;

const UNLOCK_INTENT_PATTERN = /(פתיח|פותח|לפתוח|הגבל|מהירות|ביטול\s*הגבל|להוריד\s*הגבל)/i;

const INVENTORY_INTENT_PATTERN =
  /(מלאי|יחידות|כמה\s*יש|נשאר|אזל|מחסן|חלקי\s*חילוף|חלקים|פריטים?\s*במלאי|זמין\s*במלאי|זמינות|חסר\s*במלאי)/i;

const MODEL_INTENT_PATTERN =
  /(קטלוג|מפרט|מחירון|מחיר|עולה|טווח|משקל|מידות|קיפול|דגמים|אופניים|קורקינט|מומלץ|תקציב|הכי\s*זול|הכי\s*קל|הכי\s*חזק)/i;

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

/**
 * Inspects previous assistant tool outputs (from newest to oldest) to track the active Cortez model
 * in multi-turn conversations (e.g. user asks about MAX 6, then asks "ומה קודי התקלה שלו?").
 */
function findActiveModelInHistory(messages: UIMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== "assistant" || !Array.isArray(msg.parts)) continue;
    for (const part of msg.parts) {
      if (!part || typeof part !== "object" || !("type" in part)) continue;
      const typed = part as { type: string; state?: string; output?: unknown };
      if (typed.state !== "output-available" || !typed.output || typeof typed.output !== "object") continue;

      if (typed.type === "tool-searchFaultGuides") {
        const out = typed.output as FaultGuideSearchOutput;
        if (out.guides?.length === 1 && out.guides[0]?.model) {
          return out.guides[0].model;
        }
      }
      if (typed.type === "tool-searchCatalogModels") {
        const out = typed.output as CatalogModelSearchOutput;
        if (out.models?.length === 1 && out.models[0]?.name) {
          return out.models[0].name;
        }
      }
    }
  }
  return undefined;
}

function detectInventoryStatusFilter(text: string): "in_stock" | "low_stock" | "out_of_stock" | undefined {
  if (/(אזל|חסר|אין\s*במלאי|נגמר)/i.test(text)) return "out_of_stock";
  if (/(מלאי\s*נמוך|עומד\s*להיגמר|כמעט\s*נגמר)/i.test(text)) return "low_stock";
  return undefined;
}

function detectDeviceFilter(text: string): string | undefined {
  const hasScooter = /קורקינט/i.test(text);
  const hasBike = /אופניים|אופני/i.test(text);
  if (hasScooter && !hasBike) return "קורקינט חשמלי";
  if (hasBike && !hasScooter) return "אופניים חשמליים";
  return undefined;
}

function detectModelSort(text: string): "name" | "price_asc" | "price_desc" | "range_desc" | "weight_asc" {
  if (/(הכי\s*זול|זולים|מחיר\s*נמוך)/i.test(text)) return "price_asc";
  if (/(הכי\s*יקר|פרימיום|הכי\s*חזק)/i.test(text)) return "price_desc";
  if (/(טווח\s*ארוך|הכי\s*רחוק|טווח\s*גדול|ק״מ)/i.test(text)) return "range_desc";
  if (/(הכי\s*קל|קל\s*משקל|קלים)/i.test(text)) return "weight_asc";
  return "name";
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
  status?: "in_stock" | "low_stock" | "out_of_stock",
  allFallback = false,
): Promise<{ input: { query?: string; status?: "in_stock" | "low_stock" | "out_of_stock" }; output: InventorySearchOutput }> {
  const query = keywords.join(" ").trim() || undefined;
  let output = await runSearchInventoryStock({ query, status });

  if (output.totalMatches === 0 && keywords.length > 1) {
    for (const kw of keywords) {
      if (kw.length < 2) continue;
      const attempt = await runSearchInventoryStock({ query: kw, status });
      if (attempt.totalMatches > 0) {
        return { input: { query: kw, status }, output: attempt };
      }
    }
  }

  if (output.totalMatches === 0 && allFallback) {
    output = await runSearchInventoryStock({ status });
    return { input: { status }, output };
  }

  return { input: { query, status }, output };
}

function summarizeFaults(output: FaultGuideSearchOutput, focusUnlock: boolean): string {
  if (output.guides.length === 0) {
    return "לא מצאתי מדריך תקלות תואם לשאלה הזו במאגר.";
  }

  const lines: string[] = [];
  const totalPhotos = output.guides.reduce((sum, g) => sum + g.photos.length, 0);
  const totalAttachments = output.guides.reduce((sum, g) => sum + g.attachments.length, 0);

  if (output.guides.length === 1) {
    const g = output.guides[0];
    lines.push(`מצאתי את מדריך התקלות עבור ${g.model} (${g.device}):`);
    if (g.summary) lines.push(g.summary);
    if (focusUnlock && g.unlockInstructions) {
      lines.push(`\nהוראות פתיחת הגבלה — ${g.model}:\n${g.unlockInstructions}`);
    } else if (g.commonFaults.length > 0) {
      lines.push(`\nנמצאו ${g.commonFaults.length} תקלות רלוונטיות (מוצגות בפירוט בכרטיסייה למטה):`);
      for (const f of g.commonFaults.slice(0, 6)) {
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
    if (g.notes) {
      lines.push(`\nהערות טכניות:\n${g.notes}`);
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

  const mediaParts: string[] = [];
  if (totalPhotos > 0) mediaParts.push(`${totalPhotos} תמונות`);
  if (totalAttachments > 0) mediaParts.push(`${totalAttachments} קבצים/סרטונים`);
  if (mediaParts.length > 0) {
    lines.push(`\nצירפתי כאן ${mediaParts.join(" ו-")} מהמאגר בכרטיסייה למטה.`);
  }

  return lines.join("\n");
}

function summarizeInventory(output: InventorySearchOutput, prefix?: string): string {
  if (output.items.length === 0) {
    return "לא נמצאו פריטים תואמים במלאי.";
  }
  const statusHe: Record<string, string> = {
    in_stock: "במלאי",
    low_stock: "מלאי נמוך",
    out_of_stock: "אזל מהמלאי",
  };
  const header =
    prefix ??
    (output.totalMatches === 1
      ? "מצאתי את הפריט במלאי:"
      : `נמצאו ${output.totalMatches} פריטים במלאי:`);
  const lines: string[] = [header];
  for (const item of output.items.slice(0, 10)) {
    lines.push(`• ${item.name} — ${item.quantity} יח׳ (${statusHe[item.status] ?? item.status})`);
  }
  return lines.join("\n");
}

function summarizeModels(output: CatalogModelSearchOutput, advisorNote?: string): string {
  if (output.models.length === 0) {
    return "לא נמצאו דגמים תואמים בקטלוג לפי הסינון שביקשת.";
  }
  const lines: string[] = [
    advisorNote ??
      (output.totalMatches === 1
        ? "מצאתי את הדגם בקטלוג:"
        : `נמצאו ${output.totalMatches} דגמים מתאימים בקטלוג:`),
  ];
  for (const m of output.models.slice(0, 6)) {
    const price = typeof m.msrp === "number" ? ` · מחירון ₪${m.msrp.toLocaleString("he-IL")}` : "";
    const range = typeof m.metrics?.rangeKm === "number" ? ` · טווח ${m.metrics.rangeKm} ק״מ` : "";
    lines.push(`• ${m.name} (${m.device})${price}${range}`);
  }
  return lines.join("\n");
}

function buildFollowUps(
  toolCalls: LocalToolInvocation[],
  activeModel?: string,
): string[] {
  const prompts: string[] = [];

  const faultCall = toolCalls.find((c) => c.toolName === "searchFaultGuides");
  const modelCall = toolCalls.find((c) => c.toolName === "searchCatalogModels");

  const focusModel =
    (faultCall?.toolName === "searchFaultGuides" && faultCall.output.guides.length === 1
      ? faultCall.output.guides[0].model
      : undefined) ??
    (modelCall?.toolName === "searchCatalogModels" && modelCall.output.models.length === 1
      ? modelCall.output.models[0].name
      : undefined) ??
    activeModel;

  if (focusModel) {
    prompts.push(`איך פותחים הגבלה ב-${focusModel}?`);
    prompts.push(`כל קודי התקלה של ${focusModel}`);
    prompts.push(`מפרט ומחיר של ${focusModel}`);
    prompts.push(`אילו חלקים במלאי יש ל-${focusModel}?`);
  } else {
    prompts.push("מה אזל או במלאי נמוך כרגע?");
    prompts.push("אילו דגמים יש עם הוראות פתיחת הגבלה?");
    prompts.push("אופניים מומלצים עד 5500 ש״ח");
  }

  return prompts.slice(0, 4);
}

export async function runLocalAssistant(messages: UIMessage[]): Promise<LocalAssistantReply> {
  const userMessages = messages.filter((m) => m.role === "user");
  const latestText = extractMessageText(
    userMessages[userMessages.length - 1] ?? { id: "", role: "user", parts: [] },
  );

  if (!latestText) {
    return {
      text: "אפשר לשאול אותי על קודי תקלה של כל דגם, הוראות פתיחת הגבלה, זמינות וכמות יחידות במלאי, השוואת דגמים או מפרט.",
      toolCalls: [],
    };
  }

  if (SENSITIVE_PATTERN.test(latestText)) {
    return {
      text: "בפורטל הסוכנים אין גישה למחירי עלות, שווי מחסן, פרטי לקוחות או כרטיסי תיקון פרטיים.\nאפשר לשאול אותי חופשי על תקלות נפוצות וקודי שגיאה, הוראות פתיחת הגבלה, כמות יחידות במלאי, השוואת דגמים וקטלוג (כולל תמונות וסרטונים).",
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
      text: `שלום! אני הסוכן החכם של Cortez.\nכרגע זמינים אצלי במאגר ${faults.totalMatches} מדריכי תקלות, ${inv.totalMatches} פריטי מלאי ו-${models.totalMatches} דגמים בקטלוג.\n\nאפשר לשאול אותי למשל:\n• איך פותחים הגבלה במקס 6?\n• מה קוד תקלה E07? (בודק גם חלקי חילוף במלאי)\n• תשווה בין מקס 6 לסופרה 4\n• מה אזל או במלאי נמוך כרגע?`,
      toolCalls: [
        {
          toolName: "suggestFollowUps",
          input: {},
          output: {
            prompts: [
              "איך פותחים הגבלה במקס 6?",
              "מה אזל או במלאי נמוך כרגע?",
              "תשווה בין מקס 6 לסופרה 4",
              "אופניים מומלצים עד 5500 ש״ח",
            ],
          },
        },
      ],
    };
  }

  // Fast-path for exact model selection from the Unlock Picker modal ("איך פותחים הגבלה ב-<model>?")
  const exactUnlockMatch = latestText.match(/^איך\s+פותחים\s+הגבלה\s+ב-(.+?)\??$/);
  if (exactUnlockMatch?.[1]) {
    const exactModel = exactUnlockMatch[1].trim();
    const res = await runSearchFaultGuides({ modelName: exactModel });
    if (res.totalMatches > 0) {
      return {
        text: summarizeFaults(res, true),
        toolCalls: [
          { toolName: "searchFaultGuides", input: { modelName: exactModel }, output: res },
          {
            toolName: "suggestFollowUps",
            input: {},
            output: { prompts: buildFollowUps([{ toolName: "searchFaultGuides", input: { modelName: exactModel }, output: res }]) },
          },
        ],
      };
    }
  }

  // 1. Head-to-head model comparison
  const comparisonPair = extractComparisonPair(latestText);
  if (comparisonPair) {
    const [leftQuery, rightQuery] = comparisonPair;
    const compOutput = await runCompareCatalogModels({ leftQuery, rightQuery });
    if (compOutput.left && compOutput.right) {
      const lines = [
        `השוואה בין ${compOutput.left.name} ל-${compOutput.right.name}:`,
        ...compOutput.highlights.map((h) => `• ${h}`),
        "\nפירוט המפרט, המחירים והתמונות מופיעים בכרטיסיית ההשוואה למטה.",
      ];
      return {
        text: lines.join("\n"),
        toolCalls: [
          {
            toolName: "compareCatalogModels",
            input: { leftQuery, rightQuery },
            output: compOutput,
          },
          {
            toolName: "suggestFollowUps",
            input: {},
            output: {
              prompts: [
                `איך פותחים הגבלה ב-${compOutput.left.name}?`,
                `איך פותחים הגבלה ב-${compOutput.right.name}?`,
                `קודי תקלה של ${compOutput.left.name}`,
              ],
            },
          },
        ],
      };
    }
  }

  const errorCode = extractErrorCode(latestText);
  const maxBudget = extractMaxBudgetShekels(latestText);
  const deviceFilter = detectDeviceFilter(latestText);
  const invStatusFilter = detectInventoryStatusFilter(latestText);
  const activeModel = findActiveModelInHistory(messages.slice(0, -1));

  let keywords = extractKeywords(latestText, errorCode);
  // Strip pure budget numbers from keywords when budget filter was already extracted
  if (maxBudget !== undefined) {
    keywords = keywords.filter((kw) => kw !== String(maxBudget));
  }
  // Strip device words when deviceFilter was already extracted
  if (deviceFilter) {
    keywords = keywords.filter((kw) => !/^(אופניים|אופני|קורקינט|חשמליים|חשמלי)$/i.test(kw));
  }

  // Multi-turn memory: if the user asked a follow-up with no model/item name (e.g. "ומה קודי התקלה שלו?"), inject activeModel!
  let usedActiveModel = false;
  if (keywords.length === 0 && !errorCode && !maxBudget && !invStatusFilter && !deviceFilter && activeModel) {
    keywords = [activeModel];
    usedActiveModel = true;
  }

  const wantsFaults = Boolean(errorCode) || FAULT_INTENT_PATTERN.test(latestText);
  const wantsUnlock = UNLOCK_INTENT_PATTERN.test(latestText);
  const wantsInventory = Boolean(invStatusFilter) || INVENTORY_INTENT_PATTERN.test(latestText);
  const wantsModels = Boolean(maxBudget) || Boolean(deviceFilter) || MODEL_INTENT_PATTERN.test(latestText);

  const toolCalls: LocalToolInvocation[] = [];
  const sections: string[] = [];

  if (wantsFaults && !wantsInventory) {
    const res = await smartSearchFaults(keywords, errorCode, keywords.length === 0);
    toolCalls.push({ toolName: "searchFaultGuides", input: res.input, output: res.output });
    sections.push(summarizeFaults(res.output, wantsUnlock));

    // Cross-Module Intelligence: when a specific fault/guide is found, check if mentioned replacement parts are in stock!
    if (res.output.guides.length === 1 && res.output.guides[0].commonFaults.length > 0 && !wantsUnlock) {
      const faultText = res.output.guides[0].commonFaults
        .map((f) => `${f.title} ${f.symptoms} ${f.solution}`)
        .join(" ");
      const components = extractMentionedComponents(faultText);
      if (components.length > 0) {
        for (const comp of components.slice(0, 2)) {
          const partRes = await runSearchInventoryStock({ query: comp });
          if (partRes.totalMatches > 0) {
            toolCalls.push({
              toolName: "searchInventoryStock",
              input: { query: comp },
              output: partRes,
            });
            sections.push(
              summarizeInventory(partRes, `חלקי חילוף רלוונטיים במלאי (${comp}):`),
            );
            break;
          }
        }
      }
    }
  } else if (wantsInventory && !wantsFaults) {
    // If follow-up asked "יש לו בקר במלאי?" with activeModel + component, keep keywords clean
    const res = await smartSearchInventory(
      keywords,
      invStatusFilter,
      keywords.length === 0 || Boolean(invStatusFilter),
    );
    toolCalls.push({ toolName: "searchInventoryStock", input: res.input, output: res.output });
    sections.push(summarizeInventory(res.output));
  } else if (wantsModels && !wantsFaults && !wantsInventory) {
    const sortBy = detectModelSort(latestText);
    const query = keywords.join(" ").trim() || undefined;
    const modelInput = { query, device: deviceFilter, maxPrice: maxBudget, sortBy };
    const modelOutput = await runSearchCatalogModels(modelInput);
    toolCalls.push({ toolName: "searchCatalogModels", input: modelInput, output: modelOutput });
    const advisorNote = maxBudget
      ? `הנה הדגמים שמתאימים לתקציב של עד ₪${maxBudget.toLocaleString("he-IL")}:`
      : sortBy === "range_desc"
        ? "הדגמים המובילים לפי טווח נסיעה:"
        : sortBy === "weight_asc"
          ? "הדגמים הקלים ביותר בקטלוג:"
          : sortBy === "price_asc"
            ? "הדגמים המשתלמים ביותר לפי מחירון:"
            : undefined;
    sections.push(summarizeModels(modelOutput, advisorNote));
  } else {
    // Broad or combined question: search across all 3 modules in parallel
    const [faultRes, invRes, modelRes] = await Promise.all([
      smartSearchFaults(keywords, errorCode, false),
      smartSearchInventory(keywords, invStatusFilter, false),
      runSearchCatalogModels({
        query: keywords.join(" ").trim() || undefined,
        device: deviceFilter,
        maxPrice: maxBudget,
      }),
    ]);

    if (faultRes.output.totalMatches > 0) {
      toolCalls.push({ toolName: "searchFaultGuides", input: faultRes.input, output: faultRes.output });
      sections.push(summarizeFaults(faultRes.output, wantsUnlock));
    }
    if (invRes.output.totalMatches > 0) {
      toolCalls.push({ toolName: "searchInventoryStock", input: invRes.input, output: invRes.output });
      sections.push(summarizeInventory(invRes.output));
    }
    if (modelRes.totalMatches > 0) {
      toolCalls.push({
        toolName: "searchCatalogModels",
        input: { query: keywords.join(" ").trim() || undefined, device: deviceFilter, maxPrice: maxBudget },
        output: modelRes,
      });
      sections.push(summarizeModels(modelRes));
    }
  }

  // If nothing matched, show helpful hints of what IS in the system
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
      text:
        hints.length > 0
          ? `${baseMsg}\n\nאפשר לנסות לשאול לפי אחד השמות הקיימים במערכת:\n${hints.map((h) => `• ${h}`).join("\n")}`
          : baseMsg,
      toolCalls: toolCalls.filter((tc) => {
        if (tc.toolName === "searchFaultGuides") return tc.output.totalMatches > 0;
        if (tc.toolName === "searchInventoryStock") return tc.output.totalMatches > 0;
        if (tc.toolName === "searchCatalogModels") return tc.output.totalMatches > 0;
        return true;
      }),
    };
  }

  const followUps = buildFollowUps(toolCalls, usedActiveModel ? activeModel : undefined);
  if (followUps.length > 0) {
    toolCalls.push({
      toolName: "suggestFollowUps",
      input: {},
      output: { prompts: followUps },
    });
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
