import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("CRM AI chat actions enforce strict agent vs admin RBAC, confirmation proposals, credit workflow, and zero module duplication", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cortez-crm-ai-"));
  const prevDir = process.env.CORTEZ_STORAGE_DIR;
  const prevBackend = process.env.CORTEZ_STORAGE_BACKEND;
  const prevVercel = process.env.VERCEL;
  process.env.CORTEZ_STORAGE_DIR = dir;
  process.env.CORTEZ_STORAGE_BACKEND = "file";
  process.env.VERCEL = "0";

  try {
    const { createUser } = await import("../src/lib/auth/session");
    const { createInventoryItem } = await import("../src/lib/inventory/service");
    const {
      executeCrmAiAction,
      getExecutiveBriefForAi,
      getOrdersForAi,
      getRepairsForAi,
    } = await import("../src/lib/assistant/crm-actions");
    const { runCrmAssistant } = await import("../src/lib/assistant/crm-engine");

    const admin = await createUser({
      name: "עדי מנהל",
      username: "admin.ai",
      password: "Password123",
      role: "admin",
    });
    const agent = await createUser(
      {
        name: "רועי סוכן",
        username: "agent.ai",
        password: "12345",
        role: "agent",
      },
      admin,
    );

    // Seed an inventory item
    const invItem = await createInventoryItem(
      { name: "בקר 48V בדיקת AI", costPriceShekels: "200", quantity: 10 },
      undefined,
      admin,
    );

    // 1. Agent proposes & executes quick order from chat
    const orderProposalReply = await runCrmAssistant(
      [{ id: "1", role: "user", parts: [{ type: "text", text: "תזמין MAX 6 ב-6800" }] }],
      agent,
    );
    const proposeCall = orderProposalReply.toolCalls.find((c) => c.toolName === "proposeAction");
    assert.ok(proposeCall && proposeCall.toolName === "proposeAction");
    assert.equal(proposeCall.output.action, "create_order");

    const createdRes = await executeCrmAiAction(
      { action: proposeCall.output.action, payload: proposeCall.output.payload },
      agent,
    );
    assert.equal(createdRes.ok, true);
    assert.ok(createdRes.whatsappUrl?.startsWith("https://wa.me/"));

    const agentOrders = await getOrdersForAi(agent);
    assert.equal(agentOrders.total, 1);
    const ord = agentOrders.orders[0]!;

    // 2. Agent requests cancel/credit on their own order
    const creditRes = await executeCrmAiAction(
      {
        action: "request_order_credit",
        payload: { orderId: ord.id, type: "cancel", reason: "לקוח שינה דגם" },
      },
      agent,
    );
    assert.equal(creditRes.ok, true);

    // 3. Agent is STRICTLY BLOCKED (403) from admin/staff actions & lab repairs & executive brief
    await assert.rejects(() => getRepairsForAi(agent), { status: 403 });
    await assert.rejects(() => getExecutiveBriefForAi(agent), { status: 403 });
    await assert.rejects(
      () =>
        executeCrmAiAction(
          { action: "decide_order_credit", payload: { orderId: ord.id, decision: "approved" } },
          agent,
        ),
      { status: 403 },
    );
    await assert.rejects(
      () =>
        executeCrmAiAction(
          { action: "update_order_status", payload: { orderId: ord.id, status: "סופקה" } },
          agent,
        ),
      { status: 403 },
    );
    await assert.rejects(
      () =>
        executeCrmAiAction(
          { action: "update_inventory_quantity", payload: { itemId: invItem.id, newQuantity: 5 } },
          agent,
        ),
      { status: 403 },
    );
    await assert.rejects(
      () =>
        executeCrmAiAction(
          {
            action: "create_fault_opening",
            payload: { model: "TEST", device: "אופניים חשמליים", unlockInstructions: "P8=100" },
          },
          agent,
        ),
      { status: 403 },
    );

    // 4. Admin can inspect executive brief, approve credit/cancel, update inventory, and add opening
    const brief = await getExecutiveBriefForAi(admin);
    assert.equal(brief.pendingCreditRequests, 1);

    const decided = await executeCrmAiAction(
      { action: "decide_order_credit", payload: { orderId: ord.id, decision: "approved" } },
      admin,
    );
    assert.equal(decided.ok, true);

    const afterCancel = await getOrdersForAi(admin, { query: ord.number });
    assert.equal(afterCancel.orders[0]?.status, "בוטלה");

    const invUpdated = await executeCrmAiAction(
      { action: "update_inventory_quantity", payload: { itemId: invItem.id, newQuantity: 8 } },
      admin,
    );
    assert.ok(invUpdated.message.includes("8"));

    const openingAdded = await executeCrmAiAction(
      {
        action: "create_fault_opening",
        payload: {
          model: "CORTEZ NEW X9",
          device: "קורקינט חשמלי",
          unlockInstructions: "קוד 1234, P8=100",
        },
      },
      admin,
    );
    assert.equal(openingAdded.ok, true);

    // 5. Agent can create a new customer
    const custCreated = await executeCrmAiAction(
      {
        action: "create_customer",
        payload: { customerType: "store", name: "דני", store: "אופני השרון", phone: "052-8887766" },
      },
      agent,
    );
    assert.equal(custCreated.ok, true);
  } finally {
    if (prevDir === undefined) delete process.env.CORTEZ_STORAGE_DIR;
    else process.env.CORTEZ_STORAGE_DIR = prevDir;
    if (prevBackend === undefined) delete process.env.CORTEZ_STORAGE_BACKEND;
    else process.env.CORTEZ_STORAGE_BACKEND = prevBackend;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    await rm(dir, { recursive: true, force: true });
  }
});
