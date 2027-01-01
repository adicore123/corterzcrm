import { tool } from "ai";
import { z } from "zod";
import { checkInventoryAvailabilityForAi } from "@/lib/inventory/service";
import { readCollection } from "@/lib/json-db/store";
import type { CatalogModel, FaultGuide } from "@/lib/validation/models";
import {
  matchedAllGroups,
  matchesTokenGroup,
  normalizeText,
  tokenizeExpanded,
} from "./nlp";

export type AssistantPhoto = {
  id: string;
  name: string;
  url: string;
};

export type AssistantAttachment = {
  id: string;
  name: string;
  kind: "file" | "video";
  type: string;
  bytes: number;
  url: string;
};

export type FaultGuideSearchHit = {
  id: string;
  model: string;
  device: string;
  summary: string;
  unlockInstructions: string;
  notes: string;
  commonFaults: Array<{
    id: string;
    code: string;
    title: string;
    symptoms: string;
    solution: string;
    severity: "נפוצה" | "קריטית" | "תחזוקה";
  }>;
  videoLinks: Array<{ id: string; title: string; url: string }>;
  attachments: AssistantAttachment[];
  photos: AssistantPhoto[];
};

export type FaultGuideSearchOutput = {
  totalMatches: number;
  guides: FaultGuideSearchHit[];
};

export type InventorySearchHit = {
  id: string;
  name: string;
  quantity: number;
  status: "in_stock" | "low_stock" | "out_of_stock";
  inStock: boolean;
  photoUrl: string | null;
  updatedAt: string;
};

export type InventorySearchOutput = {
  totalMatches: number;
  items: InventorySearchHit[];
};

export type CatalogModelSearchHit = {
  id: string;
  name: string;
  device: string;
  summary: string;
  msrp: number | null;
  dimensions: string;
  foldedDimensions: string;
  metrics: {
    rangeKm?: number | null;
    speedKmh?: number | null;
    batteryWh?: number | null;
    weightKg?: number | null;
  } | null;
  specs: Array<{ label: string; value: string }>;
  photos: AssistantPhoto[];
};

export type CatalogModelSearchOutput = {
  totalMatches: number;
  models: CatalogModelSearchHit[];
};

export type ModelComparisonOutput = {
  left: CatalogModelSearchHit | null;
  right: CatalogModelSearchHit | null;
  highlights: string[];
};

export type QuickModelOption = {
  name: string;
  device: string;
  hasFaultGuide: boolean;
  hasUnlock: boolean;
};

export type UnlockGuideOption = {
  id: string;
  model: string;
  device: string;
  summary: string;
  hasUnlock: boolean;
  hasFaultInfo: boolean;
  faultCount: number;
  photoCount: number;
  hasPhotos: boolean;
  hasVideos: boolean;
};

export type AiModelGuideOption = UnlockGuideOption;

export const ASSISTANT_SYSTEM_PROMPT = `אתה עוזר ה-AI הטכני והמכירתי הבכיר של Cortez (קורטז) לסוכנים ולטכנאים בשטח.

כללי עבודה מחייבים:
1. ענה תמיד בעברית ברורה, קצרה, מקצועית וידידותית.
2. לפני כל תשובה על תקלה, קוד שגיאה, הוראות פתיחת הגבלה, מלאי, מפרט דגם או השוואת דגמים — חובה להפעיל את הכלי המתאים (searchFaultGuides / searchInventoryStock / searchCatalogModels / compareCatalogModels). לעולם אל תמציא קודי תקלה, כמויות מלאי או מחירים!
3. תמונות, סרטונים וקבצים מהמאגר: כאשר כלי מחזיר תמונות או קבצים מצורפים, הממשק מציג אותם אוטומטית ככרטיסיות חזותיות, נגן וידאו וקבצים להורדה ממש בתוך הצ׳אט. לעולם אל תדביק כתובות URL גולמיות של /api/assistant/media בטקסט.
4. הצלבה חכמה: כשמטפלים בתקלה שדורשת חלק חילוף (בקר, סוללה, צג, מנוע, חיישן וכו׳), בדוק גם את searchInventoryStock כדי לעדכן את הטכנאי אם החלק במלאי וכמה יחידות זמינות.
5. אין לך גישה למחירי עלות, שווי מחסן, פרטי לקוחות או תיקונים פרטיים — ואם נשאלת על כך, הסבר בקצרה שמידע זה אינו זמין בפורטל הסוכנים.`;

