"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  AlertTriangle,
  Bike,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  GitCompareArrows,
  Loader2,
  MessageCircle,
  Package,
  Paperclip,
  Phone,
  RotateCcw,
  Send,
  ShieldCheck,
  Unlock,
  UserRound,
  Wrench,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ContributeModal } from "@/components/assistant/contribute-modal";
import { UnlockPickerModal } from "@/components/assistant/unlock-picker-modal";
import type {
  CrmAiActionProposal,
  CrmAiActionResult,
  CustomersAiOutput,
  ExecutiveBriefOutput,
  OrdersAiOutput,
  RepairsAiOutput,
} from "@/lib/assistant/crm-actions";
import type { FollowUpsOutput } from "@/lib/assistant/local-engine";
import type {
  CatalogModelSearchOutput,
  FaultGuideSearchOutput,
  InventorySearchOutput,
  ModelComparisonOutput,
  QuickModelOption,
  UnlockGuideOption,
} from "@/lib/assistant/tools";
import { requestJson } from "@/lib/client-api";
import { roleLabel } from "@/lib/presentation";
import type { Role } from "@/lib/validation/models";

const WHATSAPP_WALLPAPER_STYLE: React.CSSProperties = {
  backgroundColor: "#EFEAE2",
  backgroundImage: `url("data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%230b141a' stroke-opacity='0.045' stroke-width='1.2'%3E%3Ccircle cx='16' cy='16' r='5'/%3E%3Cpath d='M52 12l8 8-8 8-8-8z'/%3E%3Crect x='12' y='50' width='12' height='10' rx='3'/%3E%3Cpath d='M50 56c3-4 9-4 12 0'/%3E%3Ccircle cx='62' cy='46' r='2.5'/%3E%3C/g%3E%3C/svg%3E")`,
};

