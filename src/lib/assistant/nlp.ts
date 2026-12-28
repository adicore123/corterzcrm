export function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase("he");
}

export const HEBREW_MODEL_ALIASES: Record<string, string[]> = {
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
  גנראל: ["general"],
  אול: ["all"],
  סטאר: ["star"],
  קופר: ["copper"],
  סופרה: ["supra"],
  בלאק: ["black"],
  בלק: ["black"],
  ממבה: ["mamba"],
  קורטז: ["cortez"],
  מוביקס: ["movix"],
  אולימפוס: ["olympus"],
  ספיידר: ["spider"],
  סיסי: ["sisi", "cc"],
  גי: ["g"],
  ג: ["g"],
  איי: ["a"],
  אי: ["a"],
};

/**
 * Bidirectional technical domain synonyms used by field technicians & agents.
 * Each group represents terms that refer to the same component or concept.
 */
export const DOMAIN_SYNONYM_GROUPS: string[][] = [
  ["סוללה", "בטריה", "בטרייה", "מצבר", "battery", "סוללות"],
  ["בקר", "קונטרולר", "controller", "מוח", "בקרים"],
  ["צג", "מסך", "דיספליי", "display", "לוח שעונים", "צגים"],
  ["מנוע", "motor", "מנועים"],
  ["הדק", "מצערת", "גז", "טריגר", "throttle", "ידית גז"],
  ["ברקס", "בלם", "בלמים", "רפידות", "brake", "דיסק", "קליפר"],
  ["צמיג", "גלגל", "פנימית", "פנצר", "פנצ׳ר", "tire", "צמיגים", "גלגלים"],
  ["מטען", "שנאי", "charger", "טעינה", "שקע טעינה"],
  ["פנס", "תאורה", "אור", "לד", "פנסים"],
  ["חיישן", "סנסור", "sensor", "הול", "hall", "פאס", "pas"],
  ["כבל", "חוט", "צמה", "מחבר", "קונקטור", "connector"],
  ["שיכוך", "בולם", "מזלג", "קפיץ", "בולמים"],
  ["כידון", "מוט", "קיפול", "מנגנון קיפול"],
  ["שלט", "אזעקה", "מפתח", "סוויץ"],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of DOMAIN_SYNONYM_GROUPS) {
  for (const term of group) {
    const norm = normalizeText(term);
    SYNONYM_LOOKUP.set(norm, group.map(normalizeText));
  }
}

export const COMPONENT_KEYWORDS: string[] = [
  "סוללה",
  "בקר",
  "צג",
  "מנוע",
  "הדק",
  "מצערת",
  "ברקס",
  "בלם",
  "רפידות",
  "צמיג",
  "פנימית",
  "גלגל",
  "מטען",
  "פנס",
  "חיישן",
  "כבל",
  "מחבר",
  "בולם",
  "כידון",
  "שלט",
];

/**
 * Computes bounded Levenshtein edit distance (fast early-exit when > maxDist).
 */
export function editDistance(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[lenB];
}

export function stripHebrewPrefix(raw: string): string {
  const hyphen = raw.match(/^[בלמהושכ]-(.+)$/);
  if (hyphen) return hyphen[1];
  return raw;
}

