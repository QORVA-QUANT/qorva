"use client";

import { useEffect, useRef, useState } from "react";
import { IconScan } from "@/components/site/icons";
import { DOCS_FILTER } from "./DocsToc";

/**
 * Searches the page itself: chapters whose text holds every word stay, the rest step aside, and the
 * contents list follows. "/" jumps here from anywhere on the page.
 */
export function DocsSearch() {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hits: string[] = [];
    document.querySelectorAll<HTMLElement>(".docs-sec").forEach((s) => {
      const hit = words.every((w) => s.textContent?.toLowerCase().includes(w));
      s.hidden = !hit;
      if (hit) hits.push(s.id);
    });
    window.dispatchEvent(new CustomEvent(DOCS_FILTER, { detail: words.length ? hits : null }));
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <label className="docs-search">
      <IconScan size={18} />
      <input
        ref={ref}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search the docs"
        aria-label="Search the docs"
        autoComplete="off"
        spellCheck={false}
      />
      <kbd aria-hidden="true">/</kbd>
    </label>
  );
}
