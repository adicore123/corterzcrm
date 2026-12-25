import { tool } from "ai";
import { z } from "zod";
import { checkInventoryAvailabilityForAi } from "@/lib/inventory/service";
import { readCollection } from "@/lib/json-db/store";
import type { CatalogModel, FaultGuide } from "@/lib/validation/models";

export type AssistantPhoto = {
  id: string;
  name: string;
  url: string;
};

export type FaultGuideSearchHit = {
  id: string;
  model: string;
  device: string;
  summary: string;
  unlockInstructions: string;
  commonFaults: Array<{
    id: string;
    code: string;
    title: string;
    symptoms: string;
    solution: string;
    severity: "נפוצה" | "קריטית" | "תחזוקה";
  }>;
  videoLinks: Array<{ id: string; title: string; url: string }>;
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

export const ASSISTANT_SYSTEM_PROMPT = `אתה עוזר ה-AI הטכני והמכירתי הרשמי של Cortez (קורטז) לסוכנים ולטכנאים בשטח.

כללי עבודה מחייבים:
1. ענה תמיד בעברית ברורה, קצרה, מקצועית וידידותית (ניתן להשתמש ברשימות תבליטים קצרות).
2. לפני כל תשובה על תקלה, קוד שגיאה, הוראות פתיחת הגבלה, מלאי או מפרט דגם — חובה להפעיל את הכלי המתאים (searchFaultGuides / searchInventoryStock / searchCatalogModels). לעולם אל תמציא קודי תקלה, כמויות מלאי או מחירים!
3. תמונות מהמאגר: כאשר כלי מחזיר תמונות (photos / photoUrl), הממשק מציג אותן אוטומטית ככרטיסיות חזותיות עם תמונות ממש בתוך הצ׳אט. ציין בטבעיות שצירפת את התמונות הרלוונטיות מהמאגר. לעולם אל תדביק כתובות URL גולמיות של /api/assistant/media בטקסט.
4. במלאי: ציין את כמות היחידות המדויקת והסטטוס (במלאי / מלאי נמוך / אזל מהמלאי). אין לך גישה למחירי עלות, שווי מחסן, פרטי לקוחות או תיקונים פרטיים — ואם נשאלת על כך, הסבר בקצרה שמידע זה אינו זמין בפורטל הסוכנים.
5. אם המשתמש שואל שאלה כללית או שמחפשים דגם שלא נמצא במדויק, נסה חיפוש רחב יותר (למשל בלי מילים מיותרות או לפי קטגוריה) כדי להציע את הדגמים הקרובים ביותר הקיימים במערכת.`;

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase("he");
}

const HEBREW_MODEL_ALIASES: Record<string, string[]> = {
  מקס: ["max"],
  מאקס: ["max"],
  אקס: ["x"],
  איקס: ["x"],
  איקסמקס: ["xmax"],
  אקסמקס: ["xmax"],
  גימקס: ["gmax"],
  גמקס: ["gmax"],
  נאקס: ["nux"],
  נוקס: ["nux"],
  אימוב: ["emove"],
  אמוב: ["emove"],
  מיה: ["mia"],
  מיאה: ["mia"],
  שארק: ["shark"],
  מאסטר: ["master"],
  מסטר: ["master"],
  פרו: ["pro"],
  אקו: ["eco"],
  אקסטרים: ["xtreme"],
  טנק: ["tank"],
  ספוט: ["spot"],
  ספורט: ["sport"],
  אראס: ["rs"],
  פלוס: ["+", "plus"],
  פרימיום: ["premium"],
  פרמיום: ["premium"],
  גנרל: ["general"],
  אול: ["all"],
  סטאר: ["star"],
  קופר: ["copper"],
  סופרה: ["supra"],
  בלאק: ["black"],
  בלק: ["black"],
  ממבה: ["mamba"],
  קורטז: ["cortez"],
  גי: ["g"],
  ג: ["g"],
  איי: ["a"],
  אי: ["a"],
};

