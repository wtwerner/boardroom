"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { confirmLeave } from "./settings-form";

export type GroupSection = { href: string; label: string };

/**
 * Group settings' sections: a row of tabs that scrolls on phones, a list down the side on wide
 * screens. Leaving a section with changes not saved asks first.
 */
export function GroupSettingsNav({ sections }: { sections: GroupSection[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On phones the row scrolls: keep the section you're on in sight
  useEffect(() => {
    const here = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    const row = nav.current;
    if (here && row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: row.scrollLeft + here.getBoundingClientRect().left - row.getBoundingClientRect().left - 16 });
  }, [pathname]);
  return (
    <nav ref={nav} aria-label="Group settings" className="-mx-4 mb-6 overflow-x-auto px-4 [scrollbar-width:none] lg:sticky lg:top-6 lg:mx-0 lg:mb-0 lg:self-start lg:overflow-visible lg:px-0">
      <ul className="flex w-max gap-1 rounded-lg border border-line bg-table p-1 lg:w-auto lg:flex-col lg:border-0 lg:bg-transparent lg:p-0">
        {sections.map((s) => {
          const here = pathname === s.href;
          return (
            <li key={s.href}>
              <Link
                href={s.href}
                aria-current={here ? "page" : undefined}
                onNavigate={(e) => {
                  if (!confirmLeave()) e.preventDefault();
                }}
                className={clsx(
                  "block rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap",
                  here ? "bg-card text-ink shadow-token lg:bg-felt-soft lg:shadow-none" : "text-slate hover:bg-felt-soft/60 hover:text-ink",
                )}
              >
                {s.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
