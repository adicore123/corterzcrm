import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { NextRequest } from "next/server";

function extractZipEntryText(zip: Buffer, targetName: string): string {
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const compSize = zip.readUInt32LE(offset + 18);
    const nameLen = zip.readUInt16LE(offset + 26);
    const extraLen = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (name === targetName) {
      return inflateRawSync(zip.subarray(dataStart, dataEnd)).toString("utf8");
    }
    offset = dataEnd;
  }
  throw new Error(`ZIP entry not found: ${targetName}`);
}

test("agent isolation, safe AI stock helper, atomic parallel rate limiting, forged X-Forwarded-Host block, attachment header guard, and Excel sanitization", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cortez-sec-v2-"));
  const prevDir = process.env.CORTEZ_STORAGE_DIR;
  const prevBackend = process.env.CORTEZ_STORAGE_BACKEND;
  const prevVercel = process.env.VERCEL;
  process.env.CORTEZ_STORAGE_DIR = dir;
  process.env.CORTEZ_STORAGE_BACKEND = "file";
  process.env.VERCEL = "0";

  try {
    const { verifySameOrigin, getClientIp } = await import("../src/lib/api-guard");
    const { createUser, requireDeletePassword } = await import("../src/lib/auth/session");
    const { clearRateLimit } = await import("../src/lib/auth/rate-limit");
    const {
      checkInventoryAvailabilityForAi,
      createInventoryItem,
      getInventoryItem,
      listInventoryItems,
    } = await import("../src/lib/inventory/service");
    const { buildInventoryExcelBuffer, sanitizeExcelUserText } = await import(
      "../src/lib/inventory/excel"
    );
    const { catalogModels } = await import("../src/lib/json-db/queries");
    const { saveRecord } = await import("../src/lib/json-db/records");
    const {
      createCustomerFromOrderForm,
      createOrder,
      listOrderCustomers,
      listOrdersForUser,
      updateOrder,
    } = await import("../src/lib/orders/service");
    const { assertSafeAttachmentHeader } = await import("../src/lib/uploads/attachments");
    const { canReadModule } = await import("../src/lib/validation/models");

    const admin = await createUser({
      role: "admin",
      username: "sec2-admin",
      name: "מנהל ראשי",
      password: randomUUID() + "Aa1",
    });
    const staff = await createUser(
      {
        role: "employee",
        username: "sec2-staff",
        name: "צוות משרד",
        password: randomUUID() + "Aa1",
      },
      admin,
    );
    const agentA = await createUser(
      { role: "agent", username: "sec2-agenta", name: "סוכן א", password: "12345" },
      admin,
    );
    const agentB = await createUser(
      { role: "agent", username: "sec2-agentb", name: "סוכן ב", password: "12345" },
      admin,
    );

    // 1. Agent RBAC module & inventory isolation + safe AI availability helper
    assert.equal(canReadModule("agent", "faults"), true);
    assert.equal(canReadModule("agent", "repairs"), false);
    assert.equal(canReadModule("agent", "customers"), false);
    assert.equal(canReadModule("agent", "standards"), false);
    assert.equal(canReadModule("agent", "models"), false);

    const invItem = await createInventoryItem(
      { name: "=HYPERLINK(\"https://evil.example\", \"סוללה\u0007\")", costPriceShekels: 880, quantity: 4 },
      undefined,
      admin,
    );
    await assert.rejects(() => listInventoryItems(agentA), { status: 403 });
    await assert.rejects(() => getInventoryItem(invItem.id, agentA), { status: 403 });

    const aiStock = await checkInventoryAvailabilityForAi("סוללה");
    assert.equal(aiStock.length, 1);
    assert.equal(aiStock[0]?.status, "in_stock");
    assert.equal(aiStock[0]?.inStock, true);
    assert.equal("costPriceAgorot" in (aiStock[0] as Record<string, unknown>), false);
    assert.equal("quantity" in (aiStock[0] as Record<string, unknown>), false);

    // 2. Order internalNotes stripping & customer isolation between agents
    const labCustomer = await saveRecord(
      "customers",
      undefined,
      { name: "לקוח מעבדה סודי", customerType: "private", store: "", phone: "050-7771111" },
      [],
      admin,
    );
    const custA = await createCustomerFromOrderForm(
      { customerType: "store", name: "חנות של סוכן א", store: "גלגל א", phone: "052-1112222" },
      agentA,
    );
    const custB = await createCustomerFromOrderForm(
      { customerType: "store", name: "חנות של סוכן ב", store: "גלגל ב", phone: "053-3334444" },
      agentB,
    );

    const seenCustsA = await listOrderCustomers(agentA);
    assert.deepEqual(seenCustsA.map((c) => c.id), [custA.id]);
    assert.equal(seenCustsA.some((c) => c.id === labCustomer.id || c.id === custB.id), false);
    assert.equal((await listOrderCustomers(staff)).length, 3);

    const [firstModel] = await catalogModels();
    const ordA = await createOrder(
      {
        customerId: custA.id,
        fulfillmentType: "pickup",
        priority: "normal",
        notes: "הערת סוכן",
        items: [{ modelId: firstModel!.id, quantity: 1 }],
      },
      agentA,
    );
    await updateOrder(ordA.id, { status: "בטיפול", internalNotes: "אשראי חנות בבדיקת הנה״ח" }, staff);

    const staffOrders = await listOrdersForUser(staff);
    assert.equal(staffOrders[0]?.internalNotes, "אשראי חנות בבדיקת הנה״ח");

    const agentOrders = await listOrdersForUser(agentA);
    assert.equal(agentOrders.length, 1);
    assert.equal("internalNotes" in agentOrders[0]!, false, "internalNotes must never leak to agent");

    // 3. Atomic parallel burst rate-limit protection (25 simultaneous guesses cannot bypass 8-attempt cap)
    const burstScope = "parallel-burst-scope";
    await clearRateLimit(`delpwd:${burstScope}`);
    const outcomes = await Promise.allSettled(
      Array.from({ length: 25 }, () => requireDeletePassword("0000", burstScope)),
    );
    const status403 = outcomes.filter(
      (r) => r.status === "rejected" && (r.reason as { status?: number })?.status === 403,
    ).length;
    const status429 = outcomes.filter(
      (r) => r.status === "rejected" && (r.reason as { status?: number })?.status === 429,
    ).length;
    assert.equal(status403, 8, "At most 8 concurrent requests may reach scrypt verification");
    assert.equal(status429, 17, "All remaining parallel burst requests must be blocked with 429");

    // 4. Forged X-Forwarded-Host CSRF bypass attempt is rejected outside Vercel edge
    const forgedHostReq = new NextRequest("https://corterzcrm.vercel.app/api/orders", {
      method: "POST",
      headers: {
        origin: "https://evil-attacker.example",
        "x-forwarded-host": "evil-attacker.example",
        "x-forwarded-proto": "https",
      },
    });
    assert.throws(() => verifySameOrigin(forgedHostReq), { status: 403 });

    // x-vercel-forwarded-for takes precedence over spoofed x-forwarded-for / x-real-ip
    const ipReq = new NextRequest("https://corterzcrm.vercel.app/api/orders", {
      headers: {
        "x-vercel-forwarded-for": "84.108.12.34",
        "x-real-ip": "1.2.3.4",
        "x-forwarded-for": "5.6.7.8, 84.108.12.34",
      },
    });
    assert.equal(getClientIp(ipReq), "84.108.12.34");

    // 5. Active payload smuggling guard blocks HTML, SVG, PE executables, and shell scripts
    assert.throws(
      () => assertSafeAttachmentHeader(Buffer.from("<!DOCTYPE html><html><script>alert(1)</script>")),
      { status: 400 },
    );
    assert.throws(
      () => assertSafeAttachmentHeader(Buffer.from("<svg onload=alert(1) xmlns='http://www.w3.org/2000/svg'/>")),
      { status: 400 },
    );
    assert.throws(
      () => assertSafeAttachmentHeader(Buffer.from([0x4d, 0x5a, 0x90, 0x00])),
      { status: 400 },
    );
    // Valid PDF header passes cleanly
    assert.doesNotThrow(() => assertSafeAttachmentHeader(Buffer.from("%PDF-1.7\n1 0 obj")));

    // 6. Excel XML control char stripping & formula neutralization
    assert.equal(sanitizeExcelUserText("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    const xlsx = buildInventoryExcelBuffer([invItem]);
    const sheetXml = extractZipEntryText(xlsx, "xl/worksheets/sheet1.xml");
    assert.equal(sheetXml.includes("\u0007"), false, "Illegal XML control char must be stripped");
    assert.match(sheetXml, /&apos;=HYPERLINK/);
  } finally {
    if (prevDir === undefined) delete process.env.CORTEZ_STORAGE_DIR;
    else process.env.CORTEZ_STORAGE_DIR = prevDir;
    if (prevBackend === undefined) delete process.env.CORTEZ_STORAGE_BACKEND;
    else process.env.CORTEZ_STORAGE_BACKEND = prevBackend;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
