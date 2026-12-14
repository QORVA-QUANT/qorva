import Link from "next/link";
import type { ReactNode } from "react";
import type { DocTone, GlyphName } from "@/components/docs/DocGlyph";
import { DocGlyph } from "@/components/docs/DocGlyph";
import { DocsToc } from "@/components/docs/DocsToc";
import { BannerField } from "@/components/trade/BannerField";
import { LEGAL, LEGAL_UPDATED } from "@/lib/site";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

export interface LegalSection {
  id: string;
  label: string;
  body: ReactNode;
}

/**
 * Terms, Privacy and Risks on the docs' layout: a banner, the contents on the left, each part a card in
 * the middle, and the other pages on the right. Plain words throughout.
 */
export function LegalPage({
  pill,
  title,
  lede,
  sections,
  glyph = "doc",
}: {
  pill: string;
  title: string;
  lede: string;
  sections: LegalSection[];
  glyph?: GlyphName;
}) {
  const tone: DocTone = "trust";
  return (
    <>
      <SiteHeader wide />
      <main className="docs">
        <div className="docs-wrap">
          <section className="docs-hero docs-hero-short" aria-labelledby="legal-title">
            <BannerField className="docs-hero-field" />
            <div className="docs-hero-copy">
              <p className="pill">{pill}</p>
              <h1 id="legal-title" className="display docs-title">
                {title}
              </h1>
              <p className="lede">{lede}</p>
              <p className="fine docs-status">Last updated {LEGAL_UPDATED}</p>
            </div>
          </section>

          <div className="docs-layout">
            <aside className="docs-side">
              <DocsToc items={sections.map(({ id, label }) => ({ id, label, tone }))} />
            </aside>
            <article className="docs-body">
              {sections.map((s) => (
                <section key={s.id} className="docs-sec" id={s.id} data-tone={tone} aria-labelledby={`${s.id}-h`}>
                  <header className="docs-sec-head">
                    <DocGlyph glyph={glyph} tone={tone} size={48} />
                    <span>
                      <small>{pill}</small>
                      <h2 id={`${s.id}-h`}>{s.label}</h2>
                    </span>
                  </header>
                  {s.body}
                </section>
              ))}
            </article>
            <aside className="docs-rail">
              <section className="docs-card" aria-labelledby="legal-more">
                <h2 id="legal-more">Also read</h2>
                <ul className="docs-links">
                  {LEGAL.filter((l) => l.label !== pill).map((l) => (
                    <li key={l.href}>
                      <Link href={l.href}>
                        {l.label} <span aria-hidden="true">→</span>
                      </Link>
                    </li>
                  ))}
                  <li>
                    <Link href="/docs">
                      Docs <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                </ul>
              </section>
              <section className="docs-card docs-card-dark" aria-labelledby="legal-short">
                <h2 id="legal-short">In one line</h2>
                <p>QORVA never holds your funds or keys. Every transaction is yours to check and sign.</p>
              </section>
            </aside>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
