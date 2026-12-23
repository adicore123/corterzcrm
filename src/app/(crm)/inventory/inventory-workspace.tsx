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
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Boxes,
  Camera,
  Check,
  FileSpreadsheet,
  ImagePlus,
  Minus,
  Package,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeletePasswordDialog } from "@/components/ui/delete-password-dialog";
import { Modal } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import {
  newRequestId,
  requestJson,
  stageBlobPhotosBatch,
  uploadSinglePhotoRecord,
  type StagedPhotoResult,
} from "@/lib/client-api";
import { ACCEPT_PHOTO_GALLERY, prepareClientImage } from "@/lib/client-photo";
import {
  inventoryItemTotalAgorot,
  inventoryPhotoUrl,
  type InventoryItem,
} from "@/lib/inventory/schema";
import { formatDate } from "@/lib/presentation";

const DIRECT_MULTIPART_FALLBACK_MAX_BYTES = 3.8 * 1024 * 1024;

type PendingInventoryPhoto = {
  id: string;
  file: File;
  previewUrl: string | null;
  needsServerDecode?: boolean;
  uploadStatus: "idle" | "uploading" | "uploaded";
  stagedPromise?: Promise<StagedPhotoResult>;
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

function stockBadge(quantity: number) {
  if (quantity === 0) {
    return <span className="status status-red">אזל מהמלאי</span>;
  }
  if (quantity <= 2) {
    return <span className="status status-amber">מלאי נמוך</span>;
  }
  return <span className="status status-green">במלאי</span>;
}

function InlineQuantityEditor({
  item,
  canEdit,
  touch = false,
  saveState,
  onCommit,
}: {
  item: InventoryItem;
  canEdit: boolean;
  touch?: boolean;
  saveState?: "saving" | "saved";
  onCommit: (nextQty: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inputValue = draft ?? String(item.quantity);

  function commitText(raw: string) {
    setDraft(null);
    const trimmed = raw.trim();
    if (!trimmed) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000) return;
    if (parsed !== item.quantity) onCommit(parsed);
  }

  if (!canEdit) {
    return (
      <span className="inventory-readonly-qty">
        כמות יחידות: <strong dir="ltr">{item.quantity.toLocaleString("he-IL")}</strong>
      </span>
    );
  }

  return (
    <div className={"inventory-qty-editor-wrap" + (touch ? " is-touch" : "")}>
      <div
        className={"inventory-inline-stepper" + (touch ? " is-touch" : "")}
        role="group"
        aria-label={`עדכון כמות יחידות עבור ${item.name}`}
      >
        <button
          type="button"
          className="inventory-step-btn"
          aria-label={`הפחתת כמות ל־${item.name}`}
          disabled={item.quantity === 0}
          onClick={() => {
            setDraft(null);
            onCommit(Math.max(0, item.quantity - 1));
          }}
        >
          <Minus size={touch ? 18 : 15} />
        </button>

        <input
          type="number"
          inputMode="numeric"
          dir="ltr"
          min={0}
          max={1_000_000}
          step={1}
          className="inventory-qty-inline-input"
          aria-label={`כמות יחידות עבור ${item.name}`}
          value={inputValue}
          onFocus={(e) => {
            setDraft(String(item.quantity));
            e.currentTarget.select();
          }}
          onChange={(e) => {
            const val = e.target.value;
            if (val === "" || /^\d{0,7}$/.test(val)) {
              setDraft(val);
            }
          }}
          onBlur={(e) => commitText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              setDraft(null);
              e.currentTarget.blur();
            }
          }}
        />

        <button
          type="button"
          className="inventory-step-btn is-plus"
          aria-label={`הוספת כמות ל־${item.name}`}
          onClick={() => {
            setDraft(null);
            onCommit(Math.min(1_000_000, item.quantity + 1));
          }}
        >
          <Plus size={touch ? 18 : 15} />
        </button>
      </div>

      {saveState === "saving" && (
        <span className="inventory-qty-feedback" role="status">
          שומר…
        </span>
      )}
      {saveState === "saved" && (
        <span className="inventory-qty-feedback is-saved" role="status">
          <Check size={12} aria-hidden /> נשמר
        </span>
      )}
    </div>
  );
}

type StockFilter = "all" | "in" | "low" | "out";
type SortMode = "updated" | "name" | "qty-asc" | "value-desc";

