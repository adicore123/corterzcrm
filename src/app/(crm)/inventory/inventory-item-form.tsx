"use client";

import {
  startTransition,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Camera,
  ImagePlus,
  Images,
  Minus,
  Package,
  Plus,
  Save,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  newRequestId,
  requestJson,
  stageBlobPhotosBatch,
  uploadSinglePhotoRecord,
  type StagedPhotoResult,
} from "@/lib/client-api";
import { ACCEPT_PHOTO_GALLERY, prepareClientImage } from "@/lib/client-photo";
import { inventoryPhotoUrl, type InventoryItem } from "@/lib/inventory/schema";

const DIRECT_MULTIPART_FALLBACK_MAX_BYTES = 3.8 * 1024 * 1024;

type PendingInventoryPhoto = {
  id: string;
  file: File;
  previewUrl: string | null;
  needsServerDecode?: boolean;
  uploadStatus: "idle" | "uploading" | "uploaded";
  stagedPromise?: Promise<StagedPhotoResult>;
};

type SavedDraft = {
  name: string;
  costText: string;
  quantity: number;
  removeExistingPhoto: boolean;
  requestId?: string;
};

const formatShekels = (agorot: number) => {
  const isWhole = agorot % 100 === 0;
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(agorot / 100);
};

function draftStorageKey(itemId?: string) {
  return `cortez:inventory-draft:${itemId ?? "new"}`;
}

function readDraft(key: string): SavedDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    if (typeof parsed.name !== "string" || typeof parsed.costText !== "string") return null;
    const qty = typeof parsed.quantity === "number" && Number.isInteger(parsed.quantity) && parsed.quantity >= 0
      ? parsed.quantity
      : 1;
    return {
      name: parsed.name,
      costText: parsed.costText,
      quantity: qty,
      removeExistingPhoto: Boolean(parsed.removeExistingPhoto),
      requestId: typeof parsed.requestId === "string" ? parsed.requestId : undefined,
    };
  } catch {
    return null;
  }
}

function clearDraft(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors in private mode
  }
}

