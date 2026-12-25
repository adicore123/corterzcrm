import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { getClientIp, verifySameOrigin } from "@/lib/api-guard";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { changeDeletePassword, changeOwnPassword, createUser, getUser, login, logout, registerAgent, requireAdmin, requireDeletePassword, resetUserPassword, rotateAgentInviteToken, sessionCookie, setUserDisabled, updateBusinessSettings } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { usesBlobStorage } from "@/lib/json-db/blob-store";
import { usesMongoStorage } from "@/lib/json-db/mongo-client";
import { deleteRecord, getRecord, quickPatchRecord, saveRecord } from "@/lib/json-db/records";
import { audit, createBackup, readBackup, serialized } from "@/lib/json-db/store";
import { authorizeAttachmentUpload, authorizeAttachmentUploads, maxAttachments, maxVideoBytes, saveLocalAttachmentFile, serveAttachmentResponse } from "@/lib/uploads/attachments";
import { maxImageBytes, maxPhotos, readPhoto } from "@/lib/uploads/images";
import { authorizeUpload, authorizeUploads, readBlobPhoto } from "@/lib/uploads/blob-images";
import { readMongoPhoto } from "@/lib/uploads/mongo-images";
import { canDeleteItems, canEditModule, canReadModule, deletePasswordSchema, modules, ordersPhoneSchema, passwordSchema, pickupAddressSchema, usernameSchema, uuid } from "@/lib/validation/models";

export const runtime = "nodejs";
export const maxDuration = 60;
type Route = { params: Promise<{ segments: string[] }> };
const privateHeaders = { "Cache-Control": "private, no-store" };
const validModule = z.enum(modules);
const photoModule = z.enum(["standards", "repairs", "models", "faults"]);
const uploadPhotoModule = z.enum(["standards", "repairs", "models", "faults", "inventory"]);

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}

function errorResponse(error: unknown) {
  if (error instanceof AppError) return json({ error: error.message }, error.status);
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const message = issue?.code === "invalid_value" || issue?.code === "invalid_type"
      ? "אחד השדות חסר או מכיל ערך לא תקין." : issue?.message;
    return json({ error: message ?? "הנתונים שנשלחו אינם תקינים." }, 400);
  }
  console.error("[cortez] API request failed", error);
  return json({ error: "אירעה שגיאה בשרת. יש לנסות שוב או לפנות למנהל המערכת." }, 500);
}

function verifyOrigin(request: NextRequest) {
  return verifySameOrigin(request);
}

async function requireUser(request: NextRequest) {
  const user = await getUser(request.cookies.get(sessionCookie)?.value);
  if (!user) throw new AppError(401, "יש להיכנס למערכת.");
  return user;
}

