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

export type PickerTopic = "faults" | "unlocks";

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
  const [activeTab, setActiveTab] = useState<PickerTopic>("faults");
  const [query, setQuery] = useState("");
  const [deviceFilter, setDeviceFilter] = useState<"all" | "אופניים חשמליים" | "קורקינט חשמלי">("all");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const faultGuides = useMemo(() => guides.filter((g) => g.hasFaultInfo), [guides]);
  const unlockGuides = useMemo(() => guides.filter((g) => g.hasUnlock), [guides]);

  const tabGuides = activeTab === "faults" ? faultGuides : unlockGuides;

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
      aria-label="בחירת דגם — תקלות וקודים או פתיחת הגבלה"
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white text-[#111B21] shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#111B21] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-sm">
              <Bike size={20} aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-extrabold leading-tight m-0">בחר דגם לקבלת תשובה מיד</h2>
              <p className="text-xs text-white/80 m-0">
                לוחצים על הנושא, בוחרים דגם — והסוכן עונה לבד
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגירה"
            className="rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20"
          >
            <X size={20} />
          </button>
        </div>

        {/* Step 1: HUGE Clear Tabs — Default: תקלות וקודים */}
        <div className="border-b-2 border-[#E9EDEF] bg-[#F7F8FA] px-3 pt-3 pb-3.5">
          <p className="mb-2 text-xs font-extrabold text-[#3B4A54] m-0">
            1. מה אתה מחפש? לחץ כאן לבחירה:
          </p>
          <div
            role="tablist"
            aria-label="בחר סוג מידע"
            className="grid grid-cols-2 gap-2.5"
          >
            {/* Tab 1 (Default): תקלות וקודים */}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "faults"}
              onClick={() => {
                setActiveTab("faults");
                setDeviceFilter("all");
              }}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-3 py-4 text-center transition active:scale-[0.98] ${
                activeTab === "faults"
                  ? "border-[#DC2626] bg-[#DC2626] text-white shadow-md ring-4 ring-red-600/15"
                  : "border-[#D1D7DB] bg-white text-[#111B21] hover:border-red-300 hover:bg-red-50/50"
              }`}
            >
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-full ${
                  activeTab === "faults"
                    ? "bg-white/20 text-white"
                    : "bg-red-100 text-[#DC2626]"
                }`}
              >
                <AlertTriangle size={22} aria-hidden />
              </span>
              <span className="text-[15px] font-extrabold leading-tight sm:text-base">
                תקלות וקודים
              </span>
              <span
                className={`text-[11px] font-medium leading-tight ${
                  activeTab === "faults" ? "text-white/90" : "text-[#54656F]"
                }`}
              >
                קודי שגיאה ופתרונות
              </span>
              <span
                className={`mt-0.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                  activeTab === "faults"
                    ? "bg-white text-[#DC2626]"
                    : "bg-[#F0F2F5] text-[#3B4A54]"
                }`}
              >
                {faultGuides.length} דגמים
              </span>
            </button>

            {/* Tab 2: פתיחת הגבלה */}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "unlocks"}
              onClick={() => {
                setActiveTab("unlocks");
                setDeviceFilter("all");
              }}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-3 py-4 text-center transition active:scale-[0.98] ${
                activeTab === "unlocks"
                  ? "border-[#008069] bg-[#008069] text-white shadow-md ring-4 ring-[#00A884]/20"
                  : "border-[#D1D7DB] bg-white text-[#111B21] hover:border-[#00A884] hover:bg-[#E7FCE3]/50"
              }`}
            >
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-full ${
                  activeTab === "unlocks"
                    ? "bg-white/20 text-white"
                    : "bg-[#E7FCE3] text-[#008069]"
                }`}
              >
                <Unlock size={22} aria-hidden />
              </span>
              <span className="text-[15px] font-extrabold leading-tight sm:text-base">
                פתיחת הגבלה
              </span>
              <span
                className={`text-[11px] font-medium leading-tight ${
                  activeTab === "unlocks" ? "text-white/90" : "text-[#54656F]"
                }`}
              >
                הוראות פתיחת מהירות
              </span>
              <span
                className={`mt-0.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                  activeTab === "unlocks"
                    ? "bg-white text-[#008069]"
                    : "bg-[#F0F2F5] text-[#3B4A54]"
                }`}
              >
                {unlockGuides.length} דגמים
              </span>
            </button>
          </div>
        </div>

        {/* Step 2: Search + Device Filter */}
        <div className="grid gap-2 border-b border-[#E9EDEF] bg-[#F0F2F5] px-3 py-2.5">
          <p className="text-xs font-extrabold text-[#3B4A54] m-0">
            2. לחץ על הדגם שלך (או חפש בשם):
          </p>
          <div className="relative">
            <Search
              size={18}
              className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#667781]"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeTab === "faults"
                  ? "כתוב שם דגם… (למשל מקס 6, S2, נוקס)"
                  : "כתוב שם דגם… (למשל מקס 6, ספוט, 10X)"
              }
              className="h-12 w-full rounded-full bg-white pr-11 pl-4 text-[16px] text-[#111B21] shadow-[0_1px_2px_rgba(11,20,26,0.1)] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/35 sm:text-sm"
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
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  deviceFilter === val
                    ? activeTab === "faults"
                      ? "bg-[#DC2626] text-white shadow-xs"
                      : "bg-[#008069] text-white shadow-xs"
                    : "bg-white text-[#3B4A54] ring-1 ring-[#D1D7DB] hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Models Buttons */}
        <div className="flex-1 overflow-y-auto p-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#667781]">
              <p className="font-bold text-[#111B21] m-0">
                {query.trim()
                  ? `לא נמצאו דגמים תואמים ל-„${query}”`
                  : activeTab === "faults"
                    ? "אין דגמים עם תקלות או טבלת קודים בסינון זה."
                    : "אין דגמים עם פתיחת הגבלה בסינון זה."}
              </p>
              {query.trim() && (
                <p className="mt-1 text-xs m-0">נסה מילה קצרה יותר כמו מקס, נוקס, ספוט או GMAX.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filtered.map((guide) => (
                <button
                  key={`${activeTab}-${guide.id}`}
                  type="button"
                  onClick={() => handlePickModel(guide)}
                  className={`group flex w-full items-center justify-between gap-2.5 rounded-2xl border-2 border-[#E9EDEF] bg-white px-3.5 py-3 text-right transition active:scale-[0.98] ${
                    activeTab === "faults"
                      ? "hover:border-[#DC2626] hover:bg-red-50/50"
                      : "hover:border-[#00A884] hover:bg-[#E7FCE3]/60"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                        activeTab === "faults"
                          ? "bg-red-100 text-[#DC2626] group-hover:bg-[#DC2626] group-hover:text-white"
                          : "bg-[#E7FCE3] text-[#008069] group-hover:bg-[#008069] group-hover:text-white"
                      }`}
                    >
                      {activeTab === "faults" ? (
                        <AlertTriangle size={18} aria-hidden />
                      ) : (
                        <Unlock size={18} aria-hidden />
                      )}
                    </span>
                    <div className="min-w-0">
                      <strong className="block truncate text-[15px] font-extrabold text-[#111B21]">
                        <bdi dir="ltr">{guide.model}</bdi>
                      </strong>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-[#54656F]">
                        <span>{guide.device === "אופניים חשמליים" ? "אופניים" : "קורקינט"}</span>
                        {activeTab === "faults" && guide.photoCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                            <ImageIcon size={11} aria-hidden /> טבלת קודים
                          </span>
                        )}
                        {activeTab === "faults" && guide.faultCount > 0 && (
                          <span className="rounded-full bg-[#F0F2F5] px-2 py-0.5 font-bold text-[#3B4A54]">
                            {guide.faultCount} תקלות
                          </span>
                        )}
                        {activeTab === "unlocks" && guide.hasVideos && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#E7FCE3] px-2 py-0.5 font-bold text-[#008069]">
                            <Video size={11} aria-hidden /> סרטון
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <ChevronLeft
                    size={18}
                    className={`shrink-0 transition-transform group-hover:-translate-x-0.5 ${
                      activeTab === "faults" ? "text-[#DC2626]" : "text-[#008069]"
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
