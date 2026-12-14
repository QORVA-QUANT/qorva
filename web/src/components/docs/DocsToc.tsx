"use client";

import { useEffect, useState } from "react";
import { DocGlyph, type DocTone, type GlyphName } from "./DocGlyph";

export interface TocItem {
  id: string;
  label: string;
  /** the group heading it sits under, and its mark */
  group?: string;
  tone?: DocTone;
  glyph?: GlyphName;
}

/** Sent by DocsSearch: the ids of the chapters that match, or null for all of them. */
export const DOCS_FILTER = "qorva:docs-filter";

/**
 * The contents list: grouped, each chapter with its mark, the one being read lit up. On a phone it folds
 * into one line. A search narrows it to the chapters that match.
 */
export function DocsToc({ items }: { items: TocItem[] }) {
  const [current, setCurrent] = useState(items[0]?.id);
  const [only, setOnly] = useState<Set<string> | null>(null);

  // The current section is the last one whose heading has passed under the nav.
  useEffect(() => {
    let raf = 0;
    const pick = () => {
      raf = 0;
      let id = items[0]?.id;
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (el && !el.hidden && el.getBoundingClientRect().top <= 160) id = it.id;
      }
      setCurrent(id);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(pick);
    };
    pick();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [items]);

  useEffect(() => {
    const onFilter = (e: Event) => {
      const ids = (e as CustomEvent<string[] | null>).detail;
      setOnly(ids ? new Set(ids) : null);
    };
    window.addEventListener(DOCS_FILTER, onFilter);
    return () => window.removeEventListener(DOCS_FILTER, onFilter);
  }, []);

  const shown = items.filter((it) => !only || only.has(it.id));
  const groups: { name: string; list: TocItem[] }[] = [];
  for (const it of shown) {
    const name = it.group ?? "";
    const g = groups.find((x) => x.name === name);
    if (g) g.list.push(it);
    else groups.push({ name, list: [it] });
  }

  const list = (
    <div className="docs-toc-groups">
      {groups.map((g) => (
        <div key={g.name} className="docs-toc-group">
          {g.name ? <p className="docs-toc-title">{g.name}</p> : null}
          <ol>
            {g.list.map((it) => (
              <li key={it.id}>
                <a href={`#${it.id}`} data-tone={it.tone} aria-current={current === it.id ? "location" : undefined}>
                  {it.glyph && it.tone ? <DocGlyph glyph={it.glyph} tone={it.tone} size={26} /> : null}
                  {it.label}
                </a>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {shown.length === 0 ? <p className="docs-toc-none">Nothing matches.</p> : null}
    </div>
  );

  return (
    <nav className="docs-toc" aria-label="Contents">
      <div className="docs-toc-wide">{list}</div>
      <details className="docs-toc-narrow">
        <summary>Contents</summary>
        {list}
      </details>
    </nav>
  );
}