function expandSingleToken(raw: string): string[] {
  const clean = normalizeText(raw).replace(/['"״׳]/g, "");
  if (!clean) return [];
  const variants = new Set<string>([clean]);

  // Direct alias lookup
  const direct = HEBREW_MODEL_ALIASES[clean];
  if (direct) {
    for (const v of direct) variants.add(v);
  }

  // Strip common Hebrew preposition prefixes (ב/ל/מ/ה/ו/ש/כ), e.g. "במקס" -> "מקס" -> "max"
  if (/^[בלמהושכ][\u0590-\u05ff]{2,}$/.test(clean)) {
    const stripped = clean.slice(1);
    variants.add(stripped);
    const strippedAlias = HEBREW_MODEL_ALIASES[stripped];
    if (strippedAlias) {
      for (const v of strippedAlias) variants.add(v);
    }
  }

  // Split combined alphanumeric tokens like "max6" or "10x" or "מקס6"
  const splitAlphaNum = clean.match(/^([^\d]+)(\d+)$/) ?? clean.match(/^(\d+)([^\d]+)$/);
  if (splitAlphaNum) {
    const [, p1, p2] = splitAlphaNum;
    if (p1 && p2) {
      for (const sub of [p1, p2]) {
        for (const v of expandSingleToken(sub)) variants.add(v);
      }
    }
  }

  return [...variants];
}

function tokenizeExpanded(value?: string): string[][] {
  if (!value) return [];
  const rawTokens = normalizeText(value)
    .split(/[\s,./_-]+/)
    .filter((t) => t.length >= 1);
  return rawTokens.map(expandSingleToken).filter((group) => group.length > 0);
}

function matchesTokenGroup(haystack: string, group: string[]): boolean {
  return group.some((variant) => {
    // For single digits like "6", avoid matching "36" or "16" when a cleaner boundary exists
    if (/^\d+$/.test(variant)) {
      const re = new RegExp(`(^|[^0-9])${variant}([^0-9]|$)`);
      return re.test(haystack);
    }
    return haystack.includes(variant);
  });
}

function matchedModelOrFull(groups: string[][], haystack: string): boolean {
  return groups.every((group) => matchesTokenGroup(haystack, group));
}

function buildFaultPhotos(guide: FaultGuide, modelsById: Map<string, CatalogModel>, modelsByName: Map<string, CatalogModel>): AssistantPhoto[] {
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

  const scored = guides
    .map((guide) => {
      let score = 0;
      const modelNorm = normalizeText(guide.model);
      const deviceNorm = normalizeText(guide.device);
      const summaryNorm = normalizeText(guide.summary);
      const unlockNorm = normalizeText(guide.unlockInstructions);
      const faultsBlob = guide.commonFaults
        .map((f) => normalizeText(`${f.code} ${f.title} ${f.symptoms} ${f.solution}`))
        .join(" ");
      const fullBlob = `${modelNorm} ${deviceNorm} ${summaryNorm} ${unlockNorm} ${faultsBlob}`;

      if (modelGroups.length > 0) {
        const matchedCount = modelGroups.filter((g) => matchesTokenGroup(modelNorm, g)).length;
        if (matchedCount === modelGroups.length) score += 30;
        else if (matchedCount > 0) score += matchedCount * 10;
        else return { guide, score: -1 };
      }

      if (codeNeedle) {
        const exactCode = guide.commonFaults.some(
          (f) => normalizeText(f.code) === codeNeedle || normalizeText(f.code).includes(codeNeedle),
        );
        if (exactCode) score += 25;
        else if (fullBlob.includes(codeNeedle)) score += 10;
        else return { guide, score: -1 };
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
        if (matchedGroups === 0) return { guide, score: -1 };
      }

      if (queryGroups.length === 0 && modelGroups.length === 0 && !codeNeedle) {
        score = 1;
      }

      return {
        guide,
        score,
        allQueryMatched: queryGroups.length > 0 && matchedModelOrFull(queryGroups, fullBlob),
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
      commonFaults: faultsToReturn,
      videoLinks: guide.videoLinks,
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
}): Promise<InventorySearchOutput> {
  const safeItems = await checkInventoryAvailabilityForAi(input.query);
  const items: InventorySearchHit[] = safeItems.slice(0, 20).map((item) => ({
    id: item.id,
    name: item.name,
    quantity: item.quantity,
    status: item.status,
    inStock: item.inStock,
    photoUrl: item.photoId ? `/api/assistant/media/inventory/${item.id}/${item.photoId}` : null,
    updatedAt: item.updatedAt,
  }));

  return {
    totalMatches: safeItems.length,
    items,
  };
}

export async function runSearchCatalogModels(input: {
  query?: string;
  device?: string;
}): Promise<CatalogModelSearchOutput> {
  const models = await readCollection("models");
  const queryGroups = tokenizeExpanded(input.query);
  const deviceFilter = normalizeText(input.device ?? "");

  const filtered = models
    .filter((model) => {
      if (deviceFilter && normalizeText(model.device) !== deviceFilter) {
        return false;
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
      return queryGroups.every((group) => matchesTokenGroup(hay, group));
    })
    .sort((a, b) => a.name.localeCompare(b.name, "he"));

  const hits: CatalogModelSearchHit[] = filtered.slice(0, 8).map((model) => {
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
  });

  return {
    totalMatches: filtered.length,
    models: hits,
  };
}

export const assistantTools = {
  searchFaultGuides: tool({
    description:
      "חיפוש במאגר התקלות הנפוצות, קודי השגיאה, פתרונות, הוראות פתיחת הגבלה ותמונות אבחון של דגמי קורטז. השתמש בכלי זה לכל שאלה על תקלה, קוד שגיאה או פתיחת הגבלה.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("מילות חיפוש חופשיות (למשל סימפטום, בעיית סוללה, מנוע, פתיחת הגבלה)"),
      modelName: z.string().max(120).optional().describe("שם הדגם (למשל MAX 2+, X3, קורקינט)"),
      errorCode: z.string().max(32).optional().describe("קוד תקלה ספציפי (למשל E07, E10, 04)"),
    }),
    execute: async (input) => runSearchFaultGuides(input),
  }),

  searchInventoryStock: tool({
    description:
      "בדיקת זמינות במלאי וכמות יחידות מדויקת של פריטים וחלקי חילוף במחסן, כולל תמונת הפריט. לעולם אינו חושף מחירי עלות.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("שם הפריט או חלק החילוף לחיפוש במלאי (השאר ריק כדי לראות את כל המלאי)"),
    }),
    execute: async (input) => runSearchInventoryStock(input),
  }),

  searchCatalogModels: tool({
    description:
      "חיפוש בקטלוג הדגמים של קורטז: מפרט טכני, טווח, סוללה, משקל, מידות, מחיר מחירון ותמונות דגם.",
    inputSchema: z.object({
      query: z.string().max(160).optional().describe("שם דגם או מילת חיפוש במפרט"),
      device: z.string().max(60).optional().describe("סוג כלי (למשל אופניים חשמליים, קורקינט חשמלי)"),
    }),
    execute: async (input) => runSearchCatalogModels(input),
  }),
};
