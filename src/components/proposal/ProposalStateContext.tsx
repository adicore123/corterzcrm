"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ProposalChapterId =
  | "chapter-overview"
  | "chapter-showcase"
  | "chapter-specs"
  | "chapter-quote";

export interface ProposalChapter {
  id: ProposalChapterId;
  label: string;
}

export const PROPOSAL_CHAPTERS: readonly ProposalChapter[] = [
  { id: "chapter-overview", label: "סקירה" },
  { id: "chapter-showcase", label: "תצוגת הדגם" },
  { id: "chapter-specs", label: "מפרט" },
  { id: "chapter-quote", label: "הצעת מחיר" },
] as const;

interface ProposalStateContextValue {
  accepted: boolean;
  setAccepted: (next: boolean) => void;
  activeChapter: ProposalChapterId;
  selectChapter: (id: ProposalChapterId) => void;
  chapters: readonly ProposalChapter[];
}

const ProposalStateContext = createContext<ProposalStateContextValue | null>(null);

export function ProposalStateProvider({
  initialAccepted,
  children,
}: {
  initialAccepted: boolean;
  children: ReactNode;
}) {
  const [acceptedLocally, setAcceptedLocally] = useState(false);
  const accepted = initialAccepted || acceptedLocally;
  const setAccepted = useCallback((next: boolean) => {
    setAcceptedLocally(next);
  }, []);
  const [activeChapter, setActiveChapter] = useState<ProposalChapterId>("chapter-overview");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const elements = PROPOSAL_CHAPTERS
      .map((ch) => document.getElementById(ch.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const updateActiveFromScroll = () => {
      const scrollBottom = window.scrollY + window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      if (docHeight - scrollBottom < 90) {
        setActiveChapter("chapter-quote");
        return;
      }

      const anchorY = 165;
      let current: ProposalChapterId = "chapter-overview";
      for (const el of elements) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY) {
          current = el.id as ProposalChapterId;
        }
      }
      setActiveChapter(current);
    };

    const observer = new IntersectionObserver(
      () => {
        updateActiveFromScroll();
      },
      {
        rootMargin: "-140px 0px -55% 0px",
        threshold: [0, 0.15, 0.4],
      },
    );

    for (const el of elements) observer.observe(el);
    window.addEventListener("scroll", updateActiveFromScroll, { passive: true });
    updateActiveFromScroll();

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", updateActiveFromScroll);
    };
  }, []);

  const selectChapter = useCallback((id: ProposalChapterId) => {
    setActiveChapter(id);
    if (typeof window !== "undefined") {
      const target = document.getElementById(id);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (window.location.hash !== `#${id}`) {
        window.history.replaceState(null, "", `#${id}`);
      }
    }
  }, []);

  const value = useMemo<ProposalStateContextValue>(
    () => ({
      accepted,
      setAccepted,
      activeChapter,
      selectChapter,
      chapters: PROPOSAL_CHAPTERS,
    }),
    [accepted, setAccepted, activeChapter, selectChapter],
  );

  return (
    <ProposalStateContext.Provider value={value}>
      {children}
    </ProposalStateContext.Provider>
  );
}

export function useProposalState() {
  const ctx = useContext(ProposalStateContext);
  if (!ctx) {
    throw new Error("useProposalState must be used inside ProposalStateProvider");
  }
  return ctx;
}
