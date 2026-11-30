"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";

export type NavGroup = { title: string; items: { href: string; label: string }[] };

/**
 * Settings' contents: the sections of the page (#email, #bgg…, kept as anchors since emails link
 * to them) and the group's pages. A list down the side on wide screens that marks the section
 * you're reading; on phones, a row of links that scrolls sideways.
 */
export function SettingsNav({ groups }: { groups: NavGroup[] }) {
  const [active, setActive] = useState<string | null>(null);
  const anchors = groups.flatMap((g) => g.items.filter((i) => i.href.startsWith("#")).map((i) => i.href.slice(1)));
  const key = anchors.join(",");

  // The sections stream in after the browser has looked for the one a link asked for
  // (an email's /settings#email): go to it once they're here
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  // The section nearest the top of the screen is the one being read
  useEffect(() => {
    const sections = key
      .split(",")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        const showing = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (showing[0]) setActive(showing[0].target.id);
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [key]);

  const link = (here: boolean) =>
    clsx(
      "block rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap",
      here ? "bg-card text-ink shadow-token lg:bg-felt-soft lg:shadow-none" : "text-slate hover:bg-felt-soft/60 hover:text-ink",
    );

  return (
    <nav aria-label="Settings" className="-mx-4 mb-8 overflow-x-auto px-4 [scrollbar-width:none] lg:sticky lg:top-6 lg:mx-0 lg:mb-0 lg:self-start lg:overflow-visible lg:px-0">
      <div className="flex w-max gap-1 rounded-lg border border-line bg-table p-1 lg:w-auto lg:flex-col lg:gap-5 lg:border-0 lg:bg-transparent lg:p-0">
        {groups.map((g) => (
          <div key={g.title} className="contents lg:block">
            <p className="hidden px-3 pb-1 text-xs font-semibold tracking-wide text-slate uppercase lg:block">{g.title}</p>
            <ul className="contents lg:block lg:space-y-0.5">
              {g.items.map((i) => {
                const here = i.href === `#${active}`;
                return (
                  <li key={i.href}>
                    {i.href.startsWith("#") ? (
                      <a href={i.href} aria-current={here ? "location" : undefined} className={link(here)}>
                        {i.label}
                      </a>
                    ) : (
                      <Link href={i.href} className={link(false)}>
                        {i.label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
