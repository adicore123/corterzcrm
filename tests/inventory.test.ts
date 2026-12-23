import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import sharp from "sharp";
import {
  detectHeicFile,
  inferPhotoMimeType,
  sanitizeBlobContentType,
} from "../src/lib/client-photo";
import { buildInventoryExcelBuffer } from "../src/lib/inventory/excel";
import {
  createInventoryItem,
  deleteInventoryItem,
  listInventoryItems,
  updateInventoryItem,
} from "../src/lib/inventory/service";
import { readPhoto } from "../src/lib/uploads/images";
import { writeCollection } from "../src/lib/json-db/store";
import type { PublicUser } from "../src/lib/validation/models";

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

test("inventory CRUD, photo storage, RBAC, and RTL Excel (.xlsx) generation work end-to-end", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cortez-inventory-test-"));
  const prevDir = process.env.CORTEZ_STORAGE_DIR;
  const prevBackend = process.env.CORTEZ_STORAGE_BACKEND;
  const prevVercel = process.env.VERCEL;
  process.env.CORTEZ_STORAGE_DIR = dir;
  process.env.CORTEZ_STORAGE_BACKEND = "file";
  process.env.VERCEL = "0";

  try {
    const now = new Date().toISOString();
    const adminId = randomUUID();
    const agentId = randomUUID();
    await writeCollection("users", [
      {
        id: adminId,
        username: "admin",
        name: "מנהל מלאי",
        role: "admin",
        passwordHash: "0".repeat(32) + ":" + "0".repeat(128),
        disabled: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: agentId,
        username: "agent1",
        name: "סוכן בדיקה",
        role: "agent",
        passwordHash: "0".repeat(32) + ":" + "0".repeat(128),
        disabled: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const admin: PublicUser = { id: adminId, username: "admin", name: "מנהל מלאי", role: "admin", disabled: false, createdAt: now, updatedAt: now };
    const agent: PublicUser = { id: agentId, username: "agent1", name: "סוכן בדיקה", role: "agent", disabled: false, createdAt: now, updatedAt: now };

    const pngBytes = await sharp({
      create: { width: 120, height: 90, channels: 4, background: { r: 191, g: 22, b: 25, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const photoFile = new File([new Uint8Array(pngBytes)], "battery-pack.png", { type: "image/png" });

    // Create item with photo
    const created = await createInventoryItem(
      { name: "סוללה 48V 15Ah", costPriceShekels: 650.5, quantity: 4 },
      photoFile,
      admin,
    );
    assert.equal(created.name, "סוללה 48V 15Ah");
    assert.equal(created.costPriceAgorot, 65050);
    assert.equal(created.quantity, 4);
    assert.ok(created.photo);
    const savedWebp = await readPhoto("inventory", created.photo.id);
    assert.ok(savedWebp.length > 0);

    // Agent cannot create or update inventory
    await assert.rejects(
      () => createInventoryItem({ name: "חסום", costPriceShekels: 10, quantity: 1 }, undefined, agent),
      /אין הרשאה/,
    );
    await assert.rejects(
      () => updateInventoryItem(created.id, { quantity: 10 }, undefined, agent),
      /אין הרשאה/,
    );

    // Quick quantity update & second item
    const updated = await updateInventoryItem(created.id, { quantity: 7 }, undefined, admin);
    assert.equal(updated.quantity, 7);
    assert.equal(updated.photo?.id, created.photo.id);

    const second = await createInventoryItem(
      { name: "צמיג 20x4.0", quantity: 3 },
      undefined,
      admin,
    );
    assert.equal(second.costPriceAgorot, undefined);

    const clearedCost = await updateInventoryItem(
      second.id,
      { costPriceShekels: "" },
      undefined,
      admin,
    );
    assert.equal(clearedCost.costPriceAgorot, undefined);

    const all = await listInventoryItems();
    assert.equal(all.length, 2);

    // Generate real Excel (.xlsx) workbook and verify RTL XML, data & SUM formulas
    const xlsx = buildInventoryExcelBuffer(all);
    assert.equal(xlsx.readUInt32LE(0), 0x04034b50, "Must be a valid ZIP/.xlsx archive");
    const sheetXml = extractZipEntryText(xlsx, "xl/worksheets/sheet1.xml");
    assert.match(sheetXml, /rightToLeft="1"/);
    assert.match(sheetXml, /שם פריט/);
    assert.match(sheetXml, /מחיר עלות/);
    assert.match(sheetXml, /סוללה 48V 15Ah/);
    assert.match(sheetXml, /650\.5/);
    assert.match(sheetXml, /—/);
    assert.match(sheetXml, /SUM\(D2:D3\)/);
    assert.match(sheetXml, /SUM\(E2:E3\)/);

    // Mobile camera photo with empty MIME type & extensionless name (common on Android/Samsung)
    const mobileJpeg = await sharp({
      create: { width: 160, height: 120, channels: 3, background: { r: 24, g: 112, b: 205 } },
    })
      .jpeg({ quality: 85 })
      .toBuffer();
    const androidCameraFile = new File([new Uint8Array(mobileJpeg)], "1000012345", { type: "" });
    const mobileCreated = await createInventoryItem(
      { name: "מטען מהיר 48V", quantity: 6 },
      androidCameraFile,
      admin,
    );
    assert.ok(mobileCreated.photo, "Mobile photo with empty MIME must be normalized and stored");
    const savedMobileWebp = await readPhoto("inventory", mobileCreated.photo.id);
    assert.ok(savedMobileWebp.length > 0);
    await deleteInventoryItem(mobileCreated.id, "5522", admin, "test-scope");

    // Protected delete removes item + photo
    await deleteInventoryItem(created.id, "5522", admin, "test-scope");
    const afterDelete = await listInventoryItems();
    assert.deepEqual(afterDelete.map((i) => i.id), [second.id]);
    await assert.rejects(() => readPhoto("inventory", created.photo!.id));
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

test("mobile photo MIME normalization and magic-byte HEIC detection handle iPhone/Samsung edge cases", async () => {
  assert.equal(sanitizeBlobContentType("image/jpg"), "image/jpeg");
  assert.equal(sanitizeBlobContentType("image/pjpeg"), "image/jpeg");
  assert.equal(sanitizeBlobContentType("image/x-heic"), "image/heic");
  assert.equal(sanitizeBlobContentType(""), "application/octet-stream");
  assert.equal(sanitizeBlobContentType("image/unknown-vendor"), "application/octet-stream");

  const camNoMime = new File([new Uint8Array([1, 2, 3])], "camera_capture", { type: "" });
  assert.equal(inferPhotoMimeType(camNoMime, true), "image/jpeg");
  assert.equal(inferPhotoMimeType(camNoMime, false), "");

  // ISO BMFF header with 'ftypheic' disguised as .jpg with empty MIME
  const fakeHeic = new Uint8Array([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70, // "ftyp"
    0x68, 0x65, 0x69, 0x63, // "heic"
    0x00, 0x00, 0x00, 0x00,
    0x6d, 0x69, 0x66, 0x31,
  ]);
  const disguisedHeic = new File([fakeHeic], "IMG_2026.jpg", { type: "" });
  assert.equal(await detectHeicFile(disguisedHeic, ""), true);
});
