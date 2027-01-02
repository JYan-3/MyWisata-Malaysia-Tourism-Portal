import Link from "next/link";
import { CUSTOMER_ROW_CLASS, CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import type { LegalNavItem } from "@/components/legal/legal-nav";

export interface LegalSection {
  heading: string;
  body: string;
}

const paragraphs = (text: string) => text.split(/\n+/).map((para, index) => <p key={index}>{para.trim()}</p>);

// Presentational renderer shared by all four legal pages. Bodies are single i18n
// strings split on newlines into paragraphs, so a multi-paragraph section stays
// one translation key rather than one key per paragraph.
export function LegalArticle({
  title,
  intro,
  updated,
  sections,
  nav = [],
  current,
}: {
  title: string;
  intro: string;
  updated: string;
  sections: LegalSection[];
  /** The other legal pages, shown as tabs above the title. */
  nav?: LegalNavItem[];
  current?: string;
}) {
  return (
    <main>
      {nav.length > 1 && (
        <div className={CUSTOMER_ROW_CLASS}>
          <nav aria-label={title} className="flex overflow-x-auto border-b border-border hide-scrollbar">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.href === current ? "page" : undefined}
                className={`-mb-px flex min-h-12 flex-1 shrink-0 items-center justify-center whitespace-nowrap border-b-2 px-4 text-sm transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${item.href === current ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      )}
      <CustomerPageTitle title={title} actions={<p className="text-xs text-muted-foreground">{updated}</p>} />
      <CustomerPageShell wide className="pt-0 sm:pt-0">
        <div className="max-w-3xl space-y-3 text-[15px] leading-7 text-foreground">{paragraphs(intro)}</div>
        <div className="divide-y divide-border border-t border-border">
          {sections.map((section, index) => (
            <section key={index} className="grid gap-x-12 gap-y-3 py-6 md:grid-cols-[16rem_minmax(0,1fr)]">
              <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-primary">{section.heading}</h2>
              <div className="max-w-3xl space-y-3 text-[15px] leading-7 text-foreground">{paragraphs(section.body)}</div>
            </section>
          ))}
        </div>
      </CustomerPageShell>
    </main>
  );
}
