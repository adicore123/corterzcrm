"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  AlertTriangle,
  Bike,
  Bot,
  Check,
  Copy,
  FileText,
  GitCompareArrows,
  Loader2,
  Lock,
  LogOut,
  Package,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Unlock,
  Video,
  Wrench,
  X,
  ZoomIn,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FollowUpsOutput } from "@/lib/assistant/local-engine";
import type {
  AssistantPhoto,
  CatalogModelSearchOutput,
  FaultGuideSearchOutput,
  InventorySearchOutput,
  ModelComparisonOutput,
  QuickModelOption,
} from "@/lib/assistant/tools";

const QUICK_PROMPTS = [
  "איך פותחים הגבלה במקס 6?",
  "מה קודי התקלה הנפוצים במאגר?",
  "מה אזל או במלאי נמוך כרגע?",
  "תשווה בין מקס 6 לסופרה 4",
  "אופניים מומלצים עד 5500 ש״ח",
];

const SEVERITY_LABELS: Record<string, { label: string; cls: string }> = {
  נפוצה: { label: "נפוצה", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  קריטית: { label: "קריטית", cls: "bg-red-50 text-red-700 border-red-200" },
  תחזוקה: { label: "תחזוקה", cls: "bg-sky-50 text-sky-800 border-sky-200" },
};

const STOCK_LABELS: Record<string, { label: string; cls: string }> = {
  in_stock: { label: "במלאי", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  low_stock: { label: "מלאי נמוך", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  out_of_stock: { label: "אזל מהמלאי", cls: "bg-red-50 text-red-700 border-red-200" },
};

function PhotoStrip({
  photos,
  onSelect,
}: {
  photos: AssistantPhoto[];
  onSelect: (photo: { url: string; name: string }) => void;
}) {
  if (!photos.length) return null;
  return (
    <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
      {photos.map((photo) => (
        <button
          key={photo.id}
          type="button"
          onClick={() => onSelect({ url: photo.url, name: photo.name })}
          className="group relative h-24 w-28 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          title={`הגדלת תמונה: ${photo.name}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.url}
            alt={photo.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
          <span className="absolute bottom-1 left-1 rounded-full bg-slate-900/70 p-1 text-white opacity-90">
            <ZoomIn size={12} aria-hidden />
          </span>
        </button>
      ))}
    </div>
  );
}

function FaultCards({
  output,
  onSelectPhoto,
}: {
  output: FaultGuideSearchOutput;
  onSelectPhoto: (photo: { url: string; name: string }) => void;
}) {
  if (!output.guides.length) return null;
  return (
    <div className="mt-2.5 grid gap-2.5">
      {output.guides.map((guide) => {
        const videoAttachments = (guide.attachments ?? []).filter((a) => a.kind === "video");
        const fileAttachments = (guide.attachments ?? []).filter((a) => a.kind === "file");

        return (
          <div
            key={guide.id}
            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <Wrench size={15} aria-hidden />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    <bdi dir="ltr">{guide.model}</bdi>
                  </h4>
                  <p className="text-xs text-slate-500">{guide.device}</p>
                </div>
              </div>
              {guide.commonFaults.length > 0 && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {guide.commonFaults.length} תקלות במדריך
                </span>
              )}
            </div>

            {guide.summary && (
              <p className="mt-2 text-xs text-slate-600">{guide.summary}</p>
            )}

            <PhotoStrip photos={guide.photos} onSelect={onSelectPhoto} />

            {guide.unlockInstructions && (
              <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-slate-800">
                <p className="flex items-center gap-1.5 font-bold text-sky-900">
                  <Unlock size={13} aria-hidden /> הוראות פתיחת הגבלה
                </p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{guide.unlockInstructions}</p>
              </div>
            )}

            {guide.notes && (
              <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
                <p className="font-semibold text-slate-800">הערות טכניות</p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{guide.notes}</p>
              </div>
            )}

            {guide.commonFaults.length > 0 && (
              <div className="mt-3 grid gap-2">
                {guide.commonFaults.slice(0, 8).map((fault) => {
                  const sev = SEVERITY_LABELS[fault.severity] ?? SEVERITY_LABELS["נפוצה"];
                  return (
                    <div
                      key={fault.id}
                      className="rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {fault.code && (
                          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                            <bdi dir="ltr">{fault.code}</bdi>
                          </span>
                        )}
                        <span className="font-semibold text-slate-900">{fault.title}</span>
                        <span className={`mr-auto rounded-full border px-2 py-0.5 text-[10px] font-medium ${sev.cls}`}>
                          {sev.label}
                        </span>
                      </div>
                      {fault.symptoms && (
                        <p className="mt-1 text-slate-600">
                          <strong className="text-slate-700">סימפטומים:</strong> {fault.symptoms}
                        </p>
                      )}
                      {fault.solution && (
                        <p className="mt-1 text-slate-700">
                          <strong className="text-emerald-700">פתרון:</strong> {fault.solution}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {videoAttachments.length > 0 && (
              <div className="mt-3 grid gap-2">
                {videoAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950"
                  >
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={att.url}
                      className="max-h-60 w-full bg-black"
                    />
                    <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-slate-200">
                      <span className="truncate">{att.name}</span>
                      <a
                        href={`${att.url}?download=1`}
                        className="shrink-0 font-semibold text-sky-400 hover:underline"
                      >
                        הורדה
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(fileAttachments.length > 0 || guide.videoLinks.length > 0) && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {fileAttachments.map((att) => (
                  <a
                    key={att.id}
                    href={`${att.url}?download=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                  >
                    <FileText size={13} aria-hidden />
                    {att.name}
                  </a>
                ))}
                {guide.videoLinks.map((vid) => (
                  <a
                    key={vid.id}
                    href={vid.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100"
                  >
                    <Video size={13} aria-hidden />
                    {vid.title}
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function InventoryCards({
  output,
  onSelectPhoto,
}: {
  output: InventorySearchOutput;
  onSelectPhoto: (photo: { url: string; name: string }) => void;
}) {
  if (!output.items.length) return null;
  return (
    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {output.items.slice(0, 10).map((item) => {
        const badge = STOCK_LABELS[item.status] ?? STOCK_LABELS.in_stock;
        return (
          <div
            key={item.id}
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs"
          >
            {item.photoUrl ? (
              <button
                type="button"
                onClick={() => onSelectPhoto({ url: item.photoUrl!, name: item.name })}
                className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                title={`הגדלת תמונה: ${item.name}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.photoUrl}
                  alt={item.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                />
              </button>
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                <Package size={22} aria-hidden />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">{item.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                  {item.quantity} יח׳
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ModelCards({
  output,
  onSelectPhoto,
}: {
  output: CatalogModelSearchOutput;
  onSelectPhoto: (photo: { url: string; name: string }) => void;
}) {
  if (!output.models.length) return null;
  return (
    <div className="mt-2.5 grid gap-2.5">
      {output.models.slice(0, 4).map((model) => (
        <div
          key={model.id}
          className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                <Bike size={15} aria-hidden />
              </span>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  <bdi dir="ltr">{model.name}</bdi>
                </h4>
                <p className="text-xs text-slate-500">{model.device}</p>
              </div>
            </div>
            {typeof model.msrp === "number" && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                ₪{model.msrp.toLocaleString("he-IL")}
              </span>
            )}
          </div>
          <PhotoStrip photos={model.photos} onSelect={onSelectPhoto} />
          {model.specs.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {model.specs.slice(0, 6).map((spec, idx) => (
                <span
                  key={`${model.id}-spec-${idx}`}
                  className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-700"
                >
                  <strong>{spec.label}:</strong> {spec.value}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ComparisonCard({
  output,
  onSelectPhoto,
}: {
  output: ModelComparisonOutput;
  onSelectPhoto: (photo: { url: string; name: string }) => void;
}) {
  if (!output.left || !output.right) return null;
  const pair = [output.left, output.right];
  return (
    <div className="mt-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
        <GitCompareArrows size={15} className="text-sky-600" aria-hidden />
        <span>השוואת דגמים ראש-בראש</span>
      </div>
      {output.highlights.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {output.highlights.map((item) => (
            <span
              key={item}
              className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
            >
              {item}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pair.map((model) => (
          <div
            key={model.id}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                <bdi dir="ltr">{model.name}</bdi>
              </h4>
              {typeof model.msrp === "number" && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                  ₪{model.msrp.toLocaleString("he-IL")}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">{model.device}</p>
            {model.photos[0] && (
              <button
                type="button"
                onClick={() => onSelectPhoto({ url: model.photos[0].url, name: model.name })}
                className="mt-2 block h-28 w-full overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={model.photos[0].url}
                  alt={model.name}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
            )}
            <div className="mt-2 grid gap-1 text-[11px] text-slate-700">
              {model.specs.slice(0, 5).map((spec, idx) => (
                <div key={`${model.id}-c-${idx}`} className="flex justify-between gap-2 border-b border-slate-200/70 py-1">
                  <span className="text-slate-500">{spec.label}</span>
                  <span className="font-semibold text-slate-900">{spec.value}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AssistantPortalClient({
  token,
  initialUnlocked,
  quickModels = [],
}: {
  token: string;
  initialUnlocked: boolean;
  quickModels?: QuickModelOption[];
}) {
  const router = useRouter();
  const [unlocked, setUnlocked] = useState(initialUnlocked);
  const [pin, setPin] = useState("");
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState("");
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const transport = useMemo(
    () => new DefaultChatTransport({ api: "/api/assistant/chat" }),
    [],
  );

  const { messages, sendMessage, setMessages, status, error, clearError } = useChat({
    transport,
    onError: (err) => {
      if (err.message.includes("401") || err.message.includes("קוד הגישה")) {
        setUnlocked(false);
        setPinError("פג תוקף החיבור או שהסיסמה שונתה. יש להזין קוד גישה מחדש.");
      }
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  async function handlePinSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!pin.trim() || pinLoading) return;
    setPinLoading(true);
    setPinError("");
    try {
      const response = await fetch("/api/assistant/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, pin: pin.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setPinError(data.error || "קוד הגישה שגוי.");
        return;
      }
      setPin("");
      setUnlocked(true);
      router.refresh();
    } catch {
      setPinError("שגיאת תקשורת מול השרת. נסה שוב.");
    } finally {
      setPinLoading(false);
    }
  }

  async function handleLock() {
    await fetch("/api/assistant/auth", { method: "DELETE" }).catch(() => undefined);
    setMessages([]);
    setUnlocked(false);
    setPin("");
    setPinError("");
  }

  function submitQuestion(text: string) {
    const clean = text.trim();
    if (!clean || isBusy) return;
    clearError();
    sendMessage({ text: clean });
    setInput("");
  }

  async function copyAnswer(messageId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(messageId);
      window.setTimeout(() => setCopiedId((prev) => (prev === messageId ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors on restricted contexts
    }
  }

  if (!unlocked) {
    return (
      <div
        dir="rtl"
        className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 p-4 text-slate-100"
      >
        <div className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl backdrop-blur">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-400/30">
            <Lock size={26} aria-hidden />
          </div>
          <div className="mt-4 text-center">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-3 py-1 text-xs font-medium text-sky-300">
              <ShieldCheck size={13} aria-hidden /> גישה מאובטחת · Cortez AI
            </span>
            <h1 className="mt-3 text-xl font-bold text-white">סוכן חכם לצוות ולסוכנים</h1>
            <p className="mt-1 text-sm text-slate-400">
              הזן את קוד הגישה לצפייה בתקלות נפוצות, הוראות פתיחת הגבלה, מלאי ודגמים
            </p>
          </div>

          <form onSubmit={handlePinSubmit} className="mt-6 grid gap-3.5">
            <label className="grid gap-1.5 text-sm font-medium text-slate-200">
              <span>קוד גישה (PIN)</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                dir="ltr"
                maxLength={32}
                placeholder="••••"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="h-12 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 text-center text-xl font-bold tracking-[0.35em] text-white placeholder:tracking-widest placeholder:text-slate-600 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
            </label>

            {pinError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs font-medium text-red-200"
              >
                <AlertTriangle size={15} className="shrink-0 text-red-400" aria-hidden />
                <span>{pinError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={pinLoading || !pin.trim()}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pinLoading ? (
                <>
                  <Loader2 size={16} className="animate-spin" aria-hidden /> מאמת קוד…
                </>
              ) : (
                "כניסה לצ׳אט"
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className="flex h-[100dvh] flex-col bg-slate-50 text-slate-900">
      <header className="shrink-0 border-b border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-sky-400">
              <Bot size={20} aria-hidden />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-slate-900 sm:text-base">סוכן חכם Cortez AI</h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> מחובר
                </span>
              </div>
              <p className="text-xs text-slate-500">תקלות · פתיחת הגבלה · מלאי · השוואת דגמים</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                clearError();
                setMessages([]);
              }}
              disabled={messages.length === 0 || isBusy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              title="שיחה חדשה"
            >
              <RotateCcw size={14} aria-hidden />
              <span className="hidden sm:inline">שיחה חדשה</span>
            </button>
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-700"
              title="נעילה ויציאה"
            >
              <LogOut size={14} aria-hidden />
              <span>נעילה</span>
            </button>
          </div>
        </div>

        {quickModels.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 bg-slate-50/80 px-3 py-2">
            <span className="shrink-0 text-[11px] font-semibold text-slate-500">דגמים:</span>
            {quickModels.slice(0, 16).map((model) => (
              <button
                key={model.name}
                type="button"
                disabled={isBusy}
                onClick={() =>
                  submitQuestion(
                    model.hasFaultGuide
                      ? `מדריך תקלות ופתיחת הגבלה של ${model.name}`
                      : `מפרט ומחיר של ${model.name}`,
                  )
                }
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-900 disabled:opacity-50"
              >
                {model.hasUnlock ? (
                  <Unlock size={11} className="text-sky-600" aria-hidden />
                ) : model.hasFaultGuide ? (
                  <Wrench size={11} className="text-amber-600" aria-hidden />
                ) : null}
                <bdi dir="ltr">{model.name}</bdi>
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-3 py-4 sm:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          {messages.length === 0 && (
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2 text-sky-700">
                <Sparkles size={18} aria-hidden />
                <h2 className="text-base font-bold text-slate-900">הסוכן החכם לשירות הצוות</h2>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                אפשר לשאול בעברית חופשית על קודי תקלה, הוראות פתיחת הגבלה, חלקי חילוף במלאי, השוואת דגמים והמלצות לפי תקציב — כולל תמונות, סרטונים וקבצי הדרכה ישירות מהמאגר.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => submitQuestion(prompt)}
                    className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-right text-xs font-medium text-slate-800 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-900"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </section>
          )}

          {messages.map((message, messageIdx) => {
            const isUser = message.role === "user";
            const isLastAssistant = !isUser && messageIdx === messages.length - 1;
            const plainText = message.parts
              .filter((p): p is { type: "text"; text: string } => p.type === "text")
              .map((p) => p.text)
              .join("\n")
              .trim();

            return (
              <div
                key={message.id}
                className={`flex ${isUser ? "justify-start" : "justify-end"}`}
              >
                <div
                  className={`max-w-[94%] sm:max-w-[88%] ${
                    isUser
                      ? "rounded-3xl rounded-tr-md bg-slate-900 px-4 py-3 text-sm text-white shadow-xs"
                      : "w-full rounded-3xl rounded-tl-md border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-800 shadow-xs"
                  }`}
                >
                  {message.parts.map((part, idx) => {
                    const key = `${message.id}-${idx}`;
                    if (part.type === "text") {
                      return (
                        <div key={key} className="whitespace-pre-wrap leading-relaxed">
                          {part.text}
                        </div>
                      );
                    }
                    if (part.type === "tool-searchFaultGuides") {
                      if (part.state !== "output-available") {
                        return (
                          <div
                            key={key}
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800"
                          >
                            <Loader2 size={12} className="animate-spin" aria-hidden />
                            מחפש במאגר התקלות…
                          </div>
                        );
                      }
                      return (
                        <FaultCards
                          key={key}
                          output={part.output as FaultGuideSearchOutput}
                          onSelectPhoto={setLightbox}
                        />
                      );
                    }
                    if (part.type === "tool-searchInventoryStock") {
                      if (part.state !== "output-available") {
                        return (
                          <div
                            key={key}
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800"
                          >
                            <Loader2 size={12} className="animate-spin" aria-hidden />
                            בודק זמינות במלאי…
                          </div>
                        );
                      }
                      return (
                        <InventoryCards
                          key={key}
                          output={part.output as InventorySearchOutput}
                          onSelectPhoto={setLightbox}
                        />
                      );
                    }
                    if (part.type === "tool-searchCatalogModels") {
                      if (part.state !== "output-available") {
                        return (
                          <div
                            key={key}
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800"
                          >
                            <Loader2 size={12} className="animate-spin" aria-hidden />
                            מחפש בקטלוג הדגמים…
                          </div>
                        );
                      }
                      return (
                        <ModelCards
                          key={key}
                          output={part.output as CatalogModelSearchOutput}
                          onSelectPhoto={setLightbox}
                        />
                      );
                    }
                    if (part.type === "tool-compareCatalogModels") {
                      if (part.state !== "output-available") {
                        return (
                          <div
                            key={key}
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800"
                          >
                            <Loader2 size={12} className="animate-spin" aria-hidden />
                            משווה בין הדגמים…
                          </div>
                        );
                      }
                      return (
                        <ComparisonCard
                          key={key}
                          output={part.output as ModelComparisonOutput}
                          onSelectPhoto={setLightbox}
                        />
                      );
                    }
                    if (part.type === "tool-suggestFollowUps" && part.state === "output-available" && isLastAssistant) {
                      const followUps = (part.output as FollowUpsOutput)?.prompts ?? [];
                      if (!followUps.length) return null;
                      return (
                        <div key={key} className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                          {followUps.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              disabled={isBusy}
                              onClick={() => submitQuestion(prompt)}
                              className="rounded-full border border-sky-200 bg-sky-50/70 px-3 py-1 text-[11px] font-medium text-sky-900 transition hover:bg-sky-100 disabled:opacity-50"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  })}

                  {!isUser && plainText && (
                    <div className="mt-2.5 flex justify-end border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        onClick={() => copyAnswer(message.id, plainText)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                      >
                        {copiedId === message.id ? (
                          <>
                            <Check size={12} className="text-emerald-600" aria-hidden /> הועתק לוואטסאפ
                          </>
                        ) : (
                          <>
                            <Copy size={12} aria-hidden /> העתקת תשובה
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isBusy && messages[messages.length - 1]?.role === "user" && (
            <div className="flex justify-end">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-600 shadow-xs">
                <Loader2 size={14} className="animate-spin text-sky-600" aria-hidden />
                בודק את המידע במאגר…
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
            >
              <AlertTriangle size={15} className="shrink-0" aria-hidden />
              <span>אירעה שגיאה בעיבוד השאלה. נסה שוב בעוד רגע.</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      <footer className="shrink-0 border-t border-slate-200 bg-white px-3 py-3 sm:px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="mx-auto flex w-full max-w-3xl items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="שאל על תקלה, פתיחת הגבלה, מלאי או השוואת דגמים…"
            maxLength={500}
            className="h-12 flex-1 rounded-2xl border border-slate-300 bg-slate-50 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="שליחת הודעה"
          >
            {isBusy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          </button>
        </form>
      </footer>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.name}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3"
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-3 left-0 rounded-full bg-white/95 p-2 text-slate-900 shadow-lg hover:bg-white"
              aria-label="סגירת תמונה"
            >
              <X size={18} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightbox.url}
              alt={lightbox.name}
              className="max-h-[80dvh] max-w-full rounded-2xl object-contain shadow-2xl"
            />
            <p className="rounded-full bg-slate-900/80 px-4 py-1.5 text-xs font-medium text-slate-100">
              {lightbox.name}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