function buildFaultPhotos(
  guide: FaultGuide,
  modelsById: Map<string, CatalogModel>,
  modelsByName: Map<string, CatalogModel>,
): AssistantPhoto[] {
  const photos: AssistantPhoto[] = guide.photos.map((photo) => ({
    id: photo.id,
    name: photo.name,
    url: `/api/assistant/media/faults/${guide.id}/${photo.id}`,
  }));

  const linkedModel =
    (guide.modelId ? modelsById.get(guide.modelId) : undefined) ??
    modelsByName.get(normalizeText(guide.model));

  if (linkedModel && photos.length < 4) {
    for (const modelPhoto of linkedModel.photos.slice(0, 4 - photos.length)) {
      photos.push({
        id: modelPhoto.id,
        name: `${linkedModel.name} — ${modelPhoto.name}`,
        url: `/api/assistant/media/models/${linkedModel.id}/${modelPhoto.id}`,
      });
    }
    if (photos.length === 0 && linkedModel.imageUrl) {
      photos.push({
        id: `model-img-${linkedModel.id}`,
        name: linkedModel.name,
        url: linkedModel.imageUrl,
      });
    }
  }
  return photos;
}

function mapCatalogModelHit(model: CatalogModel): CatalogModelSearchHit {
  const photos: AssistantPhoto[] = model.photos.map((photo) => ({
    id: photo.id,
    name: photo.name,
    url: `/api/assistant/media/models/${model.id}/${photo.id}`,
  }));
  if (photos.length === 0 && model.imageUrl) {
    photos.push({
      id: `img-${model.id}`,
      name: model.name,
      url: model.imageUrl,
    });
  }
  return {
    id: model.id,
    name: model.name,
    device: model.device,
    summary: model.summary ?? model.publicDescription ?? "",
    msrp: model.msrp ?? null,
    dimensions: model.dimensions ?? "",
    foldedDimensions: model.foldedDimensions ?? "",
    metrics: model.metrics ?? null,
    specs: (model.specs ?? []).slice(0, 20),
    photos,
  };
}

