"use client";

import {
  AlertTriangle,
  Bike,
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Unlock,
  Upload,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ContributionResult } from "@/lib/assistant/contribute";
import { matchedAllGroups, normalizeText, tokenizeExpanded } from "@/lib/assistant/nlp";
import type { AiModelGuideOption } from "@/lib/assistant/tools";
import { ACCEPT_PHOTO_GALLERY, prepareClientImage } from "@/lib/client-photo";
import type { Device } from "@/lib/validation/models";

type SelectedUploadItem = {
  id: string;
  file: File;
  kind: "image" | "video" | "file";
  previewUrl?: string;
};

export function ContributeModal({
  open,
  onClose,
  endpoint,
  guides,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  endpoint: "/api/assistant/contribute" | "/api/ai/contribute";
  guides: AiModelGuideOption[];
  onSuccess: (result: ContributionResult) => void;
}) {
  const [category, setCategory] = useState<"faults" | "unlocks">("faults");
  const [device, setDevice] = useState<Device>("אופניים חשמליים");
  const [modelName, setModelName] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [faultCode, setFaultCode] = useState("");
  const [details, setDetails] = useState("");
  const [items, setItems] = useState<SelectedUploadItem[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  const modelSuggestions = useMemo(() => {
    const groups = tokenizeExpanded(modelName);
    const list = guides.filter((g) => {
      if (groups.length === 0) return true;
      return matchedAllGroups(groups, normalizeText(`${g.model} ${g.device}`));
    });
    return list.slice(0, 8);
  }, [guides, modelName]);

  function resetAll() {
    setItems((prev) => {
      for (const item of prev) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    setModelName("");
    setFaultCode("");
    setDetails("");
    setError("");
    setShowSuggestions(false);
  }

  function handleClose() {
    if (saving) return;
    resetAll();
    onClose();
  }

  async function handleImagePicked(event: ChangeEvent<HTMLInputElement>, fromCamera: boolean) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;

    setPreparing(true);
    setError("");
    const next: SelectedUploadItem[] = [];
    try {
      for (const file of picked) {
        const prepared = await prepareClientImage(file, fromCamera);
        if (!prepared) {
          setError(`לא הצלחנו לעבד את התמונה "${file.name}". נסה תמונה אחרת.`);
          continue;
        }
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file: prepared.file,
          kind: "image",
          previewUrl: URL.createObjectURL(prepared.file),
        });
      }
      if (next.length > 0) {
        setItems((prev) => [...prev, ...next].slice(0, 5));
      }
    } finally {
      setPreparing(false);
    }
  }

  function handleGeneralFilesPicked(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;

    setError("");
    const next: SelectedUploadItem[] = picked.map((file) => {
      const lower = (file.type || file.name).toLowerCase();
      const isVid = lower.startsWith("video/") || /\.(mp4|mov|webm|m4v|3gp)$/.test(lower);
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        kind: isVid ? "video" : "file",
      };
    });
    setItems((prev) => [...prev, ...next].slice(0, 5));
  }

  function removeItem(id: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanModel = modelName.trim();
    if (!cleanModel) {
      setError("חובה לבחור או לכתוב שם דגם (למשל MAX 6, S2, נוקס).");
      return;
    }
    if (items.length === 0 && !faultCode.trim() && !details.trim()) {
      setError("חובה לצרף תמונה / קובץ או לכתוב הוראות / קוד תקלה.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const formData = new FormData();
      formData.set(
        "payload",
        JSON.stringify({
          category,
          model: cleanModel,
          device,
          faultCode: category === "faults" ? faultCode.trim() : "",
          faultTitle: "",
          details: details.trim(),
        }),
      );
      for (const item of items) {
        formData.append("files", item.file, item.file.name || "upload");
      }

      const response = await fetch(endpoint, {
        method: "POST",
        body: formData,
      });
      const data = (await response.json().catch(() => ({}))) as ContributionResult & { error?: string };
      if (!response.ok) {
        setError(data.error || "שמירת המידע נכשלה. נסה שוב.");
        return;
      }

      resetAll();
      onClose();
      onSuccess(data);
    } catch {
      setError("שגיאת תקשורת מול השרת. בדוק חיבור לאינטרנט ונסה שוב.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="העלאת קודים, תמונה או קובץ למאגר הסוכן"
      dir="rtl"
      onClick={handleClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white text-[#111B21] shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#111B21] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DC2626] text-white">
              <Upload size={19} aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-extrabold leading-tight m-0">הוספת מידע חדש לסוכן</h2>
              <p className="text-xs text-white/80 m-0">
                העלה תמונת קודים, קובץ או פתיחת הגבלה — נשמר מיד במאגר
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            aria-label="סגירה"
            className="rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20 disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] grid gap-4">
          {/* Step 1: Category (Faults/Codes vs Unlock) */}
          <div className="grid gap-1.5">
            <span className="text-xs font-extrabold text-[#3B4A54]">
              1. מה אתה מעלה? (חובה)
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCategory("faults")}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 px-3 py-3 text-center transition ${
                  category === "faults"
                    ? "border-[#DC2626] bg-[#DC2626] text-white shadow-sm"
                    : "border-[#D1D7DB] bg-white text-[#111B21] hover:border-red-300"
                }`}
              >
                <AlertTriangle size={20} aria-hidden />
                <span className="text-sm font-extrabold">קוד תקלות / תקלה</span>
              </button>
              <button
                type="button"
                onClick={() => setCategory("unlocks")}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 px-3 py-3 text-center transition ${
                  category === "unlocks"
                    ? "border-[#008069] bg-[#008069] text-white shadow-sm"
                    : "border-[#D1D7DB] bg-white text-[#111B21] hover:border-[#00A884]"
                }`}
              >
                <Unlock size={20} aria-hidden />
                <span className="text-sm font-extrabold">פתיחת הגבלה</span>
              </button>
            </div>
          </div>

          {/* Step 2: Device Type + Model Name */}
          <div className="grid gap-2.5 rounded-2xl border border-[#E9EDEF] bg-[#F7F8FA] p-3">
            <span className="text-xs font-extrabold text-[#3B4A54]">
              2. על איזה כלי ודגם מדובר? (חובה)
            </span>

            <div className="grid grid-cols-2 gap-2">
              {(["אופניים חשמליים", "קורקינט חשמלי"] as const).map((dev) => (
                <button
                  key={dev}
                  type="button"
                  onClick={() => setDevice(dev)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs font-extrabold transition ${
                    device === dev
                      ? "border-[#111B21] bg-[#111B21] text-white"
                      : "border-[#D1D7DB] bg-white text-[#3B4A54] hover:border-slate-400"
                  }`}
                >
                  <Bike size={15} aria-hidden />
                  <span>{dev}</span>
                </button>
              ))}
            </div>

            <div className="relative">
              <input
                type="text"
                value={modelName}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 160)}
                onChange={(e) => {
                  setModelName(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="בחר או הקלד שם דגם… (למשל MAX 6, S2, נוקס)"
                maxLength={120}
                className="h-11 w-full rounded-xl border border-[#D1D7DB] bg-white px-3.5 text-[16px] font-semibold text-[#111B21] placeholder:font-normal placeholder:text-[#8696A0] focus:border-[#008069] focus:outline-none focus:ring-2 focus:ring-[#00A884]/25 sm:text-sm"
              />
              {showSuggestions && modelSuggestions.length > 0 && (
                <div className="absolute right-0 left-0 top-12 z-20 max-h-48 overflow-y-auto rounded-xl border border-[#D1D7DB] bg-white shadow-lg">
                  {modelSuggestions.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setModelName(g.model);
                        if (g.device === "אופניים חשמליים" || g.device === "קורקינט חשמלי") {
                          setDevice(g.device);
                        }
                        setShowSuggestions(false);
                      }}
                      className="flex w-full items-center justify-between border-b border-[#F0F2F5] px-3 py-2 text-right text-xs hover:bg-[#E7FCE3]/60 last:border-b-0"
                    >
                      <strong className="font-bold text-[#111B21]">
                        <bdi dir="ltr">{g.model}</bdi>
                      </strong>
                      <span className="text-[#667781]">{g.device}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Step 3: Photo / File Upload + Optional Notes */}
          <div className="grid gap-2.5">
            <span className="text-xs font-extrabold text-[#3B4A54]">
              3. צרף תמונה / קובץ / סרטון (או כתוב הוראות):
            </span>

            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(e) => void handleImagePicked(e, true)}
            />
            <input
              ref={galleryRef}
              type="file"
              accept={ACCEPT_PHOTO_GALLERY}
              multiple
              className="sr-only"
              onChange={(e) => void handleImagePicked(e, false)}
            />
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,video/mp4,video/quicktime,video/webm"
              multiple
              className="sr-only"
              onChange={handleGeneralFilesPicked}
            />

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={preparing || saving}
                onClick={() => cameraRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-2 py-3 text-xs font-bold text-[#111B21] transition hover:border-[#008069] hover:bg-[#E7FCE3]/40 disabled:opacity-50"
              >
                <Camera size={19} className="text-[#008069]" aria-hidden />
                <span>צלם תמונה</span>
              </button>
              <button
                type="button"
                disabled={preparing || saving}
                onClick={() => galleryRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-2 py-3 text-xs font-bold text-[#111B21] transition hover:border-[#008069] hover:bg-[#E7FCE3]/40 disabled:opacity-50"
              >
                <ImageIcon size={19} className="text-[#DC2626]" aria-hidden />
                <span>מהגלריה</span>
              </button>
              <button
                type="button"
                disabled={preparing || saving}
                onClick={() => fileRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-2 py-3 text-xs font-bold text-[#111B21] transition hover:border-[#008069] hover:bg-[#E7FCE3]/40 disabled:opacity-50"
              >
                <Paperclip size={19} className="text-slate-700" aria-hidden />
                <span>קובץ / וידאו</span>
              </button>
            </div>

            {preparing && (
              <p className="flex items-center gap-1.5 text-xs font-medium text-[#54656F] m-0">
                <Loader2 size={14} className="animate-spin" aria-hidden /> מעבד תמונה…
              </p>
            )}

            {items.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="relative flex items-center gap-2 rounded-xl border border-[#D1D7DB] bg-[#F7F8FA] p-1.5 pr-2.5"
                  >
                    {item.previewUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-12 w-12 rounded-lg object-cover"
                      />
                    ) : item.kind === "video" ? (
                      <Video size={20} className="text-[#008069]" aria-hidden />
                    ) : (
                      <FileText size={20} className="text-amber-700" aria-hidden />
                    )}
                    <span className="max-w-[120px] truncate text-xs font-semibold text-[#111B21]">
                      {item.file.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label="הסרת קובץ"
                      className="rounded-full bg-slate-800/80 p-1 text-white hover:bg-red-600"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {category === "faults" && (
              <input
                type="text"
                value={faultCode}
                onChange={(e) => setFaultCode(e.target.value)}
                dir="ltr"
                maxLength={32}
                placeholder="קוד תקלה (אופציונלי, למשל E07)"
                className="h-10 w-full rounded-xl border border-[#D1D7DB] bg-white px-3 text-[16px] text-[#111B21] placeholder:text-[#8696A0] focus:border-[#DC2626] focus:outline-none sm:text-sm"
              />
            )}

            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={2}
              maxLength={4000}
              placeholder={
                category === "faults"
                  ? "הסבר / פתרון (אופציונלי אם צירפת תמונת טבלת קודים)"
                  : "הוראות פתיחת ההגבלה שלב אחר שלב (אופציונלי אם צירפת סרטון/קובץ)"
              }
              className="w-full rounded-xl border border-[#D1D7DB] bg-white px-3 py-2 text-[16px] text-[#111B21] placeholder:text-[#8696A0] focus:border-[#008069] focus:outline-none sm:text-sm"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
            >
              <AlertTriangle size={15} className="shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving || preparing}
            className={`flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-extrabold text-white shadow-md transition disabled:opacity-50 ${
              category === "faults"
                ? "bg-[#DC2626] hover:bg-[#B91C1C]"
                : "bg-[#008069] hover:bg-[#006B58]"
            }`}
          >
            {saving ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden /> שומר במאגר…
              </>
            ) : (
              <>
                <CheckCircle2 size={18} aria-hidden /> שמור והוסף למאגר הסוכן
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
