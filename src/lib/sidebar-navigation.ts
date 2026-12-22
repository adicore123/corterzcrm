import { labels } from "./presentation";
import type { Role } from "./validation/models";

export type NavKey = keyof typeof labels;

export const sidebarLabels = {
  dashboard: "סקירה",
  repairs: "תיקונים",
  customers: "לקוחות",
  orders: "הזמנות",
  quotes: "הצעות מחיר",
  inventory: "ניהול מלאי",
  standards: "מכון תקנים",
  faults: "תקלות ופתיחות",
  catalog: "קטלוג",
  models: "דגמים",
  settings: "הגדרות",
} satisfies Record<NavKey, string>;

export type NavGroup = {
  groupLabel: string;
  items: readonly NavKey[];
};

const staffGroups: ReadonlyArray<NavGroup> = [
  { groupLabel: "אזור העבודה", items: ["dashboard", "repairs", "customers", "orders", "quotes", "inventory"] },
  { groupLabel: "ידע וקטלוג", items: ["standards", "faults", "catalog", "models"] },
];

const agentGroups: ReadonlyArray<NavGroup> = [
  { groupLabel: "אזור העבודה", items: ["dashboard", "quotes", "orders", "catalog"] },
  { groupLabel: "ידע ושירות", items: ["faults", "inventory", "customers", "repairs", "models", "standards"] },
];

export function navigationGroupsForRole(role: Role): ReadonlyArray<NavGroup> {
  return role === "agent" ? agentGroups : staffGroups;
}

export function workspaceTitleForRole(role: Role): string {
  return role === "agent" ? "סביבת הסוכן" : "מרכז השירות";
}

export function primaryActionForRole(role: Role): { label: string; href: string; key: NavKey } {
  if (role === "agent") {
    return { label: "הצעת מחיר חדשה", href: "/quotes?new=1", key: "quotes" };
  }
  return { label: "פתיחת תיקון", href: "/repairs/new", key: "repairs" };
}

export type MobileTabSpec = {
  key: NavKey;
  href: string;
  shortLabel: string;
  ariaBase: string;
};

export function mobilePrimaryTabsForRole(role: Role): {
  leading: readonly MobileTabSpec[];
  trailing: readonly MobileTabSpec[];
} {
  if (role === "agent") {
    return {
      leading: [
        { key: "quotes", href: "/quotes", shortLabel: "הצעות", ariaBase: "הצעות מחיר" },
        { key: "orders", href: "/orders", shortLabel: "הזמנות", ariaBase: "הזמנות" },
      ],
      trailing: [
        { key: "catalog", href: "/catalog", shortLabel: "קטלוג", ariaBase: "קטלוג סוכנים" },
      ],
    };
  }
  return {
    leading: [
      { key: "dashboard", href: "/dashboard", shortLabel: "סקירה", ariaBase: "סקירה כללית" },
      { key: "repairs", href: "/repairs", shortLabel: "תיקונים", ariaBase: "תיקונים" },
    ],
    trailing: [
      { key: "orders", href: "/orders", shortLabel: "הזמנות", ariaBase: "הזמנות" },
    ],
  };
}

const navKeys = Object.keys(sidebarLabels) as NavKey[];

export function resolveActiveNavKey(pathname: string): NavKey {
  const clean = pathname.split("?")[0]?.split("#")[0] || "/";
  return navKeys.find((key) => clean === "/" + key || clean.startsWith("/" + key + "/")) ?? "dashboard";
}
