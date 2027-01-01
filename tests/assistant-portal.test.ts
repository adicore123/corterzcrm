import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

test("assistant portal auth, PIN 5252, token/PIN rotation invalidation, safe tools, and media isolation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cortez-assistant-"));
  const prevDir = process.env.CORTEZ_STORAGE_DIR;
  const prevBackend = process.env.CORTEZ_STORAGE_BACKEND;
  const prevVercel = process.env.VERCEL;
  process.env.CORTEZ_STORAGE_DIR = dir;
  process.env.CORTEZ_STORAGE_BACKEND = "file";
  process.env.VERCEL = "0";

  try {
    const { createUser } = await import("../src/lib/auth/session");
    const {
      ASSISTANT_SESSION_COOKIE,
      changeAssistantPin,
      createAssistantSessionCookieValue,
      ensureAssistantPortalToken,
      isValidAssistantPortalToken,
      rotateAssistantPortalToken,
      verifyAssistantPin,
      verifyAssistantSessionCookie,
    } = await import("../src/lib/assistant/auth");
    const {
      runSearchCatalogModels,
      runSearchFaultGuides,
      runSearchInventoryStock,
    } = await import("../src/lib/assistant/tools");
    const { createInventoryItem } = await import("../src/lib/inventory/service");
    const { readCollection, writeCollection } = await import("../src/lib/json-db/store");
    const { GET: mediaGet } = await import(
      "../src/app/api/assistant/media/[kind]/[recordId]/[photoId]/route"
    );

    const admin = await createUser({
      name: "Admin Test",
      username: "admin.assistant",
      password: "Password123",
      role: "admin",
    });

    // 1. Portal token creation & validation
    const token1 = await ensureAssistantPortalToken();
    assert.ok(token1.length >= 24);
    assert.equal(await isValidAssistantPortalToken(token1), true);
    assert.equal(await isValidAssistantPortalToken("invalid-token-value-12345"), false);

    // 2. Default PIN 5252 works, wrong PIN fails
    assert.equal(await verifyAssistantPin("5252"), true);
    assert.equal(await verifyAssistantPin("1111"), false);

    // 3. Session cookie validates and is invalidated immediately on token rotation
    const cookie1 = await createAssistantSessionCookieValue(token1);
    assert.ok(await verifyAssistantSessionCookie(cookie1, token1));

    const token2 = await rotateAssistantPortalToken(admin);
    assert.notEqual(token2, token1);
    assert.equal(await isValidAssistantPortalToken(token1), false);
    assert.equal(await isValidAssistantPortalToken(token2), true);
    assert.equal(await verifyAssistantSessionCookie(cookie1), null);

    // 4. New cookie works, then PIN change invalidates it immediately
    const cookie2 = await createAssistantSessionCookieValue(token2);
    assert.ok(await verifyAssistantSessionCookie(cookie2, token2));

    await changeAssistantPin("5522", "7890", admin, "127.0.0.1");
    assert.equal(await verifyAssistantPin("5252"), false);
    assert.equal(await verifyAssistantPin("7890"), true);
    assert.equal(await verifyAssistantSessionCookie(cookie2), null);

    const cookie3 = await createAssistantSessionCookieValue(token2);
    assert.ok(await verifyAssistantSessionCookie(cookie3, token2));

    // 5. Seed inventory item with costPriceAgorot -> verify AI tool returns quantity & omits costPriceAgorot
    const createdInv = await createInventoryItem(
      { name: "בקר 48V דגם MAX", costPriceShekels: "345.50", quantity: 14 },
      undefined,
      admin,
    );
    const invResult = await runSearchInventoryStock({ query: "בקר 48V" });
    assert.equal(invResult.totalMatches, 1);
    assert.equal(invResult.items[0]?.id, createdInv.id);
    assert.equal(invResult.items[0]?.quantity, 14);
    assert.equal(invResult.items[0]?.status, "in_stock");
    const serializedInv = JSON.stringify(invResult);
    assert.equal(serializedInv.includes("costPriceAgorot"), false);
    assert.equal(serializedInv.includes("34550"), false);

    // 6. Seed fault guide & catalog model -> verify search tools return photos and omit internal notes
    const faultPhotoId = randomUUID();
    const modelPhotoId = randomUUID();
    const modelId = randomUUID();
    const faultId = randomUUID();
    const now = new Date().toISOString();

    const existingModels = await readCollection("models");
    await writeCollection("models", [
      ...existingModels,
      {
        id: modelId,
        device: "אופניים חשמליים",
        name: "CORTEZ-TEST-X9",
        summary: "אופני עיר חזקים",
        msrp: 6990,
        notes: "INTERNAL_SECRET_MARGIN_NOTE",
        photos: [{ id: modelPhotoId, name: "max2.webp", type: "image/webp", bytes: 1024 }],
        specs: [{ label: "סוללה", value: "48V 20Ah" }],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const existingFaults = await readCollection("faults");
    await writeCollection("faults", [
      ...existingFaults,
      {
        id: faultId,
        device: "אופניים חשמליים",
        model: "CORTEZ-TEST-X9",
        modelId,
        summary: "מדריך תקלות רשמי",
        unlockInstructions: "לחיצה ממושכת על + ו-- למשך 5 שניות",
        commonFaults: [
          {
            id: randomUUID(),
            code: "E07",
            title: "תקלת חיישן מנוע",
            symptoms: "המנוע לא מגיב בלחיצה",
            solution: "בדיקת מחבר מנוע ראשי",
            severity: "קריטית",
          },
        ],
        videoLinks: [],
        notes: "",
        photos: [{ id: faultPhotoId, name: "e07-connector.webp", type: "image/webp", bytes: 2048 }],
        attachments: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const faultResult = await runSearchFaultGuides({ modelName: "CORTEZ-TEST-X9", errorCode: "E07" });
    assert.equal(faultResult.totalMatches, 1);
    assert.equal(faultResult.guides[0]?.commonFaults[0]?.code, "E07");
    assert.equal(
      faultResult.guides[0]?.photos[0]?.url,
      `/api/assistant/media/faults/${faultId}/${faultPhotoId}`,
    );

    const modelResult = await runSearchCatalogModels({ query: "CORTEZ-TEST-X9" });
    assert.equal(modelResult.totalMatches, 1);
    assert.equal(modelResult.models[0]?.msrp, 6990);
    assert.equal(
      modelResult.models[0]?.photos[0]?.url,
      `/api/assistant/media/models/${modelId}/${modelPhotoId}`,
    );
    assert.equal(JSON.stringify(modelResult).includes("INTERNAL_SECRET_MARGIN_NOTE"), false);

    // 7. Media route auth & kind isolation
    const unauthReq = new NextRequest(
      `http://localhost/api/assistant/media/faults/${faultId}/${faultPhotoId}`,
    );
    const unauthRes = await mediaGet(unauthReq, {
      params: Promise.resolve({ kind: "faults", recordId: faultId, photoId: faultPhotoId }),
    });
    assert.equal(unauthRes.status, 401);

    const forbiddenKindReq = new NextRequest(
      `http://localhost/api/assistant/media/repairs/${faultId}/${faultPhotoId}`,
      { headers: { cookie: `${ASSISTANT_SESSION_COOKIE}=${cookie3}` } },
    );
    const forbiddenKindRes = await mediaGet(forbiddenKindReq, {
      params: Promise.resolve({ kind: "repairs", recordId: faultId, photoId: faultPhotoId }),
    });
    assert.equal(forbiddenKindRes.status, 404);

    // 8. Local smart engine & /api/assistant/chat end-to-end (zero external API keys needed)
    const { runLocalAssistant } = await import("../src/lib/assistant/local-engine");
    const { POST: chatPost } = await import("../src/app/api/assistant/chat/route");

    const faultReply = await runLocalAssistant([
      { id: "m1", role: "user", parts: [{ type: "text", text: "מה קוד תקלה E07 של CORTEZ-TEST-X9?" }] },
    ]);
    assert.equal(faultReply.toolCalls[0]?.toolName, "searchFaultGuides");
    assert.ok(faultReply.text.includes("E07"));
    assert.ok(faultReply.text.includes("תמונות"));

    const invReply = await runLocalAssistant([
      { id: "m2", role: "user", parts: [{ type: "text", text: "כמה יחידות יש במלאי של בקר 48V?" }] },
    ]);
    assert.equal(invReply.toolCalls[0]?.toolName, "searchInventoryStock");
    assert.ok(invReply.text.includes("14"));
    assert.equal(invReply.text.includes("345"), false);

    const blockedReply = await runLocalAssistant([
      { id: "m3", role: "user", parts: [{ type: "text", text: "מה מחיר עלות של בקר 48V?" }] },
    ]);
    assert.equal(blockedReply.toolCalls.length, 0);
    assert.ok(blockedReply.text.includes("אין גישה"));

    const chatReq = new NextRequest("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost",
        host: "localhost",
        cookie: `${ASSISTANT_SESSION_COOKIE}=${cookie3}`,
      },
      body: JSON.stringify({
        messages: [
          { id: "m4", role: "user", parts: [{ type: "text", text: "מה קוד תקלה E07 של CORTEZ-TEST-X9?" }] },
        ],
      }),
    });
    const chatRes = await chatPost(chatReq);
    assert.equal(chatRes.status, 200);
    const streamBody = await chatRes.text();
    assert.ok(streamBody.includes("searchFaultGuides"));
    assert.ok(streamBody.includes("E07"));
    assert.ok(streamBody.includes(`/api/assistant/media/faults/${faultId}/${faultPhotoId}`));

    // 9. Hebrew transliteration + prefix stripping ("במקס 6" -> "CORTEZ MAX 6 PREMIUM 2027") & unlock instructions
    const curFaults = await readCollection("faults");
    await writeCollection("faults", [
      ...curFaults,
      {
        id: randomUUID(),
        device: "אופניים חשמליים",
        model: "CORTEZ MAX 2 2027",
        summary: "מדריך מקס 2",
        unlockInstructions: "הוראות אחרות למקס 2",
        commonFaults: [],
        videoLinks: [],
        notes: "",
        photos: [],
        attachments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: randomUUID(),
        device: "אופניים חשמליים",
        model: "CORTEZ MAX 6 PREMIUM 2027",
        summary: "מדריך מקס 6 פרימיום",
        unlockInstructions: "לוחצים על כפתור M והדק גז יחד למשך 7 שניות עד שמופיע P08 ומשנים ל-100.",
        commonFaults: [],
        videoLinks: [],
        notes: "",
        photos: [],
        attachments: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const max6UnlockReply = await runLocalAssistant([
      { id: "m5", role: "user", parts: [{ type: "text", text: "איך פותחים הגבלה במקס 6?" }] },
    ]);
    assert.equal(max6UnlockReply.toolCalls[0]?.toolName, "searchFaultGuides");
    if (max6UnlockReply.toolCalls[0]?.toolName === "searchFaultGuides") {
      assert.equal(max6UnlockReply.toolCalls[0].output.totalMatches, 1);
      assert.equal(max6UnlockReply.toolCalls[0].output.guides[0]?.model, "CORTEZ MAX 6 PREMIUM 2027");
    }
    assert.ok(max6UnlockReply.text.includes("P08"));
    assert.ok(max6UnlockReply.text.includes("7 שניות"));

    // 10. Typo tolerance ("מקש 6" -> MAX 6), technical synonyms ("קונטרולר" -> "בקר"), comparison, budget advisor, multi-turn memory, and attachment auth
    const typoReply = await runLocalAssistant([
      { id: "m6", role: "user", parts: [{ type: "text", text: "איך פותחים הגבלה במקש 6?" }] },
    ]);
    assert.equal(typoReply.toolCalls[0]?.toolName, "searchFaultGuides");
    assert.ok(typoReply.text.includes("P08"));

    const synonymInvReply = await runLocalAssistant([
      { id: "m7", role: "user", parts: [{ type: "text", text: "כמה יחידות יש במלאי של קונטרולר 48V?" }] },
    ]);
    assert.equal(synonymInvReply.toolCalls[0]?.toolName, "searchInventoryStock");
    assert.ok(synonymInvReply.text.includes("14"));

    const compareReply = await runLocalAssistant([
      { id: "m8", role: "user", parts: [{ type: "text", text: "תשווה בין מקס 6 לסופרה 4" }] },
    ]);
    assert.equal(compareReply.toolCalls[0]?.toolName, "compareCatalogModels");
    if (compareReply.toolCalls[0]?.toolName === "compareCatalogModels") {
      assert.ok(compareReply.toolCalls[0].output.left);
      assert.ok(compareReply.toolCalls[0].output.right);
    }

    const budgetReply = await runLocalAssistant([
      { id: "m9", role: "user", parts: [{ type: "text", text: "אופניים מומלצים עד 5500 ש״ח" }] },
    ]);
    assert.equal(budgetReply.toolCalls[0]?.toolName, "searchCatalogModels");
    if (budgetReply.toolCalls[0]?.toolName === "searchCatalogModels") {
      assert.ok(
        budgetReply.toolCalls[0].output.models.every((m) => typeof m.msrp === "number" && m.msrp <= 5500),
      );
    }

    const followUpReply = await runLocalAssistant([
      { id: "m10", role: "user", parts: [{ type: "text", text: "מדריך מקס 6" }] },
      {
        id: "m11",
        role: "assistant",
        parts: [
          {
            type: "tool-searchFaultGuides",
            toolCallId: "tc-1",
            state: "output-available",
            input: { query: "מקס 6" },
            output: max6UnlockReply.toolCalls[0]?.output,
          } as never,
        ],
      },
      { id: "m12", role: "user", parts: [{ type: "text", text: "איך פותחים הגבלה?" }] },
    ]);
    assert.ok(followUpReply.text.includes("P08"));

    const { GET: attachmentGet } = await import(
      "../src/app/api/assistant/media/fault-attachment/[faultId]/[attachmentId]/route"
    );
    const unauthAttRes = await attachmentGet(
      new NextRequest(`http://localhost/api/assistant/media/fault-attachment/${faultId}/${randomUUID()}`),
      { params: Promise.resolve({ faultId, attachmentId: randomUUID() }) },
    );
    assert.equal(unauthAttRes.status, 401);

    // 11. Official 21 Cortez unlock guides ("פתיחות") seed, non-destructive merge, and AI bot queries
    const { defaultCortezOpenings, mergeDefaultOpenings } = await import(
      "../src/lib/json-db/cortez-openings"
    );
    const { faultGuideSchema } = await import("../src/lib/validation/models");
    assert.equal(defaultCortezOpenings.length, 21);
    for (const guide of defaultCortezOpenings) {
      faultGuideSchema.parse(guide);
    }

    const beforeOpenings = await readCollection("faults");
    const { merged, inserted } = mergeDefaultOpenings(beforeOpenings);
    assert.equal(inserted.length, 21);
    await writeCollection("faults", merged);

    // Re-running merge must be 100% idempotent (0 new inserts)
    const secondMerge = mergeDefaultOpenings(await readCollection("faults"));
    assert.equal(secondMerge.inserted.length, 0);

    const nuxReply = await runLocalAssistant([
      { id: "m20", role: "user", parts: [{ type: "text", text: "איך פותחים הגבלה בנוקס?" }] },
    ]);
    assert.ok(nuxReply.text.includes("6706"));

    const spotReply = await runLocalAssistant([
      { id: "m21", role: "user", parts: [{ type: "text", text: "פתיחה של ספוט" }] },
    ]);
    assert.ok(spotReply.text.includes("8825"));

    const tenXReply = await runLocalAssistant([
      { id: "m22", role: "user", parts: [{ type: "text", text: "איך פותחים 10X?" }] },
    ]);
    assert.ok(tenXReply.text.includes("30 לחיצות"));

    const olympusReply = await runLocalAssistant([
      { id: "m23", role: "user", parts: [{ type: "text", text: "פתיחה של אולימפוס" }] },
    ]);
    assert.ok(olympusReply.text.includes("בלם ימין"));

    // 12. Unlock Picker options & exact-match precision on similar models
    const { getUnlockGuideOptions } = await import("../src/lib/assistant/tools");
    const unlockOptions = await getUnlockGuideOptions();
    assert.ok(unlockOptions.length >= 21);

    const sisiFeb25 = await runLocalAssistant([
      { id: "m24", role: "user", parts: [{ type: "text", text: "איך פותחים הגבלה ב-אופניים סיסי פברואר 2025?" }] },
    ]);
    assert.equal(sisiFeb25.toolCalls[0]?.toolName, "searchFaultGuides");
    if (sisiFeb25.toolCalls[0]?.toolName === "searchFaultGuides") {
      assert.equal(sisiFeb25.toolCalls[0].output.totalMatches, 1);
      assert.equal(sisiFeb25.toolCalls[0].output.guides[0]?.model, "אופניים סיסי פברואר 2025");
    }
    assert.ok(sisiFeb25.text.includes("7799"));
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
