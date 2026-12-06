"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function BackToListLink({
  module,
  label,
}: {
  module: string;
  label: string;
}) {
  const [href, setHref] = useState("/" + module);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = window.sessionStorage.getItem(`cortez.filters.${module}`);
        if (saved && saved.startsWith("?")) {
          setHref("/" + module + saved);
        }
      } catch {
        /* Ignore storage access errors */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [module]);

  return (
    <Link className="back-link" href={href}>
      <ArrowRight size={16} aria-hidden />
      {label}
    </Link>
  );
}