export async function runSearchFaultGuides(input: {
  query?: string;
  modelName?: string;
  errorCode?: string;
}): Promise<FaultGuideSearchOutput> {
  const [guides, models] = await Promise.all([
    readCollection("faults"),
    readCollection("models"),
  ]);

  const modelsById = new Map(models.map((m) => [m.id, m]));
  const modelsByName = new Map(models.map((m) => [normalizeText(m.name), m]));

  const queryGroups = tokenizeExpanded(input.query);
  const modelGroups = tokenizeExpanded(input.modelName);
  const codeNeedle = normalizeText(input.errorCode ?? "");
  const exactNeedle = normalizeText(input.modelName || input.query || "");

  // Exact model name fast-path (e.g. when picked from the Unlock Picker modal so similar models like "סיסי 2024" vs "סיסי 2025" never collide)
  if (exactNeedle && !codeNeedle) {
    const exactHit = guides.find((g) => normalizeText(g.model) === exactNeedle);
    if (exactHit) {
      return {
        totalMatches: 1,
        guides: [
          {
            id: exactHit.id,
            model: exactHit.model,
            device: exactHit.device,
            summary: exactHit.summary,
            unlockInstructions: exactHit.unlockInstructions,
            notes: exactHit.notes,
            commonFaults: exactHit.commonFaults.slice(0, 20),
            videoLinks: exactHit.videoLinks,
            attachments: (exactHit.attachments ?? []).map((att) => ({
              id: att.id,
              name: att.name,
              kind: att.kind,
              type: att.type,
              bytes: att.bytes,
              url: `/api/assistant/media/fault-attachment/${exactHit.id}/${att.id}`,
            })),
            photos: buildFaultPhotos(exactHit, modelsById, modelsByName),
          },
        ],
      };
    }
  }

  const scored = guides
    .map((guide) => {
      let score = 0;
      const modelNorm = normalizeText(guide.model);
      const deviceNorm = normalizeText(guide.device);
      const summaryNorm = normalizeText(guide.summary);
      const unlockNorm = normalizeText(guide.unlockInstructions);
      const notesNorm = normalizeText(guide.notes);
      const faultsBlob = guide.commonFaults
        .map((f) => normalizeText(`${f.code} ${f.title} ${f.symptoms} ${f.solution}`))
        .join(" ");
      const fullBlob = `${modelNorm} ${deviceNorm} ${summaryNorm} ${unlockNorm} ${notesNorm} ${faultsBlob}`;

      if (modelGroups.length > 0) {
        const matchedCount = modelGroups.filter((g) => matchesTokenGroup(modelNorm, g)).length;
        if (matchedCount === modelGroups.length) score += 30;
        else if (matchedCount > 0) score += matchedCount * 10;
        else return { guide, score: -1, allQueryMatched: false };
      }

      if (codeNeedle) {
        const exactCode = guide.commonFaults.some(
          (f) => normalizeText(f.code) === codeNeedle || normalizeText(f.code).includes(codeNeedle),
        );
        if (exactCode) score += 25;
        else if (fullBlob.includes(codeNeedle)) score += 10;
        else return { guide, score: -1, allQueryMatched: false };
      }

      if (queryGroups.length > 0) {
        let matchedGroups = 0;
        let modelMatchedGroups = 0;
        for (const group of queryGroups) {
          if (matchesTokenGroup(modelNorm, group)) {
            score += 12;
            matchedGroups++;
            modelMatchedGroups++;
          } else if (matchesTokenGroup(faultsBlob, group)) {
            score += 6;
            matchedGroups++;
          } else if (matchesTokenGroup(fullBlob, group)) {
            score += 3;
            matchedGroups++;
          }
        }
        if (modelMatchedGroups === queryGroups.length) {
          score += 25;
        }
        if (matchedGroups === 0) return { guide, score: -1, allQueryMatched: false };
      }

      if (queryGroups.length === 0 && modelGroups.length === 0 && !codeNeedle) {
        score = 1;
      }

      return {
        guide,
        score,
        allQueryMatched: queryGroups.length > 0 && matchedAllGroups(queryGroups, fullBlob),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.guide.model.localeCompare(b.guide.model, "he"));

  const hasExactAllMatch = scored.some((entry) => entry.allQueryMatched);
  const refined = hasExactAllMatch ? scored.filter((entry) => entry.allQueryMatched) : scored;

  const hits: FaultGuideSearchHit[] = refined.slice(0, 6).map(({ guide }) => {
    const filteredFaults = codeNeedle
      ? guide.commonFaults.filter(
          (f) =>
            normalizeText(f.code).includes(codeNeedle) ||
            normalizeText(f.title).includes(codeNeedle) ||
            normalizeText(f.symptoms).includes(codeNeedle),
        )
      : guide.commonFaults;

    const faultsToReturn = (filteredFaults.length > 0 ? filteredFaults : guide.commonFaults).slice(0, 20);

    return {
      id: guide.id,
      model: guide.model,
      device: guide.device,
      summary: guide.summary,
      unlockInstructions: guide.unlockInstructions,
      notes: guide.notes,
      commonFaults: faultsToReturn,
      videoLinks: guide.videoLinks,
      attachments: (guide.attachments ?? []).map((att) => ({
        id: att.id,
        name: att.name,
        kind: att.kind,
        type: att.type,
        bytes: att.bytes,
        url: `/api/assistant/media/fault-attachment/${guide.id}/${att.id}`,
      })),
      photos: buildFaultPhotos(guide, modelsById, modelsByName),
    };
  });

  return {
    totalMatches: refined.length,
    guides: hits,
  };
}

export async function runSearchInventoryStock(input: {
  query?: string;
  status?: "in_stock" | "low_stock" | "out_of_stock";
}): Promise<InventorySearchOutput> {
  // Always pull via safe AI entrypoint (NEVER exposes costPriceAgorot!)
  const allSafeItems = await checkInventoryAvailabilityForAi();
  const queryGroups = tokenizeExpanded(input.query);

  const filtered = allSafeItems.filter((item) => {
    if (input.status && item.status !== input.status) return false;
    if (queryGroups.length === 0) return true;
    const hay = normalizeText(item.name);
    return matchedAllGroups(queryGroups, hay);
  });

  // Fallback to matching ANY expanded token group if strict all-groups returned 0
  const finalItems =
    filtered.length > 0 || queryGroups.length <= 1
      ? filtered
      : allSafeItems.filter((item) => {
          if (input.status && item.status !== input.status) return false;
          const hay = normalizeText(item.name);
          return queryGroups.some((group) => matchesTokenGroup(hay, group));
        });

  const items: InventorySearchHit[] = finalItems.slice(0, 20).map((item) => ({
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    status: item.status,
    inStock: item.inStock,
    photoUrl: item.photoId ? `/api/assistant/media/inventory/${item.id}/${item.photoId}` : null,
    updatedAt: item.updatedAt,
  }));

  return {
    totalMatches: finalItems.length,
    items,
  };
}

export async function runSearchCatalogModels(input: {
  query?: string;
  device?: string;
  maxPrice?: number;
  sortBy?: "name" | "price_asc" | "price_desc" | "range_desc" | "weight_asc";
}): Promise<CatalogModelSearchOutput> {
  const models = await readCollection("models");
  const queryGroups = tokenizeExpanded(input.query);
  const deviceFilter = normalizeText(input.device ?? "");

  const filtered = models.filter((model) => {
    if (deviceFilter && normalizeText(model.device) !== deviceFilter) {
      return false;
    }
    if (typeof input.maxPrice === "number") {
      if (typeof model.msrp !== "number" || model.msrp > input.maxPrice) return false;
    }
    if (queryGroups.length === 0) return true;
    const hay = normalizeText(
      [
        model.name,
        model.device,
        model.summary ?? "",
        model.publicDescription ?? "",
        ...(model.specs ?? []).map((s) => `${s.label} ${s.value}`),
      ].join(" "),
    );
    return matchedAllGroups(queryGroups, hay);
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (input.sortBy) {
      case "price_asc":
        return (a.msrp ?? Number.MAX_SAFE_INTEGER) - (b.msrp ?? Number.MAX_SAFE_INTEGER);
      case "price_desc":
        return (b.msrp ?? -1) - (a.msrp ?? -1);
      case "range_desc":
        return (b.metrics?.rangeKm ?? -1) - (a.metrics?.rangeKm ?? -1);
      case "weight_asc":
        return (a.metrics?.weightKg ?? Number.MAX_SAFE_INTEGER) - (b.metrics?.weightKg ?? Number.MAX_SAFE_INTEGER);
      default:
        return a.name.localeCompare(b.name, "he");
    }
  });

  return {
    totalMatches: sorted.length,
    models: sorted.slice(0, 8).map(mapCatalogModelHit),
  };
}

export async function runCompareCatalogModels(input: {
  leftQuery: string;
  rightQuery: string;
}): Promise<ModelComparisonOutput> {
  const [leftRes, rightRes] = await Promise.all([
    runSearchCatalogModels({ query: input.leftQuery }),
    runSearchCatalogModels({ query: input.rightQuery }),
  ]);

  const left = leftRes.models[0] ?? null;
  const right =
    rightRes.models.find((m) => m.id !== left?.id) ?? rightRes.models[0] ?? null;

  const highlights: string[] = [];
  if (left && right) {
    if (typeof left.msrp === "number" && typeof right.msrp === "number" && left.msrp !== right.msrp) {
      const cheaper = left.msrp < right.msrp ? left : right;
      const diff = Math.abs(left.msrp - right.msrp).toLocaleString("he-IL");
      highlights.push(`${cheaper.name} זול יותר ב-₪${diff}`);
    }
    if (
      typeof left.metrics?.rangeKm === "number" &&
      typeof right.metrics?.rangeKm === "number" &&
      left.metrics.rangeKm !== right.metrics.rangeKm
    ) {
      const longer = left.metrics.rangeKm > right.metrics.rangeKm ? left : right;
      highlights.push(`טווח ארוך יותר ב-${longer.name} (${longer.metrics?.rangeKm} ק״מ)`);
    }
    if (
      typeof left.metrics?.weightKg === "number" &&
      typeof right.metrics?.weightKg === "number" &&
      left.metrics.weightKg !== right.metrics.weightKg
    ) {
      const lighter = left.metrics.weightKg < right.metrics.weightKg ? left : right;
      highlights.push(`${lighter.name} קל יותר (${lighter.metrics?.weightKg} ק״ג)`);
    }
  }

  return { left, right, highlights };
}

export async function getQuickModelSuggestions(): Promise<QuickModelOption[]> {
  const [faults, models] = await Promise.all([
    readCollection("faults"),
    readCollection("models"),
  ]);

  const byNormName = new Map<string, QuickModelOption>();
  for (const guide of faults) {
    const key = normalizeText(guide.model);
    byNormName.set(key, {
      name: guide.model,
      device: guide.device,
      hasFaultGuide: true,
      hasUnlock: Boolean(guide.unlockInstructions.trim()),
    });
  }
  for (const model of models) {
    const key = normalizeText(model.name);
    if (!byNormName.has(key)) {
      byNormName.set(key, {
        name: model.name,
        device: model.device,
        hasFaultGuide: false,
        hasUnlock: false,
      });
    }
  }

  return [...byNormName.values()].sort((a, b) => {
    if (a.hasFaultGuide !== b.hasFaultGuide) return a.hasFaultGuide ? -1 : 1;
    return a.name.localeCompare(b.name, "he");
  });
}

function toModelGuideOption(g: FaultGuide): AiModelGuideOption {
  const hasVideos =
    g.videoLinks.length > 0 ||
    (g.attachments ?? []).some((att) => att.kind === "video");
  const hasUnlock = Boolean(g.unlockInstructions.trim()) || hasVideos;
  const hasFaultInfo = Boolean(
    g.commonFaults.length > 0 ||
      g.photos.length > 0 ||
      g.notes.trim() ||
      (g.attachments ?? []).some((att) => att.kind === "file"),
  );
  return {
    id: g.id,
    model: g.model,
    device: g.device,
    summary: g.summary,
    hasUnlock,
    hasFaultInfo,
    faultCount: g.commonFaults.length,
    photoCount: g.photos.length,
    hasPhotos: g.photos.length > 0,
    hasVideos,
  };
}

export async function getAiModelGuideOptions(): Promise<AiModelGuideOption[]> {
  const faults = await readCollection("faults");
  return faults
    .map(toModelGuideOption)
    .filter((g) => g.hasUnlock || g.hasFaultInfo)
    .sort((a, b) => a.model.localeCompare(b.model, "he"));
}

export async function getUnlockGuideOptions(): Promise<UnlockGuideOption[]> {
  const all = await getAiModelGuideOptions();
  return all.filter((g) => g.hasUnlock);
}

export const assistantTools = {
  searchFaultGuides: tool({
    description:
      "חיפוש במאגר התקלות הנפוצות, קודי השגיאה, פתרונות, הוראות פתיחת הגבלה, הערות טכניות, סרטונים, קבצי PDF ותמונות אבחון של דגמי קורטז.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("מילות חיפוש חופשיות (למשל סימפטום, דגם בעברית או באנגלית, פתיחת הגבלה)"),
      modelName: z.string().max(120).optional().describe("שם הדגם (למשל MAX 6, מקס 6, סופרה 4)"),
      errorCode: z.string().max(32).optional().describe("קוד תקלה ספציפי (למשל E07, E10, 04)"),
    }),
    execute: async (input) => runSearchFaultGuides(input),
  }),

  searchInventoryStock: tool({
    description:
      "בדיקת זמינות במלאי וכמות יחידות מדויקת של פריטים וחלקי חילוף במחסן, כולל סינון לפי סטטוס ותמונת הפריט. לעולם אינו חושף מחירי עלות.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("שם הפריט או חלק החילוף לחיפוש במלאי"),
      status: z.enum(["in_stock", "low_stock", "out_of_stock"]).optional().describe("סינון לפי סטטוס מלאי"),
    }),
    execute: async (input) => runSearchInventoryStock(input),
  }),

  searchCatalogModels: tool({
    description:
      "חיפוש וסינון בקטלוג הדגמים של קורטז לפי שם, סוג כלי, תקציב מרבי או מיון (מחיר/טווח/משקל), כולל תמונות ומפרט טכני.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("שם דגם או מילת חיפוש במפרט"),
      device: z.string().max(60).optional().describe("סוג כלי (אופניים חשמליים / קורקינט חשמלי)"),
      maxPrice: z.number().positive().max(100_000).optional().describe("תקציב מרבי בש״ח"),
      sortBy: z.enum(["name", "price_asc", "price_desc", "range_desc", "weight_asc"]).optional(),
    }),
    execute: async (input) => runSearchCatalogModels(input),
  }),

  compareCatalogModels: tool({
    description: "השוואה ראש-בראש בין שני דגמים בקטלוג קורטז (מחירון, סוללה, טווח, משקל, מפרט ותמונות).",
    inputSchema: z.object({
      leftQuery: z.string().min(1).max(120).describe("שם הדגם הראשון להשוואה"),
      rightQuery: z.string().min(1).max(120).describe("שם הדגם השני להשוואה"),
    }),
    execute: async (input) => runCompareCatalogModels(input),
  }),
};
