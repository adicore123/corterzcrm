"use client";

import {
  AlertTriangle,
  Bike,
  ChevronLeft,
  Image as ImageIcon,
  Search,
  Unlock,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { matchedAllGroups, normalizeText, tokenizeExpanded } from "@/lib/assistant/nlp";
import type { AiModelGuideOption } from "@/lib/assistant/tools";

export type PickerTopic = "unlocks" | "faults";

export function UnlockPickerModal({
  open,
  onClose,
  guides,
  onSelectPrompt,
  onSelectModel,
}: {
  open: boolean;
  onClose: () => void;
  guides: AiModelGuideOption[];
  onSelectPrompt?: (prompt: string) => void;
  onSelectModel?: (modelName: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<PickerTopic>("unlocks");
  const [query, setQuery] = useState("");
  const [deviceFilter, setDeviceFilter] = useState<"all" | "אופניים חשמליים" | "קורקינט חשמלי">("all");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(timer);
    };
  }, [open, onClose]);

  const unlockGuides = useMemo(() => guides.filter((g) => g.hasUnlock), [guides]);
  const faultGuides = useMemo(() => guides.filter((g) => g.hasFaultInfo), [guides]);

  const tabGuides = activeTab === "unlocks" ? unlockGuides : faultGuides;

  const filtered = useMemo(() => {
    const groups = tokenizeExpanded(query);
    return tabGuides.filter((g) => {
      if (deviceFilter !== "all" && g.device !== deviceFilter) return false;
      if (groups.length === 0) return true;
      const hay = normalizeText(`${g.model} ${g.device} ${g.summary}`);
      return matchedAllGroups(groups, hay);
    });
  }, [tabGuides, query, deviceFilter]);

  if (!open) return null;

  function handlePickModel(guide: AiModelGuideOption) {
    setQuery("");
    onClose();
    const prompt =
      activeTab === "unlocks"
        ? `איך פותחים הגבלה ב-${guide.model}?`
        : `מה התקלות הנפוצות וקודי השגיאה של ${guide.model}?`;

    if (onSelectPrompt) {
      onSelectPrompt(prompt);
    } else if (onSelectModel) {
      onSelectModel(guide.model);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="בחירת דגם — פתיחת הגבלה ותקלות נפוצות"
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white text-[#111B21] shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#008069] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#25D366] text-[#075E54]">
              <Bike size={18} aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight m-0">כל הדגמים — מידע טכני</h2>
              <p className="text-xs text-white/85 m-0">
                בחר חוצץ ודגם והסוכן יענה מיד בצ׳אט
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגירה"
            className="rounded-full p-2 text-white/90 transition hover:bg-white/15"
          >
            <X size={20} />
          </button>
        </div>

        {/* Two Main Tabs: 1) פתיחת הגבלה  2) תקלות נפוצות וקודים */}
        <div
          role="tablist"
          aria-label="בחר סוג מידע"
          className="grid grid-cols-2 gap-2 border-b border-[#E9EDEF] bg-[#F7F8FA] p-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "unlocks"}
            onClick={() => {
              setActiveTab("unlocks");
              setDeviceFilter("all");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-bold transition sm:text-sm ${
              activeTab === "unlocks"
                ? "bg-[#008069] text-white shadow-sm"
                : "bg-white text-[#3B4A54] ring-1 ring-[#D1D7DB] hover:bg-[#E7FCE3]/60"
            }`}
          >
            <Unlock size={15} aria-hidden />
            <span>פתיחת הגבלה</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                activeTab === "unlocks"
                  ? "bg-white/20 text-white"
                  : "bg-[#F0F2F5] text-[#54656F]"
              }`}
            >
              {unlockGuides.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "faults"}
            onClick={() => {
              setActiveTab("faults");
              setDeviceFilter("all");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-bold transition sm:text-sm ${
              activeTab === "faults"
                ? "bg-amber-600 text-white shadow-sm"
                : "bg-white text-[#3B4A54] ring-1 ring-[#D1D7DB] hover:bg-amber-50"
            }`}
          >
            <AlertTriangle size={15} aria-hidden />
            <span>תקלות וקודים</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                activeTab === "faults"
                  ? "bg-white/20 text-white"
                  : "bg-[#F0F2F5] text-[#54656F]"
              }`}
            >
              {faultGuides.length}
            </span>
          </button>
        </div>

        {/* Search + Device Filter */}
        <div className="grid gap-2 border-b border-[#E9EDEF] bg-[#F0F2F5] p-3">
          <div className="relative">
            <Search
              size={17}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#667781]"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeTab === "unlocks"
                  ? "חפש דגם לפתיחת הגבלה… (מקס 6, נוקס, ספוט, 10X)"
                  : "חפש דגם לתקלות וקודים… (מקס 6, S2, GMAX)"
              }
              className="h-11 w-full rounded-full bg-white pr-10 pl-4 text-[16px] text-[#111B21] shadow-[0_1px_1px_rgba(11,20,26,0.08)] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#00A884]/40 sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון לפי סוג כלי">
            {(
              [
                ["all", `הכל (${tabGuides.length})`],
                [
                  "אופניים חשמליים",
                  `אופניים (${tabGuides.filter((g) => g.device === "אופניים חשמליים").length})`,
                ],
                [
                  "קורקינט חשמלי",
                  `קורקינטים (${tabGuides.filter((g) => g.device === "קורקינט חשמלי").length})`,
                ],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDeviceFilter(val)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  deviceFilter === val
                    ? activeTab === "unlocks"
                      ? "bg-[#008069] text-white shadow-xs"
                      : "bg-amber-600 text-white shadow-xs"
                    : "bg-white text-[#54656F] ring-1 ring-[#D1D7DB] hover:bg-[#E7FCE3]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Models Grid / Buttons */}
        <div className="flex-1 overflow-y-auto p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#667781]">
              <p className="font-semibold text-[#111B21] m-0">
                {query.trim()
                  ? `לא נמצאו דגמים תואמים ל-„${query}”`
                  : activeTab === "unlocks"
                    ? "אין דגמים עם פתיחת הגבלה בסינון זה."
                    : "אין דגמים עם תקלות או טבלת קודים בסינון זה."}
              </p>
              {query.trim() && (
                <p className="mt-1 text-xs m-0">נסה מילה קצרה יותר כמו מקס, נוקס, ספוט או GMAX.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {filtered.map((guide) => (
                <button
                  key={`${activeTab}-${guide.id}`}
                  type="button"
                  onClick={() => handlePickModel(guide)}
                  className={`group flex w-full items-center justify-between gap-2.5 rounded-2xl border border-[#E9EDEF] bg-white px-3 py-2.5 text-right transition ${
                    activeTab === "unlocks"
                      ? "hover:border-[#00A884] hover:bg-[#E7FCE3]/50"
                      : "hover:border-amber-500 hover:bg-amber-50/70"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                        activeTab === "unlocks"
                          ? "bg-[#E7FCE3] text-[#008069] group-hover:bg-[#00A884] group-hover:text-white"
                          : "bg-amber-100 text-amber-800 group-hover:bg-amber-600 group-hover:text-white"
                      }`}
                    >
                      {activeTab === "unlocks" ? (
                        <Unlock size={16} aria-hidden />
                      ) : (
                        <AlertTriangle size={16} aria-hidden />
                      )}
                    </span>
                    <div className="min-w-0">
                      <strong className="block truncate text-sm font-bold text-[#111B21]">
                        <bdi dir="ltr">{guide.model}</bdi>
                      </strong>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[#667781]">
                        <span>{guide.device === "אופניים חשמליים" ? "אופניים" : "קורקינט"}</span>
                        {activeTab === "faults" && guide.photoCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                            <ImageIcon size={10} aria-hidden /> טבלת קודים
                          </span>
                        )}
                        {activeTab === "faults" && guide.faultCount > 0 && (
                          <span className="rounded-full bg-[#F0F2F5] px-1.5 py-0.5 font-semibold text-[#3B4A54]">
                            {guide.faultCount} תקלות
                          </span>
                        )}
                        {activeTab === "unlocks" && guide.hasVideos && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#E7FCE3] px-1.5 py-0.5 font-semibold text-[#008069]">
                            <Video size={10} aria-hidden /> סרטון
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <ChevronLeft
                    size={16}
                    className={`shrink-0 transition-transform group-hover:-translate-x-0.5 ${
                      activeTab === "unlocks" ? "text-[#00A884]" : "text-amber-600"
                    }`}
                    aria-hidden
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