function formatTimeNow(): string {
  return new Date().toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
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

function ActionProposalCard({ proposal }: { proposal: CrmAiActionProposal }) {
  const [state, setState] = useState<"idle" | "running" | "done" | "cancelled" | "error">("idle");
  const [result, setResult] = useState<CrmAiActionResult | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  async function confirm() {
    if (state === "running" || state === "done") return;
    setState("running");
    setErrorMsg("");
    try {
      const res = await requestJson<CrmAiActionResult>("/api/ai/execute", "POST", {
        action: proposal.action,
        payload: proposal.payload,
      });
      setResult(res);
      setState("done");
    } catch (err) {
      setErrorMsg((err as Error).message || "הפעולה נכשלה.");
      setState("error");
    }
  }

  return (
    <div className="mt-2 rounded-2xl border-2 border-[#00A884]/40 bg-[#F7F8FA] p-3.5 shadow-xs">
      <div className="flex items-center gap-2 text-xs font-bold text-[#008069]">
        <ClipboardCheck size={15} aria-hidden />
        <span>{proposal.title}</span>
      </div>
      <ul className="mt-2 grid gap-1 list-none p-0 m-0 text-xs text-[#111B21]">
        {proposal.summaryLines.map((line, idx) => (
          <li key={idx} className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-[#E9EDEF]">
            {line}
          </li>
        ))}
      </ul>

      {state === "done" && result && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-[#E7FCE3] p-2.5 text-xs text-[#008069]">
          <p className="flex items-center gap-1.5 font-bold m-0">
            <CheckCircle2 size={15} aria-hidden /> {result.message}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {result.whatsappUrl && (
              <a
                href={result.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#00A884] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#008F72]"
              >
                <MessageCircle size={14} aria-hidden /> שליחה למורן בוואטסאפ
              </a>
            )}
            {result.linkHref && (
              <Link
                href={result.linkHref}
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[#111B21] ring-1 ring-[#D1D7DB] hover:bg-slate-50"
              >
                <ExternalLink size={13} aria-hidden /> {result.linkLabel ?? "צפייה ברשומה"}
              </Link>
            )}
          </div>
        </div>
      )}

      {state === "cancelled" && (
        <p className="mt-2.5 text-xs font-medium text-[#667781] m-0">הפעולה בוטלה.</p>
      )}

      {state === "error" && (
        <p role="alert" className="mt-2.5 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700 m-0">
          {errorMsg}
        </p>
      )}

      {(state === "idle" || state === "running" || state === "error") && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={state === "running"}
            onClick={() => void confirm()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#00A884] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#008F72] disabled:opacity-50"
          >
            {state === "running" ? (
              <>
                <Loader2 size={13} className="animate-spin" aria-hidden /> מבצע…
              </>
            ) : (
              <>
                <Check size={14} aria-hidden /> אישור וביצוע
              </>
            )}
          </button>
          <button
            type="button"
            disabled={state === "running"}
            onClick={() => setState("cancelled")}
            className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-[#54656F] ring-1 ring-[#D1D7DB] hover:bg-slate-50 disabled:opacity-50"
          >
            <XCircle size={14} aria-hidden /> ביטול
          </button>
        </div>
      )}
    </div>
  );
}

export function CrmAiClient({
  userName,
  userRole,
  unlockGuides = [],
}: {
  userName: string;
  userRole: Role;
  quickModels?: QuickModelOption[];
  unlockGuides?: UnlockGuideOption[];
}) {
  const router = useRouter();
  const isStaff = userRole === "admin" || userRole === "employee";
  const [input, setInput] = useState("");
  const [unlockPickerOpen, setUnlockPickerOpen] = useState(false);
  const [contributeOpen, setContributeOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const transport = useMemo(
    () => new DefaultChatTransport({ api: "/api/ai/chat" }),
    [],
  );

  const { messages, sendMessage, setMessages, status, error, clearError } = useChat({
    transport,
  });

  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  function submitQuestion(text: string) {
    const clean = text.trim();
    if (!clean || isBusy) return;
    clearError();
    sendMessage({ text: clean });
    setInput("");
  }

  return (
    <div
      dir="rtl"
      className="flex h-[calc(100dvh-168px)] min-h-[420px] w-full max-w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[#D1D7DB] bg-[#EFEAE2] text-[#111B21] shadow-sm sm:rounded-3xl md:h-[calc(100dvh-120px)]"
    >
      {/* WhatsApp Deep Teal Header */}
      <header className="w-full min-w-0 shrink-0 shadow-xs">
        <div className="flex min-w-0 items-center justify-between gap-2 bg-[#008069] px-3 py-2.5 text-white sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[#075E54] ring-2 ring-white/25 sm:h-10 sm:w-10">
              <Bot size={20} aria-hidden />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="truncate text-[14px] font-bold leading-tight text-white m-0 sm:text-[15px]">
                  סוכן AI מבצע פעולות
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white">
                  <ShieldCheck size={11} aria-hidden /> {userName} · {roleLabel[userRole]}
                </span>
              </div>
              <p className="truncate text-[11px] text-white/85 m-0 sm:text-[12px]">
                {isBusy
                  ? "מקליד…"
                  : isStaff
                    ? "הזמנות · מרלוג · זיכויים · מלאי · תיקונים · פתיחות"
                    : "פתיחת הזמנה · הזמנות שלי · לקוחות · פתיחות · מלאי"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              clearError();
              setMessages([]);
            }}
            disabled={messages.length === 0 || isBusy}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-white/95 hover:bg-white/15 disabled:opacity-40"
          >
            <RotateCcw size={15} aria-hidden />
            <span className="hidden sm:inline">שיחה חדשה</span>
          </button>
        </div>

        {unlockGuides.length > 0 && messages.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-[#D1D7DB] bg-[#F0F2F5] px-3 py-2">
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

      {/* WhatsApp Wallpaper Chat Body */}
      <main style={WHATSAPP_WALLPAPER_STYLE} className="flex-1 overflow-y-auto px-3 py-3 sm:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2.5">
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
                    if (part.type === "tool-proposeAction" && part.state === "output-available") {
                      return (
                        <ActionProposalCard
                          key={key}
                          proposal={part.output as CrmAiActionProposal}
                        />
                      );
                    }
                    if (part.type === "tool-executiveBrief" && part.state === "output-available") {
                      const b = part.output as ExecutiveBriefOutput;
                      return (
                        <div key={key} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                          <div className="rounded-xl bg-[#F7F8FA] p-2.5 text-center ring-1 ring-[#E9EDEF]">
                            <strong className="block text-lg text-[#008069]">{b.newOrders}</strong>
                            <span className="text-[11px] text-[#54656F]">הזמנות חדשות</span>
                          </div>
                          <div className="rounded-xl bg-[#F7F8FA] p-2.5 text-center ring-1 ring-[#E9EDEF]">
                            <strong className="block text-lg text-amber-600">{b.pendingCreditRequests}</strong>
                            <span className="text-[11px] text-[#54656F]">זיכויים ממתינים</span>
                          </div>
                          <div className="rounded-xl bg-[#F7F8FA] p-2.5 text-center ring-1 ring-[#E9EDEF]">
                            <strong className="block text-lg text-red-600">{b.lowOrOutStockItems}</strong>
                            <span className="text-[11px] text-[#54656F]">מלאי נמוך/אזל</span>
                          </div>
                          <div className="rounded-xl bg-[#F7F8FA] p-2.5 text-center ring-1 ring-[#E9EDEF]">
                            <strong className="block text-lg text-sky-700">{b.openRepairs}</strong>
                            <span className="text-[11px] text-[#54656F]">תיקונים פתוחים</span>
                          </div>
                          <div className="rounded-xl bg-[#F7F8FA] p-2.5 text-center ring-1 ring-[#E9EDEF]">
                            <strong className="block text-lg text-slate-900">{b.todayOrders}</strong>
                            <span className="text-[11px] text-[#54656F]">הזמנות היום</span>
                          </div>
                        </div>
                      );
                    }
                    if (part.type === "tool-crmOrders" && part.state === "output-available") {
                      const out = part.output as OrdersAiOutput;
                      if (!out.orders.length) return null;
                      return (
                        <div key={key} className="mt-2 grid gap-1.5">
                          {out.orders.map((ord) => (
                            <div
                              key={ord.id}
                              className="rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <Link href={`/orders/${ord.id}`} className="font-bold text-[#008069] hover:underline" dir="ltr">
                                  {ord.number}
                                </Link>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold ring-1 ring-[#E9EDEF]">
                                  {ord.status}
                                </span>
                              </div>
                              <p className="mt-1 text-[#3B4A54] m-0">
                                {ord.items.map((i) => `${i.modelName} ×${i.quantity}`).join(" · ")}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#667781] m-0">
                                סוכן: {ord.createdByName} · {ord.customerName}
                              </p>
                              {ord.creditRequest && (
                                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-950">
                                  <span>
                                    בקשת {ord.creditRequest.type === "cancel" ? "ביטול" : "זיכוי"} ({ord.creditRequest.status}): {ord.creditRequest.reason}
                                  </span>
                                  {isStaff && ord.creditRequest.status === "pending" && (
                                    <button
                                      type="button"
                                      onClick={() => submitQuestion(`תאשר זיכוי ${ord.number}`)}
                                      className="rounded-full bg-[#00A884] px-2.5 py-0.5 font-bold text-white"
                                    >
                                      אישור
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-crmCustomers" && part.state === "output-available") {
                      const out = part.output as CustomersAiOutput;
                      if (!out.customers.length) return null;
                      return (
                        <div key={key} className="mt-2 grid gap-1.5">
                          {out.customers.map((c) => (
                            <div
                              key={c.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <UserRound size={15} className="text-[#008069]" aria-hidden />
                                <div>
                                  <strong>{c.name}</strong>
                                  {c.store ? <span className="text-[#54656F]"> · {c.store}</span> : null}
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 text-[#54656F]" dir="ltr">
                                <Phone size={12} aria-hidden /> {c.phone}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-crmRepairs" && part.state === "output-available") {
                      const out = part.output as RepairsAiOutput;
                      if (!out.repairs.length) return null;
                      return (
                        <div key={key} className="mt-2 grid gap-1.5">
                          {out.repairs.map((r) => (
                            <div
                              key={r.id}
                              className="rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <Link href={`/repairs/${r.id}`} className="font-bold text-[#008069] hover:underline" dir="ltr">
                                  {r.number}
                                </Link>
                                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold ring-1 ring-[#E9EDEF]">
                                  {r.status}
                                </span>
                              </div>
                              <p className="mt-1 font-semibold text-[#111B21] m-0">{r.model}</p>
                              <p className="mt-0.5 text-[#54656F] m-0">{r.fault}</p>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-searchFaultGuides" && part.state === "output-available") {
                      const out = part.output as FaultGuideSearchOutput;
                      if (!out.guides.length) return null;
                      return (
                        <div key={key} className="mt-2 grid gap-2">
                          {out.guides.map((g) => (
                            <div key={g.id} className="rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 font-bold text-[#111B21]">
                                  <Wrench size={14} className="text-[#008069]" aria-hidden />
                                  <bdi dir="ltr">{g.model}</bdi>
                                </div>
                                <Link
                                  href={`/faults/${g.id}`}
                                  className="text-[11px] font-semibold text-[#008069] hover:underline"
                                >
                                  לכרטיס הדגם ←
                                </Link>
                              </div>

                              {g.photos.length > 0 && (
                                <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2">
                                  <p className="mb-1.5 text-[11px] font-bold text-amber-900 m-0">
                                    📷 טבלת קודי תקלה ותמונות הדגם (לחץ להגדלה)
                                  </p>
                                  <div className="flex gap-2 overflow-x-auto pb-1">
                                    {g.photos.slice(0, 6).map((photo) => {
                                      const crmUrl = photo.url.replace("/api/assistant/media/", "/api/images/");
                                      return (
                                        <button
                                          key={photo.id}
                                          type="button"
                                          onClick={() => setLightbox({ url: crmUrl, name: `${g.model} — ${photo.name}` })}
                                          className="group relative h-24 w-32 shrink-0 overflow-hidden rounded-lg border border-black/10 bg-white"
                                        >
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img
                                            src={crmUrl}
                                            alt={photo.name}
                                            loading="lazy"
                                            className="h-full w-full object-cover"
                                          />
                                          <span className="absolute bottom-1 left-1 rounded-full bg-black/60 p-1 text-white">
                                            <ZoomIn size={11} aria-hidden />
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {g.unlockInstructions && (
                                <div className="mt-2 rounded-lg bg-[#E7FCE3]/70 p-2 whitespace-pre-wrap leading-relaxed">
                                  <p className="mb-1 flex items-center gap-1 font-bold text-[#008069] m-0">
                                    <Unlock size={12} aria-hidden /> הוראות פתיחת הגבלה
                                  </p>
                                  {g.unlockInstructions}
                                </div>
                              )}

                              {g.commonFaults.length > 0 && (
                                <div className="mt-2 grid gap-1.5">
                                  {g.commonFaults.slice(0, 6).map((fault) => (
                                    <div key={fault.id} className="rounded-lg border border-[#E9EDEF] bg-white p-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {fault.code && (
                                          <span className="rounded bg-[#008069] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                            <bdi dir="ltr">{fault.code}</bdi>
                                          </span>
                                        )}
                                        <span className="font-semibold text-[#111B21]">{fault.title}</span>
                                      </div>
                                      {fault.solution && (
                                        <p className="mt-1 text-[#111B21] m-0">
                                          <strong className="text-[#008069]">פתרון:</strong> {fault.solution}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-searchInventoryStock" && part.state === "output-available") {
                      const out = part.output as InventorySearchOutput;
                      if (!out.items.length) return null;
                      return (
                        <div key={key} className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {out.items.slice(0, 8).map((item) => (
                            <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs">
                              <span className="inline-flex items-center gap-1.5 font-bold truncate">
                                <Package size={14} className="text-[#008069] shrink-0" aria-hidden />
                                {item.name}
                              </span>
                              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-bold ring-1 ring-[#E9EDEF]">
                                {item.quantity} יח׳
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-searchCatalogModels" && part.state === "output-available") {
                      const out = part.output as CatalogModelSearchOutput;
                      if (!out.models.length) return null;
                      return (
                        <div key={key} className="mt-2 grid gap-1.5">
                          {out.models.slice(0, 4).map((m) => (
                            <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs">
                              <span className="inline-flex items-center gap-1.5 font-bold">
                                <Bike size={14} className="text-[#008069]" aria-hidden />
                                <bdi dir="ltr">{m.name}</bdi>
                              </span>
                              {typeof m.msrp === "number" && (
                                <span className="rounded-full bg-[#D9FDD3] px-2 py-0.5 font-bold text-[#008069]">
                                  ₪{m.msrp.toLocaleString("he-IL")}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    }
                    if (part.type === "tool-compareCatalogModels" && part.state === "output-available") {
                      const out = part.output as ModelComparisonOutput;
                      if (!out.left || !out.right) return null;
                      return (
                        <div key={key} className="mt-2 rounded-xl border border-[#E9EDEF] bg-[#F7F8FA] p-2.5 text-xs">
                          <div className="flex items-center gap-1.5 font-bold text-[#008069]">
                            <GitCompareArrows size={14} aria-hidden /> {out.left.name} מול {out.right.name}
                          </div>
                          {out.highlights.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {out.highlights.map((h) => (
                                <span key={h} className="rounded-full bg-[#D9FDD3] px-2 py-0.5 text-[11px] font-semibold text-[#008069]">
                                  {h}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (part.type === "tool-suggestFollowUps" && part.state === "output-available" && isLastAssistant) {
                      const prompts = (part.output as FollowUpsOutput)?.prompts ?? [];
                      if (!prompts.length) return null;
                      return (
                        <div key={key} className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#F0F2F5] pt-2">
                          {prompts.map((p) => (
                            <button
                              key={p}
                              type="button"
                              disabled={isBusy}
                              onClick={() => submitQuestion(p)}
                              className="rounded-full border border-[#00A884]/30 bg-[#E7FCE3]/70 px-3 py-1 text-[11px] font-medium text-[#008069] hover:bg-[#D9FDD3]"
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  })}

                  <div className="mt-1 flex justify-end">
                    <MessageTimestamp isUser={isUser} />
                  </div>
                </div>
              </div>
            );
          })}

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
            <div role="alert" className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
              <AlertTriangle size={15} className="shrink-0" aria-hidden />
              <span>אירעה שגיאה בעיבוד הבקשה. נסה שוב.</span>
              <button type="button" onClick={clearError} className="mr-auto"><X size={14} /></button>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* WhatsApp Input Footer */}
      <footer className="shrink-0 bg-[#F0F2F5] px-3 py-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="mx-auto flex w-full max-w-3xl items-center gap-2"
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
            placeholder={
              isStaff
                ? "בקש פעולה או מידע…"
                : "בקש פעולה או מידע…"
            }
            maxLength={500}
            className="h-11 min-w-0 flex-1 rounded-full bg-white px-4 text-[16px] text-[#111B21] shadow-[0_1px_1px_rgba(11,20,26,0.08)] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#00A884]/35 sm:text-sm"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00A884] text-white shadow-sm transition hover:bg-[#008F72] disabled:cursor-not-allowed disabled:opacity-45"
            aria-label="שליחת הודעה"
          >
            {isBusy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="-scale-x-100" />}
          </button>
        </form>
      </footer>
      <UnlockPickerModal
        open={unlockPickerOpen}
        onClose={() => setUnlockPickerOpen(false)}
        guides={unlockGuides}
        onSelectPrompt={(prompt) => submitQuestion(prompt)}
      />

      <ContributeModal
        open={contributeOpen}
        onClose={() => setContributeOpen(false)}
        endpoint="/api/ai/contribute"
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

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.name}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3"
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-3 left-0 rounded-full bg-white p-2 text-slate-900 shadow-lg"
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