export function expandSingleToken(raw: string): string[] {
  const clean = normalizeText(stripHebrewPrefix(raw)).replace(/['"״׳]/g, "");
  if (!clean) return [];
  const variants = new Set<string>([clean]);

  const addAliases = (word: string) => {
    const direct = HEBREW_MODEL_ALIASES[word];
    if (direct) {
      for (const v of direct) variants.add(v);
    }
    const syns = SYNONYM_LOOKUP.get(word);
    if (syns) {
      for (const s of syns) variants.add(s);
    }
    // Fuzzy match against Hebrew model aliases for fast typo tolerance (e.g. "מקש" -> "מקס", "ספרה" -> "סופרה")
    if (word.length >= 3 && /^[\u0590-\u05ff]+$/.test(word)) {
      const maxDist = word.length >= 5 ? 2 : 1;
      for (const [aliasKey, targets] of Object.entries(HEBREW_MODEL_ALIASES)) {
        if (aliasKey.length >= 3 && editDistance(word, aliasKey, maxDist) <= 1) {
          variants.add(aliasKey);
          for (const t of targets) variants.add(t);
        }
      }
    }
  };

  addAliases(clean);

  // Strip attached single-letter Hebrew preposition prefix (ב/ל/מ/ה/ו/ש/כ)
  if (/^[בלמהושכ][\u0590-\u05ff]{2,}$/.test(clean)) {
    const stripped = clean.slice(1);
    variants.add(stripped);
    addAliases(stripped);
  }

  // Split combined alphanumeric tokens like "max6" or "מקס6" (only when letter part has >= 2 chars so "10x" doesn't match bare "x")
  const splitAlphaNum = clean.match(/^([^\d]{2,})(\d+)$/) ?? clean.match(/^(\d+)([^\d]{2,})$/);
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

export function tokenizeExpanded(value?: string): string[][] {
  if (!value) return [];
  const rawTokens = normalizeText(value)
    .split(/[\s,./_-]+/)
    .filter((t) => t.length >= 1);
  return rawTokens.map(expandSingleToken).filter((group) => group.length > 0);
}

export function matchesTokenGroup(haystack: string, group: string[]): boolean {
  const hayWords = haystack.split(/[\s,./_\-()[\]]+/).filter(Boolean);
  return group.some((variant) => {
    if (/^\d+$/.test(variant)) {
      const re = new RegExp(`(^|[^0-9])${variant}([^0-9]|$)`);
      return re.test(haystack);
    }
    if (haystack.includes(variant)) return true;
    // Fuzzy fallback on individual words for typos (length >= 4, edit distance <= 1)
    if (variant.length >= 4) {
      return hayWords.some((w) => w.length >= 4 && editDistance(variant, w, 1) <= 1);
    }
    return false;
  });
}

export function matchedAllGroups(groups: string[][], haystack: string): boolean {
  return groups.every((group) => matchesTokenGroup(haystack, group));
}

/**
 * Extracts component keywords mentioned inside fault text (e.g. "בדיקת בקר ומנוע" -> ["בקר", "מנוע"]).
 */
export function extractMentionedComponents(text: string): string[] {
  const norm = normalizeText(text);
  const found = new Set<string>();
  for (const canonical of COMPONENT_KEYWORDS) {
    const group = SYNONYM_LOOKUP.get(canonical) ?? [canonical];
    if (group.some((term) => norm.includes(term))) {
      found.add(canonical);
    }
  }
  return [...found];
}

/**
 * Extracts numeric budget in ILS from Hebrew queries like "עד 5000 ש״ח" / "מתחת ל-4500".
 */
export function extractMaxBudgetShekels(text: string): number | undefined {
  const match = text.match(/(?:עד|מתחת\s*ל-?|פחות\s*מ-?|תקציב\s*(?:של\s*)?)\s*(\d{3,6})/);
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed >= 500 && parsed <= 100_000 ? parsed : undefined;
}

/**
 * Splits a Hebrew comparison query like "תשווה בין מקס 6 לסופרה 4" or "ההבדל בין MAX 2 ל-MAX 6"
 * into two candidate model query strings.
 */
export function extractComparisonPair(text: string): [string, string] | null {
  const clean = text.replace(/[?!.]/g, " ").replace(/\s+/g, " ").trim();
  const betweenMatch = clean.match(
    /(?:השווא\S*\s+בין|הבדל\S*\s+בין|תשוו\S*\s+בין|בין)\s+(.+?)(?:\s+(?:לבין|מול|או|ל-)\s+|\s+ל(?=[\u0590-\u05ffA-Za-z0-9]))(.+)$/,
  );
  if (betweenMatch) {
    const left = betweenMatch[1].trim();
    const right = betweenMatch[2].trim();
    if (left.length >= 2 && right.length >= 2) return [left, right];
  }
  const vsMatch = clean.match(/(.+?)\s+(?:מול|לעומת|vs\.?|versus)\s+(.+)$/i);
  if (vsMatch) {
    const left = vsMatch[1].replace(/^(?:מה|תשווה|השווה|הבדל)\s+/i, "").trim();
    const right = vsMatch[2].trim();
    if (left.length >= 2 && right.length >= 2) return [left, right];
  }
  return null;
}
