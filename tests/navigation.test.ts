import assert from "node:assert/strict";
import test from "node:test";
import { labels } from "../src/lib/presentation";
import {
  mobilePrimaryTabsForRole,
  navigationGroupsForRole,
  primaryActionForRole,
  resolveActiveNavKey,
  sidebarLabels,
  workspaceTitleForRole,
} from "../src/lib/sidebar-navigation";

test("all destinations stay visible once for staff, and agents see only agent-authorized modules", () => {
  const expectedStaff = Object.keys(labels).sort();
  for (const role of ["admin", "employee"] as const) {
    const keys = [...navigationGroupsForRole(role).flatMap((group) => group.items), "settings"];
    assert.deepEqual(keys.slice().sort(), expectedStaff);
    assert.equal(new Set(keys).size, keys.length);
  }

  const agentKeys = [...navigationGroupsForRole("agent").flatMap((group) => group.items), "settings"];
  assert.deepEqual(
    agentKeys.slice().sort(),
    ["ai", "catalog", "dashboard", "faults", "orders", "quotes", "settings"],
  );
  assert.equal(new Set(agentKeys).size, agentKeys.length);
});

test("role-oriented navigation hierarchy and primary actions match Cortez workflows", () => {
  assert.deepEqual(navigationGroupsForRole("employee")[0].items, [
    "dashboard",
    "repairs",
    "customers",
    "orders",
    "quotes",
    "inventory",
  ]);
  assert.equal(navigationGroupsForRole("employee")[1].groupLabel, "ידע וקטלוג");
  assert.equal(primaryActionForRole("employee").label, "פתיחת תיקון");
  assert.equal(primaryActionForRole("employee").href, "/repairs/new");
  assert.equal(workspaceTitleForRole("employee"), "מרכז השירות");

  assert.deepEqual(navigationGroupsForRole("agent")[0].items, [
    "dashboard",
    "quotes",
    "orders",
    "catalog",
  ]);
  assert.equal(primaryActionForRole("agent").label, "הצעת מחיר חדשה");
  assert.equal(primaryActionForRole("agent").href, "/quotes?new=1");
  assert.equal(workspaceTitleForRole("agent"), "סביבת הסוכן");

  assert.equal(sidebarLabels.faults, "תקלות ופתיחות");
  assert.equal(sidebarLabels.models, "דגמים");
});

test("nested detail and edit routes keep parent navigation module highlighted", () => {
  assert.equal(resolveActiveNavKey("/orders"), "orders");
  assert.equal(resolveActiveNavKey("/orders/ord-123"), "orders");
  assert.equal(resolveActiveNavKey("/repairs/new"), "repairs");
  assert.equal(resolveActiveNavKey("/repairs/rep-42/edit"), "repairs");
  assert.equal(resolveActiveNavKey("/customers/c-9"), "customers");
  assert.equal(resolveActiveNavKey("/inventory"), "inventory");
  assert.equal(resolveActiveNavKey("/inventory/new"), "inventory");
  assert.equal(resolveActiveNavKey("/inventory/item-42/edit"), "inventory");
  assert.equal(resolveActiveNavKey("/settings"), "settings");
  assert.equal(resolveActiveNavKey("/"), "dashboard");
});

test("mobile bottom navigation surfaces frequent role actions with room for More drawer", () => {
  const agentTabs = mobilePrimaryTabsForRole("agent");
  assert.deepEqual(
    [...agentTabs.leading, ...agentTabs.trailing].map((t) => t.key),
    ["quotes", "orders", "catalog"],
  );
  const staffTabs = mobilePrimaryTabsForRole("employee");
  assert.deepEqual(
    [...staffTabs.leading, ...staffTabs.trailing].map((t) => t.key),
    ["dashboard", "repairs", "orders"],
  );
});