export function InventoryWorkspace({
  initialItems,
  canEdit,
  canDelete,
  cloudUploads,
  initialOpenNew = false,
  initialQuery = "",
  initialStock = "all",
}: {
  initialItems: InventoryItem[];
  canEdit: boolean;
  canDelete: boolean;
  cloudUploads: boolean;
  initialOpenNew?: boolean;
  initialQuery?: string;
  initialStock?: StockFilter;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const galleryInputId = useId();
  const cameraInputId = useId();

  // Optimistic local state overlays
  const [addedItems, setAddedItems] = useState<InventoryItem[]>([]);
  const [patchedItems, setPatchedItems] = useState<Record<string, InventoryItem>>({});
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());

  const liveItems = useMemo(() => {
    const serverIds = new Set(initialItems.map((i) => i.id));
    const fresh = addedItems.filter((i) => !serverIds.has(i.id));
    return [...fresh, ...initialItems]
      .filter((i) => !deletedIds.has(i.id))
      .map((i) => {
        const local = patchedItems[i.id];
        return local && local.updatedAt >= i.updatedAt ? local : i;
      });
  }, [initialItems, addedItems, patchedItems, deletedIds]);

  // Filters & sorting
  const [stockFilter, setStockFilter] = useState<StockFilter>(initialStock);
  const [search, setSearch] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortMode>("updated");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const current = new URL(window.location.href);
    const params = new URLSearchParams(current.search);
    if (stockFilter !== "all") params.set("stock", stockFilter);
    else params.delete("stock");
    const cleanQ = search.trim();
    if (cleanQ) params.set("q", cleanQ);
    else params.delete("q");
    const nextSearch = params.toString() ? `?${params.toString()}` : "";
    if (nextSearch !== current.search) {
      window.history.replaceState(null, "", `${current.pathname}${nextSearch}`);
    }
  }, [stockFilter, search]);

  const counts = useMemo(() => {
    let totalUnits = 0;
    let totalValueAgorot = 0;
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    for (const item of liveItems) {
      totalUnits += item.quantity;
      totalValueAgorot += inventoryItemTotalAgorot(item);
      if (item.quantity === 0) outOfStock += 1;
      else if (item.quantity <= 2) lowStock += 1;
      else inStock += 1;
    }
    return {
      all: liveItems.length,
      totalUnits,
      totalValueAgorot,
      inStock,
      lowStock,
      outOfStock,
      attentionCount: lowStock + outOfStock,
    };
  }, [liveItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("he");
    const list = liveItems.filter((item) => {
      if (stockFilter === "in" && item.quantity <= 2) return false;
      if (stockFilter === "low" && (item.quantity === 0 || item.quantity > 2)) return false;
      if (stockFilter === "out" && item.quantity !== 0) return false;
      if (q && !item.name.toLocaleLowerCase("he").includes(q)) return false;
      return true;
    });

    const sorted = [...list];
    if (sortBy === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name, "he"));
    } else if (sortBy === "qty-asc") {
      sorted.sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name, "he"));
    } else if (sortBy === "value-desc") {
      sorted.sort((a, b) => inventoryItemTotalAgorot(b) - inventoryItemTotalAgorot(a));
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [liveItems, stockFilter, search, sortBy]);

  const filteredSummary = useMemo(() => {
    let units = 0;
    let valueAgorot = 0;
    for (const item of filteredItems) {
      units += item.quantity;
      valueAgorot += inventoryItemTotalAgorot(item);
    }
    return { units, valueAgorot };
  }, [filteredItems]);

  // Form modal state (Create & Edit)
  const [modalOpen, setModalOpen] = useState(initialOpenNew);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [name, setName] = useState("");
  const [costText, setCostText] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [pendingPhoto, setPendingPhoto] = useState<PendingInventoryPhoto | null>(null);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const createRequestIdRef = useRef("");
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const photoSelectSeqRef = useRef(0);

  // Quick inline quantity updates (instant optimistic UI + debounced PATCH per item)
  const [qtySaveState, setQtySaveState] = useState<Record<string, "saving" | "saved">>({});
  const qtyTimersRef = useRef<Map<string, number>>(new Map());
  const qtySavedTimersRef = useRef<Map<string, number>>(new Map());
  const [listError, setListError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);

  useEffect(() => {
    const timers = qtyTimersRef.current;
    const savedTimers = qtySavedTimersRef.current;
    return () => {
      for (const id of timers.values()) window.clearTimeout(id);
      for (const id of savedTimers.values()) window.clearTimeout(id);
    };
  }, []);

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

  function openCreateModal() {
    setEditingItem(null);
    setName("");
    setCostText("");
    setQuantity(1);
    clearPendingPhoto();
    setRemoveExistingPhoto(false);
    setFormError("");
    createRequestIdRef.current = newRequestId();
    setModalOpen(true);
  }

  function openEditModal(item: InventoryItem) {
    setEditingItem(item);
    setName(item.name);
    setCostText(
      item.costPriceAgorot !== undefined
        ? String(Number((item.costPriceAgorot / 100).toFixed(2)))
        : "",
    );
    setQuantity(item.quantity);
    clearPendingPhoto();
    setRemoveExistingPhoto(false);
    setFormError("");
    setModalOpen(true);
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
        // Prevent unhandled rejection warning if background upload fails before submit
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

  const parsedCostNum = useMemo(() => {
    const cleaned = costText.trim().replace(/,/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
  }, [costText]);

  const draftTotalAgorot = useMemo(() => {
    if (parsedCostNum === null || Number.isNaN(parsedCostNum) || !Number.isInteger(quantity) || quantity < 0) return null;
    return Math.round(parsedCostNum * 100) * quantity;
  }, [parsedCostNum, quantity]);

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
          // If direct client-to-Blob upload is blocked by a mobile carrier/proxy, gracefully fall back
          // to same-origin multipart upload whenever the compressed photo fits under the serverless body limit.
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
      } else if (editingItem) {
        payload.costPriceAgorot = null;
      }
      if (stagedPhoto) payload.stagedPhoto = stagedPhoto;
      if (!editingItem) {
        if (!createRequestIdRef.current) createRequestIdRef.current = newRequestId();
        payload.requestId = createRequestIdRef.current;
      } else if (removeExistingPhoto && !pendingPhoto) {
        payload.removePhoto = true;
      }

      const endpoint = editingItem ? `/api/inventory/${editingItem.id}` : "/api/inventory";
      const method = editingItem ? "PUT" : "POST";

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

      if (editingItem) {
        setPatchedItems((prev) => ({ ...prev, [saved.id]: saved }));
        addToast({ title: "הפריט עודכן בהצלחה.", variant: "success" });
      } else {
        setAddedItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
        createRequestIdRef.current = "";
        addToast({ title: `הפריט "${saved.name}" נוסף למלאי.`, variant: "success" });
      }

      clearPendingPhoto();
      setModalOpen(false);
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

  function commitInlineQuantity(item: InventoryItem, nextQty: number) {
    if (!canEdit) return;
    const clamped = Math.max(0, Math.min(1_000_000, Math.trunc(nextQty)));
    if (clamped === item.quantity) return;
    setListError("");

    const previousItem = item;
    const optimistic: InventoryItem = {
      ...item,
      quantity: clamped,
      updatedAt: new Date().toISOString(),
    };
    setPatchedItems((prev) => ({ ...prev, [item.id]: optimistic }));
    setQtySaveState((prev) => ({ ...prev, [item.id]: "saving" }));

    const prevTimer = qtyTimersRef.current.get(item.id);
    if (prevTimer !== undefined) window.clearTimeout(prevTimer);

    const timerId = window.setTimeout(async () => {
      qtyTimersRef.current.delete(item.id);
      try {
        const updated = await requestJson<InventoryItem>(`/api/inventory/${item.id}`, "PATCH", {
          quantity: clamped,
        });
        setPatchedItems((prev) => ({ ...prev, [updated.id]: updated }));
        setQtySaveState((prev) => ({ ...prev, [item.id]: "saved" }));
        const prevSavedTimer = qtySavedTimersRef.current.get(item.id);
        if (prevSavedTimer !== undefined) window.clearTimeout(prevSavedTimer);
        const clearId = window.setTimeout(() => {
          qtySavedTimersRef.current.delete(item.id);
          setQtySaveState((prev) => {
            if (prev[item.id] !== "saved") return prev;
            const copy = { ...prev };
            delete copy[item.id];
            return copy;
          });
        }, 1600);
        qtySavedTimersRef.current.set(item.id, clearId);
        startTransition(() => router.refresh());
      } catch (caught) {
        setPatchedItems((prev) => ({ ...prev, [item.id]: previousItem }));
        setQtySaveState((prev) => {
          const copy = { ...prev };
          delete copy[item.id];
          return copy;
        });
        setListError((caught as Error).message);
      }
    }, 260);
    qtyTimersRef.current.set(item.id, timerId);
  }

  async function handleExportExcel() {
    if (exporting) return;
    setExporting(true);
    setListError("");
    try {
      const params = new URLSearchParams();
      if (stockFilter !== "all") params.set("stock", stockFilter);
      if (search.trim()) params.set("q", search.trim());
      const qs = params.toString();
      const response = await fetch(`/api/inventory/export${qs ? `?${qs}` : ""}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "לא ניתן לייצא את המלאי לאקסל.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || "cortez-inventory.xlsx";

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      addToast({ title: "קובץ האקסל הורד בהצלחה.", variant: "success" });
    } catch (caught) {
      setListError((caught as Error).message);
    } finally {
      setExporting(false);
    }
  }

  const existingPhotoUrl =
    editingItem?.photo && !removeExistingPhoto
      ? inventoryPhotoUrl(editingItem.id, editingItem.photo.id)
      : null;

  return (
    <div className="page-stack inventory-workspace">
      {/* HEADER + PRIMARY ACTIONS (NEW ITEM & EXCEL EXPORT) */}
      <section className="module-hero-header card">
        <div className="module-hero-main">
          <span className="module-hero-icon tone-red" aria-hidden>
            <Boxes size={24} />
          </span>
          <div className="page-title">
            <h1>ניהול מלאי</h1>
            <p>מעקב כמויות, מחירי עלות, תמונות פריטים וייצוא מהיר לקובץ אקסל</p>
          </div>
        </div>
        <div className="inventory-header-actions">
          <Button
            type="button"
            variant="outline"
            className="inventory-excel-btn"
            disabled={exporting}
            onClick={handleExportExcel}
          >
            <FileSpreadsheet size={18} aria-hidden />
            <span>{exporting ? "מייצא…" : "ייצוא לאקסל"}</span>
          </Button>
          {canEdit && (
            <Button type="button" onClick={openCreateModal}>
              <Plus size={18} aria-hidden />
              <span>פריט חדש</span>
            </Button>
          )}
        </div>
      </section>

      {/* KPI SUMMARY STRIP */}
      <section className="kpi-summary-strip" aria-label="סיכום מלאי">
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-red" aria-hidden>
            <Boxes size={19} />
          </span>
          <div>
            <strong>{counts.all}</strong>
            <span>פריטים במלאי</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-blue" aria-hidden>
            <Package size={19} />
          </span>
          <div>
            <strong>{counts.totalUnits.toLocaleString("he-IL")}</strong>
            <span>סה״כ יחידות</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-green" aria-hidden>
            <Wallet size={19} />
          </span>
          <div>
            <strong dir="ltr">{formatShekels(counts.totalValueAgorot)}</strong>
            <span>שווי מלאי כולל</span>
          </div>
        </div>
        <div className="kpi-summary-card card">
          <span className="kpi-summary-icon tone-amber" aria-hidden>
            <AlertTriangle size={19} />
          </span>
          <div>
            <strong>{counts.attentionCount}</strong>
            <span>נמוך / אזל</span>
          </div>
        </div>
      </section>

      {/* FILTERS + TABLE (DESKTOP) + CARDS (MOBILE) */}
      <section className="card detail-card" aria-label="טבלת מלאי">
        <div className="section-heading flex-wrap gap-3">
          <h2>פריטי מלאי ({filteredItems.length})</h2>
          {(stockFilter !== "all" || search.trim() !== "") && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStockFilter("all");
                setSearch("");
              }}
            >
              ניקוי סינון
            </Button>
          )}
        </div>

        <div className="filters-shell">
          <div className="status-pills-bar" role="tablist" aria-label="סינון מצב מלאי">
            {(
              [
                ["all", "הכל", counts.all, "neutral"],
                ["in", "במלאי", counts.inStock, "green"],
                ["low", "מלאי נמוך", counts.lowStock, "amber"],
                ["out", "אזל מהמלאי", counts.outOfStock, "red"],
              ] as const
            ).map(([key, label, count, tone]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={stockFilter === key}
                className={
                  `status-pill-tab tone-${tone}` + (stockFilter === key ? " is-active" : "")
                }
                onClick={() => setStockFilter(key)}
              >
                <span>{label}</span>
                <bdi>{count}</bdi>
              </button>
            ))}
          </div>

          <div className="inventory-toolbar-row">
            <div className="search-field">
              <Search size={17} aria-hidden />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="חיפוש לפי שם פריט…"
                aria-label="חיפוש פריטי מלאי"
              />
              {search && (
                <button
                  type="button"
                  className="inline-clear-btn"
                  aria-label="ניקוי חיפוש מלאי"
                  onClick={() => setSearch("")}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              className="inventory-sort-select"
              aria-label="מיון פריטי מלאי"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMode)}
            >
              <option value="updated">עדכון אחרון</option>
              <option value="name">שם פריט (א-ת)</option>
              <option value="qty-asc">כמות (מהנמוך לגבוה)</option>
              <option value="value-desc">שווי מלאי (מהגבוה לנמוך)</option>
            </select>
          </div>
        </div>

        {listError && (
          <p role="alert" className="error-message">
            {listError}
          </p>
        )}

        {filteredItems.length > 0 ? (
          <>
            {/* DESKTOP STRUCTURED TABLE */}
            <div className="table-wrap inventory-desktop-table">
              <table className="data-table inventory-table">
                <thead>
                  <tr>
                    <th className="inventory-col-photo">תמונה</th>
                    <th>שם פריט</th>
                    <th>מחיר עלות</th>
                    <th>כמות יחידות</th>
                    <th>שווי מלאי</th>
                    {(canEdit || canDelete) && <th className="inventory-col-actions">פעולות</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const photoUrl = item.photo ? inventoryPhotoUrl(item.id, item.photo.id) : null;
                    const lineTotal = inventoryItemTotalAgorot(item);
                    return (
                      <tr key={item.id}>
                        <td className="inventory-col-photo">
                          {photoUrl ? (
                            <button
                              type="button"
                              className="inventory-thumb-btn"
                              aria-label={`הגדלת תמונה של ${item.name}`}
                              onClick={() => setLightbox({ url: photoUrl, name: item.name })}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={photoUrl} alt={item.name} loading="lazy" />
                            </button>
                          ) : (
                            <span className="inventory-thumb-placeholder" aria-hidden>
                              <Package size={20} />
                            </span>
                          )}
                        </td>
                        <td>
                          <div className="inventory-name-cell">
                            <strong>{item.name}</strong>
                            <small className="muted">עודכן {formatDate(item.updatedAt, true)}</small>
                          </div>
                        </td>
                        <td className="inventory-num-cell">
                          {item.costPriceAgorot !== undefined ? (
                            <bdi dir="ltr">{formatShekels(item.costPriceAgorot)}</bdi>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          <div className="inventory-qty-cell">
                            <InlineQuantityEditor
                              item={item}
                              canEdit={canEdit}
                              saveState={qtySaveState[item.id]}
                              onCommit={(nextQty) => commitInlineQuantity(item, nextQty)}
                            />
                            {stockBadge(item.quantity)}
                          </div>
                        </td>
                        <td className="inventory-num-cell inventory-total-cell">
                          {item.costPriceAgorot !== undefined ? (
                            <strong dir="ltr">{formatShekels(lineTotal)}</strong>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        {(canEdit || canDelete) && (
                          <td className="inventory-col-actions">
                            <div className="inventory-row-actions">
                              {canEdit && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openEditModal(item)}
                                  aria-label={`עריכת ${item.name}`}
                                >
                                  <Pencil size={14} aria-hidden /> עריכה
                                </Button>
                              )}
                              {canDelete && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="delete-button"
                                  aria-label={`מחיקת ${item.name}`}
                                  onClick={() => {
                                    setDeleteError("");
                                    setDeleteTarget(item);
                                  }}
                                >
                                  <Trash2 size={16} aria-hidden />
                                </Button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="inventory-summary-row">
                    <td colSpan={3}>
                      <strong>סה״כ ({filteredItems.length} פריטים)</strong>
                    </td>
                    <td>
                      <strong dir="ltr">{filteredSummary.units.toLocaleString("he-IL")} יח׳</strong>
                    </td>
                    <td className="inventory-num-cell">
                      <strong dir="ltr">{formatShekels(filteredSummary.valueAgorot)}</strong>
                    </td>
                    {(canEdit || canDelete) && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* MOBILE STRUCTURED CARDS (ZERO HORIZONTAL OVERFLOW) */}
            <div className="inventory-mobile-list" aria-label="רשימת מלאי למובייל">
              {filteredItems.map((item) => {
                const photoUrl = item.photo ? inventoryPhotoUrl(item.id, item.photo.id) : null;
                const lineTotal = inventoryItemTotalAgorot(item);
                return (
                  <article key={item.id} className="inventory-mobile-card">
                    <div className="inventory-mobile-top">
                      {photoUrl ? (
                        <button
                          type="button"
                          className="inventory-thumb-btn is-mobile"
                          aria-label={`הגדלת תמונה של ${item.name}`}
                          onClick={() => setLightbox({ url: photoUrl, name: item.name })}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photoUrl} alt={item.name} loading="lazy" />
                        </button>
                      ) : (
                        <span className="inventory-thumb-placeholder is-mobile" aria-hidden>
                          <Package size={22} />
                        </span>
                      )}
                      <div className="inventory-mobile-title-wrap">
                        <div className="inventory-mobile-title-row">
                          <strong>{item.name}</strong>
                          {stockBadge(item.quantity)}
                        </div>
                        <small className="muted">עודכן {formatDate(item.updatedAt, true)}</small>
                      </div>
                    </div>

                    <div className="inventory-mobile-metrics">
                      <div>
                        <span>מחיר עלות</span>
                        {item.costPriceAgorot !== undefined ? (
                          <strong dir="ltr">{formatShekels(item.costPriceAgorot)}</strong>
                        ) : (
                          <strong className="muted">—</strong>
                        )}
                      </div>
                      <div>
                        <span>שווי מלאי</span>
                        {item.costPriceAgorot !== undefined ? (
                          <strong dir="ltr">{formatShekels(lineTotal)}</strong>
                        ) : (
                          <strong className="muted">—</strong>
                        )}
                      </div>
                    </div>

                    <div className="inventory-mobile-qty-bar">
                      <span className="inventory-mobile-qty-label">כמות יחידות</span>
                      <InlineQuantityEditor
                        item={item}
                        canEdit={canEdit}
                        touch
                        saveState={qtySaveState[item.id]}
                        onCommit={(nextQty) => commitInlineQuantity(item, nextQty)}
                      />
                    </div>

                    {(canEdit || canDelete) && (
                      <div className="inventory-mobile-footer">
                        {canEdit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="inventory-mobile-edit-btn"
                            onClick={() => openEditModal(item)}
                          >
                            <Pencil size={14} aria-hidden /> עריכת פרטים
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="delete-button"
                            aria-label={`מחיקת ${item.name}`}
                            onClick={() => {
                              setDeleteError("");
                              setDeleteTarget(item);
                            }}
                          >
                            <Trash2 size={16} aria-hidden />
                          </Button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}

              <div className="inventory-mobile-summary">
                <span>
                  סה״כ {filteredItems.length} פריטים ·{" "}
                  <strong>{filteredSummary.units.toLocaleString("he-IL")} יח׳</strong>
                </span>
                <strong dir="ltr">{formatShekels(filteredSummary.valueAgorot)}</strong>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <span className="empty-icon">
              <Boxes size={24} strokeWidth={1.65} aria-hidden />
            </span>
            <strong>
              {liveItems.length > 0
                ? "לא נמצאו פריטים התואמים לסינון"
                : "עדיין אין פריטים במלאי"}
            </strong>
            <p className="muted">
              {liveItems.length > 0
                ? "נסו לשנות את מילות החיפוש או לנקות את הסינון."
                : "הוסיפו את הפריט הראשון עם מחיר עלות, כמות ותמונה."}
            </p>
            {canEdit && liveItems.length === 0 && (
              <Button type="button" onClick={openCreateModal}>
                <Plus size={17} aria-hidden /> פריט חדש
              </Button>
            )}
          </div>
        )}
      </section>

      {/* CREATE / EDIT ITEM MODAL */}
      <Modal
        open={modalOpen}
        onOpenChange={(next) => {
          if (!submitting) {
            setModalOpen(next);
            if (!next) clearPendingPhoto();
          }
        }}
        title={editingItem ? "עריכת פריט במלאי" : "פריט חדש במלאי"}
        description="הזינו שם פריט, מחיר עלות, כמות ותמונה (כולל צילום ישיר מהמובייל)."
      >
        <form className="dialog-form inventory-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span>שם פריט</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל: סוללה 48V 15Ah, צמיג 20×4.0, בקר MAX 2"
              maxLength={160}
              required
              autoFocus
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
              />
            </label>

            <div className="field">
              <label htmlFor="inventory-qty-input">כמות יחידות</label>
              <div className="quote-qty-control">
                <button
                  type="button"
                  className="qty-step-btn"
                  aria-label="הפחתת כמות"
                  onClick={() => setQuantity((q) => Math.max(0, q - 1))}
                >
                  <Minus size={16} />
                </button>
                <input
                  id="inventory-qty-input"
                  aria-label="כמות יחידות"
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={0}
                  max={1_000_000}
                  step={1}
                  value={quantity}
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
                  onClick={() => setQuantity((q) => q + 1)}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          </div>

          {/* MOBILE-FIRST PHOTO UPLOAD FIELD */}
          <div className="field">
            <span>תמונת פריט (לא חובה)</span>
            <div className="inventory-photo-uploader">
              <div className="inventory-photo-buttons">
                <div className="upload-option">
                  <input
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
                  <label className="button button-outline inventory-photo-btn" htmlFor={cameraInputId}>
                    <Camera size={17} aria-hidden />
                    <span>צילום מהמובייל</span>
                  </label>
                </div>

                <div className="upload-option">
                  <input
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
                  <label className="button button-outline inventory-photo-btn" htmlFor={galleryInputId}>
                    <ImagePlus size={17} aria-hidden />
                    <span>בחירה מהגלריה</span>
                  </label>
                </div>
              </div>

              <small className="muted" style={{ fontSize: "0.78rem" }}>
                תומך בצילום ישיר וב־HEIC מ־iPhone ו־Samsung · דחיסה אוטומטית (עד 20 מ״ב)
              </small>

              {photoProcessing && (
                <p className="muted" role="status" style={{ fontSize: "0.82rem" }}>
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
                      {pendingPhoto ? pendingPhoto.file.name : editingItem?.photo?.name || "תמונה שמורה"}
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

              {uploadProgress !== null && (
                <div className="upload-progress" role="status" aria-live="polite">
                  <span>מעלה תמונה…</span>
                  <progress value={uploadProgress} max={100} />
                  <span dir="ltr">{uploadProgress}%</span>
                </div>
              )}
            </div>
          </div>

          {draftTotalAgorot !== null && (
            <div className="inventory-draft-total">
              <span>שווי מלאי לפריט זה</span>
              <strong dir="ltr">{formatShekels(draftTotalAgorot)}</strong>
            </div>
          )}

          {formError && (
            <p role="alert" className="error-message">
              {formError}
            </p>
          )}

          <div className="dialog-actions">
            <Button type="submit" disabled={submitting || photoProcessing}>
              <Save size={16} aria-hidden />
              <span>
                {submitting
                  ? "שומר…"
                  : editingItem
                    ? "שמירת שינויים"
                    : "שמירת פריט חדש"}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => {
                clearPendingPhoto();
                setModalOpen(false);
              }}
            >
              ביטול
            </Button>
          </div>
        </form>
      </Modal>

      {/* PHOTO LIGHTBOX MODAL */}
      <Modal
        open={Boolean(lightbox)}
        onOpenChange={(next) => {
          if (!next) setLightbox(null);
        }}
        title={lightbox?.name ?? "תמונת פריט"}
        description="תצוגה מוגדלת של תמונת הפריט במלאי"
        className="photo-modal"
      >
        {lightbox && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="photo-full" src={lightbox.url} alt={lightbox.name} />
        )}
      </Modal>

      {/* PROTECTED DELETE DIALOG */}
      <DeletePasswordDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setDeleteTarget(null);
            setDeleteError("");
          }
        }}
        title="מחיקת פריט מהמלאי"
        description={
          deleteTarget
            ? `פעולה זו תמחק לצמיתות את "${deleteTarget.name}" מהמלאי.`
            : ""
        }
        action="מחיקה"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={async (deletePassword) => {
          if (!deleteTarget) return;
          const targetId = deleteTarget.id;
          setDeleteBusy(true);
          setDeleteError("");
          try {
            await requestJson(`/api/inventory/${targetId}`, "DELETE", { deletePassword });
            setDeletedIds((prev) => new Set(prev).add(targetId));
            setDeleteTarget(null);
            addToast({ title: "הפריט נמחק מהמלאי.", variant: "success" });
            startTransition(() => router.refresh());
          } catch (caught) {
            setDeleteError((caught as Error).message);
          } finally {
            setDeleteBusy(false);
          }
        }}
      />
    </div>
  );
}