async function limitedBody(request: NextRequest, limit: number) {
  const fail = () => new AppError(413, "הבקשה גדולה מדי. יש להקטין את התמונות ולנסות שוב.");
  if (Number(request.headers.get("content-length")) > limit) throw fail();
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.length;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw fail();
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function parseBody(request: NextRequest, allowFiles = false) {
  const type = request.headers.get("content-type") ?? "";
  const multipart = allowFiles && type.toLowerCase().startsWith("multipart/form-data;");
  if (!multipart && !/^application\/json(?:;|$)/i.test(type)) {
    throw new AppError(415, "פורמט הבקשה אינו נתמך.");
  }
  const bytes = await limitedBody(request, multipart ? maxPhotos * maxImageBytes + 256 * 1024 : 256 * 1024);
  try {
    if (multipart) {
      const data = await new Response(bytes, { headers: { "Content-Type": type } }).formData();
      const payload = data.get("payload");
      const photos = data.getAll("photos");
      if (typeof payload !== "string" || payload.length > 256 * 1024 || photos.length > maxPhotos
        || photos.some((entry) => typeof entry === "string")) throw new Error("Invalid payload");
      return { value: JSON.parse(payload) as unknown, files: photos as File[] };
    }
    return { value: JSON.parse(new TextDecoder().decode(bytes)) as unknown, files: [] as File[] };
  } catch {
    throw new AppError(400, "לא ניתן לקרוא את הנתונים שנשלחו.");
  }
}

type CatalogThumbCacheEntry = {
  bytes: Uint8Array;
  contentType: string;
  expiresAt: number;
};

const CATALOG_THUMB_MAX = 90;
const CATALOG_THUMB_TTL_MS = 24 * 60 * 60 * 1000;
const catalogThumbGlobal = globalThis as typeof globalThis & {
  cortezCatalogThumbCache?: Map<string, CatalogThumbCacheEntry>;
};
const catalogThumbCache = (catalogThumbGlobal.cortezCatalogThumbCache ??= new Map());

async function fetchCatalogImage(rawUrl: string, rawWidth?: string | null) {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, "כתובת התמונה אינה מורשית.");
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "cortez.co.il" || !parsed.pathname.startsWith("/wp-content/uploads/")) {
    throw new AppError(400, "כתובת התמונה אינה מורשית.");
  }

  const parsedWidth = rawWidth ? Number(rawWidth) : 0;
  const targetWidth =
    Number.isFinite(parsedWidth) && parsedWidth >= 48 && parsedWidth <= 1200
      ? Math.round(parsedWidth)
      : 0;
  const cacheKey = targetWidth ? `${parsed.toString()}::w=${targetWidth}` : "";

  if (cacheKey) {
    const hit = catalogThumbCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      catalogThumbCache.delete(cacheKey);
      catalogThumbCache.set(cacheKey, hit);
      return new NextResponse(Buffer.from(hit.bytes), {
        headers: {
          "Content-Type": hit.contentType,
          "Cache-Control": "public, max-age=604800, stale-while-revalidate=2592000",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }

  let response: Response;
  try {
    response = await fetch(parsed.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new AppError(404, "התמונה לא נמצאה.");
      const redirected = new URL(location, parsed);
      if (redirected.protocol !== "https:" || redirected.hostname !== "cortez.co.il" || !redirected.pathname.startsWith("/wp-content/uploads/")) {
        throw new AppError(400, "כתובת התמונה אינה מורשית.");
      }
      response = await fetch(redirected.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
      });
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(404, "התמונה לא נמצאה.");
  }

  if (!response.ok) throw new AppError(404, "התמונה לא נמצאה.");
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!contentType.startsWith("image/")) throw new AppError(400, "הקובץ אינו תמונה תקינה.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new AppError(400, "גודל התמונה אינו תקין.");

  if (targetWidth) {
    try {
      const resized = await sharp(Buffer.from(bytes), { failOn: "none" })
        .rotate()
        .resize({
          width: targetWidth,
          height: targetWidth,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80, effort: 2 })
        .toBuffer();
      const thumbBytes = new Uint8Array(resized);
      if (catalogThumbCache.size >= CATALOG_THUMB_MAX) {
        const oldest = catalogThumbCache.keys().next().value;
        if (oldest) catalogThumbCache.delete(oldest);
      }
      catalogThumbCache.set(cacheKey, {
        bytes: thumbBytes,
        contentType: "image/webp",
        expiresAt: Date.now() + CATALOG_THUMB_TTL_MS,
      });
      return new NextResponse(Buffer.from(thumbBytes), {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "public, max-age=604800, stale-while-revalidate=2592000",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      // Fallback to raw image bytes if sharp cannot resize an exotic format
    }
  }

  return new NextResponse(bytes, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function redactBackupForDownload(rawBackup: unknown): unknown {
  if (!rawBackup || typeof rawBackup !== "object") return rawBackup;
  const root = { ...(rawBackup as Record<string, unknown>) };
  if (root.state && typeof root.state === "object") {
    const state = { ...(root.state as Record<string, unknown>) };
    if (Array.isArray(state.users)) {
      state.users = state.users.map((u) => {
        if (!u || typeof u !== "object") return u;
        const copy = { ...(u as Record<string, unknown>) };
        delete copy.passwordHash;
        return copy;
      });
    }
    if (state.settings && typeof state.settings === "object") {
      const settings = { ...(state.settings as Record<string, unknown>) };
      delete settings.deletePasswordHash;
      delete settings.agentInviteToken;
      state.settings = settings;
    }
    if (Array.isArray(state.quotes)) {
      state.quotes = state.quotes.map((q) => {
        if (!q || typeof q !== "object") return q;
        const copy = { ...(q as Record<string, unknown>) };
        delete copy.shareToken;
        delete copy.tokenHash;
        return copy;
      });
    }
    state.sessions = [];
    root.state = state;
  }
  return root;
}

export async function GET(request: NextRequest, { params }: Route) {
  try {
    const [resource, module, id, photo, ...extra] = (await params).segments;
    if (resource === "catalog-image" && !module) {
      await consumeRateLimit(`catimg:${getClientIp(request)}`, 400, 60_000);
      const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
      const rawW = request.nextUrl.searchParams.get("w");
      return await fetchCatalogImage(rawUrl, rawW);
    }
    if (resource === "settings" && module === "backups" && id && !photo && !extra.length) {
      const user = await requireUser(request);
      requireAdmin(user);
      await consumeRateLimit(`backup-dl:${user.id}:${getClientIp(request)}`, 15, 5 * 60_000);
      const backup = redactBackupForDownload(await readBackup(id));
      await audit(user.id, "backup-download", "storage", id);
      return new NextResponse(JSON.stringify(backup, null, 2) + "\n", {
        headers: {
          ...privateHeaders,
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="cortez-backup-${id}.json"`,
        },
      });
    }
    if (resource === "files" && module === "faults" && id && photo && !extra.length) {
      await requireUser(request);
      const record = await getRecord("faults", uuid.parse(id));
      const attachment = record.attachments.find((item) => item.id === uuid.parse(photo));
      if (!attachment) throw new AppError(404, "הקובץ לא נמצא.");
      const download = request.nextUrl.searchParams.get("download") === "1";
      return await serveAttachmentResponse(attachment, request, download);
    }
    if (resource !== "images" || !photo || extra.length) throw new AppError(404, "הנתיב לא נמצא.");
    const kind = photoModule.parse(module);
    if (kind !== "models") {
      const user = await requireUser(request);
      if (!canReadModule(user.role, kind)) {
        throw new AppError(403, "לחשבון סוכן אין הרשאת גישה לתמונות במודול זה.");
      }
    }
    const record = await getRecord(kind, uuid.parse(id));
    const isUnpublishedModel = kind === "models" && "published" in record && record.published === false;
    if (isUnpublishedModel) {
      const user = await requireUser(request);
      if (!canReadModule(user.role, "models")) {
        throw new AppError(403, "לחשבון סוכן אין הרשאת גישה לדגמי טיוטה.");
      }
    }
    const image = record.photos.find((item) => item.id === uuid.parse(photo));
    if (!image) throw new AppError(404, "התמונה לא נמצאה.");
    const body = usesMongoStorage() ? await readMongoPhoto(kind, image.id)
      : usesBlobStorage() ? await readBlobPhoto(kind, image.id) : new Uint8Array(await readPhoto(kind, image.id));
    // Every uploaded photo receives a fresh immutable UUID, so browser caching is 100% safe and eliminates repeat DB/Blob reads
    const cacheHeader = kind === "models" && !isUnpublishedModel
      ? "public, max-age=3600, stale-while-revalidate=86400"
      : "private, max-age=31536000, immutable";
    return new NextResponse(body, { headers: { "Cache-Control": cacheHeader, "Content-Type": image.type } });
  } catch (error) {
    return errorResponse(error);
  }
}

async function mutate(request: NextRequest, { params }: Route) {
  try {
    const origin = verifyOrigin(request);
    const { method } = request;
    const [resource, sub, id, ...extra] = (await params).segments;
    if (extra.length) throw new AppError(404, "הנתיב לא נמצא.");
    const ip = getClientIp(request);
    if (method === "POST" && resource === "auth" && !id) {
      if (sub === "login") {
        const { value } = await parseBody(request);
        const input = z.object({ username: usernameSchema, password: z.string().min(1, "יש להזין סיסמה.").max(128, "הסיסמה ארוכה מדי.") }).parse(value);
        const session = await login(input.username, input.password, ip);
        const response = json({ ok: true });
        response.cookies.set(sessionCookie, session.token, {
          path: "/", httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", expires: new Date(session.expires),
        });
        return response;
      }
      if (sub === "register-agent") {
        const { value } = await parseBody(request);
        const session = await registerAgent(value, ip);
        const response = json({ ok: true }, 201);
        response.cookies.set(sessionCookie, session.token, {
          path: "/", httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", expires: new Date(session.expires),
        });
        return response;
      }
      if (sub === "logout") {
        await logout(request.cookies.get(sessionCookie)?.value);
        const response = json({ ok: true });
        response.cookies.delete(sessionCookie);
        return response;
      }
    }

    const user = await requireUser(request);
    const delPwdScope = `${user.id}:${ip}`;
    if (method === "POST" && resource === "auth" && sub === "verify-delete-password" && !id) {
      if (!canDeleteItems(user.role)) {
        throw new AppError(403, "לחשבון סוכן אין הרשאת מחיקה במערכת.");
      }
      const { value } = await parseBody(request);
      const input = z.object({
        password: z.string().trim().min(1, "יש להזין סיסמת מחיקה.").max(64, "סיסמת המחיקה ארוכה מדי."),
      }).parse(value);
      await requireDeletePassword(input.password, delPwdScope);
      return json({ ok: true });
    }
    if (method === "POST" && resource === "auth" && sub === "password" && !id) {
      const { value } = await parseBody(request);
      const input = z.object({
        currentPassword: z.string().min(1, "יש להזין את הסיסמה הנוכחית.").max(128),
        newPassword: passwordSchema,
      }).parse(value);
      return json(await changeOwnPassword(user.id, input.currentPassword, input.newPassword, request.cookies.get(sessionCookie)?.value));
    }
    if (resource === "uploads" && sub === "attachments" && !id && method === "POST" && usesBlobStorage()) {
      if (!canEditModule(user.role, "faults")) {
        throw new AppError(403, "לחשבון זה אין הרשאת העלאת קבצים במודול זה.");
      }
      await consumeRateLimit(`uploads:attachments:${user.id}:${ip}`, 30, 5 * 60_000);
      const { value } = await parseBody(request);
      if (value && typeof value === "object" && "items" in value) {
        const batch = z.object({
          items: z.array(z.object({ id: uuid, kind: z.enum(["file", "video"]) })).min(1).max(maxAttachments),
        }).parse(value);
        return json({ grants: await authorizeAttachmentUploads(batch.items) }, 201);
      }
      const input = z.object({ id: uuid, kind: z.enum(["file", "video"]) }).parse(value);
      return json(await authorizeAttachmentUpload(input.id, input.kind), 201);
    }
    if (resource === "uploads" && !id && method === "POST" && usesBlobStorage()) {
      const kind = uploadPhotoModule.parse(sub);
      const allowed = kind === "inventory"
        ? (user.role === "admin" || user.role === "employee")
        : canEditModule(user.role, kind);
      if (!allowed) {
        throw new AppError(403, "לחשבון סוכן יש הרשאת צפייה בלבד במודול זה.");
      }
      await consumeRateLimit(`uploads:photos:${user.id}:${ip}`, 60, 5 * 60_000);
      const { value } = await parseBody(request);
      if (value && typeof value === "object" && "ids" in value) {
        const batch = z.object({ ids: z.array(uuid).min(1).max(maxPhotos) }).parse(value);
        return json({ grants: await authorizeUploads(kind, user.id, batch.ids) }, 201);
      }
      const input = z.object({ id: uuid }).parse(value);
      return json(await authorizeUpload(kind, user.id, input.id), 201);
    }
    if (resource === "files" && sub === "faults" && !id && method === "POST" && !usesBlobStorage()) {
      if (!canEditModule(user.role, "faults")) {
        throw new AppError(403, "לחשבון זה אין הרשאת העלאת קבצים במודול זה.");
      }
      await consumeRateLimit(`uploads:local-files:${user.id}:${ip}`, 40, 5 * 60_000);
      const type = request.headers.get("content-type") ?? "";
      if (!type.toLowerCase().startsWith("multipart/form-data;")) {
        throw new AppError(415, "פורמט הבקשה אינו נתמך.");
      }
      const bytes = await limitedBody(request, maxVideoBytes + 256 * 1024);
      let formData: FormData;
      try {
        formData = await new Response(bytes, { headers: { "Content-Type": type } }).formData();
      } catch {
        throw new AppError(400, "לא ניתן לקרוא את הקובץ שנשלח.");
      }
      const file = formData.get("file");
      const fileId = uuid.parse(formData.get("id"));
      const kind = z.enum(["file", "video"]).parse(formData.get("kind"));
      if (!(file instanceof File)) throw new AppError(400, "לא נשלח קובץ.");
      return json(await saveLocalAttachmentFile(fileId, file, kind), 201);
    }
    if (resource === "records" && sub) {
      const kind = validModule.parse(sub);
      const key = id ? uuid.parse(id) : undefined;
      if ((method === "POST" && !key) || (method === "PUT" && key)) {
        if (!canEditModule(user.role, kind)) {
          throw new AppError(403, "לחשבון סוכן יש הרשאת צפייה בלבד במודול זה.");
        }
        const { value, files } = await parseBody(request, kind !== "customers");
        return json(await saveRecord(kind, key, value, files, user), key ? 200 : 201);
      }
      if (method === "PATCH" && key && (kind === "standards" || kind === "repairs")) {
        if (!canEditModule(user.role, kind)) {
          throw new AppError(403, "לחשבון סוכן יש הרשאת צפייה בלבד במודול זה.");
        }
        const { value } = await parseBody(request);
        return json(await quickPatchRecord(kind, key, value, user));
      }
      if (method === "DELETE" && key) {
        requireAdmin(user);
        const { value } = await parseBody(request);
        const { version, deletePassword } = z.object({
          version: z.iso.datetime(),
          deletePassword: z.string().trim().min(1, "יש להזין סיסמת מחיקה.").max(64, "סיסמת המחיקה ארוכה מדי."),
        }).parse(value);
        await requireDeletePassword(deletePassword, delPwdScope);
        await deleteRecord(kind, key, version, user);
        return json({ ok: true });
      }
    }
    if (resource === "settings" && !id) {
      requireAdmin(user);
      if (sub === "delete-password" && method === "PATCH") {
        const { value } = await parseBody(request);
        const input = z.object({
          currentPassword: z.string().trim().min(1, "יש להזין את סיסמת המחיקה הנוכחית.").max(64),
          newPassword: deletePasswordSchema,
        }).parse(value);
        return json(await changeDeletePassword(input.currentPassword, input.newPassword, user, ip));
      }
      if (sub === "business" && method === "PATCH") {
        const { value } = await parseBody(request);
        const input = z.object({
          pickupAddress: pickupAddressSchema,
          ordersWhatsappPhone: ordersPhoneSchema.optional(),
        }).parse(value);
        return json(await updateBusinessSettings(input.pickupAddress, user, input.ordersWhatsappPhone));
      }
      if (sub === "agent-invite" && method === "PATCH") {
        return json(await rotateAgentInviteToken(user));
      }
      if (sub === "users" && method === "POST") return json(await createUser((await parseBody(request)).value, user), 201);
      if (sub === "users" && method === "PATCH") {
        const { value } = await parseBody(request);
        const input = z.union([
          z.object({ id: uuid, disabled: z.boolean() }),
          z.object({ id: uuid, password: passwordSchema }),
        ]).parse(value);
        if ("password" in input) {
          return json(
            await resetUserPassword(
              input.id,
              input.password,
              user,
              request.cookies.get(sessionCookie)?.value,
            ),
          );
        }
        return json(await setUserDisabled(input.id, input.disabled, user));
      }
      if (sub === "backups" && method === "POST") {
        if (usesBlobStorage()) {
          const backup = await createBackup();
          await serialized(() => audit(user.id, "backup", "storage", backup.id));
          return json(backup, 201);
        }
        return json(await serialized(async () => {
          const backup = await createBackup();
          await audit(user.id, "backup", "storage", backup.id);
          return backup;
        }), 201);
      }
    }
    throw new AppError(404, "הנתיב לא נמצא.");
  } catch (error) {
    return errorResponse(error);
  }
}

export const POST = mutate;
export const PUT = mutate;
export const PATCH = mutate;
export const DELETE = mutate;
