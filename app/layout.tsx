import type { Metadata } from "next";
import Link from "next/link";
import { Brand, MobileNav, Sidebar } from "@/components/nav";
import { NavigationProgress } from "@/components/navigation-progress";
import { Walkthrough } from "@/components/walkthrough";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  metadataBase: new URL("https://pagerquieter-s2tbpe-preview.freebuff.site"),
  title: {
    default: "PagerQuieter — on-call signal, not noise",
    template: "%s · PagerQuieter",
  },
  description:
    "Deterministic alert-correlation console over synthetic telemetry: group related alerts into one incident, show the evidence behind a root-cause hypothesis, and recommend a first response.",
  applicationName: "PagerQuieter",
  keywords: [
    "alert fatigue",
    "incident correlation",
    "on-call",
    "root cause analysis",
    "observability",
    "portfolio demo",
  ],
  openGraph: {
    title: "PagerQuieter — on-call signal, not noise",
    description:
      "27 related alerts become one incident with one page, one root-cause hypothesis and the evidence behind it.",
    type: "website",
    siteName: "PagerQuieter",
  },
  twitter: {
    card: "summary",
    title: "PagerQuieter — on-call signal, not noise",
    description:
      "27 related alerts become one incident with one page, one root-cause hypothesis and the evidence behind it.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        <div className="flex min-h-screen">
          <Sidebar />

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-20 border-b border-line bg-void/85 backdrop-blur-md">
              <div className="mx-auto flex w-full max-w-[1480px] items-center justify-between gap-4 px-4 py-2.5 lg:px-8">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="lg:hidden">
                    <Brand compact />
                  </span>
                  <span className="hidden items-center gap-2 lg:flex">
                    <span className="badge badge-mint">demo environment</span>
                    <span className="micro truncate">synthetic telemetry · 8 services · rolling 24h</span>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden items-center gap-1.5 text-[10.5px] text-fog sm:flex">
                    <span className="h-1.5 w-1.5 rounded-full bg-mint" />
                    <span className="mono">correlation engine idle</span>
                  </span>
                  <Link href="/simulate" className="btn btn-primary px-2.5 py-1 text-[12px]">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                    </svg>
                    Simulate
                  </Link>
                </div>
              </div>

              <div className="border-t border-line-soft bg-inset px-4 py-1.5 lg:px-8">
                <p className="mx-auto flex max-w-[1480px] items-start gap-1.5 text-[10px] leading-relaxed text-fog">
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="mt-[2px] shrink-0 text-mint/70"
                    aria-hidden
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v6m0-9.5h.01" strokeLinecap="round" />
                  </svg>
                  <span>
                    Synthetic observability data. Correlation and root-cause hypotheses come from fixed weights and
                    rules, and every score links back to the alerts behind it.
                  </span>
                </p>
              </div>
            </header>

            <MobileNav />

            <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-5 outline-none lg:px-8 lg:py-8">
              {children}
            </main>

            <footer className="border-t border-line bg-inset px-4 py-4 text-[10.5px] leading-relaxed text-fog lg:px-8">
              <p className="mx-auto max-w-[1480px]">
                PagerQuieter is a portfolio demo. Every service, alert and incident below is generated locally from a
                seeded 24-hour scenario — no real monitoring systems, paging providers or customer data are connected.
              </p>
            </footer>
          </div>
        </div>
        <NavigationProgress />
        <Walkthrough />
      </body>
    </html>
  );
}
