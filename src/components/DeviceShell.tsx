"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { REPO_URL, SITE_NAME } from "@/lib/site";
import { CardFileIcon, DeskIcon, HelpIcon, KeyboardIcon, LedgerIcon, PieIcon, PlugIcon, PointIcon } from "./Icons";
import { useNow } from "./useNow";

const PLACES: Record<string, { name: string; next: { href: string; label: string } }> = {
  "/": { name: "Desk", next: { href: "/agent", label: "Agent" } },
  "/agent": { name: "Agent", next: { href: "/portfolio", label: "Portfolio" } },
  "/portfolio": { name: "Portfolio", next: { href: "/feed", label: "Feed" } },
  "/feed": { name: "Feed", next: { href: "/docs", label: "Docs" } },
  "/docs": { name: "Docs", next: { href: "/", label: "Desk" } },
};

const TOOLS = [
  { href: "/", label: "Desk", icon: <DeskIcon /> },
  { href: "/agent", label: "Agent", icon: <KeyboardIcon /> },
  { href: "/portfolio", label: "Portfolio", icon: <PieIcon /> },
  { href: "/feed", label: "Feed", icon: <LedgerIcon /> },
  { href: "/docs", label: "Docs", icon: <CardFileIcon /> },
];

function Today() {
  const now = useNow();
  return (
    <span className="sb-date">
      {now
        ? now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
        : `${SITE_NAME} · multi-chain`}
    </span>
  );
}

function Place({ pathname }: { pathname: string | null }) {
  const place = (pathname && PLACES[pathname]) || (pathname?.startsWith("/t/") ? { name: "Trade", next: { href: "/agent", label: "Agent" } } : PLACES["/"]);
  return (
    <>
      <Link href="/" className="sb-place">
        <HelpIcon /> {place.name}
      </Link>
      <span className="sb-mid">
        <Today />
        <PlugIcon />
      </span>
      <Link href={place.next.href} className="sb-next">
        <PointIcon /> {place.next.label}
      </Link>
    </>
  );
}

function Tools({ pathname }: { pathname: string | null }) {
  return (
    <>
      {TOOLS.map((t) => (
        <Link key={t.href} href={t.href} className={`tool${pathname === t.href ? " on" : ""}`}>
          {t.icon}
          <span>{t.label}</span>
        </Link>
      ))}
      {REPO_URL && (
        <a href={REPO_URL} target="_blank" rel="noreferrer" className="tool">
          <PlugIcon />
          <span>Source</span>
        </a>
      )}
    </>
  );
}

// usePathname suspends on routes with runtime params (e.g. /t/[chainId]/[hash]); the fallbacks render the
// same markup without the "current page" highlight, so static pages are unaffected.
const LivePlace = () => <Place pathname={usePathname()} />;
const LiveTools = () => <Tools pathname={usePathname()} />;

/** The whole-site "device": status bar on top, a scrolling screen, and a toolbar of tools at the bottom. */
export function DeviceShell({ children }: { children: ReactNode }) {
  return (
    <div className="device">
      <header className="statusbar">
        <Suspense fallback={<Place pathname={null} />}>
          <LivePlace />
        </Suspense>
      </header>

      <div className="screen">{children}</div>

      <nav className="toolbar" aria-label="Tools">
        <Suspense fallback={<Tools pathname={null} />}>
          <LiveTools />
        </Suspense>
      </nav>
    </div>
  );
}
