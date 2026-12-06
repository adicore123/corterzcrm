"use client";

import { CheckCircle2 } from "lucide-react";
import { useProposalState } from "./ProposalStateContext";

export function ProposalDesktopChapterRail() {
  const { chapters, activeChapter, selectChapter } = useProposalState();

  return (
    <aside className="proposal-chapter-rail" aria-label="ניווט לפי פרקים">
      <nav className="proposal-chapter-rail-nav" aria-label="פרקי ההצעה">
        <span className="proposal-chapter-rail-title">פרקי ההצעה</span>
        <ol className="proposal-chapter-rail-list">
          {chapters.map((chapter, idx) => {
            const isActive = activeChapter === chapter.id;
            return (
              <li key={chapter.id}>
                <a
                  href={`#${chapter.id}`}
                  aria-current={isActive ? "location" : undefined}
                  className={"proposal-chapter-link" + (isActive ? " is-active" : "")}
                  onClick={(event) => {
                    event.preventDefault();
                    selectChapter(chapter.id);
                  }}
                >
                  <span className="proposal-chapter-num" aria-hidden>
                    0{idx + 1}
                  </span>
                  <span>{chapter.label}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    </aside>
  );
}

export function ProposalMobileChapterBar() {
  const { chapters, activeChapter, selectChapter } = useProposalState();

  return (
    <nav className="proposal-mobile-chapters" aria-label="מעבר מהיר בין פרקי ההצעה">
      <div className="proposal-mobile-chapters-inner">
        {chapters.map((chapter) => {
          const isActive = activeChapter === chapter.id;
          return (
            <a
              key={chapter.id}
              href={`#${chapter.id}`}
              aria-current={isActive ? "location" : undefined}
              className={"proposal-mobile-chapter-pill" + (isActive ? " is-active" : "")}
              onClick={(event) => {
                event.preventDefault();
                selectChapter(chapter.id);
              }}
            >
              {chapter.label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

export function ProposalMobileStickyBar({ formattedPayable }: { formattedPayable: string }) {
  const { accepted } = useProposalState();

  return (
    <div className="proposal-mobile-action" role="region" aria-label="סיכום ופעולה בהצעת המחיר">
      <span className="proposal-mobile-action-price">
        <small>{accepted ? "ההצעה אושרה" : "סכום סופי"}</small>
        <strong dir="ltr">{formattedPayable}</strong>
      </span>
      {accepted ? (
        <a href="#proposal-next-steps" className="proposal-mobile-cta is-approved">
          <CheckCircle2 size={15} aria-hidden />
          <span>מה קורה עכשיו</span>
        </a>
      ) : (
        <a href="#chapter-quote" className="proposal-mobile-cta">
          לפרטי ההצעה ולאישור
        </a>
      )}
    </div>
  );
}
