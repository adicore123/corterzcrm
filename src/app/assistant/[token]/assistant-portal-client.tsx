"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  AlertTriangle,
  Bike,
  Bot,
  Check,
  CheckCheck,
  Copy,
  FileText,
  GitCompareArrows,
  Loader2,
  Lock,
  LogOut,
  Package,
  Paperclip,
  RotateCcw,
  Send,
  ShieldCheck,
  Unlock,
  Video,
  Wrench,
  X,
  ZoomIn,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ContributeModal } from "@/components/assistant/contribute-modal";
import { UnlockPickerModal } from "@/components/assistant/unlock-picker-modal";
import type { FollowUpsOutput } from "@/lib/assistant/local-engine";
import type {
  AssistantPhoto,
  CatalogModelSearchOutput,
  FaultGuideSearchOutput,
  InventorySearchOutput,
  ModelComparisonOutput,
  QuickModelOption,
  UnlockGuideOption,
} from "@/lib/assistant/tools";

const SEVERITY_LABELS: Record<string, { label: string; cls: string }> = {
  נפוצה: { label: "נפוצה", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  קריטית: { label: "קריטית", cls: "bg-red-50 text-red-700 border-red-200" },
  תחזוקה: { label: "תחזוקה", cls: "bg-teal-50 text-teal-800 border-teal-200" },
};

const STOCK_LABELS: Record<string, { label: string; cls: string }> = {
  in_stock: { label: "במלאי", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  low_stock: { label: "מלאי נמוך", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  out_of_stock: { label: "אזל מהמלאי", cls: "bg-red-50 text-red-700 border-red-200" },
};

// Subtle WhatsApp-style warm wallpaper pattern (inline SVG data URI — zero external requests)
const WHATSAPP_WALLPAPER_STYLE: React.CSSProperties = {
  backgroundColor: "#EFEAE2",
  backgroundImage: `url("data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%230b141a' stroke-opacity='0.045' stroke-width='1.2'%3E%3Ccircle cx='16' cy='16' r='5'/%3E%3Cpath d='M52 12l8 8-8 8-8-8z'/%3E%3Crect x='12' y='50' width='12' height='10' rx='3'/%3E%3Cpath d='M50 56c3-4 9-4 12 0'/%3E%3Ccircle cx='62' cy='46' r='2.5'/%3E%3C/g%3E%3C/svg%3E")`,
};

function formatTimeNow(): string {
  const now = new Date();
  return now.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
}

function MessageTimestamp({ isUser }: { isUser: boolean }) {
  const [label] = useState(formatTimeNow);
  return (
    <span className="inline-flex items-center gap-1 text-[10px] text-[#667781]">
      <span>{label}</span>
      {isUser && <CheckCheck size={14} className="text-[#53BDEB]" aria-hidden />}
    </span>
  );
}

function PhotoStrip({
  photos,
  onSelect,
}: {
  photos: AssistantPhoto[];
  onSelect: (photo: { url: string; name: string }) => void;
}) {
  if (!photos.length) return null;
  return (
    <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
      {photos.map((photo) => (
        <button
          key={photo.id}
          type="button"
          onClick={() => onSelect({ url: photo.url, name: photo.name })}
          className="group relative h-28 w-32 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-[#F0F2F5] focus:outline-none focus:ring-2 focus:ring-[#00A884]"
          title={`הגדלת תמונה: ${photo.name}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.url}
            alt={photo.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 p-1 text-white">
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
    <div className="mt-2 grid gap-2">
      {output.guides.map((guide) => {
        const videoAttachments = (guide.attachments ?? []).filter((a) => a.kind === "video");
        const fileAttachments = (guide.attachments ?? []).filter((a) => a.kind === "file");

        return (
          <div
            key={guide.id}
            className="rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#D9FDD3] text-[#008069]">
                  <Wrench size={14} aria-hidden />
                </span>
                <div>
                  <h4 className="text-[13px] font-bold text-[#111B21]">
                    <bdi dir="ltr">{guide.model}</bdi>
                  </h4>
                  <p className="text-[11px] text-[#667781]">{guide.device}</p>
                </div>
              </div>
              {guide.commonFaults.length > 0 && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#54656F] ring-1 ring-[#E9EDEF]">
                  {guide.commonFaults.length} תקלות במדריך
                </span>
              )}
            </div>

            {guide.summary && (
              <p className="mt-1.5 text-xs text-[#54656F]">{guide.summary}</p>
            )}

            {guide.photos.length > 0 && (
              <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-2">
                <p className="text-[11px] font-bold text-amber-900">
                  📷 טבלת קודי תקלה ותמונות הדגם (לחץ להגדלה)
                </p>
                <PhotoStrip photos={guide.photos} onSelect={onSelectPhoto} />
              </div>
            )}

            {guide.unlockInstructions && (
              <div className="mt-2.5 rounded-xl border border-[#00A884]/25 bg-[#E7FCE3]/70 p-2.5 text-xs text-[#111B21]">
                <p className="flex items-center gap-1.5 font-bold text-[#008069]">
                  <Unlock size={13} aria-hidden /> הוראות פתיחת הגבלה
                </p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{guide.unlockInstructions}</p>
              </div>
            )}

            {guide.notes && (
              <div className="mt-2 rounded-xl border border-[#E9EDEF] bg-white p-2.5 text-xs text-[#3B4A54]">
                <p className="font-semibold text-[#111B21]">הערות טכניות</p>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{guide.notes}</p>
              </div>
            )}

            {guide.commonFaults.length > 0 && (
              <div className="mt-2.5 grid gap-1.5">
                {guide.commonFaults.slice(0, 8).map((fault) => {
                  const sev = SEVERITY_LABELS[fault.severity] ?? SEVERITY_LABELS["נפוצה"];
                  return (
                    <div
                      key={fault.id}
                      className="rounded-xl border border-[#E9EDEF] bg-white p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {fault.code && (
                          <span className="rounded-md bg-[#008069] px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                            <bdi dir="ltr">{fault.code}</bdi>
                          </span>
                        )}
                        <span className="font-semibold text-[#111B21]">{fault.title}</span>
                        <span className={`mr-auto rounded-full border px-2 py-0.5 text-[10px] font-medium ${sev.cls}`}>
                          {sev.label}
                        </span>
                      </div>
                      {fault.symptoms && (
                        <p className="mt-1 text-[#54656F]">
                          <strong className="text-[#111B21]">סימפטומים:</strong> {fault.symptoms}
                        </p>
                      )}
                      {fault.solution && (
                        <p className="mt-1 text-[#111B21]">
                          <strong className="text-[#008069]">פתרון:</strong> {fault.solution}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {videoAttachments.length > 0 && (
              <div className="mt-2.5 grid gap-2">
                {videoAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="overflow-hidden rounded-xl border border-black/10 bg-black"
                  >
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={att.url}
                      className="max-h-60 w-full bg-black"
                    />
                    <div className="flex items-center justify-between bg-[#111B21] px-3 py-1.5 text-[11px] text-white/90">
                      <span className="truncate">{att.name}</span>
                      <a
                        href={`${att.url}?download=1`}
                        className="shrink-0 font-semibold text-[#25D366] hover:underline"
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
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#00A884]/30 bg-white px-3 py-1 text-xs font-medium text-[#008069] hover:bg-[#E7FCE3]"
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
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#00A884]/30 bg-white px-3 py-1 text-xs font-medium text-[#008069] hover:bg-[#E7FCE3]"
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
    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {output.items.slice(0, 10).map((item) => {
        const badge = STOCK_LABELS[item.status] ?? STOCK_LABELS.in_stock;
        return (
          <div
            key={item.id}
            className="flex items-center gap-2.5 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2"
          >
            {item.photoUrl ? (
              <button
                type="button"
                onClick={() => onSelectPhoto({ url: item.photoUrl!, name: item.name })}
                className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-black/10 bg-white"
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
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white text-[#8696A0] ring-1 ring-[#E9EDEF]">
                <Package size={20} aria-hidden />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-[#111B21]">{item.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-[#111B21] ring-1 ring-[#E9EDEF]">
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
    <div className="mt-2 grid gap-2">
      {output.models.slice(0, 4).map((model) => (
        <div
          key={model.id}
          className="rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#D9FDD3] text-[#008069]">
                <Bike size={14} aria-hidden />
              </span>
              <div>
                <h4 className="text-[13px] font-bold text-[#111B21]">
                  <bdi dir="ltr">{model.name}</bdi>
                </h4>
                <p className="text-[11px] text-[#667781]">{model.device}</p>
              </div>
            </div>
            {typeof model.msrp === "number" && (
              <span className="rounded-full bg-[#D9FDD3] px-2.5 py-0.5 text-xs font-bold text-[#008069]">
                ₪{model.msrp.toLocaleString("he-IL")}
              </span>
            )}
          </div>
          <PhotoStrip photos={model.photos} onSelect={onSelectPhoto} />
          {model.specs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {model.specs.slice(0, 6).map((spec, idx) => (
                <span
                  key={`${model.id}-spec-${idx}`}
                  className="rounded-lg bg-white px-2 py-1 text-[11px] text-[#3B4A54] ring-1 ring-[#E9EDEF]"
                >
                  <strong className="text-[#111B21]">{spec.label}:</strong> {spec.value}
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
    <div className="mt-2 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-3">
      <div className="flex items-center gap-1.5 text-xs font-bold text-[#008069]">
        <GitCompareArrows size={14} aria-hidden />
        <span>השוואת דגמים ראש-בראש</span>
      </div>
      {output.highlights.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {output.highlights.map((item) => (
            <span
              key={item}
              className="rounded-full bg-[#D9FDD3] px-2.5 py-0.5 text-[11px] font-semibold text-[#008069]"
            >
              {item}
            </span>
          ))}
        </div>
      )}
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {pair.map((model) => (
          <div
            key={model.id}
            className="rounded-xl border border-[#E9EDEF] bg-white p-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[13px] font-bold text-[#111B21]">
                <bdi dir="ltr">{model.name}</bdi>
              </h4>
              {typeof model.msrp === "number" && (
                <span className="rounded-full bg-[#D9FDD3] px-2 py-0.5 text-[11px] font-bold text-[#008069]">
                  ₪{model.msrp.toLocaleString("he-IL")}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#667781]">{model.device}</p>
            {model.photos[0] && (
              <button
                type="button"
                onClick={() => onSelectPhoto({ url: model.photos[0].url, name: model.name })}
                className="mt-2 block h-28 w-full overflow-hidden rounded-lg border border-black/10 bg-[#F0F2F5]"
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
            <div className="mt-2 grid gap-1 text-[11px] text-[#3B4A54]">
              {model.specs.slice(0, 5).map((spec, idx) => (
                <div key={`${model.id}-c-${idx}`} className="flex justify-between gap-2 border-b border-[#F0F2F5] py-1">
                  <span className="text-[#667781]">{spec.label}</span>
                  <span className="font-semibold text-[#111B21]">{spec.value}</span>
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
  unlockGuides = [],
}: {
  token: string;
  initialUnlocked: boolean;
  quickModels?: QuickModelOption[];
  unlockGuides?: UnlockGuideOption[];
}) {
  const router = useRouter();
  const [unlocked, setUnlocked] = useState(initialUnlocked);
  const [pin, setPin] = useState("");
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState("");
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const [unlockPickerOpen, setUnlockPickerOpen] = useState(false);
  const [contributeOpen, setContributeOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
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
      // ignore clipboard errors
    }
  }

  if (!unlocked) {
    return (
      <div
        dir="rtl"
        style={WHATSAPP_WALLPAPER_STYLE}
        className="relative flex min-h-[100dvh] flex-col items-center justify-center p-4 text-[#111B21]"
      >
        <div className="pointer-events-none fixed inset-x-0 top-0 h-44 bg-[#008069]" />

        <div className="relative z-10 w-full max-w-sm rounded-3xl bg-white p-6 shadow-xl ring-1 ring-black/5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#00A884] text-white shadow-md">
            <Lock size={28} aria-hidden />
          </div>
          <div className="mt-4 text-center">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E7FCE3] px-3 py-1 text-xs font-semibold text-[#008069]">
              <ShieldCheck size={13} aria-hidden /> צ׳אט סוכנים מאובטח · Cortez
            </span>
            <h1 className="mt-3 text-xl font-bold text-[#111B21]">סוכן Cortez AI</h1>
            <p className="mt-1 text-sm text-[#667781]">
              הזן קוד גישה לפתיחת הצ׳אט הטכני — תקלות, פתיחת הגבלה, מלאי ודגמים
            </p>
          </div>

          <form onSubmit={handlePinSubmit} className="mt-6 grid gap-3.5">
            <label className="grid gap-1.5 text-sm font-medium text-[#3B4A54]">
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
                className="h-12 w-full rounded-full border border-[#D1D7DB] bg-[#F0F2F5] px-4 text-center text-xl font-bold tracking-[0.35em] text-[#111B21] placeholder:tracking-widest placeholder:text-[#8696A0] focus:border-[#00A884] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#00A884]/25"
              />
            </label>

            {pinError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
              >
                <AlertTriangle size={15} className="shrink-0 text-red-500" aria-hidden />
                <span>{pinError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={pinLoading || !pin.trim()}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#00A884] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#008F72] disabled:cursor-not-allowed disabled:opacity-50"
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
    <div dir="rtl" className="flex h-[100dvh] w-full max-w-[100vw] flex-col overflow-x-hidden bg-[#EFEAE2] text-[#111B21]">
      {/* Authentic WhatsApp Deep Teal Header */}
      <header className="w-full min-w-0 shrink-0 shadow-sm">
        <div className="flex min-w-0 items-center justify-between gap-2 bg-[#008069] px-3 py-2.5 text-white sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[#075E54] shadow-xs ring-2 ring-white/25">
              <Bot size={21} aria-hidden />
              <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-[#25D366] ring-2 ring-[#008069]" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-bold leading-tight text-white m-0">סוכן Cortez AI</h1>
              <p className="truncate text-[12px] leading-tight text-white/85 m-0">
                {isBusy ? "מקליד…" : "מחובר · תקלות, מלאי ודגמים"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                clearError();
                setMessages([]);
              }}
              disabled={messages.length === 0 || isBusy}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs font-medium text-white/95 transition hover:bg-white/15 disabled:opacity-40"
              title="ניקוי שיחה"
            >
              <RotateCcw size={16} aria-hidden />
              <span className="hidden sm:inline">שיחה חדשה</span>
            </button>
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-xs font-medium text-white/95 transition hover:bg-white/15"
              title="נעילה ויציאה"
            >
              <LogOut size={16} aria-hidden />
              <span className="hidden sm:inline">נעילה</span>
            </button>
          </div>
        </div>

        {/* Compact Red Models Button in Header once chat has messages */}
        {unlockGuides.length > 0 && messages.length > 0 && (
          <div className="flex w-full min-w-0 items-center justify-between gap-2 border-b border-[#D1D7DB] bg-[#F0F2F5] px-3 py-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setUnlockPickerOpen(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#DC2626] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#B91C1C] disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              <Bike size={15} aria-hidden />
              <span>כל הדגמים · פתיחת הגבלה ותקלות ({unlockGuides.length})</span>
            </button>
          </div>
        )}
      </header>

      {/* WhatsApp Chat Wallpaper Area */}
      <main
        style={WHATSAPP_WALLPAPER_STYLE}
        className="flex-1 overflow-y-auto px-2.5 py-3 sm:px-4"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2.5">
          {/* WhatsApp Day Pill */}
          <div className="flex justify-center py-1">
            <span className="rounded-lg bg-white/95 px-3 py-1 text-[11px] font-medium text-[#54656F] shadow-[0_1px_1px_rgba(11,20,26,0.1)]">
              היום
            </span>
          </div>

          {uploadNotice && (
            <div className="flex justify-center">
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-[#E7FCE3] px-4 py-2 text-xs font-bold text-[#008069] shadow-xs">
                <Check size={15} className="shrink-0" aria-hidden />
                <span>{uploadNotice}</span>
                <button
                  type="button"
                  onClick={() => setUploadNotice(null)}
                  className="mr-1 rounded-full p-0.5 hover:bg-black/5"
                  aria-label="סגירת הודעה"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}

          {messages.length === 0 && unlockGuides.length > 0 && (
            <div className="flex flex-col items-center justify-center py-8 px-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setUnlockPickerOpen(true)}
                className="flex w-full max-w-md items-center justify-center gap-3 rounded-2xl bg-[#DC2626] px-5 py-4 text-base font-extrabold text-white shadow-lg ring-4 ring-red-600/15 transition hover:bg-[#B91C1C] active:scale-[0.98] disabled:opacity-50"
              >
                <Bike size={22} aria-hidden />
                <span>כל הדגמים · פתיחת הגבלה ותקלות ({unlockGuides.length})</span>
              </button>
            </div>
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
                  className={`relative min-w-0 break-words [overflow-wrap:anywhere] shadow-[0_1px_1px_rgba(11,20,26,0.13)] ${
                    isUser
                      ? "max-w-[85%] rounded-2xl rounded-tr-xs bg-[#D9FDD3] px-3.5 py-2 text-[14px] text-[#111B21] sm:max-w-[75%]"
                      : "w-full max-w-[94%] rounded-2xl rounded-tl-xs bg-white px-3.5 py-2.5 text-[14px] text-[#111B21] sm:max-w-[88%]"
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
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-[#F0F2F5] px-3 py-1 text-xs font-medium text-[#54656F]"
                          >
                            <Loader2 size={12} className="animate-spin text-[#00A884]" aria-hidden />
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
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-[#F0F2F5] px-3 py-1 text-xs font-medium text-[#54656F]"
                          >
                            <Loader2 size={12} className="animate-spin text-[#00A884]" aria-hidden />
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
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-[#F0F2F5] px-3 py-1 text-xs font-medium text-[#54656F]"
                          >
                            <Loader2 size={12} className="animate-spin text-[#00A884]" aria-hidden />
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
                            className="my-1 inline-flex items-center gap-1.5 rounded-full bg-[#F0F2F5] px-3 py-1 text-xs font-medium text-[#54656F]"
                          >
                            <Loader2 size={12} className="animate-spin text-[#00A884]" aria-hidden />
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
                        <div key={key} className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#F0F2F5] pt-2">
                          {followUps.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              disabled={isBusy}
                              onClick={() => submitQuestion(prompt)}
                              className="rounded-full border border-[#00A884]/30 bg-[#E7FCE3]/70 px-3 py-1 text-[11px] font-medium text-[#008069] transition hover:bg-[#D9FDD3] disabled:opacity-50"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  })}

                  {/* WhatsApp Timestamp + Double Blue Check / Copy Button */}
                  <div className="mt-1 flex items-center justify-between gap-3">
                    {!isUser && plainText ? (
                      <button
                        type="button"
                        onClick={() => copyAnswer(message.id, plainText)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#667781] transition hover:bg-[#F0F2F5] hover:text-[#111B21]"
                      >
                        {copiedId === message.id ? (
                          <>
                            <Check size={12} className="text-[#00A884]" aria-hidden /> הועתק
                          </>
                        ) : (
                          <>
                            <Copy size={11} aria-hidden /> העתקה
                          </>
                        )}
                      </button>
                    ) : (
                      <span />
                    )}

                    <MessageTimestamp isUser={isUser} />
                  </div>
                </div>
              </div>
            );
          })}

          {/* WhatsApp Typing Indicator Bubble */}
          {isBusy && messages[messages.length - 1]?.role === "user" && (
            <div className="flex justify-end">
              <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-xs bg-white px-4 py-3 shadow-[0_1px_1px_rgba(11,20,26,0.13)]">
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#8696A0] [animation-delay:-0.2s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#8696A0] [animation-delay:-0.1s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#8696A0]" />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 shadow-xs"
            >
              <AlertTriangle size={15} className="shrink-0" aria-hidden />
              <span>אירעה שגיאה בעיבוד השאלה. נסה שוב בעוד רגע.</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* Authentic WhatsApp Bottom Input Bar */}
      <footer className="w-full min-w-0 shrink-0 bg-[#F0F2F5] px-2.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-2"
        >
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setContributeOpen(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[#54656F] shadow-[0_1px_1px_rgba(11,20,26,0.1)] transition hover:bg-[#E7FCE3] hover:text-[#008069] disabled:opacity-45"
            aria-label="העלאת תמונת קודים או קובץ למאגר"
            title="הוסף תמונת קודים / קובץ / פתיחת הגבלה"
          >
            <Paperclip size={19} />
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="הקלד הודעה…"
            maxLength={500}
            className="h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-[16px] text-[#111B21] shadow-[0_1px_1px_rgba(11,20,26,0.08)] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#00A884]/35 sm:text-sm"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00A884] text-white shadow-sm transition hover:bg-[#008F72] disabled:cursor-not-allowed disabled:opacity-45"
            aria-label="שליחת הודעה"
          >
            {isBusy ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Send size={18} className="-scale-x-100" />
            )}
          </button>
        </form>
      </footer>

      {/* Dedicated Models Picker Modal (Unlock + Common Faults & Codes) */}
      <UnlockPickerModal
        open={unlockPickerOpen}
        onClose={() => setUnlockPickerOpen(false)}
        guides={unlockGuides}
        onSelectPrompt={(prompt) => submitQuestion(prompt)}
      />

      {/* Guided Upload Modal for Adding Error-Code Photos / Files / Unlocks */}
      <ContributeModal
        open={contributeOpen}
        onClose={() => setContributeOpen(false)}
        endpoint="/api/assistant/contribute"
        guides={unlockGuides}
        onSuccess={(res) => {
          const kindLabel = res.category === "faults" ? "תקלות וקודים" : "פתיחת הגבלה";
          setUploadNotice(`נשמר בהצלחה במאגר (${kindLabel}) עבור ${res.model} (${res.device})!`);
          router.refresh();
          submitQuestion(
            res.category === "unlocks"
              ? `איך פותחים הגבלה ב-${res.model}?`
              : `מה התקלות הנפוצות וקודי השגיאה של ${res.model}?`,
          );
        }}
      />

      {/* Photo Lightbox */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.name}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/92 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3"
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-3 left-0 rounded-full bg-white/95 p-2 text-[#111B21] shadow-lg hover:bg-white"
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
            <p className="rounded-full bg-black/75 px-4 py-1.5 text-xs font-medium text-white">
              {lightbox.name}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
