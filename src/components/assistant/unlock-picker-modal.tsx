"use client";

import { Bike, ChevronLeft, Image as ImageIcon, Search, Unlock, Video, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { matchedAllGroups, normalizeText, tokenizeExpanded } from "@/lib/assistant/nlp";
import type { UnlockGuideOption } from "@/lib/assistant/tools";

export function UnlockPickerModal({
  open,
  onClose,
  guides,
  onSelectModel,
}: {
  open: boolean;
  onClose: () => void;
  guides: UnlockGuideOption[];
  onSelectModel: (modelName: string) => void;
}) {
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

  const filtered = useMemo(() => {
    const groups = tokenizeExpanded(query);
    return guides.filter((g) => {
      if (deviceFilter !== "all" && g.device !== deviceFilter) return false;
      if (groups.length === 0) return true;
      const hay = normalizeText(`${g.model} ${g.device} ${g.summary}`);
      return matchedAllGroups(groups, hay);
    });
  }, [guides, query, deviceFilter]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="בחירת דגם לפתיחת הגבלה"
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white text-[#111B21] shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#008069] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#25D366] text-[#075E54]">
              <Unlock size={18} aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight m-0">פתיחות הגבלה — כל הדגמים</h2>
              <p className="text-xs text-white/85 m-0">
                בחר דגם והסוכן ישלח מיד את הוראות הפתיחה המלאות ({guides.length} מדריכים)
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

        {/* Search + Category Pills */}
        <div className="border-b border-[#E9EDEF] bg-[#F0F2F5] p-3 grid gap-2.5">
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
              placeholder="חפש דגם או קוד… (מקס 6, נוקס, ספוט, 10X, סיסי)"
              className="h-11 w-full rounded-full bg-white pr-10 pl-4 text-[16px] text-[#111B21] shadow-[0_1px_1px_rgba(11,20,26,0.08)] placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#00A884]/40 sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון לפי סוג כלי">
            {(
              [
                ["all", `הכל (${guides.length})`],
                [
                  "אופניים חשמליים",
                  `אופניים (${guides.filter((g) => g.device === "אופניים חשמליים").length})`,
                ],
                [
                  "קורקינט חשמלי",
                  `קורקינטים (${guides.filter((g) => g.device === "קורקינט חשמלי").length})`,
                ],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDeviceFilter(val)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  deviceFilter === val
                    ? "bg-[#008069] text-white shadow-xs"
                    : "bg-white text-[#54656F] ring-1 ring-[#D1D7DB] hover:bg-[#E7FCE3]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Models List */}
        <div className="flex-1 overflow-y-auto p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#667781]">
              <p className="font-semibold text-[#111B21] m-0">לא נמצאו מדריכי פתיחה תואמים ל-„{query}”</p>
              <p className="mt-1 text-xs m-0">נסה מילה קצרה יותר כמו מקס, נוקס, ספוט, GMAX או סיסי.</p>
            </div>
          ) : (
            <div className="grid gap-1.5">
              {filtered.map((guide) => (
                <button
                  key={guide.id}
                  type="button"
                  onClick={() => {
                    setQuery("");
                    onClose();
                    onSelectModel(guide.model);
                  }}
                  className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E9EDEF] bg-white px-3.5 py-2.5 text-right transition hover:border-[#00A884] hover:bg-[#E7FCE3]/50"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E7FCE3] text-[#008069] transition group-hover:bg-[#00A884] group-hover:text-white">
                      <Bike size={18} aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-sm font-bold text-[#111B21]">
                          <bdi dir="ltr">{guide.model}</bdi>
                        </strong>
                        <span className="rounded-full bg-[#F0F2F5] px-2 py-0.5 text-[10px] font-medium text-[#54656F]">
                          {guide.device}
                        </span>
                      </div>
                      {guide.summary && (
                        <p className="mt-0.5 truncate text-xs text-[#667781] m-0">
                          {guide.summary}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 text-[#667781]">
                    {guide.hasPhotos && <ImageIcon size={13} aria-hidden />}
                    {guide.hasVideos && <Video size={13} aria-hidden />}
                    <ChevronLeft
                      size={18}
                      className="text-[#00A884] transition-transform group-hover:-translate-x-0.5"
                      aria-hidden
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
