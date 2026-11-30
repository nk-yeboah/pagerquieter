"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  {
    href: "/",
    label: "On-call",
    hint: "Active incidents",
    icon: (
      <path d="M4 14h3l2 5 3-12 2 7h6" strokeLinecap="round" strokeLinejoin="round" />
    ),
  },
  {
    href: "/alerts",
    label: "Alert feed",
    hint: "Raw signal",
    icon: (
      <path d="M12 3v3m0 12v3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1M3 12h3m12 0h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" strokeLinecap="round" />
    ),
  },
  {
    href: "/services",
    label: "Services",
    hint: "Health & deps",
    icon: (
      <>
        <rect x="4" y="4" width="7" height="7" rx="1.5" />
        <rect x="13" y="4" width="7" height="7" rx="1.5" />
        <rect x="4" y="13" width="7" height="7" rx="1.5" />
        <rect x="13" y="13" width="7" height="7" rx="1.5" />
      </>
    ),
  },
  {
    href: "/analytics",
    label: "Analytics",
    hint: "Noise reduction",
    icon: <path d="M5 19V9m5 10V5m5 14v-7m5 7V8" strokeLinecap="round" />,
  },
  {
    href: "/simulate",
    label: "Simulation",
    hint: "Run a scenario",
    icon: (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M10 9l6 3-6 3V9z" fill="currentColor" stroke="none" />
      </>
    ),
  },
  {
    href: "/how-it-works",
    label: "How it works",
    hint: "The method",
    icon: (
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5zM4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5" strokeLinejoin="round" />
    ),
  },
];

function NavItem({
  href,
  label,
  hint,
  icon,
  active,
  compact = false,
}: (typeof ITEMS)[number] & { active: boolean; compact?: boolean }) {
  if (compact) {
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`flex shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1.5 text-[12px] transition-colors ${
          active
            ? "border-mint/35 bg-mint/10 font-medium text-mint"
            : "border-line bg-panel text-mist hover:border-line-strong hover:text-chalk"
        }`}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden
        >
          {icon}
        </svg>
        {label}
      </Link>
    );
  }

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 transition-colors ${
        active ? "bg-raise text-chalk" : "text-mist hover:bg-raise/60 hover:text-chalk"
      }`}
    >
      <span
        aria-hidden
        className={`absolute inset-y-2 left-0 w-[2px] rounded-full ${active ? "bg-mint" : "bg-transparent"}`}
      />
      <span className={active ? "text-mint" : "text-fog group-hover:text-mist"}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          {icon}
        </svg>
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] leading-tight font-medium">{label}</span>
        <span className="block text-[10.5px] leading-tight text-fog">{hint}</span>
      </span>
    </Link>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-mint/25 bg-mint/10 text-mint">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M8 16V11a4 4 0 0 1 8 0v5l1.5 2h-11L8 16z" strokeLinejoin="round" />
          <path d="M10.5 20a1.8 1.8 0 0 0 3 0" strokeLinecap="round" />
          <path d="M4 4l16 16" strokeLinecap="round" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[14px] font-semibold tracking-tight text-chalk">
          Pager<span className="text-mint">Quieter</span>
        </span>
        {!compact ? <span className="micro block text-[9px]">alert fatigue console</span> : null}
      </span>
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <aside className="sticky top-0 hidden h-screen w-[236px] shrink-0 flex-col justify-between overflow-y-auto border-r border-line bg-inset px-3 py-4 lg:flex">
      <div>
        <div className="px-1 pb-5">
          <Brand />
        </div>
        <nav aria-label="Primary" className="space-y-0.5">
          {ITEMS.map((item) => (
            <NavItem key={item.href} {...item} active={isActive(item.href)} />
          ))}
        </nav>

        <div className="mt-6 rounded-[var(--radius-control)] border border-line bg-panel p-3">
          <p className="micro">Demo boundary</p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-fog">
            Synthetic telemetry only. No production access, no customer data, no live integrations.
          </p>
          <Link
            href="/how-it-works"
            className="mt-2 inline-flex items-center gap-1 font-mono text-[10px] text-mint/90 hover:text-mint"
          >
            read the method →
          </Link>
        </div>
      </div>

      <div className="space-y-2 px-1 pt-6">
        <div className="flex items-center gap-2 text-[10px] text-fog">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-mint" />
          <span className="mono">synthetic feed online</span>
        </div>
        <p className="mono text-[9.5px] leading-relaxed text-fog">
          PagerQuieter v0.4 · rule-based correlation engine
        </p>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  return (
    <div className="border-b border-line bg-inset lg:hidden">
      <nav aria-label="Primary" className="nav-scroll flex gap-1.5 overflow-x-auto px-3 py-2">
        {ITEMS.map((item) => (
          <NavItem key={item.href} {...item} compact active={isActive(item.href)} />
        ))}
      </nav>
    </div>
  );
}
