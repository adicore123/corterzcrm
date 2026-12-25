import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

test("read-only API key auth, rotation, safe scope (faults/inventory/models/all), and sensitive data redaction", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cortez-ro-api-"));
  const prevDir = process.env.CORTEZ_STORAGE_DIR;
  const prevBackend = process.env.CORTEZ_STORAGE_BACKEND;
  const prevVercel = process.env.VERCEL;
  process.env.CORTEZ_STORAGE_DIR = dir;
  process.env.CORTEZ_STORAGE_BACKEND = "file";
  process.env.VERCEL = "0";

  try {
    const { createUser } = await import("../src/lib/auth/session");
    const { createInventoryItem } = await import("../src/lib/inventory/service");
    const { readCollection, writeCollection } = await import("../src/lib/json-db/store");
    const { ensureReadonlyApiKey, rotateReadonlyApiKey } = await import("../src/lib/readonly-api/auth");
    const { GET: indexGet } = await import("../src/app/api/readonly/route");
    const { GET: collectionGet } = await import("../src/app/api/readonly/[collection]/route");

    const admin = await createUser({
      name: "Admin RO",
      username: "admin.ro",
      password: "Password123",
      role: "admin",
    });

    const key1 = await ensureReadonlyApiKey();
    assert.ok(key1.startsWith("crtz_ro_"));

    // Seed sensitive cost price + internal model note
    await createInventoryItem(
      { name: "סוללה 48V בדיקה", costPriceShekels: "999.00", quantity: 7 },
      undefined,
      admin,
    );
    const now = new Date().toISOString();
    const existingModels = await readCollection("models");
    await writeCollection("models", [
      ...existingModels,
      {
        id: randomUUID(),
        device: "אופניים חשמליים",
        name: "RO-TEST-MODEL",
        summary: "דגם בדיקה",
        msrp: 4500,
        notes: "SECRET_INTERNAL_MODEL_NOTE",
        photos: [],
        specs: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 1. Missing or invalid key -> 401
    const unauthRes = await indexGet(new NextRequest("http://localhost/api/readonly"));
    assert.equal(unauthRes.status, 401);

    const badKeyRes = await indexGet(
      new NextRequest("http://localhost/api/readonly", {
        headers: { authorization: "Bearer crtz_ro_invalid_key_12345678901234567890" },
      }),
    );
    assert.equal(badKeyRes.status, 401);

    // 2. Valid key -> index + all + inventory (no costPriceAgorot) + models (no notes)
    const okIndex = await indexGet(
      new NextRequest("http://localhost/api/readonly", {
        headers: { authorization: `Bearer ${key1}` },
      }),
    );
    assert.equal(okIndex.status, 200);
    const indexJson = (await okIndex.json()) as { readOnly: boolean; collections: Record<string, number> };
    assert.equal(indexJson.readOnly, true);
    assert.equal(indexJson.collections.inventory, 1);

    const allRes = await collectionGet(
      new NextRequest("http://localhost/api/readonly/all", {
        headers: { authorization: `Bearer ${key1}` },
      }),
      { params: Promise.resolve({ collection: "all" }) },
    );
    assert.equal(allRes.status, 200);
    const allText = await allRes.text();
    assert.ok(allText.includes("סוללה 48V בדיקה"));
    assert.ok(allText.includes("RO-TEST-MODEL"));
    assert.equal(allText.includes("costPriceAgorot"), false);
    assert.equal(allText.includes("99900"), false);
    assert.equal(allText.includes("SECRET_INTERNAL_MODEL_NOTE"), false);

    // 3. Disallowed collections -> 404
    for (const forbidden of ["users", "customers", "repairs", "settings", "orders"]) {
      const res = await collectionGet(
        new NextRequest(`http://localhost/api/readonly/${forbidden}`, {
          headers: { authorization: `Bearer ${key1}` },
        }),
        { params: Promise.resolve({ collection: forbidden }) },
      );
      assert.equal(res.status, 404, `Expected ${forbidden} to return 404`);
    }

    // 4. Key rotation immediately invalidates old key
    const key2 = await rotateReadonlyApiKey(admin);
    assert.notEqual(key2, key1);
    const revokedRes = await indexGet(
      new NextRequest("http://localhost/api/readonly", {
        headers: { authorization: `Bearer ${key1}` },
      }),
    );
    assert.equal(revokedRes.status, 401);

    const newKeyRes = await indexGet(
      new NextRequest("http://localhost/api/readonly", {
        headers: { "x-api-key": key2 },
      }),
    );
    assert.equal(newKeyRes.status, 200);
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