export function InventoryItemForm({
  item,
  cloudUploads,
}: {
  item?: InventoryItem;
  cloudUploads: boolean;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const cameraInputId = useId();
  const galleryInputId = useId();
  const qtyInputId = useId();
  const storageKey = draftStorageKey(item?.id);

  const [name, setName] = useState(item?.name ?? "");
  const [costText, setCostText] = useState(
    item?.costPriceAgorot !== undefined
      ? String(Number((item.costPriceAgorot / 100).toFixed(2)))
      : "",
  );
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const [pendingPhoto, setPendingPhoto] = useState<PendingInventoryPhoto | null>(null);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const createRequestIdRef = useRef("");
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const photoSelectSeqRef = useRef(0);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Restore draft after mobile OS reloads the tab while the native camera app was open
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const restored = readDraft(storageKey);
      if (restored) {
        setName(restored.name);
        setCostText(restored.costText);
        setQuantity(restored.quantity);
        setRemoveExistingPhoto(restored.removeExistingPhoto);
        if (restored.requestId) createRequestIdRef.current = restored.requestId;
      } else if (!item && !createRequestIdRef.current) {
        createRequestIdRef.current = newRequestId();
      }
      setDraftHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [storageKey, item]);

  // Continuously persist form fields so returning from mobile camera never loses typed data
  useEffect(() => {
    if (!draftHydrated || typeof window === "undefined") return;
    try {
      const payload: SavedDraft = {
        name,
        costText,
        quantity,
        removeExistingPhoto,
        requestId: createRequestIdRef.current || undefined,
      };
      window.sessionStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [draftHydrated, storageKey, name, costText, quantity, removeExistingPhoto]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  function clearPendingPhoto() {
    photoSelectSeqRef.current += 1;
    setPendingPhoto((current) => {
      if (current?.previewUrl) {
        URL.revokeObjectURL(current.previewUrl);
        objectUrlsRef.current.delete(current.previewUrl);
      }
      return null;
    });
    setPhotoError("");
    setUploadProgress(null);
  }

  async function handleSelectPhoto(file: File, fromCamera: boolean) {
    const seq = ++photoSelectSeqRef.current;
    setPhotoProcessing(true);
    setPhotoError("");
    setFormError("");
    try {
      const prepared = await prepareClientImage(file, fromCamera);
      if (seq !== photoSelectSeqRef.current) return;
      if (!prepared) {
        setPhotoError("לא ניתן היה לעבד את התמונה. יש לבחור תמונה תקינה עד 20 מ״ב.");
        return;
      }

      const previewUrl = prepared.needsServerDecode ? null : URL.createObjectURL(prepared.file);
      if (previewUrl) objectUrlsRef.current.add(previewUrl);

      const photoId = newRequestId();
      const nextItem: PendingInventoryPhoto = {
        id: photoId,
        file: prepared.file,
        previewUrl,
        needsServerDecode: prepared.needsServerDecode,
        uploadStatus: cloudUploads ? "uploading" : "idle",
      };

      let resolveStaged: ((val: StagedPhotoResult) => void) | undefined;
      let rejectStaged: ((err: unknown) => void) | undefined;

      if (cloudUploads) {
        nextItem.stagedPromise = new Promise<StagedPhotoResult>((resolve, reject) => {
          resolveStaged = resolve;
          rejectStaged = reject;
        });
        nextItem.stagedPromise.catch(() => undefined);
      }

      setPendingPhoto((prev) => {
        if (prev?.previewUrl) {
          URL.revokeObjectURL(prev.previewUrl);
          objectUrlsRef.current.delete(prev.previewUrl);
        }
        return nextItem;
      });
      setRemoveExistingPhoto(false);

      if (cloudUploads) {
        void stageBlobPhotosBatch(
          "inventory",
          [{ id: photoId, file: prepared.file }],
          undefined,
          (_id, res) => {
            resolveStaged?.(res);
            setPendingPhoto((current) =>
              current && current.id === photoId
                ? { ...current, uploadStatus: "uploaded", stagedPromise: Promise.resolve(res) }
                : current,
            );
          },
        ).catch((err) => {
          rejectStaged?.(err);
          setPendingPhoto((current) =>
            current && current.id === photoId
              ? { ...current, uploadStatus: "idle", stagedPromise: undefined }
              : current,
          );
        });
      }
    } catch {
      if (seq === photoSelectSeqRef.current) {
        setPhotoError("לא ניתן לקרוא את התמונה שנבחרה. נסו לבחור תמונה אחרת.");
      }
    } finally {
      if (seq === photoSelectSeqRef.current) {
        setPhotoProcessing(false);
      }
    }
  }

  // If Android Chrome reloaded the tab on camera return and restored the file on the <input> without firing change
  useEffect(() => {
    const camFile = cameraInputRef.current?.files?.[0];
    if (camFile) {
      void handleSelectPhoto(camFile, true).finally(() => {
        if (cameraInputRef.current) cameraInputRef.current.value = "";
      });
      return;
    }
    const galFile = galleryInputRef.current?.files?.[0];
    if (galFile) {
      void handleSelectPhoto(galFile, false).finally(() => {
        if (galleryInputRef.current) galleryInputRef.current.value = "";
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parsedCostNum = useMemo(() => {
    const cleaned = costText.trim().replace(/,/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
  }, [costText]);

  const draftTotalAgorot = useMemo(() => {
    if (
      parsedCostNum === null
      || Number.isNaN(parsedCostNum)
      || !Number.isInteger(quantity)
      || quantity < 0
    ) {
      return null;
    }
    return Math.round(parsedCostNum * 100) * quantity;
  }, [parsedCostNum, quantity]);

  const existingPhotoUrl =
    item?.photo && !removeExistingPhoto ? inventoryPhotoUrl(item.id, item.photo.id) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || photoProcessing) return;
    setFormError("");

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError("יש להזין שם פריט.");
      return;
    }
    if (parsedCostNum !== null && Number.isNaN(parsedCostNum)) {
      setFormError("יש להזין מחיר עלות תקין (0 ומעלה) או להשאיר ריק.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 0) {
      setFormError("יש להזין כמות שלמה תקינה (0 ומעלה).");
      return;
    }

    setSubmitting(true);
    if (pendingPhoto) setUploadProgress(0);
    try {
      let stagedPhoto: StagedPhotoResult | undefined;
      let useDirectMultipart = Boolean(pendingPhoto && !cloudUploads);

      if (pendingPhoto && cloudUploads) {
        try {
          if (pendingPhoto.stagedPromise) {
            stagedPhoto = await pendingPhoto.stagedPromise;
            setUploadProgress(100);
          } else {
            const staged = await stageBlobPhotosBatch(
              "inventory",
              [{ id: pendingPhoto.id, file: pendingPhoto.file }],
              (pct) => setUploadProgress(pct),
            );
            stagedPhoto = staged[0];
          }
        } catch (blobErr) {
          if (pendingPhoto.file.size <= DIRECT_MULTIPART_FALLBACK_MAX_BYTES) {
            useDirectMultipart = true;
          } else {
            throw blobErr;
          }
        }
      }

      const payload: Record<string, unknown> = {
        name: cleanName,
        quantity,
      };
      if (parsedCostNum !== null) {
        payload.costPriceAgorot = Math.round(parsedCostNum * 100);
      } else if (item) {
        payload.costPriceAgorot = null;
      }
      if (stagedPhoto) payload.stagedPhoto = stagedPhoto;
      if (!item) {
        if (!createRequestIdRef.current) createRequestIdRef.current = newRequestId();
        payload.requestId = createRequestIdRef.current;
      } else if (removeExistingPhoto && !pendingPhoto) {
        payload.removePhoto = true;
      }

      const endpoint = item ? `/api/inventory/${item.id}` : "/api/inventory";
      const method = item ? "PUT" : "POST";

      let saved: InventoryItem;
      if (pendingPhoto && useDirectMultipart) {
        saved = await uploadSinglePhotoRecord<InventoryItem>(
          endpoint,
          method,
          payload,
          pendingPhoto.file,
          (pct) => setUploadProgress(pct),
        );
      } else {
        saved = await requestJson<InventoryItem>(endpoint, method, payload);
      }

      clearDraft(storageKey);
      clearPendingPhoto();
      addToast({
        title: item ? "הפריט עודכן בהצלחה." : `הפריט "${saved.name}" נוסף למלאי.`,
        variant: "success",
      });
      router.push("/inventory");
      startTransition(() => router.refresh());
    } catch (caught) {
      const message = (caught as Error).message || "לא ניתן לשמור את הפריט. יש לנסות שוב.";
      setFormError(message);
      addToast({ title: "השמירה נכשלה", description: message, variant: "destructive" });
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  return (
    <div className="page-stack">
      <Link
        className="back-link"
        href="/inventory"
        onClick={() => clearDraft(storageKey)}
      >
        <ArrowRight size={16} aria-hidden />
        ניהול מלאי
      </Link>

      <div className="page-title">
        <h1>{item ? "עריכת פריט במלאי" : "פריט חדש במלאי"}</h1>
      </div>

      <form className="editor" noValidate onSubmit={handleSubmit} aria-busy={submitting}>
        <section className="card editor-section">
          <h2>
            <span className="section-icon">
              <Package size={18} aria-hidden />
            </span>
            פרטי הפריט
          </h2>

          <div className="inventory-form">
            <label className="field">
              <span>שם פריט</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="למשל: סוללה 48V 15Ah, צמיג 20×4.0, בקר MAX 2"
                maxLength={160}
                required
                disabled={submitting}
              />
            </label>

            <div className="inventory-form-row">
              <label className="field">
                <span>
                  מחיר עלות (₪) <small className="muted">(לא חובה)</small>
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  value={costText}
                  onChange={(e) => setCostText(e.target.value)}
                  placeholder="לא חובה"
                  disabled={submitting}
                />
              </label>

              <div className="field">
                <label htmlFor={qtyInputId}>כמות יחידות</label>
                <div className="quote-qty-control">
                  <button
                    type="button"
                    className="qty-step-btn"
                    aria-label="הפחתת כמות"
                    disabled={submitting || quantity <= 0}
                    onClick={() => setQuantity((q) => Math.max(0, q - 1))}
                  >
                    <Minus size={16} />
                  </button>
                  <input
                    id={qtyInputId}
                    aria-label="כמות יחידות"
                    type="number"
                    inputMode="numeric"
                    dir="ltr"
                    min={0}
                    max={1_000_000}
                    step={1}
                    value={quantity}
                    disabled={submitting}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setQuantity(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
                    }}
                    required
                  />
                  <button
                    type="button"
                    className="qty-step-btn"
                    aria-label="הגדלת כמות"
                    disabled={submitting}
                    onClick={() => setQuantity((q) => q + 1)}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            </div>

            {draftTotalAgorot !== null && (
              <div className="inventory-draft-total">
                <span>שווי מלאי לפריט זה</span>
                <strong dir="ltr">{formatShekels(draftTotalAgorot)}</strong>
              </div>
            )}
          </div>
        </section>

        <section className="card editor-section">
          <h2>
            <span className="section-icon">
              <Images size={18} aria-hidden />
            </span>
            תמונת פריט (לא חובה)
          </h2>

          <div className="upload-zone">
            <span className="upload-mark">
              <Images size={22} aria-hidden />
            </span>
            <div className="upload-copy">
              <strong>תמונת הפריט</strong>
              <span>תומך בצילום ישיר וב־HEIC מ־Samsung ו־iPhone (עד 20 מ״ב)</span>
            </div>
            <div className="upload-controls">
              <div className="upload-option">
                <input
                  ref={galleryInputRef}
                  id={galleryInputId}
                  type="file"
                  className="sr-only"
                  accept={ACCEPT_PHOTO_GALLERY}
                  disabled={submitting}
                  onChange={async (event) => {
                    const input = event.currentTarget;
                    const selected = Array.from(input.files ?? []);
                    if (selected.length) await handleSelectPhoto(selected[0], false);
                    input.value = "";
                  }}
                />
                <label className="button button-outline" htmlFor={galleryInputId}>
                  <ImagePlus size={17} aria-hidden /> בחירה מהגלריה
                </label>
              </div>
              <div className="upload-option">
                <input
                  ref={cameraInputRef}
                  id={cameraInputId}
                  type="file"
                  className="sr-only"
                  accept="image/*"
                  capture="environment"
                  disabled={submitting}
                  onChange={async (event) => {
                    const input = event.currentTarget;
                    const selected = Array.from(input.files ?? []);
                    if (selected.length) await handleSelectPhoto(selected[0], true);
                    input.value = "";
                  }}
                />
                <label className="button button-outline" htmlFor={cameraInputId}>
                  <Camera size={17} aria-hidden /> צילום מהמובייל
                </label>
              </div>
            </div>
          </div>

          {photoProcessing && (
            <p className="muted" role="status">
              מעבד ודוחס תמונה…
            </p>
          )}
          {photoError && (
            <p className="error-message" role="alert">
              {photoError}
            </p>
          )}

          {(pendingPhoto || existingPhotoUrl) && (
            <div className="inventory-photo-preview-card">
              {pendingPhoto?.previewUrl || existingPhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pendingPhoto?.previewUrl || existingPhotoUrl || ""}
                  alt="תצוגה מקדימה של תמונת הפריט"
                  className="inventory-photo-preview-img"
                />
              ) : (
                <span className="inventory-heic-chip">
                  {pendingPhoto?.uploadStatus === "uploaded"
                    ? "HEIC · מוכן ✓"
                    : pendingPhoto?.uploadStatus === "uploading"
                      ? "HEIC · מעלה…"
                      : "HEIC · יומר בשמירה"}
                </span>
              )}
              <div className="inventory-photo-preview-meta">
                <strong>
                  <bdi dir="ltr">
                    {pendingPhoto
                      ? pendingPhoto.file.name
                      : item?.photo?.name || "תמונה שמורה"}
                  </bdi>
                </strong>
                <small className="muted">
                  {pendingPhoto
                    ? pendingPhoto.uploadStatus === "uploading"
                      ? "מעלה תמונה ברקע…"
                      : pendingPhoto.uploadStatus === "uploaded"
                        ? "הועלה ומוכן לשמירה ✓"
                        : pendingPhoto.needsServerDecode
                          ? "יומר ויישמר אוטומטית"
                          : "מוכן לשמירה"
                    : "תמונה קיימת בפריט"}
                </small>
              </div>
              <button
                type="button"
                className="inventory-photo-clear"
                aria-label="הסרת תמונה"
                disabled={submitting}
                onClick={() => {
                  if (pendingPhoto) {
                    clearPendingPhoto();
                  } else {
                    setRemoveExistingPhoto(true);
                  }
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
        </section>

        {uploadProgress !== null && (
          <div className="upload-progress card" role="status" aria-live="polite">
            <label htmlFor="inventory-upload-progress">
              {uploadProgress < 100 ? "מעלה תמונה…" : "שומר את הפריט…"}
            </label>
            <progress id="inventory-upload-progress" value={uploadProgress} max={100} />
            <bdi dir="ltr">{uploadProgress}%</bdi>
          </div>
        )}

        {formError && (
          <p role="alert" className="error-message">
            {formError}
          </p>
        )}

        <div className="form-actions">
          <Button type="submit" disabled={submitting || photoProcessing}>
            <Save size={17} aria-hidden />
            <span>
              {submitting
                ? "שומר…"
                : item
                  ? "שמירת שינויים"
                  : "שמירת פריט חדש"}
            </span>
          </Button>
          <Button asChild variant="outline">
            <Link href="/inventory" onClick={() => clearDraft(storageKey)}>
              ביטול
            </Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
