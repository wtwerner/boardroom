"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import clsx from "clsx";
import { CalendarDays, ChartColumn, ChevronRight, CircleHelp, Ellipsis, Globe, House, Library, ListOrdered, Settings, Sparkles, Users } from "lucide-react";
import { SheetButton } from "./sheet";

/** The site's sections */
const LINKS = [
  { href: "/", label: "Home", icon: House },
  { href: "/events", label: "Events", icon: CalendarDays },
  { href: "/shelf", label: "Shelf", icon: Library },
  { href: "/rankings", label: "Rankings", icon: ListOrdered },
  { href: "/discover", label: "Discover", icon: Sparkles },
  { href: "/online", label: "Online", icon: Globe },
  { href: "/people", label: "People", icon: Users },
  { href: "/stats", label: "Stats", icon: ChartColumn },
] as const;

/** Pages that aren't sections: below the sections in the sidebar, under More on phones */
const EXTRA_LINKS = [
  { href: "/about", label: "How it works", icon: CircleHelp },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

/** Phones: the four things people reach for at the table, then More for the rest */
const TAB_LINKS = LINKS.slice(0, 4);
const MORE_LINKS = [...LINKS.slice(4), ...EXTRA_LINKS];

/** A count shown beside a link, like how many games are waiting to be ranked */
export type NavBadges = Partial<Record<(typeof LINKS)[number]["href"], { count: number; label: string }>>;

type NavLink = { href: string; label: string; icon: typeof House };

const badgeText = (n: number) => (n > 9 ? "9+" : String(n));

/** A section's link is lit on its pages, and below them (an event's page is part of Events) */
const isActive = (pathname: string | null, href: string) =>
  pathname !== null && (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

// The pathname is URL data, so the active highlight streams in behind Suspense;
// the links themselves render in the static shell.
function WithPathname({ render }: { render: (pathname: string | null) => React.ReactNode }) {
  return <Suspense fallback={render(null)}><Active render={render} /></Suspense>;
}

function Active({ render }: { render: (pathname: string | null) => React.ReactNode }) {
  return render(usePathname());
}

export function SideNav({ badges = {} }: { badges?: NavBadges }) {
  return (
    <WithPathname
      render={(pathname) => (
        <nav className="flex flex-col gap-0.5">
          {LINKS.map((link) => (
            <SideLink key={link.href} link={link} pathname={pathname} badge={badges[link.href as keyof NavBadges]} />
          ))}
          <hr className="mx-3 my-3 border-felt-ink/15" />
          {EXTRA_LINKS.map((link) => (
            <SideLink key={link.href} link={link} pathname={pathname} quiet />
          ))}
        </nav>
      )}
    />
  );
}

function SideLink({ link: { href, label, icon: Icon }, pathname, badge, quiet = false }: { link: NavLink; pathname: string | null; badge?: { count: number; label: string }; quiet?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={isActive(pathname, href) ? "page" : undefined}
      className={clsx(
        "flex items-center gap-3 rounded-lg px-3 font-medium hover:bg-white/10 hover:text-felt-ink",
        quiet ? "py-1.5 text-sm text-felt-ink/65" : "py-2 text-[0.9375rem] text-felt-ink/80",
        "aria-[current=page]:bg-felt-ink aria-[current=page]:text-felt aria-[current=page]:shadow-token",
      )}
    >
      <Icon className={quiet ? "size-4" : "size-4.5"} strokeWidth={2} />
      {label}
      {badge && (
        <span title={badge.label} className="tabular ml-auto rounded-full bg-meeple-yellow px-1.5 py-px text-xs font-semibold text-ink">
          {badgeText(badge.count)}
          <span className="sr-only"> {badge.label}</span>
        </span>
      )}
    </Link>
  );
}

export function TabBar({ badges = {} }: { badges?: NavBadges }) {
  return (
    <WithPathname
      render={(pathname) => (
        <nav className="grid grid-cols-5 border-t border-ink/20 bg-felt pb-[env(safe-area-inset-bottom)] text-felt-ink">
          {TAB_LINKS.map(({ href, label, icon: Icon }) => {
            const badge = badges[href];
            return (
              <Link key={href} href={href} aria-current={isActive(pathname, href) ? "page" : undefined} className={TAB_CLASS}>
                <span className="relative">
                  <Icon className="size-5" />
                  {badge && (
                    <span className="tabular absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-meeple-yellow px-1 text-center text-[0.6rem] leading-4 font-semibold text-ink">
                      {badgeText(badge.count)}
                      <span className="sr-only"> {badge.label}</span>
                    </span>
                  )}
                </span>
                {label}
              </Link>
            );
          })}
          <More pathname={pathname} />
        </nav>
      )}
    />
  );
}

const TAB_CLASS = "flex flex-col items-center gap-0.5 py-2 text-xs text-felt-ink/70 aria-[current=page]:font-semibold aria-[current=page]:text-felt-ink";

/** Phones: the sections that don't fit the tab bar, and the pages that aren't sections, in a sheet */
function More({ pathname }: { pathname: string | null }) {
  const here = MORE_LINKS.find((l) => isActive(pathname, l.href));
  return (
    <SheetButton
      title="More"
      className={clsx(TAB_CLASS, here && "font-semibold text-felt-ink")}
      label={
        <>
          {here ? <here.icon className="size-5" /> : <Ellipsis className="size-5" />}
          {here ? here.label : "More"}
        </>
      }
    >
      <ul className="-mx-2 -mt-2">
        {MORE_LINKS.map(({ href, label, icon: Icon }, i) => (
          <li key={href} className={clsx(i === LINKS.length - TAB_LINKS.length && "mt-2 border-t border-line pt-2")}>
            <Link
              href={href}
              // The tab bar stays put as pages change, so the sheet closes itself
              onClick={(e) => e.currentTarget.closest("dialog")?.close()}
              aria-current={isActive(pathname, href) ? "page" : undefined}
              className="flex items-center gap-3 rounded-lg px-2 py-3 text-base hover:bg-felt-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent"
            >
              <Icon className="size-5 text-slate" />
              <span className="flex-1">{label}</span>
              <ChevronRight className="size-4 text-slate" />
            </Link>
          </li>
        ))}
      </ul>
    </SheetButton>
  );
}
