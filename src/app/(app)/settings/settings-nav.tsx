"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";

export type NavGroup = { title: string; items: { id: string; label: string }[] };

/** The last address whose #section this page went to, so coming Back to it keeps your place */
let jumpedFor: string | null = null;

/**
 * Settings' contents. Everything's on the one page, so every item goes to its section here. On wide
 * screens, a list down the side: each part's heading, its sections under it, and the one you're
 * reading marked. On phones, a menu to jump with, held at the top of the screen.
 */
export function SettingsNav({ groups }: { groups: NavGroup[] }) {
  const [active, setActive] = useState<string | null>(null);
  const key = groups.flatMap((g) => g.items.map((i) => i.id)).join(",");
  // The #section a link asked for, worked out once per visit: undefined until then, null when there's none (or it's been reached)
  const target = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const ids = key.split(",");
    const watched = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        const showing = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (showing[0]) setActive(showing[0].target.id);
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );

    // Sections stream in after the page: watch each as it arrives, and go to the one a link asked
    // for (an email's /settings#email). Sections still loading above it push it down as they come,
    // so keep it in view until they're all here, or until the reader scrolls for themselves
    if (target.current === undefined) {
      target.current = null;
      if (jumpedFor !== window.location.href) {
        jumpedFor = window.location.href;
        try {
          target.current = decodeURIComponent(window.location.hash.slice(1)) || null;
        } catch {
          // A mangled link (#%E0): stay at the top
        }
      }
    }
    const letGo = () => {
      target.current = null;
    };
    const look = () => {
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && !watched.has(id)) {
          watched.add(id);
          observer.observe(el);
        }
      }
      if (target.current) document.getElementById(target.current)?.scrollIntoView();
      // Everything's here (sections whose content is still loading show a skeleton)
      if (watched.size === ids.length && !document.querySelector("[data-settings-loading]")) {
        letGo();
        arrivals.disconnect();
      }
    };
    const arrivals = new MutationObserver(look);
    look();
    arrivals.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("wheel", letGo, { passive: true, once: true });
    window.addEventListener("touchstart", letGo, { passive: true, once: true });
    window.addEventListener("keydown", letGo, { once: true });

    // The last section may be too short to reach the band: at the bottom of the page, it's the one
    const atBottom = () => {
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        const last = [...ids].reverse().find((id) => watched.has(id));
        if (last) setActive(last);
      }
    };
    window.addEventListener("scroll", atBottom, { passive: true });
    return () => {
      observer.disconnect();
      arrivals.disconnect();
      window.removeEventListener("scroll", atBottom);
      window.removeEventListener("wheel", letGo);
      window.removeEventListener("touchstart", letGo);
      window.removeEventListener("keydown", letGo);
    };
  }, [key]);

  const go = (id: string) => {
    target.current = null;
    setActive(id);
    document.getElementById(id)?.scrollIntoView();
    history.replaceState(null, "", `#${id}`);
    jumpedFor = window.location.href;
  };
  const here = groups.flatMap((g) => g.items).find((i) => i.id === active);

  return (
    <>
      {/* Phones: a menu, held at the top */}
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b border-line bg-table/95 px-4 py-2 backdrop-blur lg:hidden">
        <label className="sr-only" htmlFor="settings-jump">
          Jump to a section
        </label>
        {/* Always on its first line, which says where you are, so choosing any section (the one you're in too) goes there */}
        <select
          id="settings-jump"
          value=""
          onChange={(e) => e.target.value && go(e.target.value)}
          className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium"
        >
          <option value="" disabled>
            {here ? `${here.label} · Jump to…` : "Jump to…"}
          </option>
          {groups.map((g) => (
            <optgroup key={g.title} label={g.title}>
              {g.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {/* Wide screens: the list down the side */}
      <nav aria-label="Settings" className="sticky top-6 hidden self-start lg:block">
        {groups.map((g) => (
          <div key={g.title} className="mb-6 last:mb-0">
            <p className="mb-2 font-wide text-sm text-ink">{g.title}</p>
            <ul className="space-y-0.5 border-l border-line">
              {g.items.map((i) => {
                const here = i.id === active;
                return (
                  <li key={i.id}>
                    <a
                      href={`#${i.id}`}
                      aria-current={here ? "location" : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        go(i.id);
                      }}
                      className={clsx(
                        "-ml-px block border-l-2 py-1 pr-2 pl-3 text-sm",
                        here ? "border-accent font-medium text-ink" : "border-transparent text-slate hover:border-line hover:text-ink",
                      )}
                    >
                      {i.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
